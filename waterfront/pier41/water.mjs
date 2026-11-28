// The drawn shoreline cuts the ten-metre mesh with fishermans-wharf/shore-mask.png.
// This is its inner Pier 41 basin contour at 0.5 m/pixel, simplified by 0.62 m.
import { pointInPolygon } from '../../src/sim/world.ts';
import { wharfHeight } from '../fishermans-wharf/sites.mjs';
import { boardingHeight } from './boarding.mjs';

const basin = [
  [-1692,-1585],[-1692,-1521.5],[-1670,-1510.5],[-1670,-1509.5],[-1666.5,-1507.5],
  [-1656,-1506],[-1648,-1511.5],[-1647.5,-1515.5],[-1646.5,-1515.5],[-1645,-1518],
  [-1643.5,-1519],[-1637.5,-1519],[-1622.5,-1529],[-1621,-1534],[-1619.5,-1535.5],
  [-1616.5,-1537.5],[-1612,-1536.5],[-1604,-1542],[-1603.5,-1543],[-1607,-1547.5],
  [-1600,-1552],[-1600,-1558],[-1617,-1583],[-1625.5,-1577.5],[-1630,-1585],
];

function pier41Water(x,z) {
  if(x< -1692 || x> -1600 || z< -1585 || z> -1504) return null;
  if(boardingHeight(x,z)!==null || wharfHeight(x,z)!==null) return false;
  return pointInPolygon(x,z,basin) ? true : null;
}

export function surveyPier41WaterTile(tile) {
  if(tile.tileId!=='t-4_-4' || !tile.ground) return tile;
  return {...tile,ground:{...tile.ground,surveyedWater:pier41Water}};
}
