// The passenger's face on the bump meter (issue 585), as small drawings: round heads in a flat color with thick
// dark lines, readable at 26 px. Each feeling differs in its eyes, its mouth and its color, so that it can be
// told without reading and without seeing colors well. Pure: strings only.

/** The color of each feeling: a careful passenger goes from green to red, a wild one from violet to gold. */
export const FACE_COLORS = Object.freeze({
  glad: '#7fe08a', uneasy: '#ffd65a', upset: '#ff9d4d', angry: '#ff6257',
  wild: '#c79bff', grin: '#d98bff', laugh: '#ff8fe0', stars: '#ffd23e',
});

const LINE = 'fill="none" stroke="#1b1420" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"';
const DOT = (x, y, r = 1.9) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#1b1420"/>`;
const EYES = DOT(8.4, 10) + DOT(15.6, 10);
const STAR = (x) => `<path d="M${x} 6.2l1.2 2.5 2.7.3-2 1.9.6 2.7-2.5-1.4-2.5 1.4.6-2.7-2-1.9 2.7-.3z" fill="#e0407a" stroke="#1b1420" stroke-width=".8"/>`;
const OPEN = '<path d="M6.8 13.4h10.4c0 4-2.2 6-5.2 6s-5.2-2-5.2-6z" fill="#1b1420"/><path d="M9.2 17.6c1.6-1.2 4-1.2 5.6 0-.8 1.1-1.8 1.6-2.8 1.6s-2-.5-2.8-1.6z" fill="#ff6f7d"/>';

const DRAWING = Object.freeze({
  glad: EYES + `<path d="M7.6 14.4c1.2 1.9 2.7 2.8 4.4 2.8s3.2-.9 4.4-2.8" ${LINE}/>`,
  uneasy: EYES + `<path d="M7.4 16c1-1.3 2-1.3 3 0s2 1.3 3 0 2-1.3 3 0" ${LINE}/>`,
  upset: DOT(8.4, 10.6) + DOT(15.6, 10.6) + `<path d="M6.4 7.6l3-1M17.6 7.6l-3-1" ${LINE}/><path d="M8 17.4c1-1.7 2.4-2.5 4-2.5s3 .8 4 2.5" ${LINE}/>`,
  angry: DOT(8.6, 11) + DOT(15.4, 11) + `<path d="M5.8 7l4.4 2M18.2 7l-4.4 2" ${LINE}/><path d="M7.6 17.6l1.8-2 1.8 2 1.6-2 1.8 2 1.8-2" ${LINE}/>`,
  // (one brow up and a crooked smile: waits for the fun)
  wild: EYES + `<path d="M5.9 7.4c1.3-1 3-1.2 4.3-.4M13.8 5.6c1.5-.8 3.2-.6 4.5.5" ${LINE}/><path d="M8.2 15.6c2.6 1.7 5.6 1.2 8-1.6" ${LINE}/>`,
  grin: EYES + '<path d="M6.8 13.8h10.4c-.4 3.2-2.4 4.8-5.2 4.8s-4.8-1.6-5.2-4.8z" fill="#fff" stroke="#1b1420" stroke-width="2" stroke-linejoin="round"/>',
  laugh: `<path d="M6.2 10.6l2.2-2 2.2 2M13.4 10.6l2.2-2 2.2 2" ${LINE}/>` + OPEN,
  stars: STAR(8) + STAR(16) + OPEN,
});

/** Every feeling there is a face for. */
export const FACES = Object.freeze(Object.keys(DRAWING));

/** The face as SVG text, 24 by 24 units. */
export const faceSvg = (face) => '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="currentColor" stroke="#1b1420" stroke-width="1.4"/>' + (DRAWING[face] ?? DRAWING.glad) + '</svg>';

/** The sign of a bump: a car's nose and a burst. */
export const BUMP_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M1.5 16.5v-3.6c0-1 .7-1.7 1.6-1.9l1.7-.3 1.6-3c.4-.7 1-1 1.8-1h4.3v9.8z" fill="#f4efe0"/><circle cx="6.4" cy="16.8" r="2.3" fill="#1b1420" stroke="#f4efe0" stroke-width="1.3"/>'
  + '<path d="M18 3.6l1 4 3.6-1.4-1.8 3.4 3 1.9-3.4 1 1.2 3.7-3.2-2-2 3.2-.6-3.8-2.4-.4 1.9-2.4-2.6-3 3.7.6z" fill="#ffb52e"/></svg>';
