import type { NetKart, RoomState } from "./network";
import type { Input } from "./simulation";

const STEP_MS = 1000 / 60;

// A visual clock only. The room phase still controls when driving starts.
export class FlyoverClock {
  private end = 0;
  private target = 0;
  private previous = 0;

  sync(now: number, remaining: number, start: boolean) {
    this.target = now + remaining * 1000;
    if (start || Math.abs(this.target - this.end) > 500) {
      this.end = this.target;
      this.previous = now;
    }
  }

  remaining(now: number) {
    const limit = (now - this.previous) * 0.05;
    this.previous = now;
    this.end += Math.max(-limit, Math.min(limit, this.target - this.end));
    return Math.max(0, this.end - now) / 1000;
  }
}

type Command = { tick: number; seq: number; input: Input; reset: boolean };

export class Prediction {
  private commands: Command[] = [];
  private lead = 0;
  private averageGap = 0;
  rate = 1;

  record(command: Command) {
    this.commands.push(command);
    if (this.commands.length > 60) this.commands.shift();
  }

  // Replay to the same point in simulation time on every correction.
  // Counting outstanding packets instead makes our speed depend on ping.
  replay(
    state: RoomState,
    ack: number,
    localTick: number,
    ping: number,
    held: Input,
    step: (input: Input, reset: boolean) => void,
  ) {
    this.commands = this.commands.filter(command => command.seq > ack);
    if (state.tick === undefined) {
      for (const command of this.commands.slice(-20)) step(command.input, false);
      return;
    }
    const gap = localTick - state.tick;
    if (!this.lead || gap < 1 || gap > 30) {
      // Budget for both network legs plus two ticks of scheduling jitter.
      this.lead = Math.min(14, Math.ceil((ping || 35) / STEP_MS) + 2);
      this.averageGap = this.lead;
      this.rate = 1;
      localTick = state.tick + this.lead;
    } else {
      // Correct sustained clock drift gently. A late packet by itself
      // should never change how fast the local simulation runs.
      this.averageGap += (gap - this.averageGap) / 32;
      const drift = this.lead - this.averageGap;
      this.rate = Math.abs(drift) < 1.5 ? 1 : 1 + Math.sign(drift) * 0.01;
    }
    let index = 0;
    for (let tick = state.tick + 1; tick <= localTick; tick++) {
      let reset = false;
      while (index < this.commands.length && this.commands[index].tick <= tick) {
        const command = this.commands[index++];
        held = command.input;
        reset ||= command.reset;
      }
      step(held, reset);
    }
  }
}

type Pose = { x: number; y: number; a: number };
const BUFFER_MS = 125;
const COAST_MS = 50;

export class RemoteCars {
  private frames: RoomState[] = [];
  private cursor = 0;
  private previous = 0;

  push(state: RoomState, now: number) {
    if (!this.frames.length || state.time * 1000 - this.cursor > 500) {
      this.frames = [];
      this.cursor = state.time * 1000 - BUFFER_MS;
      this.previous = now;
    }
    if (this.frames.at(-1)?.time === state.time) this.frames.pop();
    this.frames.push(state);
    if (this.frames.length > 16) this.frames.shift();
  }

  advance(now: number) {
    const latest = this.frames.at(-1);
    if (!latest) return;
    const dt = now - this.previous;
    this.previous = now;
    // At 20 Hz the newest sample is on average half a snapshot old.
    const error = latest.time * 1000 + 25 - BUFFER_MS - this.cursor;
    this.cursor = Math.min(latest.time * 1000 + COAST_MS,
      this.cursor + dt * (1 + Math.max(-0.08, Math.min(0.08, error / 500))));
    while (this.frames.length > 1 && this.frames[1].time * 1000 <= this.cursor)
      this.frames.shift();
  }

  pose(id: number): Pose | undefined {
    const [from, to] = this.frames;
    if (!from) return;
    const a = from.karts[id], b = to?.karts[id];
    const elapsed = Math.max(0, this.cursor - from.time * 1000);
    if (!b || a.resetCount !== b.resetCount || (!a.resetRemaining && b.resetRemaining))
      return coast(a, b ? 0 : Math.min(COAST_MS, elapsed));
    const t = elapsed / ((to.time - from.time) * 1000);
    const turn = b.angle - a.angle;
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      a: a.angle + Math.atan2(Math.sin(turn), Math.cos(turn)) * t,
    };
  }
}

function coast(k: NetKart, ms: number): Pose {
  const steps = k.finish || k.resetRemaining ? 0 : ms / STEP_MS;
  return { x: k.x + k.vx * steps, y: k.y + k.vy * steps, a: k.angle + k.angular * steps };
}

// Opt in with ?perf=1. All intervals use differences on the same clock.
export class RaceStats {
  private panel = document.createElement("pre");
  private arrival = 0;
  private sent = 0;
  private start = 0;
  private frames = 0;
  private gap = 0;
  private serverGap = 0;
  private jitter = 0;
  private correction = 0;

  constructor() {
    this.panel.style.cssText = "position:fixed;top:0;left:50%;transform:translateX(-50%);background:#111e;color:white;padding:6px;font:12px monospace;z-index:9999;pointer-events:none";
    document.body.append(this.panel);
  }

  snapshot(now: number, sent: number | undefined, correction: number) {
    if (this.arrival) {
      const gap = now - this.arrival;
      this.gap = Math.max(this.gap, gap);
      this.jitter += (Math.abs(gap - 50) - this.jitter) / 8;
      if (sent && this.sent) this.serverGap = Math.max(this.serverGap, sent - this.sent);
    }
    this.arrival = now;
    this.sent = sent ?? 0;
    this.correction = Math.max(this.correction, correction);
  }

  frame(now: number) {
    this.frames++;
    if (!this.start) this.start = now;
    const elapsed = now - this.start;
    if (elapsed < 1000) return;
    this.panel.textContent = [
      Math.round(this.frames * 1000 / elapsed) + " FPS   Jitter " + Math.round(this.jitter) + " ms",
      "Max gap (server/arrival) " + Math.round(this.serverGap) + "/" + Math.round(this.gap) + " ms",
      "Max correction " + this.correction.toFixed(2) + " px",
    ].join("\n");
    this.start = now;
    this.frames = this.gap = this.serverGap = this.correction = 0;
  }

  close() {
    this.panel.remove();
  }
}
