// waterfront/CONTROLS.md, written from the button list (bindings.mjs): `node waterfront/controls/controls-md.mjs` writes it,
// `--check` fails when the file differs from the list (bindings.spec-node.mjs runs the same check). Issue 760.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MODES, forMode } from './bindings.mjs';

export const CONTROLS_MD = fileURLToPath(new URL('../CONTROLS.md', import.meta.url));

const cell = (text) => (text ? text.replace(/\|/g, '\\|') : '—');

/** The whole file, from the list. */
export function controlsMarkdown() {
  const out = [
    '# Fog City controls',
    '',
    '<!-- Made by `node waterfront/controls/controls-md.mjs` from waterfront/controls/bindings.mjs. Change the list, not this file. -->',
    '',
    'Every key and every controller button of the waterfront game, by what the player is doing. The pause menu\'s controls list,',
    'the start screen\'s and the hints at the bottom of the screen read the same list. Controller buttons use Xbox names',
    '(a smart trainer\'s Zwift buttons arrive as these too). "—" means no key or no button does it.',
    '',
  ];
  for (const [mode, title] of MODES) {
    out.push(`## ${title}`, '', '| What | Keyboard | Controller |', '| --- | --- | --- |');
    for (const r of forMode(mode)) out.push(`| ${cell(r.action)}${r.note ? ` (${r.note})` : ''} | ${cell(r.keys)} | ${cell(r.pad)} |`);
    out.push('');
  }
  out.push('Outside a race the boost is A alone, and the brake takes a hold of S. Guns show only on the desktop website and its Mac app.', '');
  return out.join('\n');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const want = controlsMarkdown();
  if (process.argv.includes('--check')) {
    let have = '';
    try { have = readFileSync(CONTROLS_MD, 'utf8'); } catch {}
    if (have !== want) { console.error('waterfront/CONTROLS.md is out of date: run node waterfront/controls/controls-md.mjs'); process.exit(1); }
  } else writeFileSync(CONTROLS_MD, want);
}
