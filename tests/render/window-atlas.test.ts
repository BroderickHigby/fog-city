import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";
import { createSharedMaterials } from "../../src/render/materials.ts";
import { WINDOW_ATLAS_ANCHORS, loadWindowAtlas, patchWindowAtlasShader } from "../../src/render/window-atlas.ts";

/** The real building fragment shader, as materials.ts builds it before the window atlas touches it. */
function buildingFragment(): string {
  const shared = createSharedMaterials();
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    defines: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  shared.building.onBeforeCompile(shader as never, null as never);
  return shader.fragmentShader;
}

describe("window atlas shader edit", () => {
  const source = buildingFragment();

  it("finds every anchor line exactly once in the real building shader", () => {
    for (const [name, anchor] of Object.entries(WINDOW_ATLAS_ANCHORS)) {
      expect(source.split(anchor).length - 1, `anchor ${name}`).toBe(1);
    }
  });

  it("inserts the atlas code and leaves no name undeclared", () => {
    for (const [steps, cellPx] of [[6, 256], [0, 128]] as const) {
      const patched = patchWindowAtlasShader(source, steps, cellPx);
      expect(patched).not.toBeNull();
      const text = patched!;
      expect(text).toContain("#define FC_HAS_WINDOW_ATLAS");
      expect(text).toContain(`const float FC_ATLAS_CELL_PX = ${cellPx.toFixed(1)};`);
      // Every fcAtlas / fcWindow name used in main() is declared by the inserted block.
      const declared = new Set([...text.matchAll(/\b(?:uniform\s+\w+|vec[23]|float|const\s+float|const\s+vec2)\s+(fc(?:Atlas|Window)\w+)/g)].map(m => m[1]));
      const used = new Set([...text.matchAll(/\b(fc(?:Atlas|Window)\w+)\b/g)].map(m => m[1]));
      for (const name of used) expect(declared.has(name!) || /^fcAtlas(Cell|Uv|Nominal)$/.test(name!), name).toBe(true);
      // The old dependency on a fifth line (fcAtlasMixPre beside blindLevel) is gone.
      expect(text).not.toContain("fcAtlasMixPre");
      // The depth sampler exists only when the reveal runs.
      expect(text.includes("uniform sampler2D fcWindowDepth;")).toBe(true);
      expect(text).toContain(`#define FC_WINDOW_ATLAS_STEPS ${steps}`);
    }
  });

  it("shares one daylight reflection across fallback, low and high rooms, masked by the finished sash", () => {
    for (const fragment of [source, patchWindowAtlasShader(source, 0, 128)!, patchWindowAtlasShader(source, 6, 256)!]) {
      const reflection = "totalEmissiveRadiance += fcDayReflection * fcWin;";
      expect(fragment.split(reflection)).toHaveLength(2);
      expect(fragment.indexOf(reflection)).toBeGreaterThan(fragment.indexOf("fcWin *= 1.0 - mullion"));
      expect(fragment).toMatch(/float veil = .*\( 1\.0 - fcNight \)/);
      expect(fragment).not.toContain("fcVeil");
    }
  });

  it("returns null and changes nothing when any one anchor line is missing or edited", () => {
    for (const [name, anchor] of Object.entries(WINDOW_ATLAS_ANCHORS)) {
      const removed = source.replace(anchor, "");
      expect(patchWindowAtlasShader(removed, 6, 256), `removed ${name}`).toBeNull();
      const mid = Math.floor(anchor.length / 2);
      const edited = source.replace(anchor, `${anchor.slice(0, mid)}/**/${anchor.slice(mid)}`);
      expect(edited).not.toBe(source);
      expect(patchWindowAtlasShader(edited, 6, 256), `edited ${name}`).toBeNull();
    }
    // A change to the blindLevel line (the old hidden fifth anchor) no longer matters.
    const other = source.replace("float blindLevel = mix( 0.12, 0.9, h );", "float blindLevel = mix( 0.10, 0.9, h );");
    expect(other).not.toBe(source);
    expect(patchWindowAtlasShader(other, 6, 256)).not.toBeNull();
  });
});

describe("window atlas filtering", () => {
  it("lets High's 16x reach the colour sheets (walls along a street are seen at a grazing angle); depth stays 1x", async () => {
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({ width: 1024, height: 1024, close: vi.fn() })));
    try {
      for (const [asked, expected] of [[32, 16], [16, 16], [8, 8], [undefined, 4]] as const) {
        const materials = createSharedMaterials();
        const atlas = loadWindowAtlas(materials, async () => new Uint8Array([1, 2, 3]), asked === undefined ? {} : { anisotropy: asked });
        expect(await atlas.ready).toEqual({ loaded: true, disposed: false });
        const shader = {
          uniforms: {} as Record<string, THREE.IUniform>, defines: {},
          vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader,
        };
        materials.building.onBeforeCompile(shader as never, null as never);
        const day = shader.uniforms.fcWindowDay!.value as THREE.Texture, night = shader.uniforms.fcWindowNight!.value as THREE.Texture;
        expect([day.anisotropy, night.anisotropy], `asked ${asked}`).toEqual([expected, expected]);
        expect(day.colorSpace).toBe(THREE.SRGBColorSpace);
        expect(day.minFilter).toBe(THREE.LinearMipmapLinearFilter);
        const depth = shader.uniforms.fcWindowDepth?.value as THREE.Texture | undefined;
        if (depth) expect(depth.anisotropy).toBe(1);
        atlas.dispose();
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
