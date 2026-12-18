// Local X is image-right, Y is up and Z points toward the street, in metres.
export function prismTriangles({xy, z: [back, front], detail = false}) {
  const rear = xy.map(([x,y]) => [x,y,back]);
  const face = xy.map(([x,y]) => [x,y,front]);
  const result = [];
  for (let i = 1; i + 1 < xy.length; i++) {
    result.push([face[0],face[i],face[i+1]]);
    if (!detail) result.push([rear[0],rear[i+1],rear[i]]);
  }
  // Tonal strips lie on an existing structural panel. Only their street face is visible.
  if (detail) return result;
  for (let i = 0; i < xy.length; i++) {
    const next = (i+1) % xy.length;
    result.push([rear[i],rear[next],face[next]], [rear[i],face[next],face[i]]);
  }
  return result;
}
