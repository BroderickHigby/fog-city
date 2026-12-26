import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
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
    for (const [steps, cellPx, cell] of [[6, null, "#define FC_ATLAS_CELL_PX ( float( textureSize( fcWindowDay, 0 ).x )"], [0, 128, "const float FC_ATLAS_CELL_PX = 128.0;"]] as const) {
      const patched = patchWindowAtlasShader(source, steps, cellPx);
      expect(patched).not.toBeNull();
      const text = patched!;
      expect(text).toContain("#define FC_HAS_WINDOW_ATLAS");
      expect(text).toContain(cell);
      expect(text.split("FC_ATLAS_MEAN_LOD").length, "declared once, used once").toBe(3);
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
    for (const fragment of [source, patchWindowAtlasShader(source, 0, 128)!, patchWindowAtlasShader(source, 6, null)!]) {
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

describe("window atlas pictures", () => {
  afterEach(() => vi.unstubAllGlobals());
  /** The wall shader once the sheets are in; `side`: the size the browser decodes them at. */
  async function load(side: number, tier: "high" | "low", file: () => Uint8Array | Blob) {
    const decoded: Blob[] = [];
    vi.stubGlobal("createImageBitmap", async (blob: Blob) => { decoded.push(blob); return { width: side, height: side, close() {} }; });
    const shared = createSharedMaterials(), atlas = loadWindowAtlas(shared, async () => file(), { tier });
    expect(await atlas.ready).toEqual({ loaded: true, disposed: false });
    const shader = { uniforms: {} as Record<string, THREE.IUniform>, defines: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    shared.building.onBeforeCompile(shader as never, null as never);
    return { decoded, text: shader.fragmentShader, atlas };
  }

  it("a small copy is worn as it is, and the program reads the size of the sheet it has", async () => {
    const copy = new Blob([new Uint8Array([1])]);
    const { decoded, text, atlas } = await load(1024, "high", () => copy);
    expect(decoded).toEqual([copy, copy, copy]);
    expect(decoded.every((blob) => blob === copy), "the texture gate knows the copy by its Blob").toBe(true);
    expect(text).toContain("textureSize( fcWindowNight, 0 )");
    atlas.dispose();
  });

  it("a phone's sheets keep one size, and the program holds it as a number", async () => {
    const { text, atlas } = await load(512, "low", () => new Uint8Array([1]));
    expect(text).toContain("const float FC_ATLAS_CELL_PX = 64.0;");
    expect(text).not.toContain("textureSize( fcWindow");
    atlas.dispose();
  });
});
