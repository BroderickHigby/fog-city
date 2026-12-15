// The fleet paints a fixed registration into each metal atlas. Reuse the existing
// plate faces, lighting and trim draw. Each side reads the same two half labels
// from a single shared sheet (64 × 64 combinations, no downloads or decals).
import * as T from 'three';

export function plateSheet() {
  const canvas = globalThis.document?.createElement('canvas');
  if (!canvas) return null;
  canvas.width = 8 * 96;
  canvas.height = 8 * 48;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#eee9dc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const letters = 'BCDFGHJKLMNPRSTVWXYZ';
  ctx.textAlign = 'center';
  for (let i = 0; i < 64; i++) {
    const x = i % 8 * 96, y = Math.floor(i / 8) * 48;
    ctx.strokeStyle = '#4f5154';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x + 4, y + 3, 88, 42);
    ctx.fillStyle = '#b22e2a';
    ctx.font = 'italic bold 11px serif';
    ctx.fillText('California', x + 48, y + 13);
    ctx.fillStyle = '#14294d';
    ctx.font = 'bold 23px monospace';
    const prefix = String(i % 9 + 1) + letters[(i * 7) % letters.length] + letters[(i * 13 + 5) % letters.length];
    ctx.fillText(prefix, x + 26, y + 38, 38);
    ctx.fillText(String(100 + i * 223 % 900), x + 70, y + 38, 38);
  }
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.flipY = false;
  return map;
}

// The merged parts are unindexed, in metres with the nose at +Z. Both plate
// faces are 305 mm wide; the surrounding frames are wider. Read the corners
// in car space because the front/rear atlas rotations differ between LODs.
function plateCorners(position) {
  const corners = new Uint8Array(position.count);
  let front = 0, rear = 0;
  for (let i = 0; i < position.count; i += 3) {
    if (Math.abs(position.getZ(i)) < 1.7) continue;
    const a = position.getX(i), b = position.getX(i + 1), c = position.getX(i + 2);
    if (Math.abs(Math.min(a, b, c) + .1525) > .002 || Math.abs(Math.max(a, b, c) - .1525) > .002) continue;
    const h = position.getY(i), k = position.getY(i + 1), l = position.getY(i + 2);
    const top = Math.max(h, k, l), height = top - Math.min(h, k, l);
    if (height < .14 || height > .25) continue;
    if (position.getZ(i) > 0) front++; else rear++;
    for (let j = i; j < i + 3; j++) {
      const right = position.getX(j) * position.getZ(j) > 0;
      corners[j] = 1 + Number(right) + (position.getY(j) < top - height / 2 ? 2 : 0);
    }
  }
  // Unknown model geometry keeps its original texture.
  return front === 2 && rear === 2 ? corners : null;
}

export function installKerbPlates(mesh, sheet) {
  const corners = plateCorners(mesh.geometry.attributes.position);
  if (!corners) return null;
  const ids = new T.InstancedBufferAttribute(new Uint8Array(mesh.instanceMatrix.count * 2), 2);
  mesh.geometry.setAttribute('fcPlateCorner', new T.Uint8BufferAttribute(corners, 1));
  mesh.geometry.setAttribute('fcPlateId', ids);
  mesh.material.customProgramCacheKey = () => 'kerb-plates-v1';
  mesh.material.onBeforeCompile = shader => {
    shader.uniforms.fcPlateSheet = { value: sheet };
    shader.vertexShader = `
      attribute float fcPlateCorner;
      attribute vec2 fcPlateId;
      varying vec4 vFcPlate;
      vec2 fcPlateUV(float id, vec2 uv) {
        return (vec2(mod(id, 8.0), floor(id / 8.0)) + uv) / 8.0;
      }
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vFcPlate = vec4(-1.0);
      if (fcPlateCorner > 0.0) {
        float p = fcPlateCorner - 1.0;
        vec2 uv = vec2(mod(p, 2.0), floor(p * 0.5));
        vFcPlate = vec4(fcPlateUV(fcPlateId.x, uv), fcPlateUV(fcPlateId.y, uv));
      }`);
    shader.fragmentShader = 'uniform sampler2D fcPlateSheet; varying vec4 vFcPlate;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        if (vFcPlate.x >= 0.0) {
          vec3 left = texture2D(fcPlateSheet, vFcPlate.xy).rgb;
          vec3 right = texture2D(fcPlateSheet, vFcPlate.zw).rgb;
          diffuseColor.rgb = mix(left, right, step(0.5, fract(vFcPlate.x * 8.0)));
        }`);
  };
  return ids;
}
