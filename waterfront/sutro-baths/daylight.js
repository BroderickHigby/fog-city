// The weather's own light values, shared by the glass and the water of the
// hall so that both follow the time of day without being told.
import * as T from 'three';

export function daylight(group, low) {
  let root = group;
  while (root.parent) root = root.parent;
  const bay = root.getObjectByName(low ? 'low-sky-water' : 'atmosphere-water')?.material.uniforms;
  return {
    slopes: bay?.tWater,
    sunDir: bay?.uSunDir ?? { value: new T.Vector3(-.8, .48, .36) },
    sunLight: bay?.uSunLight ?? { value: new T.Vector3(3.4, 2.98, 2.5) },
    skyLight: bay?.uHemiSky ?? { value: new T.Vector3(.72, .93, 1.2) },
  };
}
