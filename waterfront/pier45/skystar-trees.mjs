// San Francisco Public Works trees 135168–135181, all Platanus × hispanica.
// Diameters follow the 2025 8 cm orthophoto. The three unlocated records at
// 135181's precise coordinate are distributed over the remaining three crowns
// west of it; their individual ID-to-crown correspondence is inferred.
export const skyStarTrees = [
  // id, x, z, height (m), crown diameter (m)
  [135168, -1682.3, -1468.8, 6.4, 5.4],
  [135169, -1687.6, -1466.9, 5.9, 3.7],
  [135170, -1687.7, -1470.9, 5.5, 3.4],
  [135171, -1692.7, -1465.9, 5.5, 3.4],
  [135172, -1692.3, -1471.5, 5.5, 5.4],
  [135173, -1697.5, -1466.0, 5.9, 4.3],
  [135174, -1697.5, -1472.8, 6.4, 5.0],
  [135175, -1704.7, -1466.4, 5.9, 5.0],
  [135176, -1704.5, -1473.0, 6.4, 6.4],
  [135177, -1716.5, -1459.3, 6.8, 8.6],
  [135178, -1737.6, -1456.0, 7.2, 8.2],
  [135179, -1752.3, -1453.3, 7.2, 7.9],
  [135180, -1759.8, -1452.2, 7.6, 7.8],
  [135181, -1767.1, -1451.0, 7.2, 7.5],
  [261228, -1774.2, -1449.9, 6.5, 6.9],
  [261229, -1780.9, -1448.8, 6.5, 6.5],
  [261230, -1787.4, -1447.8, 6.5, 7.4],
];
const surveyed = new Map(skyStarTrees.map(tree => [tree[0],tree]));

export function registerSkyStarTrees(streetTrees) {
  const classes = [...streetTrees.classes];
  let plane = classes.indexOf('london-plane');
  if (plane < 0) plane = classes.push('london-plane') - 1;
  return {...streetTrees, classes, trees:streetTrees.trees.map(tree => {
    const row = surveyed.get(tree[0]);
    if (!row) return tree;
    const [id,x,z,height,diameter] = row;
    return [id,x,z,plane,height,diameter];
  })};
}
