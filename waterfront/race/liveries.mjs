// The race liveries: every driver of the field (field.mjs) has a number, a second color and a pattern of stripes, so a
// rival is known at a glance from any side. Pure: no three.js, no DOM (drawn by car-finish/livery.js).
//
// Patterns: 'twin' two lines down the middle, 'wide' one broad line with a thin line each side, 'offset' one broad line
// on the driver's side, 'sash' slanted bars over the flanks behind the door, 'band' a band along the flanks,
// 'tail' the whole back in the second color, 'check' a checkered band along the flanks.
export const PATTERNS = Object.freeze(['twin', 'wide', 'offset', 'sash', 'band', 'tail', 'check']);

const TABLE = [
  // the seven with a story
  ['dax', 1, '#fff3f8', 'wide'], ['priya', 22, '#f6f1e2', 'twin'], ['moss', 8, '#f2b81f', 'sash'], ['juno', 77, '#2a1f4e', 'check'],
  ['tobias', 50, '#f4f4ef', 'band'], ['lark', 34, '#17181c', 'offset'], ['wes', 13, '#f6f3ea', 'tail'],
  // the pack
  ['ana', 5, '#f3d9a4', 'band'], ['boone', 41, '#1c2430', 'twin'], ['cleo', 88, '#7a1f4a', 'sash'], ['dev', 16, '#f3e6cf', 'wide'],
  ['edie', 63, '#f8f8f2', 'check'], ['farah', 7, '#24163a', 'offset'], ['gus', 29, '#d8322a', 'tail'], ['hana', 3, '#c4122f', 'wide'],
  ['ike', 55, '#f7d13d', 'band'], ['jo', 91, '#0e2a20', 'sash'], ['kit', 12, '#fbf7ee', 'check'], ['lou', 38, '#e6b34a', 'twin'],
  ['mina', 60, '#14406b', 'tail'], ['nate', 99, '#efe6d0', 'offset'], ['opal', 27, '#4b2a7b', 'band'], ['pike', 71, '#ffd9c2', 'sash'],
];
/** Driver id to { index, number, ink, pattern }. `index`: its place in the shader's table. */
export const LIVERIES = Object.freeze(Object.fromEntries(TABLE.map(([id, number, ink, pattern], index) => [id, Object.freeze({ index, number, ink, pattern })])));
export const LIVERY_COUNT = TABLE.length;
/** The livery of a race key ('race:dax') or a driver's id, or null. */
export const liveryOf = (key) => LIVERIES[String(key).replace(/^race:/, '')] ?? null;

/** A driver as the race lists name him: with the number of the car. */
export const driverName = (key, name) => { const l = liveryOf(key); return l ? `${l.number} ${name}` : name; };
/** Black or white, whichever is read best on a paint ('#rrggbb'). */
export const inkOn = (paint) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(paint.slice(i, i + 2), 16)); return r * .3 + g * .59 + b * .11 > 140 ? '#101216' : '#ffffff'; };

/**
 * Where the discs with the number stand on each model, in the car's own frame (m; +x its right side, -z its front).
 * door: middle z and y, radius, and how far out the flank starts. top: middle z, radius, and the height it starts at (the roof; the
 * deck of an open car). rear: middle x and y, radius, and how far back it starts. `sill`: the height of the flank's band.
 */
export const PLACES = Object.freeze({
  sedan: { door: [.1, .68, .25, .6], top: [.3, .34, 1.2], rear: [0, .6, .17, 1.8], sill: .45 },
  'bay-fastback': { door: [.1, .68, .25, .6], top: [.3, .34, 1.2], rear: [0, .57, .17, 1.8], sill: .45 },
  'compact-hatch': { door: [.1, .68, .25, .6], top: [.4, .34, 1.2], rear: [0, .58, .165, 1.5], sill: .45 },
  'utility-suv': { door: [.1, .8, .27, .6], top: [.4, .36, 1.45], rear: [.42, .88, .19, 1.8], sill: .56 },
  'short-pickup': { door: [.1, .8, .27, .6], top: [.2, .34, 1.4], rear: [0, .95, .21, 2], sill: .56 },
  // (the taxi's body: Moss; two open cars with no roof to paint on)
  'taxi-sedan': { door: [.1, .68, .25, .6], top: [.3, .3, 1.2], rear: [.55, .64, .15, 1.8], sill: .45 },
  'longshore-roadster': { door: [.1, .68, .24, .6], top: [0, 1, 9], rear: [.46, .56, .15, 1.6], sill: .45 },
  'riptide-spider': { door: [.1, .68, .24, .6], top: [0, 1, 9], rear: [0, .56, .17, 1.4], sill: .45 },
});
export const placesOf = (model) => PLACES[model] ?? PLACES.sedan;
