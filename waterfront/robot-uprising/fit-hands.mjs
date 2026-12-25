// Writes ray-hands.mjs from the gun makers' own file of fitted hands (raygun-hands.json: a matrix a bone against the player's
// skin): node waterfront/robot-uprising/fit-hands.mjs <hands.json> [out.mjs]. Run it again when the gun's model changes.
import { readFileSync, writeFileSync } from 'node:fs';
import { Matrix4, Quaternion, Vector3 } from 'three';

const [, , from, out = new URL('./ray-hands.mjs', import.meta.url)] = process.argv, hands = JSON.parse(readFileSync(from, 'utf8'));
const glb = readFileSync(new URL('../../public/models/crowd/driver.glb', import.meta.url)), size = glb.readUInt32LE(12), gltf = JSON.parse(glb.subarray(20, 20 + size).toString());
const rest = new Map();
for (const skin of gltf.skins) {
  const a = gltf.accessors[skin.inverseBindMatrices], view = gltf.bufferViews[a.bufferView], start = 28 + size + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  skin.joints.forEach((j, i) => rest.set(gltf.nodes[j].name.replaceAll('_', ' '), new Matrix4().fromArray(Array.from({ length: 16 }, (_, k) => glb.readFloatLE(start + i * 64 + k * 4))).invert()));
}
const turn = (name, m) => {
  const q = new Quaternion(); new Matrix4().fromArray(m).multiply(rest.get(name.replaceAll('_', ' '))).decompose(new Vector3(), q, new Vector3());
  return q.toArray().map((v) => +v.toFixed(4) + 0);
};
const bones = (hand, only = () => true) => Object.entries(hand.bones).map(([name, m]) => [name.replace(/^Bip01[ _][LR][ _](Finger)?/, ''), turn(name, m)]).filter(([k, q]) => only(k, q));
const lines = (list) => list.sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, q]) => `'${k}': [${q.join(', ')}]`).reduce((s, x, i) => s + (i ? (i % 4 ? ', ' : ',\n    ') : '    ') + x, '');
const right = Object.fromEntries(bones(hands.right)), near = (a, b) => Math.abs(a.reduce((s, v, i) => s + v * b[i], 0)) > .99995;
writeFileSync(out, `// The hands on the ray gun, fitted to its shape (from the gun's makers' own drawing board, for the player's body; written by
// fit-hands.mjs). wrist: where the hand's bone is, metres, in the gun's own frame; bones: which way each bone of the hand is
// turned there (quaternion x y z w), the fingers' by their number. \`fire\`: the finger on the trigger. \`cell\`: the left hand on
// the energy drum, in the frame of the model's node \`cell\`.
export const RAY_HANDS = Object.freeze({
  right: { wrist: ${JSON.stringify(hands.right.wrist).replaceAll(',', ', ')}, bones: {
${lines(bones(hands.right))} } },
  fire: {
${lines(bones(hands.right_fire, (k, q) => !near(q, right[k])))} },
  left: { wrist: ${JSON.stringify(hands.left.wrist).replaceAll(',', ', ')}, bones: {
${lines(bones(hands.left))} } },
  cell: { wrist: ${JSON.stringify(hands.cell.wrist).replaceAll(',', ', ')}, bones: {
${lines(bones(hands.cell))} } },
});
`);
