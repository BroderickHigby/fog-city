// The filed C-3 photograph shows pale aggregate and asphalt cracks through the
// paint on the southeast leg at Third and Folsom. Follow the road's existing
// three-metre scan so a crack continues through a stripe at the same location.
export function createThirdCrosswalkFinish() {
  const scan = { value: null };
  let material;
  return {
    setScan(texture) { scan.value = texture; },
    materialFor(junctions, base) {
      if (!junctions.some(j => j.id === 'n24583000')) return base;
      if (material) return material;
      material = base.clone();
      material.transparent = true;
      material.depthWrite = false;
      material.onBeforeCompile = shader => {
        shader.uniforms.crosswalkAsphalt = scan;
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec2 crossingWorld;')
          .replace('#include <project_vertex>', '#include <project_vertex>\ncrossingWorld = (modelMatrix * vec4(transformed, 1.)).xz;');
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec2 crossingWorld;\nuniform sampler2D crosswalkAsphalt;')
          .replace('#include <color_fragment>', `
            #include <color_fragment>
            vec2 delta = crossingWorld - vec2(-460.67, 1300.29);
            float station = dot(delta, vec2(.699865, .714275));
            float lateral = dot(delta, vec2(.714275, -.699865));
            if (station > 8.55 && station < 15.48 && lateral > -8.43 && lateral < 6.40) {
              float grain = texture2D(crosswalkAsphalt, crossingWorld / 3.).g;
              if (grain > .00001) {
                float bonded = smoothstep(.025, .133, grain);
                diffuseColor.a *= mix(.10, 1., bonded);
                diffuseColor.rgb *= mix(vec3(1.05, 1.02, .83), vec3(1.53, 1.48, 1.25), bonded);
              }
            }`);
      };
      material.customProgramCacheKey = () => 'third-folsom-crosswalk';
      return material;
    },
    dispose() { material?.dispose(); }
  };
}
