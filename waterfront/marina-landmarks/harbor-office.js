// Former naval degaussing station at the north end of the Fillmore Street alignment.
// The DataSF footprint and SF Planning photo 10.15 determine the orientation and form.
import { rgb } from './geometry.js';
import { hipRoof, rectFrame, sash, wallRect } from './parts.js';

import { HARBOR_OFFICE_ID } from './replaced.mjs';
export { HARBOR_OFFICE_ID };
const site = rectFrame({
  nw: [-3894.68, -1309.54],
  ne: [-3884.28, -1311.21],
  se: [-3883.25, -1304.14],
  sw: [-3893.65, -1302.32],
});
const white = rgb(0xe3e1d6),
  trim = rgb(0xeeeae0),
  course = rgb(0xcccac1),
  foundation = rgb(0xa6a498),
  roof = rgb(0x925749);
const ring = (f) => [f.at(0, 0), f.at(f.W, 0), f.at(f.W, f.L), f.at(0, f.L)];

export function buildHarborOffice(kit, near, ground) {
  const floor = Math.max(...ring(site).map((p) => ground(...p))) + 0.12,
    eave = floor + 2.9;
  kit.matte.prism(ring(site), floor - 0.65, floor + 0.18, foundation);
  kit.matte.prism(ring(site), floor + 0.18, eave, white);
  for (const side of Object.values(site.sides)) {
    wallRect(kit.matte, side, 0, side.length, eave - 0.15, eave + 0.02, trim, 0.055);
    for (let y = floor + 0.33; y < eave - 0.17; y += 0.18)
      wallRect(near.matte, side, 0, side.length, y, y + 0.015, course, 0.015);
  }
  // The long east-west ridge sits over the four windows facing the Green.
  hipRoof(
    kit.matte,
    { at: (a, b) => site.at(b, a) },
    {
      a0: 0,
      a1: site.L,
      b0: 0,
      b1: site.W,
      eave: eave + 0.045,
      ridge: floor + 3.82,
      col: roof,
      over: 0.3,
    },
  );
  for (const face of ['south', 'north']) {
    for (const center of [1.25, 3.7, 6.12, 8.84])
      sash(kit, site.sides[face], center - 0.56, center + 0.56, floor + 1.07, eave - 0.32, trim, {
        cols: 1,
        rows: 1,
        bar: 0.072,
      });
  }
  const east = site.sides.east;
  wallRect(kit.matte, east, 0.82, 1.86, floor + 0.16, floor + 2.33, trim, 0.06);
  wallRect(near.matte, east, 0.9, 1.78, floor + 0.18, floor + 2.27, rgb(0x667678), 0.09);
  sash(kit, east, 3.3, 4.7, floor + 1.04, eave - 0.35, trim, { cols: 1, rows: 1 });
  const center = site.W * 0.6,
    mid = site.L / 2;
  const lantern = rectFrame({
    nw: site.at(center - 1.16, mid + 0.98),
    ne: site.at(center + 1.16, mid + 0.98),
    se: site.at(center + 1.16, mid - 0.98),
    sw: site.at(center - 1.16, mid - 0.98),
  });
  const sill = floor + 3.7,
    cap = floor + 4.96;
  kit.matte.prism(ring(lantern), sill - 0.32, cap, white);
  for (const side of Object.values(lantern.sides))
    sash(kit, side, 0.24, side.length - 0.24, sill + 0.23, cap - 0.16, trim, { cols: 1, rows: 1, bar: 0.065 });
  hipRoof(kit.matte, lantern, {
    a0: 0,
    a1: lantern.W,
    b0: 0,
    b1: lantern.L,
    eave: cap,
    ridge: floor + 5.49,
    col: roof,
    over: 0.22,
  });
  return { id: HARBOR_OFFICE_ID, storeys: 1, cupola: 5.49, footprint: ring(site) };
}
