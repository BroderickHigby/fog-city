// The e2e walking driver boxed in by a traffic queue (seen once on CI, main 3c11a3e: the planner
// threw "No walkable route" from a spot that has a route when the cars are left out).
import { describe, expect, it } from "vitest";
import { loadWorld, worldExists } from "../helpers.ts";
import { routeOrWait, walkingRoute, type Point } from "./gameplay-driver.ts";

const route: Point[] = [{ x: 0, z: 0 }, { x: 2, z: 0 }];
const blocked = (): Point[] => { throw new Error("No walkable route"); };

describe("routeOrWait", () => {
  it("waits while traffic closes the route and returns the plan once it opens", () => {
    let waits = 0;
    const plan = () => waits < 3 ? blocked() : route;
    expect(routeOrWait(plan, () => route, () => { waits++; })).toBe(route);
    expect(waits).toBe(3);
  });
  it("does not wait when a route is there", () => {
    let waits = 0;
    expect(routeOrWait(() => route, blocked, () => { waits++; })).toBe(route);
    expect(waits).toBe(0);
  });
  it("fails at once when the street itself is closed", () => {
    let waits = 0;
    expect(() => routeOrWait(blocked, () => { throw new Error("geometry"); }, () => { waits++; })).toThrow("geometry");
    expect(waits).toBe(0);
  });
  it("gives up after the allowed waits and says traffic was the cause", () => {
    let waits = 0;
    expect(() => routeOrWait(blocked, () => route, () => { waits++; }, 5)).toThrow(/Traffic kept every route closed through 5 waits: No walkable route/);
    expect(waits).toBe(5);
  });
});

describe.skipIf(!worldExists("sf"))("walkingRoute in SF", () => {
  // Where the campaign driver stood on CI, and the Hot Desk it was walking to.
  const start = { x: -161.47450165309527, z: 198.7185462430925 }, desk = { x: -686.9910325202763, z: 554.9629264994953 };
  const { world } = loadWorld("sf", { roads: true });
  it("has a route with no traffic, and none when cars stand all round the walker", () => {
    expect(walkingRoute(world, start, desk, 18, []).length).toBeGreaterThan(100);
    const ring = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
      .map(([dx, dz]) => ({ x: start.x + dx! * 2, z: start.z + dz! * 2, heading: 0, hl: 1, hw: 1 }));
    expect(() => walkingRoute(world, start, desk, 18, ring)).toThrow("No walkable route");
  });
});
