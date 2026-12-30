// A part of the city that stands near the start is built at once, in the middle of main.js's start (air-perf/start-queue.js later()):
// what its two functions use has to be there by then. One name from further down stops the whole start, and only at the places near
// that part (2026-12-29: the highway asked for the weather. The start at the Golden Gate Bridge never opened, the other nine did).
//
// And between its parts the start lets the browser go on (load-time/early-game.mjs `await pause()`), on the first page for seconds. A function
// that something calls in such a pause (a key, a file that comes in, a clock) may use nothing that main.js makes only later.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const MAIN = fileURLToPath(new URL('./main.js', import.meta.url));

/** main.js (or `text`) with the compiler's knowledge of which name is which. */
function read(path, text = ts.sys.readFile(path)) {
  const options = { allowJs: true, noResolve: true, noLib: true, noEmit: true, types: [], target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext };
  const host = ts.createCompilerHost(options), other = host.getSourceFile;
  host.getSourceFile = (name, ...rest) => (name === path ? ts.createSourceFile(name, text, ts.ScriptTarget.ES2023, true, ts.ScriptKind.JS) : other(name, ...rest));
  const program = ts.createProgram([path], options, host), checker = program.getTypeChecker(), file = program.getSourceFile(path);
  return {
    file, line: (at) => file.getLineAndCharacterOfPosition(at).line + 1,
    /** The const, let, class or function that this name stands for, or null (a property, a parameter). */
    made(node) {
      if (!ts.isIdentifier(node) || (ts.isPropertyAccessExpression(node.parent) || ts.isPropertyAssignment(node.parent)) && node.parent.name === node) return null;
      const symbol = ts.isShorthandPropertyAssignment(node.parent) ? checker.getShorthandAssignmentValueSymbol(node.parent) : checker.getSymbolAtLocation(node);
      return symbol && symbol.flags & (ts.SymbolFlags.BlockScopedVariable | ts.SymbolFlags.Class | ts.SymbolFlags.Function) ? symbol.valueDeclaration : null;
    },
  };
}

/** Does this function run at once or in the start's next rest? One that is called where it stands, a list's own (forEach, map, sort), a promise's
 *  own and its answer (new Promise, then, queueMicrotask). */
function soon(node) {
  while (ts.isParenthesizedExpression(node.parent)) node = node.parent;
  const call = node.parent;
  if (ts.isNewExpression(call)) return call.expression.getText() === 'Promise';
  return ts.isCallExpression(call) && (call.expression === node || /(^|\.)(then|catch|finally|queueMicrotask|forEach|map|filter|some|every|find|flatMap|reduce|sort|from)$/.test(call.expression.getText()));
}

/** "name (line)" of all that build() and assign() of a startQueue.later(...) use at once, in a function that runs soon or in one that they call, and that
 *  the code declares only after it. */
function tooEarly(path, text) {
  const { file, line, made } = read(path, text), found = [];
  let calls = 0;
  (function look(node) {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'startQueue.later') {
      calls++;
      const parts = node.arguments.slice(2, 4); // (and the functions that they call)
      for (const part of parts) (function uses(inner) {
        if (ts.isFunctionLike(inner) && inner !== part && !soon(inner)) return; // (any other function of its own runs later)
        const at = made(inner), followed = at && (ts.isFunctionDeclaration(at) ? at : at.pos < node.pos && at.initializer && ts.isFunctionLike(at.initializer) ? at.initializer : null);
        if (followed) { if (inner.parent.expression === inner && !parts.includes(followed)) parts.push(followed); } else if (at?.pos > node.end && !(at.pos >= part.pos && at.end <= part.end)) found.push(`${inner.text} (${line(inner.getStart(file))})`); // (a followed function's own names are made in it)
        ts.forEachChild(inner, uses);
      })(part);
    }
    ts.forEachChild(node, look);
  })(file);
  return { calls, found };
}

/**
 * The pauses (`await pause()` between the statements of function `name`) and the names that are open at one of them: made only after it, and
 * used by a function that is there already, or by a function of `name`'s own that one of those calls. `early` are those of them that a
 * function uses which runs soon, or an async function that `name` calls itself: nothing keeps it waiting until the start is through.
 * (Not seen: a function that is only handed on by its name; what stands after an `await` of the start that is no pause; what a plain function
 * that `name` calls itself leaves behind, an answer to a promise or a handler; and an async arrow function that `name` calls counts as `open` only.)
 */
function openAtPauses(path, name, pause, text) {
  const { file, made } = read(path, text);
  let build = null;
  file.forEachChild((node) => { if (ts.isFunctionDeclaration(node) && node.name.text === name) build = node; });
  const lines = build.body.statements, own = (node) => { while (node && !ts.isFunctionLike(node)) node = node.parent; return node === build; };
  const known = new Map();
  /** What the functions in a statement use: names of build() and its functions. (All of a function of build(): it runs when somebody calls it.) */
  const uses = (line) => known.get(line) ?? known.set(line, (() => {
    const found = [];
    (function look(node, inside, now) {
      if (ts.isFunctionLike(node)) { now = inside ? now && soon(node) : node === line || soon(node); inside = true; }
      const at = made(node), goesOn = !inside && at && ts.isFunctionDeclaration(at) && node.parent.expression === node && at.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
      if (!inside && !goesOn) { node.forEachChild((child) => look(child, inside, now)); return; }
      if (at && ts.isFunctionDeclaration(at)) { if (lines.includes(at)) found.push([at, 0, now || goesOn]); } else if (at && at.pos >= build.body.pos && at.end <= build.body.end && own(at)) found.push([node.text, at.pos, now]);
      node.forEachChild((child) => look(child, inside, now));
    })(line, false, false);
    return found;
  })()).get(line);
  const pauses = lines.filter((line) => line.getText(file) === pause), open = new Set(), early = new Set();
  for (const at of pauses) {
    const seen = new Set(), soonSeen = new Set(), todo = lines.filter((line) => line.pos < at.pos && !ts.isFunctionDeclaration(line)).map((line) => [line, true]);
    for (const [line, called] of todo) for (const [what, from, now] of uses(line)) {
      const first = called && now, did = first ? soonSeen : seen; // (a function runs when the one that calls it does)
      if (typeof what !== 'string') { if (!did.has(what)) { did.add(what); todo.push([what, first]); } } else if (from >= at.pos) { open.add(what); if (first) early.add(what); }
    }
  }
  return { pauses: pauses.length, open: [...open].sort(), early: [...early].sort() };
}

/** What the page tells a test robot (`window.__x = ...`) can be asked at any moment of the start: the names in such a report that `name` makes only
 *  after its next pause. (In a `try` they are no fault: the report leaves them out.) */
function openReports(path, name, pause, text) {
  const { file, made } = read(path, text), open = new Set();
  let build = null, reports = 0;
  file.forEachChild((node) => { if (ts.isFunctionDeclaration(node) && node.name.text === name) build = node; });
  const lines = build.body.statements, pauses = lines.filter((line) => line.getText(file) === pause);
  for (const line of lines) (function look(node, told) {
    if (ts.isTryStatement(node)) return;
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && /^window\.__/.test(node.left.getText(file))) { told = true; reports++; }
    const at = told && made(node), next = at && pauses.find((rest) => rest.pos > line.pos);
    if (next && at.pos >= next.pos && at.end <= build.body.end) open.add(node.text);
    node.forEachChild((child) => look(child, told));
  })(line, false);
  return { reports, open: [...open].sort() };
}

test('a part near the start uses nothing that main.js makes only later', () => {
  const { calls, found } = tooEarly(MAIN);
  assert.ok(calls >= 10, `${calls} parts looked at`);
  assert.deepEqual(found, []);
});

test('the rule sees the fault that it was made for', () => {
  const start = (assign) => `function start(startQueue, scene) {\n  let highway = null;\n  startQueue.later('highway', [0, 0], (m) => m.make(scene, { weather: 1 }), ${assign});\n  let weather = 'clear';\n  return [highway, weather];\n}\n`;
  assert.deepEqual(tooEarly(MAIN, start('r => { highway = r; r.setWeather(weather); }')).found, ['weather (3)']);
  assert.deepEqual(tooEarly(MAIN, start('r => { highway = r; }, r => r.setWeather(weather)')).found, []);
  assert.deepEqual(tooEarly(MAIN, start('r => { highway = r; r.later = () => weather; }')).found, []);
  // (2026-12-30: Chinatown's signs asked for the weather as soon as they were warm. The game opened with an error that nobody caught)
  assert.deepEqual(tooEarly(MAIN, start('r => { r.warm().then(() => { highway = r; r.setWeather(weather); }); }')).found, ['weather (3)']);
  assert.deepEqual(tooEarly(MAIN, start('r => { r.warm().then(() => { highway = r; }); }')).found, []);
  assert.deepEqual(tooEarly(MAIN, start('r => { highway = r; r.signs.forEach((sign) => sign.setWeather(weather)); }')).found, ['weather (3)']);
  assert.deepEqual(tooEarly(MAIN, start('r => { highway = r; r.signs.sort((a, b) => a.wet(weather) - b.wet(weather)); }')).found, ['weather (3)', 'weather (3)']);
  // (through a function that it calls, and not through one that it only hands on)
  const dress = (text) => text.replace('  return [', '  function dress(r) { r.setWeather(weather); }\n  return [');
  assert.deepEqual(tooEarly(MAIN, dress(start('r => { highway = r; dress(r); }'))).found, ['weather (5)']);
  assert.deepEqual(tooEarly(MAIN, dress(start('r => { highway = r; r.later = dress; }'))).found, []);
  // (one that a const holds, and one below the part with names of its own)
  const above = (text) => text.replace('  startQueue.', '  const dress = (r) => r.setWeather(weather);\n  startQueue.');
  assert.deepEqual(tooEarly(MAIN, above(start('r => { highway = r; dress(r); }'))).found, ['weather (3)']);
  const own = (text) => text.replace('  return [', '  function dress(r) { const wet = r.wet; for (const sign of r.signs) sign.set(wet); }\n  return [');
  assert.deepEqual(tooEarly(MAIN, own(start('r => { highway = r; dress(r); }'))).found, []);
});

// What only a frame of the game, a key, or a part that is built after the first frame can ask for. All of them wait until the start is
// through (menu-starts/asked.mjs whenThrough, holdKeys). A new name here: can a file that comes in, a click on the first page or a clock of
// its own call that function before? Then make the name before the pause, or give it a first value there. If not, add it.
const ONLY_FROM_FRAMES = ['city', 'cityReady', 'crossings', 'curbDwell', 'curbs', 'doorBusy', 'doorWalk', 'forecourt', 'ground', 'lastReceipt', 'multiplayer', 'nearbyHail', 'neighborhoodWalkers', 'nextDispatchTick', 'notRobot', 'patio',
  'promenade', 'pullOverArmed', 'race', 'resetHint', 'riding', 'staged', 'startHold', 'startQueue', 'strays', 'streetFurniture', 'taxiPark', 'tireHeight', 'tuneNow', 'upgradeTries', 'walking', 'weather', 'worldReady',
  'worldRefreshing', 'worldUpgrade'];
test('while the start pauses, nothing that is there already asks for what is not made yet', () => {
  const main = openAtPauses(MAIN, 'start', 'await pause();'), city = openAtPauses(fileURLToPath(new URL('./city.js', import.meta.url)), 'createCity', 'await rest();');
  // (the reader above sees every pause of start() that stands in the file)
  assert.equal(main.pauses, ts.sys.readFile(MAIN).split('\nasync function start(')[1].split('\n}\n')[0].match(/^  await pause\(\);$/gm).length);
  assert.ok(main.pauses > 60 && city.pauses > 5, `${main.pauses} and ${city.pauses} pauses`);
  assert.deepEqual(main.open.filter((name) => !ONLY_FROM_FRAMES.includes(name)), []);
  assert.deepEqual(city.open, []);
  assert.deepEqual(main.early, [], 'a promise\'s answer waits for no frame: the names above are no excuse for it');
});

test('that rule sees a name that a function reaches through another one, and not one that is made in time', () => {
  const start = (line) => `async function start(button) {\n  let car = null;\n  ${line}\n  await pause();\n  const rain = 1;\n  function wet() { return [rain, car]; }\n  await pause();\n  return wet;\n}\n`;
  const open = (line) => openAtPauses(MAIN, 'start', 'await pause();', start(line));
  assert.deepEqual(open('button.onclick = () => wet();'), { pauses: 2, open: ['rain'], early: [] });
  assert.deepEqual(open('button.onclick = () => rain;'), { pauses: 2, open: ['rain'], early: [] });
  assert.deepEqual(open('button.onclick = () => car;'), { pauses: 2, open: [], early: [] });
  assert.deepEqual(open('car = { rain: 2, wet: 3 }; button.onclick = () => car.wet + car.rain;'), { pauses: 2, open: [], early: [] });
  // (a function that runs by itself in the next rest)
  for (const line of ['load().then(() => rain);', 'load().then(() => { wet(); });', '(async () => { await load(); wet(); })();', 'async function go() { await load(); wet(); } go();',
    'queueMicrotask(() => wet());', 'new Promise((done) => done(rain));']) assert.deepEqual(open(line), { pauses: 2, open: ['rain'], early: ['rain'] }, line);
  assert.deepEqual(open('load().then(() => { button.onclick = () => rain; });'), { pauses: 2, open: ['rain'], early: [] });
});

test('a test robot can ask the page how far the start is, at any moment', () => {
  const { reports, open } = openReports(MAIN, 'start', 'await pause();');
  assert.ok(reports > 3, `${reports} reports`);
  assert.deepEqual(open, []); // (2026-12-30: window.__fcLoad.info() threw until the start queue was made, just when a start hung there)
  const start = (line) => `async function start() {\n  ${line}\n  await pause();\n  const rain = 1;\n  return rain;\n}\n`, of = (line) => openReports(MAIN, 'start', 'await pause();', start(line)).open;
  assert.deepEqual(of('window.__sky = { info: () => ({ rain }) };'), ['rain']);
  assert.deepEqual(of('window.__sky = { info: () => { try { return rain; } catch { return null; } } };'), []);
  assert.deepEqual(of('window.__sky = { info: () => ({ rain: 2 }) };'), []);
  assert.deepEqual(of('const sky = () => rain;'), []);
});
