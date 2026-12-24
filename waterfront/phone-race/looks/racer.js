// The drivers of the rivals: a white helmet and a racing suit in the paint of their car, in one draw for all of them. The shape
// is the player's own driver with few corners (scripts/assets/phone-racer.mjs), so it fits the seat of the car that both come from.
import * as T from 'three';
import RACER from './racer.json';

/** Where the seat is, against the one of the car that the driver was made in: metres to the right, up and back. */
export const SEATS = Object.freeze({ 'riptide-spider': [0, 0, 0], 'longshore-roadster': [0, .1, .475] });

function shape({ position, tone, tones, index }) {
  const g = new T.BufferGeometry(), color = Float32Array.from({ length: tone.length * 3 }, (_, i) => tones[tone[Math.floor(i / 3)]][0]);
  g.setAttribute('position', new T.BufferAttribute(Float32Array.from(position, (mm) => mm / 1000), 3)).setAttribute('color', new T.BufferAttribute(color, 3));
  g.setAttribute('painted', new T.BufferAttribute(Float32Array.from(tone, (it) => tones[it][1]), 1)).setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Their finish: only what is `painted` takes the color of the car. */
function finish() {
  const material = new T.MeshStandardMaterial({ name: 'phone-racer', vertexColors: true, roughness: .42, metalness: 0 });
  material.customProgramCacheKey = () => 'phone-racer';
  material.onBeforeCompile = (program) => {
    program.vertexShader = program.vertexShader.replace('#include <color_pars_vertex>', '#include <color_pars_vertex>\nattribute float painted;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = color.rgb * mix( vec3( 1. ), instanceColor.rgb, painted );');
  };
  return material;
}

/** Up to `most` drivers: { mesh, begin(), add(car, model, paint), end() }. car: the matrix of the car's body. */
export function createRacers(most) {
  const mesh = new T.InstancedMesh(shape(RACER), finish(), most), m = new T.Matrix4(), seat = new T.Matrix4();
  Object.assign(mesh, { name: 'phone-rivals:racers', frustumCulled: false, receiveShadow: true, count: 0 });
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(most * 3), 3).setUsage(T.DynamicDrawUsage);
  let n = 0;
  return {
    mesh,
    begin() { n = 0; },
    add(car, model, paint) { if (n >= most || !SEATS[model]) return; mesh.setMatrixAt(n, m.multiplyMatrices(car, seat.makeTranslation(...SEATS[model]))); mesh.setColorAt(n++, paint); },
    end() { mesh.count = n; mesh.visible = n > 0; if (n) mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true; },
  };
}
