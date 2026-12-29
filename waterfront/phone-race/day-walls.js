// The city's wall shader for a race that is always by day. Every window read five pictures: a room that a second, better
// room then covers, and three more for the lamps of the night. One picture is left, and three pictures less are held in
// memory. The lamps that burn by day keep one even warm tone.

const FIRST_ROOM = ['    // Room interior from the atlas: one cell per window', '#endif\n    if ( shop && far < 0.99 )'];
const LAMP_MEAN = ['vec3 fcMeanNight = textureLod( fcWindowNight,', '\n'];
const LAMP = ['fcAtlasNight = mix( fcMeanNight, textureGrad( fcWindowNight,', '\n'];
// The wall's grain stands out for 60 m; farther away its second picture only made the light uneven.
const GRAIN = 'vec3 kitDetail = textureGrad( fcKitDetail, layerUv, fcKitDx, fcKitDy ).rgb;';
const NEAR = 'fcPixelM < 0.06';
const LEFT_OUT = ['fcRoomDay', 'fcRoomNight', 'fcWindowNight'];

function cut(text, [from, to], put = '') {
  const at = text.indexOf(from), end = text.indexOf(to, at + from.length);
  if (at < 0 || end < 0) throw new Error(`the wall shader has changed: ${from.slice(0, 50)}`);
  return text.slice(0, at) + put + text.slice(end);
}

/** The finished shader text of a wall material, with less work in each pixel. Throws when the city's shader has changed. */
export function dayWalls(fragment) {
  let f = cut(fragment, FIRST_ROOM);
  f = cut(f, LAMP_MEAN, 'const vec3 fcMeanNight = vec3( 0.2512, 0.2003, 0.1392 );');
  f = cut(f, LAMP);
  if (!f.includes(GRAIN)) throw new Error('the wall shader has changed: the grain');
  return f.replace(GRAIN, () => `vec3 kitDetail = ${NEAR} ? textureGrad( fcKitDetail, layerUv, fcKitDx, fcKitDy ).rgb : vec3( 0.5, 0.5, 0.85 );`);
}

/** shared: the city's surface materials, with their pictures (loadSurfaces). Call before the first frame, after every other patch. */
export function useDayWalls(shared) {
  const m = shared.buildingFlat, before = m.onBeforeCompile, name = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    if (!shader.uniforms.fcWindowDay) return; // Without the new atlas the city still draws its original rooms.
    shader.fragmentShader = dayWalls(shader.fragmentShader);
    for (const name of LEFT_OUT) { shader.uniforms[name]?.value?.image?.close?.(); delete shader.uniforms[name]; }
  };
  m.customProgramCacheKey = () => name() + ':phone-day:1';
  m.needsUpdate = true;
}
