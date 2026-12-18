// Digitised on the 2025 city RGB orthophoto. The survey frame is the Ferry Building in metres.
import {pointInPolygon} from '../../src/sim/world.ts';

export const walkOutline = [
  [-1798.3,-1498.0],[-1793.7,-1500.0],[-1689.8,-1495.7],[-1690.6,-1489.7],
  [-1703.8,-1489.0],[-1707.6,-1486.7],[-1795.3,-1490.65],[-1798.3,-1491.9],
];
export const pergolas = [
  [-1793.7,-1496.63],[-1779.75,-1496.2],[-1767.0,-1495.60],[-1754.22,-1495.06],
  [-1741.48,-1494.45],[-1728.80,-1494.05],[-1715.87,-1493.52],
];
export const curbPlanters = [
  [-1792.7,-1491.1],[-1789.5,-1490.95],[-1786.0,-1490.70],[-1779.3,-1490.61],
  [-1775.8,-1490.49],[-1772.5,-1490.24],[-1765.25,-1489.94],[-1761.85,-1489.89],
  [-1758.42,-1489.63],[-1751.75,-1489.44],[-1748.35,-1489.25],[-1744.89,-1489.16],
  [-1736.73,-1488.88],[-1733.1,-1488.68],[-1729.9,-1488.56],[-1723.2,-1488.25],
  [-1719.9,-1488.1],[-1716.58,-1487.9],
];
export function seawalkHeight(x,z) {
  if(x< -1798.3||x> -1689.8||z< -1500.0||z> -1486.7||!pointInPolygon(x,z,walkOutline))return null;
  // The quayside is level with the street at its curb. The coarse DEM falls into the water here.
  return 3.45 + .00035 * (x + 1743);
}
