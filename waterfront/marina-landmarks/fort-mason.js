// Fort Mason Center: the three pier sheds on their pile-supported decks, storehouses B-E with
// their elevated passages, and Building A. Form, bay counts and colours follow the NPS Historic
// Structure Report (1991); footprints are DataSF's; aprons are measured on the NAIP photo.
import { rgb } from './geometry.js';
import { rectFrame, wallRect, sash, rollDoor, shade, gableRoof, hipRoof } from './parts.js';
import { PIER_SHEDS, STOREHOUSES, STOREHOUSE_FORM, STOREHOUSE_BRIDGES, BUILDING_A } from './sites.mjs';
import { BUILDING_A_FLOOR, LOWER_MEADOW, LOWER_MEADOW_PATH } from '../landscape/fort-mason/lower-grade.mjs';
import { WALL_END, YARD, PIER_DOORS, createYard, deckToWall, yardAt, yardStalls } from './fort-mason-yard.mjs';
import { buildUpperFortMason } from './upper-fort-mason.js';
import { runSteps } from '../air-perf/steps.mjs';

const C = {
  wall: rgb(0xddd1b6), // warm painted concrete sampled against the ground-level frontage
  wallShade: rgb(0xc7bba1),
  trim: rgb(0x7c4138), // faded oxblood sash and metal
  door: rgb(0x8e4438),
  deck: rgb(0x9d988c),
  deckEdge: rgb(0x77726a),
  pile: rgb(0x4f4a43),
  bollard: rgb(0x3c3f42),
  roofRed: rgb(0x8d4b3c),
  roofGrey: rgb(0x8e8c84),
  monitor: rgb(0xd9cb98),
  copper: rgb(0x5f8f7c),
  solar: rgb(0x1d2a45),
  solarFrame: rgb(0x9ea3a8),
  tile: rgb(0x9a563f),
  tileRidge: rgb(0x8f4a31),
  dock: rgb(0xb8b0a0),
  asphalt: rgb(0x68625c),
  stall: rgb(0xdededa),
  awning: rgb(0x8a8f8f),
  stack: rgb(0x9a5a46),
  insignia: rgb(0xd8c27a),
  lantern: rgb(0x222629),
};

function pier(kit, near, def, ground, D, report) {
  const f = rectFrame(def);
  const { W, L } = f;
  const south = deckToWall(def);
  const [aw, ae, an] = def.apron;
  const P = (a, b, y) => { const p = f.at(a, b); return [p[0], y, p[1]]; };
  const A0 = -aw, A1 = W + ae, B0 = -south, B1 = L + an;
  report.push({ id: def.id, deckTop: +D.toFixed(2), deckSouth: +south.toFixed(1), width: +W.toFixed(1), length: +L.toFixed(1) });

  // Deck slab and its fascia beam.
  const slab = [[A0, B0], [A1, B0], [A1, B1], [A0, B1]].map(([a, b]) => f.at(a, b));
  kit.matte.prism(slab, D - 0.95, D, C.deckEdge, { top: C.deck, bottom: shade(C.deckEdge, 0.45) });
  // Bulkhead under the landward end, down to the drawn ground, so the deck never floats.
  const head = [[A0, B0], [A1, B0], [A1, B0 + 1.2], [A0, B0 + 1.2]].map(([a, b]) => f.at(a, b));
  kit.matte.prism(head, Math.min(...head.map(([x, z]) => ground(x, z))) - 0.3, D - 0.9, C.deckEdge, { top: false });
  // Kerb along the water edges.
  for (const [a0, b0, a1, b1] of [[A0, 0, A0, B1], [A1, 0, A1, B1], [A0, B1, A1, B1]]) {
    const p = f.at(a0, b0), q = f.at(a1, b1);
    kit.matte.beam(p[0], D, p[1], q[0], D, q[1], 0.35, 0.22, C.deckEdge);
  }
  // Piles: two rows inside each long edge, the end bent, and a sparse field under the deck.
  for (let b = B0 + 1.2; b <= B1 - 0.4; b += 3.6) {
    for (const a of [A0 + 0.5, A0 + 2.4, A1 - 0.5, A1 - 2.4]) { const [x, z] = f.at(a, b); kit.matte.cylinder(x, -1.6, z, 0.32, D - 0.95 + 1.6, C.pile, 7, false); }
  }
  for (let a = A0 + 4.5; a <= A1 - 4.5; a += 4.2) {
    const [x, z] = f.at(a, B1 - 0.5); kit.matte.cylinder(x, -1.6, z, 0.32, D - 0.95 + 1.6, C.pile, 7, false);
    for (let b = B0 + 3; b < B1 - 3; b += 8.4) { const [px, pz] = f.at(a, b); kit.matte.cylinder(px, -1.6, pz, 0.3, D - 0.95 + 1.6, C.pile, 6, false); }
  }
  // Bollards on the aprons.
  for (let b = 6; b < B1 - 2; b += 12) for (const a of [A0 + 0.5, A1 - 0.6]) { const [x, z] = f.at(a, b); near.metal.cylinder(x, D, z, 0.22, 0.55, C.bollard, 8); }

  // Shed. Heights are absolute from here on.
  const E = D + def.eave, R = D + def.ridge, M = D + def.monitor, par = 0.6;
  const wallT = 0.45;
  const roof = def.solar || def.id === 'pier-1' ? C.roofRed : C.roofGrey;
  const lift = (h) => (a, b, k) => { const p = f.at(a, b); return [p[0], h(k), p[1]]; };
  // Long walls with their parapets.
  for (const a of [0, W - wallT]) {
    kit.matte.extrude([[a, D], [a + wallT, D], [a + wallT, E + par], [a, E + par]], (p, y, k) => { const q = f.at(p, L * k); return [q[0], y, q[1]]; }, C.wall);
  }
  // End walls: gabled, parapet over the roof line, raised apex block, insignia medallion.
  for (const [b0, b1, out] of [[0, wallT, 'south'], [L - wallT, L, 'north']]) {
    const prof = [[0, D], [W, D], [W, E + par], [W / 2, R + par], [0, E + par]];
    kit.matte.extrude(prof, (a, y, k) => { const q = f.at(a, b0 + (b1 - b0) * k); return [q[0], y, q[1]]; }, C.wall);
    const bw = Math.min(8, W * 0.28);
    kit.matte.extrude([[W / 2 - bw / 2, R - 1.2], [W / 2 + bw / 2, R - 1.2], [W / 2 + bw / 2, R + par + 1.1], [W / 2 - bw / 2, R + par + 1.1]],
      (a, y, k) => { const q = f.at(a, b0 - 0.15 + (b1 - b0 + 0.3) * k); return [q[0], y, q[1]]; }, C.wall);
    const side = f.sides[out];
    const cy = R - 1.9, cs = W / 2;
    const ring = [];
    for (let i = 0; i < 14; i++) { const t = (i / 14) * Math.PI * 2; ring.push([cs + Math.cos(t) * 1.15, cy + Math.sin(t) * 1.15]); }
    near.matte.polygonFacing(ring.map(([s, y]) => { const p = side.at(s, 0.2); return [p[0], y, p[1]]; }), C.insignia, side.out);
  }
  // Roof slab between the end walls, the monitor (clerestory) along the ridge, vents.
  gableRoof(kit.matte, f, { a0: 0, a1: W, b0: wallT, b1: L - wallT, eave: E, ridge: R, col: roof });
  const mw = def.monitorWidth, slope = (R - E) / (W / 2);
  for (const [r0, r1] of def.monitorRuns) {
    const b0 = L * r0, b1 = L * r1, base = R - slope * (mw / 2) - 0.2;
    kit.matte.extrude([[W / 2 - mw / 2, base], [W / 2 + mw / 2, base], [W / 2 + mw / 2, M - 0.55], [W / 2, M], [W / 2 - mw / 2, M - 0.55]],
      (a, y, k) => { const q = f.at(a, b0 + (b1 - b0) * k); return [q[0], y, q[1]]; }, C.monitor);
    // Clerestory glazing both sides of the monitor.
    for (const sgn of [-1, 1]) {
      const side = { at: (s, o = 0) => f.at(W / 2 + sgn * (mw / 2 + o), s), out: [f.u[0] * sgn, 0, f.u[1] * sgn] };
      for (let b = b0 + 0.6; b + 2.6 < b1; b += 3.2) sash(near, side, b, b + 2.6, R + 0.15, M - 0.85, C.trim, { cols: 3, rows: 1 });
    }
    gableRoof(kit.matte, f, { a0: W / 2 - mw / 2 - 0.3, a1: W / 2 + mw / 2 + 0.3, b0, b1, eave: M - 0.6, ridge: M + 0.05, thick: 0.18, col: shade(roof, 0.9) });
  }
  if (def.vents) for (let i = 0; i < def.vents; i++) {
    const [x, z] = f.at(W / 2, L * (0.08 + (0.84 * i) / (def.vents - 1)));
    near.metal.cylinder(x, M, z, 0.55, 1.1, C.copper, 8);
    near.metal.cylinder(x, M + 1.1, z, 0.85, 0.25, C.copper, 8);
  }
  if (def.solar) {
    const roofY = (a) => E + (R - E) * (1 - Math.abs(a - W / 2) / (W / 2)) + 0.28 + 0.12;
    for (const [a0, a1] of [[0.1, 0.42], [0.58, 0.9]]) for (const [b0, b1] of [[0.07, 0.47], [0.53, 0.93]]) {
      const pts = [[W * a0, L * b0], [W * a1, L * b0], [W * a1, L * b1], [W * a0, L * b1]].map(([a, b]) => { const q = f.at(a, b); return [q[0], roofY(a), q[1]]; });
      near.matte.quadFacing(pts[0], pts[1], pts[2], pts[3], C.solar, [0, 1, 0]);
    }
  }
  if (def.radar) {
    const [x, z] = f.at(W / 2, L - 6);
    for (const [dx, dz] of [[-0.9, -0.9], [0.9, -0.9], [0.9, 0.9], [-0.9, 0.9]]) near.metal.rod([x + dx, R, z + dz], [x + dx * 0.3, R + 5, z + dz * 0.3], 0.08, C.trim, 5);
    near.metal.box(x, R + 5, z, 3.8, 0.5, 0.6, Math.atan2(f.u[0], -f.u[1]), C.lantern);
  }

  // Long sides: bays with roll-up doors, factory sash and the clerestory band.
  const bayL = L / def.bays.side;
  for (const name of ['west', 'east']) {
    const side = f.sides[name];
    const doors = name === 'east' || def.westDoors;
    for (let i = 0; i < def.bays.side; i++) {
      const s0 = i * bayL + 0.5, s1 = (i + 1) * bayL - 0.5;
      const door = doors && (def.sideDoors === 'alternate' ? i % 2 === 0 : i % 2 === 1);
      if (door) {
        rollDoor(near, side, s0 + 0.4, s1 - 0.4, D, D + 4.6, C.door);
        sash(near, side, s0 + 0.4, s1 - 0.4, D + 5.2, D + 6.8, C.trim, { cols: 4, rows: 1 });
      } else sash(near, side, s0 + 0.5, s1 - 0.5, D + 1.4, D + 4.4, C.trim, { cols: 4, rows: 3 });
      sash(near, side, s0 + 0.3, s1 - 0.3, E - 2.5, E - 0.7, C.trim, { cols: 4, rows: 2 });
      if (i > 0) wallRect(kit.matte, side, i * bayL - 0.22, i * bayL + 0.22, D, E + par, C.wallShade, 0.1);
    }
  }
  // South (landward) elevation: storeys, doors, arched top band. North: doors and windows.
  for (const name of ['south', 'north']) {
    const side = f.sides[name], n = def.bays[name], bay = W / n;
    const stories = name === 'south' ? def.southStories : 2;
    for (let i = 0; i < n; i++) {
      const s0 = i * bay + 0.6, s1 = (i + 1) * bay - 0.6, mid = i === Math.floor(n / 2) || (n % 2 === 0 && i === n / 2 - 1);
      const door = def.id === 'pier-3' ? mid : def.id === 'pier-1' ? (mid && name === 'south') : true;
      if (def.id === 'pier-2' && name === 'south' && i < n - 1) {
        // Gateway Pavilion's restored plaza entrance replaces the former loading doors.
        wallRect(near.matte, side, s0, s1, D, D+5.24, C.trim, .025);
        sash(near, side, s0+.16, s1-.16, D+.24, D+4.5, C.trim, {cols:4, rows:3, bar:.105});
        for (const k of [1/3,2/3]) wallRect(near.metal,side,s0+(s1-s0)*k-.04,s0+(s1-s0)*k+.04,D+.25,D+4.5,C.trim,.094);
      }
      else if (door) rollDoor(near, side, s0 + 0.3, s1 - 0.3, D, D + (def.id === 'pier-3' && name === 'south' ? 8.2 : 4.8), C.door);
      else sash(near, side, s0 + 0.5, s1 - 0.5, D + 1.2, D + 3.8, C.trim, { cols: 3, rows: 2 });
      if (stories >= 2 && D + 7.8 < E - 2.6 && !(def.id === 'pier-3' && mid && name === 'south')) sash(near, side, s0 + 0.4, s1 - 0.4, D + 5.6, D + 7.8, C.trim, { cols: 4, rows: 2 });
      if (i > 0) wallRect(kit.matte, side, i * bay - 0.25, i * bay + 0.25, D, E + par, C.wallShade, 0.1);
    }
    // Sill course.
    wallRect(kit.matte, side, -0.1, W + 0.1, D + 5.0, D + 5.25, C.wallShade, 0.14);
    // Top-storey windows whose curved heads form one segmental arch across the gable, under the
    // insignia (report p. 20).
    const crown = Math.max(E - 0.3, R - 3.3), spring = E - 1.1, sill = Math.min(spring - 1.4, E - 2.4);
    archBand(near, side, W * 0.08, W * 0.92, sill, spring, crown, Math.max(6, n * 2), C.trim);
  }
  if (def.id === 'pier-2') {
    const mast = rgb(0xb7bbb5);
    for (const [a, poleY, color] of [[-1.65,E-2.2,rgb(0x3c6575)],[W/2,R+1.15,rgb(0x9b3a39)],[W+1.72,E-.5,rgb(0x355565)]]) {
      const atop = a===W/2;
      const [x,z]=f.at(a,atop?.07:-1.15), top=poleY+4.1;
      const base=atop?R+1.15:D;
      near.metal.cylinder(x,base,z,.052,top-base,mast,7);
      if(!atop) near.matte.cylinder(x,base,z,.14,.14,C.deckEdge,8);
      const length=a===W/2?2.25:1.7;
      const p=[x,top-.19,z],q=[x+length*.54,top-.38,z+.21],r=[x+length,top-.26,z+.48];
      for (const normal of [[0,0,1],[0,0,-1]]) {
        near.matte.quadFacing(p,q,[q[0],q[1]-.83,q[2]],[p[0],p[1]-.83,p[2]],color,normal);
        near.matte.quadFacing(q,r,[r[0],r[1]-.75,r[2]],[q[0],q[1]-.83,q[2]],color,normal);
      }
    }
  }
}

/** A band of windows from s0 to s1 whose heads follow one segmental arch (spring -> crown). */
function archBand(kit, side, s0, s1, sill, spring, crown, n, frame) {
  const mid = (s0 + s1) / 2, half = (s1 - s0) / 2;
  const head = (s) => spring + (crown - spring) * Math.sqrt(Math.max(0, 1 - ((s - mid) / half) ** 2));
  const P = (s, y, o) => { const q = side.at(s, o); return [q[0], y, q[1]]; };
  for (let i = 0; i < n; i++) {
    const a = s0 + ((s1 - s0) * i) / n, b = s0 + ((s1 - s0) * (i + 1)) / n;
    kit.glass.quadFacing(P(a, sill, 0.03), P(b, sill, 0.03), P(b, head(b), 0.03), P(a, head(a), 0.03), GLASS_DARK, side.out);
    wallRect(kit.metal, side, b - 0.07, b + 0.07, sill, head(b), frame, 0.07);
    // Arched head trim.
    kit.metal.quadFacing(P(a, head(a), 0.08), P(b, head(b), 0.08), P(b, head(b) + 0.22, 0.08), P(a, head(a) + 0.22, 0.08), frame, side.out);
  }
  wallRect(kit.metal, side, s0 - 0.07, s0 + 0.07, sill, spring, frame, 0.07);
  wallRect(kit.metal, side, s0, s1, sill - 0.08, sill, frame, 0.07);
  wallRect(kit.metal, side, s0, s1, sill + 1.0, sill + 1.07, frame, 0.075);
}
const GLASS_DARK = rgb(0x28323a);

function storehouse(kit, near, def, ground) {
  const f = rectFrame(def);
  const { W, L } = f;
  const F = STOREHOUSE_FORM;
  const corners = [def.nw, def.ne, def.se, def.sw];
  const base = Math.min(...corners.map(([x, z]) => ground(x, z)));
  const E = base + F.eave, R = base + F.ridge;
  // Use the same fitted wall planes for the concrete and the sash. A small survey skew can
  // otherwise put the glazing behind the concrete partway along the long elevation.
  const ring = [f.at(0,0), f.at(W,0), f.at(W,L), f.at(0,L)];
  kit.matte.prism(ring, base - 0.4, E, C.wall, { top: shade(C.wall, 0.6) });
  // Sill courses between the storeys and a cornice under the eaves.
  for (const y of [base + F.sill[0], base + F.sill[1]]) for (const s of Object.values(f.sides)) wallRect(kit.matte, s, -0.12, s.length + 0.12, y, y + 0.22, C.wallShade, 0.12);
  hipRoof(kit.matte, f, { a0: 0, a1: W, b0: 0, b1: L, eave: E, ridge: R, col: C.tile, over: 0.85 });
  // Ridge caps and the one-bay roof monitor at the centre.
  const rb = Math.max(W / 2 + 0.85, 0), [x0, z0] = f.at(W / 2, rb - 0.85), [x1, z1] = f.at(W / 2, L - rb + 0.85);
  near.matte.beam(x0, R, z0, x1, R, z1, 0.5, 0.18, C.tileRidge);
  {
    const mf = rectFrame({ sw: f.at(W / 2 - 2.6, L / 2 - 2.7), se: f.at(W / 2 + 2.6, L / 2 - 2.7), ne: f.at(W / 2 + 2.6, L / 2 + 2.7), nw: f.at(W / 2 - 2.6, L / 2 + 2.7) });
    kit.matte.prism([mf.at(0, 0), mf.at(mf.W, 0), mf.at(mf.W, mf.L), mf.at(0, mf.L)], R - 1.4, base + F.monitorTop - 0.9, C.wall);
    for (const s of Object.values(mf.sides)) wallRect(near.glass, s, 0.6, s.length - 0.6, base + F.monitorTop - 1.8, base + F.monitorTop - 1.05, rgb(0x30383c), 0.03);
    hipRoof(kit.matte, mf, { a0: 0, a1: mf.W, b0: 0, b1: mf.L, eave: base + F.monitorTop - 0.9, ridge: base + F.monitorTop + 0.6, col: C.tile, over: 0.4 });
  }
  // Windows: twelve bays on the long sides, three on the ends, three storeys.
  const storey = [[base + 1.5, base + 3.6], [base + 5.9, base + 8.2], [base + 10.4, base + 12.7]];
  for (const [name, bays] of [['west', 12], ['east', 12], ['south', 3], ['north', 3]]) {
    const side = f.sides[name], bay = side.length / bays;
    for (let i = 0; i < bays; i++) {
      const c = (i + 0.5) * bay;
      storey.forEach(([y0, y1], k) => {
        if (k === 0 && (name === 'west' || name === 'east') && i % 3 === 1) {
          // Warehouse doors on the loading docks, under corrugated awnings.
          rollDoor(near, side, c - 1.6, c + 1.6, base + F.dock, base + 4.2, C.door);
        } else sash(near, side, c - 0.95, c + 0.95, y0, y1, C.trim, { cols: 2, rows: 4, bar: 0.06 });
      });
    }
    if (name === 'west' || name === 'east') {
      // Loading dock and the awning along it.
      const p0 = side.at(-0.6, 0), p1 = side.at(side.length + 0.6, 0), q0 = side.at(-0.6, F.dockWidth), q1 = side.at(side.length + 0.6, F.dockWidth);
      kit.matte.prism([p0, p1, q1, q0], base - 0.4, base + F.dock, C.dock);
      const a0 = side.at(0.4, 0), a1 = side.at(side.length - 0.4, 0), b0 = side.at(0.4, F.dockWidth + 0.4), b1 = side.at(side.length - 0.4, F.dockWidth + 0.4);
      near.metal.quadFacing([a0[0], base + 4.9, a0[1]], [a1[0], base + 4.9, a1[1]], [b1[0], base + 4.35, b1[1]], [b0[0], base + 4.35, b0[1]], C.awning, [0, 1, 0]);
      near.metal.quadFacing([a0[0], base + 4.88, a0[1]], [a1[0], base + 4.88, a1[1]], [b1[0], base + 4.33, b1[1]], [b0[0], base + 4.33, b0[1]], shade(C.awning, 0.6), [0, -1, 0]);
    }
  }
  // The building letter painted on the north end, as in the report's photographs.
  letter(near.paint, f.sides.north, def.letter, W / 2, base + 9.6, 1.6, C.trim);
  return base;
}

/** Stroke letters B, C, D, E on a 2 x 3 grid (s across, y up). */
const STROKES = {
  B: [[0, 0, 0, 3], [0, 3, 1.5, 3], [1.5, 3, 1.9, 2.6], [1.9, 2.6, 1.9, 1.9], [1.9, 1.9, 1.5, 1.5], [0, 1.5, 1.6, 1.5], [1.6, 1.5, 2, 1.1], [2, 1.1, 2, 0.4], [2, 0.4, 1.6, 0], [1.6, 0, 0, 0]],
  C: [[2, 3, 0.4, 3], [0.4, 3, 0, 2.6], [0, 2.6, 0, 0.4], [0, 0.4, 0.4, 0], [0.4, 0, 2, 0]],
  D: [[0, 0, 0, 3], [0, 3, 1.3, 3], [1.3, 3, 2, 2.3], [2, 2.3, 2, 0.7], [2, 0.7, 1.3, 0], [1.3, 0, 0, 0]],
  E: [[2, 3, 0, 3], [0, 3, 0, 0], [0, 0, 2, 0], [0, 1.5, 1.5, 1.5]],
};
function letter(builder, side, ch, s, y, size, col) {
  const k = size / 3, w = 0.16 * size;
  const P = (ps, py) => { const q = side.at(ps, 0.06); return [q[0], py, q[1]]; };
  for (const [s0, y0, s1, y1] of STROKES[ch] ?? []) {
    const a = [s - size / 3 + s0 * k, y + y0 * k], b = [s - size / 3 + s1 * k, y + y1 * k];
    const ds = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(ds, dy) || 1;
    const ps = (-dy / l) * w / 2, py = (ds / l) * w / 2;
    builder.quadFacing(P(a[0] - ps, a[1] - py), P(b[0] - ps, b[1] - py), P(b[0] + ps, b[1] + py), P(a[0] + ps, a[1] + py), col, side.out);
  }
}

function bridges(kit, near, bases) {
  for (const b of STOREHOUSE_BRIDGES) {
    const base = Math.min(...b.pair.map((id) => bases.get(id)));
    kit.matte.prism(b.ring, base + STOREHOUSE_FORM.sill[0], base + STOREHOUSE_FORM.eave - 0.4, C.wall, { bottom: shade(C.wall, 0.5) });
    // Windows on both faces of the passage, one per storey.
    const [p, q, r, s] = b.ring;
    for (const [a, c] of [[p, s], [q, r]]) {
      const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz);
      const out = [-dz / l, 0, dx / l];
      const mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
      const ctr = b.ring.reduce((m, v) => [m[0] + v[0] / 4, m[1] + v[1] / 4], [0, 0]);
      const o = (mx - ctr[0]) * out[0] + (mz - ctr[1]) * out[2] > 0 ? out : out.map((v) => -v);
      for (const [y0, y1] of [[base + 5.9, base + 8.2], [base + 10.2, base + 12.5]]) {
        const pts = [[a, y0], [c, y0], [c, y1], [a, y1]].map(([pt, y]) => [pt[0] + o[0] * 0.04, y, pt[1] + o[2] * 0.04]);
        near.glass.quadFacing(pts[0], pts[1], pts[2], pts[3], rgb(0x2b3439), o);
      }
    }
  }
}

/** Length of Building A's lean-to, from its north wall to the seawall. */
const TAIL_LENGTH = 30.6;

function buildingA(kit, near, def, ground) {
  const f = rectFrame(def);
  const { W, L } = f;
  const base = BUILDING_A_FLOOR;
  const foundation = (x, z) => Math.min(base - .25, ground(x, z) - .35);
  // The quay runs on along the lean-to, to the corner of the seawall.
  const Q = L + TAIL_LENGTH;
  const westApron = [f.at(-3.8,1.1),f.at(0,1.1),f.at(0,Q),f.at(-3.8,Q)];
  const level = (x, z) => Math.max(base - .41, ground(x,z) + .09);
  kit.matte.drape(westApron, level, 0, C.dock, 2.5);
  for (let b=1.1; b<Q; b+=4) {
    const p=f.at(-3.8,b),q=f.at(-3.8,Math.min(Q,b+4));
    const wallTop = (v) => level(...v);
    kit.matte.quadFacing([p[0],-1.15,p[1]],[q[0],-1.15,q[1]],
      [q[0],wallTop(q),q[1]],[p[0],wallTop(p),p[1]],C.deckEdge,f.sides.west.out);
  }
  // Tide-darkened plinth and the timber rub piles on the cove-facing apron.
  const quay = { at: (b, o = 0) => f.at(-3.8 - o, b), out: f.sides.west.out };
  wallRect(kit.matte, quay, 1.1, Q, -.65, .64, C.pile, .035);
  for (let b = 4; b < Q; b += 4.2) {
    const [x,z] = quay.at(b,.16);
    near.matte.cylinder(x,-.9,z,.2,5.5,C.pile,8);
  }
  const sec = L / 3;
  for (let i = 0; i < 3; i++) {
    // i = 0 is the south section (highest); the roof steps down toward the north.
    const drop = def.step * i, b0 = sec * i, b1 = sec * (i + 1);
    const E = base + def.eave - drop, R = base + def.ridge - drop;
    const ring = [f.at(0, b0), f.at(W, b0), f.at(W, b1), f.at(0, b1)];
    kit.matte.prism(ring, foundation, base, C.dock, { top: false });
    kit.matte.prism(ring, base, E, C.wall, { top: false });
    // Gable infill at each step and at the ends.
    for (const b of [b0, b1]) kit.matte.extrude([[0, E], [W, E], [W / 2, R]], (a, y, k) => { const q = f.at(a, b - 0.2 + 0.4 * k); return [q[0], y, q[1]]; }, C.wall);
    gableRoof(kit.matte, f, { a0: -0.45, a1: W + 0.45, b0: b0 - (i === 0 ? 0.45 : 0), b1: b1 + (i === 2 ? 0.45 : 0), eave: E - 0.12, ridge: R, col: C.tile, thick: 0.22 });
  }
  // Chimney at the middle of the north end.
  { const [x, z] = f.at(W / 2, L + 0.5); kit.matte.box(x, base, z, 1.2, 2.4, def.ridge - 2 * def.step + 2.2, Math.atan2(f.u[0], -f.u[1]), C.wall); }
  // Bays: east side entrances, roll-up doors and sash; west side sash in every bay.
  const bay = L / def.bays;
  for (const name of ['west', 'east']) {
    const side = f.sides[name];
    for (let i = 0; i < def.bays; i++) {
      const s0 = i * bay + 0.6, s1 = (i + 1) * bay - 0.6, top = base + def.eave - def.step * Math.floor((i * bay) / sec) - 1.1;
      if (name === 'east' && i % 4 === 1) {
        wallRect(near.matte,side,s0+.25,s1-.25,base,base+4.65,C.trim,.025);
        sash(near,side,s0+.44,s1-.44,base+.2,base+3.36,C.trim,{cols:4,rows:3,bar:.10});
        const [lx,lz]=side.at((s0+s1)/2,.48);
        near.metal.box(lx,base+4.88,lz,.33,.22,.32,0,C.lantern);
      }
      else sash(near, side, s0 + 0.3, s1 - 0.3, base + 1.3, Math.min(top, base + 4.6), C.trim, { cols: 4, rows: 3 });
      if (name === 'east' && i % 3 === 0) {
        const [x,z]=side.at(s0,.15);
        near.metal.cylinder(x,base,z,.061,top-base+.93,C.deckEdge,7);
      }
    }
  }
  for (const name of ['south', 'north']) {
    const side = f.sides[name];
    for (let i = 0; i < 3; i++) {
      const c = (i + 0.5) * (W / 3);
      if (name === 'south' && i === 1) rollDoor(near, side, c - 1.55, c + 1.55, base, base + 3.28, C.door);
      else sash(near, side, c - 1.6, c + 1.6, base + 1.3, base + 4.6, C.trim, { cols: 4, rows: 3 });
    }
  }
  // The lean-to that continues the west wall north toward Pier 1: one storey on the quay's plinth, with
  // the building's sash on both long sides and a low tile roof that falls toward the bay.
  const [sw, se, ne, nw] = def.tail, top = base + 3.6;
  kit.matte.prism(def.tail, foundation, base, C.dock, { top: false });
  kit.matte.prism(def.tail, base, top - .05, C.wall, { top: false });
  const rise = (p, q, k, o) => [p[0] + (q[0] - p[0]) * k + f.u[0] * o, p[1] + (q[1] - p[1]) * k + f.u[1] * o];
  const [w0, w1, e0, e1] = [rise(sw, nw, 0, -.4), rise(sw, nw, 1, -.4), rise(se, ne, 0, .3), rise(se, ne, 1, .3)];
  const at = ([x, z], y) => [x, y, z];
  kit.matte.quadFacing(at(w0, top - .05), at(w1, top - .05), at(e1, top + 1.1), at(e0, top + 1.1), C.tile, [0, 1, 0]);
  kit.matte.quadFacing(at(e0, top - .05), at(e1, top - .05), at(e1, top + 1.1), at(e0, top + 1.1), C.wall, f.sides.east.out);
  kit.matte.quadFacing(at(w0, top - .22), at(w1, top - .22), at(w1, top - .05), at(w0, top - .05), C.tileRidge, f.sides.west.out);
  for (const [w, e, out] of [[w0, e0, f.sides.south.out], [w1, e1, f.sides.north.out]]) {
    kit.matte.triFacing(at(w, top - .05), at(e, top - .05), at(e, top + 1.1), C.wall, out);
  }
  for (const [p, q, out, door] of [[sw, nw, f.sides.west.out, -1], [se, ne, f.sides.east.out, 2]]) {
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]), n = 5, w = length / n;
    const side = { length, out, at: (s, o = 0) => [p[0] + (q[0] - p[0]) * s / length + out[0] * o, p[1] + (q[1] - p[1]) * s / length + out[2] * o] };
    for (let i = 0; i < n; i++) {
      if (i === door) rollDoor(near, side, (i + .5) * w - 1.4, (i + .5) * w + 1.4, base, base + 2.9, C.door);
      else sash(near, side, i * w + .9, (i + 1) * w - .9, base + 1.1, base + 2.95, C.trim, { cols: 4, rows: 2 });
    }
  }
}

/** The paved yard: asphalt with painted stalls, a concrete edge on the seawall, and the wall itself. */
function buildYard(kit, near, { deck, level }) {
  kit.b.asphalt.drape(YARD, level, 0, C.asphalt, 8);
  const wall = { at: (s, o = 0) => yardAt(s, -o), out: [-yardAt(0, 1)[0] + yardAt(0, 0)[0], 0, -yardAt(0, 1)[1] + yardAt(0, 0)[1]] };
  wallRect(kit.matte, wall, -4.3, WALL_END, -1.15, deck, C.deckEdge, 0);
  wallRect(kit.matte, wall, -4.3, WALL_END, -.65, .64, C.pile, .035);
  const atDoor = (s) => PIER_DOORS.some(([a, b]) => s > a && s < b);
  for (let s = 4; s < WALL_END - 10; s += 4.2) if (!atDoor(s)) {
    const [x, z] = wall.at(s, .16);
    near.matte.cylinder(x, -.9, z, .2, deck + .6, C.pile, 6);
  }
  near.paint.drape([[0, 0], [WALL_END - 12, 0], [WALL_END - 12, 1.6], [0, 1.6]].map(([s, t]) => yardAt(s, t)), level, .03, C.dock, 5);
  // The stop beam along the edge, open where the pier decks begin.
  const cuts = [0, ...PIER_DOORS.flat(), WALL_END - 12].map((s) => Math.max(0, Math.min(WALL_END - 12, s)));
  for (let i = 0; i < cuts.length; i += 2) if (cuts[i + 1] - cuts[i] > 1) {
    const p = yardAt(cuts[i], .3), q = yardAt(cuts[i + 1], .3);
    kit.matte.beam(p[0], deck + .02, p[1], q[0], deck + .02, q[1], .35, .24, C.deckEdge);
  }
  for (const [a, b] of yardStalls().lines) near.paint.stripe(a, b, .1, level, .03, C.stall, 6);
}

/** Builds Fort Mason Center into `kit` (always drawn) and `near` (detail). Returns a report. */
export function* fortMasonSteps(kit, near, { ground }) {
  const report = { piers: [], storehouses: [] };
  const yard = createYard(ground), deck = yard.deck;
  buildYard(kit, near, yard);
  yield;
  for (const def of PIER_SHEDS) { pier(kit, near, def, ground, deck, report.piers); yield; }
  const bases = new Map();
  for (const def of STOREHOUSES) { const base = storehouse(kit, near, def, ground); bases.set(def.id, base); report.storehouses.push({ id: def.id, base: +base.toFixed(2) }); yield; }
  bridges(kit, near, bases);
  yield;
  buildingA(kit, near, BUILDING_A, ground);
  yield;
  kit.b.parkTurf.drape(LOWER_MEADOW, ground, .095, rgb(0x778655), 2.6);
  for (const [a,b,width] of LOWER_MEADOW_PATH) near.paint.stripe(a,b,width,ground,.15,rgb(0x898584),1.2);
  report.buildingA = { floor: BUILDING_A_FLOOR, lowGround: Math.min(...[BUILDING_A.nw, BUILDING_A.ne, BUILDING_A.se, BUILDING_A.sw].map(([x, z]) => ground(x, z))) };
  yield;
  report.upper = buildUpperFortMason(kit, near, {ground});
  return report;
}
/** buildFortMason, all its steps at once. */
export function buildFortMason(...args) { return runSteps(fortMasonSteps(...args)); }
