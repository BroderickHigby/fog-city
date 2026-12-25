// For measuring only: `FC_STEPS=1 node waterfront/build.mjs …` writes down when each statement of the game's long
// start functions is done, so that a start on a real computer shows which place of the city took how long. The page
// writes only when a test has made the list first: window.__fcSteps = []. Without FC_STEPS the build has none of it.
import path from 'node:path';

/** The functions whose statements are measured: [file, function]. */
export const STEPS = [
  ['main.js', 'start'], ['city.js', 'createCity'], ['world.mjs', 'prepareWorldSteps'],
  ['south-waterfront/index.js', 'createSouthWaterfront'], ['playground/index.js', 'attachPlayground'], ['promenade/index.js', 'createPromenade'],
];

/** What a statement is about: the function it calls, or the first name that it makes. */
function title(node, code) {
  let made = '';
  if (node.type === 'VariableDeclaration') {
    const [first] = node.declarations;
    made = first.id.type === 'Identifier' ? first.id.name : code.slice(first.id.start, first.id.end).replace(/\s+/g, ' ').slice(0, 24);
    node = first.init ?? first;
  } else if (node.type === 'ExpressionStatement') node = node.expression;
  while (node?.type === 'AwaitExpression' || node?.type === 'YieldExpression') node = node.argument;
  const calls = node?.type === 'CallExpression' ? code.slice(node.callee.start, node.callee.end).replace(/\s+/g, ' ').slice(-32) : '';
  return calls || made || node?.type || '?';
}

export function stepMarks(root) {
  const wanted = new Map();
  for (const [file, name] of STEPS) wanted.set(path.join(root, file), [...(wanted.get(path.join(root, file)) ?? []), name]);
  return {
    name: 'step-marks',
    transform(code, id) {
      const names = wanted.get(id.split('?')[0]);
      if (!names) return null;
      const spots = [], found = new Set();
      for (let node of this.parse(code).body) {
        if (node.type.startsWith('Export')) node = node.declaration;
        if (node?.type !== 'FunctionDeclaration' || !names.includes(node.id?.name)) continue;
        found.add(node.id.name);
        const short = node.id.name === 'start' ? '' : node.id.name.replace(/^(create|attach|prepare)/, '') + ': ';
        for (const line of node.body.body) if (line.type !== 'FunctionDeclaration' && line.type !== 'ReturnStatement') spots.push([line.end, short + title(line, code)]);
      }
      for (const name of names) if (!found.has(name)) throw new Error('step-marks: no function ' + name + ' in ' + id);
      for (const [at, name] of spots.sort((a, b) => b[0] - a[0])) code = code.slice(0, at) + `;globalThis.__fcSteps?.push([${JSON.stringify(name)},performance.now()]);` + code.slice(at);
      return { code, map: null };
    },
  };
}
