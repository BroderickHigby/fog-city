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

/** A rider who waves this near the car can get in: the button says "Pick up rider" (main.js). `hail`: { distance } or null. */
export const riderNear = (hail) => hail?.distance < 28;

/**
 * No tip: for the race (its pin is on the map, and "Find a fare" stands under the map as the one next step), while a
 * rider waves beside the car ("Pick up rider" is the next step then, and both together are too many words for the
 * road), or on foot in a shift on a touch screen (the shift card has the corner). `race`: the tip is the race's.
 */
export const tipHidden = ({ race = false, shift = false, walking = false, touch = false, rider = false } = {}) =>
  race || (rider && !walking) || (touch && shift && walking);
