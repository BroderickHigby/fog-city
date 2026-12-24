// At the first race the detailed far body's animation (3 MB, 0.6 on the line) comes behind the first picture
// (waterfront/promenade/view.js, load-time/first-picture.mjs). Until then the light far body stands in for it.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as T from "three";
import { createTileLoader } from "../../src/render/gltf-loader.ts";
// @ts-expect-error (plain JavaScript)
import { createPromenadeView, LOD0_M } from "../../waterfront/promenade/view.js";
// @ts-expect-error (plain JavaScript)
import { shapeSilhouettes } from "../../waterfront/promenade/silhouettes.mjs";

// (the market's stalls draw their labels on a canvas, which a test without a page has not)
vi.mock("../../waterfront/promenade/ferry-stalls.js", async () => {
  const { Object3D } = await import("three");
  return { ferryStalls: () => ({ mesh: new Object3D(), update() {}, dispose() {} }) };
});

const model = (name: string) => readFileSync(new URL("../../public/models/" + name, import.meta.url));
const bytes = (name: string) => { const b = model(name); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const meta = () => shapeSilhouettes(JSON.parse(model("humanoid-vat.json").toString()));
const crowd = () => createTileLoader().parseAsync(bytes("humanoid-crowd.glb"), "");

// Two people near the camera and one beyond the detailed body's reach, straight ahead (north).
const distances = [20, 45, LOD0_M + 30];
const street = () => ({
  people: distances.map((d, id) => ({ id, x: 0, z: -d, heading: 0, track: 0, v: 0, mode: "stand" })),
  tracks: [{ kind: "strip" }], tents: [], pigeons: [], passenger: null, tick: 0, surface: () => 0,
});
const car = { x: 0, z: 0, heading: 0 };

// (the skinned bodies never come: everybody wears a far body)
beforeEach(() => { vi.stubGlobal("fetch", () => new Promise(() => {})); });
afterEach(() => { vi.unstubAllGlobals(); });

function drawn(view: { group: T.Group; render: (...args: unknown[]) => void }) {
  view.render(car, 1 / 60, null);
  const mesh = (name: string) => view.group.getObjectByName(name) as T.InstancedMesh | undefined;
  const places = (name: string) => { const m = mesh(name); return Array.from({ length: m?.visible ? m.count : 0 }, (_, i) => -m!.instanceMatrix.array[i * 16 + 14]!); };
  return { detailed: places("promenade:vat-lod0"), light: places("promenade:vat-lod1"), shadows: mesh("promenade:shadows")!.count };
}

it("near people wear the light body until the detailed one is there, with the same shadows and looks", async () => {
  let arrive!: (bin: ArrayBuffer) => void;
  const later = new Promise<ArrayBuffer>((resolve) => { arrive = resolve; });
  const view = await createPromenadeView(new T.Scene(), street(), { assets: Promise.all([meta(), { later }, bytes("humanoid-vat-adult-lod1.bin"), crowd(), null, null]) });
  const usual = await createPromenadeView(new T.Scene(), street(), { assets: Promise.all([meta(), bytes("humanoid-vat-adult-lod0.bin"), bytes("humanoid-vat-adult-lod1.bin"), crowd(), null, null]) });

  const looks = (v: typeof view, name: string, n: number) => Array.from((v.group.getObjectByName(name) as T.InstancedMesh).geometry.getAttribute("vatLook").array.slice(0, 4 * n));
  const before = drawn(view), wanted = drawn(usual);
  expect(wanted).toEqual({ detailed: [20, 45], light: [100], shadows: 2 });
  expect(before).toEqual({ detailed: [], light: [20, 45, 100], shadows: 2 });
  expect(looks(view, "promenade:vat-lod1", 2)).toEqual(looks(usual, "promenade:vat-lod0", 2));

  arrive(bytes("humanoid-vat-adult-lod0.bin"));
  await vi.waitFor(() => expect(view.group.getObjectByName("promenade:vat-lod0")).toBeDefined());
  expect(drawn(view)).toEqual(wanted);
  view.dispose(); usual.dispose();
});

it("a detailed body that comes after the street is gone is not built, and one that never comes changes nothing", async () => {
  let arrive!: (bin: ArrayBuffer) => void;
  const late = await createPromenadeView(new T.Scene(), street(), { assets: Promise.all([meta(), { later: new Promise((resolve) => { arrive = resolve; }) }, bytes("humanoid-vat-adult-lod1.bin"), crowd(), null, null]) });
  late.dispose();
  arrive(bytes("humanoid-vat-adult-lod0.bin"));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(late.group.getObjectByName("promenade:vat-lod0")).toBeUndefined();

  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const without = await createPromenadeView(new T.Scene(), street(), { assets: Promise.all([meta(), { later: Promise.reject(Error("404")) }, bytes("humanoid-vat-adult-lod1.bin"), crowd(), null, null]) });
  await vi.waitFor(() => expect(warn).toHaveBeenCalledWith("Detailed walkers unavailable", expect.any(Error)));
  expect(drawn(without)).toEqual({ detailed: [], light: [20, 45, 100], shadows: 2 });
  without.dispose(); warn.mockRestore();
});
