// Shadow proxies (air-perf 2, 2026-12-01): one sun-shadow draw for a model part instead of one per material.
//
// A glTF mesh with several materials loads as a group of "primitives" (building_1 .. building_38 under
// building), one draw each. In the sun's shadow pass every primitive draws the same depth-only material,
// so they differ only in geometry. Here, the first time such a group draws in a shadow pass:
//   - its primitives that cast a plain shadow (no alpha test, alpha map, displacement or clipping) are
//     merged, positions only, in the group's own space, into one shadow proxy per shadow side;
//   - the proxy is a child of the group (it moves with it: a car's body, a door) and draws only in shadow
//     passes; the primitives stop casting (castShadow false) while the proxy stands for them.
// The primitives of one glTF mesh share one node, so they never move apart. If a primitive is hidden or
// its material swapped, the proxy is dropped and the primitives cast again. The Ferry Building drew 62
// shadow draws and the player's cab 61; each is now a few. Proxies are built a few per frame (a vertex
// budget) and shared between clones of one model. Off with ?quality=cinema, ?trailer=, ?shadowProxy=0.
import * as T from 'three';

const MIN_PRIMS = 3;
const FRAME_VERTICES = 60000;
const SHADOW_SIDE = { [T.FrontSide]: T.BackSide, [T.BackSide]: T.FrontSide, [T.DoubleSide]: T.DoubleSide };

/** True for a primitive of a split glTF mesh under `group` (name `<group>_<n>`). Pure, for the spec. */
export function isPrimitiveName(group, child) {
  return Boolean(group && child && group.name && child.name.length > group.name.length + 1 &&
    child.name.startsWith(group.name + '_') && /^\d+$/.test(child.name.slice(group.name.length + 1)));
}

/** True when a material's shadow is the plain depth of its triangles (the proxy can stand for it). */
export function plainShadow(material) {
  if (!material || Array.isArray(material) || !material.visible) return false;
  if (material.alphaTest > 0 || material.alphaToCoverage || material.alphaMap) return false;
  if (material.displacementMap && material.displacementScale !== 0) return false;
  if (Array.isArray(material.clippingPlanes) && material.clippingPlanes.length) return false;
  return true;
}

/** The depth pass's face side for a material (three's WebGLShadowMap, PCF). */
export function shadowSideOf(material) {
  return material.shadowSide ?? SHADOW_SIDE[material.side];
}

export function installShadowProxies({ renderer, enabled = true }) {
  const stats = { on: false, groups: 0, proxies: 0, prims: 0, dropped: 0, sharedGeometry: 0, pending: 0 };
  if (!enabled || !renderer?.shadowMap?.enabled) return stats;
  const shadowCams = new WeakSet();
  const seen = new WeakSet(); // groups looked at
  const covered = new WeakMap(); // primitive -> record
  const queue = [];
  const geometryCache = new Map(); // key -> BufferGeometry (clones of one model share it)
  const proxyMaterials = new Map(); // side -> material

  const sm = renderer.shadowMap;
  const smRender = sm.render;
  sm.render = function (lights, scene, camera) {
    for (const l of lights) if (l?.shadow?.camera) shadowCams.add(l.shadow.camera);
    return smRender.call(this, lights, scene, camera);
  };

  function proxyMaterial(side) {
    if (!proxyMaterials.has(side)) {
      // (only its side matters: the shadow pass draws it with three's depth material; colorWrite off in case)
      proxyMaterials.set(side, new T.MeshBasicMaterial({ name: 'air-shadow-proxy', side: T.FrontSide, shadowSide: side, colorWrite: false }));
    }
    return proxyMaterials.get(side);
  }

  function eligible(group, o) {
    return o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !o.isBatchedMesh && o.visible && o.castShadow &&
      !o.morphTargetInfluences && !o.customDepthMaterial && !o.children.length && isPrimitiveName(group, o) &&
      o.geometry?.attributes?.position && !o.geometry.groups.length && plainShadow(o.material);
  }

  function build(group) {
    const prims = group.children.filter((o) => eligible(group, o));
    if (prims.length < MIN_PRIMS) return 0;
    const bySide = new Map();
    for (const o of prims) { const s = shadowSideOf(o.material); if (!bySide.has(s)) bySide.set(s, []); bySide.get(s).push(o); }
    const proxies = [];
    let vertices = 0;
    for (const [side, list] of bySide) {
      if (list.length < 2) continue;
      for (const o of list) o.updateMatrix();
      const key = side + '|' + list.map((o) => o.geometry.uuid + ':' + o.matrix.elements.join(',')).join(';');
      let geometry = geometryCache.get(key);
      if (geometry) stats.sharedGeometry++;
      else {
        let count = 0;
        for (const o of list) count += o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count;
        // non-indexed, positions only: the depth pass reads nothing else
        const pos = new Float32Array(count * 3), v = new T.Vector3();
        let at = 0;
        for (const o of list) {
          const p = o.geometry.attributes.position, idx = o.geometry.index;
          const ident = o.matrix.equals(IDENTITY);
          const n = idx ? idx.count : p.count;
          for (let i = 0; i < n; i++) {
            v.fromBufferAttribute(p, idx ? idx.getX(i) : i);
            if (!ident) v.applyMatrix4(o.matrix);
            pos[at++] = v.x; pos[at++] = v.y; pos[at++] = v.z;
          }
        }
        geometry = new T.BufferGeometry();
        geometry.setAttribute('position', new T.BufferAttribute(pos, 3));
        geometry.computeBoundingSphere();
        geometryCache.set(key, geometry);
        vertices += count;
      }
      const proxy = new T.Mesh(geometry, proxyMaterial(side));
      proxy.name = group.name + ':shadow';
      proxy.castShadow = true; proxy.receiveShadow = false;
      proxy.matrixAutoUpdate = false;
      proxy.userData.airShadowProxy = true;
      group.add(proxy);
      proxies.push({ proxy, list, materials: list.map((o) => o.material) });
      for (const o of list) { o.castShadow = false; covered.set(o, true); }
      stats.proxies++; stats.prims += list.length;
    }
    if (proxies.length) {
      stats.groups++;
      for (const rec of proxies) proxyRecords.set(rec.proxy, rec);
    }
    return vertices || 1;
  }
  const proxyRecords = new WeakMap(); // proxy -> { list, materials }

  const later = []; // scene changes wait for the frame callback (never while three walks the scene)
  function drop(proxy, rec) {
    proxyRecords.delete(proxy);
    for (const o of rec.list) { covered.delete(o); o.castShadow = true; }
    later.push(() => proxy.removeFromParent());
    stats.dropped++;
  }

  const direct = renderer.renderBufferDirect;
  renderer.renderBufferDirect = function (cam, sc, geometry, material, object, group) {
    const shadow = sc === null && shadowCams.has(cam);
    if (object.userData.airShadowProxy) {
      if (!shadow) return; // a proxy draws only in the shadow pass
      const rec = proxyRecords.get(object);
      if (!rec) {
        // a copy made by clone(true) after the proxy was built: its primitives were copied with castShadow off.
        // Undo it on the copy and let the copy get its own proxy (sharing the geometry).
        later.push(() => {
          const p = object.parent;
          object.removeFromParent();
          if (p) { for (const o of p.children) if (isPrimitiveName(p, o)) o.castShadow = true; seen.delete(p); }
        });
        object.userData.airShadowProxy = 'stray';
        return;
      }
      for (let i = 0; i < rec.list.length; i++) {
        const o = rec.list[i];
        if (!o.visible || o.material !== rec.materials[i] || o.parent !== object.parent) { drop(object, rec); return; }
      }
    } else if (shadow) {
      if (covered.has(object)) { object.castShadow = false; return; } // (cast again by a later setShadows: the proxy stands for it)
      const p = object.parent;
      if (p && !p.isScene && !seen.has(p) && isPrimitiveName(p, object)) { seen.add(p); queue.push(p); }
    }
    return direct.call(this, cam, sc, geometry, material, object, group);
  };

  function frame() {
    requestAnimationFrame(frame);
    while (later.length) later.shift()();
    let budget = FRAME_VERTICES;
    while (queue.length && budget > 0) {
      const g = queue.shift();
      if (!g.parent) continue;
      try { budget -= build(g); } catch { /* leave it as it was */ }
    }
    stats.pending = queue.length;
  }
  stats.on = true;
  requestAnimationFrame(frame);
  return stats;
}

const IDENTITY = new T.Matrix4();
