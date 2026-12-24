// The mixer's guests on screen (waterfront/mixer): the game's vertex-animated humanoids (public/models/humanoid-vat.json,
// humanoid-crowd.glb, assets/blender/runtime/humanoid-vat-three.ts) in the mixer's fleece vests (look.mjs); their sight
// cones on the grass; a "?", "!", "♥" or "…" over a head; and a short speech bubble when one of them calls out.
// Render-only: every pose comes from the guests' sim (guests.mjs), eased between its 10 Hz steps.
//
// Cheap by design, and nothing at all while the mixer is not shown (index.js calls frame() only then):
//  - the bodies animate on the GPU: one instanced draw for the near ones and one for the far ones, whatever the number;
//    the CPU only writes a matrix and four numbers per guest;
//  - the cones are one mesh (1 draw call) written in place; each ray stops at the first tall prop (look.mjs), worked
//    out once per sim step, not per frame; the heights of the feet and the rims come from a 2 m lattice over the lawn
//    (look.mjs heightGrid), made once, not from the city's ground a hundred times a frame;
//  - the marks are sprites, drawn only while shown; the bubbles are three pooled sprites.
import * as T from 'three';
import { addVatAttributes, createHumanoidVat, setVatInstance } from '../../assets/blender/runtime/humanoid-vat-three.ts';
import { createTileLoader } from '../../src/render/gltf-loader.ts';
import { guestViewInto } from './guests.mjs';
import { LAWN_BOX } from './place.mjs';
import { CONE_RAYS, RAY_COS, RAY_SIN, addLooks, clipOf, coneReach, coneTone, heightGrid, leanOf, lookOf, strideRate, turnBetween } from './look.mjs';

/** The humanoid files (under the city asset root). */
export const FILES = Object.freeze({ meta: 'models/humanoid-vat.json', near: 'models/humanoid-vat-adult-lod0.bin', far: 'models/humanoid-vat-adult-lod1.bin', mesh: 'models/humanoid-crowd.glb' });
/** Guests drawn at most (the sim has twelve). */
const MAX = 16;
/** Nearer than this to the camera, a guest gets the detailed body (m). */
const NEAR_BODY_M = 24;
/** A guest farther than this from the camera keeps no mark or bubble (m). */
const LABEL_M = 32;
const MARK_Y = 2.06, SAY_Y = 2.42, BUBBLE_STACK = 0.55, CONE_LIFT = 0.07;

/** A mark's picture: a round badge with a glyph. */
function markTexture(glyph, fill, ink) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  g.beginPath(); g.arc(32, 32, 27, 0, Math.PI * 2); g.fillStyle = fill; g.fill();
  g.lineWidth = 4; g.strokeStyle = 'rgba(15,26,29,.9)'; g.stroke();
  g.fillStyle = ink; g.font = '800 38px system-ui,-apple-system,"Segoe UI",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(glyph, 32, glyph === '\u2026' ? 27 : 34);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace;
  return t;
}

/**
 * The guests' view. `bytes(path)`: the asset loader (a Uint8Array promise, path under the city asset root);
 * `ground(x, z)`: the ground height; `shadows`: cast shadows (the renderer has a shadow map). Returns { group, ready,
 * party(s, serial), keep(s), stepped(s), frame(s, alpha, dt, camera, captioned), hide(), info(), dispose() }: party() takes a new
 * party's guests, keep() is called before each sim step (the pose eased from), stepped() after the last step of a frame
 * (each cone's reach), frame() draws the guests `alpha` of the way from the last step to the next. Until the bodies
 * have loaded (`ready` settles) the cones and marks show alone.
 */
export function createCrowd({ bytes, ground, shadows = false }) {
  const group = new T.Group();
  group.name = 'mixer:guests';
  const groundY = (x, z) => { const y = Number(ground?.(x, z)); return Number.isFinite(y) ? y : 0; };
  // (the lawn's heights, read once just after this frame; until then the ground itself)
  let heightAt = groundY;
  Promise.resolve().then(() => { if (!disposed) heightAt = heightGrid(groundY, [LAWN_BOX[0] - 16, LAWN_BOX[1] + 16, LAWN_BOX[2] - 16, LAWN_BOX[3] + 16], 2).at; });
  const view = {}, VAT_KEYS = ['vatState', 'vatLook'];

  // ---- the bodies: two instanced meshes (near, far), loaded in the background
  let bodies = null, failed = null, disposed = false;
  const ready = (async () => {
    const [metaBytes, nearBin, farBin, glbBytes] = await Promise.all([bytes(FILES.meta), bytes(FILES.near), bytes(FILES.far), bytes(FILES.mesh)]);
    const meta = addLooks(JSON.parse(new TextDecoder().decode(metaBytes)));
    const buf = (u8) => u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
    const gltf = await createTileLoader().parseAsync(buf(glbBytes), '');
    if (disposed) return;
    const tiers = [['0', nearBin, 'near'], ['1', farBin, 'far']].map(([lod, bin, name]) => {
      const vat = createHumanoidVat(meta, 'adult', lod, buf(bin));
      const geo = gltf.scene.getObjectByName('adult_lod' + lod)?.geometry;
      if (!geo) throw new Error('humanoid-crowd.glb has no adult_lod' + lod);
      const mesh = new T.InstancedMesh(geo, vat.material, MAX);
      addVatAttributes(mesh);
      mesh.count = 0; mesh.frustumCulled = false; mesh.visible = false; mesh.name = 'mixer:guests-' + name;
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
      if (shadows) { mesh.castShadow = true; mesh.customDepthMaterial = vat.depthMaterial; mesh.customDistanceMaterial = vat.distanceMaterial; }
      group.add(mesh);
      return { vat, mesh, n: 0 };
    });
    // (the glb's other meshes: children, the far LOD's twin; only the two adult geometries are kept)
    gltf.scene.traverse((o) => { if (o.isMesh && !tiers.some((t) => t.mesh.geometry === o.geometry)) o.geometry.dispose(); if (o.isMesh) o.material?.dispose?.(); });
    const vat = tiers[0].vat, walk = vat.clipIndex('walk');
    bodies = {
      tiers, meta,
      clips: { walk, idle: vat.clipIndex('idle'), talk: vat.clipIndex('talk') },
      walkMps: vat.clips[walk].speedMps ?? 1.287, walkS: vat.clips[walk].durationS ?? 1,
    };
    for (let i = 0; i < MAX; i++) looks[i] = null;
  })().catch((e) => { failed = String(e?.message ?? e); });

  // ---- the cones: CONE_RAYS rim points and the guest's own point each, written in place
  const PER = CONE_RAYS + 1;
  const conePos = new Float32Array(MAX * PER * 3), coneCol = new Float32Array(MAX * PER * 4);
  const index = new Uint16Array(MAX * (CONE_RAYS - 1) * 3);
  for (let c = 0, k = 0; c < MAX; c++) for (let i = 0; i < CONE_RAYS - 1; i++) { index[k++] = c * PER; index[k++] = c * PER + 1 + i; index[k++] = c * PER + 2 + i; }
  const coneGeo = new T.BufferGeometry();
  const posAttr = new T.BufferAttribute(conePos, 3).setUsage(T.DynamicDrawUsage), colAttr = new T.BufferAttribute(coneCol, 4).setUsage(T.DynamicDrawUsage);
  coneGeo.setAttribute('position', posAttr); coneGeo.setAttribute('color', colAttr); coneGeo.setIndex(new T.BufferAttribute(index, 1));
  coneGeo.setDrawRange(0, 0);
  const cones = new T.Mesh(coneGeo, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  cones.name = 'mixer:cones'; cones.frustumCulled = false; cones.renderOrder = 2; cones.visible = false;
  group.add(cones);
  const reach = Array.from({ length: MAX }, () => new Float32Array(CONE_RAYS));
  // (where each cone was worked out from: a guest who has not moved or turned keeps it)
  const reachAt = new Float64Array(MAX * 4).fill(NaN);
  const tone = [0, 0, 0, 0, 0];

  // ---- marks and bubbles
  const markMats = new Map([['?', ['?', '#f7c774', '#1d1a12']], ['!', ['!', '#ff6b57', '#fff']], ['\u2665', ['\u2665', '#ffb3c7', '#7a1f3d']], ['\u2026', ['\u2026', '#f8f1df', '#1d2a2e']]]
    .map(([k, [glyph, fill, ink]]) => [k, new T.SpriteMaterial({ map: markTexture(glyph, fill, ink), fog: false, depthWrite: false, transparent: true })]));
  const marks = Array.from({ length: MAX }, () => { const m = new T.Sprite(markMats.get('?')); m.scale.set(0.42, 0.42, 1); m.visible = false; m.renderOrder = 4; group.add(m); return m; });
  const bubbles = Array.from({ length: 3 }, () => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const map = new T.CanvasTexture(c); map.colorSpace = T.SRGBColorSpace;
    const s = new T.Sprite(new T.SpriteMaterial({ map, fog: false, depthWrite: false, transparent: true }));
    s.visible = false; s.renderOrder = 5; group.add(s);
    return { s, c, map, text: '' };
  });
  function writeBubble(b, text) {
    const g = b.c.getContext('2d');
    g.clearRect(0, 0, 512, 96);
    g.font = '700 34px system-ui,-apple-system,"Segoe UI",sans-serif';
    const w = Math.min(500, g.measureText(text).width + 36), x0 = (512 - w) / 2;
    g.fillStyle = 'rgba(15,26,29,.86)';
    g.beginPath(); g.roundRect(x0, 8, w, 64, 18); g.fill();
    g.beginPath(); g.moveTo(246, 71); g.lineTo(256, 88); g.lineTo(266, 71); g.fill();
    g.fillStyle = '#f8f1df'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 256, 41, 470);
    b.map.needsUpdate = true; b.text = text;
    b.s.scale.set(2.6, 2.6 * 96 / 512, 1);
  }

  // ---- the poses: eased from the step before; each guest's look and walk phase kept while the party lasts
  const px = new Float64Array(MAX), pz = new Float64Array(MAX), ph = new Float64Array(MAX);
  const stride = new Float64Array(MAX), phase = new Float64Array(MAX);
  const looks = new Array(MAX).fill(null);
  let guests = null, serialNow = 0, time = 0;
  const stats = { drawn: 0, near: 0, far: 0, cones: 0, marks: 0, bubbles: 0, frame: 0 };
  const m4 = new T.Matrix4(), v3 = new T.Vector3(), q4 = new T.Quaternion(), qLean = new T.Quaternion(), sc = new T.Vector3(), up = new T.Vector3(0, 1, 0), ax = new T.Vector3(1, 0, 0);

  /** A guest's look as instance numbers (variant row, palette row, height), made once per guest per party. */
  function lookNumbers(i, g) {
    let l = looks[i];
    if (l || !bodies) return l;
    const a = lookOf(g), vat = bodies.tiers[0].vat;
    let variant, palette;
    try { variant = vat.variantIndex(a.variant); palette = vat.palette.rowOf(a.outfit, a.hair, a.skin); }
    catch { variant = vat.variantIndex('founder'); palette = vat.palette.rowOf('vest_navy', 'brown', 2); }
    l = looks[i] = { variant, palette, height: a.height };
    return l;
  }

  /** A new party: its guests' poses taken as they are, new looks, walk cycles out of step. */
  function party(s, serial) {
    serialNow = serial; guests = s.guests;
    s.guests.forEach((g, i) => {
      if (i >= MAX) return;
      px[i] = g.x; pz[i] = g.z; ph[i] = g.h;
      reach[i].fill(0); reachAt[i * 4] = NaN;
      looks[i] = null;
      phase[i] = ((i * 7 + serial * 3) % 11) / 11 * 3; stride[i] = phase[i] % 1;
    });
  }

  function hideAll() {
    if (bodies) for (const t of bodies.tiers) { t.mesh.count = 0; t.mesh.visible = false; }
    coneGeo.setDrawRange(0, 0); cones.visible = false;
    for (const m of marks) m.visible = false;
    for (const b of bubbles) b.s.visible = false;
  }

  return {
    group,
    ready,
    party,
    /** Before a sim step: the pose to ease from. */
    keep(s) {
      s.guests.forEach((g, i) => { if (i < MAX) { px[i] = g.x; pz[i] = g.z; ph[i] = g.h; } });
    },
    /** After a frame's sim steps: each cone's reach (rays stop at cover). */
    stepped(s) {
      s.guests.forEach((g, i) => {
        if (i >= MAX) return;
        const v = guestViewInto(s, g, view), k = i * 4;
        if (!(v.on && v.cone > 0)) { reach[i].fill(0); reachAt[k] = NaN; return; }
        if (Math.abs(reachAt[k] - g.x) < 0.02 && Math.abs(reachAt[k + 1] - g.z) < 0.02 && Math.abs(reachAt[k + 2] - g.h) < 0.005 && reachAt[k + 3] === v.cone) return;
        coneReach(g.x, g.z, g.h, v.cone, reach[i]);
        reachAt[k] = g.x; reachAt[k + 1] = g.z; reachAt[k + 2] = g.h; reachAt[k + 3] = v.cone;
      });
    },
    frame(s, alpha, dt, camera, captioned = false) {
      const t0 = performance.now();
      const a = Math.max(0, Math.min(1, alpha));
      const step = Math.max(0, Math.min(0.25, Number(dt) || 0));
      time += step;
      const cx = camera?.position.x ?? 0, cz = camera?.position.z ?? 0;
      if (guests !== s.guests) party(s, serialNow);
      if (bodies) for (const t of bodies.tiers) { t.n = 0; t.vat.uniforms.vatTime.value = time; }
      let coneN = 0, markN = 0;
      const talkers = [];
      const n = Math.min(MAX, s.guests.length);
      for (let i = 0; i < n; i++) {
        const g = s.guests[i];
        marks[i].visible = false;
        if (!g.on) continue;
        const v = guestViewInto(s, g, view);
        // (eased from the step before; a jump, a new party's first frame, is taken at once)
        let x = px[i] + (g.x - px[i]) * a, z = pz[i] + (g.z - pz[i]) * a, h = ph[i] + turnBetween(ph[i], g.h) * a;
        if ((g.x - px[i]) ** 2 + (g.z - pz[i]) ** 2 > 9) { x = g.x; z = g.z; h = g.h; }
        const y = heightAt(x, z), d2 = (x - cx) ** 2 + (z - cz) ** 2;
        // the body: a matrix (with a chaser's lean) and its clip
        const look = lookNumbers(i, g);
        if (look) {
          const tier = bodies.tiers[d2 < NEAR_BODY_M * NEAR_BODY_M ? 0 : 1];
          const k = tier.n++;
          q4.setFromAxisAngle(up, -h);
          const lean = leanOf(v.v);
          if (lean > 0) q4.multiply(qLean.setFromAxisAngle(ax, -lean));
          m4.compose(v3.set(x, y, z), q4, sc.setScalar(look.height));
          tier.mesh.setMatrixAt(k, m4);
          const name = clipOf(v), clip = bodies.clips[name];
          let startTime;
          if (name === 'walk') {
            stride[i] = (stride[i] + step * strideRate(v.v, look.height, bodies.walkMps)) % bodies.walkS;
            startTime = time - stride[i];
          } else startTime = -phase[i];
          setVatInstance(tier.mesh, k, { clip, startTime, rate: 1, variant: look.variant, palette: look.palette, wet: 0 });
        }
        // the cone on the grass, its rays as far as the last step found them
        if (v.cone > 0) {
          coneTone(v.mark, v.aware, tone);
          const base = coneN * PER, rays = reach[i], sh = Math.sin(h), ch = Math.cos(h);
          conePos[base * 3] = x; conePos[base * 3 + 1] = y + CONE_LIFT; conePos[base * 3 + 2] = z;
          coneCol[base * 4] = tone[0]; coneCol[base * 4 + 1] = tone[1]; coneCol[base * 4 + 2] = tone[2]; coneCol[base * 4 + 3] = tone[3];
          for (let r = 0; r < CONE_RAYS; r++) {
            // (sin and cos of the heading plus the ray's offset, by the sum rule)
            const dist = rays[r], sb = sh * RAY_COS[r] + ch * RAY_SIN[r], cb = ch * RAY_COS[r] - sh * RAY_SIN[r];
            const rx = x + sb * dist, rz = z - cb * dist, o = base + 1 + r;
            conePos[o * 3] = rx; conePos[o * 3 + 1] = heightAt(rx, rz) + CONE_LIFT; conePos[o * 3 + 2] = rz;
            coneCol[o * 4] = tone[0]; coneCol[o * 4 + 1] = tone[1]; coneCol[o * 4 + 2] = tone[2]; coneCol[o * 4 + 3] = tone[4];
          }
          coneN++;
        }
        // a mark over the head, and who has something to say
        const far = d2 > LABEL_M * LABEL_M;
        if (v.mark && !far) {
          const m = marks[i];
          m.material = markMats.get(v.mark) ?? m.material;
          m.position.set(x, y + MARK_Y * (look?.height ?? 1), z); m.visible = true; markN++;
        }
        // (while someone pitches, theirs is the only voice; on a touch screen it stands large over the controls instead)
        if (v.say && !far && (!s.corner || (s.corner.id === g.id && !captioned))) talkers.push([d2, x, y, z, v.say]);
      }
      let drawn = 0;
      if (bodies) for (const t of bodies.tiers) {
        t.mesh.count = t.n; t.mesh.visible = t.n > 0; drawn += t.n;
        if (t.n) {
          t.mesh.instanceMatrix.needsUpdate = true;
          // (setVatInstance flags the two attributes; only the drawn part is sent)
          for (const key of VAT_KEYS) { const at = t.mesh.geometry.getAttribute(key); at.clearUpdateRanges?.(); at.addUpdateRange?.(0, t.n * 4); }
          t.mesh.instanceMatrix.clearUpdateRanges?.(); t.mesh.instanceMatrix.addUpdateRange?.(0, t.n * 16);
        }
      }
      coneGeo.setDrawRange(0, coneN * (CONE_RAYS - 1) * 3);
      if (coneN) {
        posAttr.needsUpdate = true; colAttr.needsUpdate = true;
        posAttr.clearUpdateRanges?.(); posAttr.addUpdateRange?.(0, coneN * PER * 3);
        colAttr.clearUpdateRanges?.(); colAttr.addUpdateRange?.(0, coneN * PER * 4);
      }
      cones.visible = coneN > 0;
      // (the nearest three who have something to say; a bubble keeps its text while it can, so it is drawn once)
      talkers.sort((p, q) => p[0] - q[0]);
      const shown = talkers.length > bubbles.length ? talkers.slice(0, bubbles.length) : talkers;
      for (const b of bubbles) b.s.visible = false;
      const free = [...bubbles];
      const placed = [];
      for (const [, x, y, z, say] of shown) {
        let k = free.findIndex((b) => b.text === say);
        if (k < 0) k = free.findIndex((b) => !shown.some((t) => t[4] === b.text));
        if (k < 0) k = 0;
        const b = free.splice(k, 1)[0];
        if (!b) break;
        if (b.text !== say) writeBubble(b, say);
        // (a bubble near one already up goes above it, so two never sit on each other)
        let lift = 0;
        for (const [qx, qz, ql] of placed) if ((qx - x) ** 2 + (qz - z) ** 2 < 6.25) lift = Math.max(lift, ql + BUBBLE_STACK);
        placed.push([x, z, lift]);
        b.s.position.set(x, y + SAY_Y + lift, z); b.s.visible = true;
      }
      stats.drawn = drawn; stats.near = bodies?.tiers[0].n ?? 0; stats.far = bodies?.tiers[1].n ?? 0;
      stats.cones = coneN; stats.marks = markN; stats.bubbles = shown.length;
      stats.frame += (performance.now() - t0 - stats.frame) * 0.1;
    },
    hide: hideAll,
    info: () => ({ ...stats, frame: +stats.frame.toFixed(3), loaded: Boolean(bodies), failed, calls: (bodies ? bodies.tiers.filter((t) => t.mesh.visible).length : 0) + (cones.visible ? 1 : 0), serial: serialNow }),
    dispose() {
      disposed = true;
      group.removeFromParent();
      if (bodies) for (const t of bodies.tiers) { t.vat.dispose(); t.mesh.geometry.dispose(); t.mesh.dispose(); }
      coneGeo.dispose(); cones.material.dispose();
      for (const m of markMats.values()) { m.map.dispose(); m.dispose(); }
      for (const b of bubbles) { b.map.dispose(); b.s.material.dispose(); }
    },
  };
}
