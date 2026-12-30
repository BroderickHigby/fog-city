// main.js opens the programs of the start that are made ahead of time (ready-made.mjs), from the list of this release or from what the
// first page has begun (load-time/early-programs.mjs), and hands three.js over to them.

import { AddEquation, AdditiveBlending, Color, CustomBlending, NoBlending, SubtractEquation, ZeroFactor } from 'three';
import { joinsTexts, LOOKING } from '../load-time/early-programs.mjs';
import { readPrograms } from '../load-time/program-list.mjs';
import { isAnswered, isAsked } from '../menu-starts/asked.mjs';
import { photoHides } from '../menu-starts/loading-photo.mjs';
import { askFirst, forgetAnswers } from './known-answers.mjs';
import { phase } from './ready.js';
import { createReadyMade, EVERY_MS } from './ready-made.mjs';

/** The start waits so long for the list at most (ms): it was asked for together with the game's code. */
const LIST_MS = 100;

/** three.js keeps its own notes of the chip's state, and sets only what changes. Now it sets the program, the blending and the mask itself, so that both are the same again. */
export function threeAgain({ state }) {
  const none = new Color(0, 0, 0);
  return () => {
    state.useProgram(null);
    state.buffers.color.reset(); state.buffers.color.setMask(true);
    // (two that have nothing in common: whatever the notes said, the second one is set for real, function and equation)
    state.setBlending(CustomBlending, SubtractEquation, ZeroFactor, ZeroFactor, SubtractEquation, ZeroFactor, ZeroFactor, none, 0);
    state.setBlending(AdditiveBlending, AddEquation);
    state.setBlending(NoBlending);
  };
}

/**
 * main.js, as soon as the renderer is there. `list`: the list of this release or its promise, or nothing. msaa: the samples of the game's own
 * picture at this quality (the list was written with High's). early: what the first page has begun in this canvas (takeEarly()). photo: does
 * the city load behind the photo of the start, in front of the menu or behind it? refused(why): this chip does not take a joined text. Returns null, or what the shader gate goes on with:
 *   here      a promise: the list is in, or does not come in time. From then on three.js finds the programs that are made
 *   turn()    the first one goes out with the first turn. Another turn between two long pieces of the start: the next ones go
 *   follow(go)  the gate has its programs from now on, and go(guess) runs where the maker's own step ran: it calls step() (createReadyMade)
 */
export function openReadyMade({ renderer, list, msaa, early = null, refused = () => {}, options = new URLSearchParams(location.search), photo = photoHides() }) {
  const gl = renderer.getContext();
  // (The shader gate goes on with the list behind the photo only, and has to ask the same question: shader-gate.js photoUp. Where nobody goes on with
  // it three.js asks a program of the list what it reads before the browser has it, notes "nothing", and the road or a wall is invisible for the whole visit.)
  if (!photo || options.get('photoWork') === '0') list = null;
  // (Safari's engine makes one program after the other in its graphics process, and each question waits for all of them)
  if (!(list || early) || options.get('programList') === '0' || navigator.vendor?.startsWith('Apple') || !askFirst(gl)) { delete globalThis.__fcMaking; return null; }
  let maker = null, begun = false, rests = false, beat = null, open = true, go = (guess) => { maker.step({ guess, ...(isAsked() ? null : LOOKING) }); }; // (somebody still looks at the first page: few at a time)
  const made = {
    onDrawn: () => {}, stats: early?.stats ?? { at: null },
    adopt: (p) => maker?.adopt(p),
    waits: (p) => maker?.waits(p) ?? false,
    want(p) { maker?.want(p); },
    sees: (p) => maker?.sees(p) ?? false,
    after(drawn) { maker?.after(drawn); },
    step: (how) => maker?.step(how) ?? 0,
    get fits() { return maker?.fits ?? false; },
    get stored() { return maker?.stored ?? false; },
    get left() { return maker ? maker.left : open ? 1 : 0; },
    get awaited() { return maker ? maker.awaited : open ? 1 : 0; },
    /** The photo goes in a moment, or has gone (ready-made.mjs). False: it stays a little longer. */
    rests(on) {
      if (on === rests) return;
      rests = on; maker?.rests(on);
      if (!on && begun) beat ??= setTimeout(tick, EVERY_MS);
    },
    turn() {
      if (begun) { if (maker && !rests) go(true); return; }
      begun = true;
      tick();
    },
    follow(run) { go = run; },
    clear() { maker?.clear(); maker = null; open = false; delete globalThis.__fcReadyMade; delete globalThis.__fcMaking; },
  };
  // (the graphics stopped, and may come back: three.js makes its programs again then, and these are of the canvas's old life)
  renderer.domElement?.addEventListener('webglcontextlost', () => made.clear(), { once: true });
  function tick() { beat = null; if (rests || !begun || !maker) return; go(false); beat = setTimeout(tick, EVERY_MS); }
  const its = { onDrawn: (p) => made.onDrawn(p), putBack: threeAgain(renderer), sends: () => phase.sends ?? 0, hold: (ms) => { phase.sendsAgainAt = performance.now() + ms; }, hurry: isAnswered, refused };
  if (early) {
    forgetAnswers(gl);
    globalThis.__fcReadyMade = maker = early.maker;
    maker.goOn(its);
    made.here = Promise.resolve();
    return made;
  }
  const read = Promise.resolve(list).then((list) => {
    made.stats.at = Math.round(performance.now());
    if (!list || !open || gl.isContextLost()) { open = false; return; }
    maker = createReadyMade({ gl, msaa, photo: list.photo, stats: made.stats, programs: readPrograms(list, joinsTexts(gl, options)), ...its });
    globalThis.__fcReadyMade = maker;
    globalThis.__fcMaking = () => maker?.secondsLeft ?? null; // (the loading bar asks: load-time/bar.js)
    tick();
  }).catch(() => { open = false; }); // (no list: each program is made when the scene asks for it)
  made.here = Promise.race([read, new Promise((go) => { setTimeout(go, LIST_MS); })]);
  return made;
}

/**
 * The shader gate begins, and it does not go on with the list, whatever the reason (above). The list ends here: what three.js has got from it goes to
 * the browser now, and three.js makes the others itself. Otherwise things would stay invisible: of a program that it was never asked to link the
 * browser says that it is done with it. And a draw of the list changes the pictures that a program reads, which three.js does not hear of when it
 * has used that program already.
 */
export function endUnfollowed(made, programs) {
  if (!made) return;
  for (const p of programs ?? []) made.adopt(p);
  made.clear();
}
