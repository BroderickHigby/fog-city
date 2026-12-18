// Arched masonry facades built along a wall line: piers, round-arched openings with real
// reveals and a recessed infill, belt course, upper windows and a cornice. Used for the brick
// street halls (King St, 3rd St), the outfield perimeter and the cream precast arcade on
// McCovey Cove. Every face is a real surface at its own depth (no decals, no coplanar overlays).
import { rgb } from './geometry.mjs';
import { graphicFace } from './graphics.js';

export const BRICK = rgb(0xddc4bc), BRICK_DARK = rgb(0x6e4339), PRECAST = rgb(0xb4ada2), CREAM = rgb(0xc4b9a6);
export const RECESS = rgb(0x26302d), GRILLE = rgb(0x2d3e43), STEEL = rgb(0x2d3e43);

/** Arch outline points from the left spring to the right spring (k segments). */
function archPoints(c, r, spring, k = 10, rise = r) {
  return Array.from({ length: k + 1 }, (_, i) => {
    const a = Math.PI - (i / k) * Math.PI;
    return [c + Math.cos(a) * r, spring + Math.sin(a) * rise];
  });
}

/**
 * Build one straight facade from a to b (x,z), outward normal to the right of travel.
 * opts: base (y of the wall foot), top (y of the cornice top), bay (target bay pitch, m),
 * pier (pier width), tiers: [{ spring, width, rise?, kind: 'arch'|'rect', sill? }] in metres
 * above `street` (street: y of the pavement at this wall), recess depth, colours, mats:
 * { wall, trim, recess } builder names. u0: running u for continuous brick courses.
 * Adds to out[mats.wall], out[mats.trim], out[mats.recess]; returns the u at the end.
 */
export function facade(out, a, b, opts) {
  const {
    base, top, street, bay = 7.8, pier = 2.4, tiers = [], depth = 0.9, cornice = 1.0, corniceOut = 0.45,
    wallColor = BRICK, trimColor = PRECAST, recessColor = RECESS, mats = { wall: 'brick', trim: 'solid', recess: 'solid' },
    plinth = 1.1, belt = [], u0 = 0, endPiers = true, frontage = null,
  } = opts;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len < 0.5) return u0;
  const tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len, nx = -tz, nz = tx;
  // Local (s along, d outward, y up) to world.
  const W = (s, d, y) => [a[0] + tx * s + nx * d, y, a[1] + tz * s + nz * d];
  const wall = out[mats.wall], trim = out[mats.trim], rec = out[mats.recess];
  const face = (s0, s1, y0, y1, d = 0, color = wallColor, builder = wall) => {
    if (s1 - s0 < 1e-3 || y1 - y0 < 1e-3) return;
    builder.quad(W(s0, d, y0), W(s1, d, y0), W(s1, d, y1), W(s0, d, y1), color,
      [[u0 + s0, y0], [u0 + s1, y0], [u0 + s1, y1], [u0 + s0, y1]]);
  };
  const n = Math.max(1, Math.round(len / bay));
  const pitch = len / n;
  const corniceY = top - cornice;
  // Plinth course (precast) along the whole foot, slightly proud.
  face(0, len, base, street + plinth, 0.08, trimColor, trim);
  trim.quad(W(0, 0.08, street + plinth), W(len, 0.08, street + plinth), W(len, 0, street + plinth), W(0, 0, street + plinth), trimColor);
  // Cornice: proud band with a top and a soffit.
  const co = corniceOut;
  face(0, len, corniceY, top, co, trimColor, trim);
  trim.quad(W(0, co, top), W(len, co, top), W(len, -0.6, top), W(0, -0.6, top), trimColor);
  trim.quad(W(0, 0, corniceY), W(len, 0, corniceY), W(len, co, corniceY), W(0, co, corniceY), trimColor);
  if (endPiers) {
    for (const [s, sign] of [[0, -1], [len, 1]]) {
      // End returns of the proud bands.
      const e = (y0, y1, d) => trim.quad(W(s, 0, y0), W(s, 0, y1), W(s, d, y1), W(s, d, y0), trimColor);
      if (sign < 0) { e(corniceY, top, co); e(base, street + plinth, 0.08); }
      else { trim.quad(W(s, co, corniceY), W(s, co, top), W(s, 0, top), W(s, 0, corniceY), trimColor); trim.quad(W(s, 0.08, base), W(s, 0.08, street + plinth), W(s, 0, street + plinth), W(s, 0, base), trimColor); }
    }
  }
  // Belt courses (precast bands, proud 0.12 m).
  for (const yb of belt) {
    const y0 = street + yb, y1 = y0 + 0.45;
    face(0, len, y0, y1, 0.12, trimColor, trim);
    trim.quad(W(0, 0.12, y1), W(len, 0.12, y1), W(len, 0, y1), W(0, 0, y1), trimColor);
    trim.quad(W(0, 0, y0), W(len, 0, y0), W(len, 0.12, y0), W(0, 0.12, y0), trimColor);
  }
  // Wall field between plinth and cornice, bay by bay, with the tier openings cut out.
  const bandsY = [street + plinth, corniceY];
  // Horizontal zones: each tier occupies [tier bottom, tier top]; the wall between is solid.
  const openings = tiers.map((t) => ({ ...t, y0: street + (t.sill ?? 0), y1: street + t.spring + (t.kind === 'arch' ? t.width / 2 : t.rise ?? 0) }));
  for (let j = 0; j < n; j++) {
    const s0 = j * pitch, s1 = (j + 1) * pitch, cs = (s0 + s1) / 2;
    // Openings in this bay, bottom to top.
    let y = bandsY[0];
    const cuts = openings
      .map((o) => ({ ...o, l: cs - Math.min(o.width, pitch - pier) / 2, r: cs + Math.min(o.width, pitch - pier) / 2, w: Math.min(o.width, pitch - pier) }))
      .filter((o) => o.w > 0.6)
      .sort((p, q) => p.y0 - q.y0);
    for (const o of cuts) {
      const yb = Math.max(y, o.y0), springY = street + o.spring;
      // Solid wall below the opening (if any) across the bay.
      face(s0, s1, y, yb);
      // Side walls (piers) beside the opening, from its bottom to its top.
      const archRise = o.rise ?? o.w / 2;
      const topY = o.kind === 'arch' ? springY + archRise : springY + (o.rise ?? 0);
      face(s0, o.l, yb, topY);
      face(o.r, s1, yb, topY);
      if (o.kind === 'arch') {
        const pts = archPoints(cs, o.w / 2, springY, 10, archRise);
        // Spandrels: from the arch curve up to the arch top line, left and right halves.
        for (let k = 0; k + 1 < pts.length; k++) {
          const [sA, yA] = pts[k], [sB, yB] = pts[k + 1];
          wall.quad(W(sA, 0, yA), W(sB, 0, yB), W(sB, 0, topY), W(sA, 0, topY), wallColor,
            [[u0 + sA, yA], [u0 + sB, yB], [u0 + sB, topY], [u0 + sA, topY]]);
          // Arch soffit (intrados) back to the recess.
          wall.quad(W(sB, 0, yB), W(sA, 0, yA), W(sA, -depth, yA), W(sB, -depth, yB), wallColor,
            [[u0 + sB, yB], [u0 + sA, yA], [u0 + sA + depth, yA], [u0 + sB + depth, yB]]);
        }
        // Keystone and impost blocks in precast.
        trim.quad(W(cs - 0.35, 0.06, topY - 0.9), W(cs + 0.35, 0.06, topY - 0.9), W(cs + 0.35, 0.06, topY), W(cs - 0.35, 0.06, topY), trimColor);
      } else {
        // Lintel band over a square opening.
        face(o.l - 0.15, o.r + 0.15, topY, topY + 0.35, 0.06, trimColor, trim);
        // Head soffit.
        wall.quad(W(o.r, 0, topY), W(o.l, 0, topY), W(o.l, -depth, topY), W(o.r, -depth, topY), wallColor);
      }
      // Jambs (to the spring of an arch, to the head of a square opening).
      const jt = o.kind === 'arch' ? springY : topY;
      // The left jamb faces +s (into the opening), the right jamb -s.
      wall.quad(W(o.l, 0, yb), W(o.l, -depth, yb), W(o.l, -depth, jt), W(o.l, 0, jt), wallColor,
        [[u0 + o.l, yb], [u0 + o.l - depth, yb], [u0 + o.l - depth, jt], [u0 + o.l, jt]]);
      wall.quad(W(o.r, -depth, yb), W(o.r, 0, yb), W(o.r, 0, jt), W(o.r, -depth, jt), wallColor,
        [[u0 + o.r + depth, yb], [u0 + o.r, yb], [u0 + o.r, jt], [u0 + o.r + depth, jt]]);
      // Steel mullions in the opening (square openings and the arch's lower part).
      if (o.mullions && out.steel) {
        const [cols, rows] = o.mullions, bar = 0.13, dd = -depth + 0.18;
        for (let c = 1; c < cols; c++) {
          const sx = o.l + (o.w * c) / cols;
          out.steel.quad(W(sx - bar, dd, yb), W(sx + bar, dd, yb), W(sx + bar, dd, jt), W(sx - bar, dd, jt), o.steelColor ?? STEEL);
        }
        for (let r = 1; r < rows; r++) {
          const yy = yb + ((jt - yb) * r) / rows;
          out.steel.quad(W(o.l, dd + 0.03, yy - bar), W(o.r, dd + 0.03, yy - bar), W(o.r, dd + 0.03, yy + bar), W(o.l, dd + 0.03, yy + bar), o.steelColor ?? STEEL);
        }
        // Frame head bar.
        out.steel.quad(W(o.l, dd + 0.03, jt - 0.22), W(o.r, dd + 0.03, jt - 0.22), W(o.r, dd + 0.03, jt), W(o.l, dd + 0.03, jt), o.steelColor ?? STEEL);
      }
      if (frontage === 'street' && o.sill === 7.2) {
        const inset = -depth + .08;
        // Commercial steel sash around a stack of real glass lights. Slight
        // pane-to-pane changes catch the sky independently of the brick piers.
        const shades = [0x4a6165,0x566c70,0x40595d,0x596e71,0x647778];
        const cols=3, rows=4, cellW=o.w/cols, cellH=(jt-yb)/rows;
        for(let h=0;h<rows;h++)for(let c=0;c<cols;c++){
          const x=o.l+c*cellW, yy=yb+h*cellH;
          face(x+.075,x+cellW-.075,yy+.07,yy+cellH-.07,inset,rgb(shades[(j+c*3+h*2)%5]),out.glass);
        }
        face(o.l,o.r,yb,yb+1.28,inset+.04,rgb(0x38504f),out.steel);
        for(let k=0;k<3;k++)face(o.l,o.r,yb+.1+k*.24,yb+.21+k*.24,inset+.1,rgb(0x253733),out.steel);
      }
      if (frontage === 'street' && o.sill === 1.2) {
        const inset=-depth+.23, ticket=(j+Math.round(u0/9))%4!==0;
        if(ticket){
          for(let col=0;col<3;col++){
            const left=o.l+o.w*col/3,right=o.l+o.w*(col+1)/3;
            face(left+.11,right-.11,yb+.46,jt-1.03,inset,rgb(col===1?0x759995:0x577d7e),out.glass);
          }
          face(o.l,o.r,yb+.21,yb+.45,.13,rgb(0x977e63),trim);
          graphicFace(out.graphics,'tickets',[W(o.l,inset+.1,jt-.86),W(o.r,inset+.1,jt-.86),W(o.r,inset+.1,jt-.10),W(o.l,inset+.1,jt-.10)]);
        }else{
          for(const col of [0,1])face(o.l+o.w*.5*col+.12,o.l+o.w*.5*(col+1)-.12,yb+.3,jt-.36,inset,rgb(0x415f61),out.glass);
        }
        if(j%3===1 && len>24){
          // Projecting pennant brackets can be seen along the street as well as straight on.
          const px=o.r+.35,yy=street+9;
          const corners=[W(px,.48,yy-2.75),W(px,1.79,yy-2.75),W(px,1.79,yy),W(px,.48,yy)];
          // The back face runs the other way along the bracket, so its lettering reads the right way round too.
          graphicFace(out.graphics,'banner',corners);graphicFace(out.graphics,'banner',[corners[1],corners[0],corners[3],corners[2]]);
          out.steel.quad(W(px-.045,.05,yy),W(px+.045,.05,yy),W(px+.045,1.91,yy),W(px-.045,1.91,yy),STEEL);
        }
      }
      // Sill.
      if (yb > street + 0.2) trim.quad(W(o.l, 0.1, yb), W(o.r, 0.1, yb), W(o.r, -depth, yb), W(o.l, -depth, yb), trimColor);
      // Recess (infill: dark glazing or the gate grille's shadowed void).
      if (!o.open) rec.quad(W(o.l, -depth, yb), W(o.r, -depth, yb), W(o.r, -depth, topY), W(o.l, -depth, topY), o.recess ?? recessColor);
      y = topY;
    }
    face(s0, s1, y, corniceY);
  }
  return u0 + len;
}

/** Run facades along a polyline (open), returning the total length. */
export function facadeLine(out, line, opts) {
  let u = opts.u0 ?? 0;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1];
    const street = typeof opts.street === 'function' ? opts.street(a, b) : opts.street;
    u = facade(out, a, b, { ...opts, street, base: typeof opts.base === 'function' ? opts.base(a, b) : opts.base, u0: u });
  }
  return u;
}
