// Rebuild from the four DataSF queries recorded in crowns.json. Pass a directory
// of cached <district>-source.json responses to reproduce the original snapshot.
import fs from 'node:fs';
import survey from './castro-crowns.json' with { type: 'json' };
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { prepareWorld } from '../world.mjs';
import {
  meshGroundHeight as groundHeight,
  blocksBand,
  nearbyBuildings,
  closestOnBoundary,
  pointInPolygon,
} from '../../src/sim/world.ts';
import { createFoliagePrototype } from '../../src/render/foliage.ts';
import { foliagePlacements } from '../../src/render/street-trees.ts';
import { decodeJunction } from '../../src/render/street-markings.ts';
import { TreeClearance } from '../../pipeline/lib/tree-clearance.ts';
import { treeProfile } from '../../pipeline/lib/tree-profile.ts';
import { treeHeight } from '../../pipeline/lib/street-trees.ts';

const traced = new Map(survey.rows.map(([id, x, z, diameter]) => [id, { x, z, diameter }]));
const tileDir = fileURLToPath(new URL('../../public/tiles/sf/', import.meta.url));
const read = (name) => JSON.parse(fs.readFileSync(path.join(tileDir, name)));
export const routeBounds = {
  'north-beach': [-1650, -735, -1194, -285],
  castro: [-3834, 3721, -3428, 4189],
  ballpark: [56, 1575, 506, 2023],
  'hayes-valley': [-2907, 1873, -2439, 2286],
};
const within = (x, z, b) => x >= b[0] && z >= b[1] && x <= b[2] && z <= b[3];

export function crownForm(name) {
  if (/stump|^pave|^planting site|potential site|^empty site/i.test(name)) return { form: 0 };
  const genus = name.split(/\s/)[0];
  if (genus === 'Ginkgo') return { form: 1, ratio: name.includes('Princeton Sentry') ? 0.35 : 0.51 };
  if (
    /^(Pyrus|Liquidambar|Lophostemon|Magnolia|Lyonothamnus|Grevillea|Arbutus|Eucalyptus|Metrosideros|Tristaniopsis|Acacia)$/.test(
      genus,
    )
  )
    return { form: 1, ratio: genus === 'Pyrus' ? 0.56 : 0.62 };
  if (
    /^(Ficus|Ulmus|Quercus|Platanus|Corymbia|Acer|Fraxinus|Schinus|Jacaranda|Melaleuca|Prunus|Eriobotrya|Callistemon|Pittosporum|Photinia|Ligustrum|Crataegus|Carpinus|Tilia|Olea|Malus|Laurus|Celtis|Brachychiton|Hymenosporum)$/.test(
      genus,
    )
  )
    return { form: 2, ratio: /^(Ficus|Ulmus|Platanus|Quercus)$/.test(genus) ? 0.89 : 0.71 };
  return null;
}

export function trunkWallDistance(world, x, y, z, height, radius) {
  let distance = Infinity;
  for (const b of nearbyBuildings(world, x, z, radius)) {
    if (!blocksBand(b, y, y + height) || b.baseY > y + height) continue;
    if (pointInPolygon(x, z, b.footprint)) return 0;
    distance = Math.min(distance, Math.sqrt(closestOnBoundary(x, z, b.footprint).d2));
  }
  return distance;
}

export function makeRoadClearance(world, roads, additionalBounds = []) {
  const boxes = [...Object.values(routeBounds), ...additionalBounds].map(([x0, z0, x1, z1]) => [
    x0 - 120,
    z0 - 120,
    x1 + 120,
    z1 + 120,
  ]);
  const clearance = new TreeClearance(
    {
      ...roads,
      edges: roads.edges.filter((e) => e.points.some(([x, z]) => boxes.some((b) => within(x, z, b)))),
    },
    (x, z) => groundHeight(world, x, z),
  );
  for (const row of read('street-markings.json').junctions) {
    const junction = decodeJunction(row);
    if (junction && boxes.some((b) => within(junction.x, junction.z, b)))
      clearance.addJunction(junction.ring, junction.x, junction.z);
  }
  return clearance;
}

export function profileFor(form) {
  const parts = [false, true].flatMap((far) => {
    const p = createFoliagePrototype(0, far, form === 1 ? 3 : 4);
    return [p.bark, p.leaves];
  });
  const profile = treeProfile(parts);
  for (const part of parts) part.dispose();
  return profile;
}

export function crownMatrix(record, ground) {
  const placement = foliagePlacements(
    [record],
    ['', 'upright-broadleaf', 'spreading-broadleaf'],
    ground,
  )[0];
  const { x, y, z, heading, scale, widthScale, depthScale } = placement;
  const v = 0.5 + 0.5 * Math.sin(x * 0.17 + z * 0.31);
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading),
    new THREE.Vector3(
      depthScale ? widthScale : widthScale * (0.88 + v * 0.24),
      scale,
      depthScale ?? widthScale * (1.1 - v * 0.2),
    ),
  );
}

/** Check the full ellipse under the roof and road clearance bands. Stretching a
 * circle along the street fits within a capsule of its original radius. A sweep
 * step of 10 cm leaves at most 5 cm between the tested envelope and its bound. */
export function tracedCrownFits(world, road, profile, id, x, z, height, width, depth, heading) {
  const ground = (x, z) => groundHeight(world, x, z),
    y = ground(x, z);
  const matrix = crownMatrix([id, x, z, 1, height, width, undefined, width, heading], ground);
  const along = (depth - width) / 2;
  const steps = Math.max(1, Math.ceil((2 * along) / 0.1));
  for (let i = 0; i <= steps; i++) {
    const offset = along * ((2 * i) / steps - 1),
      xx = x + Math.sin(heading) * offset,
      zz = z + Math.cos(heading) * offset;
    matrix.elements[12] = xx;
    matrix.elements[14] = zz;
    if (
      trunkWallDistance(world, xx, y, zz, height, width / 2 + 0.35) < width / 2 + 0.3 ||
      !road.allows(profile, matrix)
    )
      return false;
  }
  return true;
}

async function bake(directory) {
  const { world, roads } = prepareWorld(
    fs.readFileSync(path.join(tileDir, 'world.colliders.bin')),
    read('roads.json'),
    read('boundary.json'),
  );
  const ground = (x, z) => groundHeight(world, x, z);
  const road = makeRoadClearance(world, roads),
    profiles = [null, profileFor(1), profileFor(2)];
  const source = new Map(),
    urls = [];
  for (const [name, [x0, z0, x1, z1]] of Object.entries(routeBounds)) {
    const lat = (z) => 37.7955 - z / 110992.5853,
      lon = (x) => -122.3937 + x / 88075.7734;
    const url = new URL('https://data.sfgov.org/resource/tkzw-k3nq.json');
    url.search = new URLSearchParams({
      $select: 'treeid,species,mapdbh,latitude,longitude',
      $where: `latitude between ${lat(z1)} and ${lat(z0)} and longitude between ${lon(x0)} and ${lon(x1)}`,
      $order: 'treeid',
      $limit: '20000',
    });
    urls.push(url.href);
    const rows = directory
      ? JSON.parse(fs.readFileSync(path.join(directory, name + '-source.json')))
      : await (await fetch(url)).json();
    for (const tree of rows) source.set(Number(tree.treeid), tree);
  }
  const rows = [];
  for (const [id, sourceX, sourceZ, cls, oldHeight] of read('street-trees.json').trees) {
    const data = source.get(id);
    if (!data || cls !== 0 || !Object.values(routeBounds).some((b) => within(sourceX, sourceZ, b)))
      continue;
    // Keep tree IDs at the planted locations. A changed ID/geocode more than
    // one planting pit away cannot establish the species at the shipped point.
    if (
      Math.hypot(
        (Number(data.longitude) + 122.3937) * 88075.7734 - sourceX,
        (37.7955 - Number(data.latitude)) * 110992.5853 - sourceZ,
      ) > 3
    )
      continue;
    const match = crownForm(data.species);
    if (!match) continue;
    if (match.form === 0) {
      rows.push([id, 0]);
      continue;
    }
    const crown = traced.get(id);
    const x = crown?.x ?? sourceX,
      z = crown?.z ?? sourceZ;
    const dbhHeight = Number(data.mapdbh) > 0 ? treeHeight('broadleaf', Number(data.mapdbh)) : oldHeight;
    const height = Math.round(10 * Math.max(dbhHeight, crown ? crown.diameter * 1.45 : 0)) / 10;
    const { form, ratio } = match,
      profile = profiles[form];
    const y = ground(x, z);
    const naturalDiameter = crown?.diameter ?? height * ratio;
    if (crown) {
      // Preserve the photographed spread along Castro, and prune only on the
      // across-street axis where the game curb or surveyed frontage needs it.
      const heading = 0.073;
      let width = naturalDiameter,
        depth = naturalDiameter;
      while (
        width >= 0.9 &&
        !tracedCrownFits(world, road, profile, id, x, z, height, width, depth, heading)
      )
        width = Math.round((width - 0.1) * 10) / 10;
      if (width >= 0.9) {
        rows.push([id, form, height, width, x, z, depth, heading]);
        continue;
      }
    }
    const nearest = trunkWallDistance(world, x, y, z, height, naturalDiameter * 0.57 + 0.4);
    // Cover the widest of both LODs, the per-tree ovality and wind on leaf tips.
    const ovality = 0.5 + 0.5 * Math.sin(x * 0.17 + z * 0.31);
    const widthFactor = Math.max(0.88 + ovality * 0.24, 1.1 - ovality * 0.2);
    let diameter = Math.floor(Math.min(naturalDiameter, (2 * (nearest - 0.28)) / widthFactor) * 10) / 10;
    if (diameter < 0.85) {
      rows.push([id, 0]);
      continue;
    }
    while (
      diameter >= 0.85 &&
      !road.allows(profile, crownMatrix([id, x, z, form, height, diameter], ground))
    )
      diameter = Math.floor(diameter * 0.87 * 10) / 10;
    if (diameter >= 0.85)
      rows.push(crown ? [id, form, height, diameter, x, z] : [id, form, height, diameter]);
    // If a low tree cannot fit the road, its originally cleared shape is safer.
    else if (nearest < naturalDiameter / 2 + 0.28) rows.push([id, 0]);
  }
  const out = {
    source:
      'San Francisco Public Works, Street Tree Inventory (DataSF tkzw-k3nq, PDDL). Species and trunk diameter keyed to planted IDs. Castro widths from the 2025 aerial tracing. Other crown dimensions inferred from form, trunk diameter and mapped clearance.',
    urls,
    rows,
  };
  fs.writeFileSync(
    new URL('crowns.json', import.meta.url),
    JSON.stringify(out).replaceAll('],[', '],\n[') + '\n',
  );
  console.log(
    rows.length,
    'enriched trees, including',
    rows.filter((row) => row[1] === 0).length,
    'retired or obstructed points',
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await bake(process.argv[2]);
