// The driver of a rival's car in the small race (waterfront/phone-race/rivals.js): the player's own driver (car/foschia-driver.glb)
// down to what one sees of him over the seat: shoulders, arms and hands, and a racing helmet in the place of his head. So the
// face stays hidden, and five rivals are no twins of the player. No picture: each corner has a tone, and the suit takes the paint
// of the car.
//   node scripts/assets/phone-racer.mjs            writes waterfront/phone-race/looks/racer.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptDecoder, MeshoptSimplifier } from 'meshoptimizer';
import { openGlb } from './phone-cars.mjs';

const TOP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const FROM = path.join(TOP, 'waterfront/phone-race/car/foschia-driver.glb'), TO = path.join(TOP, 'waterfront/phone-race/looks/racer.json');
/** Each tone: [how light it is, 1: it takes the car's paint]. The helmet is white: one sees it over the headrest, whatever the car's color is. */
export const TONES = Object.freeze({ helmet: [.8, 0], visor: [.012, 0], suit: [.3, 1], gloves: [.03, 0] });
const LOW_M = .5, BODY = 520, HEAD = Object.freeze({ x: -.365, y: 1.06, z: .275, wide: .128, high: .148, long: .155 }), HANDS_Z = -.13;

/** One of each corner, whatever its picture place: { position, index }. */
export function welded(position, index) {
  const ids = new Map(), out = [], to = [];
  for (let i = 0; i < position.length; i += 3) {
    const key = [0, 1, 2].map((k) => Math.round(position[i + k] * 2000)).join();
    if (!ids.has(key)) { ids.set(key, out.length / 3); out.push(position[i], position[i + 1], position[i + 2]); }
    to.push(ids.get(key));
  }
  const kept = []; for (let i = 0; i < index.length; i += 3) { const t = [0, 1, 2].map((k) => to[index[i + k]]); if (new Set(t).size === 3) kept.push(...t); }
  return { position: out, index: kept };
}

/** A helmet: an egg with a chin, and a dark visor before the eyes (toward -z). */
export function helmet({ x, y, z, wide, high, long } = HEAD, around = 14, up = 9) {
  const position = [], tone = [], index = [];
  for (let j = 0; j <= up; j++) for (let i = 0; i < around; i++) {
    const a = i / around * 2 * Math.PI, e = (j / up - .5) * Math.PI, c = Math.cos(e), front = Math.cos(a) * c, chin = front > .3 && e < -.3 ? .012 : 0; // (a = 0: straight ahead)
    position.push(x + Math.sin(a) * c * wide, y + Math.sin(e) * high, z - front * (long + chin));
    tone.push(Math.cos(a) > .25 && e > -.35 && e < .5 ? 'visor' : 'helmet');
  }
  for (let j = 0; j < up; j++) for (let i = 0; i < around; i++) {
    const a = j * around + i, b = j * around + (i + 1) % around, c = a + around, d = b + around;
    if (j) index.push(a, b, c); if (j < up - 1) index.push(b, d, c);
  }
  return { position, tone, index };
}

/** Everything in one shape: { position: mm, tone: names' numbers, index }. */
export async function racer(file = FROM) {
  await Promise.all([MeshoptDecoder.ready, MeshoptSimplifier.ready]);
  const glb = openGlb(fs.readFileSync(file)), { doc } = glb, body = doc.meshes[doc.nodes.find((n) => n.name === 'driver').mesh].primitives[0];
  const whole = welded(glb.values(body.attributes.POSITION).values, glb.values(body.indices).values), p = whole.position;
  const seen = []; for (let i = 0; i < whole.index.length; i += 3) { const t = whole.index.slice(i, i + 3); if (t.some((id) => p[id * 3 + 1] > LOW_M)) seen.push(...t); }
  const [index] = MeshoptSimplifier.simplify(Uint32Array.from(seen), Float32Array.from(p), 3, BODY * 3, .03), head = helmet();
  const ids = new Map(), position = [], tone = [], put = (id) => { if (!ids.has(id)) { ids.set(id, position.length / 3); position.push(p[id * 3], p[id * 3 + 1], p[id * 3 + 2]); tone.push(p[id * 3 + 2] < HANDS_Z ? 'gloves' : 'suit'); } return ids.get(id); };
  const out = [...index].map(put), first = position.length / 3;
  const names = Object.keys(TONES);
  return { tones: Object.values(TONES), position: [...position, ...head.position].map((v) => Math.round(v * 1000)), tone: [...tone, ...head.tone].map((name) => names.indexOf(name)), index: [...out, ...head.index.map((i) => i + first)] };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const it = await racer();
  fs.writeFileSync(TO, JSON.stringify(it) + '\n');
  console.log(`${it.index.length / 3} triangles, ${it.position.length / 3} corners, ${fs.statSync(TO).size} bytes in ${path.relative(TOP, TO)}`);
}
