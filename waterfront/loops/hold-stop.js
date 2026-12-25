// "Hold X to stop": the line for a controller in the game (the rule and why: hold.mjs). A part that is asked for X by main.js's
// menu pad (padCard) calls holdToStop() with what ends it, and says that it took the press. A race is left the same way, with the
// key E too (main.js holdToLeaveRace). (No loops/ui.js here: the Playground is in the first download, and that file is not.)
import { createHold, HOLD } from './hold.mjs';

const CSS = `
#hold-stop{position:fixed;left:50%;bottom:118px;z-index:34;transform:translateX(-50%);overflow:hidden;padding:10px 18px;border-radius:999px;background:rgba(12,16,22,.88);color:#fff;font:700 16px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;white-space:nowrap;pointer-events:none}
#hold-stop[hidden]{display:none}#hold-stop i{position:absolute;inset:0;background:#e5484d;transform-origin:0 50%;transform:scaleX(0)}#hold-stop span{position:relative}
@media (pointer:coarse) and (max-width:460px) and (orientation:portrait){#hold-stop{bottom:244px}}
`;
const hold = createHold();
let node = null, fill = null, line = null, end = null, still = null, held = null, last = 0, drawn = 0, asked = 0;

/** Is X down on a controller? */
function xDown() {
  try { return [...(navigator.getGamepads?.() ?? [])].some((pad) => pad?.connected && pad.buttons[HOLD.button]?.pressed); } catch { return false; }
}
function build() {
  const style = document.createElement('style');
  style.textContent = CSS;
  line = document.createElement('span');
  fill = document.createElement('i');
  node = Object.assign(document.createElement('div'), { id: 'hold-stop', hidden: true });
  node.setAttribute('role', 'status');
  node.append(fill, line);
  document.head.append(style);
  document.body.append(node);
}
function show() {
  if (node.hidden === hold.up()) node.hidden = !hold.up();
  const part = Math.round(hold.part() * 100) / 100;
  if (part !== drawn) { drawn = part; fill.style.transform = 'scaleX(' + part + ')'; }
}
function frame(now) {
  const dt = Math.min(0.5, Math.max(0, (now - last) / 1000)); // (a slow frame counts, a long stop does not)
  asked = 0; last = now;
  if (!still()) hold.drop();
  const done = hold.step(dt, held());
  show();
  if (done) end();
  if (hold.up()) asked = requestAnimationFrame(frame);
}

/**
 * X went down on the controller while something is on. `stop()` ends it once X was held long enough; `on()`: is it still the same
 * thing that is on? `words`: another line; `down()`: is it still held, for another button or a key. Returns true: the press is
 * taken, and does nothing else in the game.
 */
export function holdToStop(stop, on = () => true, { words = 'Hold X to stop', down = xDown } = {}) {
  if (!node) build();
  end = stop; still = on; held = down;
  if (line.textContent !== words) line.textContent = words;
  hold.press();
  last = performance.now();
  show();
  if (!asked) asked = requestAnimationFrame(frame);
  return true;
}

/**
 * The key X ends what is on, with one press and before anything else can take it: on foot a gun is carried low, and X would raise it
 * (main.js). `stop()` ends it and says so with true; it is asked only while `on()`.
 */
export function stopKey(stop, on) {
  globalThis.addEventListener?.('keydown', (e) => {
    if (String(e.key).toLowerCase() !== 'x' || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName ?? '') || e.target?.isContentEditable || !on() || !stop()) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}
