import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { leafLook } from "../../src/render/leaf-look.ts";
import { createFoliagePrototype, createLeafTexture, FoliageLayer, foliageMipmaps, FOLIAGE_NEAR_LIMIT } from "../../src/render/foliage.ts";

function tile(count = 1): { group: THREE.Group; trees: THREE.InstancedMesh } {
  const group = new THREE.Group(); group.name = "tile:sample"; group.position.set(100, 2, -50);
  const trees = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), count);
  trees.name = "street-trees-0";
  for (let i = 0; i < count; i++) trees.setMatrixAt(i, new THREE.Matrix4().makeTranslation(i * 0.1, 0, 0));
  group.add(trees);
  return { group, trees };
}

describe("SF foliage", () => {
  it("shares the leaf program across light strengths but keeps pregraded leaves separate", () => {
    const live = leafLook(new THREE.MeshStandardMaterial());
    const shaded = leafLook(new THREE.MeshStandardMaterial(), { sky: 0.6, wrap: 0.3 });
    const baked = leafLook(new THREE.MeshStandardMaterial(), { olive: false });
    expect(live.customProgramCacheKey()).toBe(shaded.customProgramCacheKey());
    expect(live.customProgramCacheKey()).not.toBe(baked.customProgramCacheKey());
    live.dispose(); shaded.dispose(); baked.dispose();
  });

  it("uses leafy alpha-tested geometry with a complete mip chain and bounded geometry", () => {
    const texture = createLeafTexture();
    expect(texture.mipmaps.map(mip => mip.width)).toEqual([256, 128, 64, 32, 16, 8, 4, 2, 1]);
    const data = texture.image.data as Uint8Array;
    expect(data.some((value, index) => index % 4 === 3 && value === 0)).toBe(true);
    expect(data.some((value, index) => index % 4 === 3 && value === 255)).toBe(true);
    for (const species of [0, 1] as const) for (const far of [false, true]) {
      const model = createFoliagePrototype(species, far);
      const triangles = (model.bark.index!.count + model.leaves.index!.count) / 3;
      expect(triangles).toBeLessThan(1000);
      // The far tier is drawn up to FOLIAGE_FAR_LIMIT times (the street-tree data fills it).
      if (far) expect(triangles, "far tree triangles").toBeLessThanOrEqual(64);
      expect(model.leaves.getAttribute("uv")).toBeDefined();
      const barkColors=model.bark.getAttribute("color");
      // Wood branches form the opaque mesh; no solid green sphere fills the crown.
      for(let v=0;v<barkColors.count;v++)expect(barkColors.getX(v)).toBeGreaterThan(barkColors.getY(v));
      const top = Math.max(model.bark.boundingBox!.max.y, model.leaves.boundingBox!.max.y);
      expect(top).toBeCloseTo(species === 0 ? 6.6 : 10.5, 3);
      model.bark.dispose(); model.leaves.dispose();
    }
    const coverage = (data: Uint8Array): number => {
      let n = 0; for (let i = 3; i < data.length; i += 4) if (data[i]! >= 0.42 * 255) n++;
      return n / (data.length / 4);
    };
    const target = coverage(data);
    for (const mip of texture.mipmaps) if (mip.width >= 8) {
      expect(Math.abs(coverage((mip as THREE.CompressedTextureMipmap).data as Uint8Array) - target)).toBeLessThan(0.08);
    }
    texture.dispose();
    expect(() => foliageMipmaps(new Uint8Array(4), 3)).toThrow();
  });

  it("fills the broadleaf crown above the trunk with visible leaves in both distance tiers", () => {
    const layer = new FoliageLayer();
    try {
      for (const far of [false, true]) {
        const tier = layer.group.getObjectByName(`sf:foliage:0:${Number(far)}:leaves`) as THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
        const mesh = new THREE.Mesh(tier.geometry, tier.material);
        const texture = tier.material.map as THREE.DataTexture;
        const mip = texture.mipmaps[far ? 3 : 0] as THREE.CompressedTextureMipmap;
        const data = mip.data as Uint8Array;
        const cutoff = tier.material.alphaTest * 255;
        const opaque = (uv: THREE.Vector2): boolean => {
          const u = THREE.MathUtils.clamp(uv.x * mip.width - .5, 0, mip.width - 1);
          const v = THREE.MathUtils.clamp(uv.y * mip.height - .5, 0, mip.height - 1);
          const x = Math.floor(u), y = Math.floor(v);
          const column = (row: number): number => THREE.MathUtils.lerp(
            data[4 * (row * mip.width + x) + 3]!,
            data[4 * (row * mip.width + Math.min(x + 1, mip.width - 1)) + 3]!, u - x,
          );
          return THREE.MathUtils.lerp(column(y), column(Math.min(y + 1, mip.height - 1)), v - y) >= cutoff;
        };

        // Orthographic rays sample the inner 2.4 m diameter. Count a leaf only if
        // its interpolated texel survives the material's alpha test, even at the far mip.
        const ray = new THREE.Raycaster();
        ray.ray.direction.set(0, -1, 0);
        let foliage = 0, samples = 0;
        for (let ix = -12; ix <= 12; ix++) for (let iz = -12; iz <= 12; iz++) {
          if (ix * ix + iz * iz > 12 * 12) continue;
          samples++;
          ray.ray.origin.set(ix / 10, 12, iz / 10);
          if (ray.intersectObject(mesh, false).some(hit => hit.uv && opaque(hit.uv))) foliage++;
        }
        expect(foliage / samples, far ? "distant crown" : "nearby crown").toBeGreaterThan(.90);
      }
    } finally {
      layer.dispose();
    }
  });

  it("replaces only named street tree instances and preserves world positions", () => {
    const source = tile(); const layer = new FoliageLayer();
    layer.addTile(source.group); layer.update(100, -50);
    expect(source.trees.visible).toBe(false);
    expect(layer.info).toEqual({ near: 1, far: 0, draws: 2 });
    const bark = layer.group.getObjectByName("sf:foliage:0:0:bark") as THREE.InstancedMesh;
    const matrix = new THREE.Matrix4(); bark.getMatrixAt(0, matrix);
    expect(new THREE.Vector3().setFromMatrixPosition(matrix).toArray()).toEqual([100, 2, -50]);
    expect(bark.instanceMatrix.updateRanges).toEqual([{start:0,count:16}]);
    const leaves=layer.group.getObjectByName("sf:foliage:0:0:leaves") as THREE.InstancedMesh;
    expect((leaves.material as THREE.Material).userData.fcGpuKind).toBe("foliage-leaf");
    layer.removeTile("sample"); layer.update(100, -50);
    expect(source.trees.visible).toBe(true); expect(layer.info.near).toBe(0);
    layer.dispose();
  });

  it("raises both foliage LOD crowns without flattening the branches or changing total height", () => {
    for (const species of [0, 1] as const) for (const far of [false, true]) {
      const model = createFoliagePrototype(species, far);
      try {
        const crownFloor = species === 0 ? 4.6 : 6;
        expect(model.leaves.boundingBox!.min.y).toBeCloseTo(crownFloor, 4);
        expect(Math.max(model.bark.boundingBox!.max.y, model.leaves.boundingBox!.max.y))
          .toBeCloseTo(species === 0 ? 6.6 : 10.5, 3);
        const positions = model.bark.getAttribute("position");
        const branchHeights: number[] = [];
        for (let i = 0; i < positions.count; i++) {
          // The planted trunk stays narrow; samples outside it belong to the crown limbs.
          if (Math.hypot(positions.getX(i), positions.getZ(i)) > .5) branchHeights.push(positions.getY(i));
        }
        expect(branchHeights.length).toBeGreaterThan(0);
        expect(Math.min(...branchHeights)).toBeGreaterThanOrEqual(crownFloor - 1e-5);
        // A height clamp collapsed the entire far limb to a horizontal sheet. Both LODs
        // must retain a genuinely rising branch silhouette after raising the crown.
        expect(Math.max(...branchHeights) - Math.min(...branchHeights)).toBeGreaterThan(.05);
      } finally {
        model.bark.dispose(); model.leaves.dispose();
      }
    }
  });

  it("keeps nearest trees detailed, bounds near counts, and restores originals on disposal", () => {
    const source = tile(FOLIAGE_NEAR_LIMIT + 10); const layer = new FoliageLayer();
    layer.addTile(source.group); layer.update(100, -50);
    expect(layer.info.near).toBe(FOLIAGE_NEAR_LIMIT);
    expect(layer.info.far).toBe(10);
    expect(layer.info.draws).toBeLessThanOrEqual(8);
    layer.update(1000, -50); expect(layer.info.near).toBe(0);
    layer.update(2000, -50); expect(layer.info.far).toBe(0);
    const leaf = layer.group.getObjectByName("sf:foliage:0:0:leaves") as THREE.InstancedMesh;
    const shader = { uniforms: {}, vertexShader: "#include <begin_vertex>", fragmentShader: "" };
    (leaf.material as THREE.Material).onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(shader.vertexShader).toContain("instanceMatrix[3]");
    expect(shader.uniforms).toHaveProperty("fcFoliageTime");
    expect(shader.uniforms).toHaveProperty("fcFogParams");
    layer.dispose(); expect(source.trees.visible).toBe(true);
    expect(layer.info).toEqual({ near: 0, far: 0, draws: 0 });
    expect(layer.group.children).toHaveLength(0);
  });
});
