// Aquatic Park's shore under the tyres: core/shore.mjs against the web game's own aquatic-park/site.mjs.
//
// The core's copy finds the bleachers' cells through a grid where stands-site.mjs tries them one by one;
// this holds the copy's answers to the game's own, every quarter metre over the cove, its steps, its
// stands and Beach Street beside them (the drift guard pins the copied lines; decks.spec-node.mjs puts
// the shore into the whole tyre height along every way).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shoreSurface as gameSurface, shoreContact as gameContact } from '../../waterfront/aquatic-park/site.mjs';
import { standSurface as gameStands } from '../../waterfront/aquatic-park/stands-site.mjs';
import { shoreSurface, shoreContact, standSurface, STAND_CELLS } from '../core/shore.mjs';

const same = (a, b) => (a === null || b === null ? a === b : a.y === b.y && a.kind === b.kind);

test('the cove\'s promenade, steps, stands and sand under the tyres are site.mjs\'s, every quarter metre', () => {
  assert.equal(STAND_CELLS, 190, 'the bleachers\' cells stands-site.mjs tries');
  let points = 0, surfaced = 0, ramps = 0, stands = 0;
  for (let x = -2960; x <= -2420; x += 0.25) for (let z = -1460; z <= -1170; z += 0.25) {
    points++;
    const s = standSurface(x, z);
    if (!same(s, gameStands(x, z))) assert.fail(`the stands at ${x}, ${z}: ${JSON.stringify(s)} against ${JSON.stringify(gameStands(x, z))}`);
    if (s) stands++;
    const mine = shoreSurface(x, z), theirs = gameSurface(x, z);
    if (!same(mine, theirs)) assert.fail(`the shore at ${x}, ${z}: ${JSON.stringify(mine)} against ${JSON.stringify(theirs)}`);
    if (theirs) surfaced++;
    // (the contact as main.js asks it: under the ground the tyre would stand on, less the kerb lift)
    const g = (x * 0.0031 + z * 0.0017) % 1.5, a = shoreContact(x, z, g, 0.035), b = gameContact(x, z, g, 0.035);
    if (a === null || b === null ? a !== b : a.h !== b.h || a.ramp !== b.ramp) assert.fail(`the contact at ${x}, ${z}: ${JSON.stringify(a)} against ${JSON.stringify(b)}`);
    if (b?.ramp) ramps++;
  }
  console.log(`# the cove: ${points} points, a surface at ${surfaced} (the stands' at ${stands}), the walk's slope at ${ramps}`);
  assert.ok(points > 2.4e6 && surfaced > 2.5e5 && stands > 4e4 && ramps > 1e4, `${points} ${surfaced} ${stands} ${ramps}`);
});
