import * as T from 'three';
import { toLocal, toLatLon } from '../../src/geo/project.ts';
import { farTerrain } from '../../src/render/far-layer.ts';

// The city's 100 m background mesh contains a second copy of the near Marin coast.
// This mask shares the survey's water cut (art/marin-elevation.md). Filter terrain
// triangles before FarLayer builds its seam skirts and aprons, retaining any houses.
const eastEdge = toLocal(37.82, -122.448).x;
const southernEdge = toLocal(37.811, -122.51).z;
// Alcatraz is drawn by art/alcatraz.js: drop the 100 m lump (and its sand apron) under it.
const ISLAND = { south: 37.8205, north: 37.8331, west: -122.4309, east: -122.4149 };
const islandSW = toLocal(ISLAND.south, ISLAND.west), islandNE = toLocal(ISLAND.north, ISLAND.east);
export function omitMarinProxy(geometry, matrixWorld) {
  geometry.computeBoundingBox();
  const bounds = geometry.boundingBox.clone().applyMatrix4(matrixWorld);
  const marin = !(bounds.min.x >= eastEdge || bounds.min.z >= southernEdge);
  const island = bounds.max.x >= islandSW.x && bounds.min.x <= islandNE.x && bounds.max.z >= islandNE.z && bounds.min.z <= islandSW.z;
  if (!marin && !island) return null;
  const terrain = farTerrain(geometry, matrixWorld), omitted = new Set();
  for (const triangle of terrain.tris) {
    const inside = triangle.keys.every(key => {
      const p = terrain.points.get(key);
      const {lat,lon} = toLatLon(p.x,p.z);
      const northShore = 37.811 + .009*T.MathUtils.clamp((lon+122.51)/.03,0,1);
      return lon >= -122.63 && lon <= -122.448 && lat >= northShore && lat <= 37.958;
    }) || triangle.keys.every(key => {
      const p = terrain.points.get(key);
      const {lat,lon} = toLatLon(p.x,p.z);
      return lat >= ISLAND.south && lat <= ISLAND.north && lon >= ISLAND.west && lon <= ISLAND.east;
    });
    if (inside) omitted.add(triangle.t);
  }
  if (!omitted.size) return null;
  const index=geometry.index, count=index?.count ?? geometry.attributes.position.count, kept=[];
  for (let i=0; i<count; i+=3) {
    if (!omitted.has(i/3)) for (let k=i;k<i+3;k++) kept.push(index?index.getX(k):k);
  }
  // FarLayer uses one shared material for the complete cell.
  const result=geometry.clone().setIndex(kept);
  result.clearGroups();
  result.setDrawRange(0, kept.length);
  return result;
}
