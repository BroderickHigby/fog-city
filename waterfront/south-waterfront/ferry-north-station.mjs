// Previous architectural studies use equal bay pitches. Match their vertices to
// the surveyed pier axes while retaining the tower-centered frame everywhere else.
import stations from '../../assets/blender/data/north-passage-stations.json' with { type: 'json' };

export function ferryNorthStation(x) {
  const { oldAxes, axes } = stations;
  let i = 0;
  while (i < oldAxes.length - 2 && x > oldAxes[i + 1]) i++;
  const fraction = (x - oldAxes[i]) / (oldAxes[i + 1] - oldAxes[i]);
  return axes[i] + fraction * (axes[i + 1] - axes[i]);
}
