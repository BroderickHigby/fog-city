// 1800 Montgomery. Local u follows the south terrace face, v points toward the plaza.
// The surveyed perimeter distinguishes the solid dining room from the open courts.
import * as T from 'three';
import { roleAnisotropy } from '../../look/texture-roles.mjs';
import { fcUniforms } from '../../../src/render/materials.ts';
import { Builder } from '../../south-waterfront/models.js';
import { masonryTextures } from '../../ballpark/materials.js';
import site from './site.json' with { type: 'json' };

export { site as hillstoneParcel };
export { hillstoneShop } from './site.mjs';
import { walls, roundShades, squareShades } from './site.mjs';
import { addCourts } from './terrace.js';
import { addEmbarcaderoRoom, diningFinish } from './embarcadero.js';
import { applyDiningLight, diningLightField } from './dining-light.js';
const floor = site.baseY - 0.09;
const ring = walls;
const [left, right] = ring.slice(6, 8);
const width = Math.hypot(right[0] - left[0], right[1] - left[1]);
const ux = (right[0] - left[0]) / width,
  uz = (right[1] - left[1]) / width;
const angle = Math.atan2(uz, ux);
const tint = (hex) => new T.Color(hex).toArray();
const iron = tint(0x64685d),
  timber = tint(0xa3684b);
const darkBrick = tint(0xc7b6b0);
const map = (u, y, v) => [
  left[0] + u * ux - v * uz,
  floor + y,
  left[1] + u * uz + v * ux,
];

function diningSign() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffd4ae';
  ctx.shadowColor = '#ff3019';
  ctx.shadowBlur = 13;
  // A small plate-and-steam pictogram occupies the existing louver sign slot.
  ctx.strokeStyle = '#ffd7b6';
  ctx.lineWidth = 8;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(410,81); ctx.bezierCurveTo(437,120,590,120,616,81);
  ctx.moveTo(406,81); ctx.lineTo(620,81);
  for (const x of [472,511,550]) {
    ctx.moveTo(x,66); ctx.bezierCurveTo(x-13,50,x+14,40,x+3,23);
  }
  ctx.stroke();
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = roleAnisotropy('sign',8);
  const mat = new T.MeshBasicMaterial({
    map: texture,
    transparent: true,
    toneMapped: false,
    depthWrite: false,
  });
  const mesh = new T.Mesh(new T.PlaneGeometry(4.9, 0.84), mat);
  mesh.position.fromArray(map(8.04, 3.7, 0.48));
  mesh.rotation.y = -angle;
  const unlit = new T.Color(0x593a36),
    lit = new T.Color(0xffffff);
  mesh.onBeforeRender = () =>
    mat.color
      .copy(unlit)
      .lerp(lit, Math.min(1, fcUniforms.fcNight.value * 1.75));
  return mesh;
}

function masonryUVs(geometry) {
  const { position, normal } = geometry.attributes;
  const uv = [];
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i) - left[0],
      y = position.getY(i) - floor,
      z = position.getZ(i) - left[1];
    if (Math.abs(normal.getY(i)) > 0.8) uv.push(x, z);
    else uv.push(x * normal.getZ(i) - z * normal.getX(i), y);
  }
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
}

export function addHillstone(parent) {
  const masonry = new Builder(),
    solid = new Builder(),
    glazing = new Builder(),
    warm = new Builder(),
    metal = new Builder(), wood = new Builder(), shades = new Builder();
  const lamps = [];
  const group = new T.Group();
  group.name = 'Hillstone · 1800 Montgomery';
  function box(batch, u, y, v, w, h, d, color) {
    const [x, base, z] = map(u, y, v);
    batch.box(x, base, z, w, h, d, angle, color);
  }
  const roofHeight = 3.05;
  solid.polygon(ring, floor + roofHeight, tint(0x514d46));
  // The landward service wings have solid walls. Low divided glazing runs
  // along the Embarcadero and returns around the sheltered patio.
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      len = Math.hypot(dx, dz);
    const P = (t, y, off = 0) => [
      a[0] + t * dx - (off * dz) / len,
      floor + y,
      a[1] + t * dz + (off * dx) / len,
    ];
    function panel(batch, t0, t1, y0, y1, off, color) {
      batch.quad(
        P(t0, y0, off),
        P(t1, y0, off),
        P(t1, y1, off),
        P(t0, y1, off),
        color,
      );
    }
    if (i === ring.length - 1) {
      addEmbarcaderoRoom({ a, b, floor, masonry, metal, wood, solid, glazing, shades, lamps });
      continue;
    }
    if (i < 4) {
      panel(masonry, 0, 1, -0.72, roofHeight, 0, darkBrick);
      continue;
    }
    const bays = Math.max(1, Math.round(len / 2.0));
    panel(masonry, 0, 1, -0.72, 0.22, 0, darkBrick);
    panel(solid, 0, 1, 2.93, roofHeight, 0.035, iron);
    panel(solid, 0, 1, 0.14, 3.08, -2.65, tint(0x835339));
    for (let j = 0; j < bays; j++) {
      const start = j / bays,
        end = (j + 1) / bays;
      panel(glazing, start, end, 0.21, 2.93, -0.09, tint(0xc3d8d2));
      panel(solid, start, start + 0.054 / len, 0.15, 3.03, 0, iron);
      panel(solid, start, end, 2.53, 2.59, -0.06, iron);
    }
    solid.beam(P(0, 3.1, 0.14), P(1, 3.1, 0.14), 0.48, 0.17, iron);
  }
  // The broad chimney at the left includes the recessed hearth visible from the plaza.
  for (const u of [2.24, 4.12])
    box(masonry, u, -0.32, -0.2, 0.55, 5.69, 1.1, darkBrick);
  box(masonry, 3.18, 1.65, -0.2, 2.43, 3.72, 1.1, darkBrick);
  box(masonry, 3.18, -0.32, -0.2, 2.43, 0.79, 1.1, darkBrick);
  box(solid, 3.18, 0.46, -0.62, 1.45, 1.22, 0.09, tint(0x342a25));
  box(solid, 3.18, 0.47, 0.14, 1.44, 0.09, 0.68, tint(0xa19081));
  box(solid, 3.18, 5.37, -0.2, 2.5, 0.095, 1.18, iron);
  // Restrained embers behind two charred logs, recessed in the brick chimney.
  for (const u of [2.85, 3.36])
    box(solid, u, 0.57, -0.03, 0.49, 0.095, 0.16, tint(0x4b302a));
  for (let i = 0; i < 11; i++) {
    const u = 2.72 + i * 0.082,
      h = 0.13 + 0.22 * (0.5 + 0.5 * Math.sin(i * 2.36));
    warm.tri(
      map(u - 0.04, 0.6, 0.1),
      map(u + 0.044, 0.61, 0.1),
      map(u + 0.03, 0.61 + h, 0.005),
      tint(i % 2 ? 0xff9b38 : 0xffce69),
    );
  }
  const bronze = tint(0x575a51);
  for (const u of [4.56, 7.46, 10.26])
    box(solid, u, 3.02, -0.34, 0.12, 1.67, 0.16, bronze);
  for (let j = 0; j < 6; j++) {
    const low = 3.0 + j * 0.305;
    solid.quad(
      map(4.39, low, 0.36),
      map(10.59, low, 0.36),
      map(10.59, low + 0.17, -0.19),
      map(4.39, low + 0.17, -0.19),
      iron,
    );
    box(solid, 7.49, low - 0.08, 0.345, 6.2, 0.125, 0.09, bronze);
  }
  box(solid, 7.5, 2.9, 0.2, 6.42, 0.18, 1.02, iron);
  for (const u of [5.1, 6.8, 8.5, 10.2])
    box(warm, u, 2.876, 0.48, 0.15, 0.024, 0.12, tint(0xffcf91));
  // The glazing looks into a shallow furnished room. Fittings sit at several depths.
  for (const u of [1.0, 5.35, 7.5, 9.64]) {
    box(solid, u, 0.17, -1.95, 1.42, 0.52, 0.56, tint(0xa05442));
    box(solid, u, 0.64, -2.19, 1.42, 0.42, 0.13, tint(0x8e493b));
    box(solid, u, 0.82, -1.44, 0.9, 0.07, 0.7, timber);
    box(solid, u, 0.13, -1.44, 0.14, 0.69, 0.14, bronze);
    box(solid, u, 1.0, -1.51, 0.052, 0.15, 0.052, bronze);
    const [x, y, z] = map(u, 1.16, -1.51);
    warm.column(x, z, y, y + 0.235, 0.159, 0.128, 12, tint(0xffb864));
    box(solid, u, 2.56, -2.54, 1.64, 0.048, 0.06, timber);
  }
  // Back-bar ledges, individual bottles and a continuous wood ceiling read through the glass.
  for (const y of [1.5, 2.0]) {
    box(solid, 7.65, y, -2.53, 3.9, 0.059, 0.25, timber);
    for (let j = 0; j < 15; j++) {
      const [x, base, z] = map(5.91 + j * 0.24, y + 0.065, -2.47);
      const bottleHeight = 0.16 + (0.1 * (j % 3)) / 2;
      const colour = [0x586245, 0xad7743, 0x855847, 0xa29b78][j % 4];
      solid.column(
        x,
        z,
        base,
        base + bottleHeight,
        0.047,
        0.045,
        6,
        tint(colour),
      );
      solid.column(
        x,
        z,
        base + bottleHeight,
        base + bottleHeight + 0.071,
        0.022,
        0.018,
        6,
        tint(colour),
      );
    }
  }
  box(solid, 6.8, 2.74, -1.15, 7.38, 0.1, 2.45, timber);
  box(warm, 7.66, 2.1, -2.58, 3.87, 0.022, 0.12, tint(0xf9ae64));
  for (let i = 0; i < 20; i++)
    box(solid, 0.6 + i * 0.5, 1.12, -2.57, 0.034, 1.2, 0.05, timber);
  addCourts({ solid, masonry, warm, floor, roundShades, squareShades });
  const glassMaterial = new T.MeshStandardMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.125,
    metalness: 0.18,
    roughness: 0.18,
    side: T.DoubleSide,
    depthWrite: false,
  });
  const [brickColor, brickNormal] = masonryTextures();
  const shadeMaterial = new T.MeshStandardMaterial({
    name: 'restaurant:shaded dining lamps', vertexColors:true, roughness:.79,
    emissive:0xffba72, emissiveIntensity:0,
  });
  const materials = [
    [metal, diningFinish('metal')], [wood, diningFinish('wood')], [shades, shadeMaterial],
    [
      masonry,
      new T.MeshStandardMaterial({
        map: brickColor,
        normalMap: brickNormal,
        normalScale: new T.Vector2(0.55, 0.55),
        vertexColors: true,
        roughness: 0.95,
        side: T.DoubleSide,
      }),
    ],
    [
      solid,
      new T.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.76,
        side: T.DoubleSide,
      }),
    ],
    [glazing, glassMaterial],
    [warm, new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })],
  ];
  const streetA = ring.at(-1), streetB = ring[0];
  const streetLength = Math.hypot(streetA[0]-streetB[0],streetA[1]-streetB[1]);
  const lightField = diningLightField(streetLength, lamps);
  for (const [batch, mat] of materials) {
    if (!batch.triangles) {
      mat.dispose();
      continue;
    }
    const geo = batch.geometry();
    if (batch === masonry || batch === metal || batch === wood) masonryUVs(geo);
    if (batch === masonry || batch === wood || batch === metal || batch === solid)
      applyDiningLight(geo,mat,lightField,streetA,streetB,floor,batch===masonry);
    const mesh = new T.Mesh(geo, mat);
    mesh.castShadow = batch === masonry || batch === solid;
    if (batch === shades)
      mesh.onBeforeRender = () => { shadeMaterial.emissiveIntensity = .20 + 1.12*fcUniforms.fcNight.value; };
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.add(diningSign());
  parent.add(group);
  return {
    dispose() {
      group.removeFromParent();
      lightField.dispose();
      for (const part of group.children) {
        part.geometry.dispose();
        for (const map of new Set([part.material.map, part.material.normalMap, part.material.roughnessMap,
          part.material.metalnessMap, part.material.aoMap])) map?.dispose();
        part.material.dispose();
      }
    },
  };
}
