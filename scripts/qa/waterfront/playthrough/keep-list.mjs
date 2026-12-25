// The keep list (GitHub issue 529), line by line: which step of which robot player measures it, and what may change from one copy of
// the game to the next. The owner likes these things, so a change that makes one of them worse does not go in. keep.mjs compares two
// copies with this table; keep-numbers.json has the numbers of the copy that he liked, and they change only when he asks for it.
//
// A check passes when its step passes. With `value` it also reads numbers out of the step's result ("*" stands for every name):
//   within: 2   at most 2 percent away from the copy before        least, most   a fixed limit, whatever the copy before did
//   drop: 10    at most 10 percent less than the copy before
// `pictures` are looked at, not measured: the same places of the two copies side by side. The line's robot takes them, or `pictured`.
const TURN = 'Open the game, take the wheel, and turn on the Great Highway', DRIFT = 'In a drift the rear slides at least three times as far as the front';

/** The robots that are quick enough for every pull request (with one machine, in about ten minutes). */
export const QUICK = Object.freeze(['car-turns', 'keep-cars']);
/** The robots of the lines that are judged by eye. */
export const LOOKS = Object.freeze(['keep-looks', 'keep-drive', 'keep-smoke', 'keep-guns']);

export const KEEP = Object.freeze([
  { line: 1, what: 'Drifting', scenario: 'car-turns', checks: [
    { name: 'no drift under 25 mph', step: 'Under 25 mph no drift starts' },
    { name: 'the rear slides this many times as far as the front', step: DRIFT, value: '*.times', least: 3 },
    { name: 'feet that the rear slides', step: DRIFT, value: '*.rearFeet', within: 5 },
    { name: 'seconds until the car is out of the drift', step: 'The car leaves a drift within a second after letting go', value: '*', most: 1 },
  ] },
  { line: 2, what: 'Turning', scenario: 'car-turns', checks: [
    { name: 'g at full lock', step: TURN, value: 'g.*', within: 2 },
    { name: 'g at full lock in a race', step: 'The same turns in a race', value: 'g.*', within: 2 },
    { name: 'g at full lock in a damaged car', step: 'The same turn after a crash at 70 mph', value: '*.g', within: 2 },
  ] },
  { line: 3, what: 'Knocking cars away', scenario: 'keep-cars', checks: [
    { name: 'feet that a street car is pushed aside at 30 mph', step: 'Push a car at the curb aside at 30 mph and drive on', value: 'movedFeet', least: 3 },
    { name: 'mph a moment later', step: 'Push a car at the curb aside at 30 mph and drive on', value: 'mph', least: 20 },
  ] },
  { line: 4, what: 'Scratches', scenario: 'keep-cars', checks: [
    { name: 'scratches after a scrape along a wall, until the repair', step: 'Scrape along a wall: the scratches stay, until the repair', value: 'scratches', least: 1 },
  ], pictured: 'keep-drive', pictures: ['scratches'] },
  { line: 5, what: 'Fog', scenario: 'keep-looks', pictures: ['fog-embarcadero', 'fog-aquatic-park', 'fog-golden-gate'] },
  { line: 6, what: 'Kites', scenario: 'keep-drive', checks: [
    { name: 'kites in view from the road at Marina Green', step: 'Kites fly at Marina Green and Crissy Field, in view from the road', value: 'marinaGreen', least: 1, drop: 25 },
    { name: 'kites in view from the road at Crissy Field', step: 'Kites fly at Marina Green and Crissy Field, in view from the road', value: 'crissyField', least: 1, drop: 25 },
  ], pictures: ['kites-marina', 'kites-crissy'] },
  { line: 7, what: 'The grass of Crissy Field', scenario: 'keep-looks', pictures: ['grass-bridge', 'grass-road', 'grass-car'] },
  { line: 8, what: 'People doing random things', scenario: 'keep-drive', checks: [
    { name: 'groups passed in two minutes', step: 'Two minutes along Marina Boulevard: the groups of people on the way', value: 'groups', drop: 0 },
  ], pictures: ['drive-marina'] },
  { line: 9, what: 'The game\'s own robots', scenario: 'keep-guns', pictures: ['robot-face', 'robot-walk'] },
  { line: 10, what: 'Burning robots', scenario: 'keep-guns', checks: [
    { name: 'the robot that is hit burns and bursts, and only that one', step: 'The robot that is hit burns and bursts, and it is the only one' },
  ], pictures: ['burning-eyes', 'burning-robot', 'robot-bursts'] },
  { line: 11, what: 'The heavy ray gun with blue tracers', scenario: 'keep-guns', checks: [
    { name: 'tracers in the air while it fires', step: 'Pictures of the ray gun, fired: from the eyes and from the side', value: 'tracers', least: 1 },
  ], pictures: ['gun-eyes', 'gun-side'] },
  { line: 12, what: 'Night driving', scenario: 'keep-drive', pictures: ['night-oak', 'night-hyde', 'night-embarcadero'] },
  { line: 13, what: 'Cars close up', scenario: 'keep-looks', pictures: ['car-sedan', 'car-utility-suv', 'car-riptide-spider'] },
  { line: 14, what: 'Taking a car from the street', scenario: 'keep-cars', checks: [
    { name: 'kinds of car taken at the first press', step: 'Take ten kinds of car, each at the first press', value: 'kinds', least: 10 },
  ] },
  { line: 15, what: 'Drift smoke', scenario: 'keep-smoke', checks: [
    { name: 'puffs of smoke behind the car', step: 'Pictures of the smoke in a drift', value: 'smoke', drop: 20 },
  ], pictures: ['smoke-behind', 'smoke-side'] },
  { line: 16, what: 'City Hall in December, the smile sculpture and the Cliff House', scenario: 'keep-looks', pictures: ['city-hall', 'smile', 'cliff-house'] },
  // (no robot: a unit test runs forty races, on every pull request)
  { line: 17, what: 'Races: Dax wins about 7 of 10, and horns', test: 'waterfront/race/duel.spec-node.mjs' },
]);

/** The numbers under `path` in a step's result: { name: number }, one for each thing that "*" stands for. */
export function read(result, path) {
  let found = [['', result]];
  for (const part of path.split('.')) {
    found = found.flatMap(([name, v]) => {
      if (v === null || typeof v !== 'object') return [];
      return part === '*' ? Object.entries(v).map(([k, x]) => [name ? `${name}, ${k}` : k, x]) : part in v ? [[name, v[part]]] : [];
    });
  }
  return Object.fromEntries(found.filter(([, v]) => Number.isFinite(v)));
}

/** Records of the runner (runs/*.json) as { scenario: { steps: { name: step }, pictures: [file, ...] } }; a scenario played twice counts by its first seed. */
export function byScenario(records) {
  const out = {};
  for (const r of [...records].sort((a, b) => a.seed - b.seed)) out[r.scenario] ??= { steps: Object.fromEntries(r.steps.map((s) => [s.name, s])) };
  return out;
}

/** What a copy did: { line: { check: { ok, why, numbers } } }, without the lines whose robot did not play. */
export function measure(records) {
  const runs = byScenario(records), out = {};
  for (const { line, scenario, checks = [] } of KEEP) {
    if (!scenario || !runs[scenario]) continue;
    out[line] = {};
    for (const { name, step: title, value } of checks) {
      const step = runs[scenario].steps[title];
      const numbers = value && step?.ok ? read(step.result, value) : {};
      const why = !step ? 'the robot did not come that far' : !step.ok ? String(step.error) : value && !Object.keys(numbers).length ? `no number under "${value}"` : null;
      out[line][name] = { ok: !why, why, numbers };
    }
  }
  return out;
}

/** What `measure` found, as keep-numbers.json holds it: { line: { check: { name: number } } }, only what has a number. */
export function keep(measured) {
  const lines = {};
  for (const [line, checks] of Object.entries(measured)) for (const [name, { ok, numbers }] of Object.entries(checks)) if (ok && Object.keys(numbers).length) (lines[line] ??= {})[name] = numbers;
  return lines;
}
/** The way back: the numbers of the file as a copy that passed. */
export const kept = ({ lines }) => Object.fromEntries(Object.entries(lines).map(([line, checks]) => [line, Object.fromEntries(Object.entries(checks).map(([name, numbers]) => [name, { ok: true, why: null, numbers }]))]));

const round = (v) => +v.toFixed(2);
/** Is `now` good enough beside `was` (undefined when the copy before has no such number)? The reason why not, or null. */
export function worse({ within, least, most, drop }, was, now) {
  if (least !== undefined && now < least) return `${round(now)}, at least ${least} is needed`;
  if (most !== undefined && now > most) return `${round(now)}, at most ${most} is allowed`;
  if (was === undefined) return null;
  if (within !== undefined && Math.abs(now - was) > Math.abs(was) * within / 100 + 1e-9) return `${round(now)} instead of ${round(was)}, ${round(Math.abs(now / was - 1) * 100)} percent away (${within} are allowed)`;
  if (drop !== undefined && now < was * (1 - drop / 100) - 1e-9) return `${round(now)} instead of ${round(was)}${drop ? `, more than ${drop} percent less` : ''}`;
  return null;
}

/** Two copies beside each other: [{ line, what, name, key, was, now, bad }], one row for each number, or for a check without one. */
export function compare(before, after) {
  const rows = [];
  for (const { line, what, checks = [] } of KEEP) {
    if (!after[line]) continue;
    for (const check of checks) {
      const now = after[line][check.name], was = before[line]?.[check.name], row = { line, what, name: check.name };
      if (!now?.ok) { rows.push({ ...row, key: null, bad: now?.why ?? 'not measured' }); continue; }
      const keys = new Set([...Object.keys(now.numbers), ...Object.keys(was?.numbers ?? {})]);
      if (!keys.size) rows.push({ ...row, key: null, bad: null });
      for (const key of keys) {
        const a = was?.numbers?.[key], b = now.numbers[key];
        rows.push({ ...row, key, was: a, now: b, bad: b === undefined ? 'not measured any more' : worse(check, a, b) });
      }
    }
  }
  return rows;
}
