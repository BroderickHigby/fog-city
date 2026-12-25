// What the boards say, where they hang and in which hand they are lettered.
// Plain data: look.spec-node.mjs holds the whole name clear of the posts.
export const SCRIPTS = {
  baths: { family: 'Great Vibes', file: 'great-vibes.woff2', license: 'great-vibes-OFL.txt' },
  // The hotel's hand is broader, to be read from the road.
  cliff: { family: 'Playball', file: 'playball.woff2', license: 'playball-OFL.txt' },
};

// Two posts on the bluff: centers `half` either side of x, caps `cap` wide.
export const GATE = { x: 20, z: 110, half: 3.65, cap: 1.64 };

// The boards hang flush with the faces of the caps, so no post hides a letter from the side.
const face = { gate: true, script: 'baths', x: GATE.x, w: 5.6, h: 1.5, lettering: 4.85 };
export const SIGNS = [
  { ...face, text: 'Sutro Baths', z: GATE.z + .79, angle: 0 },
  { ...face, text: 'Point Lobos Avenue', z: GATE.z - .79, angle: Math.PI },
  { text: 'Cliff House', script: 'cliff', w: 8.38, h: 1.7, lettering: 6.2 },
];

/** Scale and pen position (from the board's center) that keep the drawn ink inside w by h. */
export function fitScript(ink, w, h) {
  const { actualBoundingBoxLeft: l, actualBoundingBoxRight: r, actualBoundingBoxAscent: a, actualBoundingBoxDescent: d } = ink;
  const scale = Math.min(w / (l + r), h / (a + d));
  return { scale, x: scale * (l - r) / 2, y: scale * (a - d) / 2 };
}
