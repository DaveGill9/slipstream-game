import type { Input } from "./simulation";
import type { Car } from "./cars";
export interface NetKart {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angular: number;
  grip: number;
  lap: number;
  gates: number;
  nextGate: number;
  finish: number;
  lapTimes: number[];
  lapStartedAt: number;
  resetRemaining: number;
  resetCount?: number;
  respawnGrace: number;
  draft: number;
  boost: number;
  driftCharge: number;
  driftDir: number;
  railTurn: number;
  tyreLoad: number;
  gear: number;
  shifting: number;
  gridRevs: number;
  segment: number;
  input: Input;
}
export interface Member {
  id: string;
  name: string;
  /** The car this racer picked (see src/cars.ts). */
  car: Car;
  kart: number;
  ready: boolean;
  connected: boolean;
  dnf: boolean;
  seq: number;
  /** Room leaderboard total over every race so far. */
  points: number;
}
/** Final standings of a race, best first. `points` is what the race earned
 * (place points plus the fastest-lap bonus) and `total` the room score. */
export interface RaceResults {
  rows: {
    kart: number;
    name: string;
    finish: number;
    points: number;
    total: number;
  }[];
  fastestLap: { kart: number; time: number } | null;
  /** Race number within the championship, its length (0 = free play) and
   * whether this race decided it. */
  round: number;
  series: number;
  final: boolean;
}
export interface RoomState {
  type: "state";
  code: string;
  hostId: string;
  phase: "lobby" | "countdown" | "racing" | "podium";
  track: string;
  laps: number;
  countdown: number;
  raceId: number;
  time: number;
  tick?: number;
  sentAt?: number;
  finishRemaining: number | null;
  results: RaceResults | null;
  /** Championship length (0 = free play) and races run so far. */
  series: number;
  round: number;
  /** Winner of the last finished championship, or "". */
  champion: string;
  /** Easy mode is on (see EASY in simulation.ts). */
  easy: boolean;
  members: Member[];
  karts: NetKart[];
  order: number[];
}
export function serverAddress(value: string) {
  const url = new URL(value);
  if (url.username || url.password)
    throw Error("Use a server address without a login.");
  if (url.protocol === "https:") url.protocol = "wss:";
  if (url.protocol === "http:") url.protocol = "ws:";
  if (!["ws:", "wss:"].includes(url.protocol))
    throw Error("That is not a game server address.");
  if (location.protocol === "https:" && url.protocol !== "wss:")
    throw Error("This invite link is out of date. Ask the host for a new one.");
  url.pathname = "/race";
  url.search = "";
  url.hash = "";
  return url.toString();
}
/** The game server to use: normally the site this page was opened from. An
 * old-style invite can still name one with ?server=, and the Vite dev page
 * (port 5173) uses the local server on port 8080. */
export function defaultServer() {
  return (
    new URLSearchParams(location.search).get("server") ||
    (location.port === "5173"
      ? `http://${location.hostname}:8080`
      : location.origin)
  );
}
/** True for addresses only this computer can reach (localhost, 127.x, ::1). */
function localOnly(url: URL) {
  const host = url.hostname.replace(/\.$/, "");
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    /^127\./.test(host) ||
    host === "[::1]" ||
    host === "0.0.0.0"
  );
}
/** The link friends open to join `room`. Throws when the page or the game
 * server is on a local-only address, since nobody else could open it. The
 * server is only named when it is not the site the page itself came from. */
export function inviteLink(page: string, endpoint: string, room: string) {
  const url = new URL(page),
    server = new URL(endpoint);
  if (localOnly(url) || localOnly(server))
    throw Error(
      "This is a local-only address. Open the game from the public link npm start printed, then copy the invite.",
    );
  url.search = "";
  url.hash = "";
  const sameSite =
    url.host === server.host &&
    (url.protocol === "https:") === (server.protocol === "wss:");
  if (!sameSite) url.searchParams.set("server", endpoint);
  url.searchParams.set("room", room);
  return url.toString();
}
export class OnlineClient {
  socket?: WebSocket;
  id = "";
  token = "";
  code = "";
  endpoint = "";
  name = "";
  car?: Car;
  state?: RoomState;
  seq = 0;
  latency = 0;
  connected = false;
  closed = false;
  reconnects = 0;
  timer?: ReturnType<typeof setInterval>;
  retry?: ReturnType<typeof setTimeout>;
  constructor(
    public onState: (state: RoomState) => void,
    public onStatus: (message: string) => void,
  ) {}
  connect(endpoint: string, name: string, code = "", car?: Car) {
    if (this.socket) {
      this.socket.onclose = null;
      this.socket.close();
    }
    clearInterval(this.timer);
    clearTimeout(this.retry);
    this.closed = false;
    this.endpoint = serverAddress(endpoint);
    this.name = name;
    this.car = car;
    this.code = code.toUpperCase();
    try {
      this.token =
        sessionStorage.getItem(
          `slipstream-seat:${this.endpoint}:${this.code}`,
        ) || "";
    } catch {}
    this.open(!code);
    this.timer = setInterval(
      () => this.send({ type: "ping", at: Date.now() }),
      2000,
    );
  }
  open(create = false) {
    if (this.closed) return;
    this.socket = new WebSocket(this.endpoint);
    const socket = this.socket;
    const timeout = setTimeout(() => {
      if (!this.connected) {
        this.onStatus(
          "Cannot reach the game server. Ask the host to check it is still running.",
        );
        socket.close();
      }
    }, 8000);
    socket.onopen = () => {
      this.connected = true;
      clearTimeout(timeout);
      this.send({
        type: create ? "create" : "join",
        name: this.name,
        car: this.car,
        code: this.code,
        token: this.token,
      });
    };
    socket.onmessage = (event) => {
      let data;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      if (data.type === "welcome") {
        this.id = data.id;
        this.token = data.token;
        this.code = data.code;
        this.reconnects = 0;
        try {
          sessionStorage.setItem(
            `slipstream-seat:${this.endpoint}:${this.code}`,
            this.token,
          );
        } catch {}
        this.onStatus("");
      } else if (data.type === "state") {
        this.state = data;
        this.onState(data);
      } else if (data.type === "error") {
        this.onStatus(data.message);
        if (!this.state) {
          this.closed = true;
          this.connected = false;
          socket.close();
        }
      } else if (data.type === "pong") this.latency = Date.now() - data.at;
    };
    socket.onerror = () =>
      this.onStatus("Could not connect to the game server.");
    socket.onclose = () => {
      clearTimeout(timeout);
      this.connected = false;
      if (this.closed) return;
      if (this.code && this.token && this.reconnects++ < 8) {
        this.onStatus("Connection lost — reconnecting…");
        this.retry = setTimeout(() => this.open(), 2000);
      } else
        this.onStatus(
          "Disconnected. Go back and ask the host for a new invite.",
        );
    };
  }
  send(data: unknown) {
    if (this.socket?.readyState === WebSocket.OPEN)
      this.socket.send(JSON.stringify(data));
  }
  /** Sends driving input and returns its sequence number. */
  input(input: Input, reset = false, tick?: number) {
    const seq = this.seq++;
    this.send({ type: "input", ...input, reset, seq, tick });
    return seq;
  }
  invite() {
    return inviteLink(location.href, this.endpoint, this.code);
  }
  close() {
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.retry);
    this.send({ type: "leave" });
    this.socket?.close();
  }
}
/** The room code from an invite link (?room=CODE), or "". */
export function invitedRoom() {
  return (new URLSearchParams(location.search).get("room") || "")
    .replace(/[^a-z0-9]/gi, "")
    .slice(0, 6)
    .toUpperCase();
}
