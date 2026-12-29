// Entry plaza at Pier 39. The sculpture position comes from OSM artwork node 5455625122.
// Its silhouette follows the Port of San Francisco's photograph of Jeff Brees's Crab Topiary.
// The four pole positions and heights are estimates from the curb line and June 2022 street view.
import * as T from 'three';
import { Builder, rgb } from '../marina-landmarks/geometry.js';
import { runSteps } from '../air-perf/steps.mjs';

const CRAB = [-1453.43, -1443.81];
// x, z, shaft height, finial-to-upper-flag gap, spacing between flag hoists.
// Height and rigging are fitted to the registered 2022 panorama, west to east.
const MASTS = [
  [-1457.7, -1440.6, 15.2, 2.22, 4.49],
  [-1453.3, -1440.0, 14.25, 2.06, 4.65],
  [-1448.9, -1439.4, 13.8, 1.97, 4.33],
  [-1444.5, -1438.8, 13.2, 2.05, 3.94],
];
const bronze = rgb(0x5b5145),
  edge = rgb(0x8a7d69),
  stud = rgb(0x9b8d76);
const wood = rgb(0x694534),
  seat = rgb(0x926546),
  soil = rgb(0x39362b);
const leaves = [0x496036, 0x6d6b46, 0x3d5631, 0x5a6739, 0x5c5339].map(rgb);
const bloom = [0xe4c9bf, 0xbc5368, 0xd88650, 0xefdb93].map(rgb);

function* buildTopiary(b, ground, finish, detailed = true) {
  const [cx, cz] = CRAB;
  const base = ground(cx, cz);
  const point = (x, y, z) => [cx + x, base + y, cz + z];
  const octagon = (rx, rz) =>
    [
      [-0.73, -1],
      [0.73, -1],
      [1, -0.65],
      [1, 0.65],
      [0.73, 1],
      [-0.73, 1],
      [-1, 0.65],
      [-1, -0.65],
    ].map(([x, z]) => [cx + x * rx, cz + z * rz]);
  b.prism(octagon(2.0, 1.62), base + 0.04, base + 0.42, wood, { top: soil });
  const rim = octagon(2.03, 1.65);
  for (let i = 0; i < rim.length; i++) {
    const [x, z] = rim[i],
      [nx, nz] = rim[(i + 1) % rim.length];
    b.beam(x, base + 0.42, z, nx, base + 0.42, nz, 0.23, 0.07, seat);
  }
  b.prism(octagon(0.83, 0.63), base + 0.42, base + 1.0, wood);
  b.prism(octagon(0.9, 0.69), base + 1.0, base + 1.07, seat);
  finish(1);
  const flowerClusters = detailed ? 65 : 0;
  for (let i = 0; i < flowerClusters; i++) {
    const a = i * 2.39996,
      r = 1 + 0.069 * (i % 8);
    const x = cx + 1.17 * r * Math.cos(a),
      z = cz + 0.91 * r * Math.sin(a);
    b.ball(x, base + 0.51, z, 0.22, leaves[i % leaves.length], 0.62, 1);
    if (i % 3 !== 0) {
      for (let k = 0; k < 4; k++) {
        const a = i + k * 1.57;
        b.ball(
          x + 0.077 * Math.cos(a),
          base + 0.64 + (k % 2) * 0.04,
          z + 0.077 * Math.sin(a),
          0.04,
          bloom[(i + (k % 2)) % 4],
          0.65,
          0,
        );
      }
    }
  }

  finish(3);
  yield;

  // The sculpture's folded plate legs and claws are broad at the joints and taper to a point.
  // Profiles are in the frontal elevation; each leg also bends in depth.
  const plate = (s, profile, z, thick, face = bronze) =>
    b.extrude(profile, (u, v, k) => point(s * u, v, z(u, v) + (k - 0.5) * thick), edge, { capColor: face });
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const foot = 0.22 + i * 0.23,
        knee = 0.64 + i * 0.22,
        y = 2.22 + i * 0.14;
      const projectZ = (u) => 0.55 - i * 0.53 + Math.max(0, u - 0.35) * (0.18 - i * 0.12);
      plate(
        s,
        [
          [0.28, 2.0],
          [0.66, y + 0.03],
          [knee + 0.09, y - 0.14],
          [knee + 0.06, y - 0.35],
          [knee - 0.09, y - 0.25],
          [0.35, 1.86],
        ],
        projectZ,
        0.15,
      );
      plate(
        s,
        [
          [knee - 0.04, y - 0.14],
          [knee + 0.08, y - 0.18],
          [knee + 0.035, 1.74],
          [foot + 0.1, 1.41],
          [foot, 1.07],
          [foot + 0.015, 1.51],
          [knee - 0.11, 1.78],
        ],
        projectZ,
        0.085,
      );
    }
    const lift = s < 0 ? 1 : 0.69;
    const attach = (v) => 2.22 + (v - 2.22) * lift;
    const claw = (profile, thickness, face) =>
      plate(
        s,
        profile.map(([x, y]) => [x, attach(y)]),
        () => 0.06,
        thickness,
        face,
      );
    claw(
      [
        [0.48, 2.19],
        [0.81, 2.42],
        [1.12, 2.77],
        [1.54, 3.4],
        [1.46, 3.01],
        [1.29, 2.63],
        [0.88, 2.28],
        [0.47, 2.09],
      ],
      0.16,
    );
    claw(
      [
        [1.17, 2.75],
        [1.41, 3.31],
        [1.57, 3.59],
        [1.58, 3.36],
        [1.41, 3.03],
        [1.27, 2.72],
      ],
      0.21,
    );
    const palm = [
      [1.44, 3.37],
      [1.5, 3.67],
      [1.44, 3.96],
      [1.23, 4.27],
      [0.96, 4.41],
      [0.79, 4.28],
      [0.76, 4.1],
      [0.87, 3.86],
      [1.09, 3.63],
    ];
    claw(palm, 0.26, bronze);
    claw(
      [
        [0.96, 4.37],
        [0.71, 4.43],
        [0.47, 4.41],
        [0.2, 4.29],
        [0.035, 4.12],
        [0.34, 4.21],
        [0.58, 4.22],
        [0.82, 4.11],
      ],
      0.115,
      edge,
    );
    claw(
      [
        [0.88, 4.12],
        [0.65, 4.18],
        [0.49, 4.14],
        [0.3, 4.0],
        [0.19, 3.83],
        [0.4, 3.94],
        [0.6, 4.01],
        [0.82, 3.95],
      ],
      0.1,
    );
    if (detailed)
      for (const [x, y] of [
        [1.4, 3.63],
        [1.33, 3.77],
        [1.33, 3.94],
        [1.21, 4.0],
        [1.19, 4.17],
        [1.04, 4.24],
        [1.08, 3.95],
        [0.94, 4.09],
      ]) {
        for (const z of [-0.077, 0.197]) b.ball(...point(s * x, attach(y), z), 0.041, stud, 1, 0);
      }
    const stalk = point(s * 0.52, 2.77, 0.26),
      bend = point(s * 0.63, 2.99, 0.27),
      eye = point(s * 0.75, 3.06, 0.3);
    b.rod(stalk, bend, 0.026, bronze, 5);
    b.rod(bend, eye, 0.025, bronze, 5);
    b.ball(...eye, 0.075, stud, 0.86);
  }

  finish(2);
  yield;

  // Layer a tight evergreen crown with a few trailing plants. Their uneven edge silhouettes the
  // planted carapace against the railing in both the Embarcadero and reverse boardwalk views.
  const shell = new T.IcosahedronGeometry(1, detailed ? 2 : 0);
  const verts = shell.attributes.position;
  const shellPoint = (i) => {
    const x = verts.getX(i),
      y = verts.getY(i),
      z = verts.getZ(i);
    return point(x * 0.86, 2.35 + y * 0.69 - x * 0.15, z * 0.64);
  };
  for (let i = 0; i < verts.count; i += 3)
    b.tri(shellPoint(i), shellPoint(i + 1), shellPoint(i + 2), leaves[(i * 11 + Math.floor(i / 17)) % leaves.length]);
  shell.dispose();
  // Pointed trailing leaves break up the contour without visible polygonal shrub balls.
  const count = detailed ? 710 : 0;
  for (let i = 0; i < count; i++) {
    const latitude = 1 - (2 * (i + 0.5)) / count,
      a = i * 2.39996,
      r = Math.sqrt(1 - latitude * latitude);
    const n = [r * Math.cos(a), latitude, r * Math.sin(a)];
    const x = 0.85 * n[0],
      z = 0.65 * n[2],
      y = 2.35 + 0.7 * latitude - x * 0.15;
    const halfWidth = 0.026 + 0.011 * (i % 3),
      tipLength = 0.068 + 0.023 * (i % 4);
    const side = [-Math.sin(a) * halfWidth, 0, Math.cos(a) * halfWidth];
    const bulge = 0.018 + 0.012 * Math.sin(i),
      tip = 0.022 + 0.038 * Math.cos(i * 0.63);
    const stem = point(x, y + 0.026, z);
    const ridge = point(x + n[0] * bulge, y - 0.016, z + n[2] * bulge);
    const tipPoint = point(x + n[0] * tip, y - tipLength, z + n[2] * tip);
    const left = point(x - side[0], y - 0.02, z - side[2]),
      right = point(x + side[0], y - 0.02, z + side[2]);
    const color = leaves[(i * 7 + Math.floor(i / 11)) % leaves.length];
    b.triFacing(stem, left, ridge, color, n);
    b.triFacing(left, tipPoint, ridge, color, n);
    b.triFacing(stem, ridge, right, color, n);
    b.triFacing(ridge, tipPoint, right, color, n);
  }
  finish(3);
}

function addMasts(b, ground) {
  const cloth = new T.BufferGeometry();
  const p = [],
    uv = [],
    steel = rgb(0x526172),
    finial = rgb(0xbdc4c7);
  const streamers = [
    [0x134b92, 0xb66878],
    [0xdcd49d, 0x4d7d97],
    [0xbc7688, 0x557a89],
    [0xafc1a5, 0x916b8c],
  ];
  for (const [i, [x, z, h, firstHoist, spacing]] of MASTS.entries()) {
    const y = ground(x, z);
    b.cylinder(x, y, z, 0.12, 0.16, steel, 8);
    b.cylinder(x, y + 0.16, z, 0.075, h - 0.16, steel, 8);
    b.ball(x, y + h + 0.08, z, 0.12, finial, 1.05);
    for (let level = 0; level < 2; level++) {
      const top = y + h - firstHoist - level * spacing,
        phase = i * 0.72 + level * 0.82;
      // Wind gives the fly ends a shallower hanging depth than the hoists. The lower tier folds
      // away from the camera more strongly; the two projected widths differ in the street view.
      const length = level === 0 ? [3.15, 3.03, 3.36, 2.45][i] : [2.6, 2.95, 2.85, 2.1][i];
      const sag = level === 0 ? [1.62, 1.36, 1.25, 1.38][i] : [1.65, 1.32, 0.72, 0.87][i];
      const corner = (u, v) => [
        x + 0.1 + u * length,
        top - sag * u + 0.22 * Math.sin(6 * u + phase) * u - v * (2.25 - 0.48 * u + 0.17 * u * Math.sin(4 * u + phase)),
        z + 0.73 * u + Math.sin(u * 7 + phase) * u * 0.68 + v * 0.24 * Math.sin(4 * u + phase) * u,
      ];
      for (let j = 0; j < 6; j++) {
        const a = j / 6,
          c = (j + 1) / 6;
        for (const [u, v] of [
          [a, 1],
          [c, 1],
          [c, 0],
          [a, 1],
          [c, 0],
          [a, 0],
        ]) {
          p.push(...corner(u, v));
          uv.push(u, 1 - v);
        }
      }
      const stream = (t, v) => [
        x + t * (3.9 + 0.18 * (i % 3)),
        top +
          (level === 0 ? firstHoist - 0.52 : 1.38) -
          t * 1.25 +
          0.31 * t * Math.sin(t * 7 + phase) -
          v * 0.21 * (1 - 0.82 * t),
        z + 0.72 * t + Math.sin(t * 6 + phase) * t * 0.48,
      ];
      for (let j = 0; j < 6; j++) {
        const a = j / 6,
          c = (j + 1) / 6;
        b.panel(stream(a, 0), stream(c, 0), stream(c, 1), stream(a, 1), rgb(streamers[i][level]));
      }
    }
  }
  cloth.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  cloth.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  cloth.computeVertexNormals();
  return cloth;
}

/** Add both batches to a shared, distance-culled site group. Ground must be the finished plaza height. */
export const addEntranceSign = (...given) => runSteps(entranceSignSteps(...given));
/** The same in steps (air-perf/steps.mjs): the wharf is built after the loading photo (wharf/index.js). */
export function* entranceSignSteps(group, ground) {
  const solid = new Builder(),
    proxy = new Builder(),
    posts = new Builder(),
    ranges = [];
  yield* buildTopiary(solid, ground, (kind) => ranges.push([solid.p.length / 3, kind]));
  yield;
  yield* buildTopiary(proxy, ground, () => {}, false);
  yield;
  const cloth = addMasts(posts, ground);
  for (const kit of [solid, proxy]) {
    kit.p.push(...posts.p);
    kit.c.push(...posts.c);
  }
  yield;
  const geometry = solid.geometry();
  yield;
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });
  const detail =
    typeof document === 'undefined'
      ? null
      : new T.TextureLoader().load(new URL('./sculpture-finishes.webp', import.meta.url).href);
  if (detail) {
    // Each linear channel stores a different finish. Project along the dominant face axis so
    // plate surfaces, slats, and leaves retain their metre scale on either side of the statue.
    detail.wrapS = detail.wrapT = T.RepeatWrapping;
    const uv = [],
      position = geometry.attributes.position,
      normal = geometry.attributes.normal;
    let range = 0;
    for (let i = 0; i < position.count; i++) {
      if (range < ranges.length && i >= ranges[range][0]) range++;
      const kind = ranges[range]?.[1] ?? 0;
      const x = position.getX(i) - CRAB[0],
        y = position.getY(i),
        z = position.getZ(i) - CRAB[1];
      const nx = Math.abs(normal.getX(i)),
        ny = Math.abs(normal.getY(i)),
        nz = Math.abs(normal.getZ(i));
      const scale = kind === 3 ? 2.4 : kind === 2 ? 1.7 : 1;
      uv.push((nx > nz ? z : x) * scale, (ny > nx && ny > nz ? (nx > nz ? x : z) : y) * scale, kind);
    }
    geometry.setAttribute('finishUV', new T.Float32BufferAttribute(uv, 3));
    material.onBeforeCompile = (shader) => {
      shader.uniforms.finishMap = { value: detail };
      shader.vertexShader =
        'attribute vec3 finishUV; varying vec3 vFinish;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvFinish=finishUV;');
      shader.fragmentShader =
        'uniform sampler2D finishMap; varying vec3 vFinish;\n' +
        shader.fragmentShader
          .replace(
            '#include <color_fragment>',
            `#include <color_fragment>
          vec3 samples=texture2D(finishMap,vFinish.xy).rgb;
          float k=vFinish.z;
          float shade=k<.5?1.0:k<1.5?samples.r:k<2.5?samples.g:samples.b;
          diffuseColor.rgb *= k<.5?1.0:k>2.5?.47+shade*shade*.98:shade*shade*1.38;`,
          )
          .replace(
            '#include <metalnessmap_fragment>',
            '#include <metalnessmap_fragment>\nif(k>1.5 && k<2.5) metalnessFactor=.27;',
          )
          .replace(
            '#include <roughnessmap_fragment>',
            '#include <roughnessmap_fragment>\nif(k>1.5 && k<2.5) roughnessFactor=.30+.35*samples.g;',
          );
    };
  }
  const sign = new T.Mesh(geometry, material);
  sign.castShadow = sign.receiveShadow = true;
  sign.name = 'Pier 39 Crab Topiary and plaza masts';
  const texture =
    typeof document === 'undefined'
      ? null
      : new T.TextureLoader().load(new URL('./entrance-pennant.webp', import.meta.url).href);
  if (texture) texture.colorSpace = T.SRGBColorSpace;
  const fabric = new T.MeshStandardMaterial({ map: texture, side: T.DoubleSide, roughness: 0.95 });
  const banners = new T.Mesh(cloth, fabric);
  banners.name = 'Pier 39 double-tier flags';
  const proxyMaterial = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const distant = new T.Mesh(proxy.geometry(), proxyMaterial);
  distant.name = 'Pier 39 topiary silhouette';
  const lod = new T.LOD();
  lod.name = 'Pier 39 entrance sculpture LOD';
  lod.position.set(CRAB[0], ground(...CRAB), CRAB[1]);
  for (const mesh of [sign, distant]) mesh.position.copy(lod.position).negate();
  lod.addLevel(sign, 0);
  lod.addLevel(distant, 115, 0.12);
  group.add(lod, banners);
  return () => {
    group.remove(lod, banners);
    geometry.dispose();
    distant.geometry.dispose();
    cloth.dispose();
    material.dispose();
    proxyMaterial.dispose();
    fabric.dispose();
    texture?.dispose();
    detail?.dispose();
  };
}
