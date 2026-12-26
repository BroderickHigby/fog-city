#!/usr/bin/env node
// Makes the small people of the phone race from the full game's crowd (public/models/crowd, Microsoft Rocketbox, MIT): about
// 1,000 triangles each, one small picture for all of them, and their steps as places of every corner at a few moments, so a
// phone draws them without bones. The motions are the crowd's own walk, run and idle, the full game's clap and wave, and two cheers made here.
//   node scripts/assets/phone-people.mjs waterfront/phone-race/looks        writes people.bin and people.webp
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const HERE = path.dirname(fileURLToPath(import.meta.url)), MODELS = path.resolve(HERE, '../../public/models');
export const BODIES = ['Female_Adult_01', 'Male_Adult_06', 'Female_Adult_07', 'Male_Adult_08', 'Female_Adult_03', 'Male_Adult_04', 'Female_Adult_02', 'Male_Adult_12'];
/** Moments of each motion; the drawing blends between them. */
export const CLIPS = [['walk', 14], ['run', 10], ['idle', 6], ['clap', 10], ['wave', 8], ['cheer', 8], ['fist', 8]];
/**
 * The two motions of a finish line, made here from the way somebody waits: only the arms are set. seconds: of one round; hop: metres
 * off the ground; arms(side, t): where the upper arm and the forearm point, as [out to that side, up, to the front], or null.
 */
const CHEERS = {
  cheer: { seconds: .8, hop: .07, arms: (side, t) => { const a = Math.sin(t * Math.PI * 2); return [[.52 - .1 * a, .84, .22], [.2 + .26 * a, 1, .06 + .08 * a]]; } }, // both hands over the head
  fist: { seconds: .7, hop: 0, arms: (side, t) => { const a = .5 + .5 * Math.sin(t * Math.PI * 2); return side === 'R' ? [[.42, .25 + .75 * a, .62 - .35 * a], [.02, 1, .16 - .1 * a]] : null; } }, // one fist goes up and down
};
const TRIANGLES = 1050, HAIR = 130, LIGHT = 300; // (LIGHT: for the shadows and for people some way off)
export const PICTURE = 1024, COLUMNS = 4, ROWS = 2; // one tall field for each body: clothes above, head and hair below
const FIELD = { body: [0, 0, 256, 288], face: [0, 288, 160, 224], hair: [160, 288, 96, 224] };
export const BOX = { lo: [-1.3, -.15, -1.3], size: [2.6, 2.4, 2.6] }; // metres; a corner's place is stored in 4,095 steps of it, .6 mm each

/** The model without its pictures (Node cannot read them), and the pictures' own bytes. */
function open(file) {
  const all = fs.readFileSync(file), n = all.readUInt32LE(12), json = JSON.parse(all.subarray(20, 20 + n)), bin = all.subarray(20 + n + 8), pictures = {};
  for (const material of json.materials) {
    const { source } = json.textures[material.pbrMetallicRoughness.baseColorTexture.index], image = json.images[source], view = json.bufferViews[image.bufferView];
    pictures[material.name.replace('crowd_', '')] = `data:${image.mimeType};base64,${bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength).toString('base64')}`;
    for (const key of ['normalTexture', 'occlusionTexture', 'emissiveTexture']) delete material[key];
    for (const key of ['baseColorTexture', 'metallicRoughnessTexture']) delete material.pbrMetallicRoughness[key];
  }
  for (const key of ['textures', 'images', 'samplers']) delete json[key];
  let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 32)]);
  const head = Buffer.alloc(20), next = Buffer.alloc(8);
  head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + bin.length, 8); head.writeUInt32LE(text.length, 12); head.write('JSON', 16);
  next.writeUInt32LE(bin.length, 0); next.writeUInt32LE(0x004E4942, 4);
  const glb = Buffer.concat([head, text, next, bin]);
  return { glb: glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), pictures };
}

/** The picture of all bodies, drawn by a browser, and how solid the hair picture is (its cards are cut to their solid part). */
async function draw(all) {
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || process.env.CHROMIUM_PATH || undefined });
  try {
    const page = await browser.newPage();
    const made = await page.evaluate(async ({ all, PICTURE, COLUMNS, ROWS, FIELD }) => {
      const canvas = new OffscreenCanvas(PICTURE, PICTURE), ctx = canvas.getContext('2d', { alpha: false }), solid = [];
      ctx.imageSmoothingQuality = 'high';
      for (let k = 0; k < all.length; k++) for (const [part, [x, y, w, h]] of Object.entries(FIELD)) {
        const picture = all[k][part]; if (!picture) { solid[k] ??= null; continue; }
        const image = await createImageBitmap(await (await fetch(picture)).blob()), left = (k % COLUMNS) * PICTURE / COLUMNS + x, top = Math.floor(k / COLUMNS) * PICTURE / ROWS + y;
        let from = image;
        if (part === 'hair') { // the color of the hair also between the strands
          const c = new OffscreenCanvas(image.width, image.height), g = c.getContext('2d'); g.drawImage(image, 0, 0);
          const { data } = g.getImageData(0, 0, c.width, c.height), sum = [0, 0, 0, 0];
          for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 200) { for (let d = 0; d < 3; d++) sum[d] += data[i + d]; sum[3]++; }
          solid[k] = { w: c.width, h: c.height, a: Array.from({ length: c.width * c.height }, (_, i) => data[i * 4 + 3]) };
          g.globalCompositeOperation = 'destination-over'; g.fillStyle = `rgb(${sum.slice(0, 3).map((v) => Math.round(v / Math.max(1, sum[3]))).join()})`; g.fillRect(0, 0, c.width, c.height); from = c;
        }
        ctx.save(); ctx.beginPath(); ctx.rect(left, top, w, h); ctx.clip();
        ctx.drawImage(from, left - 3, top - 3, w + 6, h + 6); ctx.drawImage(from, left + 2, top + 2, w - 4, h - 4); ctx.restore(); // (a rim, so that no neighbor shows)
      }
      const blob = await canvas.convertToBlob({ type: 'image/webp', quality: .86 });
      return { webp: Array.from(new Uint8Array(await blob.arrayBuffer())), solid };
    }, { all, PICTURE, COLUMNS, ROWS, FIELD });
    return { webp: Buffer.from(made.webp), solid: made.solid };
  } finally { await browser.close(); }
}

/** Where a corner of part `part` of body `k` reads the picture. */
export function spot(k, part, u, v) {
  const [x, y, w, h] = FIELD[part], wrap = (t) => (t < 0 || t > 1 ? t - Math.floor(t) : t);
  return [((k % COLUMNS) * PICTURE / COLUMNS + x + 2 + wrap(u) * (w - 4)) / PICTURE, (Math.floor(k / COLUMNS) * PICTURE / ROWS + y + 2 + wrap(v) * (h - 4)) / PICTURE];
}

/** A direction in two numbers of one byte. */
export function twoBytes(x, y, z) {
  const n = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; let a = x / n, b = z / n;
  if (y < 0) [a, b] = [(1 - Math.abs(b)) * (a < 0 ? -1 : 1), (1 - Math.abs(a)) * (b < 0 ? -1 : 1)];
  return [a, b].map((v) => Math.round((v * .5 + .5) * 255));
}

/** Turns the arms of the standing body `scene` to the moment t (0 to 1) of a cheer. */
function raise(scene, arms, t) {
  const bone = (name) => scene.getObjectByName(`Bip01_${name}`), at = (it) => it.getWorldPosition(new T.Vector3()), up = new T.Vector3(0, 1, 0);
  const left = at(bone('L_UpperArm')).sub(at(bone('R_UpperArm'))).setY(0).normalize(), front = new T.Vector3().crossVectors(left, up);
  for (const side of ['L', 'R']) {
    const to = arms(side, t); if (!to) continue;
    [['UpperArm', 'Forearm'], ['Forearm', 'Hand']].forEach(([from, next], i) => {
      const it = bone(`${side}_${from}`), now = at(bone(`${side}_${next}`)).sub(at(it)).normalize(), [out, high, ahead] = to[i];
      const want = left.clone().multiplyScalar(side === 'L' ? out : -out).addScaledVector(up, high).addScaledVector(front, ahead).normalize();
      const whole = new T.Quaternion().setFromUnitVectors(now, want).multiply(it.getWorldQuaternion(new T.Quaternion()));
      it.quaternion.copy(it.parent.getWorldQuaternion(new T.Quaternion()).invert().multiply(whole)); scene.updateMatrixWorld(true);
    });
  }
}

/** One body: { index, uv, row (of each corner), motion (a row of moments for every place of the body), speed: metres a second of its own walk and run }. */
async function body(name, k, glb, solid, more) {
  const { scene, animations } = await new GLTFLoader().parseAsync(glb, ''), meshes = [];
  scene.traverse((it) => { if (it.isSkinnedMesh) meshes.push(it); });
  const from = [], spots = [], normals = [], uvs = [], ids = { body: [], hair: [] };
  for (const mesh of meshes) {
    const part = mesh.material.name.replace('crowd_', ''), g = mesh.geometry, base = from.length, { position, normal, uv } = g.attributes, a = solid?.a;
    for (let i = 0; i < position.count; i++) { from.push([mesh, i]); spots.push(position.getX(i), position.getY(i), position.getZ(i)); normals.push(normal.getX(i), normal.getY(i), normal.getZ(i)); uvs.push(...spot(k, part, uv.getX(i), uv.getY(i))); }
    for (let i = 0; i < g.index.count; i += 3) {
      const tri = [0, 1, 2].map((j) => g.index.getX(i + j));
      if (part === 'hair' && a) { // a card stays where most of it is hair
        let sum = 0; const N = 6;
        for (let p = 0; p < N; p++) for (let q = 0; q < N - p; q++) { const w = [(p + .33) / N, (q + .33) / N]; w.push(1 - w[0] - w[1]); const at = [0, 1].map((d) => tri.reduce((s, c, j) => s + (d ? uv.getY(c) : uv.getX(c)) * w[j], 0)).map((t) => t - Math.floor(t)); sum += a[Math.min(solid.h - 1, Math.floor(at[1] * solid.h)) * solid.w + Math.min(solid.w - 1, Math.floor(at[0] * solid.w))]; }
        if (sum / (N * (N + 1) / 2) < 105) continue;
      }
      ids[part === 'hair' ? 'hair' : 'body'].push(...tri.map((c) => base + c));
    }
  }
  const spotsF = Float32Array.from(spots), extra = new Float32Array(from.length * 5);
  for (let i = 0; i < from.length; i++) { extra.set(normals.slice(i * 3, i * 3 + 3), i * 5); extra.set(uvs.slice(i * 2, i * 2 + 2), i * 5 + 3); }
  const fewer = (list, triangles) => (list.length ? MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(list), spotsF, 3, extra, 5, [.25, .25, .25, 2.2, 2.2], null, triangles * 3, .2, ['Prune'])[0] : new Uint32Array());
  const hair = fewer(ids.hair, HAIR), kept = [...fewer(ids.body, TRIANGLES - hair.length / 3), ...hair], place = new Map(), corners = [];
  const index = Uint16Array.from(kept, (i) => { if (!place.has(i)) { place.set(i, corners.length); corners.push(i); } return place.get(i); });
  // (the light version uses corners of the full one, so it needs no motion of its own)
  const keptAt = Float32Array.from(corners.flatMap((c) => spots.slice(c * 3, c * 3 + 3))), keptExtra = Float32Array.from(corners.flatMap((c) => Array.from(extra.subarray(c * 5, c * 5 + 5))));
  const light = Uint16Array.from([.3, .2, .12, .06].map((far) => MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(index), keptAt, 3, keptExtra, 5, [.1, .1, .1, 1, 1], null, LIGHT * 3, far, ['Prune'])[0]).find((it) => it.length > LIGHT * 2.4)); // (too much room for error leaves nothing of some bodies)
  // (corners in the same place, on both sides of a seam of the picture, move as one)
  const known = new Map(), spotsOf = [], row = Uint16Array.from(corners, (c) => { const key = [0, 1, 2].map((d) => Math.round(spots[c * 3 + d] * 5000)).join(); if (!known.has(key)) { known.set(key, spotsOf.length); spotsOf.push([]); } spotsOf[known.get(key)].push(c); return known.get(key); });

  // the motions
  const mixer = new T.AnimationMixer(scene), clips = new Map([...more, ...animations.map((clip) => [clip.name, clip])]), moments = CLIPS.reduce((n, [, m]) => n + m, 0);
  const motion = new Uint16Array(spotsOf.length * moments * 4), v = new T.Vector3(), n = new T.Vector3(), whole = new T.Matrix4(), one = new T.Matrix4(), low = {}, feet = [];
  let column = 0;
  for (const [name_, count] of CLIPS) {
    mixer.stopAllAction(); const own = CHEERS[name_], clip = clips.get(own ? 'idle' : name_), action = mixer.clipAction(clip); action.play();
    let least = Infinity; const rows = [];
    for (let f = 0; f < count; f++) {
      action.time = clip.duration * f / count; mixer.update(0); scene.updateMatrixWorld(true); if (own) raise(scene, own.arms, f / count);
      const hop = own ? own.hop * Math.max(0, Math.sin(f / count * Math.PI * 2)) : 0;
      for (const mesh of meshes) mesh.skeleton.update();
      const all = new Map(corners.map((c) => {
        const [mesh, i] = from[c], { skinIndex, skinWeight, normal } = mesh.geometry.attributes, { boneMatrices } = mesh.skeleton;
        whole.elements.fill(0);
        for (let b = 0; b < 4; b++) { const w = skinWeight.getComponent(i, b); if (w) { one.fromArray(boneMatrices, skinIndex.getComponent(i, b) * 16); for (let e = 0; e < 16; e++) whole.elements[e] += one.elements[e] * w; } }
        whole.multiply(mesh.bindMatrix).premultiply(mesh.bindMatrixInverse).premultiply(mesh.matrixWorld);
        v.fromArray(spots, c * 3).applyMatrix4(whole); n.fromBufferAttribute(normal, i).transformDirection(whole);
        least = Math.min(least, v.y); v.y += hop; return [c, [v.x, v.y, v.z, n.x, n.y, n.z]];
      }));
      rows.push(spotsOf.map((same) => { const [x, y, z] = all.get(same[0]), way = [3, 4, 5].map((d) => same.reduce((sum, c) => sum + all.get(c)[d], 0)), long = Math.hypot(...way) || 1; return [x, y, z, ...way.map((w) => w / long)]; }));
    }
    low[name_] = least;
    // (every motion stands on the ground: the lowest corner of the whole motion is the sole)
    rows.forEach((all, f) => all.forEach(([x, y, z, nx, ny, nz], c) => {
      const at = (c * moments + column + f) * 4, [a, b] = twoBytes(nx, ny, nz);
      [x, y - least, z].forEach((value, d) => { motion[at + d] = Math.max(0, Math.min(4095, Math.round((value - BOX.lo[d]) / BOX.size[d] * 4095))); }); motion[at + 3] = a * 256 + b;
    }));
    if (name_ === 'walk' || name_ === 'run') { // how fast the ground passes under a standing foot: the corners near the ground move back with it
      const speeds = []; for (let f = 0; f < count; f++) { const now = rows[f], next = rows[(f + 1) % count]; now.forEach((p, c) => { if (p[1] - least < .025 && next[c][1] - least < .025) speeds.push(Math.abs(next[c][2] - p[2]) * count / clip.duration); }); }
      speeds.sort((x, y) => x - y); feet.push(+(speeds[speeds.length >> 1] ?? 0).toFixed(3));
    }
    column += count;
  }
  return { name, seconds: CLIPS.map(([it]) => +(CHEERS[it]?.seconds ?? clips.get(it).duration).toFixed(4)), index, light, uv: Uint16Array.from(corners.flatMap((c) => uvs.slice(c * 2, c * 2 + 2)), (t) => Math.round(t * 65535)), row, motion, rows: spotsOf.length, corners: corners.length, moments, speed: feet, low };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = process.argv[2]; if (!out) throw new Error('usage: phone-people.mjs OUT_DIR');
  await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
  const opened = BODIES.map((name) => open(`${MODELS}/crowd/${name}.glb`)), { webp, solid } = await draw(opened.map((it) => it.pictures));
  const { clips } = JSON.parse(fs.readFileSync(`${MODELS}/anim/mixamo-crowd.json`)), more = clips.filter((clip) => /^(clap|wave)$/.test(clip.name)).map((clip) => [clip.name, T.AnimationClip.parse(clip)]);
  const blocks = [], list = []; let at = 0;
  const put = (bytes) => { const start = at, pad = (4 - bytes.length % 4) % 4; blocks.push(bytes, new Uint8Array(pad)); at += bytes.length + pad; return [start, bytes.length]; };
  for (let k = 0; k < BODIES.length; k++) {
    const it = await body(BODIES[k], k, opened[k].glb, solid[k], more);
    list.push({ name: it.name, corners: it.corners, rows: it.rows, ids: it.index.length, light: it.light.length, seconds: it.seconds, speed: it.speed,
      index: put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(it.index.buffer), it.index.length, 2)), less: put(MeshoptEncoder.encodeIndexBuffer(new Uint8Array(it.light.buffer), it.light.length, 2)), uv: put(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(it.uv.buffer), it.corners, 4)),
      row: put(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(Uint32Array.from(it.row).buffer), it.corners, 4)), motion: put(MeshoptEncoder.encodeVertexBuffer(new Uint8Array(it.motion.buffer), it.rows * it.moments, 8)) });
    console.log(`${it.name}: ${it.index.length / 3} and ${it.light.length / 3} triangles, ${it.corners} corners in ${it.rows} places, walks ${it.speed[0]} m/s, runs ${it.speed[1]} m/s, lowest ${JSON.stringify(Object.fromEntries(Object.entries(it.low).map(([n, v]) => [n, +v.toFixed(3)])))}`);
  }
  let head = Buffer.from(JSON.stringify({ clips: CLIPS, box: BOX, bodies: list })); head = Buffer.concat([head, Buffer.alloc((4 - head.length % 4) % 4, 32)]);
  const size = Buffer.alloc(4); size.writeUInt32LE(head.length);
  const file = Buffer.concat([size, head, ...blocks]);
  fs.writeFileSync(path.join(out, 'people.bin'), file); fs.writeFileSync(path.join(out, 'people.webp'), webp);
  console.log(`people.bin ${(file.length / 1e6).toFixed(2)} MB, people.webp ${(webp.length / 1e3).toFixed(0)} kB`);
}
