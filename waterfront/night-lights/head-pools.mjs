// Light from the headlamps on the road: the taxi's own and the nearest street cars'. A spot light a
// foot and a half off the ground meets the road almost edge on and leaves it dark, so the shaders
// of the road and its paint add the lit patch instead (head-light.js). No light, mesh or draw is added.
// Pure: no DOM and no clock. The arrays are the shader's uniforms, written in place.

/** The taxi (slot 0) and the street cars nearest to it. */
export const HEAD_POOLS = 6;
/** Street cars fade out over the last metres of this range. */
export const POOL_RANGE = 85;
/** How strong the patch is in each weather. By day and in the morning it is off. */
export const POOL_LEVEL = Object.freeze({ night: 1, 'blue-hour': .6, dusk: .4, fog: .35 });

export const headPools = {
  /** x, y, z of the point between the two lamps, and the level of that car. */
  at: new Float32Array(HEAD_POOLS * 4),
  /** Unit ground direction (x, z) and the slope along it (rise per metre). */
  way: new Float32Array(HEAD_POOLS * 3),
  count: { value: 0 },
  level: 0,
  /** The page's road shaders do not use the patches (phones). */
  off: false,
};

export function setPoolWeather(weather, pools = headPools) {
  pools.level = pools.off ? 0 : POOL_LEVEL[weather] ?? 0;
  if (!pools.level) pools.count.value = 0;
}

function put(pools, slot, p, d, level) {
  const flat = Math.hypot(d.x, d.z) || 1;
  pools.at.set([p.x, p.y, p.z, level], slot * 4);
  pools.way.set([d.x / flat, d.z / flat, d.y / flat], slot * 3);
}

/** The car the player drives: p between its lamps, d the way they point. */
export function setOwnPool(p, d, pools = headPools) {
  if (!pools.level) return;
  put(pools, 0, p, d, pools.level);
  pools.count.value = Math.max(1, pools.count.value);
}

/**
 * The street cars: [{ p, d, share }] (`share` of the taxi's own light, half of it without). The nearest take the free slots. A car fades with its distance to the
 * range and to the first car left out, so none appears or goes in one step.
 */
export function setStreetPools(cars, pools = headPools) {
  if (!pools.level || !pools.count.value) return;
  const [x, , z] = pools.at;
  const near = [];
  for (const car of cars) {
    const away = Math.hypot(car.p.x - x, car.p.z - z);
    if (away < POOL_RANGE) near.push({ car, away });
  }
  near.sort((a, b) => a.away - b.away);
  const edge = Math.min(POOL_RANGE, near[HEAD_POOLS - 1]?.away ?? POOL_RANGE);
  const used = Math.min(near.length, HEAD_POOLS - 1);
  for (let i = 0; i < used; i++) {
    const { car, away } = near[i];
    put(pools, i + 1, car.p, car.d, (car.share ?? .5) * pools.level * Math.min(1, (edge - away) / 14));
  }
  pools.count.value = 1 + used;
}

export const POOL_UNIFORMS = /* glsl */ `
uniform int headCount;
uniform vec4 headAt[${HEAD_POOLS}];
uniform vec3 headWay[${HEAD_POOLS}];
float headPool(vec3 p) {
  float sum = 0.;
  for (int i = 0; i < ${HEAD_POOLS}; i++) {
    if (i >= headCount) break;
    vec3 d = p - headAt[i].xyz;
    vec2 w = headWay[i].xy;
    float along = dot(d.xz, w);
    if (along < .3 || along > 60.) continue;
    float across = dot(d.xz, vec2(-w.y, w.x));
    // two lamps, whose cones widen and meet a few metres ahead
    float wide = .5 + along * .23;
    float a = (across - .62) / wide, b = (across + .62) / wide;
    float cone = exp(-a * a) + exp(-b * b);
    float reach = smoothstep(.3, 4., along) * (1. - smoothstep(24., 60., along)) / (1. + along * along / 260.);
    // (a street above or below the car's own stays dark)
    float same = 1. - smoothstep(1.6, 3.4, abs(d.y - along * headWay[i].z));
    sum += cone * reach * same * headAt[i].w;
  }
  return sum / (1. + .6 * sum); // (where the patches of several cars meet)
}`;
