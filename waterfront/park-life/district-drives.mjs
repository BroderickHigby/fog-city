// Twelve two-minute drives (about 3,500 feet each way) along the main street of a district, for the counts of
// town-acts.spec-node.mjs and silly.spec-node.mjs: how many people and groups does a player pass?
/** Street, and a point on its busy part. */
export const DISTRICTS = { Mission: ['Mission St', -2450, 3300], Castro: ['Castro St', -3629, 3900], Haight: ['Haight St', -4600, 2650], Chinatown: ['Grant Ave', -1080, 300],
  'North Beach': ['Columbus Ave', -1300, -400], Sunset: ['Irving St', -7352, 3545], Richmond: ['Clement St', -6300, 1050], Fillmore: ['Fillmore St', -3400, 500],
  Bayview: ['3rd St', 200, 6500], 'Noe Valley': ['24th St', -3300, 4400], 'Union Square': ['Powell St', -1400, 900], 'Civic Center': ['Market St', -2000, 1700] };

/** The points of such a drive, 8 m apart, in the order in which a car passes them (the streets file lists the blocks in no order). */
export function districtDrive(roads, [street, x, z]) {
  const line = [];
  for (const e of roads.edges) if (e.name === street) for (let i = 1; i < e.points.length; i++) {
    const [ax, az] = e.points[i - 1], [bx, bz] = e.points[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / 8);
    for (let k = 0; k < n; k++) line.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]);
  }
  const c = line.reduce((m, p) => (Math.hypot(p[0] - x, p[1] - z) < Math.hypot(m[0] - x, m[1] - z) ? p : m));
  const drive = line.filter((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 535);
  const far = drive.reduce((m, p) => (Math.hypot(p[0] - c[0], p[1] - c[1]) > Math.hypot(m[0] - c[0], m[1] - c[1]) ? p : m)), along = (p) => (p[0] - far[0]) * (c[0] - far[0]) + (p[1] - far[1]) * (c[1] - far[1]);
  return drive.sort((a, b) => along(a) - along(b));
}
