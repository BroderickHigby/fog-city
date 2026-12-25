// The mixer's props (waterfront/mixer): the bar tent, the counter, the coffee cart, the photo wall, the hedge
// planters, the check-in desk, the high-top tables, the patio heaters and a string of warm bulbs, all built in code
// from place.mjs's footprints and merged by material: six draw calls in all (closed solids drawn one side, the open
// shells both sides). Nothing named, no logos: the cart shows a cup, the photo wall a plain repeat of diamonds, the
// desk's sign slot is empty.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PROPS, TENT, TENT_SIZE, propById } from './place.mjs';

const CREAM = '#ece4d2', CANVAS = '#d9cfb8', WOOD = '#7b5b3d', WOOD_DARK = '#5a4130', GREEN = '#3f6b3c', GREEN_DARK = '#2f5530';
const STEEL = '#3a3f44', CLOTH = '#f2f0ea', TEAL = '#2f4a55', GLASS = '#cfe3e8', AMBER = '#e0a040';

/** A geometry with only position, normal and a vertex color, moved by `m`. */
function part(parts, geometry, color, m) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (m) g.applyMatrix4(m);
  const c = new T.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new T.BufferAttribute(a, 3));
  parts.push(g);
  if (g !== geometry) geometry.dispose();
}
const at = (x, y, z, yaw = 0, sx = 1, sy = 1, sz = 1) => new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), yaw), new T.Vector3(sx, sy, sz));

/** A canvas texture: the cart's cup, or the photo wall's repeat. */
function canvasTexture(kind) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (kind === 'cup') {
    g.fillStyle = TEAL; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#f4ead8';
    g.beginPath(); g.arc(64, 64, 50, 0, Math.PI * 2); g.fill();
    g.fillStyle = TEAL;
    g.fillRect(40, 50, 40, 36);
    g.beginPath(); g.arc(84, 64, 10, -Math.PI / 2, Math.PI / 2); g.lineWidth = 5; g.strokeStyle = TEAL; g.stroke();
    g.fillRect(34, 88, 52, 5);
    // (steam)
    g.lineWidth = 4;
    for (const x of [52, 64, 76]) { g.beginPath(); g.moveTo(x, 44); g.bezierCurveTo(x - 6, 36, x + 6, 30, x, 22); g.stroke(); }
  } else {
    g.fillStyle = '#21364a'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = 'rgba(236,228,210,.55)';
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const cx = 16 + x * 32 + (y % 2) * 16, cy = 16 + y * 32;
      g.beginPath(); g.moveTo(cx, cy - 6); g.lineTo(cx + 6, cy); g.lineTo(cx, cy + 6); g.lineTo(cx - 6, cy); g.closePath(); g.fill();
    }
  }
  const t = new T.CanvasTexture(c);
  t.colorSpace = T.SRGBColorSpace;
  if (kind !== 'cup') { t.wrapS = t.wrapT = T.RepeatWrapping; }
  return t;
}

/**
 * Build the venue. `ground(x, z)`: the city's ground height. Returns { group, bulbs (the warm lights' positions),
 * dispose(), info() }; the group starts hidden (index.js shows it when the camera is near).
 */
export function createProps(ground) {
  const group = new T.Group();
  group.name = 'mixer:props';
  group.visible = false;
  const solid = [], thin = [], board = [], sign = [];
  const y0 = (x, z) => { const y = Number(ground?.(x, z)); return Number.isFinite(y) ? y : 0; };
  const tentY = y0(TENT.x, TENT.z);
  for (const p of PROPS) {
    const y = p.kind.startsWith('tent') || p.kind === 'counter' ? tentY : y0(p.x, p.z);
    const yaw = -(p.a ?? 0); // (place.mjs turns from +x toward +z; three.js turns about +y from +x toward -z)
    if (p.kind === 'tent-wall') {
      part(solid, new T.BoxGeometry(p.hu * 2, p.h, p.hv * 2), CANVAS, at(p.x, y + p.h / 2, p.z, yaw));
    } else if (p.kind === 'counter') {
      part(solid, new T.BoxGeometry(p.hu * 2, p.h - 0.05, p.hv * 2), WOOD, at(p.x, y + (p.h - 0.05) / 2, p.z));
      part(solid, new T.BoxGeometry(p.hu * 2 + 0.1, 0.05, p.hv * 2 + 0.06), WOOD_DARK, at(p.x, y + p.h - 0.025, p.z));
      // (bottles and glasses on the counter)
      for (let i = 0; i < 5; i++) {
        const z = p.z - p.hv + 0.35 + i * 0.45, bottle = i % 2 === 0;
        part(solid, new T.CylinderGeometry(bottle ? 0.035 : 0.03, bottle ? 0.035 : 0.025, bottle ? 0.28 : 0.1, 8), bottle ? '#3d6b4f' : GLASS, at(p.x, y + p.h + (bottle ? 0.14 : 0.05), z));
      }
    } else if (p.kind === 'cart') {
      part(solid, new T.BoxGeometry(p.hu * 2, 1.0, p.hv * 2), TEAL, at(p.x, y + 0.75, p.z, yaw));
      part(solid, new T.BoxGeometry(p.hu * 2 + 0.08, 0.06, p.hv * 2 + 0.08), WOOD, at(p.x, y + 1.28, p.z, yaw));
      for (const su of [-1, 1]) for (const sv of [-1, 1]) part(solid, new T.CylinderGeometry(0.25, 0.25, 0.08, 14).rotateX(Math.PI / 2), STEEL, at(p.x + su * (p.hu - 0.4), y + 0.25, p.z + sv * (p.hv + 0.04), yaw));
      // (the awning on four poles)
      for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) part(solid, new T.CylinderGeometry(0.025, 0.025, 0.95, 6), STEEL, at(p.x + su * (p.hu - 0.08), y + 1.75, p.z + sv * (p.hv - 0.08)));
      part(solid, new T.BoxGeometry(p.hu * 2 + 0.3, 0.06, p.hv * 2 + 0.5), CREAM, at(p.x, y + p.h, p.z, yaw));
      part(solid, new T.CylinderGeometry(0.12, 0.1, 0.28, 10), STEEL, at(p.x - 0.6, y + 1.45, p.z)); // (the urn)
      // the cup on both long sides
      for (const s of [-1, 1]) part(sign, new T.PlaneGeometry(0.7, 0.7).rotateY(s < 0 ? Math.PI : 0), '#ffffff', at(p.x, y + 0.75, p.z + s * (p.hv + 0.005)));
    } else if (p.kind === 'photo-wall') {
      part(board, new T.BoxGeometry(p.hu * 2, p.h - 0.1, p.hv * 2), '#ffffff', at(p.x, y + 0.1 + (p.h - 0.1) / 2, p.z, yaw));
      for (const s of [-1, 1]) part(solid, new T.BoxGeometry(0.7, 0.06, 0.12), STEEL, at(p.x, y + 0.03, p.z + s * (p.hv - 0.1)));
    } else if (p.kind === 'hedge') {
      part(solid, new T.BoxGeometry(p.hu * 2, 0.55, p.hv * 2), WOOD_DARK, at(p.x, y + 0.275, p.z, yaw));
      part(solid, new T.BoxGeometry(p.hu * 2 - 0.08, p.h - 0.55, p.hv * 2 - 0.06), GREEN, at(p.x, y + 0.55 + (p.h - 0.55) / 2, p.z, yaw));
      part(solid, new T.BoxGeometry(p.hu * 2 - 0.16, 0.12, p.hv * 2 - 0.14), GREEN_DARK, at(p.x, y + p.h + 0.04, p.z, yaw));
    } else if (p.kind === 'checkin') {
      part(solid, new T.BoxGeometry(p.hu * 2, p.h, p.hv * 2), CLOTH, at(p.x, y + p.h / 2, p.z, yaw));
      part(solid, new T.BoxGeometry(0.24, 0.02, 0.18), '#22262a', at(p.x, y + p.h + 0.01, p.z + 0.2, yaw)); // (the tablet)
      // (a sign stand by the desk: its slot is empty)
      part(solid, new T.CylinderGeometry(0.02, 0.02, 1.3, 6), STEEL, at(p.x - 0.9, y + 0.65, p.z + 0.9));
      part(solid, new T.BoxGeometry(0.03, 0.5, 0.36), '#f4f1e8', at(p.x - 0.9, y + 1.35, p.z + 0.9, yaw));
    } else if (p.kind === 'table') {
      // (a high-top in a stretch cover: wide foot, narrow waist, the top's rim)
      const r = p.r, hh = p.h - 0.04, profile = [[0.8, 0], [0.62, 0.08], [0.3, 0.42], [0.24, 0.55], [0.34, 0.78], [0.7, 0.93], [1, 1]];
      part(thin, new T.LatheGeometry(profile.map(([u, v]) => new T.Vector2(u * r, v * hh)), 16), CLOTH, at(p.x, y, p.z));
      part(solid, new T.CylinderGeometry(r, r, 0.04, 16), CLOTH, at(p.x, y + p.h - 0.02, p.z));
      part(solid, new T.CylinderGeometry(0.032, 0.026, 0.12, 8), GLASS, at(p.x + 0.1, y + p.h + 0.06, p.z - 0.05));
    } else if (p.kind === 'heater') {
      part(solid, new T.CylinderGeometry(0.25, 0.28, 0.1, 14), STEEL, at(p.x, y + 0.05, p.z));
      part(solid, new T.CylinderGeometry(0.05, 0.05, p.h - 0.2, 8), STEEL, at(p.x, y + (p.h - 0.2) / 2, p.z));
      part(thin, new T.ConeGeometry(0.42, 0.22, 16, 1, true).rotateX(Math.PI), STEEL, at(p.x, y + p.h, p.z));
      part(thin, new T.CylinderGeometry(0.11, 0.11, 0.18, 10, 1, true), AMBER, at(p.x, y + p.h - 0.22, p.z));
    }
  }
  // the tent: four corner poles, a pyramid roof over the walls, a short valance across the open east side
  const h = TENT_SIZE.half;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) part(solid, new T.CylinderGeometry(0.035, 0.035, TENT_SIZE.wall, 6), '#d8d3c8', at(TENT.x + sx * h, tentY + TENT_SIZE.wall / 2, TENT.z + sz * h));
  part(thin, new T.ConeGeometry(h * Math.SQRT2 + 0.12, TENT_SIZE.peak - TENT_SIZE.wall, 4, 1, true).rotateY(Math.PI / 4), CREAM, at(TENT.x, tentY + (TENT_SIZE.peak + TENT_SIZE.wall) / 2, TENT.z));
  part(solid, new T.BoxGeometry(0.03, 0.3, h * 2), CREAM, at(TENT.x + h, tentY + TENT_SIZE.wall - 0.15, TENT.z));

  const solidMesh = new T.Mesh(mergeGeometries(solid, false), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05 }));
  solidMesh.name = 'mixer:venue'; solidMesh.castShadow = true; solidMesh.receiveShadow = true;
  // (the open shells, seen from inside too: the tent's roof, the table covers, the heaters' hoods)
  const thinMesh = new T.Mesh(mergeGeometries(thin, false), new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.05, side: T.DoubleSide }));
  thinMesh.name = 'mixer:shells'; thinMesh.castShadow = true; thinMesh.receiveShadow = true;
  const boardTex = canvasTexture('repeat');
  boardTex.repeat.set(2, 2);
  const boardGeo = mergeGeometries(board, false);
  // (the photo wall's faces take the repeat, scaled to its size)
  const uv = new T.BoxGeometry(1, 1, 1).toNonIndexed().attributes.uv;
  if (uv && boardGeo.attributes.position.count === uv.count) boardGeo.setAttribute('uv', uv.clone());
  const boardMesh = new T.Mesh(boardGeo, new T.MeshStandardMaterial({ map: boardTex, roughness: 0.7, vertexColors: true }));
  boardMesh.name = 'mixer:photo-wall'; boardMesh.castShadow = true;
  const signGeo = mergeGeometries(sign, false);
  const plane = new T.PlaneGeometry(1, 1).toNonIndexed().attributes.uv;
  const uvs = new Float32Array(signGeo.attributes.position.count * 2);
  for (let i = 0; i < uvs.length; i++) uvs[i] = plane.array[i % plane.array.length];
  signGeo.setAttribute('uv', new T.BufferAttribute(uvs, 2));
  const signMesh = new T.Mesh(signGeo, new T.MeshStandardMaterial({ map: canvasTexture('cup'), roughness: 0.6, vertexColors: true }));
  signMesh.name = 'mixer:cart-sign';
  for (const g of [...solid, ...thin, ...board, ...sign]) g.dispose();

  // the string of bulbs: from the tent's north-east corner round the four heaters (north, west, south) to its south-east
  // corner, sagging a little between the poles; it never crosses the tent's open side
  const chain = ['heat-2', 'heat-4', 'heat-3', 'heat-1'].map((id) => { const q = propById(id); return [q.x, q.z]; });
  const points = [[TENT.x + h, TENT.z - h], ...chain, [TENT.x + h, TENT.z + h]];
  const runs = points.slice(1).map((b, i) => [points[i], b]);
  const bulbs = [];
  for (const [[ax, az], [bx, bz]] of runs) {
    const ya = y0(ax, az) + 2.25, yb = y0(bx, bz) + 2.25, n = Math.max(4, Math.round(Math.hypot(bx - ax, bz - az) / 0.9));
    for (let i = 0; i <= n; i++) { const t = i / n; bulbs.push([ax + (bx - ax) * t, ya + (yb - ya) * t - Math.sin(t * Math.PI) * 0.35, az + (bz - az) * t]); }
  }
  const bulbMesh = new T.InstancedMesh(new T.SphereGeometry(0.045, 6, 4), new T.MeshBasicMaterial({ color: '#ffd9a0' }), bulbs.length);
  bulbMesh.name = 'mixer:bulbs';
  const m = new T.Matrix4();
  bulbs.forEach(([x, y, z], i) => bulbMesh.setMatrixAt(i, m.makeTranslation(x, y, z)));
  bulbMesh.instanceMatrix.needsUpdate = true;
  bulbMesh.computeBoundingSphere();
  // (the wire they hang from)
  const wire = new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(bulbs.slice(1).flatMap((b, i) => [...bulbs[i], ...b]), 3)), new T.LineBasicMaterial({ color: '#2a2622' }));
  wire.name = 'mixer:wire';
  group.add(solidMesh, thinMesh, boardMesh, signMesh, bulbMesh, wire);
  return {
    group,
    info: () => ({ visible: group.visible, meshes: group.children.length, bulbs: bulbs.length, triangles: group.children.reduce((n, c) => n + (c.isLineSegments ? 0 : (c.geometry.index ? c.geometry.index.count : c.geometry.attributes.position.count) / 3 * (c.count ?? 1)), 0) | 0 }),
    dispose() {
      group.removeFromParent();
      for (const c of group.children) { c.geometry.dispose(); c.material.map?.dispose(); c.material.dispose(); }
    },
  };
}
