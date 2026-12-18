// Race Dax (race plan 2.4, test 4 "guard for the old path"): a tyre contact without `race` drives
// exactly as before the race tune existed, and a contact with a race tune stays inside the
// people-safety caps (22 m/s^2 of path turn, 1.2 rad/s above a crawl, 54 m/s).
import { describe, expect, it } from "vitest";
import { CAR, RACE_CONTACT, makeCar, stepCar } from "../../src/sim/car.ts";
import { buildWorld } from "../../src/sim/world.ts";
import { RACE_TURN_CAP, RACE_LATERAL_MARGIN, RACE_KICK_MAX, stepRaceDriving, type RaceTune, type RaceDrift } from "../../src/sim/race-driving.ts";
import type { TireContact } from "../../src/sim/reference-driving.ts";
import type { CarState, SimInput } from "../../src/sim/contract.ts";

const world = buildWorld([{ tileId: "wall", buildings: [{ id: "wall", footprint: [[60, -900], [62, -900], [62, 300], [60, 300]], baseY: 0, topY: 8 }], ground: null }]);
const contact = (extra: Partial<TireContact> = {}): TireContact => ({ capacity: [2.375, 2.6, 2.1, 2.375], halfTrack: .82, yawK2: 1.91, serviceBrake: true, quickReverse: true, arcadeCab: true, ...extra });
const run = (input: Omit<SimInput, "actions">, extra: Partial<TireContact>, start: Partial<CarState>, ticks = 150): CarState => {
  let c: CarState = { ...makeCar(0, 0, 0), ...start };
  for (let i = 0; i < ticks; i++) c = stepCar(world, c, { ...input, actions: 0 }, [], 1, [], CAR, 27, contact(extra));
  return c;
};
// Recorded on the build before the race tune (stage-race-m2-base, 2026-11-28), 150 ticks each.
const BEFORE: Record<string, Record<string, number>> = {"gas-steer":{"x":32.45932768657063,"z":-39.95199247180779,"heading":1.3929788376246295,"speed":25.886196727556648,"lateral":-1.0077466978208838,"yawRate":0.5477420905554683,"grip":1,"hits":0},"brake-steer":{"x":-14.412769728546325,"z":-32.8814763922176,"heading":-1.4475665935277153,"speed":5.896784721061248,"lateral":0.4472881405993564,"yawRate":-1.063353551137423,"grip":1,"hits":0},"handbrake":{"x":1.2921843090538232,"z":-34.67874192296703,"heading":1.4826335181305657,"speed":-0.00010429228524533318,"lateral":-3.1169073030656964,"yawRate":0.0039193416334571875,"grip":1,"hits":0},"kickdown":{"x":11.277965507382325,"z":-82.33753794286227,"heading":0.28518020416583095,"speed":36.18283523427056,"lateral":-0.2864930076408978,"yawRate":0.11134200778029482,"grip":1,"hits":0},"reverse":{"x":16.412969610592114,"z":7.645892532691655,"heading":-2.0709423534245377,"speed":-14.999999999999764,"lateral":-0.8718311076849519,"yawRate":-0.7987928317033041,"grip":1,"hits":0},"wall":{"x":59.03159986546105,"z":-70.3319087746331,"heading":6.88015859562352e-11,"speed":28.57245312126447,"lateral":1.5982494282535207e-19,"yawRate":0,"grip":1,"hits":1}};
const CASES: Array<[string, Omit<SimInput, "actions">, Partial<TireContact>, Partial<CarState>]> = [
  ["gas-steer", { throttle: 1, steer: .7, brake: 0 }, {}, { speed: 18 }],
  ["brake-steer", { throttle: 0, steer: -1, brake: 1 }, {}, { speed: 25 }],
  ["handbrake", { throttle: 0, steer: 1, brake: 1 }, { serviceBrake: false }, { speed: 22 }],
  ["kickdown", { throttle: 1, steer: .2, brake: 0 }, { kickdown: true }, { speed: 30 }],
  ["reverse", { throttle: -1, steer: .5, brake: 0 }, {}, { speed: 0 }],
  ["wall", { throttle: 1, steer: 0, brake: 0 }, {}, { speed: 30, x: 50, heading: .3 }],
];
const TAXI: RaceTune = { power: 1.72, brake: 10.4, lateral: 17, steer: 2.6, yaw: 3, yawAccel: 9, tire: 4.2, trail: .55, overdrive: 1.15, maxYaw: 1.2, maxSpeed: 54 };
const HOT: RaceTune = { ...TAXI, power: 2.15, brake: 12.8, lateral: 20, steer: 3.4, yaw: 3.9, yawAccel: 12, tire: 4.6 };

describe("race tune: the old path is unchanged", () => {
  for (const [name, input, extra, start] of CASES) {
    it(`${name}: today's arcade cab, bit for bit`, () => {
      const c = run(input, extra, start);
      const got = { x: c.x, z: c.z, heading: c.heading, speed: c.speed, lateral: c.lateral, yawRate: c.yawRate, grip: c.grip, hits: c.hits };
      expect(got).toEqual(BEFORE[name]);
      // (an absent race field and race: undefined are the same path)
      expect(run(input, { ...extra, race: undefined }, start)).toEqual(c);
    });
  }
});

describe("race tune: the race path", () => {
  it("drives differently with a race tune and stays deterministic", () => {
    const a = run({ throttle: 1, steer: .7, brake: 0 }, { race: TAXI }, { speed: 18 });
    const b = run({ throttle: 1, steer: .7, brake: 0 }, { race: TAXI }, { speed: 18 });
    expect(a).toEqual(b);
    expect(a).not.toEqual(run({ throttle: 1, steer: .7, brake: 0 }, {}, { speed: 18 }));
  });
  it("never turns the path harder than 22 m/s^2, nor faster than 1.2 rad/s above 8 m/s, and never passes 54 m/s", () => {
    expect(RACE_LATERAL_MARGIN * HOT.lateral).toBeLessThanOrEqual(RACE_TURN_CAP);
    for (const tune of [TAXI, HOT]) for (const speed of [8, 15, 25, 40, 53]) for (const steer of [-1, -.5, .5, 1]) for (const brake of [0, 1]) for (const throttle of [0, 1]) for (const handbrake of [false, true]) {
      let c: CarState = { ...makeCar(0, 0, 0), speed };
      for (let i = 0; i < 120; i++) {
        const before = c;
        const r = stepRaceDriving(c, { throttle, steer, brake, actions: 0 }, 1, 0, 0, contact({ serviceBrake: !handbrake }), tune);
        c = { ...c, ...r };
        const vx0 = Math.sin(before.heading) * before.speed + Math.cos(before.heading) * before.lateral, vz0 = -Math.cos(before.heading) * before.speed + Math.sin(before.heading) * before.lateral;
        const vx1 = Math.sin(c.heading) * c.speed + Math.cos(c.heading) * c.lateral, vz1 = -Math.cos(c.heading) * c.speed + Math.sin(c.heading) * c.lateral;
        const v = Math.sqrt(vx1 * vx1 + vz1 * vz1);
        expect(v).toBeLessThanOrEqual(tune.maxSpeed + 1e-9);
        if (v > 3) {
          const turn = Math.abs(vx1 * (vz1 - vz0) - vz1 * (vx1 - vx0)) / v * 60;
          expect(turn).toBeLessThanOrEqual(RACE_TURN_CAP + .2);
          if (v > 8 && !handbrake) expect(turn / v).toBeLessThanOrEqual(tune.maxYaw + .02);
        }
      }
    }
  });
  it("a glancing wall touch keeps .75 of the grip and does not bounce; today's cut to .4 stays without the race field", () => {
    const touch = (race?: RaceTune) => {
      let c: CarState = { ...makeCar(56, 0, 10 * Math.PI / 180), speed: 30 }, minGrip = 1, away = 0;
      for (let i = 0; i < 60; i++) {
        c = stepCar(world, c, { throttle: .5, steer: 0, brake: 0, actions: 0 }, [], 1, [], CAR, 27, contact(race ? { race } : {}));
        minGrip = Math.min(minGrip, c.grip);
        away = Math.min(away, Math.sin(c.heading) * c.speed + Math.cos(c.heading) * c.lateral);
      }
      return { minGrip, away, hits: c.hits };
    };
    const race = touch(TAXI), today = touch();
    expect(race.hits + today.hits).toBeGreaterThan(1);
    expect(race.minGrip).toBeGreaterThanOrEqual(RACE_CONTACT.glancingGrip);
    expect(today.minGrip).toBe(CAR.impactGrip);
    expect(race.away).toBeGreaterThanOrEqual(-1e-6);
  });
});

// Milestone M3: the drift, the boost thrust and the exit kick (race plan 2.4), and the race rear-end rule.
const pathOf = (c: Readonly<CarState>): { vx: number; vz: number } => ({
  vx: Math.sin(c.heading) * c.speed + Math.cos(c.heading) * c.lateral,
  vz: -Math.cos(c.heading) * c.speed + Math.sin(c.heading) * c.lateral,
});
describe("race tune M3: drift, boost and kick", () => {
  const drift = (side: number, line: number, slip = .49, exit = false, age = 1): RaceDrift => ({ side, slip, line, age, exit });
  it("a drift never turns the path harder than 22 m/s^2 nor faster than 1.2 rad/s above 8 m/s, nor passes 54 m/s", () => {
    for (const tune of [TAXI, HOT]) for (const speed of [10, 16, 24, 34, 46, 53]) for (const side of [-1, 1]) for (const line of [.7, 1, 1.3]) for (const throttle of [0, 1]) for (const thrust of [0, 12]) {
      let c: CarState = { ...makeCar(0, 0, 0), speed };
      for (let i = 0; i < 90; i++) {
        const before = pathOf(c);
        const r = stepRaceDriving(c, { throttle, steer: side * .5, brake: 0, actions: 0 }, 1, 0, 0, contact(), { ...tune, thrust, drift: drift(side, line, .49, false, i / 60) });
        c = { ...c, ...r };
        const after = pathOf(c), v = Math.hypot(after.vx, after.vz);
        expect(v).toBeLessThanOrEqual(tune.maxSpeed + 1e-9);
        if (v > 3) {
          const turn = Math.abs(after.vx * (after.vz - before.vz) - after.vz * (after.vx - before.vx)) / v * 60;
          expect(turn).toBeLessThanOrEqual(RACE_TURN_CAP + .2);
          if (v > 8) expect(turn / v).toBeLessThanOrEqual(tune.maxYaw + .02);
        }
      }
    }
  });
  it("the drift holds its slip angle and its speed on full gas, and the exit brings the slip back under 5 degrees in 0.35 s", () => {
    let c: CarState = { ...makeCar(0, 0, 0), speed: 22 };
    for (let i = 0; i < 120; i++) c = { ...c, ...stepRaceDriving(c, { throttle: 1, steer: .4, brake: 0, actions: 0 }, 1, 0, 0, contact(), { ...TAXI, drift: drift(1, 1, .4887, false, i / 60) }) };
    const slip = Math.atan2(-c.lateral, c.speed) * 180 / Math.PI, v = Math.hypot(c.speed, c.lateral);
    expect(slip).toBeGreaterThan(27); expect(slip).toBeLessThan(29);
    expect(v).toBeGreaterThan(21.2);
    let t = 0;
    while (Math.atan2(-c.lateral, c.speed) * 180 / Math.PI > 5 && t < 60) { c = { ...c, ...stepRaceDriving(c, { throttle: 1, steer: 0, brake: 0, actions: 0 }, 1, 0, 0, contact(), { ...TAXI, drift: drift(1, 1, 0, true) }) }; t++; }
    expect(t / 60).toBeLessThanOrEqual(.35);
  });
  it("boost thrust stays inside the drive limit and stops at the boost ceiling; the kick pays at most 9 m/s^2", () => {
    const step = (c: CarState, race: RaceTune): CarState => ({ ...c, ...stepRaceDriving(c, { throttle: 1, steer: 0, brake: 0, actions: 0 }, 1, 0, 0, contact(), race) });
    const at = (v: number, race: RaceTune): number => (step({ ...makeCar(0, 0, 0), speed: v }, race).speed - v) * 60;
    const plain = at(30, TAXI), boosted = at(30, { ...TAXI, thrust: 12, boostCeiling: 48 });
    expect(boosted).toBeGreaterThan(plain + 5);
    expect(boosted).toBeLessThanOrEqual(TAXI.brake + 1e-6);
    let c: CarState = { ...makeCar(0, 0, 0), speed: 46 };
    for (let i = 0; i < 600; i++) c = step(c, { ...TAXI, thrust: 6, boostCeiling: 48 });
    expect(c.speed).toBeLessThanOrEqual(48 + 1e-9);
    expect(c.speed).toBeGreaterThan(47.5);
    const kicked = at(20, { ...TAXI, kick: 50 }) - at(20, TAXI);
    expect(kicked).toBeLessThanOrEqual(RACE_KICK_MAX + 1e-6);
    expect(kicked).toBeGreaterThan(RACE_KICK_MAX - .5);
  });
  it("the same inputs give the same drift, bit for bit", () => {
    const go = (): CarState => {
      let c: CarState = { ...makeCar(0, 0, 0), speed: 24 };
      for (let i = 0; i < 200; i++) c = stepCar(world, c, { throttle: 1, steer: Math.sin(i / 23), brake: 0, actions: 0 }, [], 1, [], CAR, 27, contact({ race: { ...TAXI, thrust: i % 70 < 40 ? 6 : 0, drift: i > 30 && i < 150 ? drift(1, 1 + .3 * Math.sin(i / 23), .49, i > 130, (i - 30) / 60) : null } }));
      return c;
    };
    expect(go()).toEqual(go());
  });
  it("a race rear-end passes at most 30% of the closing speed and spins nothing; without the race field the old exchange stays", () => {
    const rearEnd = (race?: RaceTune): { passed: number; yaw: number } => {
      let c: CarState = { ...makeCar(0, 0, 0), speed: 20 };
      let contacts: { key: string; j: number; nx: number; nz: number; jt: number; tx: number; tz: number }[] = [];
      // (a car 10 m/s slower, 6 m ahead, met within half a second)
      for (let i = 0; i < 30 && !contacts.length; i++) {
        const bz = -6 - 10 * i / 60;
        const body = { key: "ahead", mass: 1500, x: 0, z: bz, vx: 0, vz: -10, box: { heading: 0, hl: 2.3, hw: .95 } };
        const obstacles = [-1.35, 0, 1.35].map((a) => ({ x: 0, z: bz - a, r: .95, person: false, body }));
        c = stepCar(world, c, { throttle: 0, steer: 0, brake: 0, actions: 0 }, obstacles as never, 1, contacts as never, CAR, 27, contact(race ? { race } : {}));
      }
      const k = contacts[0]!;
      return { passed: Math.hypot(-k.j * k.nx - k.jt * k.tx, -k.j * k.nz - k.jt * k.tz) / 1500 / 10, yaw: Math.abs(c.yawRate) };
    };
    const race = rearEnd(TAXI), today = rearEnd();
    expect(race.passed).toBeLessThanOrEqual(RACE_CONTACT.rearPass + 1e-9);
    expect(race.yaw).toBeLessThan(.01);
    expect(today.passed).toBeGreaterThan(.45);
  });
});
