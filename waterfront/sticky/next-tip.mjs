// The words of the "Next:" tip while nothing is on (waterfront/sticky/index.js): the next fare, and how to get it.
// On a touch screen no key is named: the game's own buttons say what to tap.
//   node --test waterfront/sticky/next-tip.spec-node.mjs

/** { label, key }: `shift` a shift is on; `walking` the driver is out of the car; `touch` a touch screen. */
export function fareTip({ shift = false, walking = false, touch = false } = {}) {
  const label = shift ? 'Next fare' : 'Find a fare';
  if (touch) return { label, key: walking ? 'get back in the car' : null };
  if (shift) return { label, key: walking ? 'get back in the car, then E' : 'E · find a fare' };
  return { label, key: walking ? 'car, then E' : 'E' };
}

/**
 * No room for the tip: a race pin on a touch screen (the race button says it), or on foot in a shift there (the shift
 * card has the corner). `race`: the tip is the race's; `raceShown`: the race button is on the screen.
 */
export const tipHidden = ({ race = false, raceShown = false, shift = false, walking = false, touch = false } = {}) =>
  (race && (touch || raceShown)) || (touch && shift && walking);
