import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findRetired, retired } from './retired-pictures.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));

test('each retired picture has its origin, its purpose and the page that shows what is true now', () => {
  for (const p of retired()) {
    assert.match(p.sha256, /^[0-9a-f]{64}$/); assert.match(p.from, /^https:\/\/github\.com\//); assert.ok(p.purpose.length > 40); assert.ok(existsSync(join(root, p.nowIn)), p.nowIn);
  }
});

test('no picture in the repository is a retired one, by path or by content', () => {
  const hashes = new Set(retired().map((p) => p.sha256)), paths = new Set(retired().map((p) => p.path));
  const pictures = execFileSync('git', ['ls-files', '-z', '*.png', '*.jpg', '*.jpeg', '*.webp'], { cwd: root, maxBuffer: 1 << 26 }).toString().split('\0').filter((f) => f && existsSync(join(root, f)));
  assert.ok(pictures.length > 100);
  for (const f of pictures) { assert.ok(!paths.has(f), f); assert.ok(!hashes.has(createHash('sha256').update(readFileSync(join(root, f))).digest('hex')), f); }
});

test('the search finds one by its name, by its content under another name, and where a page names it', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'retired-')); t.after(() => rmSync(dir, { recursive: true }));
  const bytes = Buffer.from('a picture'), old = [{ path: 'a/old-robot.png', sha256: createHash('sha256').update(bytes).digest('hex') }];
  writeFileSync(join(dir, 'new.png'), 'another'); assert.deepEqual(findRetired(dir, old), { files: 1, names: [], contents: [], mentions: [] });
  writeFileSync(join(dir, 'hero.png'), bytes); writeFileSync(join(dir, 'old-robot-x1.png'), 'cut'); writeFileSync(join(dir, 'page.html'), '<img src="old-robot.png">');
  const f = findRetired(dir, old);
  assert.deepEqual([f.names, f.contents, f.mentions], [['old-robot-x1.png'], ['hero.png'], ['page.html']]);
});
