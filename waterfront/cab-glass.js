// Keep the cabin visible head-on. At grazing incidence, the glass reflects more
// of the street and transmits less of the seats behind it. Three already applies
// Fresnel to specular light, but ordinary alpha blending attenuates that light a
// second time. Recover part of it without an extra render pass or scene copy.
export const GLASS_CACHE_KEY = 'fc-cab-glass-v1';

function glassShader(shader) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float edge = 1.0 - saturate(abs(dot(normal, geometryViewDir)));
      float edge5 = edge * edge * edge * edge * edge;
      diffuseColor.a = mix(diffuseColor.a, 1.0, edge5);
      outgoingLight += totalSpecular * (0.55 / max(diffuseColor.a, 0.1) - 0.55);
      #include <opaque_fragment>
    `);
}

export function finishGlass(material, convertible) {
  material.depthWrite = false;
  material.opacity = convertible ? 0.19 : 0.43;
  material.metalness = 0;
  material.onBeforeCompile = glassShader;
  material.customProgramCacheKey = () => GLASS_CACHE_KEY;
}

// The tail-lamp cover is moulded clear-red polycarbonate over the lamp chambers: a dielectric
// (index ~1.59) that mirrors the street as glass does and lets the chambers show through. As a
// plain blended material its reflection was multiplied by its own alpha (0.44), so the cover read
// as dull red plastic with the lamps painted on it. The glass's own program (same key, the same
// untextured transparent standard material) gives it its reflection back and the grazing-angle
// opacity of a real cover; its colour and alpha stay the model's.
export function finishLensCover(material) {
  material.depthWrite = false;
  material.metalness = 0;
  material.onBeforeCompile = glassShader;
  material.customProgramCacheKey = () => GLASS_CACHE_KEY;
}
