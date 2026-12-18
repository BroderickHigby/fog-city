// Marina Green's kites as the web game flies them: waterfront/marina-boulevard/index.js createKites
// (made by marina-houses/index.js with the boulevard, on high quality, stepped by its update(viewer)
// once a frame with the camera). Where each kite is at a time is the game's own kites.mjs kitePose;
// what createKites' update does with it (the kite's place and turn, each line sagging from its reel
// to the bridle, each tail streaming downwind with a wave along it) and the boulevard's update
// (flying within 1,700 m of the Green, not at night, at most 40 times a second on the page's clock)
// are mirrored here under the drift guard (tests/drift-guard.spec-node.mjs), and held to the game's
// own createKites run in Node (tools/game-kites.mjs; tests/kites.spec-node.mjs).
//
// The app draws them as it draws the park's props: every piece a copy of its shape moved by a basis
// and a place (KITE_PART numbers a piece, as core/park-life.mjs packs a prop): each kite its own
// shape (kiteGeometry's), a tail a run of ribbon pieces from node to node (half a piece in each
// colour where the game's colour turns between two nodes, a blend there), a line eight cords a kite
// (the game's lines a pixel wide) and the stakes with their reels one shape.
import { Euler, Matrix4, Vector3, Color } from 'three';
import { KITES, WIND, kitePose } from '../../waterfront/marina-boulevard/kites.mjs';
import { cordBasis } from './cords.mjs';

/** index.js createKites: segments a line, nodes a tail. */
export const KITE_SEGMENTS = 8;
export const KITE_TAIL_NODES = 12;
/** The kinds a piece names: each kite's own shape, then a tail's ribbon piece, a line's cord and the stakes. */
export const KITE_KINDS = Object.freeze([...KITES.map((_, i) => `kite-${i}`), 'tail', 'line', 'stakes']);
/** The numbers a piece takes in kitesPacked: kind, tint, basis columns X, Y, Z and place (world). */
export const KITE_PART = 14;
/** index.js createMarinaBoulevard update: the Green's centre, the reach the kites fly within, at most 40 updates a second. */
export const KITES_VIEW = Object.freeze({ centre: [-4000, -1215], reachM: 1700, every: 1 / 40 });
/** The stakes' shape is written about this point (the export takes it from the game's stake geometry). */
export const STAKES_ORIGIN = Object.freeze([KITES_VIEW.centre[0], 0, KITES_VIEW.centre[1]]);
/** A tail's ribbon faces this way (index.js: its normals, one for every corner). */
export const TAIL_NORMAL = Object.freeze([-WIND[1], 0.35, WIND[0]]);

const hexLinear = (hex) => { const c = new Color(hex); return [c.r, c.g, c.b]; };

/** The tails as createKites lays them: a delta's two, another kite's one if it has a tail; each node's colour. */
export function kiteTails() {
  const tails = [];
  KITES.forEach((kite, i) => {
    const count = kite.kind === 'delta' ? 2 : kite.tail ? 1 : 0, nodes = KITE_TAIL_NODES;
    for (let k = 0; k < count; k++) {
      tails.push({ owner: i, side: count === 2 ? (k ? 1 : -1) : 0, nodes, phase: i * 1.7 + k,
        colours: Array.from({ length: nodes }, (_, j) => kite.colors[(j >> 1) % kite.colors.length]) });
    }
  });
  return tails;
}

/** The tails' colours (linear, as the game's vertex colours hold them), in order of first use: a tail piece's tint names one. */
export function kiteTints() {
  const seen = [];
  for (const t of kiteTails()) for (const hex of t.colours) if (!seen.includes(hex)) seen.push(hex);
  return { hex: seen, linear: seen.map(hexLinear) };
}

/**
 * The kites over the Green. `ground(x, z)`: the game's road ground (main.js `ground`, roadGround),
 * under each reel's stake. step(now, viewer) as the boulevard's update with the page's clock (s) and
 * the camera; packed() the pieces as the last update left them (none while they don't fly).
 */
export function createKites({ ground, low = false } = {}) {
  const kites = low ? [] : KITES.map((kite, i) => ({ kite, i, gy: ground(...kitePose(kite, i, 0).anchor) + 0.3 }));
  const tails = low ? [] : kiteTails();
  const tints = kiteTints();
  const euler = new Euler(), local = new Vector3(), down = new Vector3(), matrix = new Matrix4();
  const shown = kites.map(() => ({ position: [0, 0, 0], basis: new Float64Array(16), line: [] }));
  const ribbons = tails.map((t) => ({ ...t, nodes: new Float64Array(t.nodes * 3), width: 0 }));
  let last = -1, flying = false, updated = false;

  function update(t) {
    kites.forEach(({ kite, gy }, i) => {
      const pose = kitePose(kite, i, t);
      const s = shown[i];
      s.position = [pose.x, gy + pose.y, pose.z];
      euler.set(pose.pitch, pose.yaw + Math.PI, pose.roll, 'YXZ');
      s.basis.set(matrix.makeRotationFromEuler(euler).elements);
      s.euler = euler.clone();
      // (the line sags a little below the straight run from the reel to the bridle)
      const ax = pose.anchor[0], ay = gy + .34, az = pose.anchor[1];
      const at = (u) => { const sag = kite.line * .05 * 4 * u * (1 - u); return [ax + (pose.x - ax) * u, ay + (gy + pose.y - ay) * u - sag, az + (pose.z - az) * u]; };
      s.line = Array.from({ length: KITE_SEGMENTS + 1 }, (_, j) => at(j / KITE_SEGMENTS));
    });
    for (const tail of ribbons) {
      const kite = KITES[tail.owner], s = kite.span, k = shown[tail.owner];
      // (the tail leaves the bottom of the kite, streams downwind and hangs; a wave runs along it)
      local.set(tail.side * .3 * s, kite.kind === 'delta' ? -.28 * s : -.62 * s, 0).applyEuler(k.euler).add(new Vector3(...k.position));
      down.set(WIND[0] * .55, -.78, WIND[1] * .55).normalize();
      const step = kite.tail / (KITE_TAIL_NODES - 1), width = Math.max(.07, s * .045);
      for (let j = 0; j < KITE_TAIL_NODES; j++) {
        const wave = Math.sin(j * .9 - t * 5.2 + tail.phase) * .1 * j * step + Math.sin(j * .35 - t * 1.9 + tail.phase) * .06 * j * step;
        const x = local.x + down.x * j * step - WIND[1] * wave, y = local.y + down.y * j * step, z = local.z + down.z * j * step + WIND[0] * wave;
        tail.nodes.set([x, y, z], j * 3);
      }
      tail.width = width;
    }
    updated = true;
  }

  return {
    /** marina-boulevard/index.js update(viewer), its kites' part, with the page's clock `now` (s). */
    step(now, viewer) {
      if (!kites.length) return;
      flying = Math.hypot(viewer.x - KITES_VIEW.centre[0], viewer.z - KITES_VIEW.centre[1]) < KITES_VIEW.reachM;
      if (!flying) return;
      if (now - last < KITES_VIEW.every) return;
      last = now; update(now);
    },
    get flying() { return flying && updated; },
    info: () => ({ source: 'waterfront/marina-boulevard/index.js createKites', kinds: KITE_KINDS, part: KITE_PART, kites: kites.length,
      tails: tails.length, segments: KITE_SEGMENTS, tints: { tail: tints.linear } }),
    /** The pieces now, KITE_PART numbers each: the kites, the tails' pieces, the lines' cords and the stakes. */
    packed() {
      if (!flying || !updated) return new Float64Array(0);
      const out = [];
      const put = (kind, tint, X, Y, Z, P) => out.push(kind, tint, ...X, ...Y, ...Z, ...P);
      shown.forEach((s, i) => { const e = s.basis; put(i, 0, [e[0], e[1], e[2]], [e[4], e[5], e[6]], [e[8], e[9], e[10]], s.position); });
      const tail = KITE_KINDS.indexOf('tail'), line = KITE_KINDS.indexOf('line'), stakes = KITE_KINDS.indexOf('stakes');
      const Y = (w) => [0, w, 0];
      for (const r of ribbons) {
        const node = (j) => [r.nodes[j * 3], r.nodes[j * 3 + 1], r.nodes[j * 3 + 2]];
        for (let j = 0; j + 1 < KITE_TAIL_NODES; j++) {
          const a = node(j), b = node(j + 1), ta = tints.hex.indexOf(r.colours[j]), tb = tints.hex.indexOf(r.colours[j + 1]);
          if (ta === tb) { put(tail, ta, [b[0] - a[0], b[1] - a[1], b[2] - a[2]], Y(r.width), TAIL_NORMAL, a); continue; }
          // (the game blends the two colours along the piece; here half a piece in each)
          const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
          put(tail, ta, [m[0] - a[0], m[1] - a[1], m[2] - a[2]], Y(r.width), TAIL_NORMAL, a);
          put(tail, tb, [b[0] - m[0], b[1] - m[1], b[2] - m[2]], Y(r.width), TAIL_NORMAL, m);
        }
      }
      for (const s of shown) for (let j = 0; j < KITE_SEGMENTS; j++) { const [X, Yc, Z] = cordBasis(s.line[j], s.line[j + 1]); put(line, 0, X, Yc, Z, s.line[j]); }
      put(stakes, 0, [1, 0, 0], [0, 1, 0], [0, 0, 1], STAKES_ORIGIN);
      return Float64Array.from(out);
    },
    /** The last update as the game's meshes hold it, for the tests: each kite's place and turn, the lines' points, the tails' nodes and widths. */
    frame: () => ({ kites: shown.map((s) => ({ position: s.position, basis: [...s.basis] })), lines: shown.map((s) => s.line),
      tails: ribbons.map((r) => ({ nodes: [...r.nodes], width: r.width })) }),
  };
}
