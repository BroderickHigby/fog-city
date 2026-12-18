// Plaza planter edges and canopy groups fitted to the city survey. All flower bed
// blades, folded canvas panels and lights share the building's existing draw batches.
import { Color } from 'three';
const rgb = (hex) => new Color(hex).toArray();
const edge = rgb(0xbab0a1),
  soil = rgb(0x483d30),
  bronze = rgb(0x514b40),
  brick = rgb(0xa7a29e);
const gold = rgb(0xffda81),
  honey = rgb(0xf2c974),
  light = rgb(0xffd493);
const grass = [0x344e2c, 0x566f43, 0x73884e, 0x465e34, 0x819957].map(rgb);
const south = [
  [-1009.4, -1151.7],
  [-1009.05, -1148.05],
  [-995.2, -1149.88],
  [-991.05, -1150.53],
];
const east = [
  [-991.05, -1150.53],
  [-980.65, -1152.02],
  [-980.95, -1159.69],
];

export function addCourts({
  solid,
  masonry,
  warm,
  floor,
  roundShades,
  squareShades,
}) {
  let seed = 1800;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  solid.polygon(
    [
      [-1010.22, -1153.63],
      ...south,
      ...east.slice(1),
      [-987.15, -1163.12],
      [-991.8, -1156.83],
      [-992, -1152.35],
      [-999.44, -1152.24],
      [-1008.2, -1157.03],
    ],
    floor + 0.1,
    rgb(0x9d9382),
  );
  for (const run of [south, east])
    for (let j = 1; j < run.length; j++) {
      const a = run[j - 1],
        b = run[j],
        dx = b[0] - a[0],
        dz = b[1] - a[1],
        len = Math.hypot(dx, dz);
      const nx = dz / len,
        nz = -dx / len;
      const pt = (t, y, offset) => [
        a[0] + dx * t + offset * nx,
        floor + y,
        a[1] + dz * t + offset * nz,
      ];
      masonry.beam(pt(0, -0.21, 0), pt(1, -0.21, 0), 0.34, 0.91, brick);
      solid.beam(pt(0, 0.7, 0), pt(1, 0.7, 0), 0.36, 0.046, edge);
      solid.beam(pt(0, 0.63, 0.46), pt(1, 0.63, 0.46), 0.68, 0.036, soil);
      const count = Math.round(len * 11);
      for (let k = 0; k < count; k++) {
        const t = (k + random() * 0.8) / count,
          offset = 0.26 + random() * 0.5;
        const [x, y, z] = pt(t, 0.65, offset),
          height = 0.3 + random() * 0.42;
        for (let leaf = 0; leaf < 9; leaf++) {
          const turn = random() * Math.PI * 2,
            rx = Math.cos(turn),
            rz = Math.sin(turn);
          const w = 0.018 + random() * 0.016,
            lean = 0.05 + random() * 0.22;
          const c = grass[Math.floor(random() * grass.length)];
          const tip = [
            x + rx * lean,
            y + height * (0.72 + 0.4 * random()),
            z + rz * lean,
          ];
          solid.tri(
            [x - rz * w, y, z + rx * w],
            [x + rz * w, y, z - rx * w],
            tip,
            c,
          );
        }
      }
      const lamps = Math.max(1, Math.round(len / 3));
      for (let k = 0; k < lamps; k++) {
        const t = (k + 0.5) / lamps,
          dt = 0.09 / len;
        solid.beam(
          pt(t - dt, 0.385, -0.171),
          pt(t + dt, 0.385, -0.171),
          0.018,
          0.13,
          bronze,
        );
        warm.beam(
          pt(t - dt * 0.76, 0.41, -0.184),
          pt(t + dt * 0.76, 0.41, -0.184),
          0.012,
          0.074,
          light,
        );
      }
    }
  const canopy = (coords, sides, radius, heading) => {
    const [x, z] = coords,
      peak = floor + 2.82,
      hem = peak - 0.45;
    solid.column(x, z, floor + 0.1, peak + 0.027, 0.026, 0.025, 8, bronze);
    const at = (phi, r, h) => [x + Math.cos(phi) * r, h, z + Math.sin(phi) * r];
    for (let i = 0; i < sides; i++) {
      const a = heading + (2 * Math.PI * i) / sides,
        b = a + (2 * Math.PI) / sides,
        m = (a + b) / 2;
      const outer = at(a, radius, hem),
        end = at(b, radius, hem),
        mid = at(m, radius * Math.cos(Math.PI / sides), hem - 0.055);
      const center = [x, peak, z],
        shade = i % 3 ? gold : honey;
      solid.tri(center, mid, outer, shade);
      solid.tri(center, end, mid, shade);
      solid.beam(
        [x, peak - 0.3, z],
        at(a, radius * 0.85, hem + 0.035),
        0.015,
        0.018,
        bronze,
      );
      solid.quad(
        outer,
        mid,
        [mid[0], hem - 0.095, mid[2]],
        [outer[0], hem - 0.055, outer[2]],
        shade,
      );
      solid.quad(
        mid,
        end,
        [end[0], hem - 0.055, end[2]],
        [mid[0], hem - 0.095, mid[2]],
        shade,
      );
    }
  };
  roundShades.forEach((p, i) => canopy(p, 8, 1.52, 0.12 + i * 0.19));
  squareShades.forEach((p, i) =>
    canopy(p, 4, 2.0, Math.PI * 0.25 + (i - 1) * 0.08),
  );
}
