// The overhead signals of the first route as real photos show them. The city's signal survey gives a place and
// a phase, not the hardware, so the pipeline puts an arm on every wide approach (pipeline/lib/street-furniture.ts).
//
// Source: openly licensed photos on Wikimedia Commons, 2008 to 2026, read corner by corner:
//  - Washington St: a long arm with two heads and a hanging "The Embarcadero" for traffic toward the bay
//    (File:Pier_1,_San_Francisco.JPG).
//  - Broadway: the same (File:The_Waterfront_Restaurant,_Embarcadero.JPG). No photo shows the signals along
//    The Embarcadero there. Its two arms with one head and "Broadway" are an estimate after Mission St and Lombard St.
//  - Mission St: the same, and one arm with one head and "Mission St" for southbound traffic
//    (File:Corner_of_Mission_Street_and_the_Embarcadero.jpg).
//  - Ferry Building: two short arms that reach toward each other over each carriageway, one head each, no sign
//    (File:Embarcadero,_San_Francisco,_CA,_USA_-_panoramio_(14).jpg).
//  - Lombard and Battery: one arm, one head, both names, southbound (File:North_Beach,_..._-_panoramio_(2).jpg).
// The photos fix which arms exist, their heads and signs. The exact place of each pole (on the curb line of the
// road graph, a pole's width behind the curb) and the arm lengths are estimates.

const EMB = 'The Embarcadero';

/** Fields that replace those of a surveyed signal. At Mission St both poles stood in a traffic lane. */
export const SIGNAL_CHANGES = Object.freeze({
  'sig:n24570000:c12554201': { arm: 0 },
  'sig:n24570000:c12555102': { arm: 0 },
  'sig:n24550000:c12552201': { x: 126.2, z: 190.1, heading: 2.43, ped: 4, arm: 0 },
  'sig:n24550000:c12553102': { x: 84.6, z: 195.1, heading: 5.533, ped: 0.82, arm: 7.2, armHeads: 1, armLabel: 'Mission St' },
  'sig:n24819000:c12557101': { armLabel: 'Lombard St/Battery St', armHeads: 1 },
});

/** An arm on the far side of the junction repeats the signal `of` for the traffic that drives toward it. */
const far = (of, x, z, more) => ({ of, id: `${of}:far`, approach: of.split(':')[2], x, z, ped: null, bare: true, armLabel: EMB, armHeads: 2, ...more });
export const FAR_ARMS = Object.freeze([
  far('sig:n24572000:c13403000', -121.9, -131.0, { arm: 9 }),
  far('sig:n24570000:c3142000', -325.9, -415.5, { arm: 9.5 }),
  far('sig:n24570000:c12555102', -357.1, -389.5, { arm: 7.2, armHeads: 1, armLabel: 'Broadway' }),
  far('sig:n24570000:c12554201', -343.0, -442.9, { arm: 7.2, armHeads: 1, armLabel: 'Broadway' }),
  far('sig:n24550000:c9082000', 124.0, 187.6, { arm: 9 }),
]);

/**
 * The crossing in front of the Ferry Building: a pair over each carriageway. The road graph has no junction
 * there and its traffic does not stop, so these rest in green, as a crossing does until somebody asks to walk.
 */
const plaza = (name, x, z, heading, ped, armRight) => ({ id: `sig:ferry-plaza:${name}`, node: 'ferry-plaza', x, z, heading, group: 0, arm: 4.6, ped, armRight, armHeads: 1, rest: true });
export const PLAZA_ARMS = Object.freeze([
  plaza('sb-city', -61.5, 59.8, 5.648, 0.935, false),
  plaza('sb-median', -48.5, 50.2, 5.648, 4.077, true),
  plaza('nb-bay', -5.5, 27.5, 2.503, 4.077, false),
  plaza('nb-median', -18.5, 37.3, 2.503, 0.935, true),
]);

/** The junctions of the waterfront: their poles are painted blue; the city's others are bare gray (Lombard, Van Ness). */
export const BLUE_NODES = new Set(['n24550000', 'n24572000', 'n24570000', 'n24819000', 'n24881000', 'n25474000', 'n25475000', 'n25484000', 'n25594000', 'ferry-plaza']);

/** The furniture document with those corners corrected; another world's document is returned as it is. */
export function correctRouteSignals(furniture) {
  const list = furniture?.signals;
  const washington = list?.find((s) => s.id === FAR_ARMS[0].of);
  if (!washington || list.some((s) => s.id === FAR_ARMS[0].id)) return furniture;
  const signals = list.map((s) => (SIGNAL_CHANGES[s.id] ? { ...s, ...SIGNAL_CHANGES[s.id] } : s));
  for (const { of, ...arm } of FAR_ARMS) {
    const near = list.find((s) => s.id === of);
    if (near) signals.push({ ...near, ...arm });
  }
  signals.push(...PLAZA_ARMS);
  return { ...furniture, signals: signals.map((s) => (BLUE_NODES.has(s.node) ? { ...s, blue: true } : s)) };
}
