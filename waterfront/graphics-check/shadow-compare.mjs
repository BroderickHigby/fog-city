/** The texts of the program below. The page has made it before it reads the list of its start's programs, so that list is without it
 *  (scripts/qa/waterfront/program-list.mjs). */
export const COMPARE_TEXTS = [`
      void main() {
        gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
      }`, `
      precision highp float;
      uniform highp sampler2DShadow depths;
      out vec4 color;
      void main() {
        color = vec4(texture(depths, vec3(0.25, 0.5, 0.5)), texture(depths, vec3(0.75, 0.5, 0.5)), 0.5, 1.0);
      }`].map((text) => '#version 300 es\n' + text);

// Some WebGL 2 implementations return zero for every sampler2DShadow lookup,
// including fully lit texels. Test the same depth format, comparison and
// filtering as the sun map. Only use this on the disposable startup context.
export function shadowCompareFails(gl) {
  try {
    const target = gl.TEXTURE_2D;
    gl.bindTexture(target, gl.createTexture());
    gl.texImage2D(target, 0, gl.DEPTH_COMPONENT24, 2, 1, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT,
      new Uint32Array([0x40000000, 0xc0000000])); // depths 0.25 and 0.75
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(target, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    const program = gl.createProgram();
    function attach(type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    attach(gl.VERTEX_SHADER, COMPARE_TEXTS[0]);
    attach(gl.FRAGMENT_SHADER, COMPARE_TEXTS[1]);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
    gl.useProgram(program);
    gl.viewport(0, 0, 1, 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const pixel = new Uint8Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    // Expect black then white. The independent blue channel distinguishes
    // two black comparisons from a missing draw or a failed readback.
    return gl.getError() === gl.NO_ERROR && pixel[0] === 0 && pixel[1] === 0 &&
      Math.abs(pixel[2] - 128) <= 1 && pixel[3] === 255;
  } catch {
    return false; // Inconclusive. Keep the standard filter.
  }
}
