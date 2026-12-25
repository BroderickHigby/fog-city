// Draws the big painted walls (plan.mjs, walls.mjs): one mesh, one draw, one picture that loads when the first wall
// comes near. The house under a painting keeps its crown and loses the doors, bays and window frames of that side
// (street-life/plan.mjs, src/render/tile-streamer.ts). `?paint=0` leaves the walls bare; none at Low.
import * as T from 'three';
import { paintingShape } from './plan.mjs';
import { WALLS } from './walls.mjs';

export const REACH_M = 420, LOAD_M = 650;

/** The corners of the walls as one geometry; `wall` carries metres along the wall and up from its foot. */
export function wallsGeometry(walls) {
  const xyz = [], uv = [], normal = [], wall = [], index = [];
  for (const w of walls) {
    const s = paintingShape(w), i = xyz.length / 3;
    s.xyz.forEach((p, k) => { xyz.push(...p); uv.push(...s.uv[k]); normal.push(...s.n); wall.push(k === 1 || k === 2 ? s.len : 0, k > 1 ? s.high : 0); });
    index.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new T.Float32BufferAttribute(normal, 3)); g.setAttribute('wall', new T.Float32BufferAttribute(wall, 2)); g.setIndex(index);
  if (walls.length) g.computeBoundingSphere();
  return g;
}

/** Matte wall paint: sun-bleached patches, rain streaks from the top and street dirt at the foot. */
export function wallPaint(map) {
  const m = new T.MeshStandardMaterial({ name: 'painted-wall', map, roughness: 0.88, metalness: 0 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 wall;\nvarying vec2 vWall;')
      // A little nearer to the eye than the wall under it, more so from afar: no flicker.
      .replace('#include <project_vertex>', '#include <project_vertex>\n  vWall = wall;\n  mvPosition.xyz *= 0.9985;\n  gl_Position = projectionMatrix * mvPosition;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vWall;
float pwHash( vec2 p ) { return fract( sin( dot( floor( p ), vec2( 41.3, 289.1 ) ) ) * 4375.85 ); }
float pwNoise( vec2 p ) { vec2 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( pwHash( p ), pwHash( p + vec2( 1.0, 0.0 ) ), f.x ), mix( pwHash( p + vec2( 0.0, 1.0 ) ), pwHash( p + 1.0 ), f.x ), f.y ); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  {
    float px = max( fwidth( vWall.x ), fwidth( vWall.y ) ), near = 1.0 - smoothstep( 0.02, 0.09, px );
    float patches = pwNoise( vWall * 0.55 ) * 0.6 + pwNoise( vWall * 1.9 ) * 0.4;
    float grey = dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( grey ) * 1.05 + 0.02, 0.10 + 0.16 * patches );
    float streak = smoothstep( 0.62, 0.9, pwNoise( vec2( vWall.x * 2.6, vWall.y * 0.16 ) ) );
    diffuseColor.rgb *= 1.0 - 0.16 * streak;
    diffuseColor.rgb *= 1.0 - 0.07 * near * ( pwNoise( vWall * 23.0 ) - 0.3 );
    diffuseColor.rgb = mix( vec3( 0.13, 0.12, 0.105 ), diffuseColor.rgb, 0.45 + 0.55 * smoothstep( 0.0, 1.1, vWall.y + 0.5 * pwNoise( vec2( vWall.x * 1.4, 3.0 ) ) ) );
  }`);
  };
  m.customProgramCacheKey = () => 'painted-wall-1';
  return m;
}

export function createPaintedWalls(scene, { hidden = () => false, anisotropy = 8, load = (url) => new T.TextureLoader().loadAsync(url) } = {}) {
  let mesh = null, map = null, shown = '', lastX = Infinity, lastZ = Infinity;
  const middle = WALLS.map((w) => [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2]);
  function start() {
    map = 'loading';
    load(new URL('./paintings.webp', import.meta.url).href).then((picture) => {
      picture.colorSpace = T.SRGBColorSpace; picture.anisotropy = anisotropy; map = picture;
      mesh = new T.Mesh(new T.BufferGeometry(), wallPaint(picture)); mesh.name = 'Painted walls'; mesh.receiveShadow = true; mesh.visible = false; scene.add(mesh);
      lastX = Infinity;
    }, () => { map = 'gone'; });
  }
  return {
    update(viewer) {
      if (Math.hypot(viewer.x - lastX, viewer.z - lastZ) < 15) return;
      lastX = viewer.x; lastZ = viewer.z;
      const away = middle.map(([x, z]) => Math.hypot(x - viewer.x, z - viewer.z));
      if (!map && Math.min(...away) < LOAD_M) start();
      if (!mesh) return;
      const near = WALLS.filter((w, i) => away[i] < REACH_M && !hidden(w.id)), key = near.map((w) => w.id).join();
      if (key === shown) return;
      shown = key; mesh.geometry.dispose(); mesh.geometry = wallsGeometry(near); mesh.visible = near.length > 0;
    },
    info: () => ({ walls: WALLS.length, shown: shown ? shown.split(',').length : 0, picture: typeof map === 'string' ? map : !!map }),
  };
}
