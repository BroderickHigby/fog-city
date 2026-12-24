import test from 'node:test';
import assert from 'node:assert/strict';
import { RECEIPT_SECONDS, createReceiptLine, receiptText } from './fare-receipt.mjs';

test('the note says what a fare lost, and nothing when all of it was paid', () => {
  assert.equal(receiptText({ amount: 6406, quote: 6406 }), '');
  assert.equal(receiptText({ amount: 5810, quote: 6406 }), 'Fare paid · $58.10 of $64.06');
  assert.equal(receiptText({ amount: 0, quote: 6406, depleted: true }), 'Passenger bailed · $0.00');
});

test('the line shows for some seconds and goes, although the receipt stays until the next fare', () => {
  const line = createReceiptLine(), paid = { amount: 5810, quote: 6406 }, text = 'Fare paid · $58.10 of $64.06';
  assert.equal(line(null, 100), '');
  assert.equal(line(paid, 101), text);
  assert.equal(line(paid, 101 + RECEIPT_SECONDS - 0.1), text);
  assert.equal(line(paid, 101 + RECEIPT_SECONDS), '');
  assert.equal(line(paid, 500), '');
  // (the next fare clears it, and its own receipt shows again)
  assert.equal(line(null, 510), '');
  assert.equal(line({ amount: 0, quote: 1200, depleted: true }, 600), 'Passenger bailed · $0.00');
});
