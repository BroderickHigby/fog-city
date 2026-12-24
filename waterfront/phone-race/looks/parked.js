// The parked cars on Bay Street: three light shapes of the city's fleet, drawn many times in their own paint, with dark
// glass from the shader and a soft shadow under each. The places come from parked.json (scripts/assets/phone-parked.mjs);
// the same list gives the race its walls along the rows.
import * as T from 'three';
import { createTileLoader } from '../../../src/render/gltf-loader.ts';
import { CITY_ASSET_ROOT } from '../../asset-root.mjs';
import { partsOf } from '../../race/pack-view.js';
import { shadowPicture } from '../cars.js';
import PARKED from './parked.json';

const LIFT_M = .205, SEEN_M = 260, MOST = 44; // (44 cars: under 40,000 triangles)
const GLASS_M = { sedan: [.93, 1.40], 'compact-hatch': [.95, 1.42], 'utility-suv': [1.10, 1.66] }; // from the belt line to the roof

const WHEEL_M = { sedan: [1.33, .34], 'compact-hatch': [1.21, .30], 'utility-suv': [1.38, .365] }; // from the middle to the axles, radius

const PAINT = /* glsl */ `#include <color_fragment>
{ // the far shapes have no glass of their own: everything upright between the belt line and the roof is glass
  carGlass = smoothstep( vCar.x, vCar.x + .03, vAt.y ) * ( 1. - smoothstep( vCar.y - .03, vCar.y, vAt.y ) ) * ( 1. - smoothstep( .90, .95, abs( vFace.y ) ) );
  float wheel = 1. - smoothstep( vCar.w * .97, vCar.w * 1.03, length( vec2( abs( vAt.z ) - vCar.z, vAt.y - vCar.w ) ) );
  diffuseColor.rgb = sampledDiffuseColor.rgb * mix( vColor.rgb, vec3( .55 ), wheel ); // (rims and tires do not take the paint)
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( .022, .028, .034 ), carGlass );
  float lamp = smoothstep( .50, .53, abs( vAt.x ) ) * smoothstep( vCar.z + .50, vCar.z + .52, abs( vAt.z ) ) * smoothstep( vCar.x - .27, vCar.x - .25, vAt.y ) * ( 1. - smoothstep( vCar.x - .13, vCar.x - .11, vAt.y ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vAt.z > 0. ? vec3( .30, .012, .008 ) : vec3( .55, .57, .58 ), lamp );
  diffuseColor.rgb *= mix( .82, 1., smoothstep( .15, .65, vAt.y ) );
}`;

function finish(map) {
  const m = new T.MeshStandardMaterial({ name: 'phone-parked', map, roughness: .34, metalness: .15, envMapIntensity: 2. });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 car; varying vec4 vCar; varying vec3 vAt; varying vec3 vFace;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCar = car; vAt = position; vFace = normal;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vCar; varying vec3 vAt; varying vec3 vFace; float carGlass = 0.;').replace('#include <color_fragment>', PAINT)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix( roughnessFactor, .06, carGlass );');
  };
  m.customProgramCacheKey = () => 'phone-look:parked:4';
  return m;
}

/** Add them. Returns { group, update(dt, camera), dispose(), info() }. */
export async function build({ scene, ground, shadows = true }) {
  const group = new T.Group(), loader = createTileLoader(), up = new T.Vector3(), right = new T.Vector3(), back = new T.Vector3(), cars = PARKED.rows.flatMap((row) => row.cars);
  group.name = 'phone-parked';
  for (const car of cars) {
    const dx = Math.sin(car.heading), dz = -Math.cos(car.heading), high = (along, side) => ground(car.x + dx * along - dz * side, car.z + dz * along + dx * side);
    const [fl, fr, rl, rr] = [high(1.3, -.8), high(1.3, .8), high(-1.3, -.8), high(-1.3, .8)];
    back.set(-dx * 2.6, (rl + rr - fl - fr) / 2, -dz * 2.6).normalize(); right.set(-dz * 1.6, (fr + rr - fl - rl) / 2, dx * 1.6); up.crossVectors(back, right).normalize(); right.crossVectors(up, back);
    car.matrix = new T.Matrix4().makeBasis(right, up, back).setPosition(car.x, (fl + fr + rl + rr) / 4 + LIFT_M, car.z); car.color = new T.Color(car.paint);
  }
  let triangles = 0;
  const kinds = await Promise.all([...new Set(cars.map((car) => car.model))].map(async (model) => {
    const root = (await loader.loadAsync(`${CITY_ASSET_ROOT}models/waterfront-fleet/${model}.lod2.glb`)).scene, [part] = partsOf(root), { geometry, material } = part, count = geometry.attributes.position.count;
    geometry.deleteAttribute('tangent'); geometry.deleteAttribute('color'); geometry.applyMatrix4(part.at[0]);
    const size = [...GLASS_M[model], ...WHEEL_M[model]]; geometry.setAttribute('car', new T.BufferAttribute(new Float32Array(count * 4).map((_, i) => size[i % 4]), 4));
    const mesh = new T.InstancedMesh(geometry, finish(material.map), MOST); mesh.name = 'phone-parked:' + model; mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); mesh.setColorAt(0, new T.Color()); mesh.instanceColor.setUsage(T.DynamicDrawUsage);
    mesh.count = 0; mesh.visible = false; mesh.frustumCulled = false; mesh.receiveShadow = shadows; group.add(mesh);
    return { model, mesh, triangles: geometry.index.count / 3 };
  }));
  const under = new T.InstancedMesh(new T.PlaneGeometry(2.5, 5.0).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ name: 'phone-parked-shadow', color: 0, alphaMap: shadowPicture(4), transparent: true, opacity: .8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 }), MOST);
  under.name = 'phone-parked:under'; under.renderOrder = 5; under.count = 0; under.visible = false; under.frustumCulled = false; under.instanceMatrix.setUsage(T.DynamicDrawUsage); group.add(under); scene.add(group);
  const ahead = new T.Vector3(), low = new T.Matrix4().makeTranslation(0, .02, 0), m = new T.Matrix4(); let wait = 0;
  function update(dt, camera) {
    if ((wait -= dt) > 0) return;
    wait = .15; camera.getWorldDirection(ahead);
    const seen = [];
    for (const car of cars) { const dx = car.x - camera.position.x, dz = car.z - camera.position.z, d = Math.hypot(dx, dz); if (d < SEEN_M && (d < 14 || dx * ahead.x + dz * ahead.z > d * .1)) seen.push([d, car]); }
    seen.sort((a, b) => a[0] - b[0]); seen.length = Math.min(seen.length, MOST);
    triangles = 0;
    for (const { model, mesh, triangles: each } of kinds) {
      let n = 0;
      for (const [, car] of seen) if (car.model === model) { mesh.setMatrixAt(n, car.matrix); mesh.setColorAt(n++, car.color); }
      mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; triangles += n * each;
    }
    seen.forEach(([, car], i) => under.setMatrixAt(i, m.multiplyMatrices(car.matrix, low)));
    under.count = seen.length; under.visible = seen.length > 0; under.instanceMatrix.needsUpdate = true;
  }
  return { group, update, dispose() { group.removeFromParent(); for (const { mesh } of [...kinds, { mesh: under }]) { mesh.geometry.dispose(); mesh.material.map?.dispose(); mesh.material.dispose(); mesh.dispose(); } }, info: () => ({ cars: cars.length, draws: kinds.length + 1, triangles }) };
}
