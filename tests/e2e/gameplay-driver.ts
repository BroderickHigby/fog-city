// Input-only integration driver. Planning may inspect committed geometry and observed state;
// every change to a body, mission or wallet still goes through the production step function.
import {
  Action, DT, carBox, circleInBoxes, clamp, datan2, dodgeExtOf, segmentBlocked, segmentCrossesWall, circleBlocked, groundHeight,
  AGENT_SPEC, ROBOTAXI_BODY, createGameSystems, createFollowerState, stepVehicleFollower, step, wrapAngle,
  type Box, type InputFrame, type SimEvent, type SimInput, type SimState, type SimSystem, type World,
} from "../../src/sim/index.ts";

export interface Point { x: number; z: number }
export class GameplayDriver {
  readonly frames: InputFrame[] = [];
  /** Every event given to input(), in tick order: feed them with the frames (stepFrames(frames, events)). */
  readonly events: SimEvent[] = [];
  readonly systems: readonly SimSystem[];
  readonly world: World;
  readonly playerId: string;
  state: SimState;
  /** Retain the immutable pre-step snapshot so a safety failure is a one-tick reproduction. */
  previousState: SimState;
  constructor(world: World, state: SimState, playerId = "p1", systems = createGameSystems()) {
    this.world = world;
    this.state = state;
    this.previousState = state;
    this.playerId = playerId;
    this.systems = systems;
  }
  get body() {
    const player = this.state.players[this.playerId]!;
    return player.mode === "foot" ? player.foot! : player.car;
  }
  /** One tick of input; `events` (the game UI's commands, stamped with this tick) are recorded for the replay. */
  input(input: SimInput, events: readonly SimEvent[] = []): void {
    const frame = { [this.playerId]: input };
    this.frames.push(frame);
    this.events.push(...events);
    this.previousState = this.state;
    this.state = step(this.world, this.state, frame, events, this.systems);
    const clearance = dodgeExtOf(this.state);
    if (clearance.contacts !== 0 || clearance.failures !== 0) {
      throw new Error(`Unsafe physical step at tick ${this.state.tick}: ${JSON.stringify(clearance)}`);
    }
  }
  hold(ticks: number, actions = 0): void {
    for (let i = 0; i < ticks; i++) this.input({ throttle: 0, steer: 0, brake: 1, actions });
  }
  onFoot(): void {
    if (this.state.players[this.playerId]!.mode === "foot") return;
    for (let i = 0; i < 120 && Math.abs(this.body.speed) > .3; i++) this.hold(1);
    this.hold(1, Action.enterExit);
    if (this.state.players[this.playerId]!.mode !== "foot") throw new Error("No safe place to exit the car");
  }
  inCar(): void {
    const player = this.state.players[this.playerId]!;
    if (player.mode === "vehicle") return;
    this.walkTo(player.car, 2.8);
    this.hold(1, Action.enterExit);
    if (this.state.players[this.playerId]!.mode !== "vehicle") throw new Error("Could not enter the nearby car");
  }
  aim(target: Point, actions: number, ticks = 1): void {
    for (let i = 0; i < ticks; i++) {
      const body = this.body;
      const error = wrapAngle(datan2(target.x - body.x, -(target.z - body.z)) - body.heading);
      this.input({ throttle: 0, steer: clamp(error / (3 * DT), -1, 1), brake: 0, actions });
    }
  }
  driveTo(target: Point, stopDistance = 15, maxTicks = 7200): void {
    if (this.state.players[this.playerId]!.mode !== "vehicle") throw new Error("Driver needs the player's car");
    let follower = createFollowerState(this.body);
    let checkpoint = { x: this.body.x, z: this.body.z, hits: this.state.players[this.playerId]!.car.hits };
    for (let i = 0; i < maxTicks; i++) {
      const next = stepVehicleFollower(this.world, this.body, follower, { kind: "pursue", target, stopDistance, maxSpeed: 12 });
      follower = next.state;
      if (next.status === "arrived") return;
      this.input(next.input);
      if ((i + 1) % 120 === 0) {
        const travelled = Math.hypot(this.body.x - checkpoint.x, this.body.z - checkpoint.z);
        const hits = this.state.players[this.playerId]!.car.hits;
        if (travelled < 1 || hits > checkpoint.hits && travelled < 12) {
          throw new Error(`Driving made no safe progress at ${JSON.stringify(this.body)} toward ${JSON.stringify(target)}`);
        }
        checkpoint = { x: this.body.x, z: this.body.z, hits };
      }
    }
    throw new Error(`Driving timed out at ${JSON.stringify(this.body)} toward ${JSON.stringify(target)}`);
  }
  walkTo(target: Point, stopDistance = 3, maxTicks = 15000): void {
    this.onFoot();
    const plan = () => walkingRoute(this.world, this.body, target, stopDistance, [
      ...observedVehicleBoxes(this.state),
      ...(this.state.ext.agents?.list ?? []).filter(actor => actor.kind !== "robotaxi").map(actor => ({
        x: actor.x, z: actor.z, heading: 0,
        hl: actor.radius ?? AGENT_SPEC[actor.kind].radius,
        hw: actor.radius ?? AGENT_SPEC[actor.kind].radius,
      })),
    ]);
    // Traffic moves and geometry does not: boxed in by a queue, stand still as a person would
    // and plan again; with no route through the empty street either, fail at once.
    const planOrWait = () => routeOrWait(plan,
      () => walkingRoute(this.world, this.body, target, stopDistance, []), () => this.hold(60));
    let route = planOrWait();
    let waypoint = 0;
    let replans = 0;
    let checkpoint = { x: this.body.x, z: this.body.z };
    for (let i = 0; i < maxTicks; i++) {
      const body = this.body;
      if (Math.hypot(body.x - target.x, body.z - target.z) <= stopDistance) { this.hold(12); return; }
      while (waypoint < route.length - 1 && Math.hypot(body.x - route[waypoint]!.x, body.z - route[waypoint]!.z) < .35) waypoint++;
      const goal = route[waypoint]!;
      const error = wrapAngle(datan2(goal.x - body.x, -(goal.z - body.z)) - body.heading);
      // Sprint (brake held) while far; jog the last metres so a 7 m/s sprint (v11) cannot overshoot the stop.
      const far = Math.hypot(body.x - target.x, body.z - target.z) > stopDistance + 6;
      this.input({ throttle: Math.abs(error) < .65 ? 1 : 0, steer: clamp(error / ((far ? 2.2 : 3) * DT), -1, 1), brake: far ? 1 : 0, actions: 0 });
      if ((i + 1) % 120 === 0) {
        if (Math.hypot(this.body.x - checkpoint.x, this.body.z - checkpoint.z) < .5) {
          if (replans >= 4) throw new Error(`Walking made no progress after four consecutive replans at ${JSON.stringify(this.body)} toward ${JSON.stringify(target)}`);
          route = planOrWait();
          waypoint = 0;
          replans++;
        } else {
          // New traffic later in a long walk gets its own bounded recovery. The
          // overall input/tick budgets still cap the entire trip.
          replans = 0;
        }
        checkpoint = { x: this.body.x, z: this.body.z };
      }
    }
    throw new Error(`Walking timed out at ${JSON.stringify(this.body)} toward ${JSON.stringify(target)}`);
  }
}

/**
 * A walking plan that waits for traffic. `plan` routes round the traffic observed now; when it
 * finds nothing, `open` (the same search with no traffic) says whether the street itself is
 * passable. If it is, `wait` lets the sim run and the plan is tried again, at most `tries` times.
 * `open` throwing means committed geometry is the obstacle, which no wait clears.
 */
export function routeOrWait(plan: () => Point[], open: () => Point[], wait: () => void, tries = 20): Point[] {
  for (let attempt = 0; ; attempt++) {
    try { return plan(); }
    catch (error) {
      open();
      if (attempt >= tries) throw new Error(`Traffic kept every route closed through ${tries} waits: ${(error as Error).message}`);
      wait();
    }
  }
}

/** Accepted physical traffic, including full-size service vehicles and legacy taxis. */
export function observedVehicleBoxes(state: SimState): Box[] {
  return [
    ...Object.keys(state.players).sort().map(id => carBox(state.players[id]!.car)),
    ...(state.ext.agents?.list ?? []).filter(actor => actor.kind === "robotaxi").map(actor => ({
      x: actor.x, z: actor.z, heading: actor.heading,
      hl: actor.halfLength ?? ROBOTAXI_BODY.halfLength,
      hw: actor.halfWidth ?? ROBOTAXI_BODY.halfWidth,
    })),
  ];
}

/** Small bounded A* on committed ground geometry and observed traffic; never moves a body. */
export function walkingRoute(world: World, start: Point, target: Point, stopDistance: number, cars: readonly Box[]): Point[] {
  const size = 2, padding = 80;
  const minX = Math.min(start.x, target.x) - padding, maxX = Math.max(start.x, target.x) + padding;
  const minZ = Math.min(start.z, target.z) - padding, maxZ = Math.max(start.z, target.z) + padding;
  interface Node { x: number; z: number; cost: number; score: number; parent?: Node }
  const key = (x: number, z: number) => `${x},${z}`;
  const root: Node = { x: 0, z: 0, cost: 0, score: Math.hypot(start.x - target.x, start.z - target.z) };
  const pending = [root], best = new Map<string, number>([[key(0, 0), 0]]), closed = new Set<string>();
  const point = (n: { x: number; z: number }): Point => ({ x: start.x + n.x * size, z: start.z + n.z * size });
  while (pending.length && closed.size < 100000) {
    pending.sort((a, b) => b.score - a.score || b.x - a.x || b.z - a.z);
    const current = pending.pop()!, currentKey = key(current.x, current.z);
    if (closed.has(currentKey)) continue;
    closed.add(currentKey);
    const from = point(current);
    if (Math.hypot(from.x - target.x, from.z - target.z) <= stopDistance) {
      const route: Point[] = [];
      for (let n: Node | undefined = current; n; n = n.parent) route.push(point(n));
      return route.reverse();
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const x = current.x + dx!, z = current.z + dz!, id = key(x, z), to = point({ x, z });
      const cost = current.cost + Math.hypot(dx!, dz!) * size;
      if (closed.has(id) || cost >= (best.get(id) ?? Infinity) || to.x < minX || to.x > maxX || to.z < minZ || to.z > maxZ) continue;
      if (circleBlocked(world, to.x, to.z, .6) || segmentBlocked(world, from.x, from.z, to.x, to.z) ||
        circleInBoxes(to.x, to.z, .6, cars) || circleInBoxes((from.x + to.x) / 2, (from.z + to.z) / 2, .6, cars) ||
        segmentCrossesWall(world.walls, from.x, from.z, to.x, to.z) || Math.abs(groundHeight(world, from.x, from.z) - groundHeight(world, to.x, to.z)) > size) continue;
      best.set(id, cost);
      pending.push({ x, z, cost, score: cost + Math.hypot(to.x - target.x, to.z - target.z), parent: current });
    }
  }
  throw new Error(`No walkable route from ${JSON.stringify(start)} to ${JSON.stringify(target)}`);
}
