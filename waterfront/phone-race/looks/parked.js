// The parked cars on Bay Street and along the piers: three cars of the city's fleet, each in two light shapes (scripts/assets/phone-parked-cars.mjs):
// one for the few beside you, one for the rest of the street. No picture: each corner has its tone, so windows, lamps and
// rims stay sharp when you pass. They throw a shadow, and a soft dark place lies under each of them. The places come from
// parked.json (scripts/assets/phone-parked.mjs); the same list gives the race its walls along the rows. The lot at the last corner is lot.json.
import * as T from 'three';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { shadeOnly } from '../caster.js';
import { shadowPicture } from '../cars.js';
import PARKED from './parked.json';
import LOT from './lot.json';
import carsUrl from './parked-cars.bin?url';

const LIFT_M = .205, SEEN_M = 260, MOST = 44, NEAR = 8, NEAR_M = 42, SHADE_M = 75; // (44 cars and 8 of them near: under 85,000 triangles)

/** The shapes of the file: { [model]: [near, far] }. Corner: three places (tenths of a millimeter), a direction, a tone, how light. */
function open(bytes) {
  const long = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true), { tones, cars } = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + long))), blocks = bytes.subarray(4 + long), part = ([at, length]) => blocks.subarray(at, at + length);
  return Object.fromEntries(Object.entries(cars).map(([model, levels]) => [model, levels.map((it) => {
    const own = new Uint8Array(it.corners * 12), index = new Uint8Array(it.ids * 2), place = new Float32Array(it.corners * 3), turn = new Float32Array(it.corners * 3), tone = new Uint8Array(it.corners * 4), data = new DataView(own.buffer), n = new T.Vector3();
    MeshoptDecoder.decodeVertexBuffer(own, it.corners, 12, part(it.places)); MeshoptDecoder.decodeIndexBuffer(index, it.ids, 2, part(it.index));
    for (let i = 0; i < it.corners; i++) {
      for (let d = 0; d < 3; d++) place[i * 3 + d] = data.getInt16(i * 12 + d * 2, true) / 10000;
      const u = data.getInt8(i * 12 + 6) / 127, v = data.getInt8(i * 12 + 7) / 127, y = 1 - Math.abs(u) - Math.abs(v), t = Math.max(0, -y); n.set(u - Math.sign(u || 1) * t, y, v - Math.sign(v || 1) * t).normalize().toArray(turn, i * 3);
      const [r, g, b, painted, rough] = tones[own[i * 12 + 8]], light = own[i * 12 + 9] / 255;
      tone.set(painted ? [255, 255, 255, rough * 255] : [r, g, b].map((c) => Math.min(250, Math.sqrt(c * light) * 255)).concat(rough * 255), i * 4); // (all white: the car's own paint)
    }
    return new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(place, 3)).setAttribute('normal', new T.BufferAttribute(turn, 3)).setAttribute('tone', new T.BufferAttribute(tone, 4, true)).setIndex(new T.BufferAttribute(new Uint16Array(index.buffer), 1));
  })]));
}

let shapes = null;
/** The cars' shapes, read once for everybody who draws them (traffic.js drives them): { [model]: [near, far] }. */
export const carShapes = (get = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(`${r.status} parked cars`); return r.arrayBuffer(); })) => (shapes ??= Promise.all([get(carsUrl), MeshoptDecoder.ready]).then(([bytes]) => open(new Uint8Array(bytes))));

/** One finish for all of them. */
export function finish() {
  const m = new T.MeshStandardMaterial({ name: 'phone-parked', roughness: .34, metalness: .12, envMapIntensity: 1.9 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 tone; varying float vRough;')
      .replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb = mix( tone.rgb * tone.rgb, instanceColor.rgb, step( .99, tone.r ) ) * mix( .8, 1., smoothstep( .15, .65, position.y ) ); vRough = tone.a;'); // (darker near the road)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vRough;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vRough;');
  };
  m.customProgramCacheKey = () => 'phone-look:parked:5';
  return m;
}

/** Add them. Returns { group, update(dt, camera), dispose(), info() }. */
export async function build({ scene, renderer, ground, shadows = true, get }) {
  const shapes = await carShapes(get);
  const group = new T.Group(), up = new T.Vector3(), right = new T.Vector3(), back = new T.Vector3(), cars = [...PARKED.rows.flatMap((row) => row.cars), ...LOT.map((car) => ({ ...car }))]; // (LOT: the parking lot at the last corner, scripts/assets/phone-lot-places.mjs)
  group.name = 'phone-parked';
  for (const car of cars) {
    const dx = Math.sin(car.heading), dz = -Math.cos(car.heading), high = (along, side) => ground(car.x + dx * along - dz * side, car.z + dz * along + dx * side);
    const [fl, fr, rl, rr] = [high(1.3, -.8), high(1.3, .8), high(-1.3, -.8), high(-1.3, .8)];
    back.set(-dx * 2.6, (rl + rr - fl - fr) / 2, -dz * 2.6).normalize(); right.set(-dz * 1.6, (fr + rr - fl - rl) / 2, dx * 1.6); up.crossVectors(back, right).normalize(); right.crossVectors(up, back);
    car.matrix = new T.Matrix4().makeBasis(right, up, back).setPosition(car.x, (fl + fr + rl + rr) / 4 + LIFT_M, car.z); car.color = new T.Color(car.paint);
  }
  const material = finish(), many = (shape, mat, most, name, more) => { const mesh = Object.assign(new T.InstancedMesh(shape, mat, most), { name, count: 0, visible: false, frustumCulled: false, ...more }); mesh.instanceMatrix.setUsage(T.DynamicDrawUsage); group.add(mesh); return mesh; };
  const painted = (mesh) => { mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(mesh.instanceMatrix.count * 3), 3).setUsage(T.DynamicDrawUsage); return mesh; };
  const kinds = Object.entries(shapes).map(([model, [near, far]]) => ({
    model, drawn: [painted(many(near, material, NEAR, `phone-parked:${model}`, { receiveShadow: shadows })), painted(many(far, material, MOST, `phone-parked:${model}:far`, { receiveShadow: shadows }))],
    shade: shadows ? many(far, shadeOnly(renderer), MOST, `phone-parked:${model}:shade`, { castShadow: true }) : null,
  }));
  const under = many(new T.PlaneGeometry(2.5, 5.0).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ name: 'phone-parked-shadow', color: 0, alphaMap: shadowPicture(4), transparent: true, opacity: .8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 }), MOST, 'phone-parked:under', { renderOrder: 5 });
  scene.add(group);
  const ahead = new T.Vector3(), low = new T.Matrix4().makeTranslation(0, .02, 0), m = new T.Matrix4(); let wait = 0, triangles = 0;
  const show = (mesh, n) => { mesh.count = n; mesh.visible = n > 0; if (n) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; } return n * mesh.geometry.index.count / 3; };
  function update(dt, camera) {
    if ((wait -= dt) > 0) return;
    wait = .15; camera.getWorldDirection(ahead);
    const seen = [];
    for (const car of cars) { const dx = car.x - camera.position.x, dz = car.z - camera.position.z, d = Math.hypot(dx, dz); if (d < SEEN_M && (d < 14 || dx * ahead.x + dz * ahead.z > d * .1)) seen.push([d, car]); }
    seen.sort((a, b) => a[0] - b[0]); seen.length = Math.min(seen.length, MOST);
    triangles = 0;
    for (const { model, drawn, shade } of kinds) {
      const n = [0, 0]; let thrown = 0;
      seen.forEach(([d, car], i) => {
        if (car.model !== model) return;
        const level = i < NEAR && d < NEAR_M ? 0 : 1, mesh = drawn[level]; mesh.setMatrixAt(n[level], car.matrix); mesh.setColorAt(n[level]++, car.color);
        if (shade && d < SHADE_M) shade.setMatrixAt(thrown++, car.matrix);
      });
      triangles += show(drawn[0], n[0]) + show(drawn[1], n[1]); if (shade) show(shade, thrown);
    }
    seen.forEach(([, car], i) => under.setMatrixAt(i, m.multiplyMatrices(car.matrix, low)));
    show(under, seen.length);
  }
  return { group, update, dispose() { group.removeFromParent(); for (const mesh of group.children) { mesh.geometry.dispose(); mesh.dispose(); } material.dispose(); under.material.dispose(); }, info: () => ({ cars: cars.length, draws: kinds.length * 2 + 1, triangles }) };
}
