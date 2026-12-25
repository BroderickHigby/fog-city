// The text of the GPU programs (2026-12-24). After a program's first use three deletes its two shaders but leaves
// them attached to it, so WebGL keeps both, with the text they were made from and its translation for the graphics
// chip, for as long as the program lives. A linked program needs neither. One program of the city is made from
// some 90 KB of text, and a start makes over 200 of them. Here a shader that three deletes is taken off its program
// too, and its text is emptied first, because the page's own copy lives as long as three's program object does.
// (three left the detach out for a crash on iOS 9 and 10, its issue 18402; the game needs WebGL 2, iOS 15.)
// ?programText=keep turns it off. window.__airPerf.info().programText counts the shaders let go.
export function releaseProgramText(gl) {
  const stats = { released: 0 };
  const owners = new WeakMap(); // shader -> the program it is attached to
  const attach = gl.attachShader.bind(gl), remove = gl.deleteShader.bind(gl);
  gl.attachShader = (program, shader) => {
    attach(program, shader);
    owners.set(shader, program);
  };
  gl.deleteShader = (shader) => {
    const program = shader && owners.get(shader);
    if (program) {
      owners.delete(shader);
      gl.shaderSource(shader, '');
      gl.detachShader(program, shader);
      stats.released++;
    }
    remove(shader);
  };
  return stats;
}
