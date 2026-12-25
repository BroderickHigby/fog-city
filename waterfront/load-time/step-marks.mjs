// For measuring only: `FC_STEPS=1 node waterfront/build.mjs …` writes down when each statement of the game's long
// start functions is done, so that a start on a real computer shows which place of the city took how long. The page
// writes only when a test has made the list first: window.__fcSteps = []. Without FC_STEPS the build has none of it.
//
// The same for a frame of play: window.__fcPart(name, from) hears when each statement of the frame's long functions is done
// (it answers with the time now), and phase.spend (air-perf/ready.js) hears whose work it was. The Mac app's self-test adds
// them up (macos/Sources/GameSmoke.swift).
import path from 'node:path';

/** The functions whose statements are measured: [file, function]. */
export const STEPS = [
  ['main.js', 'start'], ['city.js', 'createCity'], ['world.mjs', 'prepareWorldSteps'],
  ['south-waterfront/index.js', 'createSouthWaterfront'], ['playground/index.js', 'attachPlayground'], ['promenade/index.js', 'createPromenade'],
];

/** The functions of a frame: [file, function], or [file, 'function.method'] for a method of what the function gives back. */
export const FRAME = [['main.js', 'frame'], ['main.js', 'step'], ['main.js', 'view'], ['city.js', 'createCity.update']];

/** What a statement is about: the function it calls, or the first name that it makes. */
function title(node, code) {
  let made = '';
  if (/^(If|While|For|Try|Block)/.test(node.type)) return code.slice(node.start, Math.min(node.end, node.start + 60)).replace(/\s+/g, ' ');
  if (node.type === 'VariableDeclaration') {
    const [first] = node.declarations;
    made = first.id.type === 'Identifier' ? first.id.name : code.slice(first.id.start, first.id.end).replace(/\s+/g, ' ').slice(0, 24);
    node = first.init ?? first;
  } else if (node.type === 'ExpressionStatement') node = node.expression;
  while (['AwaitExpression', 'YieldExpression', 'ChainExpression'].includes(node?.type)) node = node.argument ?? node.expression;
  if (node?.type === 'AssignmentExpression') made ||= code.slice(node.start, Math.min(node.end, node.start + 40)).replace(/\s+/g, ' ');
  const calls = node?.type === 'CallExpression' ? code.slice(node.callee.start, node.callee.end).replace(/\s+/g, ' ').slice(-32) : '';
  return calls || made || node?.type || '?';
}

/** Every node of a syntax tree. */
function* all(node) {
  if (Array.isArray(node)) { for (const it of node) yield* all(it); return; }
  if (!node || typeof node !== 'object') return;
  if (typeof node.type === 'string') yield node;
  for (const key of Object.keys(node)) if (node[key] && typeof node[key] === 'object') yield* all(node[key]);
}

/** Marks in the functions of a frame. The largest function of that name counts. */
function frameMarks(code, tree, names, id) {
  const spots = [];
  for (const name of names) {
    const [outer, method] = name.split('.');
    let found = null;
    const take = (it) => { if (it?.body?.body && (!found || it.body.body.length > found.body.body.length)) found = it; };
    for (const node of all(tree)) {
      if (node.type !== 'FunctionDeclaration' || node.id?.name !== outer) continue;
      if (method) { for (const it of all(node.body)) if (it.type === 'Property' && it.key.name === method) take(it.value); } else take(node);
    }
    if (!found) throw new Error('step-marks: no function ' + name + ' in ' + id);
    spots.push([found.body.start + 1, 'let __at=performance.now();']);
    for (const line of found.body.body) {
      if (line.type === 'FunctionDeclaration' || line.type === 'ReturnStatement') continue;
      spots.push([line.end, `;__at=globalThis.__fcPart?.(${JSON.stringify((method ? outer.replace('create', '') : name) + ': ' + title(line, code))},__at)??0;`]);
    }
  }
  return spots;
}

/** phase.spend(ms) says whose work it was: the file, or the name of the start queue's job. */
function spendNames(code, tree, id) {
  const file = path.basename(id.split('?')[0]).replace(/\.\w+$/, ''), spots = [];
  for (const node of all(tree)) {
    if (node.type !== 'CallExpression' || node.arguments.length !== 1 || node.callee.property?.name !== 'spend') continue;
    spots.push([node.arguments[0].end, file === 'start-queue' ? `,'queue '+job.name` : `,${JSON.stringify(file)}`]);
  }
  return spots;
}

export function stepMarks(root) {
  const wanted = new Map(), frames = new Map();
  for (const [file, name] of FRAME) frames.set(path.join(root, file), [...(frames.get(path.join(root, file)) ?? []), name]);
  for (const [file, name] of STEPS) wanted.set(path.join(root, file), [...(wanted.get(path.join(root, file)) ?? []), name]);
  return {
    name: 'step-marks',
    transform(code, id) {
      const file = id.split('?')[0], names = wanted.get(file) ?? [], spends = code.includes('spend?.(') && !file.includes('node_modules');
      if (!names.length && !frames.has(file) && !spends) return null;
      const spots = [], found = new Set(), tree = this.parse(code);
      if (frames.has(file)) spots.push(...frameMarks(code, tree, frames.get(file), id));
      if (spends) spots.push(...spendNames(code, tree, id));
      const step = (name) => `;globalThis.__fcSteps?.push([${JSON.stringify(name)},performance.now()]);`;
      for (let node of tree.body) {
        if (node.type.startsWith('Export')) node = node.declaration;
        if (node?.type !== 'FunctionDeclaration' || !names.includes(node.id?.name)) continue;
        found.add(node.id.name);
        const short = node.id.name === 'start' ? '' : node.id.name.replace(/^(create|attach|prepare)/, '') + ': ';
        for (const line of node.body.body) if (line.type !== 'FunctionDeclaration' && line.type !== 'ReturnStatement') spots.push([line.end, step(short + title(line, code))]);
      }
      for (const name of names) if (!found.has(name)) throw new Error('step-marks: no function ' + name + ' in ' + id);
      for (const [at, text] of spots.sort((a, b) => b[0] - a[0])) code = code.slice(0, at) + text + code.slice(at);
      return { code, map: null };
    },
  };
}
