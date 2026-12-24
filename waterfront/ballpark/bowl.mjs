// The seating bowl, lofted along the seat front from the left-field pole round home plate to
// the right-field pole. Each station casts a ray outward (away from the field) to the traced
// upper-deck rim; the section between them is the profile below, stretched to fit. Row counts
// are fixed, so neighbouring stations always join; only the tread depth changes.
//
// Section, from the field outward (heights above the field):
//   padded front wall 1.2 m -> lower deck (24 rows, 0.36 m rise) -> open main concourse ->
//   club deck fascia over the back lower rows -> club seats (6 rows) -> suite glass ->
//   upper deck fascia -> upper deck (22 rows, 0.53 m rise) -> rim parapet -> rear wall down to
//   the street-side hall roof.
// Near the right-field pole the rim gives way to a lower-deck corner (no club or upper deck).
import { Builder, rgb, rayHit, resample, smooth } from './geometry.mjs';
import { chairs, passages, entranceCut, passageLimits, rowSamples, handrail, entrance, galleryBay } from './grandstand.mjs';
import { RIM, SEAT_FRONT, FOOTPRINT } from './plan.mjs';
import { runSteps } from '../air-perf/steps.mjs';

export const BOWL = Object.freeze({
  step: 3, frontWall: 1.2, lip: 0.35,
  lower: Object.freeze({ rows: 24, rise: 0.36, tread: 0.86 }),
  concourse: 4, concourseHeight: 4.2, clubOverhang: 2.5, clubFascia: 1.1,
  club: Object.freeze({ rows: 6, rise: 0.42, tread: 0.9 }),
  suite: 3.2, upperOverhang: 1.9, upperFascia: 1.2,
  upper: Object.freeze({ rows: 22, rise: 0.53, tread: 0.84 }),
  parapet: 1.1, minDepth: 30, maxDepth: 56, cornerDepth: 28, cornerRows: 18, hallTop: 16,
});

const SEAT = rgb(0x2f5a40), CONCRETE = rgb(0x8d8b85), SOFFIT = rgb(0x6f6e69), PAD = rgb(0x1f3a2b);
const STEEL = rgb(0x2c4a3a), BACK = rgb(0x5f6a63), DARK = rgb(0x2a2c2d), SUITE = rgb(0x8fa3ad), ROOF = rgb(0x55595a);

/** Rim extended past its traced right-field end along the cove side, for the corner seats. */
export const RIM_EXT = Object.freeze([...RIM, [378, 1982.5], [392, 1975.5], [408, 1968]]);

/** Stations along the seat front: position, unit outward normal, rim depth. */
export function bowlStations(step = BOWL.step) {
  const line = resample(smooth(SEAT_FRONT, 6), step);
  const tangents = line.map((p, i) => {
    const a = line[Math.max(0, i - 2)], b = line[Math.min(line.length - 1, i + 2)];
    const tx = b[0] - a[0], tz = b[1] - a[1], l = Math.hypot(tx, tz);
    return [tx / l, tz / l];
  });
  let s = 0;
  return line.map(([x, z], i) => {
    if (i) s += Math.hypot(x - line[i - 1][0], z - line[i - 1][1]);
    const [tx, tz] = tangents[i];
    const nx = -tz, nz = tx; // right of travel: away from the field
    const hit = rayHit(RIM_EXT, x, z, nx, nz, false);
    return { x, z, nx, nz, s, depth: hit, toHall: rayHit(FOOTPRINT, x, z, nx, nz) };
  });
}

/** Section profile for a rim depth D: [d, h, kind, v] points; kind names the segment ending there.
 * Rows keep their real tread (0.86 m lower, 0.84 m upper) and shrink only on a shallow side; a
 * deep side (King St) gets a flat top concourse behind the last upper row instead. */
export function profile(D) {
  const P = BOWL, pts = [[0, -0.6, 'start'], [0, P.frontWall, 'pad'], [P.lip, P.frontWall, 'concrete']];
  const need = 1.8 + P.lower.rows * P.lower.tread + P.upper.rows * P.upper.tread;
  const k = Math.min(1, (D - 1.8) / (need - 1.8));
  const crossAisle = 1.52;
  const tL = P.lower.tread * k, tU = P.upper.tread * k - crossAisle / P.upper.rows;
  let d = P.lip, h = P.frontWall;
  for (let i = 0; i < P.lower.rows; i++) {
    h += P.lower.rise; pts.push([d, h, 'riser', i + 0.9]);
    d += tL; pts.push([d, h, 'tread', i]);
  }
  const dL = d, hL = h;
  pts.push([dL + P.concourse, hL, 'concrete']);
  const hC = hL + P.concourseHeight;
  pts.push([dL + P.concourse, hC, 'dark']);
  d = dL - P.clubOverhang; pts.push([d, hC, 'soffit']);
  h = hC + P.clubFascia; pts.push([d, h, 'steel']);
  for (let i = 0; i < P.club.rows; i++) {
    h += P.club.rise; pts.push([d, h, 'riser', 100 + i + 0.9]);
    d += P.club.tread; pts.push([d, h, 'tread', 100 + i]);
  }
  const dS = d;
  h += P.suite; pts.push([dS, h, 'glass']);
  d = dS - P.upperOverhang; pts.push([d, h, 'soffit']);
  h += P.upperFascia; pts.push([d, h, 'steel']);
  for (let i = 0; i < P.upper.rows; i++) {
    if(i===5){ d+=crossAisle;pts.push([d,h,'concrete']); }
    h += P.upper.rise; pts.push([d, h, 'riser', 200 + i + 0.9]);
    d += tU; pts.push([d, h, 'tread', 200 + i]);
  }
  // Top concourse (zero width on a shallow side), parapet, rear wall to the hall roof.
  pts.push([Math.max(d, D - 0.45), h, 'roof']);
  pts.push([D - 0.45, h + P.parapet, 'concrete']);
  pts.push([D, h + P.parapet, 'concrete']);
  pts.push([D, P.hallTop, 'back']);
  return pts;
}

/** Corner profile near the right-field pole: lower rows, a walkway, then a back wall to the ground. */
export function cornerProfile(D) {
  const P = BOWL, rows = P.cornerRows, pts = [[0, -0.6, 'start'], [0, P.frontWall, 'pad'], [P.lip, P.frontWall, 'concrete']];
  const t = Math.min(P.lower.tread, (D - 1.6 - P.lip) / rows);
  let d = P.lip, h = P.frontWall;
  for (let i = 0; i < rows; i++) {
    h += P.lower.rise; pts.push([d, h, 'riser', 300 + i + 0.9]);
    d += t; pts.push([d, h, 'tread', 300 + i]);
  }
  pts.push([D - 0.4, h, 'roof']);
  pts.push([D - 0.4, h + 1.1, 'concrete']);
  pts.push([D, h + 1.1, 'concrete']);
  pts.push([D, -0.6, 'back']);
  return pts;
}

const RAIL=rgb(0x9eaaa0);
const SEAT_BACK=rgb(0x526d61);
const KIND = {
  pad: ['solid', PAD], concrete: ['solid', CONCRETE], soffit: ['solid', SOFFIT], dark: ['solid', DARK], roof: ['solid', ROOF],
  steel: ['steel', STEEL], glass: ['glass', SUITE], back: ['steel', BACK], riser: ['seats', SEAT], tread: ['seats', SEAT],
};

/**
 * Loft profiles between stations into per-material builders. `stations` carry x, z, nx, nz, s;
 * `profiles` one point list per station (same length and kinds). y0 is the field level.
 */
function loft(out, stations, profiles, y0, openRear = false) {
  for(let k=1;k<profiles[0].length;k++){
    const kind=profiles[0][k][2];
    if(openRear && kind==='back')continue;
    const [mat,nominalColor]=KIND[kind];
    const color=kind==='riser'?SEAT_BACK:nominalColor;
    const pinned=new Set();
    const track=stations.map((st,i)=>{
      const p=profiles[i];
      const W=([d,h])=>[st.x+st.nx*d,y0+h,st.z+st.nz*d];
      if(openRear && mat==='seats' && i+1<stations.length &&
         entranceCut(passages(st,stations[i+1]),Math.floor(p[k][3]))){
        pinned.add(i);pinned.add(i+1);
      }
      return {s:st.s,base:W(p[k-1]),crown:W(p[k])};
    });
    const samples=rowSamples(track,pinned,.135);
    for(let span=0;span<samples.length-1;span++){
      const i=samples[span],j=samples[span+1],A=stations[i],B=stations[j],pa=profiles[i];
      const a0=track[i].base,a1=track[i].crown,b0=track[j].base,b1=track[j].crown;
      const passage=j===i+1 && openRear?passages(A,B):null;
      let uvs;
      if (mat === 'seats') {
        const row = pa[k][3], tread = pa[k][2] === 'tread';
        const v0 = row, v1 = tread ? row + 0.999 : row;
        uvs = [[A.s, v0], [A.s, v1], [B.s, v1], [B.s, v0]];
      }
      // Profile runs outward and up; stations run left-field to right-field. Seen from the field
      // (or from above) a0 a1 b1 b0 is counter-clockwise.
      if (mat==='seats' && entranceCut(passage,Math.floor(pa[k][3]))) {
        const [l,r]=passageLimits(A,B,passage.center,2.76,a0,b0);
        const mix=(p,q,t)=>p.map((v,j)=>v+t*(q[j]-v));
        for(const [from,to] of [[0,l],[r,1]])if(to>from){
          out[mat].quad(mix(a0,b0,from),mix(a1,b1,from),mix(a1,b1,to),mix(a0,b0,to),color,
            [mix(uvs[0],uvs[3],from),mix(uvs[1],uvs[2],from),mix(uvs[1],uvs[2],to),mix(uvs[0],uvs[3],to)]);
        }
      } else out[mat].quad(a0, a1, b1, b0, color, uvs);
    }
  }
}

function cap(out, st, prof, y0, facing, openEnd=false) {
  // The profile polygon closed along the ground, in the plane of the end station.
  const pts = [...prof.map(([d, h]) => [d, h]), [prof.at(-1)[0], -0.6]];
  const W = ([d, h], off = 0) => [st.x + st.nx * d + st.nz * off * facing, y0 + h, st.z + st.nz * d - st.nx * off * facing];
  for (const [a, b, c] of (openEnd?[]:earclip(pts))) {
    // Counter-clockwise in (d, h) faces back along the stations (the left-field end).
    if (facing < 0) out.steel.tri(W(pts[a]), W(pts[b]), W(pts[c]), BACK);
    else out.steel.tri(W(pts[a]), W(pts[c]), W(pts[b]), BACK);
  }
  // Exposed frame on the end wall: columns and diagonals 0.15 m proud, faced outward.
  const top = Math.max(...prof.map((p) => p[1])), D = prof.at(-1)[0];
  const bar = (p, q, w) => {
    const dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1, ox = (-dy / l) * w, oy = (dx / l) * w;
    const A = W([p[0] - ox, p[1] - oy], 0.15), B = W([q[0] - ox, q[1] - oy], 0.15), C = W([q[0] + ox, q[1] + oy], 0.15), E = W([p[0] + ox, p[1] + oy], 0.15);
    if (facing < 0) out.steel.quad(A, B, C, E, STEEL); else out.steel.quad(E, C, B, A, STEEL);
  };
  const inside = (d, h) => {
    // Height of the profile's upper surface at d (rows), to keep bars under it.
    let y = -0.6;
    for (let i = 1; i < prof.length; i++) if ((prof[i - 1][0] - d) * (prof[i][0] - d) <= 0) y = Math.max(y, Math.min(prof[i - 1][1], prof[i][1]));
    return h <= y - 0.4;
  };
  for (let d = D; d > 2; d -= 6) {
    let h = 0; while (inside(d, h + 1)) h += 1;
    if (h > 2) bar([d - 0.3, 0], [d - 0.3, h], 0.25);
  }
  for (let d = D; d > 8; d -= 6) {
    for (let h0 = 0; h0 + 6 < top; h0 += 6) if (inside(d - 6, h0 + 6) && inside(d, h0)) bar([d - 0.3, h0], [d - 6.3, h0 + 6], 0.18);
  }
}

/** Small ear-clipping triangulator for a simple polygon (array of [x, y]); returns index triples
 * wound counter-clockwise in (x, y). */
export function earclip(pts) {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % n]; area += x0 * y1 - x1 * y0; }
  const idx = [...Array(n).keys()];
  if (area < 0) idx.reverse();
  const cross = (a, b, c) => (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
  const inside = (p, a, b, c) => {
    const [px, py] = pts[p];
    const s = (i, j) => (pts[j][0] - pts[i][0]) * (py - pts[i][1]) - (pts[j][1] - pts[i][1]) * (px - pts[i][0]);
    return s(a, b) >= -1e-9 && s(b, c) >= -1e-9 && s(c, a) >= -1e-9;
  };
  const out = [];
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let clipped = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cross(a, b, c) <= 1e-9) continue;
      if (idx.some((p) => p !== a && p !== b && p !== c && inside(p, a, b, c))) continue;
      out.push([a, b, c]); idx.splice(i, 1); clipped = true; break;
    }
    if (!clipped) break;
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

/**
 * Build the bowl. y0: field level. Returns { builders: {solid, steel, glass, seats}, stations,
 * rim: [x, z] list of the lofted rim (main bowl), corner: the corner stations, info }.
 */
export function* bowlSteps(y0) {
  const out = { solid: new Builder('bowl-solid'), steel: new Builder('bowl-steel'), glass: new Builder('bowl-glass'), seats: new Builder('bowl-seats') };
  const all = bowlStations();
  // Fill missing or wild depths from neighbours, then clamp.
  for (const st of all) if (!Number.isFinite(st.depth)) st.depth = NaN;
  const main = [], corner = [];
  for (const st of all) {
    const D = st.depth;
    if (Number.isFinite(D) && D >= BOWL.minDepth && corner.length === 0) main.push({ ...st, depth: Math.min(BOWL.maxDepth, D) });
    else corner.push({ ...st, depth: Math.max(6, Math.min(BOWL.cornerDepth, Number.isFinite(D) ? D : BOWL.cornerDepth)) });
  }
  // The corner starts at the last main station so the two parts share a section plane.
  if (corner.length) corner.unshift({ ...main.at(-1), depth: Math.min(BOWL.cornerDepth, main.at(-1).depth) });
  const mainProfiles = main.map((st) => profile(st.depth));
  yield;
  loft(out, main, mainProfiles, y0, true);
  const chairMesh=new Builder('folding-chairs');
  yield;
  let chairSpans=chairs(chairMesh,main,mainProfiles,y0),accessPassages=0;
  // Separate the sloping concrete underside, catwalk and light steel roof. The street sees
  // the shadowed backs of individual decks and open concourses between their elevations.
  for(let i=0;i+1<main.length;i++){
    yield;
    const A=main[i],B=main[i+1],pa=mainProfiles[i],pb=mainProfiles[i+1];
    galleryBay(out,A,B,pa,pb,y0,i);
    const passage=passages(A,B);
    if(passage){
      if(passage.lower)entrance(out,A,B,pa,pb,y0,passage.center,9,15);
      if(passage.upper)entrance(out,A,B,pa,pb,y0,passage.center,205,209);
      accessPassages++;
    }
    const W=(st,d,h)=>[st.x+st.nx*d,y0+h,st.z+st.nz*d];
    const sheet=(da,db,ha,hb,ea,eb,ja,jb,col)=>{
      const q=[W(A,da,ha),W(B,db,hb),W(B,eb,jb),W(A,ea,ja)];
      out.steel.quad(...q,col);out.steel.quad(...q.toReversed(),col);
    };
    const lipA=pa.find(p=>p[2]==='tread'&&p[3]===200),lipB=pb.find(p=>p[2]==='tread'&&p[3]===200);
    const lastA=pa.find(p=>p[2]==='tread'&&p[3]===221),lastB=pb.find(p=>p[2]==='tread'&&p[3]===221);
    sheet(lipA[0],lipB[0],lipA[1]-.45,lipB[1]-.45,lastA[0],lastB[0],lastA[1]-.48,lastB[1]-.48,SOFFIT);
    const top=pa.at(-2)[1];
    // The shade canopy projects toward the field with an open-web cantilever.
    const overhang=8.0;
    sheet(A.depth+.55,B.depth+.55,top+2.8,top+2.8,A.depth-overhang,B.depth-overhang,top+3.15,top+3.15,ROOF);
    sheet(A.depth-overhang,B.depth-overhang,top+2.95,top+2.95,A.depth-overhang,B.depth-overhang,top+3.15,top+3.15,STEEL);
    sheet(A.depth+.55,B.depth+.55,top+2.48,top+2.48,A.depth+.55,B.depth+.55,top+2.8,top+2.8,STEEL);
    sheet(A.depth,B.depth,21.6,21.6,A.depth-4.2,B.depth-4.2,21.6,21.6,ROOF);
    if(i%3===0 || i===main.length-2){
      out.steel.beam(W(A,A.depth,20.6),W(A,A.depth,top+2.75),.33,STEEL);
      out.steel.beam(W(A,lipA[0],lipA[1]-.56),W(A,lastA[0],lastA[1]-.55),.46,STEEL);
      out.steel.beam(W(A,A.depth,top+.45),W(A,A.depth-overhang,top+3.02),.16,STEEL);
      for(let panel=0;panel<4;panel++){
        const x=panel*overhang/4, y=top+.45+panel*(3.02-.45)/4;
        out.steel.beam(W(A,A.depth-x,y),W(A,A.depth-x-overhang/4,top+2.80+(panel+1)*.35/4),.085,STEEL);
      }
    }
    if(passage){
      const railSpan=(first,last)=>{
        const lip=(p,n)=>p.find(q=>q[2]==='tread'&&q[3]===n);
        const P=(n,h)=>{
          const a=lip(pa,n),b=lip(pb,n), t=(passage.center-A.s)/(B.s-A.s);
          const l=W(A,a[0],a[1]+h),r=W(B,b[0],b[1]+h);
          return l.map((v,k)=>v+(r[k]-v)*t);
        };
        handrail(out.steel,P(first,.09),P(first,.85),.053,STEEL);
        handrail(out.steel,P(first,.85),P(last,.85),.065,RAIL);
        handrail(out.steel,P(last,.85),P(last,.09),.053,STEEL);
      };
      for(const [first,last] of [[1,6],[16,21],[200,203],[211,215],[217,220]])railSpan(first,last);
    }
  }
  cap(out, main[0], mainProfiles[0], y0, -1, true);
  cap(out, main.at(-1), mainProfiles.at(-1), y0, 1, true);
  if (corner.length > 1) {
    const cp = corner.map((st) => cornerProfile(st.depth));
    loft(out, corner, cp, y0);
    chairSpans += chairs(chairMesh,corner,cp,y0);
    cap(out, corner.at(-1), cp.at(-1), y0, 1);
  }
  const rim = main.map((st) => [st.x + st.nx * st.depth, st.z + st.nz * st.depth]);
  const cornerBack = corner.map((st) => [st.x + st.nx * st.depth, st.z + st.nz * st.depth]);
  const top = profile(main[0].depth).at(-2)[1];
  return { builders: out, detail:{chairs:chairMesh}, stations: main, corner, rim, cornerBack, info: { stations: all.length, main: main.length, corner: corner.length, rimTop: top, chairSpans, accessPassages } };
}
/** buildBowl, all its steps at once. */
export function buildBowl(...args) { return runSteps(bowlSteps(...args)); }
