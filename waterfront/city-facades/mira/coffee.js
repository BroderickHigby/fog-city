// Original geometry. The paired narrow doors and gold transom lettering follow
// Mariko Reed's exterior for David Baker Architects, Saint Frank Mira (2024).
import { miraGlass } from './glass.js';
import * as THREE from 'three';
import { roleAnisotropy } from '../../look/texture-roles.mjs';
import { Builder } from '../../south-waterfront/models.js';
import { cafe, coffeeRoom, elevation, towerRing } from './site.mjs';

const edge = elevation(towerRing[0], towerRing[1]);
const dark = [0.022, 0.024, 0.025],
  ivory = [0.76, 0.76, 0.74],
  oak = [0.32, 0.165, 0.078],
  tile = [0.6, 0.55, 0.44];
export function coffeeFront() {
  const group = new THREE.Group(),
    solid = new Builder(),
    panes = new Builder();
  const point = edge.point,
    bottom = 0.01,
    height = 4.75;
  function box(u, y, d, width, h, depth, color) {
    const p = point(u, y, d);
    solid.box(...p, width, h, depth, edge.heading, color);
  }
  function pane(u, v, lo, hi, d) {
    panes.quad(point(u, lo, d), point(u, hi, d), point(v, hi, d), point(v, lo, d), [1, 1, 1]);
  }
  function round(u, d, lo, hi, r1, r2, segments, col) {
    const [x, y, z] = point(u, lo, d);
    solid.column(x, z, y, y + hi - lo, r1, r2, segments, col);
  }
  const { from, to, door } = cafe,
    mid = (to + from) / 2,
    width = to - from;
  box(mid, -0.4, (coffeeRoom.back+coffeeRoom.front)/2, width, 0.4+coffeeRoom.floor, coffeeRoom.front-coffeeRoom.back, oak);
  for (let i = 0; i < 22; i++)
    box(mid, coffeeRoom.floor + .001, -0.14 - i * 0.29, width, 0.009, 0.009, [0.34, 0.22, 0.13]);
  box(mid, 0, -6.45, width, height, 0.18, [0.29, 0.19, 0.12]);
  box(mid, 1.62, -6.31, width, 3.2, 0.12, [0.39, 0.3, 0.21]);
  box(mid, 4.77, -3.05, width, 0.64, 6.35, ivory);
  for (const u of [from, to]) box(u, 0, -3.21, 0.19, 5.4, 6.48, ivory);
  for (let i = 0; i < 55; i++)
    box(from + (i * width) / 55, 0, -6.32, 0.016, 1.64, 0.033, [0.34, 0.21, 0.12]);
  // The service wall has open shelves, steaming cups and stacked bags. Their
  // depth and silhouettes break up the warm wood behind the street glass.
  for (const y of [1.22, 1.73, 2.26]) {
    box(door - 1.1, y, -6.1, 3.82, 0.07, 0.29, oak);
    for (let i = 0; i < 9; i++) {
      const x = door - 2.66 + i * 0.36;
      if (i % 3 === 0) box(x, y + 0.07, -6.01, 0.16, 0.26, 0.11, [0.38, 0.24, 0.13]);
      else round(x, -6.03, y + 0.07, y + 0.17, 0.058, 0.064, 10, tile);
    }
  }
  box(mid, 4.55, -2.5, width - 0.8, 0.055, 0.05, dark);
  for (let i = 0; i < 5; i++) {
    const u = from + 1.25 + i * 2.5;
    box(u, 4.39, -2.5, 0.12, 0.17, 0.15, dark);
    box(u, 4.38, -2.5, 0.095, 0.016, 0.12, [0.96, 0.77, 0.48]);
  }
  function chair(u, depth, facing) {
    round(u, depth, 0.42, 0.47, 0.23, 0.23, 18, oak);
    for (const x of [-0.14, 0.14])
      for (const z of [-0.13, 0.13]) round(u + x, depth + z, 0.04, 0.43, 0.023, 0.033, 7, oak);
    for (let j = 0; j < 12; j++) {
      const arc = (i) => facing - 1.01 + (2.02 * i) / 12;
      const at = (i, y) =>
        point(
          u + (y > 0.6 ? 0.245 : 0.21) * Math.sin(arc(i)),
          y,
          depth + (y > 0.6 ? 0.245 : 0.21) * Math.cos(arc(i)),
        );
      solid.quad(
        at(j, 0.45),
        at(j, 0.81 - 0.05 * Math.abs(j / 6 - 1)),
        at(j + 1, 0.81 - 0.05 * Math.abs((j + 1) / 6 - 1)),
        at(j + 1, 0.45),
        oak,
      );
    }
  }
  for (const [u, r] of [
    [door - 0.35, 1.48],
    [from + 3.1, 0.4],
    [to - 1.5, 0.4],
  ]) {
    const counter = r > 1;
    const depth = counter ? -3.8 : -1.3;
    round(
      u,
      depth,
      0.04,
      counter ? 0.9 : 0.73,
      counter ? r : 0.07,
      counter ? r : 0.07,
      40,
      counter ? tile : dark,
    );
    round(
      u,
      depth,
      counter ? 0.89 : 0.72,
      counter ? 0.99 : 0.78,
      r + 0.025,
      r + 0.025,
      40,
      counter ? [0.83, 0.81, 0.75] : oak,
    );
    if (counter) {
      // Vertical glazed tile joints on the low curved counter.
      for (let i = 0; i < 60; i++) {
        const a = (i * 2 * Math.PI) / 60,
          x = u + Math.cos(a) * r,
          z = depth + Math.sin(a) * r;
        round(x, z, 0.12, 0.86, 0.008, 0.008, 4, [0.4, 0.39, 0.34]);
      }
      box(u + 0.33, 1, -3.8, 0.62, 0.32, 0.4, [0.22, 0.23, 0.22]);
      for (const shift of [-0.3, -0.06, 0.18]) round(u + shift, -3.23, 1, 1.13, 0.057, 0.067, 10, ivory);
    } else {
      chair(u - 0.62, depth + 0.03, -Math.PI / 2);
      chair(u + 0.62, depth - 0.08, Math.PI / 2);
      round(u + 0.05, depth, 0.78, 0.91, 0.034, 0.028, 9, ivory);
    }
  }
  const recess = -0.1;
  const stations = [
    from,
    from + 1.93,
    from + 3.91,
    from + 5.85,
    door - 1.0,
    door,
    door + 1.0,
    to - 1.55,
    to,
  ];
  for (let i = 0; i < stations.length - 1; i++) {
    const a = stations[i],
      b = stations[i + 1],
      center = (a + b) * 0.5;
    const isDoor = a === door || b === door;
    const d = a >= door + 1.0 ? -0.66 : isDoor ? recess : 0.025;
    pane(a, b, isDoor ? 2.45 : 0.12, height - 0.15, d);
    box(center, 3.55, d + 0.03, b - a, 0.065, 0.11, dark);
    if (isDoor) {
      const hinge = a === door ? b : a;
      const side = a === door ? -1 : 1;
      box(center, 2.45, d + 0.04, b - a, 0.115, 0.14, dark);
      // Both leaves are propped toward the sidewalk in the architect's view.
      const p = (t, y) => point(hinge + 0.09 * t * side, y, d + 0.97 * t);
      panes.quad(p(0, 0.1), p(0, 2.37), p(1, 2.37), p(1, 0.1), [1, 1, 1]);
      for (const y of [0.04, 2.36]) solid.beam(p(0, y), p(1, y), 0.06, 0.075, dark);
      for (const t of [0, 1]) box(hinge + 0.09 * t * side, 0.05, d + 0.97 * t, 0.063, 2.37, 0.067, dark);
      box(hinge + 0.09 * side, 0.89, d + 0.78, 0.045, 0.42, 0.03, [0.45, 0.47, 0.45]);
    } else {
      box(center, bottom, d + 0.04, b - a, 0.13, 0.16, dark);
      box(a, 0, d + 0.045, 0.088, height, 0.12, dark);
    }
  }
  const corner = door + 1.0;
  panes.quad(
    point(corner, 0.12, -0.66),
    point(corner, height - 0.15, -0.66),
    point(corner, height - 0.15, recess),
    point(corner, 0.12, recess),
    [1, 1, 1],
  );
  box(corner, 0.01, -0.38, 0.105, 0.14, 0.7, dark);
  box(corner, 3.55, -0.38, 0.105, 0.08, 0.7, dark);
  box(corner, height - 0.14, -0.38, 0.105, 0.14, 0.7, dark);
  box(corner, 0, recess + 0.04, 0.105, height, 0.13, dark);
  const pier = door - 1.35;
  box(pier, 0, -0.14, 0.6, 5.33, 0.91, ivory);
  box(from + 0.14, 0, -0.11, 0.28, 5.33, 0.58, ivory);
  box(to - 0.12, 0, -0.15, 0.24, 5.33, 0.64, ivory);
  box(mid, height - 0.18, -0.07, width, 0.24, 0.29, dark);
  for (const y of [4.51, 4.57, 4.63]) box(mid, y, 0.105, width - 0.52, 0.019, 0.016, [0.19, 0.2, 0.2]);
  const body = new THREE.Mesh(
    solid.geometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.73 }),
  );
  body.receiveShadow = true;
  group.add(body);
  const glass = new THREE.Mesh(panes.geometry(), miraGlass(true));
  group.add(glass);
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 220;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#e5cf99';
  ctx.textAlign = 'center';
  ctx.font = '62px Georgia';
  ctx.fillText('S A I N T  F R A N K', 384, 108);
  ctx.font = '28px Georgia';
  ctx.fillText('C O F F E E', 384, 151);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = roleAnisotropy('sign',8);
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(2.55, 0.75),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  label.position.fromArray(point(door, 3.02, 0.045));
  label.rotation.y = Math.atan2(Math.sin(edge.heading), -Math.cos(edge.heading));
  label.renderOrder = 1;
  group.add(label);
  group.name = 'Saint Frank Coffee · 120 Folsom';
  return group;
}
