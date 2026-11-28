// Clockwise in the game's x/z plane. OSM ways 693630796 and 693630795
// are separate building parts. The first edge of each ring faces Folsom.
export const towerRing = [
  [220.5, 601.49],
  [191.89, 630.07],
  [159.45, 595.0],
  [186.6, 567.86],
];
export const podiumRing = [towerRing[1], [161.62, 660.33], [127.74, 626.7], towerRing[2]];
export const cafeId = 'sf-6931afe41b09';
export const cafe = { from: 15.0, to: 29.0, door: 24.3 };
// Metres in the shop's Folsom-facing frame, with positive depth toward the curb.
export const coffeeRoom = { front: 0.03, back: -6.45, floor: 0.04 };
const street = elevation(towerRing[0], towerRing[1]);
const alongX = Math.cos(street.heading), alongZ = Math.sin(street.heading);
export function roomCoordinates(x,z) {
  const dx=x-towerRing[0][0], dz=z-towerRing[0][1];
  return {u:dx*alongX+dz*alongZ,d:dx*alongZ-dz*alongX};
}
export const grade = 3.78;
export const towerHeight = 121.92; // Studio Gang, 400 ft over grade.
export const podiumHeight = 32.5; // ten mapped levels, including tall street floor.
export const formerBuildings = [
  {
    id: '201006.0011024',
    footprint: [
      [203, 620.5],
      [186.41, 603.84],
      [177.14, 616.94],
      [191.9, 631.57],
    ],
    baseY: 3.95,
    topY: 12.62,
  },
  {
    id: '201006.0004075',
    footprint: [
      [177.14, 616.94],
      [151.33, 647.87],
      [163.37, 659.99],
      [191.9, 631.57],
    ],
    baseY: 4.53,
    topY: 15.01,
  },
];
export function replaceMiraSite(tile) {
  if (tile.tileId !== 't0_1' || !tile.buildings.some((b) => b.id === formerBuildings[0].id)) return tile;
  const buildings = tile.buildings.filter((b) => !formerBuildings.some((old) => old.id === b.id));
  for (const [name, footprint, height] of [
    ['tower', towerRing, towerHeight],
    ['wing', podiumRing, podiumHeight],
  ]) {
    buildings.push({
      id: '120-folsom-mira-' + name,
      footprint,
      baseY: grade - 0.8,
      topY: grade + height,
    });
  }
  return { ...tile, buildings };
}
export function elevation(a, b) {
  const width = Math.hypot(b[0] - a[0], b[1] - a[1]),
    dx = (b[0] - a[0]) / width,
    dz = (b[1] - a[1]) / width;
  return {
    width,
    heading: Math.atan2(dz, dx),
    point: (u, y, d = 0) => [a[0] + dx * u + dz * d, grade + y, a[1] + dz * u - dx * d],
  };
}
