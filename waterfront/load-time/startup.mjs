// The words under the loading bar (./bar.js): the step of the start that runs now, and a button to
// load again when nothing has come or moved for a while. The bar says how far the load is, so there
// is no second one here. This runs with the page's first small script, before the game module or a
// 3D file is in.
import { loadSignals } from './signals.mjs';

const STEPS = [
  ['download', 'Loading San Francisco…'],
  ['start', 'Loading the taxi…'],
  ['world', 'Building the streets…'],
  ['streets', 'Placing the traffic…'],
  ['city', 'Preparing the controls…'],
  ['built', 'Drawing the first picture…'],
  ['playable', ''],
];
/** The button shows after this many looks in a row, one a second, that saw nothing new. */
const QUIET_LOOKS = 15;
const LOOK_MS = 1000;

/** Changes with every start-up mark and every part of a large file that comes in. */
function arrivals() {
  const plan = globalThis.__fcOpeningPlan; // (the packs the page fetches itself: build.mjs counts them)
  const parts = Object.values(plan?.seen ?? {}).reduce((sum, bytes) => sum + bytes, plan?.got ?? 0);
  return [parts, loadSignals.streamedAt(), loadSignals.marks().length].join();
}

/**
 * line: the element for the words. button: the "Retry loading" button, hidden until it is needed.
 * A slow line that still moves gets no button. The load goes on while the button shows, and the button
 * goes when something moves again. (Looks are counted, not seconds: a long task on the main thread or a
 * trip to another app is one look, not a stopped load.)
 */
export function startupSteps({ line, button, retry, moved = arrivals }) {
  let current = -1, seen = null, quiet = 0, looking = null;
  button.onclick = retry;
  function look() {
    const now = moved();
    quiet = now === seen ? quiet + 1 : 0;
    seen = now;
    button.hidden = quiet < QUIET_LOOKS;
  }
  return function step(name) {
    const next = STEPS.findIndex(([id]) => id === name);
    if (next <= current) return;
    current = next;
    quiet = 0;
    button.hidden = true;
    if (name === 'playable') { clearInterval(looking); return; }
    line.textContent = STEPS[next][1];
    looking ??= setInterval(look, LOOK_MS);
  };
}

let step = null;
export function startupStep(name) {
  const line = globalThis.document?.getElementById?.('load-status'), button = globalThis.document?.getElementById?.('load-retry');
  if (!line || !button) return;
  step ??= startupSteps({ line, button, retry: () => location.reload() });
  step(name);
}
