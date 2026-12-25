// Twin Peaks as wild land: where the dry grass, the coastal scrub, the red-brown chert and the trails are.
// The rules themselves are every wild hill's (wild-hill/rules.mjs).
//
// From the city's natural areas plan for the park: 31 acres, wild oat grassland with coyote brush in drifts,
// outcrops of chert and road cuts 5 to 15 feet high on the uphill side, and a trail over both peaks. The eastern
// half of the road that rounds the peaks has been closed to cars and is a path now.
import { wildHill } from '../wild-hill/rules.mjs';
export * from '../wild-hill/rules.mjs';
import hill from './hill.json' with { type: 'json' };

/** The open space, [x, z] in game meters. */
export const OUTLINE = Object.freeze([
  [-4950, 4330], [-4600, 4300], [-4430, 4500], [-4420, 4900], [-4560, 5150], [-4800, 5170], [-4980, 4900], [-5020, 4600],
]);
export const BOUNDS = Object.freeze([-5020, 4300, -4420, 5170]);
export const PEAKS = Object.freeze([[-4735, 4675], [-4757, 4875]]);

/** Foot trails over the peaks (earth, timber steps where they are steep) and the closed road (old asphalt). */
export const TRAILS = Object.freeze([
  { kind: 'earth', width: 1.5, line: [[-4712, 4606], [-4722, 4625], [-4735, 4650], [-4740, 4675], [-4738, 4720], [-4738, 4752]] },
  { kind: 'earth', width: 1.5, line: [[-4745, 4785], [-4752, 4810], [-4757, 4840], [-4755, 4875], [-4770, 4905], [-4790, 4930], [-4825, 4950]] },
  { kind: 'asphalt', width: 5, line: [[-4693, 4606], [-4685, 4622], [-4680, 4650], [-4681, 4685], [-4698, 4712], [-4718, 4737], [-4736, 4757]] },
  { kind: 'asphalt', width: 5, line: [[-4734, 4792], [-4727, 4812], [-4714, 4845], [-4704, 4875], [-4714, 4900], [-4736, 4928], [-4760, 4948], [-4795, 4954], [-4826, 4953]] },
]);

export const { trailEdge, bankDepth, openGround, wildCover, clumpsOf } = wildHill({ outline: OUTLINE, bounds: BOUNDS, trails: TRAILS, banks: hill.banks });
