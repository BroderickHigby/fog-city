// Southbound between Howard and Folsom. The two carriageways here are distinct
// native edges. Either the route or the neighbourhood streamer can traverse an
// edge backwards, so use the kerb's physical outward normal to choose the median.
export function isHowardMedianPaving(segment) {
  if (segment.edge !== 'c12551102' || segment.a.nx < .65 || segment.b.nx < .65) return false;
  const north = Math.min(segment.a.z, segment.b.z), south = Math.max(segment.a.z, segment.b.z);
  return north >= 355 && south <= 449;
}
