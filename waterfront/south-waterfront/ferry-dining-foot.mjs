// Outdoor dining occupies the west plaza. The gaps at both ends lead to the
// aisle along the six arches. Player cars continue to use the street world.
import { meshGroundHeight } from '../../src/sim/world.ts';
import layout from '../../assets/blender/data/north-dining-patio.json' with { type: 'json' };

export function addDiningPatioParts(parts, world, part, point, rect) {
  const ground = (x, d) => meshGroundHeight(world, ...point(x, d));
  function piece(name, footprint, floor, low, high) {
    parts.push({ ...part('dining-' + name, footprint, floor + high), baseY: floor,
      underY: floor + low });
  }
  function box(name, x, d, width, depth, floor, low, high) {
    piece(name, rect(x - width / 2, x + width / 2, d - depth / 2, d + depth / 2), floor, low, high);
  }

  const r = layout.rails;
  function post(id, x, d, lit) {
    const floor = ground(x, d), half = lit ? r.postHalf : r.plainPostHalf;
    box('post-' + id, x, d, 2 * half, 2 * half, floor, 0, r.height);
    if (lit) {
      const cap = 2 * half * r.capHalfFactor;
      box('post-cap-' + id, x, d, cap, cap, floor, r.height, r.capHeight);
    }
  }
  function rail(id, x0, d0, x1, d1) {
    // Physics supports level height bands. Segment the sloping tubes so each
    // contact surface follows the rendered bar to within 15 millimetres.
    const g0 = ground(x0, d0), g1 = ground(x1, d1);
    const steps = Math.max(1, Math.ceil(Math.abs(g1 - g0) / .030));
    for (let j = 0; j < steps; j++) {
      const t = (j + .5) / steps;
      const x = x0 + (x1 - x0) * t, d = d0 + (d1 - d0) * t, floor = g0 + (g1 - g0) * t;
      for (const h of r.barCenters) {
        box('rail-' + id + '-' + j + '-' + h, x, d, Math.abs(x1 - x0) / steps || 2 * r.barHalf,
          Math.abs(d1 - d0) / steps || 2 * r.barHalf, floor, h - r.barHalf / 2, h + r.barHalf / 2);
      }
    }
  }
  const span = (r.north - r.south) / r.streetSections;
  for (let i = 0; i <= r.streetSections; i++) {
    const x = r.south + i * span;
    post('street-' + i, x, r.streetDepth, i % r.litPostEvery === 0 || i === r.streetSections);
    if (i < r.streetSections) rail('street-' + i, x, r.streetDepth, x + span, r.streetDepth);
  }
  for (const x of [r.south, r.north]) {
    const length = (r.endDepth - r.streetDepth) / r.endSections;
    for (let i = 1; i <= r.endSections; i++) {
      const d = r.streetDepth + i * length;
      post('end-' + x + '-' + i, x, d, i === r.endSections);
      rail('end-' + x + '-' + i, x, d - length, x, d);
    }
  }

  const pots = layout.planters;
  for (const [i, [x, d]] of pots.centers.entries()) {
    const outline = Array.from({length: 12}, (_, j) => {
      const a = j * Math.PI / 6;
      return point(x + pots.radius * Math.cos(a), d + pots.radius * Math.sin(a));
    });
    piece('planter-' + i, outline, ground(x, d), 0, pots.height);
  }
  const tables = layout.tables, chairs = layout.chairs;
  for (const [i, [x, d]] of tables.centers.entries()) {
    const label = 'table-' + i;
    const tableFloor = ground(x, d), underside = tableFloor + tables.height - tables.topThickness;
    box(label, x, d, tables.width, tables.depth, tableFloor, tables.height - tables.topThickness, tables.height);
    for (const end of [-1, 1]) {
      const legDepth = d + end * .31 * tables.depth, foot = ground(x, legDepth);
      box(label + '-pedestal-' + end, x, legDepth, .085, .12, foot, 0, underside - foot);
      box(label + '-foot-' + end, x, legDepth, tables.width * .80, .13, foot, .008, .08);
    }
    for (const side of [-1, 1]) {
      for (const end of [-1, 1]) {
        const cx = x + side * chairs.sideOffset, cd = d + end * chairs.depthOffset;
        const floor = ground(cx, cd), id = 'chair-' + i + '-' + side + '-' + end;
        box(id + '-seat', cx - side * .012, cd, chairs.width - .024, chairs.depth,
          floor, chairs.seatHeight - .032, chairs.seatHeight + .012);
        box(id + '-back', cx + side * (chairs.width / 2 - chairs.footHalf), cd,
          2 * chairs.footHalf, chairs.depth, floor, chairs.backLower, chairs.height);
      }
    }
  }
}
