// The owner: "the ray gun butt stock goes through his hand". The rule: no part of a long gun goes through a hand, an arm,
// the head or the body, whatever he does with it. Measured on the player's own body and the gun's own model, as drawn.
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { gunInside, gunPoints, stockGap } from "./gun-inside.ts";
import { PlayerBodies } from "../../src/render/player-body.ts";
// @ts-expect-error plain JS
import { DRIVER_FILE } from "../../waterfront/occupants/roster.mjs";
// @ts-expect-error plain JS
import { createGuns } from "../../waterfront/robot-uprising/gun-models.js";
// @ts-expect-error plain JS
import { createPoser, holdLong } from "../../waterfront/robot-uprising/pose.js";

const file = (path: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../../public/${path}`, import.meta.url)));
/** Metres a part may lie under the skin: cloth and a gripping hand give that much. */
const CLOTH = .012, GRIP = .014;
let bodies: PlayerBodies, guns: any;

beforeAll(async () => {
  vi.stubGlobal("self", globalThis);
  vi.spyOn(THREE.TextureLoader.prototype, "load").mockImplementation((_url, loaded) => {
    const texture = new THREE.Texture<HTMLImageElement>();
    queueMicrotask(() => loaded?.(texture));
    return texture;
  });
  bodies = await PlayerBodies.load(async (path: string) => file(path), false, DRIVER_FILE, { driverGait: true } as never);
  // (the textures are not measured: a picture cannot be decoded here)
  guns = createGuns({ load: () => new GLTFLoader().parseAsync(file("models/robot-uprising/raygun.glb").slice().buffer, "") });
  expect(await guns.fetch()).toBe(true);
  guns.show("ray");
}, 60_000);
afterAll(() => { bodies?.dispose(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const FORWARD = new THREE.Vector3(0, 0, -1), look = (yaw: number, pitch: number) => new THREE.Vector3(Math.sin(yaw), pitch, -Math.cos(yaw)).normalize();
const DO: Record<string, object> = {
  "carries it": { carry: { heading: 0 } },
  "changes the cell, gun low": { carry: { heading: 0 }, reload: .4 },
  "aims": {}, "aims up": { aim: look(0, .45) }, "aims down": { aim: look(0, -.45) }, "aims left": { aim: look(-.7, 0) }, "aims right": { aim: look(.7, 0) },
  "fires": { kick: 1 },
  "has the drum in his hand": { reload: .12 }, "takes it out": { reload: .28 }, "fetches a new one": { reload: .5 }, "brings it": { reload: .66 }, "has put it in": { reload: .86 },
};
const MOVE = { "stands": 0, "jogs": 7.2, "sprints": 11.2 };
const cases = Object.entries(MOVE).flatMap(([how, speed]) => Object.entries(DO).map(([what, hold]) => [how, what, speed, hold] as const));
it.each(cases)("%s and %s: no part of the ray gun goes through him", (_how, _what, speed, hold) => {
  const points = gunPoints(guns), worst = new Map<string, number>();
  // (a stride at three moments of it)
  for (let moment = 0; moment < (speed ? 3 : 1); moment++) {
    for (let i = 0; i < (moment ? 1 : 12); i++) { bodies.begin(); bodies.add("p", 0, 0, 0, 0, speed, moment ? .11 : 1 / 30); bodies.end(); }
    const root = bodies.rootOf("p")!, poser = createPoser();
    root.updateMatrixWorld(true);
    guns.frame((hold as { reload?: number }).reload ?? null, 1, 0);
    expect(holdLong(poser, root, guns, "ray", { aim: FORWARD.clone(), ...hold })).toBeTruthy();
    // (a gun that is only carried hangs well below his shoulders: raised arms read as stuck)
    if (_what === "carries it") expect(new THREE.Vector3().setFromMatrixPosition(guns.group.matrixWorld).y).toBeLessThan(1.25);
    for (const [k, d] of gunInside(guns, root, points)) worst.set(k, Math.max(worst.get(k) ?? 0, d));
    poser.begin();
  }
  if (process.env.SHOW) console.log(_how, _what, [...worst].map(([k, d]) => `${k} ${(d * 1000).toFixed(0)}`).join(", "));
  // (the grip, and the drum in the left hand, are what the hands close round)
  const through = [...worst].filter(([k, d]) => d > (/^(grip|drum) in the (left |right )?hand/.test(k) ? GRIP : CLOTH)).map(([k, d]) => `${k}: ${(d * 1000).toFixed(0)} mm`);
  expect(through).toEqual([]);
}, 60_000);

// The owner: "the guy should have the ray gun on his right shoulder ... pushed onto his right shoulder". Whenever he can shoot,
// the end of the stock is on him, at the right shoulder: beside the chest, under the collarbone, right of the neck.
const SHOOTS = ["aims", "aims up", "aims down", "aims left", "aims right", "fires"];
it.each(cases.filter(([, what]) => SHOOTS.includes(what)))("%s and %s: the stock is pushed against his right shoulder", (_how, _what, speed, hold) => {
  const points = gunPoints(guns), joint = new THREE.Vector3(), neck = new THREE.Vector3(), said: string[] = [], wrong: string[] = [];
  for (let moment = 0; moment < (speed ? 3 : 1); moment++) {
    for (let i = 0; i < (moment ? 1 : 12); i++) { bodies.begin(); bodies.add("p", 0, 0, 0, 0, speed, moment ? .11 : 1 / 30); bodies.end(); }
    const root = bodies.rootOf("p")!, poser = createPoser();
    root.updateMatrixWorld(true); guns.frame(null, 1, 0);
    expect(holdLong(poser, root, guns, "ray", { aim: FORWARD.clone(), ...hold })).toBeTruthy();
    const { gap, bone } = stockGap(guns, root, points), at = (name: string, out: THREE.Vector3) => guns.group.worldToLocal((root.getObjectByName(`Bip01_${name}`) ?? root.getObjectByName(`Bip01 ${name.replace("_", " ")}`))!.getWorldPosition(out));
    at("R_UpperArm", joint); at("Neck", neck);
    said.push(`${(gap * 1000).toFixed(0)} mm from ${bone}, joint ${joint.x.toFixed(3)} ${joint.y.toFixed(3)}, neck ${neck.x.toFixed(3)}`);
    // (in the gun's own frame: +x is its right, y 0 the grip, its barrel at .05)
    if (gap > .015 || !/Spine|Clavicle|R.UpperArm/.test(bone) || joint.x < .02 || joint.x > .07 || neck.x > -.07 || Math.abs(joint.y - .09) > .08) wrong.push(said.at(-1)!);
    poser.begin();
  }
  if (process.env.SHOW) console.log(_how, _what, said.join(" | "));
  expect(wrong).toEqual([]);
}, 60_000);
