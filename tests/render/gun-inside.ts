// Which parts of the gun lie inside the body that holds it, and how deep: on the skin as it is drawn.
import * as THREE from "three";

/** Points on the gun's surface, a centimetre or so apart (gun space), with the name of the part. */
export function gunPoints(guns: any, apart = .012): { p: THREE.Vector3; part: string; mesh: THREE.Object3D }[] {
  const out: { p: THREE.Vector3; part: string; mesh: THREE.Object3D }[] = [], seen = new Set<string>(), v = [0, 1, 2].map(() => new THREE.Vector3());
  guns.group.updateMatrixWorld(true);
  const inverse = new THREE.Matrix4().copy(guns.group.matrixWorld).invert(), toGun = new THREE.Matrix4(), g = new THREE.Vector3();
  guns.group.children.find((c: THREE.Object3D) => c.name === "uprising:ray").traverse((o: THREE.Object3D) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    toGun.multiplyMatrices(inverse, mesh.matrixWorld);
    const at = mesh.geometry.getAttribute("position"), index = mesh.geometry.index;
    for (let i = 0; i < (index ?? at).count; i += 3) {
      v.forEach((x, k) => x.fromBufferAttribute(at, index ? index.getX(i + k) : i + k));
      const n = Math.max(1, Math.ceil(Math.max(v[0]!.distanceTo(v[1]!), v[1]!.distanceTo(v[2]!), v[2]!.distanceTo(v[0]!)) / (apart * 1.15)));
      for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) {
        const p = new THREE.Vector3().addScaledVector(v[0]!, a / n).addScaledVector(v[1]!, b / n).addScaledVector(v[2]!, (n - a - b) / n);
        g.copy(p).applyMatrix4(toGun);
        const key = [...g.toArray().map((x) => Math.round(x / apart))].join();
        if (seen.has(key)) continue;
        seen.add(key);
        const part = g.y < .03 && g.z > -.045 && g.z < .06 ? "grip" : /^cell/.test(mesh.name) || /^cell/.test(mesh.parent?.name ?? "") ? "drum" : g.z > .06 ? "stock" : "body";
        out.push({ p, part, mesh });
      }
    }
  });
  return out;
}

/** The skin and the clothes as drawn now: nine numbers a triangle (world), and the bone that moves each. */
function skinOf(root: THREE.Object3D): { t: Float64Array; bones: string[] } {
  const tris: number[] = [], bones: string[] = [], v = new THREE.Vector3();
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible) return;
    mesh.skeleton.update();
    const n = mesh.geometry.getAttribute("position").count, at = new Float64Array(n * 3), si = mesh.geometry.getAttribute("skinIndex"), sw = mesh.geometry.getAttribute("skinWeight"), own: string[] = [];
    for (let i = 0; i < n; i++) {
      mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).toArray(at, i * 3);
      let k = 0; for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, k)) k = j;
      own.push(mesh.skeleton.bones[si.getComponent(i, k)]!.name);
    }
    const index = mesh.geometry.index!;
    for (let i = 0; i < index.count; i += 3) {
      for (let k = 0; k < 3; k++) { const j = index.getX(i + k) * 3; tris.push(at[j]!, at[j + 1]!, at[j + 2]!); }
      bones.push(own[index.getX(i)]!);
    }
  });
  return { t: Float64Array.from(tris), bones };
}

/** The stock's end: how far it is from the body (m), and the bone of the skin that it is nearest to. */
export function stockGap(guns: any, root: THREE.Object3D, points: ReturnType<typeof gunPoints>): { gap: number; bone: string } {
  guns.group.updateMatrixWorld(true);
  const { t, bones } = skinOf(root), inverse = new THREE.Matrix4().copy(guns.group.matrixWorld).invert(), g = new THREE.Vector3(), T = new THREE.Triangle(), near = new THREE.Vector3();
  const all = points.map(({ p, mesh }) => p.clone().applyMatrix4(mesh.matrixWorld)), back = all.map((w) => g.copy(w).applyMatrix4(inverse).z), end = Math.max(...back);
  let gap = Infinity, bone = "";
  all.forEach((w, n) => {
    if (back[n]! < end - .012) return;
    for (let i = 0; i < t.length; i += 9) { T.a.fromArray(t, i); T.b.fromArray(t, i + 3); T.c.fromArray(t, i + 6); const d = T.closestPointToPoint(w, near).distanceTo(w); if (d < gap) { gap = d; bone = bones[i / 9]!; } }
  });
  return { gap, bone };
}

/** The parts of the gun that lie in the body, by what they lie in: the deepest, in metres. */
export function gunInside(guns: any, root: THREE.Object3D, points: ReturnType<typeof gunPoints>): Map<string, number> {
  guns.group.updateMatrixWorld(true);
  const { t, bones } = skinOf(root), world = points.map(({ p, mesh }) => p.clone().applyMatrix4(mesh.matrixWorld));
  const found = new Map<string, number>(), T = new THREE.Triangle(), near = new THREE.Vector3();
  // (most of the gun is out in front of all of him)
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < t.length; i++) { const k = i % 3; low[k] = Math.min(low[k]!, t[i]!); high[k] = Math.max(high[k]!, t[i]!); }
  world.forEach((w, n) => {
    if (w.toArray().some((x, k) => x < low[k]! || x > high[k]!)) return;
    // (how often the skin winds round the point: 1 inside, 0 outside, also where a sleeve or a collar is open)
    let turns = 0, best = Infinity, bone = "";
    for (let i = 0, k = 0; i < t.length; i += 9, k++) {
      const ax = t[i]! - w.x, ay = t[i + 1]! - w.y, az = t[i + 2]! - w.z, bx = t[i + 3]! - w.x, by = t[i + 4]! - w.y, bz = t[i + 5]! - w.z, cx = t[i + 6]! - w.x, cy = t[i + 7]! - w.y, cz = t[i + 8]! - w.z;
      const a = Math.sqrt(ax * ax + ay * ay + az * az), b = Math.sqrt(bx * bx + by * by + bz * bz), c = Math.sqrt(cx * cx + cy * cy + cz * cz);
      turns += Math.atan2(ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx), a * b * c + (ax * bx + ay * by + az * bz) * c + (bx * cx + by * cy + bz * cz) * a + (cx * ax + cy * ay + cz * az) * b);
      if (a < best + .1) { T.a.fromArray(t, i); T.b.fromArray(t, i + 3); T.c.fromArray(t, i + 6); const d = T.closestPointToPoint(w, near).distanceTo(w); if (d < best) { best = d; bone = bones[k]!; } }
    }
    if (Math.abs(turns / (2 * Math.PI)) < .5) return;
    const where = /Hand|Finger|Thumb/.test(bone) ? "hand" : /arm|Forearm/i.test(bone) ? "arm" : /Head|Neck|Eye|Jaw/i.test(bone) ? "head" : "body";
    const key = `${points[n]!.part} in the ${/Bip01.L/.test(bone) ? "left " : /Bip01.R/.test(bone) ? "right " : ""}${where}`;
    found.set(key, Math.max(found.get(key) ?? 0, best));
  });
  return found;
}
