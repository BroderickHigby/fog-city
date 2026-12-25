// node --test scripts/qa/waterfront/playthrough/scenarios/pad-car.spec-node.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { boostsWrong } from './pad-car.mjs';

test('five presses are five boosts, one for each', () => {
  assert.equal(boostsWrong(3, [4, 5, 6, 7, 8]), '');
});

test('a press that boosts twice, or not at all, is named', () => {
  assert.equal(boostsWrong(0, [1, 3, 4, 5, 6]), 'press 2 of 5 gave 2 boosts');
  assert.equal(boostsWrong(0, [1, 2, 2, 3, 4]), 'press 3 of 5 gave 0 boosts');
  assert.equal(boostsWrong(2, [2, 3, 4, 5, 6]), 'press 1 of 5 gave 0 boosts');
});
