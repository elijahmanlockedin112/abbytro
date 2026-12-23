/** A continuous sound bed whose character follows speed. */
export interface Voice {
  /** Fade node; connect to the bus. */
  readonly output: GainNode;
  apply(speed: number, now: number, seconds: number): void;
  stop(at: number): void;
}

export type SoundProfile = 'road' | 'rail' | 'space';

/** Glide an AudioParam toward `value`; reaches ~95% after `seconds`. Click-free and interruptible. */
export function glide(param: AudioParam, value: number, now: number, seconds: number): void {
  param.cancelScheduledValues(now);
  param.setTargetAtTime(value, now, Math.max(0.015, seconds / 3));
}

function loop(ctx: BaseAudioContext, buf: AudioBuffer, offset = 0): AudioBufferSourceNode {
  const s = ctx.createBufferSource();
  s.buffer = buf;
  s.loop = true;
  s.start(0, offset % buf.duration);
  return s;
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.7, gain = 0): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  f.gain.value = gain;
  return f;
}

function gain(ctx: BaseAudioContext, value: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

const level = (v: number, idle: number): number => idle + (1 - idle) * Math.min(1.15, Math.pow(Math.max(0, v), 0.8));

/** A slow wobble on a gain so a band of noise breathes instead of sitting flat. */
function breathe(ctx: BaseAudioContext, target: GainNode, rate: number, depth: number): OscillatorNode {
  const lfo = ctx.createOscillator();
  lfo.frequency.value = rate;
  lfo.connect(gain(ctx, depth)).connect(target.gain);
  lfo.start();
  return lfo;
}

/**
 * The mid band where ears and small speakers actually hear a steady sound. A bed made only of deep
 * rumble vanishes under music, so the road and rail beds put most of their energy at 250 Hz and up.
 */
export const BED = {
  /** Mid roar level at cruise (brown noise, 200 Hz to 1.4 kHz). */
  roar: 0.4,
  /** Airy tyre hiss level at cruise (white noise around 2.6 kHz). */
  hiss: 0.05,
};

/** Tyre roar on asphalt: a mid-band roar, a breathing band of tyre hiss, and just enough low body. */
function road(ctx: BaseAudioContext, brown: AudioBuffer, white: AudioBuffer): Voice {
  const output = gain(ctx, 0);
  const bed = gain(ctx, 0);
  bed.connect(output);

  const body = loop(ctx, brown);
  const lp = filter(ctx, 'lowpass', 200, 0.4);
  body.connect(lp).connect(gain(ctx, 0.05)).connect(bed);

  const roar = loop(ctx, brown, 5.7);
  const roarGain = gain(ctx, 0);
  roar.connect(filter(ctx, 'highpass', 380, 0.7)).connect(filter(ctx, 'lowpass', 2200, 0.5)).connect(roarGain).connect(bed);

  const hiss = loop(ctx, white, 0.3);
  const hissGain = gain(ctx, 0);
  hiss.connect(filter(ctx, 'bandpass', 2600, 0.5)).connect(hissGain).connect(bed);
  const wobble = breathe(ctx, hissGain, 0.23, 0.02);

  const hum = ctx.createOscillator();
  hum.type = 'triangle';
  hum.frequency.value = 32;
  hum.connect(filter(ctx, 'lowpass', 140, 0.5)).connect(gain(ctx, 0.03)).connect(bed);
  hum.start();

  return {
    output,
    apply(v, now, sec) {
      const s = Math.min(v, 2.5);
      const run = Math.min(1.4, s);
      glide(body.playbackRate, 0.6 + 0.4 * Math.min(s, 2), now, sec);
      glide(lp.frequency, 150 * Math.pow(2, s * 1.25), now, sec);
      glide(roar.playbackRate, 0.8 + 0.25 * Math.min(s, 2), now, sec);
      glide(roarGain.gain, BED.roar * (0.15 + 0.85 * run), now, sec);
      glide(hissGain.gain, BED.hiss * Math.pow(run, 1.4), now, sec);
      glide(hum.frequency, 32 + 16 * s, now, sec);
      glide(bed.gain, level(s, 0.2), now, sec);
    },
    stop(at) {
      body.stop(at);
      roar.stop(at);
      hiss.stop(at);
      wobble.stop(at);
      hum.stop(at);
    },
  };
}

/** Train carriage rumble: warm low-mid body with a mid roar so it survives music. Clacks are scheduled separately. */
function rail(ctx: BaseAudioContext, brown: AudioBuffer, white: AudioBuffer): Voice {
  const output = gain(ctx, 0);
  const bed = gain(ctx, 0);
  bed.connect(output);
  const body = loop(ctx, brown);
  const lp = filter(ctx, 'lowpass', 220, 0.5);
  body.connect(lp).connect(filter(ctx, 'peaking', 95, 1, 4)).connect(gain(ctx, 0.14)).connect(bed);
  const sub = loop(ctx, brown, 4.4);
  sub.connect(filter(ctx, 'lowpass', 65, 0.6)).connect(gain(ctx, 0.08)).connect(bed);

  const roar = loop(ctx, brown, 5.7);
  const roarGain = gain(ctx, 0);
  roar.connect(filter(ctx, 'highpass', 180, 0.5)).connect(filter(ctx, 'lowpass', 1100, 0.5)).connect(roarGain).connect(bed);
  const air = loop(ctx, white, 0.7);
  const airGain = gain(ctx, 0);
  air.connect(filter(ctx, 'bandpass', 1900, 0.6)).connect(airGain).connect(bed);

  return {
    output,
    apply(v, now, sec) {
      const s = Math.min(v, 2.5);
      const run = Math.min(1.4, s);
      glide(body.playbackRate, 0.65 + 0.35 * Math.min(s, 2), now, sec);
      glide(lp.frequency, 190 * Math.pow(2, s * 1.1), now, sec);
      glide(roarGain.gain, BED.roar * 0.8 * (0.15 + 0.85 * run), now, sec);
      glide(airGain.gain, BED.hiss * 0.55 * Math.pow(run, 1.4), now, sec);
      glide(bed.gain, level(s, 0.1), now, sec);
    },
    stop(at) {
      body.stop(at);
      sub.stop(at);
      roar.stop(at);
      air.stop(at);
    },
  };
}

/** Deep-space cabin: dark noise, a slow beating drone and a soft air layer so it is not only sub-bass. */
function space(ctx: BaseAudioContext, brown: AudioBuffer, white: AudioBuffer): Voice {
  const output = gain(ctx, 0);
  const bed = gain(ctx, 0);
  bed.connect(output);
  const body = loop(ctx, brown);
  const lp = filter(ctx, 'lowpass', 140, 0.4);
  body.connect(lp).connect(gain(ctx, 0.14)).connect(bed);
  const droneOut = filter(ctx, 'lowpass', 520, 0.5);
  droneOut.connect(gain(ctx, 0.035)).connect(bed);
  const oscs = [110, 110.5, 164.8].map((hz) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = hz;
    o.connect(droneOut);
    o.start();
    return { o, hz };
  });
  const air = loop(ctx, white, 0.5);
  const airGain = gain(ctx, 0);
  air.connect(filter(ctx, 'bandpass', 700, 0.9)).connect(airGain).connect(bed);
  const wobble = breathe(ctx, airGain, 0.11, 0.012);
  return {
    output,
    apply(v, now, sec) {
      const s = Math.min(v, 2.5);
      glide(lp.frequency, 110 * Math.pow(2, s), now, sec);
      for (const { o, hz } of oscs) glide(o.frequency, hz + s * 2.5, now, sec);
      glide(airGain.gain, 0.03 * (0.4 + Math.min(1.4, s)), now, sec);
      glide(bed.gain, level(s, 0.3), now, sec);
    },
    stop(at) {
      body.stop(at);
      air.stop(at);
      wobble.stop(at);
      for (const { o } of oscs) o.stop(at);
    },
  };
}

export const VOICES: Record<SoundProfile, (ctx: BaseAudioContext, brown: AudioBuffer, white: AudioBuffer) => Voice> = { road, rail, space };
