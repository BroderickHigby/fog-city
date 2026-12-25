// Grass right up to the sidewalk.
//
// The ground is a lattice 10 m apart, and a point of it whose triangles touch a road keeps its gray. So a bare
// strip as wide as a lane, with paving joints, lay between every sidewalk and the lawn, hill or yard behind it.
// Two numbers a point close it: whether grass may grow there, and how far the point is from the back of the
// nearest sidewalk (metres, negative on the road). Between the points the distance changes evenly, so the
// shader finds the back of the sidewalk itself and ends the grass there. The ground's own colors stay as they
// are: without the two numbers nothing changes (?verge=0).
const CELL = 40, REACH = 14, FRONT_M = 13.5, BANK = 0.3;
/** The foot and the top of a bank are less steep: they count beside a point that is a bank. */
export const BANK_EDGE = 0.12;

/**
 * Fisherman's Wharf and Pier 39: from the middle of Jefferson Street and The Embarcadero out to the water the
 * ground is quay, all paving. No strip of grass grows there.
 */
export const QUAY = Object.freeze([[-2260, -1362], [-2091, -1389], [-1802, -1434], [-1681, -1470], [-1479, -1425], [-1352, -1400],
  [-1198, -1319], [-1061, -1253], [-954, -1178], [-836, -1070], [-708, -940], [-600, -1900], [-2260, -1900]]);

export function createVerge() {
  const cells = new Map(), key = (i, j) => i + ',' + j;
  const verge = {
    /** A road from a to b (or a junction: a = b), half = its half width with the sidewalk. */
    addRoad(ax, az, bx, bz, half) {
      const r = half + REACH, road = [ax, az, bx - ax, bz - az, half];
      for (let i = Math.floor((Math.min(ax, bx) - r) / CELL); i <= Math.floor((Math.max(ax, bx) + r) / CELL); i++)
        for (let j = Math.floor((Math.min(az, bz) - r) / CELL); j <= Math.floor((Math.max(az, bz) + r) / CELL); j++) {
          const list = cells.get(key(i, j));
          if (list) list.push(road); else cells.set(key(i, j), [road]);
        }
    },
    /** Metres from the back of the nearest sidewalk, negative on the road, at most REACH. */
    distance(x, z) {
      let best = REACH;
      for (const [ax, az, dx, dz, half] of cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
        const l2 = dx * dx + dz * dz, t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
        best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t) - half);
      }
      return best;
    },
    /** Whether a point lies in front of a house: between its wall and the street, where a block of the city is paved, not green. */
    front(x, z, building) {
      if (verge.distance(x, z) > FRONT_M) return false;
      for (let k = 0; k < 8; k++) for (const m of [5, 9, 13]) if (building(x + Math.cos(k * Math.PI / 4) * m, z + Math.sin(k * Math.PI / 4) * m)) return true;
      return false;
    },
    /**
     * Whether a point lies on a bank: ground that rises or falls steeply away from the street (slope sx, sz), with
     * no house between it and the street. `edge`: its foot or top, less steep, whichever way it falls. Nobody paves a bank, so it is green up to the house behind it.
     */
    bank(x, z, sx, sz, building, edge = false) {
      if (sx * sx + sz * sz < (edge ? BANK_EDGE : BANK) ** 2) return false;
      const d = verge.distance(x, z);
      if (d >= REACH) return true;
      const nx = verge.distance(x + 1, z) - verge.distance(x - 1, z), nz = verge.distance(x, z + 1) - verge.distance(x, z - 1), l = Math.hypot(nx, nz);
      if (l < 0.5 || (!edge && Math.abs(sx * nx + sz * nz) / l < BANK)) return false;
      for (let m = 3; m < Math.max(4, d); m += 3) if (building(x - nx / l * m, z - nz / l * m)) return false;
      return true;
    },
    /**
     * Whether grass may reach a paved point: no building or plaza within 14 m, and open land on at least two
     * of the eight sides. A street between houses keeps its paving.
     */
    open(x, z, building, plaza) {
      const c = (k) => Math.cos(k * Math.PI / 4), s = (k) => Math.sin(k * Math.PI / 4), sides = [0, 1, 2, 3, 4, 5, 6, 7];
      const off = sides.filter((k) => verge.distance(x + c(k) * 16, z + s(k) * 16) > 0);
      if (off.length < 2) return false;   // the middle of a road: most of them
      if (building(x, z) || plaza(x, z)) return false;
      for (const k of sides) for (const m of [14, 7]) if (building(x + c(k) * m, z + s(k) * m) || plaza(x + c(k) * m, z + s(k) * m)) return false;
      return off.filter((k) => !building(x + c(k) * 16, z + s(k) * 16)).length >= 2;
    },
  };
  return verge;
}

export const VERGE_VERTEX = /* glsl */ `attribute vec2 fcVerge;
varying vec2 vFcVerge;`;

/** Grass where all three corners allow it, from the back of the sidewalk on, with a slightly ragged edge. */
export const VERGE_FRAGMENT = /* glsl */ `if ( vFcVerge.x > 0.5 ) {
    float fcVergePx = clamp( fwidth( vFcVerge.y ), 0.03, 0.6 );
    float fcVergeFray = ( fcCoverNoise( vFcWorld.xz * 2.3 ) - 0.5 ) * 0.24;
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.117, 0.193, 0.045 ), smoothstep( 0.0, fcVergePx, vFcVerge.y - 0.15 + fcVergeFray ) * smoothstep( 0.5, 0.56, vFcVerge.x + fcVergeFray * 0.5 ) );
  }`;
