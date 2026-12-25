#!/usr/bin/env node
// The scenarios that the night plays in Safari's engine too (.github/workflows/waterfront-playthrough.yml, webdriver.mjs):
//
//   node scripts/qa/waterfront/playthrough/safari.mjs        the whole list, for run.mjs --scenario
//   node scripts/qa/waterfront/playthrough/safari.mjs pr     the short one for a pull request
//
// Every race, the ten-minute loop, the guns, the menus, the sound, and what a browser keeps (the garage, the album's photos). A
// play takes two to three times as long there as in Chrome, and its page up to 10 GB, so the night does not play everything twice.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COURSES } from '../../../../waterfront/race/courses.mjs';

/** The sound after the first click, the arrow keys of the start menu, photos after a reload: where the two browsers differed. */
export const SAFARI_PR = ['menu-start-keys', 'sound', 'album-three'];
export const SAFARI = [
  // (the long ones first: run.mjs deals them out by turns, so each machine gets one)
  'keys-presidio-run', 'keys-golden-path', 'shop-first-purchase',
  ...COURSES.map((c) => `race-${c.id}`),
  'keys-bindings', 'guns-keys', 'background-tab', 'menu-pause-keys', ...SAFARI_PR,
];

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) console.log((process.argv[2] === 'pr' ? SAFARI_PR : SAFARI).join(','));
