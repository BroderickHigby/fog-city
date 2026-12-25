// The real Playground (waterfront/playground) on the shipping page with the real city's streets and ground; only the 3D
// game is replaced, by a stand-in for the state the Playground reads. Nothing is drawn in 3D, so it is quick. Vite resolves
// the same copy of three for both.
import * as T from "three";
import { attachPlayground } from "../../waterfront/playground/index.js";
import { roadGround } from "../../waterfront/crossings/streets.mjs";
import { prepareWorld } from "../../waterfront/world.mjs";

export async function openPlayground() {
  const $ = (id) => document.getElementById(id);
  $("intro").style.display = "none";
  $("hud").hidden = false;
  document.body.classList.add("playing", "city-ready", "city-shown");
  const read = async (name, as) => (await fetch("/tiles/sf/" + name))[as]();
  const [pack, streets, districts, boundary] = await Promise.all([read("world.colliders.bin", "arrayBuffer"), read("roads.json", "json"), read("districts.json", "json"), read("boundary.json", "json")]);
  const { world, roads } = prepareWorld(new Uint8Array(pack), streets, boundary);
  const ground = (x, z) => roadGround(world, x, z);
  const car = { x: 0, y: 0, z: 0, heading: 0, speed: 0, steer: 0, hits: 0, lateral: 0, yawRate: 0, vy: 0, grounded: true, airTicks: 0, grip: 1, pitch: 0, roll: 0, sinceContact: 600, impactSpeed: 0, landingSpeed: 0, personBumps: 0, nearMisses: 0 };
  const stand = (x, z, heading = car.heading) => { Object.assign(car, { x, y: ground(x, z), z, heading, speed: 0 }); return true; };
  const camera = new T.PerspectiveCamera(55, innerWidth / innerHeight, 0.1, 4000);
  const follow = () => {
    const fx = Math.sin(car.heading), fz = -Math.cos(car.heading);
    camera.position.set(car.x - fx * 9, car.y + 4, car.z - fz * 9);
    camera.lookAt(car.x + fx * 12, car.y + 1, car.z + fz * 12);
    camera.updateMatrixWorld();
    requestAnimationFrame(follow);
  };
  follow();
  const api = attachPlayground({
    scene: new T.Scene(), camera, roads, world, ground, race: { locked: () => false }, geography: { world, roads, districts, boundary },
    get: () => ({ mode: "driver", car, walking: null, riding: null, fare: null, menuOpen: !$("options").hidden, cameraMode: "chase", eyeLevel: false, autopilot: false, autopilotEnded: null }),
    act: { place: (p) => stand(p.x, p.z, p.heading), travel: (x, z) => stand(x, z), drive: () => ({ ok: false, message: "Not here" }), cancelDrive() {} },
  });
  const first = api.list().find((c) => c.kind === "trial");
  stand(first.start.x + 60, first.start.z);
  window.__stand = { stand, first: first.id };
}
