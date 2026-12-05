// Demo Day through real controls (plans in Node against observed state; every change goes
// through the production step). Mirrors campaign-driver.ts.
import { MISSIONS } from "../../src/content/catalog.ts";
import { Action, DT, clamp, datan2, wrapAngle, type SimEvent, type SimInput } from "../../src/sim/index.ts";
import { dirIndex, pathPoint, type Dir } from "../../src/sim/roads.ts";
import { nearestSidewalkNode, shortestSidewalkRoute } from "../../src/sim/agents/navigation.ts";
import { runtimeCombatActors } from "../../src/sim/agents/runtime.ts";
import { missionPlace } from "../../src/sim/missions/system.ts";
import { TURNTABLES } from "../../src/sim/missions/mechanics/bell.ts";
import { GameplayDriver, type Point } from "./gameplay-driver.ts";

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
/** Thrown by input() to end the walk in on the tick the plaza scene is staged. */
const STAGED = new Error("Demo Day staged");
export class DemoDayDriver extends GameplayDriver {
  /** While set, the tick that stages the mission interrupts whatever the driver is doing (the walk in). */
  private untilStaged = false;
  override input(input: SimInput, events: readonly SimEvent[] = []): void {
    if (this.frames.length >= 70_000) throw new Error("Demo Day input budget exhausted");
    super.input(input, events);
    // (The actors join the tick after the step changes.)
    if (this.untilStaged && this.phase() !== "start" && runtimeCombatActors(this.state).some(actor => actor.id === this.alias("pusher"))) { this.untilStaged = false; throw STAGED; }
  }
  /** How many times the interrupt was lost and the mission retried (the game's "Try again"). */
  retries = 0;
  /** The tick the pusher first began its update (for the spec's timing check). */
  updateStartedTick?: number;
  /** The mission's "Try again", as the game's UI sends it: a gameplay command on the next tick. */
  retry(): void {
    for (let tick = 0; tick < 7200 && this.progress.status !== "retry"; tick++) this.hold(1);
    if (this.progress.status !== "retry") throw new Error(`Demo Day did not offer a retry (${this.phase()}, ${this.progress.status})`);
    while (this.state.tick + 1 < this.progress.deadlineTick) this.hold(1);
    const before = this.alias("pusher");
    this.input({ throttle: 0, steer: 0, brake: 1, actions: 0 }, [{ tick: this.state.tick + 1, kind: "gameplay.command", playerId: this.playerId,
      payload: { kind: "mission-retry", sequence: this.progress.commandSequence + 1 } }]);
    // The scene is staged afresh: new actors, bound to the aliases under the new attempt's ids.
    for (let tick = 0; tick < 600 && !(this.phase() === "interrupt" && this.alias("pusher") !== before && runtimeCombatActors(this.state).some(actor => actor.id === this.alias("pusher"))); tick++) this.hold(1);
    if (this.phase() !== "interrupt" || this.alias("pusher") === before) throw new Error(`Try again did not restage Demo Day (${this.phase()}, ${this.progress.status})`);
    this.retries++;
  }
  /** Test hook: called once with the state when the mission is staged. */
  onStaged?: (state: import("../../src/sim/index.ts").SimState) => void;
  get progress() { return this.state.ext.missions!.players[this.playerId]!; }
  phase(): string { return this.progress.stepId; }
  alias(alias: string): string {
    const bindings = this.state.ext.robots?.missionBindings ?? {};
    return bindings[`${this.playerId}:demo-day:${alias}`] ?? bindings[`demo-day:${alias}`] ?? `mission:demo-day:${alias}`;
  }
  actor(alias: string) {
    const id = this.alias(alias), actor = runtimeCombatActors(this.state).find(candidate => candidate.id === id);
    if (!actor) throw new Error(`Demo Day actor ${alias} (${id}) is missing at ${this.phase()}`);
    return actor;
  }
  /** Lane waypoints from the car to `target` along the shortest drivable road route (planning only). */
  roadRoute(target: Point): Point[] {
    const roads = this.world.roads;
    if (!roads) return [target];
    const nearest = (p: Point) => roads.nodes.reduce((best, n) => distance(n, p) < distance(roads.nodes[best]!, p) ? n.index : best, 0);
    // Start from the nearest node ahead: the follower drives forward, it does not U-turn.
    const fx = Math.sin(this.body.heading), fz = -Math.cos(this.body.heading);
    const ahead = roads.nodes.filter(n => (n.x - this.body.x) * fx + (n.z - this.body.z) * fz > 8);
    const start = (ahead.length ? ahead : roads.nodes).reduce((best, n) => distance(n, this.body) < distance(best, this.body) ? n : best).index, goal = nearest(target);
    const out = new Map<number, { edge: number; dir: Dir; to: number; cost: number }[]>();
    for (const e of roads.edges) {
      if (!e.drivable) continue;
      for (const dir of [1, -1] as const) {
        if (e.laneCount[dirIndex(dir)] < 1) continue;
        const from = dir === 1 ? e.a : e.b, to = dir === 1 ? e.b : e.a;
        const list = out.get(from) ?? []; list.push({ edge: e.index, dir, to, cost: e.center.len }); out.set(from, list);
      }
    }
    const best = new Map<number, number>([[start, 0]]), via = new Map<number, { edge: number; dir: Dir; from: number }>();
    const open = [start];
    while (open.length) {
      open.sort((a, b) => best.get(b)! - best.get(a)! || b - a);
      const node = open.pop()!;
      if (node === goal) break;
      for (const step of out.get(node) ?? []) {
        const cost = best.get(node)! + step.cost;
        if (cost < (best.get(step.to) ?? Infinity)) { best.set(step.to, cost); via.set(step.to, { edge: step.edge, dir: step.dir, from: node }); open.push(step.to); }
      }
    }
    if (!best.has(goal)) throw new Error("No drivable road route");
    const edges: { edge: number; dir: Dir }[] = [];
    for (let node = goal; node !== start;) { const v = via.get(node)!; edges.unshift(v); node = v.from; }
    const points: Point[] = [];
    for (const { edge, dir } of edges) {
      const lanes = roads.edges[edge]!.lanePaths[dirIndex(dir)]!, lane = lanes[lanes.length - 1]!;
      for (let at = 0; at < lane.len; at += 12) { const p = pathPoint(lane, at); points.push({ x: p.x, z: p.z }); }
      const end = pathPoint(lane, lane.len); points.push({ x: end.x, z: end.z });
    }
    points.push(target);
    return points;
  }
  /** Walk to `target` along the sidewalk graph, hop by hop (crosswalks included). */
  walkRoute(target: Point, stopDistance: number): void {
    this.onFoot();
    const graph = this.world.sidewalks;
    if (graph) {
      const route = shortestSidewalkRoute(graph, nearestSidewalkNode(graph, this.body), nearestSidewalkNode(graph, target));
      // Sprint through the sidewalk nodes without stopping at each; fall back to the planner when blocked.
      for (const id of route?.nodeIds ?? []) {
        const node = graph.nodeById.get(id)!;
        if (distance(this.body, target) <= stopDistance + 10) break;
        let last = distance(this.body, node), stuck = 0;
        for (let tick = 0; tick < 1200 && distance(this.body, node) > 3; tick++) {
          const body = this.body, error = wrapAngle(datan2(node.x - body.x, -(node.z - body.z)) - body.heading);
          this.input({ throttle: Math.abs(error) < .65 ? 1 : 0, steer: clamp(error / (2.2 * DT), -1, 1), brake: 1, actions: 0 });
          const now = distance(this.body, node);
          stuck = now > last - .02 ? stuck + 1 : 0; last = now;
          if (stuck > 45) {
            // Blocked: let the planner find a way round to this node. When it finds none (the
            // node sits behind a wall from here), carry on to the next node of the route.
            try { this.walkTo(node, 2.5, 3000); } catch (error) { if (!String(error).includes("No walkable route")) throw error; }
            break;
          }
        }
      }
    }
    this.walkTo(target, stopDistance, 6000);
  }
  /** Steer at a waypoint like a careful driver: slow for turns, never above 9 m/s. */
  steerTo(target: Point, stopDistance: number, maxTicks: number): void {
    let stalled = 0, backoffs = 0;
    for (let i = 0; i < maxTicks; i++) {
      const body = this.body, d = distance(body, target);
      if (d <= stopDistance) return;
      const error = wrapAngle(datan2(target.x - body.x, -(target.z - body.z)) - body.heading);
      // Inside the turning circle and beside it: the waypoint is passed.
      if (d <= stopDistance + 6 && Math.abs(error) > 1.1) return;
      stalled = Math.abs(body.speed) < .4 ? stalled + 1 : 0;
      if (stalled > 90 && backoffs >= 2) return; // Blocked twice: go round it via the next waypoint.
      if (stalled > 90) {
        backoffs++;
        // Nose against something (a queue, a kerb post): back off and try again.
        for (let k = 0; k < 50; k++) this.input({ throttle: -1, steer: clamp(-error * 2, -1, 1), brake: 0, actions: 0 });
        this.hold(10);
        stalled = 0;
        continue;
      }
      const want = Math.abs(error) > 0.9 ? 3 : Math.min(9, 2 + d);
      const speed = body.speed;
      this.input({ throttle: speed < want ? 1 : 0, steer: clamp(error * 2, -1, 1), brake: speed > want + 1.5 ? 1 : 0, actions: 0 });
    }
    throw new Error(`Steering timed out at ${JSON.stringify({ x: this.body.x, z: this.body.z })} toward ${JSON.stringify(target)}`);
  }
  driveRoute(target: Point, stopDistance: number): void {
    this.inCar();
    for (const point of this.roadRoute(target)) {
      if (distance(this.body, target) <= stopDistance) break;
      if (distance(this.body, point) < 6) continue;
      this.driveTo(point, 5, 1200);
    }
    this.steerTo(target, stopDistance, 1800);
    for (let i = 0; i < 180 && Math.abs(this.body.speed) > .2; i++) this.hold(1);
  }
  water(): number { return this.state.ext.combat?.players[this.playerId]?.water ?? 0; }
  refill(): void {
    const source = [...this.world.gameplay?.refills ?? []].filter(value => value.kind === "hydrant" || value.kind === "fountain")
      .sort((a, b) => distance(a, this.body) - distance(b, this.body))[0];
    if (!source) throw new Error("No fresh-water refill source");
    this.walkTo(source, source.radius * .6, 2400);
    this.hold(200, Action.interact);
    this.hold(1);
  }
  /** Spray `alias` until `done`, approaching and refilling as a player would. */
  sprayUntil(alias: string, done: () => boolean, budget = 3600): void {
    for (let tick = 0; tick < budget && !done(); tick++) {
      if (this.water() < .1) this.refill();
      const target = this.actor(alias);
      if (distance(this.body, target) > 7) { this.walkTo(target, 5, 1200); continue; }
      this.aim(target, Action.fire);
    }
    if (!done()) throw new Error(`Spraying ${alias} did not finish ${this.phase()}`);
  }
  play(): void {
    const mission = MISSIONS.find(value => value.id === "demo-day")!;
    const start = mission.steps[0]!;
    if (start.type !== "trigger" || start.event.kind !== "enterArea") throw new Error("Demo Day entry missing");
    if (this.phase() === "start") {
      // The scene is staged the tick the player comes within the plaza's 25 m. Since SIM_VERSION
      // 29 the pusher then waits for a founder within 20 m (agents/runtime.ts STAGE_AUDIENCE_M)
      // and updates the guest in plain view for 15 s: the walk in stops on the staging tick.
      this.untilStaged = true;
      try { this.walkRoute(missionPlace(start.event.place), 15); this.hold(6); }
      catch (error) { if (error !== STAGED) throw error; }
      finally { this.untilStaged = false; }
    }
    if (this.phase() !== "interrupt") throw new Error(`Plaza arrival did not stage Demo Day (${this.phase()})`);
    this.onStaged?.(this.state);
    this.onFoot();
    const pushing = () => (this.state.ext.combat?.attacks ?? []).some(a => a.kind === "forced-update" && a.attackerId === this.alias("pusher"));
    // (The guest's firmware flips the tick after the update lands; the mission moves on that tick.)
    const converted = () => this.actor("guest").firmware === "bad" || this.progress.status === "retry";
    const lost: string[] = [];
    for (;;) {
      const staged = { tick: this.state.tick, away: distance(this.body, this.actor("pusher")) };
      // Walk straight up to the stage, watching the pusher, as a player would. Nothing starts
      // until the founder is within 20 m; then the update begins, in view.
      if (!pushing() && !converted() && distance(this.body, this.actor("pusher")) > 12) this.walkTo(this.actor("pusher"), 12, 2400);
      for (let tick = 0; tick < 120 && !pushing() && !converted() && this.phase() === "interrupt"; tick++) this.aim(this.actor("pusher"), 0);
      if (this.phase() === "interrupt" && !pushing() && !converted()) throw new Error(`The update pusher never began its update with the founder ${distance(this.body, this.actor("pusher")).toFixed(1)} m away`);
      this.updateStartedTick ??= this.state.tick;
      // 15 s to get in range and rust the pusher before the update lands.
      if (pushing()) this.sprayUntil("pusher", () => this.phase() !== "interrupt" || converted(), 15 * 60);
      if (this.phase() === "melt") break;
      if (this.progress.status !== "retry") throw new Error(`Demo Day neither advanced nor offered Try again (${this.phase()}, ${this.progress.status})`);
      // The update landed first: the attempt ends at once and "Try again" comes 3 s later.
      lost.push(`staged at tick ${staged.tick} with the pusher ${staged.away.toFixed(1)} m away, converted by tick ${this.state.tick}`);
      if (lost.length > 2) throw new Error(`The forced update finished before the pusher could be sprayed, ${lost.length} times: ${lost.join("; ")}`);
      this.retry();
    }
    if (this.phase() !== "melt") throw new Error(`Interrupt did not advance (${this.phase()})`);
    this.sprayUntil("sticker", () => this.phase() !== "melt");
    this.sprayUntil("pusher", () => this.phase() !== "melt-pusher");
    this.hold(4);
    if (this.phase() !== "corner") throw new Error(`Melts did not reach the duel (${this.phase()})`);
    // Five stars: go to the turntable the HUD marks and ring in.
    const table = TURNTABLES.reduce((best, t) => distance(t, this.body) < distance(best, this.body) ? t : best);
    this.walkRoute(table, 3);
    this.hold(10);
    this.input({ throttle: 0, steer: 0, brake: 1, actions: Action.interact });
    this.hold(2);
    if (this.phase() !== "bell") throw new Error(`Interact at the turntable did not start the duel (${this.phase()})`);
    // The HUD says "Listen" then "Your turn": ring on each beat of the pattern.
    for (let tick = 0; tick < 6000 && this.phase() === "bell" && this.progress.status === "active"; tick++) {
      const duel = this.state.ext.missions!.bell?.duels[this.playerId];
      const due = duel?.phase === "response" ? duel.responseTicks[duel.ringIndex] : undefined;
      this.input({ throttle: 0, steer: 0, brake: 1, actions: due === this.state.tick + 1 ? Action.interact : 0 });
    }
    this.hold(6);
    if (!this.progress.completedIds.includes("demo-day")) throw new Error(`Demo Day did not complete (${this.phase()}, ${this.progress.status})`);
  }
}
