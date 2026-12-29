// The cover of a change of place (./hop.mjs): the loading picture over the whole game, the name of the place, and a thin
// bar. It stands from the press until the streets there are built, so the player never sees the city arrive, and always
// sees that the press did something.
import { HOP, startHop, stepHop } from './hop.mjs';

export const HOP_CSS = `
/* (over everything of the drive, under the full-screen pages: 40 and up) */
#pg-hop{position:fixed;inset:0;z-index:39;display:grid;align-content:end;gap:4px;padding:0 max(28px,env(safe-area-inset-left)) max(48px,calc(env(safe-area-inset-bottom) + 34px));background:#0d1217 center/cover no-repeat;color:#f8f1df;font:600 15px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif}
#pg-hop::before{content:"";position:absolute;inset:40% 0 0;background:linear-gradient(transparent,rgba(8,14,18,.88))}
#pg-hop>*{position:relative}#pg-hop b{font:800 clamp(26px,5vw,46px)/1.08 system-ui;text-wrap:balance}#pg-hop small{font-size:15px;color:#e6ce96}
#pg-hop i{position:absolute;left:0;right:0;bottom:0;height:5px;overflow:hidden;background:#ffffff33}
#pg-hop i::after{content:"";position:absolute;inset:0;width:36%;background:#a56bff;animation:pg-hop 1.1s ease-in-out infinite alternate}
#pg-hop.out{opacity:0;transition:opacity ${HOP.fade}s ease-in;pointer-events:none}
@keyframes pg-hop{to{transform:translateX(178%)}}
`;

/** `city`: { whole(), stands(), built(), hold(on) } (main.js: is the rest of the city in, are the streets near the car, is all that is seen from it,
 *  brakes and loading). `picture`: its address or null. */
export function createHop({ city = {}, picture = null, now = () => performance.now() }) {
  let hop = null, node = null, job = null, last = 0;
  const whole = () => city.whole?.() ?? true;
  function end(went) {
    const { done } = job;
    node.remove();
    hop = node = job = null;
    city.hold?.(false);
    done?.(went);
  }
  function step(dt) {
    const was = hop.phase;
    if (was !== 'move') { const built = city.built?.() ?? true; hop = stepHop(hop, dt, { whole: whole(), built, stands: built || (city.stands?.() ?? false) }); }
    if (hop.phase === 'move') {
      if (!job.move()) { end(false); return false; }
      city.hold?.(true); // (after the move too: what is built counts from the new place)
      hop = stepHop(hop, 0);
    } else if (hop.phase === 'fade' && was !== 'fade') {
      city.hold?.(false); // (the car goes as the picture does)
      node.classList.add('out');
    } else if (hop.phase === 'done' || hop.phase === 'failed') end(hop.phase === 'done');
    return true;
  }
  return {
    get on() { return Boolean(hop); },
    /**
     * Cover the game and go. `move()` puts the car there (false: it can't be), at once where the city is in; `done(went)`
     * runs when the picture is gone. `line`: what ended for it, or null. False when it did not go.
     */
    go({ name, line = null, move, done }) {
      if (hop) return false;
      node = document.createElement('div');
      node.id = 'pg-hop';
      node.setAttribute('role', 'status');
      if (picture) node.style.backgroundImage = `url("${picture}")`;
      const title = document.createElement('b');
      title.textContent = name;
      node.append(title, document.createElement('i'));
      if (line) { const small = document.createElement('small'); small.textContent = line; node.prepend(small); }
      document.body.append(node);
      job = { move, done };
      hop = startHop(whole());
      last = now();
      city.hold?.(true);
      return step(0);
    },
    /** Each frame, on the real clock: a slow frame counts whole. */
    frame() {
      if (!hop) return;
      const t = now(), dt = (t - last) / 1000;
      last = t;
      step(dt);
    },
  };
}
