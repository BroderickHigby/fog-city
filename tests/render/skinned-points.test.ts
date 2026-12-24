import { readFileSync } from "node:fs";
import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CROWD_FILES } from "../../src/render/crowd-humans.ts";
import { PlayerBodies, PLAYER_BODY_FILE } from "../../src/render/player-body.ts";
import { installFastSkinnedSphere, posePoints, skinPoints } from "../../src/render/skinned-points.ts";

const bytes = async (path: string): Promise<Uint8Array> => new Uint8Array(readFileSync(new URL(`../../public/${path}`, import.meta.url)));
beforeEach(() => {
  vi.stubGlobal("self", globalThis);
  vi.spyOn(THREE.TextureLoader.prototype, "load").mockImplementation((_url, loaded) => {
    const texture = new THREE.Texture<HTMLImageElement>();
    queueMicrotask(() => loaded?.(texture));
    return texture;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const skins = (root: THREE.Object3D): THREE.SkinnedMesh[] => {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse(o => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) out.push(o as THREE.SkinnedMesh); });
  return out;
};
/** A running body, far from the origin as bodies in the city are. */
async function runner(file: string): Promise<{ root: THREE.Object3D; bodies: PlayerBodies }> {
  const bodies = await PlayerBodies.load(bytes, false, file);
  for (let i = 0; i < 9; i++) { bodies.begin(); bodies.add("p", -4210.4, 31.2, 2875.9, 1.1, 3.4, 1 / 30); bodies.end(); }
  const root = bodies.rootOf("p")!;
  root.updateMatrixWorld(true);
  return { root, bodies };
}

it.each([PLAYER_BODY_FILE, CROWD_FILES[0]!])("%s: poses vertices where three does, in the mesh's space and in the world", async file => {
  const { root, bodies } = await runner(file);
  try {
    const v = new THREE.Vector3(), got = new THREE.Vector3();
    for (const mesh of skins(root)) {
      // (one vertex at a time keeps the order; the shared ones have a test of their own)
      for (let i = 0; i < mesh.geometry.getAttribute("position").count; i += 97) for (const world of [false, true]) {
        mesh.getVertexPosition(i, v);
        if (world) v.applyMatrix4(mesh.matrixWorld);
        const out = posePoints(mesh, skinPoints(mesh.geometry, [i]), new Float64Array(3), world);
        expect(got.set(out[0]!, out[1]!, out[2]!).distanceTo(v), `${mesh.name} ${i}`).toBeLessThan(1e-6);
      }
    }
  } finally { bodies.dispose(); }
}, 60_000);

it("keeps vertices that share a place and a skin once", () => {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([1, 2, 3, 1, 2, 3, 1, 2, 3], 3));
  g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute([4, 0, 0, 0, 4, 7, 0, 0, 5, 0, 0, 0], 4));
  g.setAttribute("skinWeight", new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
  const points = skinPoints(g, [0, 1, 2]);
  expect(points.count).toBe(2);
  expect([...points.used].sort()).toEqual([4, 5]);
});

it("measures the same bounding sphere as three", async () => {
  const proto = THREE.SkinnedMesh.prototype, slow = proto.computeBoundingSphere;
  const { root, bodies } = await runner(CROWD_FILES[0]!);
  try {
    installFastSkinnedSphere();
    for (const mesh of skins(root)) {
      mesh.boundingSphere = null!; slow.call(mesh);
      const want = mesh.boundingSphere!;
      mesh.boundingSphere = null!; mesh.computeBoundingSphere();
      expect(mesh.boundingSphere!.center.distanceTo(want.center)).toBeLessThan(1e-6);
      expect(Math.abs(mesh.boundingSphere!.radius - want.radius)).toBeLessThan(1e-6);
    }
  } finally { proto.computeBoundingSphere = slow; bodies.dispose(); }
}, 60_000);
