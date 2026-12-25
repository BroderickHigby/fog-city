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
  // What holds the player (main.js): a fare, a walk, a race; `letGo` ends it as the game does.
  const game = { mode: "driver", fare: null, walking: null, racing: false, autopilot: null, autopilotEnded: null };
  const drive = (target) => { game.autopilot = target; return null; };
  const callOffPickup = () => { if (game.fare?.phase !== "pickup") return false; game.fare = null; return true; };
  const letGo = () => {
    const ended = game.racing ? "race" : game.fare ? (game.fare.phase === "drop" ? "ride" : "pickup") : null;
    game.racing = false; game.fare = game.autopilot = null;
    return ended;
  };
  // (what still held the player each time they were put somewhere: a race, a fare or a challenge that goes on then could be won by a jump)
  const heldThen = [];
  const enter = (x, z, heading) => {
    heldThen.push(...[game.racing && "a race", game.fare && "a fare", api.phase() !== "free" && "a challenge"].filter(Boolean));
    game.walking = null;
    return stand(x, z, heading);
  };
  const api = attachPlayground({
    scene: new T.Scene(), camera, roads, world, ground, race: { locked: () => game.racing }, geography: { world, roads, districts, boundary },
    get: () => ({ ...game, car, riding: null, menuOpen: !$("options").hidden, cameraMode: "chase", eyeLevel: false }),
    act: { place: (p) => enter(p.x, p.z, p.heading), travel: (x, z) => enter(x, z), drive, cancelDrive() { game.autopilot = null; }, letGo, callOffPickup },
  });
  const first = api.list().find((c) => c.kind === "trial");
  stand(first.start.x + 60, first.start.z);
  window.__stand = { stand, game, car, first: first.id, heldThen };
}
