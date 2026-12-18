import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { fcUniforms } from "../../src/render/materials.ts";
import { setGpuMaterialsEnabled } from "../../src/render/node-materials.ts";
import { shopWindows } from "../../src/render/storefront-lettering.ts";

describe("shop window interiors", () => {
  it("packs each display type in the same shared draw, leaving the wall and frame rows free", () => {
    const noop = () => {};
    const layers: [number, number, string][] = [];
    const ctx = {
      globalCompositeOperation: "source-over",
      drawImage(_source: unknown, _x: number, y: number, _w: number, h: number, _dx: number, dy: number) {
        layers.push([y/h, dy/h, this.globalCompositeOperation]);
      },
      save: noop, restore: noop, translate: noop, clip: noop, rect: noop, beginPath: noop, ellipse: noop,
      moveTo: noop, lineTo: noop, closePath: noop, fill: noop, fillRect: noop, clearRect: noop,
      createRadialGradient: () => ({addColorStop: noop}),
    };
    vi.stubGlobal("document", { createElement: () => ({getContext: () => ctx}) });
    try {
      const shops = ["retail", "cafe", "clothing", "grocery"].map((category, i) => ({
        category, x: 8*i, z: 0, id: String(i), heading: Math.PI*i/2, name: "Test",
      }));
      const mesh = shopWindows(shops, () => 0)!;
      const next = shopWindows(shops.slice(1), () => 0)!;
      expect(mesh.material).toBe(next.material);
      expect(mesh.geometry.index!.count).toBe(6 * shops.length);
      const uv = mesh.geometry.getAttribute("uv");
      for (let i=0; i<uv.count; i++) {
        const row = Math.floor((1-uv.getY(i))*12);
        expect(Math.floor(row/2)).toBe(Math.floor(i/4));
      }
      const shader = {
        uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
        fragmentShader: THREE.ShaderLib.standard.fragmentShader,
      } as THREE.WebGLProgramParametersWithUniforms;
      const material = mesh.material as THREE.MeshStandardMaterial;
      material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
      expect(shader.uniforms.fcNight).toBe(fcUniforms.fcNight);
      expect(shader.uniforms.fcFogParams).toBe(fcUniforms.fcFogParams);
      expect(shader.vertexShader).toContain("vShopEye =");
      expect(shader.fragmentShader).toContain("vec4 shopLayer(");
      expect(shader.fragmentShader).toContain("totalEmissiveRadiance += pane");
      expect(layers).toEqual([]);

      // The node renderer sees only the map. Every display needs a complete
      // backing, including when switching backends after a failed GPU prewarm.
      setGpuMaterialsEnabled(true);
      const flat = shopWindows(shops, () => 0)!;
      expect(flat.material).not.toBe(material);
      expect((flat.material as THREE.Material).onBeforeCompile).toBe(THREE.Material.prototype.onBeforeCompile);
      expect(layers).toEqual([9,9,8,8,9,9,9,9].flatMap((wall, row) => [
        [wall, row, "destination-over"], [10 + row%2, row, "source-over"],
      ]));
      setGpuMaterialsEnabled(false);
      const restored = shopWindows(shops, () => 0)!;
      expect(restored.material).toBe(material);
      restored.geometry.dispose();
      flat.geometry.dispose();
      mesh.geometry.dispose();
      next.geometry.dispose();
    } finally {
      setGpuMaterialsEnabled(false);
      vi.unstubAllGlobals();
    }
  });
});
