// A name that nothing defines stops the code that uses it, and only in the running game: the build does not look for
// one, tsc reads no .js file, and most parts of the city are caught when they fail (then the whole crowd is missing).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const NODE = ['process', 'Buffer', 'setImmediate']; // (for tools and tests)
/** Places where a name is only a label and nobody asks for its value. */
const LABELS = [
  [ts.isPropertyAccessExpression, 'name'], [ts.isPropertyAssignment, 'name'], [ts.isPropertyDeclaration, 'name'], [ts.isMethodDeclaration, 'name'],
  [ts.isGetAccessor, 'name'], [ts.isSetAccessor, 'name'], [ts.isBindingElement, 'propertyName'], [ts.isMetaProperty, 'name'],
  [ts.isLabeledStatement, 'label'], [ts.isBreakOrContinueStatement, 'label'], [ts.isImportAttribute, 'name'],
];

function unknownNames(files) {
  const program = ts.createProgram(files, {
    allowJs: true, checkJs: true, noResolve: true, noEmit: true, types: [], skipLibCheck: true, target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.ESNext, moduleDetection: ts.ModuleDetectionKind.Force, lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
  });
  const checker = program.getTypeChecker(), found = [];
  for (const path of files) {
    const file = program.getSourceFile(path), used = [], asked = new Set(/from 'node:|process\.argv/.test(file.text) ? NODE : []);
    (function look(node) {
      if (ts.isIdentifier(node)) {
        const at = node.parent;
        if (ts.isTypeOfExpression(at)) asked.add(node.text); // (typeof NAME: the code asks whether it is there)
        else if (!ts.isImportOrExportSpecifier(at) && !ts.isNamespaceExport(at) && !LABELS.some(([is, key]) => is(at) && at[key] === node)) {
          const known = ts.isShorthandPropertyAssignment(at) ? checker.getShorthandAssignmentValueSymbol(at) : checker.resolveName(node.text, node, ts.SymbolFlags.Value, false);
          if (!known) used.push(node);
        }
      }
      ts.forEachChild(node, look);
    })(file);
    for (const node of used) if (!asked.has(node.text)) found.push(`${path.slice(ROOT.length)}:${file.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${node.text}`);
  }
  return found;
}

test('every name in the game\'s code is defined', () => {
  const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'waterfront', 'src'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 })
    .split('\n').filter((file) => /\.m?js$/.test(file) && ts.sys.fileExists(ROOT + file)).map((file) => ROOT + file);
  assert.ok(files.length > 1000);
  assert.deepEqual(unknownNames(files), []);
});
