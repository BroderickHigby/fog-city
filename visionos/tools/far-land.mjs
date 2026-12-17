// The land round the bay for the app's far view (far-land.fcm): the game's own landform geometry
// (waterfront/art/landforms.js buildLandGeometry, each mass as the game builds it) wearing the
// pictures capture-landforms.mjs rendered from the game's land material, one set of pictures for
// each eye along the course.
//
//   top      uv from the mass's picture from above: u east from its corner, v north (uvOrigin bottom-left)
//   palette  each triangle on a vertex trio of its own, its uvs on its own texel of the palette
//
// Every vertex stands where the game has it, in true metres. The game's vertex shader then lowers it
// by the Earth's curvature and pulls land past a knee toward the eye along its own view ray, so that
// all of it sits inside the far plane (landforms.js VERTEX, its uLandFit set by atmosphere.js
// update from the camera's far). The app does the same to these vertices on the CPU, with the
// water's and the land's shares of the far plane the game uses (LAND_FIT) and its sky's dome as the
// far plane's reach: the scene records them.
import { readLandforms, landGeometry, stationEyes } from './capture-landforms.mjs';
import { EARTH_EFFECTIVE_RADIUS } from '../../waterfront/art/landforms.js';
import { writeFCMesh } from './fcmesh.mjs';

export const FAR_LAND_FILE = 'far-land.fcm';
/**
 * The game's fit of the far land and the water to its far plane (atmosphere.js update: the water's
 * disc reaches `far * water`, the land is pulled within `far * land`, from a knee at `knee` of that),
 * the Earth's radius with refraction its vertex shader lowers the land by, and the app's own share
 * of its sky's dome the water reaches (the far plane is then `skyRadius * skyShare / water`).
 */
export const LAND_FIT = Object.freeze({ water: 0.985, land: 0.955, knee: 0.63, earthRadius: EARTH_EFFECTIVE_RADIUS, skyShare: 0.99 });

/** The far plane, water radius, knee and reach of the land for a sky dome of `skyRadius` metres, as the app works them out. */
export function landFit(skyRadius, fit = LAND_FIT) {
  const far = skyRadius * fit.skyShare / fit.water;
  const maxR = far * fit.land;
  return { far, waterRadius: far * fit.water, knee: maxR * fit.knee, maxR, earthRadius: fit.earthRadius };
}

/** Where the game's vertex shader draws a vertex at `p` for an eye at `eye` (landforms.js VERTEX): [x, y, z]. */
export function placeLand(p, eye, fit) {
  const rx = p[0] - eye[0], rz = p[2] - eye[2];
  let ry = p[1] - eye[1];
  const dh = Math.hypot(rx, rz);
  ry -= dh * dh / (2 * fit.earthRadius);
  const a = fit.maxR - fit.knee;
  const dc = dh > fit.knee ? fit.knee + a * (1 - Math.exp(-(dh - fit.knee) / a)) : dh;
  const k = dc / Math.max(dh, 1e-3);
  return [eye[0] + rx * k, eye[1] + ry * k, eye[2] + rz * k];
}

function topPart(geo, m) {
  const n = geo.vertices, uvs = new Float32Array(n * 2), w = m.width * m.texelM, h = m.height * m.texelM;
  for (let i = 0; i < n; i++) {
    uvs[i * 2] = (geo.positions[i * 3] - m.x0) / w;
    uvs[i * 2 + 1] = 1 - (geo.positions[i * 3 + 2] - m.z0) / h;
  }
  return { positions: geo.positions, normals: geo.normals, uvs, indices: geo.index };
}

function palettePart(geo, m) {
  const t = geo.triangles, positions = new Float32Array(t * 9), normals = new Float32Array(t * 9), uvs = new Float32Array(t * 6), indices = new Uint32Array(t * 3);
  for (let i = 0; i < t; i++) {
    const u = ((i % m.width) + 0.5) / m.width, v = 1 - (Math.floor(i / m.width) + 0.5) / m.height;
    for (let c = 0; c < 3; c++) {
      const src = geo.index[i * 3 + c], dst = i * 3 + c;
      for (let k = 0; k < 3; k++) { positions[dst * 3 + k] = geo.positions[src * 3 + k]; normals[dst * 3 + k] = geo.normals[src * 3 + k]; }
      uvs[dst * 2] = u; uvs[dst * 2 + 1] = v;
      indices[dst] = dst;
    }
  }
  return { positions, normals, uvs, indices };
}

/** far-land.fcm and the scene's record of it; null when no pictures were captured. */
export async function farLandPack(slice) {
  const got = readLandforms();
  if (!got) return null;
  const { record, files } = got;
  const eyes = stationEyes(slice);
  if (JSON.stringify(eyes) !== JSON.stringify(record.eyes)) throw new Error('far land: the course moved since its pictures were drawn (run node visionos/tools/capture-landforms.mjs)');
  const images = [], materials = [], nodes = [], masses = [];
  for (const m of record.masses) {
    const geo = await landGeometry(m.id);
    if (geo.hash !== m.geometry) throw new Error(`far land: the game's ${m.id} is not the one its pictures were drawn on (run node visionos/tools/capture-landforms.mjs)`);
    const first = materials.length;
    const names = m.stations.map((st, k) => {
      images.push({ bytes: files.get(st.file), mime: st.file.endsWith('.jpg') ? 'image/jpeg' : 'image/png', name: st.file });
      const name = `land-${m.id}-${k}`;
      materials.push({ name, base: [1, 1, 1, 1], baseTex: images.length - 1, unlit: true, wrap: 'clamp', ...(m.kind === 'palette' ? { filter: 'nearest' } : {}), land: m.id, station: k });
      return name;
    });
    const part = m.kind === 'palette' ? palettePart(geo, m) : topPart(geo, m);
    const node = `land-${m.id}`;
    nodes.push({ name: node, parts: [{ material: first, ...part }] });
    // (how near and far the mass comes to the course, for the app's choice of how often to place it again)
    let near = Infinity, far = 0;
    for (const e of eyes) for (let i = 0; i < geo.vertices; i++) {
      const d = Math.hypot(geo.positions[i * 3] - e[0], geo.positions[i * 3 + 2] - e[2]);
      if (d < near) near = d; if (d > far) far = d;
    }
    masses.push({ id: m.id, node, kind: m.kind, materials: names, vertices: part.positions.length / 3, triangles: part.indices.length / 3, nearM: Math.round(near), farM: Math.round(far) });
  }
  const bytes = writeFCMesh({ materials, images, nodes, meta: { kind: 'far-land' } });
  return {
    bytes,
    view: {
      file: FAR_LAND_FILE, source: 'waterfront/art/landforms.js buildLandGeometry, in the pictures of visionos/tools/capture-landforms.mjs (Resources/Landforms)',
      stations: eyes, fit: LAND_FIT, weather: record.weather, masses,
    },
  };
}
