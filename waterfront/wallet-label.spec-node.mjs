import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { walletLabel } from './wallet-label.mjs';

test('the wallet meter says Cash, and In the hole below zero', () => {
  assert.equal(walletLabel(0), 'Cash');
  assert.equal(walletLabel(107041), 'Cash');
  assert.equal(walletLabel(-93163), 'In the hole');
});

test('the HUD does not call the wallet "Shift total" (the shift cards use that word for one shift)', () => {
  const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
  assert.match(html, /<span class="shift-label">Cash<\/span>/);
  assert.doesNotMatch(html, /shift-label">Shift total/);
  assert.match(main, /\.shift-label'\)\.textContent = walletLabel\(shift\.cents\)/);
});
