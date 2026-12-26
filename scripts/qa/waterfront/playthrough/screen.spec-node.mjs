// Words that another panel covers (screen.page.js): the look itself in a real browser on a small page of plain
// boxes, then the run's record and the report. The browser test skips with its reason where none is installed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launchBrowser, Session } from './session.mjs';
import { covered, coveredLine, markdown, summarize } from './report.mjs';

/** Playwright's own Chromium, or the Chrome of the machine (GitHub's Linux machines have one). */
async function browserOr(t) {
  try { return await launchBrowser(); } catch { /* not installed: the machine's own */ }
  const had = process.env.PLAYTHROUGH_CHANNEL;
  process.env.PLAYTHROUGH_CHANNEL = 'chrome';
  try { return await launchBrowser(); } catch (error) { t.skip('no browser on this machine: ' + String(error.message).split('\n')[0]); return null; }
  finally { if (had === undefined) delete process.env.PLAYTHROUGH_CHANNEL; else process.env.PLAYTHROUGH_CHANNEL = had; }
}

const PAGE = `<!doctype html><style>
  body { margin: 0; font: 16px/20px sans-serif; } #hud { position: fixed; inset: 0; pointer-events: none; }
  #hud > * { position: absolute; left: 100px; width: 300px; }
  #note { top: 94px; height: 80px; background: #123; color: #fff; } #note b { display: block; font-size: 30px; line-height: 35px; }
  #caption { top: 74px; height: 42px; background: #222; color: #fff; }
  .stick { top: 300px; height: 80px; background: #345; } .stick i { position: absolute; left: 0; top: 0; width: 60px; height: 60px; background: #fff; }
</style><div id="hud"><div id="note"><b>You earned $1,000</b><span>4th of 24</span></div><div id="caption">We passed. Mostly.</div>
<label class="stick"><span class="legend">Gas</span><i class="knob"></i></label></div>`;

test('words that another panel lies on are found, with both texts and the share of the words', async (t) => {
  const browser = await browserOr(t);
  if (!browser) return;
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
    await page.setContent(PAGE);
    await page.evaluate(`{ ${readFileSync(new URL('./screen.page.js', import.meta.url), 'utf8')} window.look = screenWatch.covered; }`);
    const look = (css = '', role = null) => page.evaluate(([css, role]) => {
      const style = document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css })), caption = document.getElementById('caption');
      if (role) caption.setAttribute('role', role);
      const found = window.look();
      caption.removeAttribute('role'); style.remove();
      return found;
    }, [css, role]);

    const [first, ...more] = await look();
    assert.deepEqual([first.what, first.by, first.text, first.byText], ['note', 'caption', 'You earned $1,000', 'We passed. Mostly.']);
    assert.ok(first.share >= .3 && first.share < 1, `a part of the title: ${first.share}`);
    assert.deepEqual(more, [], 'the second line of the note is free, nothing lies on the caption, and a stick’s knob over its own word is one control');

    assert.deepEqual(await look('#caption { top: 20px; }'), [], 'two panels that do not touch');
    assert.deepEqual(await look('#caption { display: none; }'), [], 'a hidden panel');
    assert.deepEqual(await look('#caption { opacity: .1; }'), [], 'a panel that has almost faded away');
    assert.deepEqual(await look('', 'dialog'), [], 'a window that the player opened covers the driving screen as it should');
    // (the panel under the words is their background: only the caption's own words can be the covered ones then)
    const under = await look('#caption { z-index: -1; }');
    assert.ok(under.every((c) => c.what === 'caption' && c.by === 'note'), JSON.stringify(under));
    // (touch buttons without ids: each one is a panel)
    await page.evaluate(() => document.getElementById('hud').insertAdjacentHTML('beforeend', '<button style="top: 200px; width: 80px">Drift</button><button style="top: 200px; left: 200px; width: 80px">Boost</button><div id="fare" style="top: 195px; height: 40px; background: #123">Pick-up</div>'));
    assert.deepEqual((await look('#caption { top: 20px; }')).map((c) => [c.what, c.by, c.text]), [['button Drift', 'fare', 'Drift'], ['button Boost', 'fare', 'Boost']]);
    // (a canvas over a panel hides only what lies under its drawing: the arrows over the small map)
    await page.evaluate(() => {
      const canvas = Object.assign(document.createElement('canvas'), { id: 'arrows', width: 300, height: 80 });
      canvas.style.cssText = 'top: 94px; height: 80px';
      document.getElementById('hud').append(canvas);
      canvas.getContext('2d').fillRect(0, 74, 300, 6);
    });
    assert.deepEqual(await look('#caption, #fare { display: none; }'), [], 'a clear part of a canvas');
    await page.evaluate(() => document.getElementById('arrows').getContext('2d').fillRect(0, 0, 300, 40));
    assert.deepEqual((await look('#caption, #fare { display: none; }')).map((c) => [c.what, c.by, c.text]), [['note', 'arrows', 'You earned $1,000']]);
    assert.equal(await page.evaluate(() => document.querySelectorAll('style').length), 1, 'the look leaves the page as it was');
    await page.setViewportSize({ width: 480, height: 300 });
    assert.deepEqual(await look(), [], 'a window smaller than any phone’s is a bot’s own');
  } finally { await browser.close(); }
});

/** A session on a stub page that hands over `looks`, one entry for each look at the page. */
function session(looks) {
  const s = new Session(null, { url: 'http://127.0.0.1/', name: 'loop-s1-average', scenario: 'loop' });
  s.gone = new Promise(() => {});
  s.page = { evaluate: async () => ({ view: { ready: false }, findings: [], trace: [], covered: looks.shift() ?? [] }) };
  return s;
}

test('a run keeps each pair of panels once, with its seconds, the worst share, the steps and one picture', async () => {
  const words = (share, text, step) => ({ what: 'note', by: 'caption', share, text, byText: 'We passed.', step });
  const s = session([[words(.2, 'You earned', 'Race')], [words(.5, 'You earned $1,000', 'Race'), { ...words(.9, '12', 'Race'), what: 'meter' }], [words(.3, 'You', 'Pickup')], [words(.3, 'You', 'Pickup')], []]);
  const asked = [];
  s.picture = async (name) => { asked.push(name); return name + '.jpg'; };
  for (let i = 0; i < 5; i++) await s.view();
  assert.deepEqual(asked, ['covered-1-note'], 'once, from the third second on, and none of a line that is covered for a moment');
  assert.deepEqual(s.report().covered, [
    { what: 'note', by: 'caption', seconds: 4, most: .5, text: 'You earned $1,000', byText: 'We passed.', steps: ['Race', 'Pickup'], picture: 'covered-1-note.jpg' },
    { what: 'meter', by: 'caption', seconds: 1, most: .9, text: '12', byText: 'We passed.', steps: ['Race'] },
  ]);
});

test('the report adds the runs up and leaves a brief touch out', () => {
  const run = (name, ...list) => ({ name, scenario: 'loop', result: 'pass', steps: [], findings: [], errors: [], covered: list });
  const pair = { what: 'note', by: 'caption', seconds: 3, most: .5, text: 'You earned | $1,000', byText: 'We passed.', steps: ['Race'] };
  const runs = [run('a', pair, { ...pair, what: 'meter', seconds: 1, most: .2 }), run('b', { ...pair, seconds: 1, most: .8, picture: 'b-covered-1-note.jpg' }), { ...run('c'), covered: undefined }];
  const [only, ...more] = covered(runs);
  assert.deepEqual(more, []);
  assert.deepEqual([only.seconds, only.runs, only.most, only.steps], [4, 2, .8, ['loop: Race']]);
  assert.equal(coveredLine(only), '"You earned | $1,000" (note) under "We passed." (caption), 4 s, up to 80% of the words');
  assert.match(markdown(summarize(runs)), /## Words that another panel covered[\s\S]*\| You earned \\\| \$1,000 \(note\) \| We passed\. \(caption\) \| 2 \| 4 \| 80% \| loop: Race \[picture\]\(pictures\/b-covered-1-note\.jpg\) \|/);
  assert.doesNotMatch(markdown(summarize([run('d')])), /another panel covered/);
});
