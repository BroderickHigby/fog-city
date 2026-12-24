#!/usr/bin/env node
// Puts the loop player into a COPY of the built game: node scripts/qa/apple/loop/arm.mjs GAME_DIR
//   [--skill novice|average|expert] [--seed N] [--query 'quality=low&coach=1']
// GAME_DIR is the `Game` folder of a copy of the app for the simulator. ios/app-store.sh builds its own game, so an
// armed copy can never go to the App Store.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { playerScript } from './player.mjs';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { skill: { type: 'string', default: 'average' }, seed: { type: 'string', default: '1' }, query: { type: 'string', default: '' } } });
const page = path.join(positionals[0] ?? '', 'index.html');
if (!positionals[0] || !existsSync(page)) { console.error('Give the folder of a built game (it has an index.html).'); process.exit(1); }
const html = readFileSync(page, 'utf8'), tag = '<script src="./loop-player.js"></script>';
if (!/<head[^>]*>/.test(html)) { console.error(page + ' has no <head>.'); process.exit(1); }
writeFileSync(path.join(positionals[0], 'loop-player.js'), playerScript({ skill: values.skill, seed: Number(values.seed), query: Object.fromEntries(new URLSearchParams(values.query)) }));
if (!html.includes(tag)) writeFileSync(page, html.replace(/<head[^>]*>/, (head) => head + tag));
console.log('The loop player is in ' + path.resolve(positionals[0]));
