/**
 * One-off sounds scheduled on top of the continuous bed. They are short and click-like on purpose:
 * a steady hum disappears under music, but a soft regular beat is picked out by the ear even when
 * it is much quieter, so it carries the "I am in a moving car" feeling without needing volume.
 */

/** The tyres crossing a tar seam in the road: tu-dum (front axle, rear axle). Mid-heavy so small speakers carry it. */
export function seamThump(ctx: BaseAudioContext, dest: AudioNode, white: AudioBuffer, t: number, amp: number): void {
  const n = ctx.createBufferSource();
  n.buffer = white;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 850 + Math.random() * 300;
  bp.Q.value = 1.1;
  const ng = ctx.createGain();
  ng.gain.setValueAtTime(0, t);
  ng.gain.linearRampToValueAtTime(0.3 * amp, t + 0.006);
  ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
  n.connect(bp).connect(ng).connect(dest);
  n.start(t, Math.random() * 1.5, 0.14);

  // The body of the thump, high enough (about 140 Hz falling to 70) for a laptop speaker.
  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(210, t);
  o.frequency.exponentialRampToValueAtTime(95, t + 0.12);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0, t);
  og.gain.linearRampToValueAtTime(0.14 * amp, t + 0.006);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
  o.connect(og).connect(dest);
  o.start(t);
  o.stop(t + 0.17);
}

/** A rail joint: a bright click over a low knock. */
export function railClack(ctx: BaseAudioContext, dest: AudioNode, white: AudioBuffer, t: number, amp: number): void {
  const n = ctx.createBufferSource();
  n.buffer = white;
  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1400 + Math.random() * 500;
  bp.Q.value = 1.2;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.3 * amp, t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
  n.connect(bp).connect(g).connect(dest);
  n.start(t, Math.random() * 1.5, 0.09);

  const o = ctx.createOscillator();
  o.frequency.setValueAtTime(110, t);
  o.frequency.exponentialRampToValueAtTime(52, t + 0.1);
  const og = ctx.createGain();
  og.gain.setValueAtTime(0, t);
  og.gain.linearRampToValueAtTime(0.32 * amp, t + 0.004);
  og.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
  o.connect(og).connect(dest);
  o.start(t);
  o.stop(t + 0.14);
}
