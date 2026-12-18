// Where the bystanders stand for the California jump (people.js), pure for the spec. u: metres past the lip (up the
// hill toward the lens), off: metres right of travel from the street centre (the pavements), kerb: the pavement's
// height over the road, turn: radians from facing straight across the street (toward the crossing).

/** The share of people with a phone up: most of them film the taxi. */
export const PHONE_SHARE = 0.7;
/** The pavements' middle, metres from the centre line (California St: a 15 m roadway, 3.5 m pavements). */
export const PAVEMENT_OFF = 9.2;
/** The Powell St node is this far past the lip (crest.mjs CAL_CREST.table[0]); nobody stands within POWELL_CLEAR m of it
 *  along California St: Powell's roadway and its crossings (look check 4K 2: "no person in the roadway", race cars come
 *  through). 7 m of half roadway, the 3 m crossing, 2 m to spare: the first people stand on the corner pavement. */
export const POWELL_U = 14;
export const POWELL_CLEAR = 12;

export function bystanderSpots(n = 10) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? -1 : 1;
    // in twos and threes along the block between the crossing and the lens, nearer the crossing first
    const u = POWELL_U + POWELL_CLEAR + i * 5.2 + ((i * 7) % 3) * 1.4;
    const off = side * (PAVEMENT_OFF + (((i * 5) % 4) - 1.5) * 0.35);
    out.push({ u: +u.toFixed(2), off: +off.toFixed(2), kerb: 0.15, turn: +(-side * (0.35 + ((i * 3) % 4) * 0.08)).toFixed(3) });
  }
  return out;
}
