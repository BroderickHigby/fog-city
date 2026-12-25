#!/usr/bin/env node
// Bake, step 4: makes the packed street lighter, puts the right names on its signs, and finds the places of people, parked cars and things.
//
//   node scripts/assets/phone-street/finish.mjs FULL STREET [--new-people]        (2 minutes, needs python3 with Pillow)
//
// STREET is what waterfront/phone-race/street/ holds, with the website's two parts in STREET/web. The places go to waterfront/phone-race/looks/.
// FC_COURSE=gate does the same for the second course, in waterfront/phone-race/gate/ (phone-course.mjs says which steps it does without).
// Any change of the ground gives all people new places. So they stay where they are, unless --new-people asks for it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { courseFile, NOW } from '../phone-course.mjs';

const top = fileURLToPath(new URL('../../../', import.meta.url));
const [full, out, more] = process.argv.slice(2);
if (!full || !out || path.resolve(full) === path.resolve(out)) throw Error('usage: finish.mjs FULL STREET [--new-people]');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-street-')), run = (name, ...args) => { console.log(`phone-${name}`); execFileSync('node', [path.join(top, `scripts/assets/phone-${name}.mjs`), ...args], { stdio: ['ignore', 'inherit', 'inherit'] }); };
/** Each step reads the street of the one before it and writes its own. */
let street = path.resolve(full);
const needed = (name) => !NOW.without.includes(name);
const step = (name, to = path.join(work, name)) => { if (needed(name)) { run(name, street, to); street = to; } };
const find = (name, list) => { if (needed(name)) run(name, street, fileURLToPath(courseFile(`looks/${list}.json`))); };
try {
  step('level'); //             Bay Street's houses stand on a level sidewalk
  find('street-things', 'things'); find('blank-walls', 'blank-walls'); find('parked', 'parked');
  step('strip-street'); //      without what the race draws by itself
  step('street-names'); //      the real names on the green signs
  step('thin'); //              fewer corners where one passes at speed
  step('street-pictures'); //   smaller pictures
  step('walks', path.resolve(out)); // the sidewalks in one piece
  if (more === '--new-people') find('people-places', 'people');
  find('house-fronts', 'house-fronts'); find('plaza-places', 'plaza'); find('lot-places', 'lot'); // (the tents of the plaza keep clear of the people)
  run('street-web', street, path.join(street, 'web'));
} finally { fs.rmSync(work, { recursive: true }); }
