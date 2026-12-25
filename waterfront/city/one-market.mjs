// The two office towers of One Market Plaza, behind the south end of the Ferry Building's plaza.
// The survey draws them as a blue glass box and a gray brick one, and puts the lower tower about
// 20 m from its place at more than its height. The real pair is one design: white concrete piers
// and floor bands around wide bays of dark glass, one tall louvered floor at the top under a plain
// white cap. Matched to two open-license photos of The Embarcadero, whose cameras were solved from
// the tall tower's corners: 4 by 6 bays and 4 by 5 bays of one width, and the lower tower stands on
// the corner of the base building (a third of a metre proud of it, so the two walls do not fight).
// One mesh, one draw, 32 triangles, no texture: the bays are arithmetic on metres along the wall.
import { BufferGeometry, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial } from 'three';
import { fcUniforms } from '../../src/render/materials.ts';
import { LIVE_SKY } from './wall-light.mjs';

/** The survey's buildings that these towers replace. */
export const ONE_MARKET_RECORDS = Object.freeze([
  { id: '201006.0001309', footprint: [[-77.13, 213.14], [-102.75, 238.12], [-65.26, 275.09], [-39.87, 249.91]], baseY: 3.11, topY: 181.03 },
  { id: '201006.0000212-tower', footprint: [[-8.2, 240.33], [-31.98, 216.73], [-52.52, 237.43], [-39.87, 249.91], [-42.98, 253.02], [-31.8, 264.12]], baseY: 3.18, topY: 167.12 },
]);

/** Corners in order round the tower; bays per side (first side: corner 0 to 1), floors counted from the cap down. */
export const TOWERS = Object.freeze([
  { name: 'Spear', ring: [[-77.13, 213.14], [-102.75, 238.12], [-65.26, 275.09], [-39.87, 249.91]], bays: [4, 6, 4, 6], base: 3.1, roof: 176.5 },
  { name: 'Steuart', ring: [[-13.34, 208.4], [-38.98, 233.39], [-7.44, 264.5], [18.2, 239.51]], bays: [4, 5, 4, 5], base: 3.1, roof: 118 },
]);
export const GRID = Object.freeze({ floor: 3.9, band: 1.05, pier: 1.0, corner: 1.5, cap: 4.4, louver: 5.6 });

/** Plain arrays, so the shape can be tested without a renderer. wall: metres along, metres below the roof, side length, bays (0 = plain). */
export function towerMesh(towers = TOWERS) {
  const position = [], normal = [], wall = [];
  const put = (pts, n, w) => { for (const i of [0, 1, 2, 0, 2, 3]) { position.push(...pts[i]); normal.push(...n); wall.push(...w[i]); } };
  for (const { ring, bays, base, roof } of towers) {
    const cx = ring.reduce((s, p) => s + p[0], 0) / 4, cz = ring.reduce((s, p) => s + p[1], 0) / 4;
    for (let i = 0; i < 4; i++) {
      let a = ring[i], b = ring[(i + 1) % 4];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let nx = (b[1] - a[1]) / l, nz = -(b[0] - a[0]) / l;
      if (nx * (a[0] - cx) + nz * (a[1] - cz) < 0) { nx = -nx; nz = -nz; }
      // (counter-clockwise from outside: up is y, so the wall runs along up x normal)
      if ((b[0] - a[0]) * nz - (b[1] - a[1]) * nx < 0) [a, b] = [b, a];
      const h = roof - base;
      put([[a[0], base, a[1]], [b[0], base, b[1]], [b[0], roof, b[1]], [a[0], roof, a[1]]], [nx, 0, nz],
        [[0, h, l, bays[i]], [l, h, l, bays[i]], [l, 0, l, bays[i]], [0, 0, l, bays[i]]]);
    }
    // The roof, and a plant room set in from the edge.
    const up = (k, y) => ring.map(([x, z]) => [cx + (x - cx) * k, y, cz + (z - cz) * k]);
    const flat = Array(4).fill([0, 0, 0, 0]);
    const facing = (pts) => ((pts[1][0] - pts[0][0]) * (pts[2][2] - pts[0][2]) - (pts[1][2] - pts[0][2]) * (pts[2][0] - pts[0][0]) > 0 ? [...pts].reverse() : pts);
    put(facing(up(1, roof)), [0, 1, 0], flat);
    put(facing(up(0.55, roof + 4)), [0, 1, 0], flat);
    const lo = up(0.55, roof), hi = up(0.55, roof + 4);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      let nx = lo[j][2] - lo[i][2], nz = -(lo[j][0] - lo[i][0]);
      const l = Math.hypot(nx, nz); nx /= l; nz /= l;
      const out = nx * (lo[i][0] - cx) + nz * (lo[i][2] - cz) > 0;
      const [p, q] = ((lo[j][0] - lo[i][0]) * nz - (lo[j][2] - lo[i][2]) * nx) * (out ? 1 : -1) > 0 ? [i, j] : [j, i];
      put([lo[p], lo[q], hi[q], hi[p]], out ? [nx, 0, nz] : [-nx, 0, -nz], flat);
    }
  }
  return { position, normal, wall };
}

const f = (n) => n.toFixed(3);
const FACADE = /* glsl */ `
  float omGlass = 0.0, omLit = 0.0, omMirror = 0.0;
  vec3 omBack = vec3( 0.0, 1.0, 0.0 );
  if ( vOmWall.w > 0.5 ) {
    vec2 px = max( vec2( fwidth( vOmWall.x ), fwidth( vOmWall.y ) ), vec2( 0.001 ) );
    float bayM = ( vOmWall.z - ${f(2 * GRID.corner)} ) / vOmWall.w;
    float along = ( vOmWall.x - ${f(GRID.corner)} ) / bayM, bay = floor( along );
    float down = vOmWall.y - ${f(GRID.cap)}, louver = step( down, ${f(GRID.louver)} );
    float level = ( down - ${f(GRID.louver)} ) / ${f(GRID.floor)}, storey = floor( level );
    // Coverage of the opening in this pixel: metres to the nearest pier and band, over the pixel's size.
    float toPier = ( 0.5 - abs( fract( along ) - 0.5 ) ) * bayM - ${f(GRID.pier / 2)};
    float toBand = mix( ( 0.5 - abs( fract( level ) - 0.5 ) ) * ${f(GRID.floor)} - ${f(GRID.band / 2)},
      min( down - 0.15, ${f(GRID.louver)} - 0.5 - down ), louver );
    float inX = clamp( toPier / px.x + 0.5, 0.0, 1.0 ), inY = clamp( toBand / px.y + 0.5, 0.0, 1.0 );
    float open = step( 0.0, along ) * step( along, vOmWall.w ) * step( 0.0, down );
    // (where a floor is thinner than two pixels the bands turn into their mean, not into sparkle)
    float blur = smoothstep( 0.3, 0.9, px.y / ${f(GRID.floor)} );
    inY = mix( inY, ${f(1 - GRID.band / GRID.floor)}, blur * ( 1.0 - louver ) );
    omGlass = inX * inY * open;
    // Five panes a bay. Blinds and rooms differ from pane to pane, bays share a tone.
    float pane = floor( fract( along ) * 5.0 );
    // (the side's length comes interpolated: rounded, or the noise differs from pixel to pixel)
    float face = floor( vOmWall.z * 2.0 + 0.5 );
    vec2 id = vec2( bay * 5.0 + pane + face * 7.0, storey );
    float h = fract( sin( dot( id, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
    float g = fract( sin( dot( vec2( bay + face, storey ), vec2( 39.346, 11.135 ) ) ) * 24634.6345 );
    float bar = ( 1.0 - clamp( ( abs( fract( fract( along ) * 5.0 + 0.5 ) - 0.5 ) * bayM / 5.0 - 0.04 ) / px.x + 0.5, 0.0, 1.0 ) ) * ( 1.0 - smoothstep( 0.1, 0.5, px.x ) );
    float blind = step( 0.72, h ) * step( fract( level ), 0.35 + 0.4 * g );
    vec3 glass = vec3( 0.020, 0.026, 0.036 ) * ( 0.7 + 0.6 * g );
    glass = mix( glass, vec3( 0.13, 0.125, 0.11 ), blind * 0.55 * ( 1.0 - blur ) );
    glass = mix( glass, vec3( 0.075 ), bar * 0.7 );
    // The band above throws its shade on the head of the glass; louvers are plain dark metal.
    glass *= 1.0 - 0.45 * ( 1.0 - smoothstep( 0.0, 0.7, fract( level ) * ${f(GRID.floor)} - ${f(GRID.band / 2)} ) ) * ( 1.0 - blur );
    glass = mix( glass, vec3( 0.022, 0.023, 0.025 ), louver );
    // What a pane mirrors: the sky, or below the roofs across the street the dark fronts there.
    vec3 omN = normalize( cross( dFdx( vOmAt ), dFdy( vOmAt ) ) ), omEye = normalize( vOmAt - cameraPosition );
    vec3 back = reflect( omEye, omN );
    float far = vOmAt.y + back.y / max( length( back.xz ), 0.05 ) * 110.0;
    float block = floor( atan( back.x, back.z ) * 8.0 ), bayside = step( 0.4, omN.x * sign( dot( omN, -omEye ) ) ) * step( omN.x * omN.z, 0.0 );
    float roofs = mix( 35.0 + 70.0 * fract( sin( block * 78.233 ) * 437.58 ), 12.0, bayside );
    float flat4 = 1.0 - abs( dot( omN, omEye ) );
    flat4 *= flat4; flat4 *= flat4;
    omMirror = ( 0.13 + 0.05 * g + 0.5 * flat4 ) * mix( 0.12, 1.0, smoothstep( roofs - 2.0, roofs + 2.0, far ) ) * omGlass * ( 1.0 - louver ) * ( 1.0 - 0.6 * blind );
    omBack = normalize( vec3( back.x, max( back.y, 0.03 ), back.z ) );
    // Concrete: rain streaks under the bands and a slow change of tone from pour to pour.
    float streak = fract( sin( floor( vOmWall.x * 1.7 ) * 91.7 ) * 437.58 );
    diffuseColor.rgb *= 0.95 + 0.07 * streak * ( 1.0 - smoothstep( 0.2, 0.8, px.x ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, glass, omGlass );
    omLit = omGlass * ( 1.0 - louver ) * step( 0.74, fract( g * 7.31 + h * 0.35 ) ) * ( 0.5 + 0.5 * h );
  } else diffuseColor.rgb *= 0.55;
`;

export function buildOneMarket() {
  const { position, normal, wall } = towerMesh();
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normal, 3));
  geometry.setAttribute('omWall', new Float32BufferAttribute(wall, 4));
  const material = new MeshStandardMaterial({ name: 'one-market', color: new Color(0.6, 0.585, 0.55), roughness: 0.85 });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, LIVE_SKY.uniforms, { fcNight: fcUniforms.fcNight });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 omWall;\nvarying vec4 vOmWall;\nvarying vec3 vOmAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOmWall = omWall;\nvOmAt = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vOmWall;\nvarying vec3 vOmAt;\nuniform float fcNight;\n${LIVE_SKY.pars}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FACADE}`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, 0.16, omGlass );')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nif ( uWallSky > 0.5 ) { vec3 omSky = min( fcSkyBase( omBack ), vec3( 4.0 ) ); reflectedLight.indirectSpecular += omMirror * mix( vec3( dot( omSky, vec3( 0.2126, 0.7152, 0.0722 ) ) ), omSky, 0.5 ); }\nelse reflectedLight.indirectSpecular += omMirror * vec3( 0.34, 0.45, 0.62 ) * ( 1.0 - 0.95 * fcNight ); // (phones: no live sky)')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3( 1.0, 0.82, 0.56 ) * omLit * fcNight * 0.42;');
  };
  material.customProgramCacheKey = () => 'wf:one-market:v1';
  const mesh = new Mesh(geometry, material);
  mesh.name = 'one-market';
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
