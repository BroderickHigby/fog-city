// Keep the cabin visible head-on. At grazing incidence, the glass reflects more
// of the street and transmits less of the seats behind it. Three already applies
// Fresnel to specular light, but ordinary alpha blending attenuates that light a
// second time. Recover part of it without an extra render pass or scene copy.
export function finishGlass(material, convertible) {
  if (material.userData.fcGlass) return; // (two meshes of one car can share it, and later patches stay)
  material.userData.fcGlass = true;
  material.depthWrite = false;
  material.opacity = convertible ? 0.19 : 0.43;
  material.metalness = 0;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      float edge = 1.0 - saturate(abs(dot(normal, geometryViewDir)));
      float edge5 = edge * edge * edge * edge * edge;
      diffuseColor.a = mix(diffuseColor.a, 1.0, edge5);
      outgoingLight += totalSpecular * (0.55 / max(diffuseColor.a, 0.1) - 0.55);
      #include <opaque_fragment>
    `);
  };
  material.customProgramCacheKey = () => 'fc-cab-glass-v1';
}
