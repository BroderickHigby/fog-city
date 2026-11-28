// Place sparse stars in celestial coordinates so they hold still when the camera
// moves. Fade the lowest stars into city skyglow and integrate sub-pixel points.
export const STARLIGHT = /* glsl */ `
vec3 fcStars(vec3 direction) {
  vec2 uv = vec2(atan(direction.x, -direction.z), asin(clamp(direction.y, -1.0, 1.0))) * (192.0 / 6.2831853);
  vec2 cell = floor(uv);
  vec3 seed = fract(sin(vec3(dot(cell, vec2(41.13, 17.71)), dot(cell, vec2(13.27, 53.67)),
    dot(cell, vec2(19.43, 31.79)))) * 31971.31);
  vec2 offset = fract(uv) - mix(vec2(.2), vec2(.8), seed.xy);
  offset.x *= max(length(direction.xz), .25);
  float pixel = clamp(max(fwidth(uv.x) * length(direction.xz), fwidth(uv.y)), .012, .24);
  float radius = .018 + .025 * seed.z;
  float star = 1.0 - smoothstep(max(radius - pixel, 0.0), radius + pixel, length(offset));
  star *= min(1.0, radius * radius / (pixel * pixel)) * smoothstep(.78, .99, seed.z);
  return vec3(.65, .79, 1.0) * star * smoothstep(.04, .27, direction.y);
}
`;
