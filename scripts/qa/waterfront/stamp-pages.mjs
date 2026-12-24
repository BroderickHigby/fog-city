import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const [directory, revision] = process.argv.slice(2);
assert(directory && /^[a-f0-9]{40}$/.test(revision), 'Pass a built site and its full Git commit SHA');
const tag = '<meta name="fogcity-revision" content="' + revision + '">';
// The city, and the small race for phones when the build has it (waterfront/build.mjs --small-race).
for (const page of ['index.html', 'race/index.html']) {
  const file = path.join(directory, page);
  if (page !== 'index.html' && !existsSync(file)) continue;
  const html = await fs.readFile(file, 'utf8');
  assert(html.includes('</head>') && !html.includes('name="fogcity-revision"'), 'Expected an unstamped HTML build: ' + page);
  await fs.writeFile(file, html.replace('</head>', tag + '\n</head>'));
}
await fs.writeFile(path.join(directory, 'release.json'), JSON.stringify({revision}) + '\n');
