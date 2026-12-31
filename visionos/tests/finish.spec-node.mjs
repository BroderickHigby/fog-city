// The end of a race as the web game's finish/ has it (issue 560): finish/index.js hears a race of the
// player's own ('race', race/index.js at its 'finish') and, when it was finished at its line
// (look.mjs celebrates), shows the place large in its colour for SHOW_S with what it paid under it,
// confetti from both lower corners and the crowd's cheer (finishLook: TRIUMPH, PODIUM or HOME), and
// asks main.js to ease off (`ctx.act?.easeOff?.()`): for EASE_S a car that nobody drives brakes by
// itself to walking pace along its street (main.js afterFinish over manualInput: look.mjs easeOff and
// followStreet over the traffic's ways), until the player touches the controls or it stands.
// Held to the game here:
//   the place   the core's 'finish-show' at the very tick of the line: the place, finishLook's
//               number, suffix, colour, confetti and score, payLine of the race's reward, purse and
//               prize, SHOW_S; the score one of the three cues rendered from the game's own voices
//   the ease    each tick after the line with no input, the car's input is easeOff's with
//               followStreet's bend, computed by the game's functions from the car before the tick,
//               until it is down to walking pace; then nothing; a touch of the controls ends it for good
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDriveCore } from '../core/drive-core.mjs';
import { SLICE_FILE } from '../tools/export-slice.mjs';
import { SHOW_S, EASE_S, easeOff, followStreet, finishLook, payLine } from '../../waterfront/finish/look.mjs';
import { FINISH_SOUNDS, finishSoundsStale, readFinishSounds, floatSamplesOf, measureCue } from '../tools/capture-finish-sounds.mjs';

const text = readFileSync(SLICE_FILE('embarcadero'), 'utf8');
const SCENE = JSON.parse(readFileSync(new URL('../FogCityVision/Resources/Scene/embarcadero/scene.json', import.meta.url), 'utf8'));

test('a race finished at its line has the place on the screen as finish/index.js shows it, and a car that nobody drives eases off along its street', { timeout: 600_000 }, () => {
  // (two drives alike to the line: the one lets go after it, the other touches the gas once)
  const cores = [createDriveCore(text, { traffic: true }), createDriveCore(text, { traffic: true })];
  for (const core of cores) core.startRace({ rivals: 3, seed: 1 });
  let finish = null, show = null, t = 0;
  for (; t < 60 * 60 * 6 && !finish; t++) {
    const batches = cores.map((core) => { core.stepRaceDriver(); return core.takeEvents(); });
    assert.deepEqual(batches[1].map((e) => e.type), batches[0].map((e) => e.type), 'the two drives are alike');
    for (const e of batches[0]) {
      if (e.type === 'finish') finish = e;
      if (e.type === 'finish-show') show = e;
    }
    assert.equal(Boolean(show), Boolean(finish), 'the place with the race\'s result, in the same tick');
  }
  assert.ok(finish && finish.how === 'line', 'the race was finished at its line');
  assert.ok(show, 'the place has the screen on the tick of the line (finish/index.js frame, after main.js step)');
  const look = finishLook(finish.place);
  // (the opening run's first finish: race/index.js fieldResult's reward is the $1,000, its purse and prize none)
  assert.equal(finish.rewardCents, 100000);
  assert.deepEqual(show, {
    type: 'finish-show', place: finish.place, number: look.number, suffix: look.suffix, color: look.color, colors: [...look.colors],
    pieces: look.pieces, rank: look.rank, score: look.score.id, pay: payLine(finish.rewardCents), seconds: SHOW_S,
  });
  assert.equal(show.pay, '+$1,000');
  assert.ok(FINISH_SOUNDS.includes(show.score), 'its cue is one of the three rendered from the game');

  // The drive that lets go: easeOff each tick, as main.js afterFinish computes it from the car before the tick
  const [free, touched] = cores, wayAt = free.traffic.wayAt;
  let eased = 0, last = null;
  for (let k = 0; k < EASE_S * 60 + 60; k++) {
    const car = free.car, want = easeOff({}, car.speed, followStreet(car, wayAt));
    const f = free.step({});
    if (want.throttle === undefined) { last ??= { k, speed: car.speed }; assert.equal(f.throttle, 0); assert.equal(f.steerInput, 0); continue; }
    assert.equal(last, null, 'once it stands the ease is over');
    eased++;
    assert.equal(f.throttle, -0.75, `tick ${k} after the line: the firm brake`);
    assert.equal(f.steerInput, want.steer, `tick ${k} after the line: along the street`);
  }
  assert.ok(eased > 60 && eased < EASE_S * 60, `eased for ${eased} ticks`);
  assert.ok(last && last.speed <= 1.5, 'down to walking pace by itself');
  assert.ok(free.car.speed < 1.5, 'and no further: nobody drives it');

  // The drive that touches the gas: the ease is over for good, though the car still rolls fast
  for (let k = 0; k < 10; k++) assert.equal(touched.step({}).throttle, -0.75);
  assert.equal(touched.step({ throttle: 0.4 }).throttle, 0.4, 'the player drives');
  for (let k = 0; k < 30; k++) {
    const f = touched.step({});
    assert.equal(f.throttle, 0, 'let go again: no ease');
    assert.ok(f.speed > 1.5);
  }
  console.log(`place ${show.number}${show.suffix} (${show.pay}, ${show.score}, ${show.pieces} pieces) on tick ${t}; eased off from the line for ${eased} ticks to ${last.speed.toFixed(2)} m/s`);
});

test('the three finish cues are the game\'s, as its own voices render them, every place has one, and they are in the scene', () => {
  assert.equal(finishSoundsStale(), null);
  const { record, files } = readFinishSounds();
  for (let place = 1; place <= 12; place++) assert.ok(FINISH_SOUNDS.includes(finishLook(place).score.id), `place ${place}`);
  for (const id of FINISH_SOUNDS) {
    const clip = record.clips[id], m = measureCue(floatSamplesOf(files.get(id)));
    // (the calls up front, the crowd dying away: a cue of its score's length)
    assert.ok(m.peak > 0.02 && m.firstHalf > 0.1, `${id}: ${JSON.stringify(m)}`);
    assert.equal(Number(m.rms.toFixed(5)), clip.rms);
    assert.equal(SCENE.audio.finish[id], `audio/finish/${id}.wav`, `${id} in scene.json`);
    assert.equal(SCENE.files[`audio/finish/${id}.wav`], clip.sha256, `${id}: the scene's file is the clip`);
  }
  assert.equal(SCENE.audio.finish.source, 'waterfront/finish/look.mjs');
});
