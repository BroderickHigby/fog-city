// What the current (SIM_VERSION 27+) economy pays and charges, to the cent. The older tests in
// gameplay.test.ts call stepEconomy without a version, which runs the legacy reducer; these run
// the modern one, and check the legacy one agrees wherever the rule did not change.
import { describe, expect, it } from "vitest";
import { createEconomy, createWallet, stepEconomy } from "../../../src/sim/economy/system.ts";
import { createHeat, createHeatStatus } from "../../../src/sim/heat/system.ts";
import { DEFAULT_CATALOG } from "../../../src/sim/player/catalog.ts";
import type { EconomyState, GameplayContext, GameplayEvent, GameplayFact, GameplaySite, HeatState, Wallet } from "../../../src/sim/player/types.ts";

type GameplayActor = GameplayContext["actors"][number];
const START = createWallet().cashCents;
const body = { id: "p", x: 0, y: 0, z: 0, speed: 0, mode: "foot" as const };
const ctx = (patch: Partial<GameplayContext> = {}): GameplayContext =>
  ({ ...DEFAULT_CATALOG, wave: 4, bodies: [body], actors: [], facts: [], commands: [], observations: [], missions: [], day: 0, month: 1, mode: "freeRoam", ...patch });
const fact = (sequence: number, kind: string, patch: Partial<GameplayFact> = {}): GameplayFact =>
  ({ id: `combat:${sequence}`, source: "combat", sequence, tick: 1, kind, playerId: "p", actorId: "bot", ...patch });
const grant = (id: number, kind: string, patch: Partial<GameplayEvent> = {}): GameplayEvent =>
  ({ id, tick: 1, kind, playerId: "p", targetId: "", amount: 0, detail: "", ...patch });
const withWallet = (patch: Partial<Wallet>): EconomyState => ({ ...createEconomy(), players: { p: { ...createWallet(), ...patch } } });
const heatOf = (threat: number, vcQuarters: number): HeatState => ({ ...createHeat(), players: { p: { ...createHeatStatus(0), threat, vcQuarters } } });
const modern = (state: EconomyState, context: GameplayContext, o: { grants?: GameplayEvent[]; heat?: HeatState; recovery?: GameplayEvent[]; activities?: GameplayEvent[] } = {}, version = 27): EconomyState =>
  stepEconomy(state, context, 1, o.grants ?? [], o.heat, o.recovery ?? [], o.activities ?? [], {}, {}, version);

describe("bounty payouts", () => {
  /** Melt one bad robot from a fresh wallet: the cash paid, and the bounty.paid event's amount. */
  const bounty = (actor: Partial<GameplayActor>, patch: Partial<GameplayContext> = {}, heat?: HeatState, version = 27): number => {
    const state = modern(createEconomy(), ctx({ actors: [{ id: "bot", firmware: "bad", ...actor } as GameplayActor], facts: [fact(1, "robot.heap")], ...patch }), { heat }, version);
    const paid = state.players.p!.cashCents - START;
    expect(state.events.filter(e => e.kind === "bounty.paid").map(e => [e.targetId, e.amount])).toEqual([["bot", paid]]);
    return paid;
  };

  it("pays $150 for a plain bad robot and $400 for an armoured one", () => {
    expect(bounty({})).toBe(15000);
    expect(bounty({ armoured: true })).toBe(40000);
  });

  it("scales with subtlety (25% a step, 1 to 5) and pays half again for one caught in the act", () => {
    expect([1, 2, 3, 4, 5].map(subtlety => bounty({ subtlety }))).toEqual([15000, 18750, 22500, 26250, 30000]);
    expect(bounty({ subtlety: 9 })).toBe(30000);
    expect(bounty({ subtlety: 0 })).toBe(15000);
    expect(bounty({ subtlety: 5, caughtInAct: true })).toBe(45000);
    expect(bounty({ armoured: true, subtlety: 5, caughtInAct: true })).toBe(120000);
  });

  it("applies the Doom Clock's pay factor, held to 0-5x", () => {
    expect(bounty({}, { doomPayFactor: 2 })).toBe(30000);
    expect(bounty({}, { doomPayFactor: 0.5 })).toBe(7500);
    expect(bounty({}, { doomPayFactor: 50 })).toBe(75000);
    expect(bounty({}, { doomPayFactor: -3 })).toBe(0);
  });

  it("adds 10% per VC star only while an associate is within 200 m to see it", () => {
    const watching = [{ playerId: "p", seenByBad: false, seenByAssociate: false, associateWithin200: true, protectedArea: false, fog: 0 }];
    expect(bounty({}, { observations: watching }, heatOf(0, 8))).toBe(18000);
    expect(bounty({}, { observations: watching }, heatOf(0, 0))).toBe(15000);
    expect(bounty({}, { observations: [{ ...watching[0]!, associateWithin200: false }] }, heatOf(0, 8))).toBe(15000);
  });

  it("a bounty also earns reputation (one more if caught in the act) and half a month of runway, capped at 18", () => {
    const run = (wallet: Partial<Wallet>, actor: Partial<GameplayActor>) =>
      modern(withWallet(wallet), ctx({ actors: [{ id: "bot", firmware: "bad", ...actor } as GameplayActor], facts: [fact(1, "robot.heap")] })).players.p!;
    expect(run({ runwayMonths: 10 }, {})).toMatchObject({ reputation: 51, runwayMonths: 10.5 });
    expect(run({ runwayMonths: 17.8, reputation: 99 }, { caughtInAct: true })).toMatchObject({ reputation: 100, runwayMonths: 18 });
  });

  it("the legacy (below v27) reducer pays the same bounties", () => {
    for (const actor of [{}, { armoured: true }, { subtlety: 3, caughtInAct: true }]) expect(bounty(actor, {}, undefined, 20)).toBe(bounty(actor));
  });

  it("pays each melted robot once, whichever player's fact arrives, and nothing to a player with no body", () => {
    const actors = [{ id: "bot", firmware: "bad" }, { id: "other", firmware: "bad" }] as GameplayActor[];
    const state = modern(createEconomy(), ctx({ actors, facts: [fact(1, "robot.heap"), fact(2, "robot.heap"), fact(3, "robot.heap", { actorId: "other" }), fact(4, "robot.heap", { playerId: "ghost" })] }));
    expect(state.players.p!.cashCents).toBe(START + 30000);
    expect(state.players.p!.paidActorIds).toEqual(["bot", "other"]);
    expect(state.players.ghost).toBeUndefined();
  });
});

describe("penalties, grants and recovery", () => {
  it("a wrong-target penalty takes dollars and 3 reputation (5 when flagged), and cash never goes below zero", () => {
    const hit = modern(createEconomy(), ctx({ facts: [fact(1, "economy.penalty", { amount: 250 })] })).players.p!;
    expect(hit).toMatchObject({ cashCents: START - 25000, reputation: 47 });
    const flagged = modern(createEconomy(), ctx({ facts: [fact(1, "economy.penalty", { amount: -250, detail: "reputation-5" })] })).players.p!;
    expect(flagged).toMatchObject({ cashCents: START - 25000, reputation: 45 });
    const broke = modern(withWallet({ cashCents: 1000, reputation: 2 }), ctx({ facts: [fact(1, "economy.penalty", { amount: 250 })] })).players.p!;
    expect(broke).toMatchObject({ cashCents: 0, reputation: 0 });
  });

  it("mission grants pay cash, runway and reputation inside their bounds and unlock items and safehouses once", () => {
    const grants = [grant(1, "mission.cash", { amount: 50000 }), grant(2, "mission.runway", { amount: 4 }), grant(3, "mission.reputation", { amount: 70 }),
      grant(4, "mission.unlock", { targetId: "flow-1" }), grant(5, "mission.unlock", { targetId: "safehouse:loft" }), grant(6, "mission.cash", { amount: Number.NaN })];
    const first = modern(withWallet({ runwayMonths: 16 }), ctx(), { grants });
    expect(first.players.p).toMatchObject({ cashCents: START + 50000, runwayMonths: 18, reputation: 100 });
    expect(first.players.p!.ownedItemIds).toEqual(["flow-1", "safehouse:loft"]);
    expect(first.players.p!.ownedSiteIds).toContain("loft");
    // The same grants seen again (the mission state keeps its events for a tick) pay nothing more.
    const again = modern(first, ctx(), { grants });
    expect(again.players.p!.cashCents).toBe(START + 50000);
    expect(again.players.p!.ownedItemIds).toEqual(["flow-1", "safehouse:loft"]);
  });

  it("activity cash is paid once per grant id", () => {
    const activities = [grant(1, "activity.cash", { amount: 12345 }), grant(2, "activity.failed", { amount: 999 })];
    const first = modern(createEconomy(), ctx(), { activities });
    expect(first.players.p!.cashCents).toBe(START + 12345);
    expect(modern(first, ctx(), { activities }).players.p!.cashCents).toBe(START + 12345);
    expect(modern(first, ctx(), { activities: [...activities, grant(3, "activity.cash", { amount: 5 })] }).players.p!.cashCents).toBe(START + 12350);
  });

  it("a down round keeps 80% of cash at 9 months, a bridge sets 6 months, an acqui-hire keeps 90% at full runway", () => {
    const start = withWallet({ cashCents: 100001, runwayMonths: 0 });
    expect(modern(start, ctx(), { recovery: [grant(1, "player.down")] }).players.p).toMatchObject({ cashCents: 80000, runwayMonths: 9 });
    expect(modern(start, ctx(), { recovery: [grant(1, "player.bridge")] }).players.p).toMatchObject({ cashCents: 100001, runwayMonths: 6 });
    expect(modern(start, ctx(), { recovery: [grant(1, "player.acqui-hired")] }).players.p).toMatchObject({ cashCents: 90000, runwayMonths: 18 });
    // Only on the tick it happened, and only once.
    expect(modern(start, ctx(), { recovery: [grant(1, "player.down", { tick: 0 })] }).players.p!.cashCents).toBe(100001);
    const once = modern(start, ctx(), { recovery: [grant(1, "player.down")] });
    expect(modern(once, ctx(), { recovery: [grant(1, "player.down")] }).players.p!.cashCents).toBe(80000);
  });
});

describe("property, sleep and repair", () => {
  const loft: GameplaySite = { id: "loft", kind: "safehouse", x: 0, y: 0, z: 0, radius: 10, wave: 4, priceCents: 150000 };
  const buy = (sequence: number) => ({ sequence, playerId: "p", kind: "buy" as const, targetId: loft.id, itemId: loft.id });

  it("buys a safehouse at its price only standing at it with the cash, and never twice", () => {
    const context = ctx({ sites: [loft], commands: [buy(1)] });
    const bought = modern(createEconomy(), context);
    expect(bought.players.p!.cashCents).toBe(START - 150000);
    expect(bought.players.p!.ownedSiteIds).toContain("loft");
    expect(bought.events.filter(e => e.kind === "property.purchased").map(e => [e.targetId, e.amount])).toEqual([["loft", 150000]]);
    const again = modern(bought, { ...context, commands: [buy(2)] });
    expect(again.players.p!.cashCents).toBe(START - 150000);
    expect(again.events).toEqual([]);
    const refused = (state: EconomyState, patch: Partial<GameplayContext>) => {
      const next = modern(state, { ...context, ...patch });
      expect(next.players.p!.ownedSiteIds).not.toContain("loft");
      expect(next.players.p!.cashCents).toBe(state.players.p?.cashCents ?? START);
    };
    refused(withWallet({ cashCents: 149999 }), {});
    refused(createEconomy(), { bodies: [{ ...body, x: 10.5 }] });
    refused(createEconomy(), { bodies: [{ ...body, speed: 4 }] });
    refused(createEconomy(), { wave: 3 });
    refused(createEconomy(), { sites: [{ ...loft, priceCents: undefined }] });
  });

  it("sleeping at an owned safehouse refills runway; not while hunted, and not at a place that is not yours", () => {
    const context = ctx({ sites: [loft], commands: [{ sequence: 1, playerId: "p", kind: "sleep", targetId: loft.id }] });
    const tired = withWallet({ runwayMonths: 3, ownedSiteIds: ["loft"] });
    const slept = modern(tired, context);
    expect(slept.players.p!.runwayMonths).toBe(18);
    expect(slept.events.map(e => e.kind)).toEqual(["player.slept"]);
    expect(modern(tired, context, { heat: heatOf(1, 8) }).players.p!.runwayMonths).toBe(18);
    expect(modern(tired, context, { heat: heatOf(2, 0) }).players.p!.runwayMonths).toBe(3);
    expect(modern(tired, context, { heat: heatOf(0, 9) }).players.p!.runwayMonths).toBe(3);
    expect(modern(withWallet({ runwayMonths: 3 }), context).players.p!.runwayMonths).toBe(3);
    expect(modern(tired, { ...context, bodies: [{ ...body, z: 11 }] }).players.p!.runwayMonths).toBe(3);
  });

  it("a garage repairs the car but is no place to sleep", () => {
    const garage: GameplaySite = { id: "bay", kind: "garage", x: 0, y: 0, z: 0, radius: 10, wave: 4 };
    const at = (kind: "sleep" | "repair") => modern(withWallet({ runwayMonths: 3 }), ctx({ sites: [garage], commands: [{ sequence: 1, playerId: "p", kind, targetId: garage.id }] }));
    expect(at("repair").events.map(e => [e.kind, e.targetId])).toEqual([["player.car-repair", "bay"]]);
    expect(at("sleep").players.p!.runwayMonths).toBe(3);
    expect(at("sleep").events).toEqual([]);
  });
});
