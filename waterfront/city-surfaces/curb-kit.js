// Street-corner kit: curb ramp with a truncated-dome warning panel, driveway apron,
// straight curb-and-gutter, 3.05 m corner return and a curb-opening drain inlet.
// Files: public/models/street-furniture/curb-kit/<piece>.glb and <piece>_lod1.glb.
// Every piece: origin on the curb line (foot of the curb face) at road level, +X along the
// curb, +Z toward the sidewalk, +Y up, a real 0.15 m curb face and 0.45 m gutter pan.
// Nothing calls this module yet. See work/x-curb-ramps/ADOPT.md for the hookup.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { CURB_HEIGHT, CURB_BASE_LIFT } from '../curbs.mjs';

export const CURB_KIT_PIECES = Object.freeze([
  'curb-ramp', 'curb-driveway', 'curb-straight', 'curb-corner', 'curb-inlet',
]);
/** Kit sidewalk top above the kit origin (road level), metres. */
export const KIT_TOP = 0.165;
/** The asphalt ribbon sits this far above the drawn ground (tile-geometry lifts). */
const ASPHALT_LIFT = 0.20;
/** The game's strip top is 0.185 m above the asphalt. Stretch the kit in Y to meet it. */
export const KIT_SCALE_Y = (CURB_BASE_LIFT + CURB_HEIGHT - ASPHALT_LIFT) / KIT_TOP;

/** Load both LODs of each piece. Resolves to { kit, place(name, at) }. */
export async function loadCurbKit({
  root = CITY_ASSET_ROOT + 'models/street-furniture/curb-kit/',
  pieces = CURB_KIT_PIECES,
  lodDistance = 35,
} = {}) {
  const loader = new GLTFLoader();
  const kit = new Map();
  await Promise.all(pieces.map(async name => {
    const [hi, lo] = await Promise.all([
      loader.loadAsync(`${root}${name}.glb`),
      loader.loadAsync(`${root}${name}_lod1.glb`),
    ]);
    // LOD1 has the same UVs and material names: reuse the LOD0 materials so the textures load once.
    const byName = new Map();
    hi.scene.traverse(o => { if (o.isMesh) byName.set(o.material.name, o.material); });
    lo.scene.traverse(o => { if (o.isMesh && byName.has(o.material.name)) { o.material.dispose(); o.material = byName.get(o.material.name); } });
    for (const g of [hi.scene, lo.scene]) {
      g.traverse(o => { if (o.isMesh) { o.receiveShadow = true; o.castShadow = false; } });
    }
    kit.set(name, { hi: hi.scene, lo: lo.scene, extras: hi.scene.children[0]?.userData ?? {} });
  }));
  return { kit, place: (name, at) => placeCurbPiece(kit, name, at, lodDistance) };
}

/**
 * One piece on a curb sample from curbs.mjs: at = { x, z, nx, nz, y } with y the curb base
 * (drawn ground + CURB_BASE_LIFT) and (nx, nz) pointing from the kerb line into the sidewalk.
 * The piece's +X then runs along (nz, -nx). Every piece is symmetric in X except the corner,
 * whose origin is the start of the arc and which turns toward the sidewalk side.
 */
export function placeCurbPiece(kit, name, at, lodDistance = 35) {
  const piece = kit.get(name);
  if (!piece) throw new Error(`curb kit: no piece ${name}`);
  const lod = new T.LOD();
  lod.addLevel(piece.hi.clone(), 0);
  lod.addLevel(piece.lo.clone(), lodDistance);
  lod.position.set(at.x, at.y - (CURB_BASE_LIFT - ASPHALT_LIFT), at.z);
  lod.rotation.y = Math.atan2(at.nx, at.nz);
  lod.scale.y = KIT_SCALE_Y;
  lod.name = 'curb-kit:' + name;
  lod.userData.curbKit = { name, ...piece.extras };
  return lod;
}

/**
 * Where a run of curb segments stops (a junction mouth or a crosswalk gap).
 * Returns curb samples with (ux, uz) pointing out of the run, for ramp placement.
 */
export function curbRunEnds(segments, gap = 0.5) {
  const ends = [];
  const unit = s => ({ ux: s.dx / s.len, uz: s.dz / s.len });
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i], prev = segments[i - 1], next = segments[i + 1];
    const joinsPrev = prev && prev.edge === s.edge && Math.hypot(prev.b.x - s.a.x, prev.b.z - s.a.z) < gap;
    const joinsNext = next && next.edge === s.edge && Math.hypot(s.b.x - next.a.x, s.b.z - next.a.z) < gap;
    const u = unit(s);
    if (!joinsPrev) ends.push({ ...s.a, ux: -u.ux, uz: -u.uz, end: 'start', edge: s.edge });
    if (!joinsNext) ends.push({ ...s.b, ux: u.ux, uz: u.uz, end: 'end', edge: s.edge });
  }
  return ends;
}
