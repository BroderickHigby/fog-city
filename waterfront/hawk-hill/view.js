// The Marin Headlands as the Hawk Hill ride draws them: the USGS 3DEP ground with the NAIP photo on it, built by
// distance (fine near the rider, coarse far off, one piece a frame), the road from the bridge to the summit, and the
// viaduct at the bridge's north end that the bridge model leaves out. The bridge itself is the city's (gg-air).
import * as T from 'three';
import { GRID, WATER, KIND, BIKE_LANE, laneSpan } from './grid.mjs';
import { toBridge } from '../heist/deck.mjs';

/** Cells of the ground grid in one piece. */
const CH = 128;
/** Nothing of the ground south of this line (z, m): the strait, and San Francisco beyond it, are the city's. */
export const SOUTH = -2275;
/** How far apart the corners of a piece are (cells), by its distance from the camera (m). */
const LEVELS = [[450, 1], [1100, 2], [2600, 4], [Infinity, 8]];
/** The skirt each piece hangs round its edge, so a coarse piece beside a fine one leaves no crack (m). */
const SKIRT = 12;
/** The bridge model draws its deck (with the sidewalks) between these places along it (heist/deck.mjs). */
const DRAWN_T = [-840, 1730], DRAWN_C = 13.4;
/** Over the road as the city's streets are drawn (m). */
const LIFT = 0.1;
const ORANGE = '#c0362c';
/** The bridge's railing on the traffic side, in the bridge model's own International Orange as it reads in the sun. */
const RAIL = '#cf5632';
/** The guardrail's weathered wood. */
const PAINT = '#d9d6cc', YELLOW = '#d8a42b', DIRT = '#7a6c55';
/** The bike lane's width, from the edge line to its stripe (m; photos of lower Conzelman). */
/** Where lower Conzelman's uphill bike lane runs: route points from the road's start to the McCullough junction. */
const TIMBER = '#5e4a36', TIMBER_TOP = '#6e5843', POST = '#4f3e2e';
/** The photo's brightness on the ground, and the scan's mean (land-scrub.webp). */
// (the survey's summer photo, dry and pale, toward the winter-and-spring green of the coastal scrub in photos from the
//  top: Commons, 'Golden Gate Bridge seen from Hawk Hill', 2013, and 'View from Hawk Hill', 2015)
const GROUND_TINT = .6, DETAIL_MEAN = .1075; // (linear)

/** In a row of 0/1 flags: close gaps of up to `gap` and drop runs shorter than `least`. */
export function fillRuns(flags, gap, least) {
  const n = flags.length;
  for (let i = 0; i < n; i++) if (!flags[i] && i > 0 && flags[i - 1]) {
    let j = i; while (j < n && !flags[j]) j++;
    if (j < n && j - i <= gap) flags.fill(1, i, j);
    i = j - 1;
  }
  for (let i = 0; i < n; i++) if (flags[i]) {
    let j = i; while (j < n && flags[j]) j++;
    if (j - i < least) flags.fill(0, i, j);
    i = j - 1;
  }
  return flags;
}

/** The road's symbols, white on clear, three cells: a rider on a bike, an arrow up the road, a bike with two chevrons
 *  (the lane's symbol). Drawn once on a canvas; outside a page, nothing. */
let markTex = null;
function markTexture() {
  if (markTex || typeof document === 'undefined') return markTex;
  const c = document.createElement('canvas'); c.width = 384; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#ecebe4'; g.strokeStyle = '#ecebe4'; g.lineCap = 'round'; g.lineJoin = 'round';
  // (the texture's v runs up the road: the top of the canvas is the far end)
  const bike = (cx, cy, s) => {
    g.lineWidth = 7 * s;
    for (const y of [cy + 34 * s, cy - 34 * s]) { g.beginPath(); g.ellipse(cx, y, 14 * s, 22 * s, 0, 0, Math.PI * 2); g.stroke(); }
    g.beginPath(); g.moveTo(cx, cy + 34 * s); g.lineTo(cx, cy - 34 * s); g.stroke();
    g.beginPath(); g.moveTo(cx - 14 * s, cy - 30 * s); g.lineTo(cx + 14 * s, cy - 30 * s); g.stroke();
    g.beginPath(); g.arc(cx + 2 * s, cy + 2 * s, 9 * s, 0, Math.PI * 2); g.fill(); // the rider
  };
  bike(64, 140, 1.25);
  // the arrow
  g.beginPath(); g.moveTo(192, 30); g.lineTo(232, 100); g.lineTo(206, 100); g.lineTo(206, 230); g.lineTo(178, 230); g.lineTo(178, 100); g.lineTo(152, 100); g.closePath(); g.fill();
  bike(320, 170, 1);
  g.lineWidth = 9;
  for (const y of [40, 78]) { g.beginPath(); g.moveTo(290, y + 22); g.lineTo(320, y); g.lineTo(350, y + 22); g.stroke(); }
  markTex = new T.CanvasTexture(c); markTex.colorSpace = T.SRGBColorSpace; markTex.anisotropy = 8;
  return markTex;
}

export const holeBox = () => [GRID.x0, GRID.z0, GRID.x0 + (GRID.nx - 1) * GRID.step, SOUTH];

/**
 * heights: the Int16 grid of ground.bin (decimetres, WATER for the sea); route: route.json; cover: the photo's texture;
 * groundAt(x, z): the ground's height (m) or null over the sea. Returns { group, update(at), dispose(), stats() }.
 */
/** The worn trails on the top (local metres, [ax, az, bx, bz]): along the fence from the road's end, out to the benches
 *  and the overlook, and up from the parking lane. Placed by eye near the summit's features, not surveyed. */
const TOP_PATHS = [
  [-9296, -3501, -9270, -3470], [-9270, -3470, -9236, -3466], [-9236, -3466, -9206, -3492],
  [-9223.8, -3598.9, -9196, -3640], [-9163, -3622.3, -9140, -3660], [-9250, -3580, -9218, -3540],
];

export function createHawkView({ heights, route, cover, groundAt, detail = null, rock = null, shape = null, asphalt = null }) {
  const { nx, nz, step: cell, x0, z0 } = GRID;
  const topAt = [route.points[route.summit ?? route.points.length - 1][0], route.points[route.summit ?? route.points.length - 1][1]];
  const group = new T.Group();
  group.name = 'hawk-hill';
  // The photo is 3 m a pixel: up close the scanned grass and rock the Marin landforms use (art/land-scrub.webp, CC0)
  // breaks it up, at 9 m and 31 m, and the photo is taken down to the brightness of the city's own grass.
  const groundMat = new T.MeshStandardMaterial({ map: cover, roughness: 1, metalness: 0, name: 'hawk-hill-ground', color: new T.Color(GROUND_TINT * .9, GROUND_TINT * 1.02, GROUND_TINT * .74) });
  if (detail) {
    // Up close, the scans add the grass, scrub and stones (land-scrub), and on steep faces and road cuts sandstone
    // (land-rock, sideways): each divided by its own mean (art/land-scans.md), so the photo keeps its colours.
    groundMat.onBeforeCompile = (shader) => {
      shader.uniforms.tHawkDetail = { value: detail };
      shader.uniforms.tHawkRock = { value: rock ?? detail };
      shader.uniforms.hawkTop = { value: new T.Vector2(...topAt) };
      shader.uniforms.hawkPaths = { value: TOP_PATHS.map(([a, b, c, d]) => new T.Vector4(a, b, c, d)) };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHawkW;\nvarying float vHawkUp;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHawkW = (modelMatrix * vec4(position, 1.0)).xyz;\nvHawkUp = normalize(mat3(modelMatrix) * normal).y;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vHawkW;\nvarying float vHawkUp;\nuniform sampler2D tHawkDetail;\nuniform sampler2D tHawkRock;\nuniform vec2 hawkTop;\nuniform vec4 hawkPaths[6];')
        .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec2 xz = vHawkW.xz;
          float near = 1.0 - smoothstep(60.0, 420.0, length(xz - cameraPosition.xz));
          vec3 d = (texture2D(tHawkDetail, mat2(.92, .39, -.39, .92) * xz / 9.0).rgb + texture2D(tHawkDetail, mat2(.6, -.8, .8, .6) * xz / 31.0).rgb) * ${(0.5 / DETAIL_MEAN).toFixed(3)};
          float lum = clamp(dot(d, vec3(.3, .59, .11)), 0.4, 1.7);
          vec3 tone = clamp(d / max(lum, .2), vec3(.6), vec3(1.5));       // the scan's own green and brown
          diffuseColor.rgb *= mix(vec3(1.0), lum * mix(vec3(1.0), tone, .45), 0.75 * near);
          // close by, the grain of the ground itself: stones, tufts and dirt at a 2.5 m tile, strongest within 40 m
          float close = 1.0 - smoothstep(8.0, 45.0, length(vHawkW - cameraPosition));
          vec3 f = texture2D(tHawkDetail, mat2(.71, .71, -.71, .71) * xz / 2.5).rgb * ${(1 / DETAIL_MEAN).toFixed(3)};
          float fl = clamp(dot(f, vec3(.3, .59, .11)), 0.35, 1.9);
          diffuseColor.rgb *= mix(1.0, fl, 0.6 * close);
          // the coastal scrub as one rough mat over every slope that is not a cut: coyote brush, sage and dry grass, in
          // grey-green, olive and straw (Commons, 'Hike out from Kirby Cove', 2022; 'View from Hawk Hill', 2015). Every scan
          // is read turned off the grid and at two scales that do not divide each other, so no tile repeats as a pattern,
          // and the fine one fades out past 35 m before it can shimmer into lines
          {
            mat2 R1 = mat2(.83, .56, -.56, .83), R2 = mat2(.47, -.88, .88, .47);
            float dist = length(vHawkW - cameraPosition);
            float fine = 1.0 - smoothstep(12.0, 35.0, dist);
            float m1 = mix(1.0, dot(texture2D(tHawkDetail, R1 * xz / 2.3 + .13).rgb, vec3(.33)) * ${(1 / DETAIL_MEAN).toFixed(3)}, fine);
            float m2 = dot(texture2D(tHawkDetail, R2 * xz / 7.9 + .71).rgb, vec3(.33)) * ${(1 / DETAIL_MEAN).toFixed(3)} * .5
                     + dot(texture2D(tHawkDetail, R1 * xz / 19.3 + .29).rgb, vec3(.33)) * ${(1 / DETAIL_MEAN).toFixed(3)} * .5;
            float m3 = dot(texture2D(tHawkDetail, R2 * xz / 97.0 + .4).rgb, vec3(.33)) * ${(1 / DETAIL_MEAN).toFixed(3)};
            float m4 = dot(texture2D(tHawkDetail, R1 * xz / 233.0 + .8).rgb, vec3(.33)) * ${(1 / DETAIL_MEAN).toFixed(3)};
            vec3 greyGreen = vec3(.16, .18, .11), olive = vec3(.15, .15, .07), straw = vec3(.36, .29, .13);   // (linear)
            vec3 brush = mix(greyGreen, olive, smoothstep(.85, 1.2, m2));
            brush = mix(brush, straw, smoothstep(1.0, 1.3, m3 * .6 + m4 * .4) * .85);                         // dry grass
            brush *= clamp(pow(m1 * .5 + m2 * .5, 1.6), .45, 1.6);                                             // crowns and shade
            float mat = smoothstep(.62, .8, vHawkUp) * (0.6 + 0.35 * near);
            diffuseColor.rgb = mix(diffuseColor.rgb, brush, mat);
            // the top of the hill: wind-cropped grass, straw and olive in fine tufts, low plants in dark spots, and bare
            // dirt where people walk, on the trails and worn round the edges of the road's end (Commons, 'Hawk Hill
            // summit', 2015: pale, flat and trodden, few bushes)
            float topD = length(xz - hawkTop.xy);
            float onTop = (1.0 - smoothstep(110.0, 170.0, topD)) * smoothstep(.8, .92, vHawkUp);
            if (onTop > 0.0) {
              float t1 = dot(texture2D(tHawkDetail, R2 * xz / 1.1 + .3).rgb, vec3(.33)) * ${(1 / DETAIL_MEAN).toFixed(3)};
              float t2 = dot(texture2D(tHawkDetail, R1 * xz / 4.3 + .6).rgb, vec3(.33)) * ${(1 / DETAIL_MEAN).toFixed(3)};
              vec3 grass = mix(vec3(.27, .25, .12), vec3(.15, .17, .08), smoothstep(.8, 1.1, t2));        // straw … olive
              grass *= mix(1.0, clamp(t1, .6, 1.4), fine);
              grass = mix(grass, vec3(.08, .1, .055), smoothstep(1.12, 1.32, t2) * .75);                   // low plants
              float path = 0.0;
              for (int k = 0; k < 6; k++) {
                vec2 a = hawkPaths[k].xy, b = hawkPaths[k].zw, ab = b - a;
                float h = clamp(dot(xz - a, ab) / max(dot(ab, ab), 1e-3), 0.0, 1.0);
                float d = length(xz - a - ab * h);
                path = max(path, 1.0 - smoothstep(.55, 1.1 + .4 * t2, d));
              }
              float worn = (1.0 - smoothstep(6.0, 14.0, topD)) * smoothstep(.95, 1.1, t2);
              vec3 dirt = vec3(.34, .27, .19) * clamp(t1, .75, 1.25);
              grass = mix(grass, dirt, max(path, worn));
              diffuseColor.rgb = mix(diffuseColor.rgb, grass, onTop * .9);
            }
          }
          ${rock ? `float steep = smoothstep(0.74, 0.52, vHawkUp);
          vec2 side = vec2(xz.x + xz.y, vHawkW.y) / 7.0;
          vec3 r = texture2D(tHawkRock, side).rgb / vec3(0.644, 0.362, 0.179);
          // (the cuts are the Headlands' red chert, banded and broken: Commons, 'Hike out from Kirby Cove', 2022, below Conzelman)
          vec3 chert = vec3(.3, .16, .1) * clamp(dot(r, vec3(.33)), .55, 1.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, chert, steep * (0.35 + 0.45 * near));` : ''}
        }`);
    };
    groundMat.customProgramCacheKey = () => 'hawk-hill-ground' + (rock ? '-rock' : '');
  }
  const h0 = (i, j) => { const v = heights[Math.min(nz - 1, j) * nx + Math.min(nx - 1, i)]; return v === WATER ? -3 : v / 10; };
  // (shape: the ground as drawn, moved where something stands in it, such as the tunnel's portal at the top)
  const h = shape ? (i, j) => shape(x0 + Math.min(nx - 1, i) * cell, z0 + Math.min(nz - 1, j) * cell, h0(i, j)) : h0;
  const wet = (i, j) => heights[Math.min(nz - 1, j) * nx + Math.min(nx - 1, i)] === WATER;
  const W = (nx - 1) * cell, H = (nz - 1) * cell;

  const chunks = [];
  for (let cj = 0; cj * CH < nz - 1; cj++) for (let ci = 0; ci * CH < nx - 1; ci++) {
    const i0 = ci * CH, j0 = cj * CH, i1 = Math.min(i0 + CH, nx - 1), j1 = Math.min(j0 + CH, nz - 1);
    if (z0 + j0 * cell > SOUTH) continue;
    chunks.push({ i0, j0, i1, j1, box: [x0 + i0 * cell, z0 + j0 * cell, x0 + i1 * cell, z0 + j1 * cell], step: 0, mesh: null });
  }
  const lines = (a, b, s) => { const out = []; for (let v = a; v < b; v += s) out.push(v); out.push(b); return out; };

  function build(c, s) {
    const I = lines(c.i0, c.i1, s), J = lines(c.j0, c.j1, s), ni = I.length, nj = J.length;
    const pos = new Float32Array((ni * nj + 2 * (ni + nj)) * 3), uv = new Float32Array((ni * nj + 2 * (ni + nj)) * 2), index = [];
    let v = 0;
    const put = (i, j, y) => { const x = x0 + i * cell, z = z0 + j * cell; pos.set([x, y, z], v * 3); uv.set([(x - x0) / W, 1 - (z - z0) / H], v * 2); return v++; };
    for (const j of J) for (const i of I) put(i, j, h(i, j));
    const at = (a, b) => b * ni + a;
    for (let b = 0; b < nj - 1; b++) for (let a = 0; a < ni - 1; a++) {
      const iA = I[a], iB = I[a + 1], jA = J[b], jB = J[b + 1];
      if (z0 + jB * cell > SOUTH) continue;
      if (wet(iA, jA) && wet(iB, jA) && wet(iA, jB) && wet(iB, jB)) continue;
      const p = at(a, b), q = at(a + 1, b), r = at(a, b + 1), t = at(a + 1, b + 1);
      index.push(p, r, q, q, r, t);
    }
    // the skirt: each edge again, SKIRT lower
    const skirt = (edge, flip) => {
      const top = edge.map(([a, b]) => at(a, b)), low = edge.map(([a, b]) => put(I[a], J[b], h(I[a], J[b]) - SKIRT));
      for (let k = 0; k < edge.length - 1; k++) {
        if (z0 + J[edge[k + 1][1]] * cell > SOUTH || z0 + J[edge[k][1]] * cell > SOUTH) continue;
        if (flip) index.push(top[k], top[k + 1], low[k], low[k], top[k + 1], low[k + 1]);
        else index.push(top[k], low[k], top[k + 1], top[k + 1], low[k], low[k + 1]);
      }
    };
    skirt(I.map((_, a) => [a, 0]), true);
    skirt(I.map((_, a) => [a, nj - 1]), false);
    skirt(J.map((_, b) => [0, b]), false);
    skirt(J.map((_, b) => [ni - 1, b]), true);
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos.subarray(0, v * 3), 3));
    g.setAttribute('uv', new T.BufferAttribute(uv.subarray(0, v * 2), 2));
    g.setIndex(index);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const mesh = new T.Mesh(g, groundMat);
    mesh.name = 'hawk-hill-ground';
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    if (c.mesh) { group.remove(c.mesh); c.mesh.geometry.dispose(); }
    c.mesh = mesh; c.step = s;
    group.add(mesh);
  }
  const wants = (c, at) => {
    const dx = Math.max(c.box[0] - at.x, 0, at.x - c.box[2]), dz = Math.max(c.box[1] - at.z, 0, at.z - c.box[3]), d = Math.hypot(dx, dz);
    return LEVELS.find(([far]) => d < far)[1];
  };
  // all of it coarse at once (some hundred triangles a piece), so nothing is missing on the first frame
  for (const c of chunks) build(c, 8);

  /** Each frame: the nearest piece that is coarser or finer than its distance asks is built again. */
  function update(at, most = 1) {
    let built = 0;
    while (built < most) {
      let best = null, bestD = Infinity;
      for (const c of chunks) {
        const s = wants(c, at);
        if (s === c.step) continue;
        const d = Math.hypot((c.box[0] + c.box[2]) / 2 - at.x, (c.box[1] + c.box[3]) / 2 - at.z) * (s < c.step ? 1 : 3);
        if (d < bestD) { bestD = d; best = [c, s]; }
      }
      if (!best) return built;
      build(...best);
      built++;
    }
    return built;
  }

  // ---- the road, and the north viaduct ----
  const P = route.points, n = P.length, enter = route.enter ?? 0, summit = route.summit ?? n - 1;
  const pos = [], color = [], index = [], col = new T.Color();
  const vert = (x, y, z, hex) => { col.set(hex); pos.push(x, y, z); color.push(col.r, col.g, col.b); return pos.length / 3 - 1; };
  const quad = (a, b, c, d) => index.push(a, c, b, b, c, d);
  const heading = (i) => { const a = P[Math.max(0, Math.min(n - 2, i))], b = P[Math.max(1, Math.min(n - 1, i + 1))]; return Math.atan2(b[0] - a[0], -(b[1] - a[1])); };
  const side = (i, d, dy, hex) => { const hh = heading(i); return vert(P[i][0] + Math.cos(hh) * d, P[i][2] + dy, P[i][1] + Math.sin(hh) * d, hex); };
  const drawnByBridge = (i) => { const b = toBridge(P[i][0], P[i][1]); return P[i][4] === KIND.sidewalk && b.t > DRAWN_T[0] && b.t < DRAWN_T[1] && Math.abs(b.c) < DRAWN_C; };
  const viaduct = (i) => P[i][4] === KIND.sidewalk && !drawnByBridge(i) && P[i][2] - (groundAt(P[i][0], P[i][1]) ?? -50) > 2;
  const band = (from, to, dy, hex, only) => {
    for (let i = enter; i < summit; i++) {
      if (!only(i) || !only(i + 1)) continue;
      quad(side(i, from, dy, hex), side(i, to, dy, hex), side(i + 1, from, dy, hex), side(i + 1, to, dy, hex));
    }
  };
  const [laneFrom, laneTo] = laneSpan(P), marks = [];
  const L0 = BIKE_LANE.edge + BIKE_LANE.width, L1 = L0 + BIKE_LANE.line, LM = BIKE_LANE.edge + BIKE_LANE.width / 2;
  const paint = { [KIND.road]: '#646462', [KIND.path]: '#55524d', [KIND.sidewalk]: '#7d7a73' };
  for (let i = enter; i < summit; i++) {
    if (drawnByBridge(i) && drawnByBridge(i + 1)) continue;
    const hw = P[i][3] / 2, hw2 = P[i + 1][3] / 2, hex = paint[P[i][4]];
    const hh = heading(i), hh2 = heading(i + 1);
    const a = vert(P[i][0] - Math.cos(hh) * hw, P[i][2] + LIFT, P[i][1] - Math.sin(hh) * hw, hex), b = vert(P[i][0] + Math.cos(hh) * hw, P[i][2] + LIFT, P[i][1] + Math.sin(hh) * hw, hex);
    const c = vert(P[i + 1][0] - Math.cos(hh2) * hw2, P[i + 1][2] + LIFT, P[i + 1][1] - Math.sin(hh2) * hw2, hex), d = vert(P[i + 1][0] + Math.cos(hh2) * hw2, P[i + 1][2] + LIFT, P[i + 1][1] + Math.sin(hh2) * hw2, hex);
    quad(a, b, c, d);
    // the road's paint, as on Conzelman Road (OpenStreetMap ways 1302287450, 1486414622-26 and 52721856): below the
    // McCullough Road junction the road is one way down for cars, with a bike lane up on the rider's right; above it,
    // two ways with a double yellow line and bike symbols in the lanes (sharrows)
    if (P[i][4] === KIND.road) {
      const lane = i >= laneFrom && i < laneTo;
      for (const s of [-1, 1]) quad(side(i, s * (hw - .35), LIFT + .01, PAINT), side(i, s * (hw - .2), LIFT + .01, PAINT), side(i + 1, s * (hw2 - .35), LIFT + .01, PAINT), side(i + 1, s * (hw2 - .2), LIFT + .01, PAINT));
      if (lane) quad(side(i, hw - L1, LIFT + .01, PAINT), side(i, hw - L0, LIFT + .01, PAINT), side(i + 1, hw2 - L1, LIFT + .01, PAINT), side(i + 1, hw2 - L0, LIFT + .01, PAINT));
      // (no centre line on the plaza's ramp and footbridge before the bridge: a path, not Conzelman)
      else if (i > laneFrom) for (const c of [-.17, .07]) quad(side(i, c, LIFT + .01, YELLOW), side(i, c + .1, LIFT + .01, YELLOW), side(i + 1, c, LIFT + .01, YELLOW), side(i + 1, c + .1, LIFT + .01, YELLOW));
      // the dirt and gravel edge, down to the ground
      for (const s of [-1, 1]) {
        const edge = (k, d) => { const hh = heading(k), x = P[k][0] + Math.cos(hh) * d, z = P[k][1] + Math.sin(hh) * d, g = groundAt(x, z) ?? P[k][2] - 1; return vert(x, Math.max(P[k][2] - .8, Math.min(P[k][2] + LIFT - .04, g + .05)), z, DIRT); };
        const k0 = s * (P[i][3] / 2), k1 = s * (P[i + 1][3] / 2);
        quad(side(i, k0, LIFT - .01, DIRT), edge(i, k0 + s * 1.1), side(i + 1, k1, LIFT - .01, DIRT), edge(i + 1, k1 + s * 1.1));
      }
      // (a bike and an arrow every 40 m, as the lane's stencils are painted; Caltrans MUTCD 9C-3)
      if (lane && i % 20 === 0) marks.push({ i, d: hw - LM, cell: 0 }, { i: i + 3, d: hw - LM, cell: 1 });
      if (!lane && i > laneFrom && i % 40 === 0) marks.push({ i, d: hw / 2 + .1, cell: 2 });
    }
  }
  // The viaduct north of the bridge (US 101 over the Fort Baker road): the sidewalk on its west edge, the highway's
  // lanes to the right of it, a wall of concrete under both, piers to the ground, and the bridge's orange rail.
  const half = 1.35, deckRight = 26, thick = 1.8;
  band(half, half + .5, LIFT + .55, '#b9b4a8', viaduct);                  // the barrier between the path and the lanes (top)
  band(half + .5, deckRight, LIFT - .02, '#3a3b3d', viaduct);              // the lanes
  for (let i = enter; i < summit; i++) {
    if (!viaduct(i) || !viaduct(i + 1)) continue;
    // the faces: the barrier's sides, the outer edges going down, and the underside
    quad(side(i, half, LIFT, '#a9a497'), side(i, half, LIFT + .55, '#a9a497'), side(i + 1, half, LIFT, '#a9a497'), side(i + 1, half, LIFT + .55, '#a9a497'));
    quad(side(i, half + .5, LIFT + .55, '#a9a497'), side(i, half + .5, LIFT, '#a9a497'), side(i + 1, half + .5, LIFT + .55, '#a9a497'), side(i + 1, half + .5, LIFT, '#a9a497'));
    quad(side(i, -half - .3, LIFT - thick, '#8f8a7e'), side(i, -half - .3, LIFT, '#8f8a7e'), side(i + 1, -half - .3, LIFT - thick, '#8f8a7e'), side(i + 1, -half - .3, LIFT, '#8f8a7e'));
    quad(side(i, deckRight, LIFT, '#8f8a7e'), side(i, deckRight, LIFT - thick, '#8f8a7e'), side(i + 1, deckRight, LIFT, '#8f8a7e'), side(i + 1, deckRight, LIFT - thick, '#8f8a7e'));
    quad(side(i, deckRight, LIFT - thick, '#77736a'), side(i, -half - .3, LIFT - thick, '#77736a'), side(i + 1, deckRight, LIFT - thick, '#77736a'), side(i + 1, -half - .3, LIFT - thick, '#77736a'));
    // the rail on the west edge: two bars on posts
    for (const [lo, hi] of [[.45, .6], [1.05, 1.2]]) quad(side(i, -half - .25, LIFT + lo, ORANGE), side(i, -half - .25, LIFT + hi, ORANGE), side(i + 1, -half - .25, LIFT + lo, ORANGE), side(i + 1, -half - .25, LIFT + hi, ORANGE));
    if (i % 2 === 0) quad(side(i, -half - .25, LIFT, ORANGE), side(i, -half - .25, LIFT + 1.2, ORANGE), vert(...offset(i, -half - .25, .12, LIFT), ORANGE), vert(...offset(i, -half - .25, .12, LIFT + 1.2), ORANGE));
    // piers every 30 m, under the path and under the lanes
    if (i % 15 === 0) for (const d of [0, 13, deckRight - 2]) pier(i, d);
  }
  // On the bridge the path is kept from the lanes by the bridge's own railing on the traffic side: orange steel, a top
  // rail and a mid rail on posts, about 1.1 m (photos from the west sidewalk; the coordinator's review 2026-12-30: with
  // nothing there the rider seemed to share the lane with the cars). One run along the right edge of the path, in the
  // view's own mesh: no extra draw call, about 5,400 triangles over the 2.7 km.
  for (let i = enter; i < summit; i++) {
    if (!drawnByBridge(i) || !drawnByBridge(i + 1)) continue;
    const e = P[i][3] / 2 - .05, e2 = P[i + 1][3] / 2 - .05;
    for (const [lo, hi] of [[.5, .58], [1.02, 1.12]]) quad(side(i, e, LIFT + lo, RAIL), side(i, e, LIFT + hi, RAIL), side(i + 1, e2, LIFT + lo, RAIL), side(i + 1, e2, LIFT + hi, RAIL));
    if (i % 2 === 0) quad(side(i, e, LIFT, RAIL), side(i, e, LIFT + 1.12, RAIL), vert(...offset(i, e, .1, LIFT), RAIL), vert(...offset(i, e, .1, LIFT + 1.12), RAIL));
  }
  // where the way stands over the ground off the bridge and the viaduct (the ramp up from the Welcome Center): a wall
  // down each side and a concrete rail along it
  const raised = (i) => !drawnByBridge(i) && !viaduct(i) && P[i][2] - (groundAt(P[i][0], P[i][1]) ?? P[i][2] - 12) > .6;
  for (let i = enter; i < summit; i++) {
    if (!raised(i) || !raised(i + 1)) continue;
    for (const s of [-1, 1]) {
      const e = s * (P[i][3] / 2 + .15), e2 = s * (P[i + 1][3] / 2 + .15);
      const down = (k, d) => { const hh = heading(k), x = P[k][0] + Math.cos(hh) * d, z = P[k][1] + Math.sin(hh) * d; return vert(x, (groundAt(x, z) ?? P[k][2] - 12) - .5, z, '#8f8a7e'); };
      quad(down(i, e), side(i, e, LIFT, '#a39e92'), down(i + 1, e2), side(i + 1, e2, LIFT, '#a39e92'));
      quad(side(i, e, LIFT, '#b3aea2'), side(i, e, LIFT + .85, '#b3aea2'), side(i + 1, e2, LIFT, '#b3aea2'), side(i + 1, e2, LIFT + .85, '#b3aea2'));
    }
  }
  function offset(i, d, along, dy) { const hh = heading(i); return [P[i][0] + Math.cos(hh) * d + Math.sin(hh) * along, P[i][2] + dy, P[i][1] + Math.sin(hh) * d - Math.cos(hh) * along]; }
  function pier(i, d) {
    const hh = heading(i), cx = P[i][0] + Math.cos(hh) * d, cz = P[i][1] + Math.sin(hh) * d, top = P[i][2] + LIFT - thick, foot = (groundAt(cx, cz) ?? 0) - 1, r = 1.1;
    const corner = (u, w, y) => vert(cx + Math.cos(hh) * u + Math.sin(hh) * w, y, cz + Math.sin(hh) * u - Math.cos(hh) * w, '#9a958a');
    const ring = [[-r, -r], [r, -r], [r, r], [-r, r]];
    for (let k = 0; k < 4; k++) { const [u1, w1] = ring[k], [u2, w2] = ring[(k + 1) % 4]; quad(corner(u1, w1, foot), corner(u2, w2, foot), corner(u1, w1, top), corner(u2, w2, top)); }
  }
  // Conzelman Road's guardrail: wooden posts and a timber rail on the side where the hill falls away (the ground 6 m
  // out more than 1.2 m under the road), in runs of 12 m or more; short gaps in a run are closed. It stands where the
  // ride's wall is (ride.mjs EDGE), so the wall the rider meets is one they can see.
  const onRoad = (i) => P[i][4] === KIND.road && !raised(i) && !viaduct(i);
  for (const s of [-1, 1]) {
    const want = new Uint8Array(n);
    for (let i = enter; i <= summit; i++) {
      if (!onRoad(i)) continue;
      const hh = heading(i), d = P[i][3] / 2 + 6, g = groundAt(P[i][0] + Math.cos(hh) * d * s, P[i][1] + Math.sin(hh) * d * s);
      want[i] = g === null || P[i][2] - g > 1.2 ? 1 : 0;
    }
    fillRuns(want, 6, 6);
    for (let i = enter; i < summit; i++) {
      if (!want[i] || !want[i + 1]) continue;
      const e = s * (P[i][3] / 2 + .45), e2 = s * (P[i + 1][3] / 2 + .45);
      for (const [lo, hi] of [[.42, .72]]) {
        quad(side(i, e, LIFT + lo, TIMBER), side(i, e, LIFT + hi, TIMBER), side(i + 1, e2, LIFT + lo, TIMBER), side(i + 1, e2, LIFT + hi, TIMBER));
        quad(side(i, e, LIFT + hi, TIMBER_TOP), side(i, e + s * .16, LIFT + hi, TIMBER_TOP), side(i + 1, e2, LIFT + hi, TIMBER_TOP), side(i + 1, e2 + s * .16, LIFT + hi, TIMBER_TOP));
      }
      post(i, e + s * .22, .2, .8, POST);
    }
  }
  function post(i, d, w, tall, hex) {
    const hh = heading(i), cx = P[i][0] + Math.cos(hh) * d, cz = P[i][1] + Math.sin(hh) * d, foot = Math.min(P[i][2], groundAt(cx, cz) ?? P[i][2]) - .3, top = P[i][2] + LIFT + tall, r = w / 2;
    const corner = (u, v, y) => vert(cx + Math.cos(hh) * u + Math.sin(hh) * v, y, cz + Math.sin(hh) * u - Math.cos(hh) * v, hex);
    const ring = [[-r, -r], [r, -r], [r, r], [-r, r]];
    for (let k = 0; k < 4; k++) { const [u1, v1] = ring[k], [u2, v2] = ring[(k + 1) % 4]; quad(corner(u1, v1, foot), corner(u2, v2, foot), corner(u1, v1, top), corner(u2, v2, top)); }
    quad(corner(-r, -r, top), corner(r, -r, top), corner(-r, r, top), corner(r, r, top));
  }
  // the finish: a checkered line right across the road at the summit
  {
    const i = summit - 2, hw = P[i][3] / 2, squares = 10, sq = P[i][3] / squares;
    for (let r = 0; r < 2; r++) for (let k = 0; k < squares; k++) {
      const hex = (r + k) % 2 ? '#f2f0ea' : '#17181a', d0 = -hw + k * sq, d1 = d0 + sq, a0 = r * sq, a1 = a0 + sq;
      const v = (d, a) => vert(...offset(i, d, a, LIFT + .02), hex);
      quad(v(d0, a0), v(d1, a0), v(d0, a1), v(d1, a1));
    }
  }
  const roadGeo = new T.BufferGeometry();
  roadGeo.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  roadGeo.setAttribute('color', new T.Float32BufferAttribute(color, 3));
  roadGeo.setIndex(index);
  roadGeo.computeVertexNormals();
  const roadMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: .92, metalness: 0, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  if (asphalt) {
    // The city's asphalt scan (public/textures/surfaces, CC0) on the level faces, in metres, around its mean, so the
    // paint and the dirt keep their colours and take its grain, cracks and wear; rougher where it is darker.
    roadMat.onBeforeCompile = (shader) => {
      shader.uniforms.tHawkAsphalt = { value: asphalt };
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHawkW;\nvarying float vHawkUp;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHawkW = (modelMatrix * vec4(position, 1.0)).xyz;\nvHawkUp = abs(normalize(mat3(modelMatrix) * normal).y);');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vHawkW;\nvarying float vHawkUp;\nuniform sampler2D tHawkAsphalt;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        float hawkGrain = 1.0;
        if (vHawkUp > 0.8) {
          // (sun-bleached, fine-grained asphalt, mid grey: the scan at a 1.3 m tile, its contrast halved, so the stones
          //  read as grain and not as specks)
          // (two reads at 0.7 and 1.1 m, turned off each other's grid and averaged, so the scan's dark blobs never line
          //  up into a repeating pattern)
          vec3 a = (texture2D(tHawkAsphalt, mat2(.8, .6, -.6, .8) * vHawkW.xz / 0.7).rgb
                  + texture2D(tHawkAsphalt, mat2(.28, -.96, .96, .28) * vHawkW.xz / 1.1 + .41).rgb) * .5 / vec3(0.11198, 0.11036, 0.09824);
          vec3 b = texture2D(tHawkAsphalt, vHawkW.xz / 23.0 + 0.37).rgb / vec3(0.11198, 0.11036, 0.09824);
          vec3 g = mix(vec3(1.0), clamp(a, 0.8, 1.25) * mix(vec3(1.0), b, 0.08), 0.3);
          // repair patches (darker, newer asphalt) and thin meandering cracks, from the scan's broad light and dark (read from
          // its small mipmaps, blurred, so single stones in the scan never become blotches a metre across)
          float broad = dot(texture2D(tHawkAsphalt, vHawkW.xz / 97.0 + 0.11, 7.0).rgb / vec3(0.11198, 0.11036, 0.09824), vec3(.33));
          float patchy = smoothstep(1.12, 1.16, broad);
          float mid = dot(texture2D(tHawkAsphalt, vHawkW.xz / 13.0 + 0.53, 4.0).rgb / vec3(0.11198, 0.11036, 0.09824), vec3(.33));
          float crack = (1.0 - smoothstep(0.0, 0.012, abs(mid - 1.0))) * smoothstep(1.02, 1.08, broad);   // (only in some stretches)
          g *= mix(1.0, 0.86, patchy) * mix(1.0, 0.6, crack * (1.0 - patchy));
          diffuseColor.rgb *= clamp(g, 0.35, 2.2);
          hawkGrain = dot(g, vec3(.33));
        }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * mix(1.08, 0.86, clamp(hawkGrain - 0.6, 0.0, 1.0)), 0.5, 1.0);');
    };
    roadMat.customProgramCacheKey = () => 'hawk-hill-road';
  }
  const road = new T.Mesh(roadGeo, roadMat);
  road.name = 'hawk-hill-road';
  road.receiveShadow = true;
  road.matrixAutoUpdate = false;
  group.add(road);
  const decals = marks.length ? roadMarks(marks) : null;
  if (decals) group.add(decals);

  /** The bike symbols and arrows painted on the road: quads of a small white-on-clear texture, flat on the asphalt. */
  function roadMarks(list) {
    const pos = [], uv = [], index = [];
    for (const { i, d, cell } of list) {
      const len = cell === 1 ? 1.4 : 1.8, wid = cell === 1 ? .55 : .9, k = pos.length / 3, u0 = cell / 3;
      for (const [a, b, ua, va] of [[-wid / 2, 0, 0, 0], [wid / 2, 0, 1, 0], [-wid / 2, len, 0, 1], [wid / 2, len, 1, 1]]) {
        pos.push(...offset(i, d + a, b, LIFT + .015)); uv.push(u0 + ua / 3, va);
      }
      index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    const m = new T.Mesh(g, new T.MeshStandardMaterial({ map: markTexture(), alphaTest: .5, transparent: false, roughness: .8, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    m.name = 'hawk-hill-road-marks'; m.matrixAutoUpdate = false;
    return m;
  }

  function dispose() {
    for (const c of chunks) c.mesh?.geometry.dispose();
    roadGeo.dispose(); road.material.dispose(); groundMat.dispose(); decals?.geometry.dispose();
    group.removeFromParent();
  }
  const stats = () => ({ pieces: chunks.length, byStep: chunks.reduce((o, c) => ({ ...o, [c.step]: (o[c.step] ?? 0) + 1 }), {}),
    triangles: chunks.reduce((t, c) => t + (c.mesh?.geometry.index.count ?? 0) / 3, 0) + index.length / 3 });
  return { group, update, dispose, stats };
}
