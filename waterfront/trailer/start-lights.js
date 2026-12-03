// The start lights of the trailer's race start at the Ferry Building (drift-takes-2, S02b; trailer notes v3 item B: "Start
// signal"). A gantry over the carriageway at the grid's line: a slim aluminium box truss (two towers and a beam, takes-4,
// first-looks verdict 1: the flat black beams read as a placeholder) and a light bar hung under the beam's middle: three
// columns of a red over a green lamp, with hoods, on both faces (the grid sees one face, the low front camera the other).
// No names or brands on it. The race's own start is three honks of Dax's horn
// (race/state.mjs): each honk lights one red, Go puts the reds out and the greens on. Trailer only (?trailer=race-start-ferry).
import * as T from 'three';
import { TIMING, GO_TICK } from '../race/state.mjs';

/** The lamps at a race state: { reds: 0..3 lit, green: bool }. phase/t as race.info() (t: ticks in the phase). */
export function lampsAt(phase, t) {
  if (phase === 'racing' || phase === 'banner' || phase === 'result') return { reds: 0, green: true };
  if (phase !== 'countdown') return { reds: 0, green: false };
  if (t >= GO_TICK) return { reds: 0, green: true };
  let reds = 0;
  for (let n = 0; n < 3; n++) if (t >= TIMING.countIn + n * TIMING.honkGap) reds = n + 1;
  return { reds, green: false };
}

/** Truss dimensions (m): the box truss's width, chord and lacing tube radii, panel length. */
export const TRUSS = Object.freeze({ box: .42, chord: .026, lace: .013, panel: .5 });

/**
 * The members of a box truss from a to b ([x, y, z] in the gantry's frame), `box` m square, its square section's side
 * vectors u and v: four chords, a rung round the section and a zig-zag diagonal on each face at every panel. Pure.
 * Returns [{ a, b, r }] (tube ends and radius).
 */
export function trussMembers(a, b, u, v, { box = TRUSS.box, chord = TRUSS.chord, lace = TRUSS.lace, panel = TRUSS.panel } = {}) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d), n = Math.max(1, Math.round(L / panel));
  const h = box / 2, at = (s, cu, cv) => [0, 1, 2].map((k) => a[k] + d[k] * s + u[k] * cu * h + v[k] * cv * h);
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]], out = [];
  for (const [cu, cv] of corners) out.push({ a: at(0, cu, cv), b: at(1, cu, cv), r: chord });
  for (let i = 0; i <= n; i++) {
    const s = i / n;
    for (let c = 0; c < 4; c++) { const [u0, v0] = corners[c], [u1, v1] = corners[(c + 1) % 4]; out.push({ a: at(s, u0, v0), b: at(s, u1, v1), r: lace }); }
    if (i === n) break;
    const s1 = (i + 1) / n;
    // (the zig-zag: each face's diagonal leans the other way every panel)
    for (let c = 0; c < 4; c++) { const [u0, v0] = corners[c], [u1, v1] = corners[(c + 1) % 4];
      out.push(i % 2 ? { a: at(s, u0, v0), b: at(s1, u1, v1), r: lace } : { a: at(s, u1, v1), b: at(s1, u0, v0), r: lace }); }
  }
  return out;
}

/**
 * The gantry. place(a, c) → { x, y, z, heading } on the race route (route metres along, metres right); at: the line's
 * route metre; span: [left, right] offsets of the towers; height: the beam's underside over the road.
 */
export function createStartLights(scene, { place, at, span = [-8.4, 8.4], height = 5.4 }) {
  const group = new T.Group();
  group.name = 'trailer:start-lights';
  const a = place(at, span[0]), b = place(at, span[1]), mid = place(at, (span[0] + span[1]) / 2);
  const width = Math.hypot(b.x - a.x, b.z - a.z), y0 = Math.min(a.y, b.y);
  const alu = new T.MeshStandardMaterial({ color: 0xc3c6ca, roughness: .38, metalness: .85 });
  const plate = new T.MeshStandardMaterial({ color: 0x3a3d42, roughness: .6, metalness: .5 });
  const black = new T.MeshStandardMaterial({ color: 0x0b0c0e, roughness: .7, metalness: .2 });
  // (the gantry in its own frame: x across the road (left tower at -width/2), y up from the lower foot, z along the route)
  const frame = new T.Group();
  frame.position.set((a.x + b.x) / 2, y0, (a.z + b.z) / 2);
  frame.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x);
  group.add(frame);
  // (the truss: two towers from the plates up to the beam's top, the beam between them through the towers' heads)
  const B = TRUSS.box, beamY = height + B / 2, top = height + B, half = width / 2;
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  const members = [
    ...trussMembers([-half, .05, 0], [-half, top, 0], X, Z),
    ...trussMembers([half, .05, 0], [half, top, 0], X, Z),
    ...trussMembers([-half - B / 2, beamY, 0], [half + B / 2, beamY, 0], Y, Z),
  ];
  const tube = new T.CylinderGeometry(1, 1, 1, 7, 1, false);
  const truss = new T.InstancedMesh(tube, alu, members.length);
  const m4 = new T.Matrix4(), q = new T.Quaternion(), up = new T.Vector3(0, 1, 0), dir = new T.Vector3(), pos = new T.Vector3(), scl = new T.Vector3();
  members.forEach((m, i) => {
    dir.set(m.b[0] - m.a[0], m.b[1] - m.a[1], m.b[2] - m.a[2]);
    const L = dir.length();
    q.setFromUnitVectors(up, dir.normalize());
    pos.set((m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2, (m.a[2] + m.b[2]) / 2);
    scl.set(m.r, L, m.r);
    truss.setMatrixAt(i, m4.compose(pos, q, scl));
  });
  truss.castShadow = true;
  truss.name = 'trailer:start-truss';
  frame.add(truss);
  for (const sx of [-1, 1]) {
    const foot = new T.Mesh(new T.BoxGeometry(.9, .05, .9), plate);
    foot.position.set(sx * half, .025, 0);
    foot.receiveShadow = true;
    frame.add(foot);
  }
  // (the light bar: a slim black housing under the beam's middle, two short hangers, three columns of a red over a green
  // lamp with a hood over each, on both faces)
  const barW = 3.5, barH = .95, barD = .3, barTop = height - .02, barY = barTop - barH / 2;
  const bar = new T.Mesh(new T.BoxGeometry(barW, barH, barD), black);
  bar.position.set(0, barY, 0);
  bar.castShadow = true;
  frame.add(bar);
  for (const sx of [-1, 1]) {
    const hanger = new T.Mesh(new T.BoxGeometry(.06, .06, .06), black);
    hanger.scale.y = .02 / .06 + 1;
    hanger.position.set(sx * barW * .38, height - .01, 0);
    frame.add(hanger);
  }
  const lampGeo = new T.CircleGeometry(.17, 24), hoodGeo = new T.CylinderGeometry(.205, .205, .11, 20, 1, true, -Math.PI / 2, Math.PI);
  const reds = [], greens = [];
  const OFF_RED = new T.Color(.09, .012, .01), OFF_GREEN = new T.Color(.01, .05, .02);
  // (kept under the ACES shoulder so the lamps read red and green, not white; the bloom still catches them)
  const ON_RED = new T.Color(2.4, .04, .015), ON_GREEN = new T.Color(.04, 2.1, .4);
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 1.05;
    for (const face of [1, -1]) {
      const red = new T.Mesh(lampGeo, new T.MeshBasicMaterial({ color: OFF_RED.clone() }));
      const green = new T.Mesh(lampGeo, new T.MeshBasicMaterial({ color: OFF_GREEN.clone() }));
      const fz = face * (barD / 2 + .004);
      red.position.set(x, barY + .22, fz); green.position.set(x, barY - .22, fz);
      if (face < 0) { red.rotation.y = Math.PI; green.rotation.y = Math.PI; }
      frame.add(red, green);
      reds.push([i, red]); greens.push(green);
      // (a hood over each lamp: half a short tube, open below, on the bar's face)
      for (const ly of [barY + .22, barY - .22]) {
        const hood = new T.Mesh(hoodGeo, black);
        // (the half tube's open side faces down: rotated a quarter turn about x, its axis along the bar's normal)
        hood.rotation.x = -Math.PI / 2;
        hood.position.set(x, ly, face * (barD / 2 + .055));
        frame.add(hood);
      }
    }
  }
  scene.add(group);
  let last = '';
  return {
    group,
    /** Per drawn frame: the race's phase and its tick in the phase. */
    update(phase, t) {
      const l = lampsAt(phase, t), key = l.reds + ':' + l.green;
      if (key === last) return l;
      last = key;
      for (const [i, m] of reds) m.material.color.copy(i < l.reds ? ON_RED : OFF_RED);
      for (const m of greens) m.material.color.copy(l.green ? ON_GREEN : OFF_GREEN);
      return l;
    },
    info: () => ({ at, width: +width.toFixed(2), mid: [+mid.x.toFixed(1), +mid.z.toFixed(1)], lamps: last, members: members.length }),
    dispose() { scene.remove(group); },
  };
}
