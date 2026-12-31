import { describe, expect, it } from "vitest";
import { createPavementMask } from "../../src/render/pavement.ts";
import type { RoadGraph } from "../../src/render/types.ts";
import type { TileCollider } from "../../src/sim/world.ts";

type Point = [number, number];
function road(points: Point[], widthM = 10): RoadGraph {
  return { version: 1, nodes: [{ id: "a", x: points[0]![0], z: points[0]![1] }, { id: "b", x: points.at(-1)![0], z: points.at(-1)![1] }],
    edges: [{ id: "road", a: "a", b: "b", kind: "residential", lanes: 2, oneway: false, widthM, points }] };
}

describe("pavement exclusion", () => {
  it("covers the road, sidewalks and padded end caps without masking nearby open land", () => {
    const mask = createPavementMask(road([[0, 0], [0, 30]]));
    expect(mask.contains(0, 15)).toBe(true);
    expect(mask.contains(8.25, 15)).toBe(true);
    expect(mask.contains(8.25, -8.25)).toBe(true);
    expect(mask.contains(8.3, 15)).toBe(false);
    expect(mask.contains(0, -8.3)).toBe(false);
  });

  it("covers curved segments, crossing streets and conservative junction corners", () => {
    const graph = road([[0, -40], [0, 0], [40, 0]]);
    graph.edges.push({ ...graph.edges[0]!, id: "cross", a: "b", b: "c", points: [[40, 0], [40, 40]] });
    graph.nodes.push({ id: "c", x: 40, z: 40 });
    const mask = createPavementMask(graph);
    expect(mask.contains(0, -30)).toBe(true);
    expect(mask.contains(30, 0)).toBe(true);
    expect(mask.contains(40, 30)).toBe(true);
    expect(mask.contains(54, 14)).toBe(true);
    expect(mask.contains(60, 20)).toBe(false);
  });

  it("detects a narrow crossing even when every triangle vertex is outside pavement", () => {
    const mask = createPavementMask(road([[0, -100], [0, 100]], 1));
    for (const p of [[-20, -10], [20, -10], [20, 10]] as Point[]) expect(mask.contains(...p)).toBe(false);
    expect(mask.intersectsTriangle([-20, -10], [20, -10], [20, 10])).toBe(true);
    expect(mask.intersectsTriangle([20, 20], [30, 20], [20, 30])).toBe(false);
  });

  it("handles concave buildings without filling their open courtyard", () => {
    const footprint: Point[] = [[0, 0], [10, 0], [10, 3], [3, 3], [3, 10], [0, 10]];
    const tile: TileCollider = { tileId: "building", ground: null, buildings: [{ id: "L", baseY: 0, topY: 10, footprint }] };
    const mask = createPavementMask(null, new Map([[tile.tileId, tile]]));
    expect(mask.contains(1, 8)).toBe(true);
    expect(mask.contains(8, 1)).toBe(true);
    expect(mask.contains(8, 8)).toBe(false);
    expect(mask.intersectsTriangle([5, 5], [8, 5], [5, 8])).toBe(false);
    expect(mask.intersectsTriangle([-1, -1], [20, -1], [-1, 20])).toBe(true);
    expect(mask.intersectsTriangle([2, 4], [4, 2], [4, 4])).toBe(true);
  });

  it("includes boundary and collinear contact, including at spatial-cell borders", () => {
    const mask = createPavementMask(null);
    mask.addPolygon([[100, 100], [110, 100], [110, 110], [100, 110]]);
    expect(mask.contains(100, 105)).toBe(true);
    expect(mask.intersectsTriangle([90, 100], [100, 100], [90, 90])).toBe(true);
    expect(mask.intersectsTriangle([90, 100], [110, 100], [90, 90])).toBe(true);
    expect(mask.intersectsTriangle([100, 105], [100, 105], [100, 105])).toBe(true);
    expect(mask.intersectsTriangle([90, 90], [90, 90], [90, 90])).toBe(false);
  });

  it("works without roads and snapshots polygons added after creation", () => {
    const mask = createPavementMask(undefined);
    expect(mask.contains(0, 0)).toBe(false);
    expect(mask.intersectsTriangle([0, 0], [1, 0], [0, 1])).toBe(false);
    const points: Point[] = [[0, 0], [3, 0], [3, 3], [0, 3], [0, 0]];
    mask.addPolygon(points); points[0]![0] = 999;
    expect(mask.contains(1, 1)).toBe(true);
    expect(mask.intersectsTriangle([-1, 1], [1, -1], [-1, -1])).toBe(true);
  });

  it("bounds malformed input and large indexing while keeping valid large masks correct", () => {
    const mask = createPavementMask(null);
    mask.addPolygon([[NaN, 0], [1, 0], [0, 1]]);
    mask.addPolygon([[0, 0], [1, 1], [2, 2]]);
    expect(mask.contains(0, 0)).toBe(false);
    expect(mask.contains(Infinity, 0)).toBe(false);
    expect(mask.intersectsTriangle([NaN, 0], [0, 0], [1, 1])).toBe(false);
    mask.addPolygon([[-9000, -9000], [9000, -9000], [9000, 9000], [-9000, 9000]]);
    expect(mask.contains(8000, 8000)).toBe(true);
    expect(mask.intersectsTriangle([-9500, -9500], [9500, -9500], [0, 9500])).toBe(true);
    expect(mask.contains(10000, 10000)).toBe(false);
  });

  it("does not invent junction pavement from invalid or zero-length road records", () => {
    const graph = road([[0, 0], [0, 0]]);
    graph.edges.push({ ...graph.edges[0]!, id: "invalid", points: [[NaN, 0], [10, 0]] });
    const mask = createPavementMask(graph);
    expect(mask.contains(0, 0)).toBe(false);
    expect(mask.intersectsTriangle([0, 0], [1, 0], [0, 1])).toBe(false);
  });

  it("stores only polygons overlapping supplied regions, including polygons added later", () => {
    const graph = road([[0, -20], [0, 20]]);
    graph.edges.push({ ...graph.edges[0]!, id: "remote", points: [[1000, -20], [1000, 20]] });
    const footprint: Point[] = [[900, 900], [910, 900], [910, 910], [900, 910]];
    const tile: TileCollider = { tileId: "remote", ground: null, buildings: [{ id: "B", baseY: 0, topY: 10, footprint }] };
    const regions: Array<[number, number, number, number]> = [[-10, -10, 10, 10]];
    const mask = createPavementMask(graph, new Map([[tile.tileId, tile]]), regions);
    regions[0]![0] = 2000;
    expect(mask.contains(0, 0)).toBe(true);
    expect(mask.contains(1000, 0)).toBe(false);
    expect(mask.contains(905, 905)).toBe(false);
    mask.addPolygon([[2, 2], [4, 2], [4, 4], [2, 4]]);
    mask.addPolygon([[2000, 2000], [2010, 2000], [2010, 2010], [2000, 2010]]);
    expect(mask.contains(3, 3)).toBe(true);
    expect(mask.contains(2005, 2005)).toBe(false);
    const empty = createPavementMask(graph, undefined, []);
    empty.addPolygon([[-2, -2], [2, -2], [2, 2], [-2, 2]]);
    expect(empty.contains(0, 0)).toBe(false);
    expect(empty.intersectsTriangle([-20, -20], [20, -20], [0, 20])).toBe(false);
  });

  it("answers as a test of every shape does, inside, on the edges and just outside", () => {
    let seed = 5;
    const roll = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const mask = createPavementMask(null), shapes: Point[][] = [];
    for (let i = 0; i < 60; i++) {
      // (stars with 3 to 9 corners: many of them hollow, some across the borders of the index)
      const [cx, cz] = [roll() * 400 - 200, roll() * 400 - 200], corners = 3 + Math.floor(roll() * 7);
      const shape = Array.from({ length: corners }, (_, k): Point => {
        const turn = (k / corners) * Math.PI * 2, reach = 4 + roll() * 30;
        return [cx + Math.sin(turn) * reach, cz + Math.cos(turn) * reach];
      });
      shapes.push(shape); mask.addPolygon(shape);
    }
    const inside = (x: number, z: number): boolean => shapes.some(shape => {
      let odd = false;
      for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
        const [ax, az] = shape[j]!, [bx, bz] = shape[i]!;
        if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) odd = !odd;
      }
      return odd;
    });
    /** Does a side of a shape pass within `most` metres of the place? */
    const nearSide = (x: number, z: number, most: number): boolean => shapes.some(shape => shape.some(([ax, az], i) => {
      const [bx, bz] = shape[(i + 1) % shape.length]!, dx = bx - ax, dz = bz - az;
      const along = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      return Math.hypot(ax + dx * along - x, az + dz * along - z) < most;
    }));
    let yes = 0, no = 0;
    for (let i = 0; i < 6000; i++) {
      const x = roll() * 480 - 240, z = roll() * 480 - 240, answer = inside(x, z);
      expect(mask.contains(x, z)).toBe(answer);
      // A tiny triangle beside the place touches the same shapes, and none where none is near.
      const tiny = mask.intersectsTriangle([x, z], [x + .01, z], [x, z + .01]);
      if (answer) expect(tiny).toBe(true);
      else if (!nearSide(x, z, .02)) { expect(tiny).toBe(false); no++; }
      yes += Number(answer);
    }
    expect(yes).toBeGreaterThan(600);
    expect(no).toBeGreaterThan(600);
    for (const shape of shapes) shape.forEach(([ax, az], i) => {
      const [bx, bz] = shape[(i + 1) % shape.length]!;
      expect(mask.contains(ax, az)).toBe(true);
      expect(mask.contains((ax + bx) / 2, (az + bz) / 2)).toBe(true);
    });
  });
});
