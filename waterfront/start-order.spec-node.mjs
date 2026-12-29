// A part of the city that stands near the start is built at once, in the middle of main.js's start (air-perf/start-queue.js later()):
// what its two functions use has to be there by then. One name from further down stops the whole start, and only at the places near
// that part (2026-12-29: the highway asked for the weather. The start at the Golden Gate Bridge never opened, the other nine did).
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const MAIN = fileURLToPath(new URL('./main.js', import.meta.url));

/** "name (line)" of all that build() and assign() of a startQueue.later(...) use at once and that the code declares only after it. */
function tooEarly(path, text = ts.sys.readFile(path)) {
  const options = { allowJs: true, noResolve: true, noLib: true, noEmit: true, types: [], target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext };
  const host = ts.createCompilerHost(options), read = host.getSourceFile;
  host.getSourceFile = (name, ...rest) => (name === path ? ts.createSourceFile(name, text, ts.ScriptTarget.ES2023, true, ts.ScriptKind.JS) : read(name, ...rest));
  const program = ts.createProgram([path], options, host), checker = program.getTypeChecker(), file = program.getSourceFile(path), found = [];
  let calls = 0;
  (function look(node) {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'startQueue.later') {
      calls++;
      for (const part of node.arguments.slice(2, 4)) (function uses(inner) {
        if (ts.isFunctionLike(inner) && inner !== part) return; // (a function of its own runs later)
        if (ts.isIdentifier(inner) && !(ts.isPropertyAccessExpression(inner.parent) && inner.parent.name === inner)) {
          const symbol = ts.isShorthandPropertyAssignment(inner.parent) ? checker.getShorthandAssignmentValueSymbol(inner.parent) : checker.getSymbolAtLocation(inner);
          const made = symbol?.valueDeclaration;
          if (made && made.pos > node.end && symbol.flags & (ts.SymbolFlags.BlockScopedVariable | ts.SymbolFlags.Class)) found.push(`${inner.text} (${file.getLineAndCharacterOfPosition(inner.getStart(file)).line + 1})`);
        }
        ts.forEachChild(inner, uses);
      })(part);
    }
    ts.forEachChild(node, look);
  })(file);
  return { calls, found };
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
});
