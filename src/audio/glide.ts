// One sound parameter on its way to a value. A browser keeps every change that a page asks for until the sound has passed
// it, and while the sound is paused (before the first tap, during a phone call) it passes none of them. A game that sends
// each parameter on each frame, changed or not, gave an iPad 10 MB a minute to keep, and each new change walks past the old
// ones: half a millisecond more a frame after each race.
const sent = new WeakMap<AudioParam, number>();

/** Send `param` toward `to`, unless it is on its way there already. `close`: a change this small, as a share of the value, is not heard. */
export function glide(param: AudioParam, to: number, at: number, seconds: number, close = 0.001): void {
  const before = sent.get(param);
  if (before !== undefined && Math.abs(to - before) <= close * Math.max(Math.abs(to), Math.abs(before))) return;
  sent.set(param, to);
  param.setTargetAtTime(to, at, seconds);
}

/** How a sound is told its parameters: `glide`, or `everyFrame`. */
export type Send = (param: AudioParam, to: number, at: number, seconds: number) => void;

/** Every parameter on every frame, changed or not: the cars of the full city, which must sound as they always did. */
export const everyFrame: Send = (param, to, at, seconds) => { param.setTargetAtTime(to, at, seconds); };
