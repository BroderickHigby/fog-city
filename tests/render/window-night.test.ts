import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createSharedMaterials } from "../../src/render/materials.ts";
import { patchWindowAtlasShader } from "../../src/render/window-atlas.ts";
import {
  WINDOW_LIGHT, WINDOW_LIGHT_GLSL, WINDOW_LIT_MEAN_GLSL, WINDOW_ON, WINDOW_RULE, WINDOW_TURN_ON_GLSL, homesOn, windowLitMean,
  type WindowLight,
} from "../../src/render/window-night.ts";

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

/** A small deterministic generator (the shader's hashes are uniform; so is this). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

/** One room by the shader's rule (materials.ts BUILDING_FRAGMENT with window-night.ts), from independent uniforms. */
function roomLevel(kind: "shop" | "office" | "home", litShare: number, night: number, r: () => number): number {
  const w = WINDOW_RULE, cluster = r(), h = r(), level = w.levelLow + (1 - w.levelLow) * r();
  let litFrac = kind === "shop" ? w.shopShare : litShare * (w.homeBase + w.homeSpread * cluster);
  if (kind === "office") litFrac = cluster >= 1 - litShare * w.officeRun ? w.officeHigh : w.officeLow;
  let lit = (h >= 1 - litFrac ? 1 : 0) * level * (kind === "office" ? w.office : 1);
  if (kind === "home") {
    const at = WINDOW_ON.from + (WINDOW_ON.to - WINDOW_ON.from) * r();
    const t = Math.min(1, Math.max(0, (night - (at - WINDOW_ON.edge)) / (2 * WINDOW_ON.edge)));
    lit *= t * t * (3 - 2 * t);
  }
  return lit;
}

describe("lit windows after dark (dusk-lamps-windows)", () => {
  it("homes switch on through dusk: none by day, most at dusk, all from blue hour", () => {
    expect(homesOn(0.04)).toBe(0); // clear afternoon
    expect(homesOn(0.08)).toBe(0); // morning
    expect(homesOn(0.6)).toBeGreaterThan(0.3); // marine fog evening: some
    expect(homesOn(0.86)).toBeGreaterThan(0.75); // dusk: most
    expect(homesOn(0.86)).toBeLessThan(1);
    expect(homesOn(0.99)).toBe(1); // blue hour
    expect(homesOn(1)).toBe(1);
    expect(homesOn(Number.NaN)).toBe(0);
    for (let n = 0; n < 1; n += 0.01) expect(homesOn(n + 0.01)).toBeGreaterThanOrEqual(homesOn(n));
  });

  it("far away a facade shows its rooms' own mean, not a third of it", () => {
    for (const kind of ["shop", "office", "home"] as const) {
      for (const litShare of [0.2, 0.28, 0.36]) {
        for (const night of [0.6, 0.86, 0.99, 1]) {
          const r = rng(7 + Math.round(litShare * 100) + Math.round(night * 1000));
          let sum = 0;
          const n = 200000;
          for (let i = 0; i < n; i++) sum += roomLevel(kind, litShare, night, r);
          const mean = windowLitMean(kind, litShare, night);
          expect(Math.abs(sum / n - mean), `${kind} ${litShare} ${night}`).toBeLessThan(0.004 + mean * 0.03);
        }
      }
    }
    // the old far value (0.14 x the lit share, 0.6 x 0.14 for shops) was a third of a home's mean and a sixth of a shop's
    expect(windowLitMean("home", 0.3, 1) / (0.14 * 0.3)).toBeGreaterThan(3);
    expect(windowLitMean("shop", 0.3, 1) / (0.6 * 0.14)).toBeGreaterThan(6);
  });

  it("room light colours follow the night room atlas: homes warm white, offices near neutral", () => {
    const lum = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    for (const family of [WINDOW_LIGHT.home, WINDOW_LIGHT.office]) {
      expect(family.reduce((n, l) => n + l.share, 0)).toBeCloseTo(1, 9);
      for (const l of family) {
        expect(l.color.every((v) => Number.isFinite(v) && v > 0 && v <= 1)).toBe(true);
        // about the atlas rooms' level (0.92 after its gain): no jump where the atlas rooms give way to these
        expect(lum(l.color)).toBeGreaterThan(0.7);
        expect(lum(l.color)).toBeLessThan(1.0);
      }
    }
    const mean = (family: readonly WindowLight[]) => [0, 1, 2].map((k) => family.reduce((n, l) => n + l.share * l.color[k]!, 0));
    const home = mean(WINDOW_LIGHT.home), office = mean(WINDOW_LIGHT.office);
    // atlas flats (rows 0-3) average (1, 0.75, 0.44), offices (rows 4-5) (1, 0.96, 0.84), in linear ratios
    expect(home[2]! / home[0]!).toBeGreaterThan(0.4);
    expect(home[2]! / home[0]!).toBeLessThan(0.62);
    expect(office[2]! / office[0]!).toBeGreaterThan(0.78);
    // the largest share of each family is its typical room
    expect(WINDOW_LIGHT.home.reduce((a, b) => (b.share > a.share ? b : a)).id).toBe("lamp-warm");
    expect(WINDOW_LIGHT.office.reduce((a, b) => (b.share > a.share ? b : a)).id).toBe("neutral");
  });

  it("goes into the real building shader once, and the window atlas still finds its anchors", () => {
    const source = buildingFragment();
    for (const part of [WINDOW_TURN_ON_GLSL.trim(), WINDOW_LIT_MEAN_GLSL, WINDOW_LIGHT_GLSL]) expect(source.split(part)).toHaveLength(2);
    // the turn-on comes after litLevel and before fcLit reads it
    const at = (s: string) => source.indexOf(s);
    expect(at("float litLevel =")).toBeLessThan(at("litLevel *= smoothstep( fcOnAt"));
    expect(at("litLevel *= smoothstep( fcOnAt")).toBeLessThan(at("fcLit = mix( litLevel,"));
    expect(source).not.toContain("( shop ? 0.6 : grid.z ) * 0.14");
    expect(source).not.toMatch(/\bdiscard\b/);
    for (const [steps, cellPx] of [[6, 256], [0, 128]] as const) expect(patchWindowAtlasShader(source, steps, cellPx)).not.toBeNull();
    // the night level is the shared uniform: no new uniform, and smoothstep's edges never meet
    expect(WINDOW_ON.edge).toBeGreaterThan(0);
    expect(WINDOW_ON.from).toBeLessThan(WINDOW_ON.to);
  });
});
