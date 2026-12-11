// The current mission's place is drawn in the world: Demo Day's 25 m plaza trigger used to be
// invisible. The ring sits at the trigger's own radius and follows the ground.
import { describe, expect, it } from "vitest";
import { buildWorld } from "../../src/sim/world.ts";
import { createInitialState } from "../../src/sim/step.ts";
import { MISSIONS } from "../../src/content/catalog.ts";
import { createMissionProgress, createMissions, missionPlace } from "../../src/sim/missions/system.ts";
import { missionMarker, missionRingGeometry } from "../../src/render/mission-marker.ts";
import type { SimState } from "../../src/sim/contract.ts";

const demoDay = MISSIONS.find(mission => mission.id === "demo-day")!;
const start = demoDay.steps[0]!;
if (start.type !== "trigger" || start.event.kind !== "enterArea") throw new Error("Demo Day entry missing");
const plaza = missionPlace(start.event.place);

function at(stepId: string, status: "active" | "retry" | "idle" = "active"): SimState {
  const state = createInitialState(buildWorld([]), 1, ["p"], { x: 0, z: 0, heading: 0 });
  const progress = { ...createMissionProgress(), missionId: "demo-day", stepId, status };
  return { ...state, ext: { ...state.ext, missions: { ...createMissions(), players: { p: progress } } } };
}

describe("mission marker", () => {
  it("marks Demo Day's plaza at its trigger radius while the mission waits for the founder", () => {
    expect(missionMarker(at("start"), "p")).toEqual({ missionId: "demo-day", stepId: "start", label: start.event.place.label, x: plaza.x, z: plaza.z, radius: 25 });
  });
  it("is gone once the founder is in, while waiting on Try again, and for other players", () => {
    expect(missionMarker(at("interrupt"), "p")).toBeNull();
    expect(missionMarker(at("start", "retry"), "p")).toBeNull();
    expect(missionMarker(at("start", "idle"), "p")).toBeNull();
    expect(missionMarker(at("start"), "nobody")).toBeNull();
  });
  it("marks a goto step's target", () => {
    const mission = MISSIONS.find(value => value.steps.some(step => step.type === "goto"))!;
    const step = mission.steps.find(value => value.type === "goto")!;
    if (step.type !== "goto") throw new Error("unreachable");
    const state = at(step.id);
    const progress = state.ext.missions!.players.p!;
    const marker = missionMarker({ ...state, ext: { ...state.ext, missions: { ...state.ext.missions!, players: { p: { ...progress, missionId: mission.id } } } } }, "p");
    const target = missionPlace(step.target);
    expect(marker).toMatchObject({ missionId: mission.id, stepId: step.id, radius: step.target.radiusM, x: target.x, z: target.z });
  });
  it("lays the ring on sloping ground, band inside the trigger's edge", () => {
    const ground = (x: number, z: number) => 0.1 * x - 0.05 * z;
    const geometry = missionRingGeometry({ x: 100, z: -40, radius: 25 }, ground);
    const position = geometry.getAttribute("position");
    let outer = 0, inner = 0;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i) + 100, z = position.getZ(i) - 40, r = Math.hypot(position.getX(i), position.getZ(i));
      expect(position.getY(i)).toBeCloseTo(ground(x, z) + .12, 4);
      if (Math.abs(r - 25) < 1e-3) outer++; else { expect(r).toBeCloseTo(24.3, 3); inner++; }
    }
    expect(outer).toBeGreaterThan(90);
    expect(inner).toBe(outer);
    geometry.dispose();
  });
});
