// Street depth is measured inward from the Ferry's west wall. The body polygon
// wraps the public route on three sides, including the turn into the nave.
import passage from '../../assets/blender/data/north-public-passage-contact.json' with { type: 'json' };
import stations from '../../assets/blender/data/north-passage-stations.json' with { type: 'json' };

const {street, foyer, throat, nave, gotts} = passage;
const northAxes = stations.northEndAxes;
const finalOpening = (northAxes.at(-2) + northAxes.at(-1)) / 2 + gotts.archRadius;

export const publicPassageProfile = [
  [street.startX, foyer.depth], [throat.leftX, foyer.depth],
  [throat.leftX, nave.backDepth], [nave.rightX, nave.backDepth],
  [nave.rightX, nave.frontDepth], [throat.rightX, nave.frontDepth],
  [throat.rightX, foyer.depth], [street.endX, foyer.depth],
  [street.endX, gotts.glassDepth], [finalOpening, gotts.glassDepth],
];

// The nave turns behind Gott's. Outside this L-shaped public route the raw
// terrain belongs to the surrounding tenant and has no public paving finish.
export function withinPublicPassage(x, depth) {
  if (depth <= foyer.depth) return x >= street.startX && x <= street.endX;
  if (depth < nave.frontDepth) return x >= throat.leftX && x <= throat.rightX;
  return x >= nave.leftX && x <= nave.rightX;
}

export function addPublicPassageParts(parts, part, rect, grade, addArchSoffit) {
  const solid = (id, left, right, front, back) => part('public-' + id, rect(left, right, front, back));
  const overhead = (id, left, right, front, back, height) =>
    ({...solid(id, left, right, front, back), underY: grade + height});
  parts.push(
    solid('south-pier', street.startX, street.clearLeftX, 0, street.pierDepth),
    solid('north-pier', street.clearRightX, street.endX, 0, street.pierDepth),
    solid('south-return', street.startX - foyer.boundaryThickness, street.startX, foyer.southWallFromDepth, foyer.depth),
    overhead('entry-lintel', street.clearLeftX, street.clearRightX, 0, street.pierDepth, street.lintelHeight),
    overhead('foyer-ceiling', street.startX, street.endX, street.pierDepth, foyer.depth, street.soffitHeight),
    overhead('throat-ceiling', throat.leftX, throat.rightX, throat.entryDepth, throat.endDepth, throat.ceilingHeight),
    overhead('nave-ceiling', nave.leftX, nave.rightX, nave.frontDepth, nave.backDepth, nave.ceilingHeight),
  );
  // The divided rear window is reachable from the nave. Its bronze rails
  // stand 103 mm proud of the wall, with air between the rails and mullions.
  const rear = nave.backDepth, glassLeft = nave.leftX + .38, glassRight = nave.rightX - .42;
  const windowBand = (id, left, right, front, back, low, high) =>
    ({...solid(id, left, right, front, back), topY: grade + high, underY: grade + low});
  parts.push(windowBand('nave-rear-pane', glassLeft, glassRight, rear - .028, rear, .98, 3.96));
  for (let i = 0; i <= 6; i++) {
    const x = glassLeft + (glassRight - glassLeft) * i / 6;
    parts.push(windowBand('nave-mullion-' + i, x - .026, x + .026, rear - .0815, rear - .0165, .93, 3.99));
  }
  for (const height of [.98, 2.97, 3.96]) {
    parts.push(windowBand('nave-rail-' + height, glassLeft - .04, glassRight + .04, rear - .103, rear - .013,
      height - .0425, height + .0425));
  }
  // Both returns and the north throat wall use the same section of bronze
  // framing. The normal points from the wall into the public walking space.
  for (const [name, wall, normal, spans] of [
    ['north-foyer', street.endX, -1, [[1.42,3.60], [4.08,6.70]]],
    ['south-foyer', street.startX, 1, [[4.18,6.91]]],
    ['north-throat', throat.rightX, -1, [[9.25,11.84], [13,15.25]]],
  ]) {
    for (const [index, [start, end]] of spans.entries()) {
      const sideBand = (piece, fromWall, toWall, d0, d1, low, high) => {
        const a = wall + normal * fromWall, b = wall + normal * toWall;
        return windowBand(name + '-' + index + '-' + piece, Math.min(a,b), Math.max(a,b), d0,d1,low,high);
      };
      parts.push(sideBand('glass', 0,.015, start,end, 1.11,3.66));
      for (const depth of [start,(start+end)/2,end]) {
        parts.push(sideBand('mullion-' + depth, .0085,.0535, depth-.024,depth+.024, 1.07,3.69));
      }
      for (const [height, thickness] of [[1.085,.105], [2.86,.062], [3.67,.085]]) {
        parts.push(sideBand('rail-' + height, .006,.076, start-.035,end+.035,
          height-thickness/2,height+thickness/2));
      }
    }
  }
  for (let i = 0; i < northAxes.length - 1; i++) {
    const left = northAxes[i], right = northAxes[i + 1], center = (left + right) / 2;
    parts.push(solid('gotts-left-' + i, left, center - gotts.archRadius, 0, gotts.pierDepth),
      solid('gotts-right-' + i, center + gotts.archRadius, right, 0, gotts.pierDepth));
    addArchSoffit(parts, overhead, 'gotts-arch-' + i, center, gotts.archRadius, gotts.pierDepth, gotts.springHeight);
  }
}
