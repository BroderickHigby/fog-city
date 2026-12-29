// R (and the menu's "Return to route", the pad's d-pad up) puts the car back on the route, and the reset
// lets go of every key the game holds (recoverCab clears its key set). A keyboard player who holds W and taps
// R gets no second W keydown: the OS repeats only the last key pressed, and that is R. So the taxi then stood
// with W held until the player let go of W and pressed it again (playthrough keys-golden-path, 2026-12-14).
// The pad is read again on every step, so a pad player kept the gas. These keep the driving keys held
// through the reset, as the pad does; the key's own keyup still lets go of it.

/** Run `reset` (which may clear `keys`), then hold again the keys of `driving` that were held before it. Returns what `reset` returns. */
export function keepDrivingKeys(keys, driving, reset) {
  const held = [...keys].filter((key) => driving.has(key));
  const result = reset();
  for (const key of held) keys.add(key);
  return result;
}
