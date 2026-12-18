// Sutro Heights, inside the Point Lobos Avenue hairpin. Local metres from
// (-10500, 1800). Follow the back of the 2.35 m walk on DataSF c10544000.
// North edge as z(x), then west edge as x(z) from the shared turning point.
const north = [
  [-39.9,48.5], [-35.9,46.1], [-32.7,44.5], [-21,40.1], [-8,38.5],
  [6,37.8], [22,39], [36,38.9], [57,36.5], [77,30.9], [94,23.2],
  [101,19.9], [132,-.9],
];
const west = [
  [48.5,-39.9], [50.2,-42.9], [52.3,-44.6], [55.3,-47.1], [57.8,-48.3],
  [60.9,-49.4], [68.1,-50.3], [72,-50.1], [84.4,-47.6], [133.1,-27.4],
  [140.4,-23], [147,-17.4], [155,-9], [160,-2.9], [170.9,8.3],
  [184,18.9], [209,35.7], [228,49.8], [245,65.7], [255,77],
];
function edge(points, t) {
  for (let i=1; i<points.length; ++i) {
    const [a,u]=points[i-1], [b,v]=points[i];
    if (t<=b) return u + (v-u)*Math.max(0, (t-a)/(b-a));
  }
  return points.at(-1)[1];
}

// Approximate inward clearance for plants. The short edges fade into the park.
export function bluffMargin(x,z) {
  x+=10500;
  z-=1800;
  return Math.min(z-edge(north,x), x-edge(west,z), 132-x, 255-z);
}

// Compile the same two short profiles into the terrain shader. The coarse
// 10 m tile triangles cannot mark the curb accurately by vertex colour alone.
// Only fragments in this bend run the profile, with no mask texture or decal.
function profile(name, points) {
  const f = n => n.toFixed(5);
  const lines = points.slice(1).map(([b,v], i) => {
    const [a,u] = points[i];
    return `if (t <= ${f(b)}) return ${f(u)} + (t - (${f(a)})) * ${f((v-u)/(b-a))};`;
  });
  return `float ${name}(float t) {
    if (t <= ${f(points[0][0])}) return ${f(points[0][1])};
    ${lines.join('\n    ')}
    return ${f(points.at(-1)[1])};
  }`;
}
export const POINT_LOBOS_GLSL = /* glsl */ `
${profile('fcLobosNorth', north)}
${profile('fcLobosWest', west)}
float fcPointLobos(vec2 world) {
  vec2 p = world - vec2(-10500.0,1800.0);
  if (p.x < -51.0 || p.x >= 132.0 || p.y < -1.0 || p.y >= 255.0) return 0.0;
  float inward = min(p.y - fcLobosNorth(p.x), p.x - fcLobosWest(p.y));
  // Blend under the raised curb's back lip and fade into the park at the ends.
  return smoothstep(-0.52, 0.12, inward) * smoothstep(0.0, 20.0, min(132.0-p.x,255.0-p.y));
}
`;
