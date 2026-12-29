// The report of a set of playthrough runs: which runs passed, which steps failed, and the findings
// gathered by place ("12 players got stuck at this corner"), worst first.

/** How bad a finding is: lower is worse. */
export const SEVERITY = Object.freeze({
  'not-a-number': 0, softlock: 0, 'race-behind-photo': 0, 'fare-ended-unpaid': 1, 'fare-paid-nothing': 1, 'card-over-fare': 1, 'reset-pressed': 2, 'in-the-air': 2, 'long-wait': 2, 'traffic-jam': 2,
  rolled: 3, water: 3, 'race-help-offered': 3, 'race-respawn': 3, stuck: 4, moved: 5,
});
export const MEANING = Object.freeze({
  'not-a-number': 'The car left the world: a position that is not a number.',
  softlock: 'The player pressed R three times in 90 seconds and was still stuck.',
  'race-behind-photo': 'A race counted down or ran while the loading photo still stood in front of the game.',
  'fare-ended-unpaid': 'A fare ended without pay.',
  'fare-paid-nothing': 'A fare was driven to its end and paid $0.',
  'card-over-fare': 'The shift card came up over a fare: a rider waited at the curb or was on board.',
  'reset-pressed': 'The player backed off three times, was still stuck, and pressed R.',
  'in-the-air': 'The car was off the ground for 6 seconds.',
  'long-wait': 'The car waited 75 seconds at one traffic control.',
  'traffic-jam': 'The car stood behind traffic that did not move for 60 seconds.',
  rolled: 'The car rolled over.',
  water: 'The car went into the water.',
  'race-help-offered': 'The race saw the player stuck and offered a reset.',
  'race-respawn': 'The race put the car back on the course.',
  stuck: 'The car stood still for 1.5 seconds while the player held the gas.',
  moved: 'The car was moved by the game (a rescue, a respawn).',
  'key-lost': 'The keyboard player held the gas key, but the game read no gas for half a second (it let go of the key).',
  'walker-stuck': 'The robot on foot held the stick forward for 4 seconds and stood: a wall, a car or a person was in its way.',
  'rocket-lost': 'A rival drove in front of a loaded rocket for a second, and the player did not fire.',
  'touch-covered': 'Something else lay over the button that the player tapped, but the tap still worked.',
  'touch-layout': 'A control on the screen broke a rule for thumbs: too small, cut, covered, off the screen, or on top of another one.',
  'touch-reset-no-button': 'The player was stuck and the screen had no Reset button. The menu was the way out.',
  'touch-stick-held': 'No finger was on the screen, and the game still steered or drove.',
});
const CELL = 40; // metres: findings this near to each other are one place

/** The findings of all runs, gathered by kind and place. */
export function places(runs) {
  // (a finding joins the nearest place of its kind whose middle is within CELL m, else it starts a place: a grid
  // split two findings 2 m apart when a cell edge ran between them, CodeRabbit on PR 249)
  const list = [];
  for (const run of runs) {
    for (const f of run.findings ?? []) {
      if (!Number.isFinite(f.x) || !Number.isFinite(f.z)) continue;
      let p = null, best = CELL;
      for (const q of list) {
        if (q.type !== f.type) continue;
        const d = Math.hypot(q.x / q.count - f.x, q.z / q.count - f.z);
        if (d <= best) { best = d; p = q; }
      }
      if (!p) list.push(p = { type: f.type, count: 0, runs: new Set(), x: 0, z: 0, streets: new Map(), steps: new Set(), pictures: [], modes: new Set(), examples: [] });
      p.count++; p.runs.add(run.name); p.x += f.x; p.z += f.z;
      if (f.street) p.streets.set(f.street, (p.streets.get(f.street) ?? 0) + 1);
      if (f.step) p.steps.add(`${run.scenario}: ${f.step}`);
      if (f.picture) p.pictures.push(f.picture);
      p.modes.add(f.mode);
      if (p.examples.length < 3) p.examples.push({ run: run.name, t: f.t, speed: f.speed, racePhase: f.racePhase, farePhase: f.farePhase, routeMetres: f.routeMetres, contact: f.contact ?? undefined, plan: f.plan ?? undefined, lead: f.lead ?? undefined, why: f.why ?? undefined, for: f.for ?? undefined });
    }
  }
  return list.map((p) => ({
    type: p.type, severity: SEVERITY[p.type] ?? 4, count: p.count, runs: p.runs.size, runNames: [...p.runs].slice(0, 6), x: +(p.x / p.count).toFixed(1), z: +(p.z / p.count).toFixed(1),
    street: [...p.streets].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null, steps: [...p.steps].slice(0, 4), pictures: p.pictures.slice(0, 3), examples: p.examples,
  })).sort((a, b) => a.severity - b.severity || b.runs - a.runs || b.count - a.count);
}

/** The same failed step in several runs, as one line. */
export function failures(runs) {
  const byStep = new Map();
  for (const run of runs) {
    for (const step of run.steps ?? []) {
      if (step.ok) continue;
      const key = `${run.scenario}: ${step.name}`;
      let f = byStep.get(key);
      if (!f) byStep.set(key, f = { scenario: run.scenario, step: step.name, task: step.task ?? null, runs: [], errors: new Map(), pictures: [] });
      f.runs.push(run.name);
      f.errors.set(step.error, (f.errors.get(step.error) ?? 0) + 1);
      if (step.picture) f.pictures.push(step.picture);
    }
  }
  return [...byStep.values()].map((f) => ({ ...f, errors: [...f.errors].sort((a, b) => b[1] - a[1]).map(([text, count]) => ({ text, count })), pictures: f.pictures.slice(0, 3) })).sort((a, b) => b.runs.length - a.runs.length);
}

/** Page errors of all runs, the same text once. */
export function errors(runs) {
  const byText = new Map();
  for (const run of runs) for (const e of run.errors ?? []) {
    const key = e.kind + ' ' + e.text;
    let x = byText.get(key);
    if (!x) byText.set(key, x = { kind: e.kind, text: e.text, count: 0, runs: new Set() });
    x.count += e.count ?? 1; x.runs.add(run.name);
  }
  return [...byText.values()].map((e) => ({ ...e, runs: e.runs.size })).sort((a, b) => b.runs - a.runs || b.count - a.count);
}

/** Words that another panel lay on, over all runs: one line for each pair of panels, the longest first. A second or less at under half of the words is left out. */
export function covered(runs) {
  const byPair = new Map();
  for (const run of runs) for (const c of run.covered ?? []) {
    if (c.seconds < 2 && c.most < .5) continue;
    const key = c.what + '|' + c.by;
    let x = byPair.get(key);
    if (!x) byPair.set(key, x = { what: c.what, by: c.by, seconds: 0, runs: [], most: 0, text: '', byText: '', steps: new Set(), picture: null });
    x.seconds += c.seconds; x.runs.push(run.name); x.picture ??= c.picture ?? null;
    if (c.most > x.most) Object.assign(x, { most: c.most, text: c.text, byText: c.byText });
    for (const step of c.steps ?? []) x.steps.add(`${run.scenario}: ${step}`);
  }
  return [...byPair.values()].map((x) => ({ ...x, runs: x.runs.length, runNames: x.runs.slice(0, 6), steps: [...x.steps].slice(0, 4) })).sort((a, b) => b.seconds * b.most - a.seconds * a.most);
}
/** One of them as a line: "You earned $1,000" (sticky-finish-note) under "We passed." (race-caption). */
export const coveredLine = (c) => `"${c.text}" (${c.what}) under "${c.byText}" (${c.by}), ${c.seconds} s, up to ${Math.round(c.most * 100)}% of the words`;

export function summarize(runs, meta = {}) {
  const light = runs.map(({ trace, ...run }) => ({ ...run, tracePoints: trace?.length ?? 0 }));
  const sim = runs.reduce((n, r) => n + (r.simSeconds ?? 0), 0), wall = runs.reduce((n, r) => n + (r.wallSeconds ?? 0), 0);
  const scenarios = new Map();
  for (const r of runs) {
    let s = scenarios.get(r.scenario);
    if (!s) scenarios.set(r.scenario, s = { id: r.scenario, title: r.title ?? r.scenario, runs: 0, passed: 0, findings: 0 });
    s.runs++; s.passed += r.result === 'pass' ? 1 : 0; s.findings += r.findings?.length ?? 0;
  }
  return {
    when: new Date().toISOString(), ...meta, revision: runs.find((r) => r.revision)?.revision ?? null,
    passed: runs.filter((r) => r.result === 'pass').length, failed: runs.filter((r) => r.result !== 'pass').length,
    simSeconds: +sim.toFixed(0), runWallSeconds: +wall.toFixed(0), speed: wall ? +(sim / wall).toFixed(2) : null,
    findings: runs.reduce((n, r) => n + (r.findings?.length ?? 0), 0),
    scenarios: [...scenarios.values()], failures: failures(runs), places: places(runs), covered: covered(runs), errors: errors(runs), runs: light,
  };
}

const minutes = (s) => (s >= 90 ? (s / 60).toFixed(1) + ' min' : Math.round(s) + ' s');

/** The report as Markdown, in short sentences. */
export function markdown(summary) {
  const out = [];
  const total = summary.runs.length;
  out.push('# Fog City playthrough report', '');
  out.push(`${summary.passed} of ${total} runs passed. The bots played ${minutes(summary.simSeconds)} of game time and made ${summary.findings} findings at ${summary.places.length} places.`, '');
  out.push(`- Game: ${summary.url ?? '?'}${summary.revision ? ` (revision ${summary.revision})` : ''}`);
  out.push(`- When: ${summary.when}`);
  const browsers = [...new Set(summary.runs.map((r) => r.browser).filter(Boolean))];
  if (browsers.length) out.push(`- Browser: ${browsers.join(', ')}`);
  out.push(`- Speed: ${summary.speed ?? '?'} times real time for each browser (frame slice ${summary.options?.slice ?? '?'} s${summary.options?.draw ? ', every frame drawn' : ', frames not drawn'})`, '');

  out.push('## Scenarios', '', '| Scenario | Runs | Passed | Findings |', '|---|---|---|---|');
  for (const s of summary.scenarios) out.push(`| ${s.title} | ${s.runs} | ${s.passed} | ${s.findings} |`);
  out.push('');

  if (summary.failures.length) {
    out.push('## Steps that failed', '');
    for (const f of summary.failures) {
      out.push(`### ${f.scenario}: ${f.step} (${f.runs.length} of ${summary.runs.filter((r) => r.scenario === f.scenario).length} runs)`, '');
      if (f.task) out.push(`- Task: ${f.task}`);
      for (const e of f.errors.slice(0, 4)) out.push(`- ${e.count} x: ${e.text}`);
      out.push(`- Runs: ${f.runs.slice(0, 8).join(', ')}${f.runs.length > 8 ? ', ...' : ''}`);
      if (f.pictures.length) out.push(`- Pictures: ${f.pictures.map((p) => `[${p}](pictures/${p})`).join(', ')}`);
      out.push('');
    }
  }

  out.push('## What players hit', '');
  if (!summary.places.length) out.push('No findings.', '');
  else {
    out.push('| Finding | Where | Times | Runs | Step |', '|---|---|---|---|---|');
    for (const p of summary.places.slice(0, 60)) {
      out.push(`| ${p.type} | ${p.street ?? 'no street name'} (x ${p.x}, z ${p.z}) | ${p.count} | ${p.runs} | ${p.steps[0] ?? ''}${p.pictures.length ? ` [picture](pictures/${p.pictures[0]})` : ''} |`);
    }
    if (summary.places.length > 60) out.push('', `(${summary.places.length - 60} more places are in report.json.)`);
    out.push('', 'What each finding means:', '');
    for (const type of [...new Set(summary.places.map((p) => p.type))]) out.push(`- ${type}: ${MEANING[type] ?? ''}`);
    out.push('');
  }

  if (summary.covered?.length) {
    out.push('## Words that another panel covered', '', '| Words | Under | Runs | Seconds | Most | Step |', '|---|---|---|---|---|---|');
    const cell = (t) => String(t).replace(/\|/g, '\\|');
    for (const c of summary.covered.slice(0, 30)) out.push(`| ${cell(c.text)} (${c.what}) | ${cell(c.byText)} (${c.by}) | ${c.runs} | ${c.seconds} | ${Math.round(c.most * 100)}% | ${c.steps[0] ?? ''}${c.picture ? ` [picture](pictures/${c.picture})` : ''} |`);
    out.push('');
  }

  if (summary.errors.length) {
    out.push('## Errors on the page', '', '| Kind | Runs | Times | Text |', '|---|---|---|---|');
    for (const e of summary.errors.slice(0, 30)) out.push(`| ${e.kind} | ${e.runs} | ${e.count} | ${String(e.text).replace(/\|/g, '\\|').slice(0, 220)} |`);
    out.push('');
  }

  out.push('## Runs', '', '| Run | Result | Game time | Real time | Findings | Failed step |', '|---|---|---|---|---|---|');
  for (const r of summary.runs) out.push(`| ${r.name} | ${r.result} | ${minutes(r.simSeconds ?? 0)} | ${minutes(r.wallSeconds ?? 0)} | ${r.findings?.length ?? 0} | ${r.failedSteps?.join('; ') ?? ''} |`);
  out.push('');
  return out.join('\n');
}
