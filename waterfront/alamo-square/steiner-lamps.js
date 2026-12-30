// The cobra street lamps on Steiner Street's park sidewalk (postcard pass, 2026-11-30): the game's own mast model
// (public/models/street/lamp-cobra.glb, two instanced meshes), a lens that glows warm at night, a glare sprite at
// each lens and a warm pool of light on the street below. All night effects read the shared fcNight, so no
// per-frame or weather hook is needed. Positions: steiner-plan.mjs.
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { CITY_ASSET_ROOT } from '../asset-root.mjs';
import { usedAt } from '../load-time/used-at.mjs';
import { fcUniforms } from '../../src/render/materials.ts';
import { STEINER_LAMPS, LAMP_SCALE, LAMP_REACH, lampYaw, lampPoints } from './steiner-plan.mjs';
import { streetPoint } from './site.mjs';

const night = () => { const n = fcUniforms.fcNight.value; const t = Math.min(1, Math.max(0, (n - 0.15) / 0.75)); return t * t * (3 - 2 * t); };

/** A soft round gradient (white, alpha falls off), built as a DataTexture so it also builds outside a browser. */
function softDisc(size = 64, power = 1.6) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.min(1, Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2));
    data.set([255, 255, 255, Math.round(255 * Math.pow(1 - r, power))], (y * size + x) * 4);
  }
  const t = new T.DataTexture(data, size, size, T.RGBAFormat);
  t.magFilter = T.LinearFilter; t.minFilter = T.LinearFilter; t.needsUpdate = true;
  return t;
}

/** Hot core, soft halo: the roadside lamps' glare texture (glareTexture in ../street-lamp-models.js, not exported). */
function glareTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) / (size / 2);
    const edge = Math.max(0, 1 - r);
    const v = Math.min(1, Math.exp(-r * r * 40) + 0.45 * Math.exp(-r * r * 7) * edge);
    data.set([255, 255, 255, Math.round(255 * v)], (y * size + x) * 4);
  }
  const texture = new T.DataTexture(data, size, size, T.RGBAFormat);
  texture.colorSpace = T.SRGBColorSpace;
  texture.magFilter = T.LinearFilter; texture.minFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createSteinerLamps(ground) {
  const group = new T.Group();
  group.name = 'Alamo Square Steiner lamps';
  const yaw = lampYaw();
  const sites = STEINER_LAMPS.map((l) => {
    const { foot, lens } = lampPoints(l);
    return { foot, lens, y: ground(foot[0], foot[1]) };
  });
  const lensMaterial = new T.MeshStandardMaterial({ name: 'alamo:steiner-lens', color: '#fff4dd', emissive: '#ffbf73', emissiveIntensity: 0, roughness: 0.3 });
  const disc = softDisc();
  // The pools: one flat additive disc per lamp on the street and sidewalk under the head.
  const poolMaterial = new T.MeshBasicMaterial({ map: disc, color: '#ffb265', transparent: true, opacity: 0, depthWrite: false,
    blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, fog: true });
  const poolGeometry = new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const pools = new T.InstancedMesh(poolGeometry, poolMaterial, sites.length);
  pools.name = 'Alamo Square Steiner lamp pools';
  const o = new T.Object3D();
  // Repair round: each pool lies on the street's slope (Steiner climbs toward Hayes), so a flat disc is not buried
  // downhill and left floating uphill.
  const m4 = new T.Matrix4(), ax = new T.Vector3(), ay = new T.Vector3(), az = new T.Vector3(), at = new T.Vector3();
  sites.forEach((s, i) => {
    const { s: ls, d } = STEINER_LAMPS[i], dl = d + LAMP_REACH;
    const [x, z] = s.lens, y = ground(x, z);
    const [x1, z1] = streetPoint(ls + 3, dl), [x0, z0] = streetPoint(ls - 3, dl);
    const [x3, z3] = streetPoint(ls, dl + 2), [x2, z2] = streetPoint(ls, dl - 2);
    az.set(x1 - x0, ground(x1, z1) - ground(x0, z0), z1 - z0).normalize();
    ax.set(x3 - x2, ground(x3, z3) - ground(x2, z2), z3 - z2).normalize();
    ay.crossVectors(az, ax).normalize();
    if (ay.y < 0) ay.negate();
    ax.crossVectors(ay, az).normalize();
    at.set(x, y + 0.12, z);
    m4.makeBasis(ax.multiplyScalar(22), ay, az.multiplyScalar(22)).setPosition(at);
    pools.setMatrixAt(i, m4);
  });
  pools.frustumCulled = false; pools.renderOrder = 2;
  pools.onBeforeRender = () => { poolMaterial.opacity = 0.9 * night(); };
  pools.visible = true;
  group.add(pools);
  // Glare sprites at the lenses.
  const glareGeometry = new T.BufferGeometry();
  glareGeometry.setAttribute('position', new T.BufferAttribute(new Float32Array(sites.length * 3), 3));
  const glareMaterial = new T.PointsMaterial({ map: glareTexture(), size: 7, sizeAttenuation: true, color: '#ffc27a', transparent: true,
    opacity: 0, depthWrite: false, blending: T.AdditiveBlending, fog: false });
  // Keep a far lamp visible from the postcard eye (about 135 m): at least 14 px wide.
  glareMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <logdepthbuf_vertex>', 'gl_PointSize = clamp( gl_PointSize, 20.0, 140.0 );\n\t#include <logdepthbuf_vertex>');
  };
  glareMaterial.customProgramCacheKey = () => 'alamo-steiner-glare-v2';
  const glare = new T.Points(glareGeometry, glareMaterial);
  glare.name = 'Alamo Square Steiner lamp glare'; glare.frustumCulled = false;
  glare.onBeforeRender = () => { glareMaterial.opacity = 0.9 * night(); };
  group.add(glare);
  let lensDrop = 8.3 * LAMP_SCALE;
  const placeGlare = () => sites.forEach((s, i) => glareGeometry.attributes.position.setXYZ(i, s.lens[0], s.y + lensDrop - 0.1, s.lens[1]));
  placeGlare();
  // The mast model (loads in the browser only).
  if (typeof document !== 'undefined') {
    // (from farther away nobody misses them: the start on Fillmore Street, 360 m from the first one, does not wait for them)
    usedAt(['models/street/lamp-cobra.glb'], sites.map((s) => s.foot), { reach: 200 });
    new GLTFLoader().load(CITY_ASSET_ROOT + 'models/street/lamp-cobra.glb', (gltf) => {
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((m) => {
        if (!m.isMesh) return;
        const isLens = /lens|light/i.test(m.name) || /^light_/.test(String(m.material?.name));
        const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
        if (isLens) { g.computeBoundingBox(); lensDrop = g.boundingBox.getCenter(new T.Vector3()).y * LAMP_SCALE; placeGlare(); glareGeometry.attributes.position.needsUpdate = true; }
        const mesh = new T.InstancedMesh(g, isLens ? lensMaterial : m.material, sites.length);
        mesh.name = 'Alamo Square Steiner lamp:' + m.name;
        sites.forEach((s, i) => {
          o.position.set(s.foot[0], s.y, s.foot[1]); o.rotation.set(0, yaw, 0); o.scale.setScalar(LAMP_SCALE); o.updateMatrix();
          mesh.setMatrixAt(i, o.matrix);
        });
        mesh.castShadow = !isLens; mesh.receiveShadow = true;
        mesh.computeBoundingSphere();
        if (isLens) mesh.onBeforeRender = () => { lensMaterial.emissiveIntensity = 0.15 + 3.2 * night(); };
        group.add(mesh);
      });
    });
  }
  return { group, info: () => ({ lamps: sites.length, night: +night().toFixed(2) }) };
}
