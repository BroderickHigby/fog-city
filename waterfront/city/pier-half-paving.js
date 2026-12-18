// Local metre coordinates on the strip between Pier 1 and the Gate B landing.
// The long axis follows the straight seawall edge traced in south-waterfront/sites.mjs.
// Panel spacing is estimated against Coralee's documented 5.49 m length in the front photo.
const paving = /* glsl */ `
  vec2 shore = normalize(vec2(34.4, 47.2));
  vec2 bay = vec2(shore.y, -shore.x);
  vec2 offset = fcP - vec2(-85.71, -103.46);
  vec2 metres = vec2(dot(offset, shore), dot(offset, bay)) + vec2(0.38, 0.92);
  const float panel = 1.8;
  vec2 cell = metres / panel;
  vec2 pixel = max(fwidth(metres), vec2(0.0001));
  // Stop at whole pours at the two landings, street edge and waterside edge.
  if (all(greaterThanEqual(cell, vec2(-10.0, -4.0))) && all(lessThan(cell, vec2(18.0, 6.0)))) {
    vec2 distanceToJoint = abs(fract(cell + 0.5) - 0.5) * panel;
    // Pixel coverage of a 12 mm groove, including grazing views down the walk.
    vec2 coverage = clamp((0.006 + pixel * 0.5 - distanceToJoint) / pixel, 0.0, 1.0);
    coverage = min(coverage, vec2(0.012) / pixel);
    float joint = max(coverage.x, coverage.y);
    float sand = fcN(metres * 92.0) - 0.5;
    float aggregate = fcN(metres * 24.0) - 0.5;
    float weathering = fcN(metres * 1.7) - 0.5;
    float tone = 1.0 + 0.065 * (fcRand(floor(cell)) - 0.5)
                     + 0.095 * weathering + 0.24 * aggregate * (1.0 - smoothstep(0.025, 0.09, fcPixelM))
                     + 0.37 * sand * fcFineVisible;
    diffuseColor.rgb = vec3(0.427, 0.297, 0.177) * tone * (1.0 - 0.61 * joint);
    roughnessFactor = 0.94;
    metalnessFactor = 0.0;
    normal = fcReliefNormal(-vViewPosition, nonPerturbedNormal,
      (sand * 0.0007 + aggregate * 0.0011) * fcFineVisible - joint * 0.002);
  }
`;

export function installPierHalfPaving(material) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey;
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    // The optional scans have set colour, roughness and normals here. Weather and scene
    // lighting still act on the local concrete in exactly the same way as the city pavement.
    const anchor = '#include <emissivemap_fragment>';
    shader.fragmentShader = shader.fragmentShader.replace(anchor, paving + '\n' + anchor);
  };
  material.customProgramCacheKey = () => `${key.call(material)}|wf:pier-half-paving`;
}
