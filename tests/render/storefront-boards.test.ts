// Name boards (src/render/storefront-lettering.ts): each named shop gets a painted board with a face,
// a top, a bottom and two ends in its page's one draw; the name is painted exactly as the data has it;
// the board shares the shop windows' program (storefront-room.ts) and its lamp only lights it after dusk.
import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { setGpuMaterialsEnabled } from "../../src/render/node-materials.ts";
import { BOARD, BOARD_LAMP, FRAME_SHADE, signAnisotropy, storefrontLettering } from "../../src/render/storefront-lettering.ts";
import { patchStorefront } from "../../src/render/storefront-room.ts";
import { StorefrontCell, type StorefrontRecord } from "../../src/render/storefront-signs.ts";

function stubCanvas(): string[] {
  const painted: string[] = [];
  const noop = (): void => {};
  const ctx = {
    fillText: (text: string) => { painted.push(text); },
    fillRect: noop, strokeRect: noop, clearRect: noop, save: noop, restore: noop, translate: noop, clip: noop,
    rect: noop, beginPath: noop, ellipse: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop, stroke: noop,
    arc: noop, quadraticCurveTo: noop, drawImage: noop, createRadialGradient: () => ({ addColorStop: noop }),
  };
  vi.stubGlobal("document", { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });
  return painted;
}

const shops: StorefrontRecord[] = [
  { id: "sf-a", x: 0, z: 0, heading: 0, category: "cafe", name: "Café Ünïcode & Sons" },
  { id: "sf-b", x: 12, z: 3, heading: Math.PI / 2, category: "bar", name: "Bar Darling" },
  { id: "sf-c", x: -7, z: 9, heading: 4.1, category: "retail" },
];

afterEach(() => {
  setGpuMaterialsEnabled(false);
  vi.unstubAllGlobals();
  THREE.Texture.DEFAULT_ANISOTROPY = 1;
});

describe("storefront name boards", () => {
  it("paints every name verbatim, once as paint and once as the lit edge of raised letters at most", () => {
    const painted = stubCanvas();
    const [page] = storefrontLettering(shops, () => 0);
    expect(page!.userData.signs).toBe(2);
    for (const s of shops.filter((s) => s.name)) {
      const n = painted.filter((t) => t === s.name).length;
      expect(n === 1 || n === 2, s.name).toBe(true);
    }
    expect(painted.every((t) => shops.some((s) => s.name === t))).toBe(true);
  });

  it("builds a face, top, bottom and two ends per board, each wound toward its own normal", () => {
    stubCanvas();
    const [page] = storefrontLettering(shops, () => 2);
    const g = page!.geometry;
    const pos = g.getAttribute("position"), nor = g.getAttribute("normal"), uv = g.getAttribute("uv"), idx = g.index!;
    expect(pos.count).toBe(2 * 5 * 4);
    expect(idx.count).toBe(2 * 5 * 6);
    const v = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i);
    for (let t = 0; t < idx.count; t += 3) {
      const [a, b, c] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
      const face = new THREE.Vector3().crossVectors(v(b).sub(v(a)), v(c).sub(v(a)));
      expect(face.dot(new THREE.Vector3().fromBufferAttribute(nor, a))).toBeGreaterThan(0);
    }
    // The first board faces north (heading 0): face, top, bottom, then the end on the viewer's
    // left (east) and on the right (west).
    const n = (q: number) => [0, 1, 2].map((k) => Math.round(nor.getComponent(q * 4, k) * 1e6) / 1e6 + 0);
    expect([0, 1, 2, 3, 4].map(n)).toEqual([[0, 0, -1], [0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0]]);
    const ys = Array.from({ length: 20 }, (_, i) => pos.getY(i));
    expect(Math.min(...ys)).toBeCloseTo(2 + BOARD.centre - BOARD.halfHeight, 5);
    expect(Math.max(...ys)).toBeCloseTo(2 + BOARD.centre + BOARD.halfHeight, 5);
    // The face stands proud of the glass by BOARD.proud; the board goes back BOARD.depth.
    const zs = Array.from({ length: 20 }, (_, i) => pos.getZ(i));
    expect(Math.min(...zs)).toBeCloseTo(-BOARD.proud, 5);
    expect(Math.max(...zs)).toBeCloseTo(BOARD.depth - BOARD.proud, 5);
    // Edges read one paint texel (no letters or gradient smeared across them).
    for (let q = 1; q < 5; q++) for (let k = 1; k < 4; k++) {
      expect(uv.getX(q * 4 + k)).toBe(uv.getX(q * 4));
      expect(uv.getY(q * 4 + k)).toBe(uv.getY(q * 4));
    }
  });

  it("shares the shop windows' program, lights only after dusk and follows the level's anisotropy", () => {
    stubCanvas();
    THREE.Texture.DEFAULT_ANISOTROPY = 16;
    const [page] = storefrontLettering(shops, () => 0);
    const m = page!.material;
    expect(m.onBeforeCompile).toBe(patchStorefront);
    expect(m.customProgramCacheKey()).toBe(patchStorefront.toString());
    expect(m.emissive.equals(BOARD_LAMP)).toBe(true);
    expect(BOARD_LAMP.r + BOARD_LAMP.g + BOARD_LAMP.b).toBeGreaterThan(0);
    expect(m.map!.anisotropy).toBe(16);
    THREE.Texture.DEFAULT_ANISOTROPY = 1;
    expect(signAnisotropy(new THREE.Texture()).anisotropy).toBe(4);

    const shader = {
      uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    } as THREE.WebGLProgramParametersWithUniforms;
    patchStorefront(shader);
    const f = shader.fragmentShader;
    const board = f.slice(f.indexOf("if (emissive.r + emissive.g + emissive.b > 0.)"), f.indexOf("} else {"));
    expect(board).toContain("#include <map_fragment>");
    expect(board).toContain("smoothstep(.3, 1., fcNight)");
    expect(f.match(/#include <map_fragment>/g)!.length).toBe(1);
    // fcNight is the only uniform the patch declares; the board reads the material's own emissive.
    const added = f.split("\n").filter((l) => /^\s*uniform /.test(l) && !THREE.ShaderLib.standard.fragmentShader.includes(l.trim()));
    expect(added.map((l) => l.trim())).toEqual(["uniform float fcNight;"]);
    expect(f).toContain("totalEmissiveRadiance += pane");
  });

  it("keeps the plain material, unlit, on the node renderer", () => {
    stubCanvas();
    setGpuMaterialsEnabled(true);
    const [page] = storefrontLettering(shops, () => 0);
    expect(page!.material.onBeforeCompile).toBe(THREE.Material.prototype.onBeforeCompile);
    expect(page!.material.emissive.getHex()).toBe(0);
  });

  it("counts named boards per cell from the pages, not from their vertices", () => {
    stubCanvas();
    const cell = new StorefrontCell(shops, () => 0);
    expect(cell.signs).toBe(3);
    expect(cell.namedSigns).toBe(2);
    cell.dispose();
  });

  it("shades only the frame's head under the board and its threshold", () => {
    for (const [top, height, tint] of FRAME_SHADE) {
      expect(top + height <= 10 || top >= 184, String(top)).toBe(true);
      expect(top + height).toBeLessThanOrEqual(192);
      expect(tint).toMatch(/^#000000[0-9a-f]{2}$/);
    }
  });
});
