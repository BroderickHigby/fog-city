// The race's NOS cells as the web game draws them (waterfront/race/pickups-view.js createPickupsView),
// made in Node as race/index.js kitOf makes them, on a stand-in page (game-race-fx.mjs) whose canvases
// keep only the pixels put into them: the far cue's picture (the beam's soft column and the road's
// ring) is painted texel by texel with putImageData. Nothing draws. export-scene.mjs takes from it the
// far cue's quads (the game's glowGeometry: the beam, its core and the ring), the picture's alpha, each
// type's colour (the instance colours the game sets) and where the game stands each ring (its tilt to
// the road's slope, the gold cell's larger size); export-reference.mjs drives the same view through
// its update() and collected() to record where the game puts each bottle frame by frame.
import * as T from 'three';
import { createPickupsView, GLOW, BOTTLE } from '../../waterfront/race/pickups-view.js';
import { onPage, alphaOf } from './game-race-fx.mjs';

export const RACE_CELLS_SOURCE = 'waterfront/race/pickups-view.js';

/** The far cue's parts by the game's own `aKind` attribute (glowGeometry: 1 the beam, 2 its core, 0 the ring). */
export const GLOW_KINDS = Object.freeze({ beam: 1, core: 2, ring: 0 });

/**
 * The game's pickups view for `cells` ({ id, type, x, z }) on `ground(x, z)`, in a scene of its own that
 * is not a three Scene (so the game's pass culling, a renderer's, takes no part). Returns the view and,
 * read from it: the far cue's picture alpha, its parts, each type's colour and each cell's ring matrix.
 */
export function gameRaceCells(cells, ground) {
  const scene = { add() {}, environment: null };
  const view = onPage(() => createPickupsView(scene, cells, ground));
  const glow = view.glow;
  const picture = alphaOf(glow.material.map);
  // (the beam, its core and the ring: the merged geometry's triangles, split by their aKind)
  const geo = glow.geometry, kind = geo.attributes.aKind, index = geo.index;
  const parts = {};
  for (const [name, k] of Object.entries(GLOW_KINDS)) {
    const used = new Map(), positions = [], normals = [], uvs = [], indices = [];
    for (let t = 0; t < index.count; t++) {
      const v = index.getX(t);
      if (kind.getX(v) !== k) continue;
      if (!used.has(v)) {
        used.set(v, used.size);
        positions.push(geo.attributes.position.getX(v), geo.attributes.position.getY(v), geo.attributes.position.getZ(v));
        normals.push(geo.attributes.normal.getX(v), geo.attributes.normal.getY(v), geo.attributes.normal.getZ(v));
        uvs.push(geo.attributes.uv.getX(v), geo.attributes.uv.getY(v));
      }
      indices.push(used.get(v));
    }
    if (indices.length !== 6) throw new Error(`the game's far cue: its ${name} is not one quad`);
    const part = new T.BufferGeometry();
    part.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    part.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
    part.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    part.setIndex(indices);
    parts[name] = part;
  }
  // Each type's colour, and each cell's ring as the game stands it (instance order = cells order).
  const colour = {}, rings = [];
  const m = new T.Matrix4(), p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3(), c = new T.Color();
  cells.forEach((cell, i) => {
    glow.getColorAt(i, c);
    const rgb = [c.r, c.g, c.b];
    if (colour[cell.type] && colour[cell.type].some((v, j) => v !== rgb[j])) throw new Error(`the game's ${cell.type} cells glow in more than one colour`);
    colour[cell.type] = rgb;
    glow.getMatrixAt(i, m);
    m.decompose(p, q, s);
    rings.push({ id: cell.id, type: cell.type, position: p.toArray(), turn: [q.x, q.y, q.z, q.w], scale: s.x });
  });
  return { view, picture, parts, colour, rings, GLOW, BOTTLE };
}

/** The game hides an instance with a matrix of scale 0 (makeScale(0, 0, 0): all zero but its last element). */
const hidden = (m) => m.elements.every((v, i) => (i === 15 ? v === 1 : v === 0));

/**
 * Where the game's view puts each bottle now: for each cell (in `cells` order) its position, turn
 * (x, y, z, w) and size, or null where the game hides it.
 */
export function bottlesNow(view, cells) {
  const meshes = new Map(view.group.children.filter((c) => c.name.startsWith('race:pickups:') && c !== view.glow).map((c) => [c.name.slice('race:pickups:'.length), c]));
  const at = new Map();
  const m = new T.Matrix4(), p = new T.Vector3(), q = new T.Quaternion(), s = new T.Vector3();
  return cells.map((cell) => {
    const mesh = meshes.get(cell.type);
    const i = at.get(cell.type) ?? 0;
    at.set(cell.type, i + 1);
    mesh.getMatrixAt(i, m);
    if (hidden(m)) return null;
    m.decompose(p, q, s);
    return { position: p.toArray(), turn: [q.x, q.y, q.z, q.w], scale: s.x };
  });
}

/** Whether the game's view now shows the far cue over each cell (in `cells` order). */
export function glowsNow(view, cells) {
  const m = new T.Matrix4();
  return cells.map((_, i) => { view.glow.getMatrixAt(i, m); return !hidden(m); });
}

export { GLOW, BOTTLE };
