// Where the Alcatraz heist's road goes from Merchant Rd up to the Golden Gate Bridge (heist/deck.mjs; its spec holds the
// two together), and the south end of the bridge itself, whose road is low over the bluff. No tree stands in it.
const WAY = [[-7274.6, -1040], [-7279.1, -1067.6], [-7288.1, -1094], [-7299.5, -1119.6], [-7311.6, -1144.8], [-7322.6, -1170.5], [-7330.7, -1197.3], [-7333.3, -1213.1], [-7349.6, -1379.5], [-7376.4, -1652.3]];
/** Is a tree at (x, z) in the way: its trunk or its low branches over the road? */
export function inBridgeWay(x, z) {
  if (x > -7255 || x < -7400 || z > -1020 || z < -1680) return false;
  for (let i = 1; i < WAY.length; i++) {
    const [ax, az] = WAY[i - 1], dx = WAY[i][0] - ax, dz = WAY[i][1] - az, u = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    if (Math.hypot(x - ax - dx * u, z - az - dz * u) < (z > -1213 ? 12 : 20)) return true;
  }
  return false;
}
