// Source-derived crown forms near the North Beach, Castro, South Beach and
// Hayes Valley drives. Positive rows fit the existing inventory tree in place.
// Zero marks a retired planting or a trunk inside a mapped solid structure.
import catalog from './crowns.json' with { type: 'json' };
import magnolias from '../soma-streets/magnolias.json' with { type: 'json' };
import miraTrees from '../city-facades/mira/trees.json' with { type: 'json' };
const photoPlantings = [...magnolias.rows, ...miraTrees.rows];
const crowns = new Map([...catalog.rows, ...photoPlantings].map(row => [row[0], row]));

export function registerStreetCrowns(source) {
  const classes = [...source.classes];
  const index = ['', 'upright-broadleaf', 'spreading-broadleaf', 'southern-magnolia'].map((name) => {
    const existing = classes.indexOf(name);
    return name && existing < 0 ? classes.push(name) - 1 : existing;
  });
  const trees = [];
  // A photographed planting can be absent or listed as a potential site in the old tile.
  const missing = new Set(photoPlantings.map(row => row[0]));
  for (const record of source.trees) {
    missing.delete(record[0]);
    const change = crowns.get(record[0]);
    if (!change) {
      trees.push(record);
      continue;
    }
    const [, form, height, diameter, x = record[1], z = record[2], depth, heading] = change;
    if (form)
      trees.push(
        depth
          ? [record[0], x, z, index[form], height, diameter, undefined, depth, heading]
          : [record[0], x, z, index[form], height, diameter],
      );
  }
  for(const id of missing) {
    const [,form,height,width,x,z,depth,heading] = crowns.get(id);
    trees.push([id,x,z,index[form],height,width,undefined,depth,heading]);
  }
  return { ...source, classes, trees };
}
