// Demo Day (wave 4) through the composed game: the forced-update interrupt, two real melts, the
// five-star attention grant, then the bell duel at the Powell & Market turntable played with
// interact on the producer's own response ticks. Route traversal is outside this test (bodies
// are placed); world, combat, heat and economy outcomes are real.
import { fogDensity } from "../../../src/sim/fog/index.ts";
import { describe, expect, it } from "vitest";
import { Action, type SimState, type SimEvent, type SimInput } from "../../../src/sim/contract.ts";
import { buildWorld } from "../../../src/sim/world.ts";
import { createInitialState, step } from "../../../src/sim/step.ts";
import { createGameSystems } from "../../../src/sim/game-systems.ts";
import { makeFoot } from "../../../src/sim/foot.ts";
import { datan2 } from "../../../src/sim/dmath.ts";
import { MISSIONS } from "../../../src/content/catalog.ts";
import { missionPlace, createMissions, createMissionProgress } from "../../../src/sim/missions/system.ts";
import { runtimeCombatActors, STAGE_UPDATE_TICKS } from "../../../src/sim/agents/runtime.ts";
import { TURNTABLES } from "../../../src/sim/missions/mechanics/bell.ts";
import { BELL_TOLERANCE_TICKS } from "../../../src/sim/missions/mechanics/bell-duel.ts";
import type { GameplayCommand } from "../../../src/sim/player/types.ts";
import { uiProjection } from "../../../src/ui/projection.ts";

/** The composed game at the plaza, just before Demo Day starts (`version` pins an older replay's rules). */
function plaza(version?: number) {
  const mission = MISSIONS.find(value => value.id === "demo-day")!;
  const first = mission.steps[0]!;
  if (first.type !== "trigger" || first.event.kind !== "enterArea") throw new Error("Missing entry");
  const at = missionPlace(first.event.place);
  const hydrant = { id: "fixture-hydrant", kind: "hydrant" as const, x: at.x + 12, y: 0, z: at.z + 12, radius: 4, salt: false };
  const world = buildWorld([], null, null, { version: 1, world: "fixture", sourceSnapshot: "fixture", refills: [hydrant], anchors: [], tiles: [], territories: [] });
  let state = createInitialState(world, 505, ["p"], { x: at.x + 40, z: at.z + 40, heading: 0 });
  const progress = createMissionProgress();
  progress.completedIds = ["hot-desk", "spill", "launch-day", "demoed-correctly"];
  state = { ...state, ...(version !== undefined ? { version } : {}), players: { p: { ...state.players.p!, mode: "foot", foot: makeFoot(at.x, 0, at.z, 0) } }, ext: { ...state.ext, missions: { ...createMissions(), players: { p: progress } } } };
  const systems = createGameSystems({ wave: 4, protectedArea: () => false });
  const commands: GameplayCommand[] = [];
  const seen = new Set<string>();
  function tick(actions = 0, command?: Omit<GameplayCommand, "playerId" | "sequence">) {
    const events: SimEvent[] = [];
    if (command) { const next = { ...command, playerId: "p", sequence: commands.length + 1 }; commands.push(next); events.push({ tick: state.tick + 1, kind: "gameplay.command", playerId: "p", payload: { ...command, sequence: next.sequence } }); }
    const input: SimInput = { throttle: 0, steer: 0, brake: 0, actions, ...((actions & Action.fire) ? { aimPitch: -.25 } : {}) };
    state = step(world, state, { p: input }, events, systems);
    for (const e of state.ext.missions?.events ?? []) seen.add(e.kind);
  }
  const stepId = () => state.ext.missions!.players.p!.stepId;
  const placeFoot = (x: number, z: number, heading = 0) => { state = { ...state, players: { p: { ...state.players.p!, mode: "foot", foot: makeFoot(x, 0, z, heading) } } }; };
  const actorId = (alias: string) => state.ext.robots?.missionBindings[`p:demo-day:${alias}`] ?? state.ext.robots?.missionBindings[`demo-day:${alias}`] ?? `mission:demo-day:${alias}`;
  const face = (alias: string, distance = 3) => {
    const actor = runtimeCombatActors(state).find(value => value.id === actorId(alias));
    if (!actor) throw new Error(`Missing ${alias} at ${stepId()}`);
    placeFoot(actor.x, actor.z + distance, datan2(0, distance));
  };
  const refillIfDry = () => {
    if ((state.ext.combat?.players.p?.water ?? 8) > 0.5) return;
    placeFoot(hydrant.x, hydrant.z);
    for (let i = 0; i < 200 && (state.ext.combat!.players.p!.water < 8); i++) tick(Action.interact);
    tick();
  };
  function until(predicate: () => boolean, limit: number, action: () => void) {
    for (let i = 0; i < limit && !predicate(); i++) action();
    expect(predicate(), `stalled at ${stepId()} (${state.ext.missions?.players.p?.status})`).toBe(true);
  }

  const progressOf = () => state.ext.missions!.players.p!;
  const actor = (alias: string) => {
    const found = runtimeCombatActors(state).find(value => value.id === actorId(alias));
    if (!found) throw new Error(`Missing ${alias} at ${stepId()}`);
    return found;
  };
  const update = () => (state.ext.combat?.attacks ?? []).find(a => a.kind === "forced-update" && a.attackerId === actorId("pusher"));
  /** Stand `distance` m south of the pusher, looking straight at it (bearing 0 is north). */
  const watchFrom = (distance: number) => { const pusher = actor("pusher"); placeFoot(pusher.x, pusher.z + distance, 0); };
  /** Start the mission at the plaza's edge, then stand `stand` m off the pusher once it is staged. */
  const begin = (stand?: number) => {
    placeFoot(at.x, at.z - 24, Math.PI);
    tick(0, { kind: "mission-start", targetId: "demo-day" });
    for (let i = 0; i < 4; i++) { if (stand !== undefined && runtimeCombatActors(state).some(value => value.id === actorId("pusher"))) watchFrom(stand); tick(); }
    expect(stepId()).toBe("interrupt");
  };
  const mutate = (change: (value: SimState) => SimState) => { state = change(state); };
  return { mission, world, hydrant, get state() { return state; }, mutate, tick, stepId, placeFoot, actorId, actor, face, refillIfDry, until, update, watchFrom, begin, progressOf, seen };
}

function demoDay(outcome: "win" | "lose") {
  const h = plaza();
  const { tick, stepId, placeFoot, face, refillIfDry, until, update, watchFrom, seen } = h;
  h.begin(26);
  // The pusher waits on stage until a founder is within 20 m, then updates the guest in plain
  // view: watching it does not stop it (v29). Out at 26 m nothing starts.
  for (let i = 0; i < 600; i++) { watchFrom(26); tick(); }
  expect(update(), "the pusher started its update with nobody near").toBeUndefined();
  until(() => update() !== undefined, 120, () => { watchFrom(16); tick(); });
  // The update takes 15 s, not the street's 6 s.
  expect(update()!.resolveTick - update()!.startTick).toBe(STAGE_UPDATE_TICKS);
  // The objective's timer on the HUD counts down to the update landing.
  expect(uiProjection(h.state, "p", null, undefined, 4).objective?.remainingTicks).toBe(update()!.resolveTick - h.state.tick);
  // Water on the pusher breaks it.
  until(() => stepId() !== "interrupt", 600, () => { refillIfDry(); face("pusher"); tick(Action.fire); });
  expect(stepId()).toBe("melt");
  until(() => stepId() !== "melt", 2400, () => { refillIfDry(); face("sticker"); tick(Action.fire); });
  until(() => stepId() !== "melt-pusher", 2400, () => { refillIfDry(); face("pusher"); tick(Action.fire); });
  tick();
  expect(stepId()).toBe("corner");
  // Five stars on the melts, then the plaza's real fog at this hour (0.5) halves the time to
  // the first decay (heat/system.ts): four stars by the corner.
  expect(fogDensity(h.world, h.state, h.state.players.p!.foot!.x, h.state.players.p!.foot!.z)).toBeGreaterThan(0.4);
  expect(h.state.ext.heat!.players.p!.vcQuarters).toBe(16);
  const cashBefore = h.state.ext.economy!.players.p!.cashCents;

  // Cornered at the Powell & Market turntable: interact on foot starts the duel.
  const table = TURNTABLES.find(t => t.id === "powell-market")!;
  placeFoot(table.x + 1, table.z);
  tick(); tick(Action.interact); tick();
  expect(stepId()).toBe("bell");
  expect(seen.has("bell.duelStarted")).toBe(true);
  // Repeat the pattern: press on each response tick (win) or a beat late (lose).
  let presses = 0;
  until(() => h.state.ext.missions!.players.p!.status !== "active" || stepId() !== "bell", 4000, () => {
    const duel = h.state.ext.missions!.bell?.duels.p;
    const due = duel?.phase === "response" ? duel.responseTicks[duel.ringIndex] : undefined;
    // Losing: the first ring on time, every later ring a beat past the ±120 ms window.
    const late = outcome === "lose" && (duel?.ringIndex ?? 0) > 0 ? BELL_TOLERANCE_TICKS + 3 : 0;
    const press = due !== undefined && h.state.tick + 1 === due + late;
    if (press) presses++;
    tick(press ? Action.interact : 0);
  });
  // Heat, economy and the player act on the mission's events on the following tick.
  for (let i = 0; i < 3; i++) tick();
  return { state: h.state, seen, presses, cashBefore };
}

describe("Demo Day (wave 4) composed", () => {
  it("interrupts the update, melts both bad robots and wins the bell duel at the turntable", () => {
    const { state, seen, presses, cashBefore } = demoDay("win");
    expect(seen.has("bell.roundWon")).toBe(true);
    expect(seen.has("bell.duelWon")).toBe(true);
    expect(presses).toBeGreaterThanOrEqual(8);
    expect(state.ext.missions!.players.p!.status).toBe("complete");
    expect(state.ext.missions!.players.p!.completedIds).toContain("demo-day");
    // Win: back to two stars, $500 and the mission's $1,800.
    expect(state.ext.heat!.players.p!.vcQuarters).toBe(8);
    expect(state.ext.economy!.players.p!.cashCents - cashBefore).toBe(50_000 + 180_000);
  }, 120_000);

  it("loses the duel by ringing late: ACQUI-HIRED, the 10% fee, and a retry from the start", () => {
    const { state, seen, cashBefore } = demoDay("lose");
    expect(seen.has("bell-duel.lost")).toBe(true);
    expect(seen.has("bell.duelWon")).toBe(false);
    const progress = state.ext.missions!.players.p!;
    expect(progress.completedIds).not.toContain("demo-day");
    expect(progress.status).toBe("retry");
    expect(progress.retryFrom).toBe("start");
    expect(state.ext.economy!.players.p!.cashCents).toBe(Math.floor(cashBefore * 0.9));
    expect(state.ext.heat!.players.p!.vcQuarters).toBe(0);
  }, 120_000);

  it("ends a lost interrupt at once and offers Try again 3 s later, not after the 90 s limit", () => {
    const h = plaza();
    h.begin();
    // Walk up and watch, never spraying: the update lands after its 15 s.
    h.until(() => h.update() !== undefined, 120, () => { h.watchFrom(16); h.tick(); });
    const started = h.state.tick, landsAt = h.update()!.resolveTick;
    h.until(() => h.progressOf().status !== "active", STAGE_UPDATE_TICKS + 60, () => { h.watchFrom(16); h.tick(); });
    // The update landed this very tick: combat converted the guest, and the attempt ended with it.
    expect((h.state.ext.combat?.events ?? []).some(e => e.kind === "robot.converted" && e.sourceId === h.actorId("pusher") && e.targetId === h.actorId("guest"))).toBe(true);
    const progress = h.progressOf();
    expect(progress.status).toBe("retry");
    expect(h.state.tick - landsAt).toBeLessThanOrEqual(2);
    expect(h.state.tick - started).toBeLessThan(20 * 60);
    expect(progress.deadlineTick - h.state.tick).toBe(3 * 60);
    // Try again restages a fresh pusher and guest at the plaza.
    const before = h.actorId("pusher");
    for (let i = 0; i < 3 * 60; i++) h.tick();
    h.tick(0, { kind: "mission-retry" });
    for (let i = 0; i < 4; i++) h.tick();
    expect(h.stepId()).toBe("interrupt");
    expect(h.actorId("pusher")).not.toBe(before);
    expect(h.actor("guest").firmware).toBe("good");
  }, 120_000);

  it("counts a pusher rusted before it starts its update as interrupted", () => {
    const h = plaza();
    h.begin(26);
    // Out of its audience the pusher waits; rust already on it (a splash from out of reach of a
    // scanner-alerted pusher, say) is enough: the update can never start, so it counts as stopped.
    for (let i = 0; i < 60; i++) { h.watchFrom(26); h.tick(); }
    expect(h.update()).toBeUndefined();
    const id = h.actorId("pusher");
    h.mutate(value => ({ ...value, ext: { ...value.ext, combat: { ...value.ext.combat!, targets: { ...value.ext.combat!.targets, [id]: { ...value.ext.combat!.targets[id]!, rust: .25 } } } } }));
    h.watchFrom(26); h.tick();
    expect(h.stepId()).toBe("melt");
    expect(h.actor("guest").firmware).toBe("good");
  }, 120_000);

  it("keeps the 6 s update and the full time limit in v28 replays", () => {
    const h = plaza(28);
    h.begin();
    // v28: unwatched, the pusher starts at once with nobody near, and finishes in 6 s.
    const look = () => { const pusher = h.actor("pusher"); h.placeFoot(pusher.x, pusher.z + 26, Math.PI); };
    h.until(() => h.update() !== undefined, 600, () => { look(); h.tick(); });
    expect(h.update()!.resolveTick - h.update()!.startTick).toBe(6 * 60);
    h.until(() => h.actor("guest").firmware === "bad", 7 * 60, () => { look(); h.tick(); });
    for (let i = 0; i < 120; i++) { look(); h.tick(); }
    expect(h.progressOf().status).toBe("active");
    expect(h.stepId()).toBe("interrupt");
  }, 120_000);

  it("is unavailable at wave 3", () => {
    expect(MISSIONS.find(m => m.id === "demo-day")!.wave).toBe(4);
  });
});
