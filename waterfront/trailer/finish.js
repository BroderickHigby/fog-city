// The taxi wins (S36, ?trailer=taxi-wins, preset kind 'finish'): the game side of finish.mjs. Staged through the race's own
// test hooks (?perf): the north course with its grid on Marina Blvd (gridStart), held until the roll (gridHold); the six
// others but the preset's rivals off the course (fieldKeep), the rivals drawn on the script (fieldPin), Dax out (index.js
// outOfRace), the street traffic off it, the boost cells and arrows hidden (quiet), a full NOS meter (boostFill) and the
// stunt drift tune for the slide (stunt). The NOS press also gets the blue flash of a bottle at the taxi's tail (nosFlash).
// The race counts the line, ends, shows its banner and its result card (1st, +$1,000) as in the game.
// The game's own finish gate (two posts and a banner) gives way to a truss gantry over the whole boulevard with a
// chequered banner on both faces: trailer only.
import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';
import { pathAhead } from './presets.mjs';
import { finishInput, createRivals, packAt, lineAt } from './finish.mjs';
import { trussMembers, TRUSS } from './start-lights.js';
import { STUNT } from '../race/drift.mjs';
import { makeCar } from '../../src/sim/car.ts';

const HZ = 60;
const waitFor = (test, ms = 120000) => new Promise((resolve, reject) => {
  const t0 = Date.now();
  const poll = () => { try { if (test()) return resolve(true); } catch {} if (Date.now() - t0 > ms) return reject(Error('timed out')); setTimeout(poll, 100); };
  poll();
});

export function createFinish({ scene, race, preset, groundAt, shot, get }) {
  const plan = { ...preset.taxi, lane: preset.taxi.lane, finishAlong: preset.finishAlong, go: preset.go };
  const rivals = createRivals({ ...preset, nos: plan.nos });
  const st = { released: new Set(), nosT: null };
  let arch = null, flashed = false, staged = false, gateHidden = 0;
  const along = (p) => pathAhead(preset.centre, p.x, p.z, 0).along;
  const shotT = () => (shot.rollTick === null ? 0 : (get().simTick - shot.rollTick) / HZ);

  /** The rivals this tick (race test fieldPin): stepped once a tick against the taxi, drawn as cars. */
  function pin(key, tick) {
    const g = get(), c = g.car;
    rivals.step(tick, { along: along(c), v: Math.hypot(c.speed ?? 0, c.lateral ?? 0), t: shot.phase === 'rolling' || shot.phase === 'done' ? shotT() : 0 });
    const p = rivals.pose(key);
    if (!p) return null;
    const car = { ...makeCar(p.x, p.z, p.heading, groundAt(p.x, p.z)), speed: p.speed, lateral: 0, yawRate: 0 };
    return { car, brake: p.brake };
  }

  async function stage() {
    race.test({ quiet: true });
    race.test({ trafficClear: true });
    race.test({ gridHold: true });
    race.test({ gridStart: preset.grid.start });
    race.test({ course: preset.course ?? 'north' });
    // (the field is made by the race's 'grid' event, after the fade: wait for its cars before keeping two of them)
    await waitFor(() => race.info().phase === 'grid' && race.info().field.cars.length > 0);
    race.test({ fieldKeep: preset.rivals.map((r) => r.key) });
    race.test({ stunt: STUNT });
    race.test({ boostFill: 100 });
    race.test({ fieldPin: pin });
    arch = createArch(scene, { centre: preset.centre, at: preset.finishAlong, groundAt, ...(preset.arch ?? {}) });
    staged = true;
  }
  /** The taxi on its lane at the grid's line, standing. */
  function placeTaxi(act) {
    const p = lineAt(plan.lane, plan.startAlong, 0);
    act.place({ x: p.x, z: p.z, heading: p.heading, speed: 0 });
  }
  function roll() {
    st.released = new Set(); st.nosT = null; flashed = false;
    race.test({ boostFill: 100 });
    race.test({ gridHold: false });
  }
  /** The taxi's input this tick (index.js's virtual gamepad); the NOS press also fires the blue flash once. */
  function input(car, t) {
    const r = finishInput(car, t, plan, st);
    if (r.boost && !flashed) { flashed = true; race.test({ nosFlash: { back: 2.5, up: .55 } }); }
    return r;
  }
  /** Ground points the shot's cars drive over (parked cars, kerb cars and hydrants are kept off them). */
  function line(step = 2) {
    const out = [];
    const lanes = [preset.taxi.laneOffset ?? -1.2, ...preset.rivals.map((r) => r.lane)];
    for (let a = plan.startAlong - 30; a <= preset.taxi.drift.keys.at(-1).from; a += step * 1.5) for (const c of lanes) out.push(lineAt(preset.centre, a, c));
    const L = preset.taxi.lane, total = pathAhead(L, L[0][0], L[0][1], 1e5).along;
    for (let a = preset.taxi.drift.keys.at(-1).from - 20; a <= total; a += step) { const p = pathAhead(L, L[0][0], L[0][1], a); out.push({ x: p.x, z: p.z }); }
    // (the rivals coast on past the corner)
    for (let a = preset.taxi.drift.keys.at(-1).from; a <= preset.taxi.drift.keys.at(-1).from + 150; a += step * 1.5) for (const r of preset.rivals) out.push(lineAt(preset.centre, a, r.lane));
    return out;
  }
  /** The preload: the stretch, the corner and Baker St, every 45 m, and a fixed camera's eye. */
  function preload(rig) {
    const pts = [];
    for (let a = plan.startAlong - 40; a <= preset.taxi.drift.keys.at(-1).from + 160; a += 45) { const p = lineAt(preset.centre, a, 0); pts.push({ x: p.x, z: p.z }); }
    const L = preset.taxi.lane;
    pts.push({ x: L.at(-2)[0], z: L.at(-2)[1] });
    if (rig.eye) pts.push({ x: rig.eye[0], z: rig.eye[2] });
    return pts;
  }
  function pack() {
    const p = packAt(preset, rivals, preset.taxi.laneOffset ?? 0);
    return p && { ...p, y: groundAt(p.x, p.z) };
  }
  /** Where nobody stands for the take: round a fixed lens (14 m) and in front of it (8 m round points 10 to 40 m out). */
  function peopleZones(rig) {
    if (!rig?.eye || !rig.target) return [];
    const [ex, , ez] = rig.eye, dx = rig.target[0] - ex, dz = rig.target[2] - ez, n = Math.hypot(dx, dz) || 1;
    return [{ x: ex, z: ez, r: 14 }, ...[10, 20, 30, 40].map((k) => ({ x: ex + dx / n * k, z: ez + dz / n * k, r: 8 }))];
  }
  const headingAt = (p) => lineAt(preset.centre, along(p), 0).heading;
  /** Per drawn frame: the game's own gate gives way to the gantry. */
  function frame() {
    if (!staged) return;
    scene.traverse?.((o) => { if (o.name === 'race:finish-gate' && o.visible) { o.visible = false; gateHidden++; } });
  }
  return { stage, placeTaxi, roll, input, line, preload, pack, headingAt, frame, peopleZones,
    info: () => ({ rivals: rivals.info(), nosT: st.nosT, released: [...st.released], flashed, arch: arch?.info() ?? null, gateHidden }) };
}

/** The chequered banner's picture: chequers top and bottom, the race's pink panel with FINISH in the middle. */
function bannerTexture(width) {
  const c = globalThis.document?.createElement('canvas');
  if (!c) return null;
  const W = 2048, H = Math.round(W * 1.25 / width) * 1 || 128;
  c.width = W; c.height = Math.max(96, Math.min(256, H));
  const g = c.getContext('2d'), h = c.height, sq = h / 4;
  for (let i = 0; i * sq < W; i++) for (let j = 0; j < 4; j++) { if (j === 1 || j === 2) continue; g.fillStyle = (i + j) % 2 ? '#f4f1e8' : '#16181a'; g.fillRect(i * sq, j * sq, sq, sq); }
  g.fillStyle = '#16181a'; g.fillRect(0, sq, W, 2 * sq);
  const panel = Math.min(W * .34, 2.4 * h * 2);
  g.fillStyle = '#d4127a'; g.fillRect((W - panel) / 2, sq * .55, panel, sq * 2.9);
  g.fillStyle = '#ffffff'; g.font = `800 ${Math.round(sq * 1.75)}px "Avenir Next", Helvetica, Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('FINISH', W / 2, h / 2 + sq * .05);
  // (the course's name on the black band either side)
  g.font = `700 ${Math.round(sq * .9)}px "Avenir Next", Helvetica, Arial, sans-serif`; g.fillStyle = '#f4f1e8';
  for (const x of [W * .17, W * .83]) g.fillText('MARINA GREEN', x, h / 2);
  const tex = new T.CanvasTexture(c);
  tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = roleAnisotropy('sign',8);
  return tex;
}

/**
 * The finish gantry: a box truss (start-lights.js trussMembers) over the boulevard at the line, towers at span[0] and
 * span[1] m right of the shot's line, the banner under the beam on both faces. Returns { group, info() }.
 */
export function createArch(scene, { centre, at, groundAt, span = [-12.4, 6.6], height = 5.6, banner = 1.25 }) {
  const group = new T.Group();
  group.name = 'trailer:finish-arch';
  const a = lineAt(centre, at, span[0]), b = lineAt(centre, at, span[1]);
  const ya = groundAt(a.x, a.z), yb = groundAt(b.x, b.z), y0 = Math.min(ya, yb);
  const width = Math.hypot(b.x - a.x, b.z - a.z);
  const frame = new T.Group();
  frame.position.set((a.x + b.x) / 2, y0, (a.z + b.z) / 2);
  frame.rotation.y = Math.atan2(-(b.z - a.z), b.x - a.x);
  group.add(frame);
  const alu = new T.MeshStandardMaterial({ color: 0xc3c6ca, roughness: .38, metalness: .85 });
  const plate = new T.MeshStandardMaterial({ color: 0x3a3d42, roughness: .6, metalness: .5 });
  const B = TRUSS.box, beamY = height + B / 2, top = height + B, half = width / 2;
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  // (each tower stands on its own ground: the boulevard falls a little across)
  const fa = ya - y0, fb = yb - y0;
  const members = [
    ...trussMembers([-half, fa + .05, 0], [-half, top, 0], X, Z),
    ...trussMembers([half, fb + .05, 0], [half, top, 0], X, Z),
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
  truss.name = 'trailer:finish-truss';
  frame.add(truss);
  for (const [sx, f] of [[-1, fa], [1, fb]]) {
    const foot = new T.Mesh(new T.BoxGeometry(.9, .05, .9), plate);
    foot.position.set(sx * half, f + .025, 0);
    foot.receiveShadow = true;
    frame.add(foot);
  }
  // (the banner: a thin board under the beam, its picture on both faces)
  const bw = width - B * 2, tex = bannerTexture(bw);
  // (retakes-v1: the faces stood 1 mm off the board and fought it for depth from 70 m and more (the long line lens): pulled
  // toward the camera in depth as well)
  const face = new T.MeshStandardMaterial({ map: tex, roughness: .8, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  const edge = new T.MeshStandardMaterial({ color: 0x16181a, roughness: .8 });
  const board = new T.Mesh(new T.BoxGeometry(bw, banner, .04), edge);
  board.position.set(0, height - banner / 2 - .02, 0);
  board.castShadow = true;
  board.name = 'trailer:finish-banner';
  // (a face on each side, each read the right way round)
  for (const side of [1, -1]) {
    const f = new T.Mesh(new T.PlaneGeometry(bw, banner), face);
    f.position.z = side * .026;
    if (side < 0) f.rotation.y = Math.PI;
    board.add(f);
  }
  frame.add(board);
  scene.add(group);
  return { group, info: () => ({ at, width: +width.toFixed(2), members: members.length, mid: [+((a.x + b.x) / 2).toFixed(1), +((a.z + b.z) / 2).toFixed(1)] }) };
}
