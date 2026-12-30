// The top of Hawk Hill as the ride draws it (issue 877), placed from OpenStreetMap (ODbL): at the end of the climb,
// a zebra crossing leads west to a path between two vault toilets and into the tunnel that runs through the hill to
// Battery Construction 129 on the far side. A bike rack stands north of the crossing, benches beside the parking lane
// below the top, and a post-and-cable fence along the road's west edge. Then the people: a crowd at the finish that
// cheers a rider in, and riders at the top who sit, talk and eat a bar beside their bikes.
//
// Everything still is one mesh of coloured faces (one draw call). The people are the game's skinned crowd bodies
// (park-life/near-bodies.js), drawn only within PEOPLE_M of the finish.
import * as T from 'three';
import { createNearBodies } from '../park-life/near-bodies.js';
import { bodyDims, solvePose } from '../park-life/rig.mjs';
import { sitBench } from '../park-life/moves.mjs';
import { cheerPose } from '../cablecar-jump/react.mjs';

/** Places at the top (local metres, from OSM nodes 5122967042, 9313014403, 9698480650 and ways 32454511, 32454879). */
export const TOP = Object.freeze({
  toilets: [[-9303.6, -3499.7], [-9305.1, -3491.2]],
  crossing: [[-9298.1, -3495.6], [-9306, -3497], [-9312, -3495]],
  tunnel: [[-9311.9, -3494.6], [-9364.7, -3482.2]],
  rack: [-9301.6, -3479.2],
  bin: [-9307.8, -3496.5],
  benches: [[-9223.8, -3598.9], [-9163, -3622.3], [-9170, -3614.9]],
  // the parking lane beside the last of the climb (way 135624924), along its middle
  parking: [[-9285.5, -3517], [-9275.5, -3540], [-9265.5, -3559.5], [-9255, -3575.5], [-9243.5, -3588], [-9229, -3597.5]],
});
/** The people are drawn this near the finish (m), and cheer a rider this near it. */
export const PEOPLE_M = 260, CHEER_M = 90;

const CONCRETE = '#9d998e', TOILET = '#b29f80', ROOF = '#4a4038', DOOR = '#6b4e35', DARK = '#0b0b0c', STEEL = '#8e9296', WOOD = '#6a5440', CABLE = '#3c3f42';

/** A mesh of coloured boxes and quads: box(cx, y0, cz, sx, sy, sz, yaw, hex) stands on y0, yaw clockwise from north. */
function faces() {
  const pos = [], color = [], index = [], col = new T.Color();
  const vert = (x, y, z, hex) => { col.set(hex); pos.push(x, y, z); color.push(col.r, col.g, col.b); return pos.length / 3 - 1; };
  const quad = (a, b, c, d) => index.push(a, c, b, b, c, d);
  // local (u across, v along the facing, y up) to the world
  const frame = (cx, cz, yaw) => (u, y, v) => [cx + Math.cos(yaw) * u + Math.sin(yaw) * v, y, cz + Math.sin(yaw) * u - Math.cos(yaw) * v];
  function box(cx, y0, cz, sx, sy, sz, yaw, hex, top = hex) {
    const f = frame(cx, cz, yaw), x = sx / 2, z = sz / 2, at = (u, y, v, h) => vert(...f(u, y, v), h);
    const ring = [[-x, -z], [x, -z], [x, z], [-x, z]];
    for (let k = 0; k < 4; k++) { const [u1, v1] = ring[k], [u2, v2] = ring[(k + 1) % 4]; quad(at(u1, y0, v1, hex), at(u2, y0, v2, hex), at(u1, y0 + sy, v1, hex), at(u2, y0 + sy, v2, hex)); }
    quad(at(-x, y0 + sy, -z, top), at(x, y0 + sy, -z, top), at(-x, y0 + sy, z, top), at(x, y0 + sy, z, top));
  }
  /** A flat face upright across (u0..u1, y0..y1) at v along the facing. */
  function wall(cx, cz, yaw, u0, u1, y0, y1, v, hex) { const f = frame(cx, cz, yaw), at = (u, y) => vert(...f(u, y, v), hex); quad(at(u0, y0), at(u1, y0), at(u0, y1), at(u1, y1)); }
  function mesh(name, map = null, scale = 2) {
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new T.Float32BufferAttribute(color, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    if (map) {
      // (every quad has its own four corners, so a corner's normal is its face's: project the texture along it)
      const n = g.attributes.normal, uv = new Float32Array(n.count * 2);
      for (let k = 0; k < n.count; k++) {
        const ax = Math.abs(n.getX(k)), ay = Math.abs(n.getY(k)), az = Math.abs(n.getZ(k)), x = pos[k * 3], y = pos[k * 3 + 1], z = pos[k * 3 + 2];
        const [a, b] = ay > .7 ? [x, z] : ax > az ? [z, y] : [x, y];
        uv[k * 2] = a / scale; uv[k * 2 + 1] = b / scale;
      }
      g.setAttribute('uv', new T.BufferAttribute(uv, 2));
    }
    const m = new T.Mesh(g, new T.MeshStandardMaterial({ vertexColors: true, map, roughness: .9, metalness: 0, side: T.DoubleSide }));
    m.name = name; m.matrixAutoUpdate = false; m.receiveShadow = true; m.castShadow = true;
    return m;
  }
  return { box, wall, quad, vert, mesh, count: () => index.length / 3 };
}

/** The ground cut back behind the tunnel's portal, so the hill does not fill its mouth: (x, z, y) → y. */
export function tunnelCut(groundAt) {
  const [a, b] = TOP.tunnel, yaw = Math.atan2(a[0] - b[0], -(a[1] - b[1])), floor = (groundAt(...a) ?? 248) - .5;
  return (x, z, y) => {
    const dx = x - a[0], dz = z - a[1], u = dx * Math.cos(yaw) + dz * Math.sin(yaw), v = dx * Math.sin(yaw) - dz * Math.cos(yaw);
    return Math.abs(u) < 6.5 && v > -11 && v < 3 ? Math.min(y, floor) : y;
  };
}

/** The still things at the top. route: route.json; groundAt(x, z) the ground's height or null. */
export function buildSummit({ route, groundAt }) {
  const F = faces(), P = route.points, top = route.summit ?? P.length - 1, roadY = P[top][2];
  const gy = (x, z) => groundAt(x, z) ?? roadY;
  const yawTo = ([ax, az], [bx, bz]) => Math.atan2(bx - ax, -(bz - az));
  const [path0, , path2] = TOP.crossing, along = yawTo(path0, path2);
  // the two vault toilets either side of the path, doors on the path; walls sunk a metre for the slope
  const B = faces(), signs = [];
  TOP.toilets.forEach(([x, z], k) => {
    const out = k === 0 ? 1 : -1, yaw = along + Math.PI / 2 * out; // facing away from the path
    const cx = x + Math.sin(yaw) * 1.5, cz = z - Math.cos(yaw) * 1.5, y0 = Math.min(gy(cx, cz), gy(x, z)) - 1;
    B.box(cx, y0, cz, 2.6, 3.7, 2.6, yaw, TOILET, ROOF);                       // split-face block walls
    F.box(cx, y0, cz, 2.72, 1.18, 2.72, yaw, '#8d877b');                        // a concrete plinth round the foot
    F.box(cx, y0 + 3.55, cz, 2.66, .14, 2.66, yaw, '#7c6f5f');                  // a band under the roof
    F.box(cx, y0 + 3.69, cz, 3.2, .1, 3.2, yaw, '#3d3631');                     // the roof slab, overhanging, with a fascia
    F.box(cx, y0 + 3.79, cz, 3.0, .16, 3.0, yaw, ROOF, '#55493f');
    const back = (u, v) => [cx + Math.cos(yaw) * u + Math.sin(yaw) * v, cz + Math.sin(yaw) * u - Math.cos(yaw) * v];
    F.box(...[back(.7, .8)[0], y0 + 3.9, back(.7, .8)[1]], .2, .9, .2, yaw, '#2d2d2d');   // the vault's vent stack
    F.box(...[back(.7, .8)[0], y0 + 4.8, back(.7, .8)[1]], .3, .12, .3, yaw, '#2d2d2d');
    F.wall(cx, cz, yaw, -.56, .56, y0 + 1, y0 + 3.17, -1.312, '#4c3a29');          // the door frame
    F.wall(cx, cz, yaw, -.45, .45, y0 + 1.02, y0 + 3.05, -1.318, DOOR);           // the door, on the path
    F.wall(cx, cz, yaw, .28, .36, y0 + 2.0, y0 + 2.08, -1.324, '#b9b4a6');        // its handle
    signs.push({ cx, cz, yaw, y: y0 + 3.22, w: .5, h: .3, v: -1.33, cell: 0 });     // the restroom sign over it
  });
  F.box(...[TOP.bin[0], gy(...TOP.bin), TOP.bin[1]], .55, .95, .55, 0, '#3f4a3c');
  // the tunnel through the hill: a concrete portal facing the road, its dark mouth, and the bore going in
  {
    const [a, b] = TOP.tunnel, yaw = yawTo(b, a); // the portal faces back along the tunnel, toward the road
    const y0 = gy(...a) - .2, f = (u, y, v) => [a[0] + Math.cos(yaw) * u + Math.sin(yaw) * v, y, a[1] + Math.sin(yaw) * u - Math.cos(yaw) * v];
    const w = 1.4, hgt = 2.7;
    // the headwall round the mouth, and wing walls holding the hill back
    for (const [u0, u1, y1, y2] of [[-4, -w, y0, y0 + 4.6], [w, 4, y0, y0 + 4.6], [-w, w, y0 + hgt, y0 + 4.6]]) {
      F.quad(F.vert(...f(u0, y1, 0), CONCRETE), F.vert(...f(u1, y1, 0), CONCRETE), F.vert(...f(u0, y2, 0), CONCRETE), F.vert(...f(u1, y2, 0), CONCRETE));
    }
    F.box(...[f(0, 0, -.25)[0], y0 + 4.6, f(0, 0, -.25)[2]], 8.4, .35, .9, yaw, '#b5b0a4');
    for (const s of [-1, 1]) F.quad(F.vert(...f(s * 4, y0, 0), CONCRETE), F.vert(...f(s * 6.5, y0, 3.5), CONCRETE), F.vert(...f(s * 4, y0 + 4.6, 0), CONCRETE), F.vert(...f(s * 6.5, y0 + 1.4, 3.5), CONCRETE));
    signs.push({ cx: f(-3.3, 0, 3.2)[0], cz: f(-3.3, 0, 3.2)[2], yaw, y: gy(f(-3.3, 0, 3.2)[0], f(-3.3, 0, 3.2)[2]) + .9, w: 1.1, h: .7, v: 0, cell: 1, post: true });
    for (const [u0, u1] of [[-4, -w], [w, 4]]) F.quad(F.vert(...f(u0, y0, .02), '#6f6a5f'), F.vert(...f(u1, y0, .02), '#6f6a5f'), F.vert(...f(u0, y0 + .9, .02), '#9a958a'), F.vert(...f(u1, y0 + .9, .02), '#9a958a'));
    // the bore: concrete walls going in, lit at the mouth and black some metres in, so the mouth reads as a way
    // through (the ground is cut back behind the portal: tunnelCut)
    const deep = -6, LIT = '#5a564e', IN = '#070707';
    const strip = (u0, y0a, u1, y1a, c0, c1) => F.quad(F.vert(...f(u0, y0a, 0), c0), F.vert(...f(u1, y1a, 0), c0), F.vert(...f(u0, y0a, deep), c1), F.vert(...f(u1, y1a, deep), c1));
    strip(-w, y0, -w, y0 + hgt, LIT, IN);
    strip(w, y0 + hgt, w, y0, LIT, IN);
    strip(-w, y0 + hgt, w, y0 + hgt, '#3e3b35', IN);
    strip(w, y0 + .03, -w, y0 + .03, '#4b4840', IN);
    F.quad(F.vert(...f(-w, y0, deep), IN), F.vert(...f(w, y0, deep), IN), F.vert(...f(-w, y0 + hgt, deep), IN), F.vert(...f(w, y0 + hgt, deep), IN));
  }
  // the path from the crossing to the tunnel, and the zebra stripes on the road
  for (let k = 0; k < TOP.crossing.length - 1; k++) {
    const [ax, az] = TOP.crossing[k], [bx, bz] = TOP.crossing[k + 1], yaw = yawTo([ax, az], [bx, bz]), len = Math.hypot(bx - ax, bz - az);
    const cx = (ax + bx) / 2, cz = (az + bz) / 2;
    if (k === 0) for (let s = 0; s < 4; s++) { const t = (s + .5) / 6; F.box(ax + (bx - ax) * t, gy(ax, az) + .1, az + (bz - az) * t, 2.6, .02, .45, yaw + Math.PI / 2, '#e6e3da'); }
    else F.box(cx, gy(cx, cz) + .03, cz, 2.2, .06, len + .4, yaw, '#8f8a80');
  }
  // the bike rack: a grey bar on hoops, six places
  {
    const [x, z] = TOP.rack, yaw = along, y0 = gy(x, z);
    for (let k = -2.5; k <= 2.5; k++) { const cx = x + Math.cos(yaw) * k * .8, cz = z + Math.sin(yaw) * k * .8; F.box(cx, y0, cz, .06, .85, .7, yaw, STEEL); }
    F.box(x, y0 + .8, z, 4.8, .06, .06, yaw, STEEL);
  }
  // benches beside the parking lane
  const benchSpots = TOP.benches.map(([x, z]) => {
    const i = nearest(P, x, z), h = Math.atan2(P[i + 1][0] - P[i][0], -(P[i + 1][1] - P[i][1]));
    // facing the road (the bench is on its right, the parking side)
    const s = Math.sign((x - P[i][0]) * Math.cos(h) + (z - P[i][1]) * Math.sin(h)) || 1, yaw = h - s * Math.PI / 2, y0 = gy(x, z);
    F.box(x, y0, z, 1.9, .44, .45, yaw, WOOD);
    F.box(x - Math.sin(yaw) * .22, y0 + .44, z + Math.cos(yaw) * .22, 1.9, .45, .07, yaw, WOOD);
    return { x, z, y: y0, yaw };
  });
  // the post-and-cable fence along the west side of the last 120 m of the climb, open at the crossing
  const fence = [];
  for (let i = top - 60; i < top - 4; i += 2) {
    const h = Math.atan2(P[i + 1][0] - P[i][0], -(P[i + 1][1] - P[i][1])), d = -(P[i][3] / 2 + 2.2);
    fence.push([P[i][0] + Math.cos(h) * d, P[i][1] + Math.sin(h) * d]);
  }
  fence.forEach(([x, z], k) => {
    const y0 = gy(x, z);
    F.box(x, y0 - .2, z, .14, 1.25, .14, 0, WOOD);
    if (k === 0) return;
    const [px, pz] = fence[k - 1], py = gy(px, pz);
    for (const hgt of [.45, .8]) F.quad(F.vert(px, py + hgt, pz, CABLE), F.vert(x, y0 + hgt, z, CABLE), F.vert(px, py + hgt + .025, pz, CABLE), F.vert(x, y0 + hgt + .025, z, CABLE));
  });
  for (const g of signs) if (g.post) for (const s of [-1, 1]) F.box(g.cx + Math.cos(g.yaw) * s * g.w * .4, gy(g.cx, g.cz), g.cz + Math.sin(g.yaw) * s * g.w * .4, .09, g.y - gy(g.cx, g.cz) + g.h, .09, g.yaw, '#4a3a2a');
  const tex = textures();
  const group = new T.Group();
  group.name = 'hawk-hill-summit';
  group.add(F.mesh('hawk-hill-summit', tex?.concrete, 3.2), B.mesh('hawk-hill-summit-block', tex?.block, 1.6));
  if (tex) group.add(signMesh(signs, tex.signs, gy));
  return { mesh: group, benches: benchSpots, triangles: F.count() + B.count() + signs.length * 2 };
}

/** The surfaces, drawn once (canvas): board-formed concrete, split-face block, and the signs (null outside a page). */
let made = null;
function textures() {
  if (typeof document === 'undefined') return null;
  if (made) return made;
  const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); return c; };
  const rand = (() => { let a = 1234567; return () => ((a = (a * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); })();
  const grain = (g, w, h, n, lo, hi) => { for (let k = 0; k < n; k++) { const v = lo + rand() * (hi - lo); g.fillStyle = `rgba(${v},${v},${v},.10)`; g.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1 + rand() * 3); } };
  const wrap = (c, srgb = true) => { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = T.SRGBColorSpace; return t; };
  // (light greys round 0.9, so the faces keep their own colours and take the texture's grain)
  // weathered poured concrete (the portal of the Hawk Hill tunnel, Commons 2019): no courses or joints, only the
  // mottling of the pour, rust-dark streaks run down from the top, lichen, and a few form-tie holes in a loose grid
  const concrete = canvas(512, 512, (g, w, h) => {
    g.fillStyle = '#dedbd2'; g.fillRect(0, 0, w, h);
    for (let k = 0; k < 260; k++) {                                   // broad mottling, light and dark
      const v = 175 + rand() * 80, x = rand() * w, y = rand() * h, r = 20 + rand() * 70;
      const grd = g.createRadialGradient(x, y, 0, x, y, r); grd.addColorStop(0, `rgba(${v},${v - 3},${v - 9},.22)`); grd.addColorStop(1, `rgba(${v},${v - 3},${v - 9},0)`);
      g.fillStyle = grd; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    grain(g, w, h, 16000, 120, 255);
    for (let k = 0; k < 34; k++) {                                    // streaks running down
      const x = rand() * w, top = rand() * h * .5, len = 80 + rand() * 260, wd = 2 + rand() * 10;
      const grd = g.createLinearGradient(0, top, 0, top + len); grd.addColorStop(0, 'rgba(70,62,50,.26)'); grd.addColorStop(1, 'rgba(70,62,50,0)');
      g.fillStyle = grd; g.fillRect(x, top, wd, len);
    }
    for (let k = 0; k < 40; k++) {                                    // lichen, grey-green and ochre
      const x = rand() * w, y = rand() * h, r = 3 + rand() * 12;
      g.fillStyle = rand() < .6 ? 'rgba(150,160,120,.35)' : 'rgba(190,160,90,.3)';
      g.beginPath(); g.ellipse(x, y, r, r * (.5 + rand() * .5), rand() * 3, 0, Math.PI * 2); g.fill();
    }
    for (let x = 40; x < w; x += 128) for (let y = 50; y < h; y += 128) { g.fillStyle = 'rgba(60,58,54,.5)'; g.beginPath(); g.arc(x + rand() * 6, y + rand() * 6, 2.2, 0, Math.PI * 2); g.fill(); }
  });
  const block = canvas(256, 256, (g, w, h) => {
    g.fillStyle = '#9a9892'; g.fillRect(0, 0, w, h); // the mortar
    for (let r = 0; r < 8; r++) for (let c = -1; c < 4; c++) {
      const x = c * 64 + (r % 2) * 32, y = r * 32, v = 205 + rand() * 45;
      g.fillStyle = `rgb(${v},${v - 4},${v - 10})`; g.fillRect(x + 2, y + 2, 60, 28);
    }
    grain(g, w, h, 7000, 120, 255);
  });
  const signs = canvas(512, 256, (g) => {
    // cell 0: the restroom sign, brown with the two figures; cell 1: the park's brown sign at the tunnel
    g.fillStyle = '#5b3a24'; g.fillRect(0, 0, 256, 256); g.strokeStyle = '#efe7d2'; g.lineWidth = 8; g.strokeRect(14, 14, 228, 228);
    g.fillStyle = '#efe7d2';
    const figure = (x, skirt) => { g.beginPath(); g.arc(x, 72, 18, 0, Math.PI * 2); g.fill(); if (skirt) { g.beginPath(); g.moveTo(x, 96); g.lineTo(x - 30, 170); g.lineTo(x + 30, 170); g.fill(); g.fillRect(x - 16, 170, 10, 42); g.fillRect(x + 6, 170, 10, 42); } else { g.fillRect(x - 20, 96, 40, 76); g.fillRect(x - 18, 170, 14, 44); g.fillRect(x + 4, 170, 14, 44); } };
    figure(84, false); figure(172, true); g.fillRect(126, 60, 4, 150);
    g.fillStyle = '#5b3a24'; g.fillRect(256, 0, 256, 256); g.strokeStyle = '#efe7d2'; g.lineWidth = 6; g.strokeRect(268, 12, 232, 232);
    g.fillStyle = '#efe7d2'; g.textAlign = 'center'; g.font = 'bold 44px Georgia, serif'; g.fillText('HAWK HILL', 384, 92);
    g.font = '26px Georgia, serif'; g.fillText('Battery 129', 384, 146); g.fillText('tunnel to the overlook', 384, 184);
    g.fillRect(310, 112, 148, 3);
  });
  made = { concrete: wrap(concrete), block: wrap(block), signs: wrap(signs) };
  return made;
}

/** The signs: each a board facing out from its wall (or on two posts), with its cell of the sign texture. */
function signMesh(list, map, gy) {
  const pos = [], uv = [], index = [];
  for (const s of list) {
    const f = (u, y) => [s.cx + Math.cos(s.yaw) * u + Math.sin(s.yaw) * s.v, y, s.cz + Math.sin(s.yaw) * u - Math.cos(s.yaw) * s.v];
    const k = pos.length / 3, u0 = s.cell * .5;
    for (const [u, y, a, b] of [[-s.w / 2, s.y, 0, 0], [s.w / 2, s.y, 1, 0], [-s.w / 2, s.y + s.h, 0, 1], [s.w / 2, s.y + s.h, 1, 1]]) {
      pos.push(...f(u, y)); uv.push(u0 + (1 - a) * .5, b); // (seen from the front, the u runs the other way)
    }
    index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const m = new T.Mesh(g, new T.MeshStandardMaterial({ map, roughness: .7, side: T.DoubleSide }));
  m.name = 'hawk-hill-signs'; m.matrixAutoUpdate = false;
  return m;
}

function nearest(P, x, z) {
  let best = Infinity, k = 0;
  for (let i = 0; i < P.length - 1; i++) { const d = (P[i][0] - x) ** 2 + (P[i][1] - z) ** 2; if (d < best) { best = d; k = i; } }
  return k;
}

/**
 * The people at the top: where each stands and what they do. Pure, so the spec can read it. kinds: 'cheer' (by the
 * road below the finish, facing it), 'sit' (on a bench), 'eat' (standing by a bike, a bar to the mouth now and then),
 * 'talk' (standing in a pair, turned to each other).
 */
export function summitPeople(route, benches = []) {
  const P = route.points, top = route.summit ?? P.length - 1, out = [];
  const roadside = (i, d) => { const h = Math.atan2(P[i + 1][0] - P[i][0], -(P[i + 1][1] - P[i][1])); return { x: P[i][0] + Math.cos(h) * d, z: P[i][1] + Math.sin(h) * d, h }; };
  // the crowd: both sides of the last 40 m, a step back from the road's edge, facing it
  [[-14, -1], [-12, 1], [-10, -1], [-9, 1], [-7, -1], [-6, 1], [-5, -1], [-17, 1], [-19, -1]].forEach(([back, s], k) => {
    const i = top + back, w = P[i][3] / 2 + 1.3 + (k % 3) * .35, p = roadside(i, s * w);
    out.push({ kind: 'cheer', x: p.x, z: p.z, h: p.h - s * Math.PI / 2 + (k % 2 ? .3 : -.3) * s, k });
  });
  // riders at the top: two on benches, three by their bikes at the rack, a pair talking by the toilets
  benches.slice(0, 2).forEach((b, k) => out.push({ kind: 'sit', x: b.x, z: b.z, h: b.yaw, y: b.y, k: 20 + k }));
  const [rx, rz] = TOP.rack;
  [[-1.2, 1.4], [.6, 1.6], [2.2, 1.3]].forEach(([a, off], k) => out.push({ kind: 'eat', x: rx + a, z: rz - off, h: Math.PI * (k % 2 ? .65 : 1.25), k: 30 + k, bike: true }));
  out.push({ kind: 'talk', x: -9300.2, z: -3486.8, h: Math.PI * 1.3, k: 40 }, { kind: 'talk', x: -9301.5, z: -3488.1, h: Math.PI * .3, k: 41, bike: true });
  return out;
}

/** The people as skinned bodies, with bikes beside the riders. Call frame(dt, rider) each frame while near the top. */
export function createSummitCrowd(parent, { route, groundAt, benches, makeBike, riderFiles = [] }) {
  const plan = summitPeople(route, benches);
  const near = createNearBodies(parent, plan.length);
  near.group.name = 'hawk-hill summit people';
  const P = route.points, top = route.summit ?? P.length - 1, finish = { x: P[top][0], z: P[top][1] };
  const people = plan.map((p) => ({
    ...p, y: p.y ?? (groundAt(p.x, p.z) ?? P[top][2]),
    // (the riders, the ones at the top who are not in the crowd at the finish, wear the runners' tights and tops, the
    //  bodies the player's own rider is made from: trainer/bike-rider.js)
    m: { seed: 7919 * (p.k + 3) + 104729, kind: 'adult', ...(p.kind === 'cheer' || !riderFiles.length ? {} : { file: riderFiles[p.k % riderFiles.length] }), d: bodyDims({ height: 1.62 + ((p.k * 37) % 9) * .03, build: ((p.k * 53) % 7) / 3 - 1 }), tone: (p.k * .618) % 1 },
    dist: Infinity,
  }));
  // bikes leaning beside the riders who have one (the player's own model, in other paints)
  const bikes = [];
  if (makeBike) for (const e of people) if (e.bike) {
    const b = makeBike(['golden-gate', 'fog', 'bay-blue', 'cypress'][e.k % 4]);
    if (!b) continue;
    const g = b.group, side = 0.75;
    g.position.set(e.x + Math.cos(e.h) * side, e.y, e.z + Math.sin(e.h) * side);
    g.rotation.set(0, -e.h + Math.PI / 2 + .2, 0.16); // across the rider's right, leaning on its stand side
    g.name = 'hawk-hill summit bike';
    parent.add(g); bikes.push(g);
  }
  // a bar in the hand of each rider who eats
  const barGeo = new T.BoxGeometry(.035, .13, .018), barMat = new T.MeshStandardMaterial({ color: '#c8a23a', roughness: .5 });
  const bars = new Map(people.filter((e) => e.kind === 'eat').map((e) => { const m = new T.Mesh(barGeo, barMat); m.visible = false; near.group.add(m); return [e, m]; }));
  let clock = 0, cheer = 0;
  const toLocal = (e, x, y, z) => { const fx = Math.sin(e.h), fz = -Math.cos(e.h), rx = Math.cos(e.h), rz = Math.sin(e.h), dx = x - e.x, dz = z - e.z; return [dx * rx + dz * rz, y - e.y, -(dx * fx + dz * fz)]; };
  const toWorld = (e, [u, y, v], out) => out.set(e.x + u * Math.cos(e.h) + v * Math.sin(e.h), e.y + y, e.z + u * Math.sin(e.h) - v * Math.cos(e.h));

  function pose(e, rider) {
    const { m } = e, d = m.d, beat = clock + e.k * 1.7;
    if (e.kind === 'sit') return { ...sitBench(d, { seat: .44 }), hTurn: Math.sin(beat * .3) * .35 };
    if (e.kind === 'cheer') {
      const base = { hipY: d.hipY * .995, hTurn: (m.tone - .5) * .3 };
      if (!rider || cheer <= .01) return { ...base, handL: { c: [-.18, .02, -.1] }, handR: { c: [.18, .02, -.1] } }; // hands together, waiting
      return cheerPose(base, e.k % 2 ? 'L' : 'R', toLocal(e, rider.x, rider.y + 1.2, rider.z), cheer, false, (e.k * .37) % 1, d, clock);
    }
    if (e.kind === 'eat') {
      const bite = Math.max(0, Math.sin(beat * .9)) ** 3; // a bite every few seconds
      return { hipY: d.hipY * .995, hTurn: Math.sin(beat * .25) * .4, handR: { c: [.05 + (1 - bite) * .12, .1 + bite * .42, -.12 - bite * .05] }, elbowR: { c: [1, -.6, .1] }, mouth: bite * .3 };
    }
    // talk: turned to the other, one hand going
    return { hipY: d.hipY * .995, hTurn: .25 * Math.sin(beat * .4), handR: { c: [.2, .1 + .08 * Math.sin(beat * 2.3), -.25] }, elbowR: { c: [1, -.5, 0] }, mouth: .2 * Math.max(0, Math.sin(beat * 6)) };
  }

  const at = new T.Vector3();
  function frame(dt, rider) {
    clock += dt;
    const close = rider ? Math.hypot(rider.x - finish.x, rider.z - finish.z) : Infinity;
    const want = close < CHEER_M ? 1 : 0;
    cheer += (want - cheer) * Math.min(1, dt * (want ? 3 : 1));
    for (const e of people) e.dist = rider ? Math.hypot(rider.x - e.x, rider.z - e.z) : Infinity;
    const list = [...people].sort((a, b) => a.dist - b.dist);
    near.ahead(list);
    near.begin();
    const ready = near.choose(list);
    for (const e of list) {
      const bar = bars.get(e);
      if (!ready.has(e)) { if (bar) bar.visible = false; continue; }
      const p = pose(e, rider), j = solvePose(e.m.d, p);
      e.wx = e.x; e.wy = e.y; e.wz = e.z; e.wh = e.h; e.pose = p;
      near.draw(e, j);
      if (bar) { bar.visible = true; toWorld(e, [j.wrR[0], j.wrR[1] + .05, j.wrR[2] - .02], at); bar.position.copy(at); bar.rotation.set(0, -e.h, .3); }
    }
    near.end(dt);
  }
  function dispose() { for (const b of bikes) b.removeFromParent(); near.group.removeFromParent(); barGeo.dispose(); barMat.dispose(); }
  return { frame, dispose, info: () => ({ people: people.length, bikes: bikes.length, near: near.info?.() }) };
}
