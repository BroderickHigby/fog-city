// Fewer graphics programs from the same three.js (2026-12-25).
//
// On a player's first visit each graphics program costs a Mac some 60 ms to link (two are linked at a time) and 40 ms at its
// first draw; one whose text equals another one's costs next to nothing (measured in Chrome on an M5 Max). three.js writes two
// things into a text that change nothing in what the program does, and so makes two programs of one:
//   - the material's name, for people who read the text;
//   - the side of a surface that is drawn. Paint without light and shadows never ask for it. A lit surface asks which way it is
//     looked at, to turn its normal: seen from the front, and a one-sided surface is only drawn from there, the answer is
//     "times 1", so it can have the text of a two-sided one.
// And three changes more: a program that the page has made already, from the list of the start's programs, is taken as it is
// (air-perf/ready-made.mjs), and set up before three.js reads it: it may have a pixel text together with others. And before three.js
// uploads a list it asks for what goes to the chip, so that one which waits in a short or packed form needs no list of its own in
// the page (air-perf/geometry-release.js).
// waterfront/build.mjs changes these lines in the built game. Each has to be there exactly as often as said, or the build stops:
// a new three.js has to be looked at again. The dev server and the unit tests keep three.js as it is.

/** Shaders that turn the normal of a surface toward the eye, and those that have no normal or never turn it. */
const TURNS = "[ 'physical', 'lambert', 'phong', 'toon' ].includes( shaderID )", NEVER = "[ 'basic', 'depth', 'distance', 'points', 'sprite', 'dashed' ].includes( shaderID )";

/** A program that the page made ahead of time (air-perf/ready-made.mjs) from the same two texts, in place of a new one. */
const MAKES = `	const glVertexShader = WebGLShader( gl, gl.VERTEX_SHADER, vertexGlsl );
	const glFragmentShader = WebGLShader( gl, gl.FRAGMENT_SHADER, fragmentGlsl );

	gl.attachShader( program, glVertexShader );
	gl.attachShader( program, glFragmentShader );

	// Force a particular attribute to index 0.

	if ( parameters.index0AttributeName !== undefined ) {

		gl.bindAttribLocation( program, 0, parameters.index0AttributeName );

	} else if ( parameters.hasPositionAttribute === true ) {

		// below avoids the "Attribute 0 is disabled" performance penalty

		gl.bindAttribLocation( program, 0, 'position' );

	}

	gl.linkProgram( program );
`;
const TAKES = `	const fcFirst = parameters.index0AttributeName ?? ( parameters.hasPositionAttribute === true ? 'position' : undefined );
	const fcMade = renderer.debug.checkShaderErrors ? undefined : globalThis.__fcReadyMade?.take( vertexGlsl, fragmentGlsl, fcFirst );
	const program = fcMade?.program ?? gl.createProgram();
	const glVertexShader = fcMade?.shaders[ 0 ] ?? WebGLShader( gl, gl.VERTEX_SHADER, vertexGlsl );
	const glFragmentShader = fcMade?.shaders[ 1 ] ?? WebGLShader( gl, gl.FRAGMENT_SHADER, fragmentGlsl );

	if ( fcMade === undefined ) {

		gl.attachShader( program, glVertexShader );
		gl.attachShader( program, glFragmentShader );
		if ( fcFirst !== undefined ) gl.bindAttribLocation( program, 0, fcFirst );
		gl.linkProgram( program );

	}
`;

/** What three.js has, how often, and what the built game gets. */
export const THRIFT = [
  // (scripts/qa/waterfront/frame-work.page.js tells programs apart by these names, so it asks for them)
  ["'#define SHADER_NAME ' + parameters.shaderName,", 4, "globalThis.fcShaderNames ? '#define SHADER_NAME ' + parameters.shaderName : '',"],
  ['doubleSided: material.side === DoubleSide,', 1, `doubleSided: ${TURNS} ? material.side !== BackSide : ! ${NEVER} && material.side === DoubleSide,`],
  ["flipSided: material.side === BackSide,", 1, "flipSided: shaderID !== 'depth' && shaderID !== 'distance' && material.side === BackSide,"],
  ['	const program = gl.createProgram();\n', 1, ''], // (further down, where its texts are known)
  [MAKES, 1, TAKES],
  ['		const array = attribute.array;\n		const usage = attribute.usage;\n', 1, '		const array = attribute.fcForChip?.( gl ) ?? attribute.array;\n		const usage = attribute.usage;\n'],
  ['	function onFirstUse( self ) {\n\n		// check', 1, '	function onFirstUse( self ) {\n\n		fcMade?.begin?.();\n		// check'],
];

/** three.module.js with these lines changed. Throws when one of them is not there as often as it was. */
export function thriftyThree(code) {
  for (const [from, times, to] of THRIFT) {
    const parts = code.split(from);
    if (parts.length !== times + 1) throw new Error(`three.js has changed: ${times} times expected, ${parts.length - 1} times found: ${from} (waterfront/load-time/three-thrift.mjs)`);
    code = parts.join(to);
  }
  return code;
}
