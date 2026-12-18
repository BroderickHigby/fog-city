// v28: a robot whose brain tells it to stand while it is part-way over a street crossing walks on to
// the kerb first. Found on Marina Blvd at Fillmore St (tests/sim/traffic-flow-sf.test.ts, seed 606,
// wave 4, from t = 255 s): a bad Footman in range of a player on the pavement stood in the middle
// of the crossing to attack; a robotaxi stopped for it on its turn kept the junction's claim and
// every approach queued for as long as the player stayed.
import { describe, expect, it } from "vitest";
import type { SimState } from "../../../src/sim/contract.ts";
import { makeFoot } from "../../../src/sim/foot.ts";
import { createInitialState } from "../../../src/sim/step.ts";
import { buildWorld } from "../../../src/sim/world.ts";
import { buildSidewalkGraph } from "../../../src/sim/agents/navigation.ts";
import { createAgentsRuntime, planAgentRuntime, type RuntimeSpawn } from "../../../src/sim/agents/runtime.ts";

const world = buildWorld([]);
// One 20 m crossing from the near kerb (0, 0) north to the far kerb (0, -20), pavement beyond.
const graph = buildSidewalkGraph({
  nodes: [{ id: "near", x: 0, z: 0 }, { id: "far", x: 0, z: -20 }, { id: "on", x: 0, z: -40 }],
  edges: [
    { id: "x", a: "near", b: "far", kind: "crosswalk", points: [[0, 0], [0, -20]] },
    { id: "s", a: "far", b: "on", kind: "sidewalk", points: [[0, -20], [0, -40]] },
  ],
});
const footman: RuntimeSpawn = { id: "r", numericId: 10, model: "footman", archetype: "snatcher", level: 2, firmware: "bad", x: 0, y: 0, z: -13, heading: 0, radius: .4, height: 1.8 };

/** The Footman 13 m along the crossing, attacking a player who stands a metre beyond the far kerb, at `version`. */
function plan(version: number, at: { stepIndex: number; distanceM: number }, z = -13) {
  const sim: SimState = { ...createInitialState(world, 17, ["p"], { x: 60, z: 60, heading: 0 }), version, tick: 600 };
  sim.players.p!.mode = "foot";
  sim.players.p!.foot = makeFoot(0, 0, -21, 0);
  const runtime = createAgentsRuntime(sim, { spawns: [{ ...footman, z }] });
  const actor = runtime.actors.r!;
  actor.route = { nodeIds: ["near", "far", "on"], steps: [{ edgeId: "x", from: "near", to: "far", reverse: false }, { edgeId: "s", from: "far", to: "on", reverse: false }], lengthM: 40 };
  actor.cursor = at;
  actor.goalNode = "on";
  actor.brain = { ...actor.brain!, mode: "attack", modeSinceTick: 300, lastTick: 599,
    knowledge: [{ playerId: "p", x: 0, z: -21, observedTick: 600, expiresTick: 1200, channel: "sight", targetable: true }] };
  sim.ext.robots = runtime as unknown as NonNullable<SimState["ext"]["robots"]>;
  const next = planAgentRuntime(world, sim, {}, { spawns: [{ ...footman, z }], graph });
  return { proposal: next.proposals.find((p) => p.id === "r")!, movement: next.actors.r!.intent?.movement };
}

describe("a robot told to stand part-way over a crossing", () => {
  it("walks on to the kerb at v28; v27 replays keep it standing in the carriageway", () => {
    const now = plan(28, { stepIndex: 0, distanceM: 13 });
    // In range of the player (8 m): the brain has it stand, as before.
    expect(now.movement?.kind === "hold" || (now.movement?.kind === "pursue" && now.movement.stopDistance >= 8)).toBe(true);
    expect(now.proposal.speed).toBeGreaterThan(1);
    expect(now.proposal.z).toBeLessThan(-13);
    expect(now.proposal.x).toBeCloseTo(0);
    const before = plan(27, { stepIndex: 0, distanceM: 13 });
    expect(before.movement).toEqual(now.movement);
    expect(before.proposal).toMatchObject({ x: 0, z: -13, speed: 0 });
  });
  it("stands where its brain says once it is on the pavement", () => {
    // At the far kerb (the crossing done), and a step along the sidewalk beyond it.
    expect(plan(28, { stepIndex: 1, distanceM: 0 }, -20).proposal).toMatchObject({ z: -20, speed: 0 });
    expect(plan(28, { stepIndex: 1, distanceM: 0.5 }, -20.5).proposal).toMatchObject({ z: -20.5, speed: 0 });
    // Not yet on the crossing: it waits at the near kerb rather than setting out to stand in the road.
    expect(plan(28, { stepIndex: 0, distanceM: 0 }, -13).proposal.speed).toBe(0);
  });
});
