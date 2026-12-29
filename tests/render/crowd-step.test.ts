// A real body that takes over from the distant figure goes on in the same step of the walk (waterfront/promenade/view.js).
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CROWD_FILES, CrowdHumans } from "../../src/render/crowd-humans.ts";
import type { ActivityRequest } from "../../src/render/crowd-activities.ts";

const bytes = async (path: string): Promise<Uint8Array> => new Uint8Array(readFileSync(new URL(`../../public/${path}`, import.meta.url)));
beforeEach(() => {
  vi.stubGlobal("self", globalThis);
  vi.spyOn(THREE.TextureLoader.prototype, "load").mockImplementation((_url, loaded) => {
    const texture = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1) as unknown as THREE.Texture<HTMLImageElement>; queueMicrotask(() => loaded?.(texture)); return texture;
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("starts each walk at the step it is given (0: the left foot is furthest forward), and tells the step it is in", async () => {
  const files = CROWD_FILES.slice(0, 2), crowd = new CrowdHumans(bytes, false, files, { activities: true });
  try {
    await vi.waitFor(() => { expect(crowd.loaded).toBe(files.length); expect(crowd.activitiesReady).toBe(true); }, { timeout: 20_000 });
    const gaits: [ActivityRequest | null, number][] = [[null, 1.2], [{ activity: "slow" }, 0.9], [{ activity: "stroll" }, 0.75], [{ activity: "casual" }, 1.4], [{ activity: "brisk" }, 1.6]];
    let id = 0;
    for (const [activity, speed] of gaits) for (let file = 0; file < files.length; file++) {
      const lead = (step: number): number => {
        id++;
        crowd.begin(1 / 60);
        crowd.add(id, 0, 0, 0, 0, speed, 0, null, activity, step);
        crowd.end();
        const root = crowd.rootOf(id)!;
        root.updateMatrixWorld(true);
        const z = (side: string) => root.getObjectByName(`Bip01_${side}_Toe0`)!.getWorldPosition(new THREE.Vector3()).z;
        const said = crowd.stepOf(id)!;
        expect(Math.abs(((said - step + 1.5) % 1) - 0.5), "it tells the step it was given").toBeLessThan(0.01);
        return z("R") - z("L"); // (it faces -z)
      };
      const name = `${activity?.activity ?? "walk"} of ${files[file]}`;
      const leads = [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875].map(lead);
      const widest = Math.max(...leads);
      expect(widest, name).toBeGreaterThan(0.25);
      expect(leads[0], `${name}: the left foot is in front at 0`).toBeGreaterThan(widest * 0.85);
      expect(leads[4], `${name}: the right foot is in front half a cycle later`).toBeLessThan(-widest * 0.8);
      expect(leads[2], `${name}: then the left foot goes back`).toBeLessThan(leads[1]!);
    }
    crowd.begin(1 / 60);
    crowd.add(id, 0, 0, 0, 0, 0, 0);
    crowd.end();
    expect(crowd.stepOf(id), "nobody who stands is in a step").toBeNull();
  } finally { crowd.dispose(); }
}, 60_000);
