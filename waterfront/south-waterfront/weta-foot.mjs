// The 10 m water mask cuts across the middle of the WETA Plaza hardscape.
// Move just that run to the bay side of the terrace for walkers. Keep the
// original cab boundary, the adjacent shoreline and the water mask intact.
export function wetaFootWalls(walls) {
  if (!walls) return walls;
  const survey = [[120,115],[110,125],[100,125],[85,110],[85,100],[115,70]];
  const edge = [[120,115],[128,109],[138,100],[134.5,86.5],[120,65.7],[115,70]];
  const start = walls.segments.findIndex(w => w.kind === 'shore' && w.ax === 120 && w.az === 115);
  if (start < 0) return walls;
  const segments = walls.segments.slice();
  for (let i = 0; i < survey.length - 1; i++) {
    const w = segments[start + i];
    if (w?.kind !== 'shore' || w.ax !== survey[i][0] || w.az !== survey[i][1]
      || w.bx !== survey[i+1][0] || w.bz !== survey[i+1][1]) return walls;
    const [ax,az] = edge[i], [bx,bz] = edge[i+1];
    const len = Math.hypot(bx-ax, bz-az), ux = (bx-ax)/len, uz = (bz-az)/len;
    segments[start+i] = {...w, ax, az, bx, bz, len, ux, uz, nx:uz, nz:-ux};
  }
  // Both traces occupy the same four spatial bins. Include the whole short
  // run in each so the moved corners are found on both sides of a bin edge.
  const cells = new Map(walls.cells);
  const end = start + edge.length - 1;
  for (const [key, ids] of cells) {
    if (!ids.some(id => id >= start && id < end)) continue;
    const next = ids.filter(id => id < start || id >= end);
    for (let id = start; id < end; id++) next.push(id);
    cells.set(key, next.sort((a,b) => a-b));
  }
  return {...walls,segments,cells};
}
