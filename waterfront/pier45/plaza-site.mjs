// City 2025 8 cm orthophoto, traced at the two rows of palms and the individual
// broadleaf crowns along Boudin. Public Works recorded six palms planted here in 2021.
// Heights are street-photo estimates. For a palm, the renderer measures to its crown joint.
export const PIER45_PLAZA_TREES = [
  [6104501, -1932.18, -1447.27, 2, 8.9],
  [6104502, -1927.55, -1447.91, 2, 9.1],
  [6104503, -1921.64, -1448.55, 2, 8.7],
  [6104504, -1921.27, -1428.09, 2, 8.6],
  [6104505, -1916.18, -1428.73, 2, 9.0],
  [6104506, -1910.73, -1429.55, 2, 8.8],
  [6104507, -1893.33, -1426.86, 0, 4.9],
  [6104508, -1888.61, -1428.60, 0, 4.4],
  [6104509, -1878.81, -1429.65, 0, 5.3],
  [6104510, -1868.01, -1431.38, 0, 5.1],
  [6104511, -1855.92, -1433.25, 0, 4.8],
  [6104512, -1847.00, -1434.83, 0, 5.0],
  [6104513, -1836.92, -1437.00, 0, 5.2],
  [6104514, -1827.42, -1438.50, 0, 4.8],
  // Four independent crowns on the pedestrian margin wrapping the silo and parking court.
  [6104515, -1822.67, -1443.17, 0, 4.4],
  [6104516, -1815.75, -1449.50, 0, 5.4],
  [6104517, -1816.75, -1455.58, 0, 5.6],
  [6104518, -1821.25, -1458.67, 0, 5.3],
];

const northwest = {x: -1950.33, z: -1422.92};
const northeast = {x: -1936.42, z: -1421.50};
const southwest = {x: -1951.46, z: -1404.06};
// IDs carry the approach edge used to animate each head from the actual traffic control.
// The March 2026 photograph sees the west-facing head immediately east of the medallion.
const bases = new Map([
  ['sig:n25594000:c12466000', northwest],
  ['sig:n25594000:c7457000', northeast],
  ['sig:n25594000:c7456000', southwest],
]);

export function correctPier45PlazaStreetDetail(detail) {
  const {furniture, signs} = detail;
  return {
    ...detail,
    furniture: furniture?.signals ? {...furniture, signals: furniture.signals.map(signal => {
      const base = bases.get(signal.id);
      return base ? {...signal, ...base} : signal;
    })} : furniture,
    signs: signs?.corners ? {...signs, corners: signs.corners
      // The freestanding plaza signal has a bare pole at street-blade height in both views.
      .filter(corner => corner.id !== 'corner:n25594000:3')
      .map(corner => corner.id === 'corner:n25594000:2'
        ? {...corner, x: northwest.x + 0.08, z: northwest.z} : corner)} : signs,
  };
}
