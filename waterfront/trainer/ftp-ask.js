// The one question a trainer rider is asked (owner, 2026-12-29: "ask the user what their FTP is or like what their average
// watts are. Or ... have them warm up and then do it"). A small card beside the ride card, once, when a trainer first
// drives: the FTP in watts, a three-minute warm-up that finds it, or Skip. It blocks nothing: the game drives on under it,
// and Menu → Trainer → FTP changes it any time. The game's speed is reckoned on the answer (ride.mjs refWatts).
import { EFFORT } from './ride.mjs';

/** The warm-up: this long of riding (s), and the FTP it gives for its average watts (easy riding is about 60 % of the FTP). */
export const WARM_UP = Object.freeze({ seconds: 180, ftpPerAverage: 1 / 0.6, least: 60, most: 600 });
/** The FTP a warm-up of `averageWatts` gives, rounded to 5 W. */
export const warmUpFtp = (averageWatts) => Math.round(Math.min(WARM_UP.most, Math.max(WARM_UP.least, averageWatts * WARM_UP.ftpPerAverage)) / 5) * 5;

const CSS = `
#trainer-ftp-ask{position:absolute;right:24px;bottom:142px;transform:translateY(calc(-100% - 10px));z-index:7;width:232px;padding:10px 12px;border-radius:10px;
  background:rgba(12,16,20,.86);color:#eef2f5;font:500 13px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 6px 22px rgba(0,0,0,.28)}
#trainer-ftp-ask[hidden]{display:none}
#trainer-ftp-ask b{display:block;font-weight:800;margin-bottom:4px}
#trainer-ftp-ask p{margin:0 0 8px;color:#b9c6cf;font-size:12px}
#trainer-ftp-ask .row{display:flex;gap:6px;align-items:center;margin-bottom:6px}
#trainer-ftp-ask input{width:70px;height:30px;border-radius:5px;border:1px solid #85928c77;background:#1b2528;color:#f8f1df;font:inherit;padding:0 6px}
#trainer-ftp-ask button{height:30px;padding:0 10px;border-radius:5px;border:1px solid #85928c77;background:#233337;color:#f8f1df;font:inherit;font-weight:700;cursor:pointer}
#trainer-ftp-ask button.go{background:#f2c230;color:#0b0f12;border-color:#f2c230}
@media (max-width:700px){#trainer-ftp-ask{right:12px;bottom:96px}}
`;

/**
 * createFtpAsk({ parent, onFtp(ftp, how), onSkip() }) → { show(), hide(), warmUp(seconds, averageWatts) (each frame while
 * warming up: true when it has finished), warming() }.
 */
export function createFtpAsk({ parent = document.body, onFtp = () => {}, onSkip = () => {} } = {}) {
  if (!document.getElementById('trainer-ftp-ask-style')) {
    const style = document.createElement('style');
    style.id = 'trainer-ftp-ask-style';
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  const el = document.createElement('div');
  el.id = 'trainer-ftp-ask';
  el.hidden = true;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Your FTP');
  el.innerHTML = `<b>How hard do you ride?</b>
    <p>Your FTP sets your speed: a hard effort is about 100 mph. Not sure? Warm up for 3 minutes and the game works it out.</p>
    <div class="row"><input id="trainer-ftp-input" type="number" inputmode="numeric" min="60" max="600" step="5" placeholder="FTP" aria-label="FTP in watts"><span>W</span><button type="button" class="go" data-a="set">Set</button></div>
    <div class="row"><button type="button" data-a="warm">Warm up 3 min</button><button type="button" data-a="skip">Skip</button></div>`;
  parent.appendChild(el);
  const input = el.querySelector('input');
  let warming = false, warmSeconds = 0;
  // (the keys typed here are the card's: the car does not steer on them)
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') set(); });
  function set() {
    const v = Number(input.value);
    if (!(v >= 60 && v <= 600)) { input.focus(); return; }
    el.hidden = true;
    onFtp(Math.round(v), 'typed');
  }
  el.addEventListener('click', (e) => {
    const a = e.target?.dataset?.a;
    if (a === 'set') set();
    else if (a === 'warm') { warming = true; warmSeconds = 0; el.hidden = true; }
    else if (a === 'skip') { el.hidden = true; onSkip(); }
  });
  return {
    el,
    show() { if (!warming) el.hidden = false; },
    hide() { el.hidden = true; },
    warming: () => warming,
    /** Seconds left of the warm-up, or 0. */
    left: () => (warming ? Math.max(0, WARM_UP.seconds - warmSeconds) : 0),
    /** Each frame while warming up, with the seconds ridden and the average watts over them: true once it gives an FTP. */
    warmUp(seconds, averageWatts) {
      if (!warming) return false;
      warmSeconds = seconds;
      if (seconds < WARM_UP.seconds) return false;
      warming = false;
      onFtp(warmUpFtp(averageWatts), 'warm-up');
      return true;
    },
  };
}
export { EFFORT };
