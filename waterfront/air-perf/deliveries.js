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
const queue = [];
export const deliveryStats = { on: ON, paced: 0, direct: 0, longest: 0, waiting: 0 };
let armed = false;
const channel = ON ? new MessageChannel() : null;
function run() {
  armed = false;
  const job = queue.shift();
  deliveryStats.waiting = queue.length;
  if (job) { try { job(); } catch (error) { console.warn('[air-perf] a loaded model failed in its callback', error); } }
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
