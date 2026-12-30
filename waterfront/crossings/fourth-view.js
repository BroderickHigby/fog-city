import * as THREE from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { FOURTH, FOURTH_HALF_WIDTH, FOURTH_HEIGHT, FOURTH_TRUSS, fourthRing, fourthXZ } from './fourth-street.mjs';

// The Fourth Street Bridge (fourth-street.mjs): a Strauss vertical overhead counterweight
// bascule. Two latticed towers on the north bank hold the board-formed concrete counterweight
// high over the carriageway; struts run down from it to the heel of the single pony-truss leaf.
// The T Third's two tracks run down the middle, with a walk outside each truss. The city's own
// road ribbon is raised onto the deck (streets.mjs deckLift); this draws the rest.
export function createFourthStreetBridge(scene, ground, shadows) {
  const up = [0, 1, 0];
  const steel = rgb('#69716c'), edge = rgb('#858c86'), joint = rgb('#4b524e');
  const concrete = rgb('#aaa597'), form = rgb('#97917f'), walk = rgb('#a19d92'), asphalt = rgb('#4f5152');
  const rail = rgb('#8a8a86'), slab = rgb('#77736c'), pier = rgb('#8d887b');
  const structure = new Builder(), deck = new Builder();
  const H = FOURTH_HEIGHT, road = .232;
  const p = (s, d, h) => { const [x, z] = fourthXZ(s, d); return [x, H + h, z]; };
  const { deckFrom, deckTo, towers, leafFrom, leafTo } = FOURTH;
  function strip(b, from, to, left, right, lift, color, step = 6) {
    for (let a = from; a < to - 1e-6; a += step) {
      const z = Math.min(to, a + step);
      b.quadFacing(p(a, left, lift), p(a, right, lift), p(z, right, lift), p(z, left, lift), color, up);
    }
  }
  function side(b, from, to, d, low, high, color, facing) {
    for (let a = from; a < to - 1e-6; a += 6) {
      const z = Math.min(to, a + 6), [nx, nz] = (([x0, z0], [x1, z1]) => [x1 - x0, z1 - z0])(fourthXZ(a, 0), fourthXZ(a, 1));
      b.quadFacing(p(a, d, low), p(z, d, low), p(z, d, high), p(a, d, high), color, [nx * facing, 0, nz * facing]);
    }
  }
  const bar = (a, b, r, color = steel, sides = 4) => structure.rod(p(...a), p(...b), r, color, sides);

  // Carriageway margins beside the raised city ribbon, curbs, walks and their fascias.
  for (const s of [-1, 1]) {
    strip(deck, deckFrom, deckTo, s * 5.45, s * (FOURTH_TRUSS - .2), road - .004, asphalt);
    strip(deck, deckFrom, deckTo, s * (FOURTH_TRUSS - .2), s * (FOURTH_TRUSS + .25), road + .14, concrete);
    strip(deck, deckFrom, deckTo, s * (FOURTH_TRUSS + .25), s * FOURTH_HALF_WIDTH, road + .13, walk);
    side(deck, deckFrom, deckTo, s * (FOURTH_TRUSS - .2), road, road + .14, concrete, -s);
    side(deck, deckFrom, deckTo, s * FOURTH_HALF_WIDTH, -.95, road + .13, steel, s);
    for (let a = deckFrom + .8; a < deckTo; a += 1.6) strip(deck, a, a + .03, s * (FOURTH_TRUSS + .25), s * FOURTH_HALF_WIDTH, road + .136, form, 1);
  }
  // The underside seen from the creek walks, and the T Third's embedded tracks.
  strip(deck, deckFrom, deckTo, -FOURTH_HALF_WIDTH, FOURTH_HALF_WIDTH, -.95, joint);
  for (const track of [-1.8, 1.8]) {
    strip(deck, deckFrom, deckTo, track - 1.25, track + 1.25, road + .006, slab);
    for (const g of [-.7175, .7175]) strip(deck, deckFrom, deckTo, track + g - .04, track + g + .04, road + .02, rail);
  }

  // Concrete piers under the approaches and the rest pier under the toe of the leaf.
  for (const s of [deckFrom + 4, 90, towers, leafTo + 1.5, 140, 152, deckTo - 4]) for (const d of [-6.5, -2, 2, 6.5]) {
    const [x, z] = fourthXZ(s, d);
    structure.cylinder(x, -1.2, z, .55, H - .7 + 1.2, pier, 8);
  }

  // The leaf: a subdivided Warren pony truss on each side, end posts sloped to the deck.
  const panels = 8, top = 2.75, low = .25, length = leafTo - leafFrom;
  for (const s of [-1, 1]) {
    const d = s * FOURTH_TRUSS;
    const at = k => leafFrom + length * k / panels;
    bar([leafFrom, d, low], [leafTo, d, low], .2, edge);
    bar([at(1), d, top], [at(panels - 1), d, top], .21, edge);
    bar([leafFrom, d, low], [at(1), d, top], .19, edge);
    bar([leafTo, d, low], [at(panels - 1), d, top], .19, edge);
    for (let k = 1; k < panels - 1; k++) bar([at(k), d, k % 2 ? top : low], [at(k + 1), d, k % 2 ? low : top], .12);
    for (let k = 1; k < panels; k++) bar([at(k), d, low], [at(k), d, top], .085);
    for (let k = 0; k < panels; k++) bar([at(k + .5), d, low], [at(k + .5), d, (top + low) / 2], .06);
    // Rivetted gusset plates at the panel points.
    for (let k = 1; k < panels; k++) for (const h of [low, top]) structure.rod(p(at(k), d - .2, h), p(at(k), d + .2, h), .26, joint, 6);
    // Walk handrails outside the trusses, all the way along the deck.
    for (const h of [.62, 1.1]) bar([deckFrom + 2, s * (FOURTH_HALF_WIDTH - .17), road + .13 + h], [deckTo - 2, s * (FOURTH_HALF_WIDTH - .17), road + .13 + h], .035, edge, 4);
    for (let a = deckFrom + 2; a <= deckTo - 2; a += 2.4) bar([a, s * (FOURTH_HALF_WIDTH - .17), road + .13], [a, s * (FOURTH_HALF_WIDTH - .17), road + 1.24], .03, edge, 4);
    // Approach railings between the carriageway and the walk.
    for (const [a, b] of [[deckFrom + 2, leafFrom - .5], [leafTo + .5, deckTo - 2]]) {
      bar([a, d, .95], [b, d, .95], .06, edge);
      for (let q = a; q <= b; q += 2.2) bar([q, d, road + .14], [q, d, .95], .05, edge);
    }
  }

  // The counterweight towers: two laced posts on each side of the carriageway.
  const tall = 15.2, front = towers - 1.1, back = towers + 1.1;
  for (const s of [-1, 1]) {
    const inner = s * (FOURTH_TRUSS - .45), outer = s * (FOURTH_TRUSS + .75);
    for (const a of [front, back]) for (const d of [inner, outer]) bar([a, d, 0], [a, d, tall], .2, edge);
    for (let h = 0; h < tall - .5; h += 1.9) {
      for (const d of [inner, outer]) { bar([front, d, h], [back, d, h + 1.9], .06); bar([back, d, h], [front, d, h + 1.9], .06); }
      for (const a of [front, back]) bar([a, inner, h], [a, outer, h + 1.9], .06);
    }
    // The struts from the counterweight's frame down to the heel of the leaf.
    bar([towers, s * (FOURTH_TRUSS - .1), 10.1], [leafFrom + .4, s * FOURTH_TRUSS, top], .17, edge);
    bar([towers - .6, s * (FOURTH_TRUSS - .1), 10.1], [towers - 1.6, s * (FOURTH_TRUSS - .1), 1.2], .13);
    // The trunnion bearing on its pier.
    structure.rod(p(leafFrom, s * (FOURTH_TRUSS - .6), .75), p(leafFrom, s * (FOURTH_TRUSS + .6), .75), .45, joint, 10);
  }
  // Crossbeams over the road at the tower heads, clear above a streetcar's wires.
  for (const a of [front, back]) {
    bar([a, -(FOURTH_TRUSS + .75), tall], [a, FOURTH_TRUSS + .75, tall], .28, edge);
    bar([a, -(FOURTH_TRUSS - .45), tall - 2.2], [a, FOURTH_TRUSS - .45, tall], .09);
    bar([a, FOURTH_TRUSS - .45, tall - 2.2], [a, -(FOURTH_TRUSS - .45), tall], .09);
  }
  // The board-formed counterweight, hung between the towers with its frame girders.
  const cw = [[towers - 2.9, 10.6], [towers + 2.9, 10.6], [towers + 2.9, 13.9], [towers - 2.9, 13.9]];
  structure.extrude(cw, (a, h, t) => p(a, -(FOURTH_TRUSS - .65) + t * 2 * (FOURTH_TRUSS - .65), h), concrete, { capColor: form });
  for (let a = towers - 2.9 + .3; a < towers + 2.9; a += .3) {
    for (const s of [-1, 1]) structure.rod(p(a, s * (FOURTH_TRUSS - .64), 10.62), p(a, s * (FOURTH_TRUSS - .64), 13.88), .012, form, 3);
  }
  for (const h of [10.45, 14.05]) for (const a of [towers - 2.6, towers + 2.6]) bar([a, -(FOURTH_TRUSS - .4), h], [a, FOURTH_TRUSS - .4, h], .16, steel);

  // The operator's booth on the east walk at the north bank.
  const booth = fourthRing(deckFrom + 3, deckFrom + 6.2, -(FOURTH_HALF_WIDTH - .2), -(FOURTH_HALF_WIDTH + 2.2));
  structure.prism(booth, H + road + .13, H + road + 2.75, rgb('#d6d0c0'), { top: rgb('#5b6b62') });

  function add(b, name, extra = {}) {
    const mesh = new THREE.Mesh(b.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .84, ...extra }));
    mesh.name = name;
    mesh.castShadow = shadows && b === structure;
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  }
  return {
    steel: add(structure, 'Fourth Street Bridge · Strauss trusses and counterweight towers', { metalness: .25 }),
    deck: add(deck, 'Fourth Street Bridge · walks, curbs and light rail'),
  };
}
