type Channel = "pa" | "radio";

const saturation = Float32Array.from({ length: 513 }, (_, index) =>
  Math.tanh(3.2 * (index / 256 - 1)),
);

function filter(ctx: BaseAudioContext, type: BiquadFilterType, frequency: number) {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  return node;
}

function radioSquelch(
  ctx: BaseAudioContext, output: AudioNode, start: number, end: number,
) {
  const hiss = ctx.createBufferSource();
  hiss.buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.18), ctx.sampleRate);
  const samples = hiss.buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = 2 * Math.random() - 1;
  hiss.loop = true;
  const band = filter(ctx, "bandpass", 1850);
  band.Q.value = 1.4;
  const level = ctx.createGain();
  const gain = level.gain;
  const open = start - 0.06;
  gain.setValueAtTime(0, open);
  gain.linearRampToValueAtTime(0.22, open + 0.006);
  gain.exponentialRampToValueAtTime(0.025, start);
  gain.setValueAtTime(0.025, end);
  gain.linearRampToValueAtTime(0.16, end + 0.008);
  gain.exponentialRampToValueAtTime(0.001, end + 0.06);
  hiss.connect(band).connect(level).connect(output);
  hiss.start(open);
  hiss.stop(end + 0.06);
  return hiss;
}

/** Both channels color the voice before mixing it with music and engines. */
export function playRaceVoiceClip(
  ctx: BaseAudioContext, clip: AudioBuffer, channel: Channel, destination: AudioNode,
) {
  const radio = channel === "radio";
  const source = ctx.createBufferSource();
  source.buffer = clip;
  const high = filter(ctx, "highpass", radio ? 540 : 375);
  const presence = filter(ctx, "peaking", radio ? 1550 : 1100);
  presence.Q.value = radio ? 1.4 : 0.9;
  presence.gain.value = radio ? 7 : 5;
  const saturate = ctx.createWaveShaper();
  saturate.curve = saturation;
  saturate.oversample = "2x";
  const low = filter(ctx, "lowpass", radio ? 2400 : 3500);
  const compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.knee.value = 9;
  compressor.ratio.value = radio ? 9 : 6;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.08;
  const output = ctx.createGain();
  output.gain.value = radio ? 0.78 : 0.7;
  source.connect(high).connect(presence).connect(saturate).connect(low)
    .connect(compressor).connect(output).connect(destination);

  const start = ctx.currentTime + (radio ? 0.06 : 0);
  const tail = radio ? 0.08 : 0.34;
  let hiss: AudioBufferSourceNode | undefined;
  if (radio) {
    hiss = radioSquelch(ctx, output, start, start + clip.duration);
  } else {
    // The nearby speaker is direct. The other stands reflect it back in stereo.
    const distant = filter(ctx, "lowpass", 2150);
    compressor.connect(distant);
    for (const [seconds, side, level] of [
      [0.105, -0.75, 0.48],
      [0.19, 0.75, 0.31],
      [0.29, -0.35, 0.13],
    ]) {
      const delay = ctx.createDelay();
      delay.delayTime.value = seconds;
      const reflection = ctx.createGain();
      reflection.gain.value = level;
      distant.connect(delay).connect(reflection);
      if (ctx.createStereoPanner) {
        const pan = ctx.createStereoPanner();
        pan.pan.value = side;
        reflection.connect(pan).connect(output);
      } else reflection.connect(output);
    }
  }
  source.start(start);
  return { source, output, hiss, tail };
}
