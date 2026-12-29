// One loaded model handed to the game per frame, in play (air-perf 4, 2026-12-02).
//
// A glTF file that finishes loading is parsed off the main thread for the most part, but the game's own
// work on it (placing it, merging it, tinting it, cutting it into tiers) runs at once in the loader's
// callback. While a district arrives, several files finish between two frames: their callbacks ran back to
// back, 100 to 400 ms without a frame at CPU x3. Here, while the player drives, walks or flies, each
// loaded model waits its turn: one callback after each drawn frame. On the menu, while the game waits for
// the city (air-perf/ready.js: phase.settling) and before the menu is playable nothing waits.
// Off with ?quality=cinema, ?trailer= and ?paceLoads=0. window.__airPerf.info().deliveries has the counts.
import { pageQuality } from '../load-time/quality.js';
import { phase } from './ready.js';

const params = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
const ON = typeof window !== 'undefined' && typeof requestAnimationFrame === 'function' && typeof MessageChannel === 'function' &&
  !pageQuality.cinema && !params.has('trailer') && params.get('paceLoads') !== '0';
/** Slow frames: the time a frame may spend on further models, per base frame (33 ms) of its drawing time. */
export const DELIVERY_SHARE_MS = 8;
const queue = [];
export const deliveryStats = { on: ON, paced: 0, direct: 0, longest: 0, waiting: 0 };
let armed = false;
const channel = ON ? new MessageChannel() : null;
function run() {
  armed = false;
  // One model a frame; where frames are slow (phase.stretch over 1, ready.js) one a frame is a queue of
  // minutes, so more are handed over within the frame's share: DELIVERY_SHARE_MS for each extra base frame.
  // And none in a frame that has no time left (ready.js createPurse): a model takes as long as it takes, the next frames pay for it.
  if (!phase.settling && !(phase.room('models', DELIVERY_SHARE_MS * (phase.stretch ?? 1)) > 0)) { arm(); return; }
  const t0 = performance.now(), budget = DELIVERY_SHARE_MS * ((phase.stretch ?? 1) - 1);
  do {
    const job = queue.shift();
    if (job) { try { job(); } catch (error) { console.warn('[air-perf] a loaded model failed in its callback', error); } }
  } while (queue.length && performance.now() - t0 < budget);
  deliveryStats.waiting = queue.length;
  phase.spend?.(performance.now() - t0);
  if (queue.length) arm();
}
// (after the next frame is drawn: a message posted from the frame callback runs once that frame is done)
function arm() { if (armed) return; armed = true; requestAnimationFrame(() => channel.port2.postMessage(0)); }
if (channel) channel.port1.onmessage = run;

/** Run `deliver` now (menu, settling, off) or in its turn, one per frame (play). */
export function paceDelivery(deliver) {
  if (!ON || phase.settling || !document.body?.classList.contains('playing')) { deliveryStats.direct++; deliver(); return; }
  queue.push(deliver);
  deliveryStats.paced++;
  deliveryStats.waiting = queue.length;
  deliveryStats.longest = Math.max(deliveryStats.longest, queue.length);
  arm();
}
