// Street-grid coordinates are in metres. Intersect the reflected ray with the
// measured adjacent buildings before falling back to sky. Shared by fitted glass.
export const reflectedBlock = `
float gridLine(float coord, float halfWidth, float pixel) {
  float distanceToLine = abs(fract(coord + .5) - .5);
  float width = max(.001, pixel);
  return 1.0 - smoothstep(halfWidth - width * .5, halfWidth + width * .5, distanceToLine);
}
void reflectTower(vec3 o, vec3 d, vec4 bounds, float roof, float warmth, float eyeDistance,
                  inout float nearest, inout vec3 reflected) {
  vec3 inv = sign(d) / max(abs(d), vec3(.0001));
  vec3 a = (vec3(bounds.x, 3.0, bounds.y) - o) * inv;
  vec3 b = (vec3(bounds.z, roof, bounds.w) - o) * inv;
  vec3 enter = min(a,b), leave = max(a,b);
  float hit = max(max(enter.x, enter.y), enter.z);
  if (hit < 0.0 || hit >= nearest || hit > min(min(leave.x,leave.y),leave.z)) return;
  nearest = hit;
  vec3 p = o + hit * d;
  float along = enter.x > enter.z ? p.z : p.x;
  float pitch = mix(2.55,3.5,warmth);
  // Distant ribs converge to their mean coverage rather than sparkling.
  float footprint = max(.025, (hit + eyeDistance) * .00085);
  float ribs = gridLine(along / pitch,.09,footprint/pitch);
  float floors = gridLine(p.y / 4.0,.075,footprint/4.0);
  float stone = max(ribs, floors);
  vec3 face = mix(vec3(.085,.097,.109), vec3(.19,.154,.107), warmth);
  reflected = mix(vec3(.026,.035,.048),face,stone) * (enter.x > enter.z ? .76 : 1.0);
}
`;
