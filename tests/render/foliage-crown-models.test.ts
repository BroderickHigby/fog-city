import { readFileSync } from "node:fs";
import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { FoliageLayer, FOLIAGE_HERO_LIMIT, FOLIAGE_NEAR_LIMIT } from "../../src/render/foliage.ts";
import { BROADLEAF_HABITS, CROWN_CLEAR_M, CROWN_CLEAR_RADIUS_M, CROWN_WIDTH_M, streetCrownV2 } from "../../src/render/foliage-crowns.ts";
// @ts-expect-error The waterfront build is plain JavaScript with no declaration file.
import { readTreeGlb, TREE_HEIGHTS, TREE_MODELS } from "../../waterfront/street-canopy/tree-crowns.js";

const read = (name: string) => {
  const file = readFileSync(new URL(`../../public/models/vegetation/${name}.glb`, import.meta.url));
  return readTreeGlb(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
};
const triangles = (tree: { bark: THREE.BufferGeometry; leaves: THREE.BufferGeometry }) => (tree.bark.index!.count + tree.leaves.index!.count) / 3;
const width = (tree: { leaves: THREE.BufferGeometry }) => { const b = tree.leaves.boundingBox!; return Math.max(b.max.x - b.min.x, b.max.z - b.min.z); };

describe("street tree models", () => {
  const names = [...new Set(Object.values(TREE_MODELS).flat())] as string[];
  it("keeps every distance version inside its budget, height, width and road clearance", () => {
    expect(names).toHaveLength(7);
    for (const name of names) {
      const top = name.startsWith("conifer") ? 10.5 : 6.6;
      const [hero, near, far] = [read(name), read(name + "_lod1"), read(name + "_lod2")];
      expect(triangles(hero), name).toBeLessThanOrEqual(30000);
      expect(triangles(near), name + " near").toBeLessThanOrEqual(3000);
      expect(triangles(far), name + " far").toBeLessThanOrEqual(400);
      for (const tree of [hero, near, far]) {
        expect(Math.max(tree.leaves.boundingBox!.max.y, tree.bark.boundingBox!.max.y), name).toBeCloseTo(top, 2);
        expect(tree.bark.boundingBox!.min.y, name).toBeGreaterThanOrEqual(-0.1);
        expect(Math.abs(width(tree) - width(hero)) / width(hero), name + " width").toBeLessThan(0.03);
        // No leaf under 4.3 m from 1.6 m radius outward (the carriageway side of a street tree).
        const p = tree.leaves.getAttribute("position");
        for (let i = 0; i < p.count; i++) if (Math.hypot(p.getX(i), p.getZ(i)) > 1.6) expect(p.getY(i), name + " clearance").toBeGreaterThanOrEqual(4.299);
        const bark = tree.bark.getAttribute("color");
        for (let i = 0; i < bark.count; i += 7) expect(bark.getX(i)).toBeGreaterThan(bark.getY(i));
      }
      expect(hero.extras.crownDiameter).toBeGreaterThan(2);
      // The light files come first and give the species its pictures and its width; the full ones only add their shape.
      for (const tree of [near, far]) expect(tree.images, name).toEqual(hero.images);
      expect(near.extras.crownDiameter).toBe(hero.extras.crownDiameter);
    }
  });

  it("keeps the generated crowns (shown before the models load, and if a model fails) on the same road clearance and width", () => {
    for (const habit of BROADLEAF_HABITS) {
      const near = streetCrownV2(habit, false), far = streetCrownV2(habit, true);
      expect(triangles(near), habit + " near").toBeLessThanOrEqual(1600);
      expect(triangles(far), habit + " far").toBeLessThanOrEqual(64);
      for (const tree of [near, far]) {
        expect(Math.max(tree.leaves.boundingBox!.max.y, tree.bark.boundingBox!.max.y), habit).toBeCloseTo(6.6, 3);
        expect(tree.bark.boundingBox!.min.y, habit).toBeGreaterThanOrEqual(-0.1001);
        expect(width(tree), habit + " width").toBeCloseTo(CROWN_WIDTH_M[habit], 2);
        // No leaf corner under 4.3 m from 1.5 m radius outward, the same line as the tree files.
        const p = tree.leaves.getAttribute("position"), n = tree.leaves.getAttribute("normal");
        for (let i = 0; i < p.count; i++) {
          if (Math.hypot(p.getX(i), p.getZ(i)) > CROWN_CLEAR_RADIUS_M) expect(p.getY(i), habit + " clearance").toBeGreaterThanOrEqual(CROWN_CLEAR_M);
          expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i)), habit + " normal").toBeCloseTo(1, 3);
        }
        const bark = tree.bark.getAttribute("color");
        for (let i = 0; i < bark.count; i += 7) expect(bark.getX(i)).toBeGreaterThan(bark.getY(i));
      }
    }
  });

  it("draws variants by tree height, with a hero level that alone casts shade", () => {
    const layer = new FoliageLayer(false);
    const variants = (TREE_MODELS[0] as string[]).map(name => {
      const [hero, near, far] = [read(name), read(name + "_lod1"), read(name + "_lod2")];
      return { hero, near, far, heights: TREE_HEIGHTS[name as keyof typeof TREE_HEIGHTS] as [number, number] };
    });
    layer.setCrowns(0, { variants, frontAndBackFaces: true, castShadow: true });
    const meshes = layer.group.children.filter(child => child.name.startsWith("sf:foliage:0")) as THREE.InstancedMesh[];
    expect(meshes).toHaveLength(variants.length * 3 * 2);
    expect(meshes.map(mesh => mesh.name)).toContain("sf:foliage:0:0:bark");
    expect(meshes.map(mesh => mesh.name)).toContain("sf:foliage:0.3:2:leaves");
    for (const mesh of meshes) {
      const level = Number(mesh.name.split(":")[3]);
      expect(mesh.castShadow, mesh.name).toBe(level === 2);
      expect(mesh.instanceMatrix.count).toBe(level === 2 ? FOLIAGE_HERO_LIMIT : level === 0 ? FOLIAGE_NEAR_LIMIT : mesh.instanceMatrix.count);
    }
    // An 18 m tree and a 5 m tree at the camera: the sapling form (variant 3) may hold only the short one.
    const placements = [];
    for (let i = 0; i < 40; i++) placements.push({ x: i * 1.5, y: 0, z: 3, heading: 0, scale: (i % 2 ? 18 : 5) / 6.6, species: 0 as const, tint: new THREE.Color(1, 1, 1) });
    layer.setPlacements("t", placements);
    layer.update(0, 0);
    const scaleOf = (mesh: THREE.InstancedMesh, i: number) => { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); return m.elements[5]!; };
    let young = 0;
    for (const mesh of meshes) for (let i = 0; i < mesh.count; i++) {
      const height = scaleOf(mesh, i) * 6.6, variant = mesh.name.split(":")[2] === "0.3";
      if (variant) { young++; expect(height).toBeLessThanOrEqual(7.01); }
      if (mesh.name.split(":")[2] === "0.2") expect(height).toBeLessThanOrEqual(12.01);
    }
    expect(young).toBeGreaterThan(0);
    layer.dispose();
  });
});
