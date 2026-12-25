// The de Young's front lawn (bridge-deyoung, 2026-11-30): the Canary Island date palms, a stepping-stone
// path and a painted steel sculpture on a plinth, and the light the sunlit lawn throws back on the copper.
//
// - Palms: the game's own date palm models (public/models/vegetation/palm-feather-*.glb, the ones at the Ferry
//   Building), taken from the set the city has already loaded (currentPalmModels), so no file or texture
//   loads twice. Uneven spacing and height, three crown variants, three distance tiers.
// - Bounce: the game's shade is deep (a wall out of the sun gets about a sixth of the sun's light), and the
//   museum's long front faces away from the afternoon sun. In the park that wall is lit by the bright lawn
//   and the pale Concourse in front of it. The copper and the glazing of the landmark get that light as one
//   uniform, faded out with the night level (the glazing's base colour is a painted reflection of the sky
//   and the lawn: the scene gives a mirror nothing to reflect). The roof is left alone.
// - The sculpture is an original piece (three painted steel loops), not a copy of a real artwork.
//
// Model frame: de_young.py (x along the front, -z toward the Concourse, origin at the plan centre).
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toLocal } from '../../src/geo/project.ts';
import { currentPalmModels, palmModelVersion } from '../../src/render/street-trees.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import landmarksDoc from '../../content/landmarks.json' with { type: 'json' };

const entry = landmarksDoc.landmarks.find((l) => l.id === 'de-young');
const ORIGIN = toLocal(entry.lat, entry.lon),
  HEADING = (entry.headingDeg * Math.PI) / 180;
/** de_young.py model x, z to world x, z. */
export const fromModel = (mx, mz) => [
  ORIGIN.x + mx * Math.cos(HEADING) - mz * Math.sin(HEADING),
  ORIGIN.z + mx * Math.sin(HEADING) + mz * Math.cos(HEADING),
];

/** Date palms on the lawn: model x, z and height in metres. Clear of the pool and its berm, the entrance walk and the forecourt. */
export const PALMS = Object.freeze([
  [-66, -50.5, 12.2],
  [-24.5, -65, 12.8],
  [-3.5, -51, 13.6],
  [5.5, -58.5, 10.2],
  [17, -52.5, 12.0],
  [29.5, -57, 9.6],
  [38, -50.5, 13.2],
  [51, -55.5, 11.2],
  [63, -51, 12.6],
  [71, -59, 10.0],
  [-88.5, -36, 10.8],
]);
/** Distance limits of the near and mid palm tiers. The near tier (24,000 triangles a palm) is kept closer than the city's 65 m. */
export const PALM_TIER_M = Object.freeze([45, 260]);
/** Irradiance thrown back on the copper by the lawn and the Concourse at full day (linear, warm). */
export const BOUNCE = Object.freeze([0.66, 0.6, 0.5]);
export const SCULPTURE_AT = Object.freeze([-69.5, -57.5]);
/** Stepping stones from the sidewalk past the sculpture to the forecourt: model x, z, yaw. */
export const STONES = Object.freeze(
  Array.from({ length: 14 }, (_, i) => {
    const u = i / 13;
    // a bent path: from the kerb at (-74, -69.5), round the plinth, to the paving at (-63, -47.6)
    const x = -74 * (1 - u) * (1 - u) + 2 * -79.5 * u * (1 - u) + -63 * u * u,
      z = -69.5 * (1 - u) * (1 - u) + 2 * -57 * u * (1 - u) + -47.6 * u * u;
    return [x + 0.25 * Math.sin(i * 1.7), z, 0.45 * Math.sin(i * 2.1) + (i % 2 ? 0.12 : -0.1)];
  }),
);

const hash = (i, k) => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

function palmMatrices(set, eye, ground) {
  const groups = new Map();
  const put = (key, geometry, material, m) => {
    if (!groups.has(key)) groups.set(key, { geometry, material, matrices: [] });
    groups.get(key).matrices.push(m);
  };
  const q = new T.Quaternion(),
    lean = new T.Quaternion(),
    qs = new T.Quaternion(),
    yaw = new T.Quaternion();
  const up = new T.Vector3(0, 1, 0),
    side = new T.Vector3(1, 0, 0),
    pos = new T.Vector3(),
    s = new T.Vector3(),
    off = new T.Vector3();
  let key = '';
  PALMS.forEach(([mx, mz, h], i) => {
    const [x, z] = fromModel(mx, mz),
      y = ground(x, z) - 0.08;
    const d = Math.hypot(x - eye.x, z - eye.z),
      tier = d < PALM_TIER_M[0] ? 0 : d < PALM_TIER_M[1] ? 1 : 2;
    key += tier;
    const variant = i % set.feather.length,
      list = set.feather[variant],
      model = list[Math.min(tier, list.length - 1)];
    // The same proportions as the city's palms (src/render/street-trees.ts, modelPalms): stout trunk, wide crown.
    const v = hash(i, 1);
    q.setFromAxisAngle(up, v * Math.PI * 2).multiply(lean.setFromAxisAngle(side, (v - 0.5) * 0.14));
    const girth = 0.8 + Math.min(1.6, h / 12) + 0.25 * hash(i, 2);
    const k = Math.min(h / 6, 0.75 + Math.min(0.7, h / 20)),
      width = k * (0.92 + 0.2 * hash(i, 3));
    const shaft = h - k * model.crownMaxY;
    const tag = 'feather-' + tier;
    const baseY = Math.min(1, shaft / model.baseHeight);
    put(tag + ':base', model.base, model.trunkMat, new T.Matrix4().compose(pos.set(x, y, z), q, s.set(girth, baseY, girth)));
    const rest = shaft - model.baseHeight * baseY;
    const n = rest > 0.05 ? Math.max(1, Math.round(rest / model.segHeight)) : 0;
    const sy = n ? rest / (n * model.segHeight) : 1;
    for (let j = 0; j < n; j++) {
      const g = girth * Math.pow(model.taper, j);
      off.set(0, model.baseHeight * baseY + j * model.segHeight * sy, 0).applyQuaternion(q);
      qs.copy(q);
      if (j > 0 && model.segYawSteps > 1) qs.multiply(yaw.setFromAxisAngle(up, (((j * 7 + 3) % model.segYawSteps) * 2 * Math.PI) / model.segYawSteps));
      put(tag + ':seg', model.seg, model.trunkMat, new T.Matrix4().compose(pos.set(x + off.x, y + off.y, z + off.z), qs, s.set(g, sy, g)));
    }
    off.set(0, shaft, 0).applyQuaternion(q);
    put(tag + ':crown:' + variant, model.crown, model.crownMat, new T.Matrix4().compose(pos.set(x + off.x, y + off.y, z + off.z), q, s.set(width, k, width)));
  });
  return { key, groups };
}

/** The tier of every palm from the eye, as a string: the palms are placed again when it changes. */
export function palmTierKey(eye) {
  let key = '';
  for (const [mx, mz] of PALMS) {
    const [x, z] = fromModel(mx, mz),
      d = Math.hypot(x - eye.x, z - eye.z);
    key += d < PALM_TIER_M[0] ? 0 : d < PALM_TIER_M[1] ? 1 : 2;
  }
  return key;
}

function stonesAndSculpture(ground) {
  const group = new T.Group();
  group.name = 'de Young lawn path and sculpture';
  // stepping stones: sawn buff slabs set flush in the grass, each draped on the lawn (as the Concourse walks are)
  const slabs = STONES.map(([mx, mz, yaw], i) => {
    const [x, z] = fromModel(mx, mz);
    const g = new T.PlaneGeometry(1.25 + 0.3 * hash(i, 5), 0.72 + 0.16 * hash(i, 6), 2, 2);
    g.rotateX(-Math.PI / 2);
    g.rotateY(-HEADING + yaw);
    g.translate(x, 0, z);
    const p = g.getAttribute('position');
    for (let k = 0; k < p.count; k++) p.setY(k, ground(p.getX(k), p.getZ(k)) + 0.13);
    g.computeVertexNormals();
    return g;
  });
  const stone = new T.Mesh(
    mergeGeometries(slabs),
    new T.MeshStandardMaterial({ color: 0xa39a86, roughness: 0.9, name: 'de-young-stepping-stones', polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  );
  for (const g of slabs) g.dispose();
  stone.receiveShadow = true;
  group.add(stone);
  // the plinth and three painted steel loops
  const [sx, sz] = fromModel(...SCULPTURE_AT),
    sy = ground(sx, sz);
  const plinth = new T.Mesh(
    new T.CylinderGeometry(2.3, 2.38, 0.5, 40).translate(0, 0.25, 0),
    new T.MeshStandardMaterial({ color: 0xcfc6b4, roughness: 0.85, name: 'de-young-sculpture-plinth' }),
  );
  plinth.position.set(sx, sy - 0.04, sz);
  plinth.castShadow = plinth.receiveShadow = true;
  group.add(plinth);
  const loops = [
    [0xd8352a, 1.55, [0.0, 0.2, 0.35], [-0.35, 0, 0.1]],
    [0x2f6fd1, 1.75, [0.45, 1.5, -0.3], [0.2, 0.25, -0.15]],
    [0xf0c531, 1.4, [-0.4, 2.7, 0.2], [0.25, -0.1, 0.3]],
  ];
  for (const [color, radius, rot, at] of loops) {
    const g = new T.TorusGeometry(radius, 0.17, 10, 40, Math.PI * 1.55);
    g.rotateZ(Math.PI * 0.225);
    const loop = new T.Mesh(g, new T.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.05, name: 'de-young-sculpture-paint' }));
    loop.rotation.set(rot[0], rot[1], rot[2]);
    loop.position.set(sx + at[0], sy + 0.46 + radius * 0.82 + at[1], sz + at[2]);
    loop.castShadow = true;
    group.add(loop);
  }
  return group;
}

export const BOUNCE_MATERIALS = Object.freeze(['de_young_copper', 'de_young_copper_soffit', 'de_young_copper_screen', 'light_office_glass', 'light_office_glass.002', 'light_office_glass.003', 'light_office_glass.004']);
/** Give one copper or glazing material the lawn's bounce light (once). */
export function addBounce(material, uniform) {
  if (!material || !BOUNCE_MATERIALS.includes(material.name) || material.userData.deYoungBounce) return false;
  material.userData.deYoungBounce = true;
  const prior = material.onBeforeCompile,
    priorKey = material.customProgramCacheKey?.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    prior?.call(material, shader, renderer);
    shader.uniforms.dyBounce = uniform;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 dyBounce;')
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
	{
		// light thrown back by the sunlit lawn and the Concourse: full on walls and soffits, less on anything that faces the sky
		vec3 dyUp = inverseTransformDirection( normal, viewMatrix );
		reflectedLight.indirectDiffuse += dyBounce * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - 0.5 * max( dyUp.y, 0.0 ) );
	}`,
      );
  };
  material.customProgramCacheKey = () => (priorKey ? priorKey() : '') + '|de-young-bounce:v1';
  material.needsUpdate = true;
  return true;
}

/**
 * The lawn in front of the museum. ground(x, z) is the terrain height. Call update(eye, tier) every frame:
 * tier is the Concourse's record of the landmark ({ root, far }: the model and its far tier once they are
 * in the scene), so the copper is warmed in the same frame the model arrives.
 */
export function createDeYoungGarden(scene, ground) {
  const group = new T.Group();
  group.name = 'de Young front lawn';
  let built = false,
    palms = null,
    palmKey = '',
    set = null,
    version = -1;
  const warmed = new WeakSet();
  const bounce = { value: new T.Color(0, 0, 0) };
  const centre = fromModel(0, -55);

  function placePalms(eye) {
    const { key, groups } = palmMatrices(set, eye, ground);
    if (palms) {
      group.remove(palms);
      for (const m of palms.children) m.dispose();
    }
    palms = new T.Group();
    palms.name = 'de Young date palms';
    for (const g of groups.values()) {
      const mesh = new T.InstancedMesh(g.geometry, g.material, g.matrices.length);
      g.matrices.forEach((m, i) => mesh.setMatrixAt(i, m));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = mesh.receiveShadow = true;
      palms.add(mesh);
    }
    group.add(palms);
    palmKey = key;
  }

  function warm(root) {
    if (!root || warmed.has(root)) return;
    warmed.add(root);
    root.traverse((o) => {
      for (const m of [o.material].flat()) addBounce(m, bounce);
    });
  }

  scene.add(group);
  return {
    group,
    bounce,
    info: () => ({ palms: palms ? PALMS.length : 0, palmKey, bounce: bounce.value.toArray() }),
    update(eye, tier) {
      const d = Math.hypot(eye.x - centre[0], eye.z - centre[1], Math.max(0, eye.y - 200));
      group.visible = d < 1700;
      const day = 1 - Math.min(1, Math.max(0, fcUniforms.fcNight.value));
      bounce.value.setRGB(BOUNCE[0] * day * day, BOUNCE[1] * day * day, BOUNCE[2] * day * day);
      warm(tier?.root);
      warm(tier?.far);
      if (!group.visible) return;
      if (!built && d < 1400) {
        built = true;
        group.add(stonesAndSculpture(ground));
      }
      // the city loads the palm files (the mid and far tiers first, the near tier after them) and counts each change
      if (palmModelVersion() !== version) {
        version = palmModelVersion();
        const models = currentPalmModels();
        set = models?.feather?.length ? models : null;
        palmKey = '';
        if (!set && palms) {
          group.remove(palms);
          palms = null;
        }
      }
      if (set && palmTierKey(eye) !== palmKey) placePalms(eye);
    },
  };
}
