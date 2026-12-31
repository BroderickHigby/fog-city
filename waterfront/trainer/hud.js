// The ride card: watts (coloured by power zone), cadence, heart rate, the bike's speed, miles ridden, time, food energy
// and the grade, over the speedometer. Shown while a trainer is connected or the player is on the bike.
import { miles, kcal, averageWatts, zone, ZONE_COLORS } from './ride.mjs';

const CSS = `
#trainer-hud{position:absolute;right:24px;bottom:142px;z-index:6;min-width:208px;max-width:264px;box-sizing:border-box;padding:10px 12px 9px;border-radius:10px;
  background:rgba(12,16,20,.86);color:#eef2f5;
  font:500 12px/1.25 system-ui,-apple-system,"Segoe UI",sans-serif;pointer-events:none;box-shadow:0 6px 22px rgba(0,0,0,.28)}
#trainer-hud[hidden]{display:none}
#trainer-hud .th-top{display:flex;align-items:baseline;gap:8px}
#trainer-hud .th-watts{font:800 38px/1 system-ui,-apple-system,sans-serif;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
#trainer-hud .th-unit{font-weight:700;color:#9fb0bc;letter-spacing:.08em}
#trainer-hud .th-zone{margin-left:auto;padding:2px 7px;border-radius:999px;font-weight:800;color:#0b0f12}
#trainer-hud .th-bar{height:4px;border-radius:2px;margin:7px 0 8px;background:rgba(255,255,255,.12);overflow:hidden}
#trainer-hud .th-bar i{display:block;height:100%;width:0;transition:width .25s,background .25s}
#trainer-hud .th-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px 10px}
#trainer-hud .th-grid b{display:block;font:700 16px/1.1 system-ui,sans-serif;font-variant-numeric:tabular-nums}
#trainer-hud .th-grid small{color:#8fa1ad;font-weight:600;letter-spacing:.06em;font-size:10px;white-space:pre-line}
#trainer-hud .th-status{margin-top:7px;color:#9fb0bc;font-size:11px;max-width:230px}
#trainer-hud .th-status:empty{display:none}
#trainer-hud .th-hint{margin-top:8px;padding:6px 8px;border-radius:6px;background:#f2c230;color:#0b0f12;font:800 13px/1.25 system-ui,sans-serif;max-width:230px}
#trainer-hud .th-hint:empty{display:none}
/* (the race's own words at the right, "Passed Ana · 7th" and "Grab the NOS", would lie on this card: with it up they stand beside it) */
@media (pointer:fine) and (min-width:900px){body:has(#trainer-hud:not([hidden])) #hud #race-pay{right:296px;bottom:156px}
  body:has(#trainer-hud:not([hidden])) #race-nos-hint{right:296px;bottom:200px}}
/* (the race's result comes down to where this card stands, its times and its button lay under it: while it is up this card keeps the watts and what to do next,
   and the result ends above it. A long result scrolls, style.css, and its button stays on the screen) */
@media (pointer:fine) and (min-width:701px){body:has(#race-card.result:not([hidden])) #trainer-hud .th-grid{display:none}
  body:has(#trainer-hud:not([hidden])) #race-card.result{max-height:max(190px,calc(100% - 374px))}}
@media (max-width:700px){#trainer-hud{right:12px;bottom:96px;min-width:170px}#trainer-hud .th-watts{font-size:30px}}
`;

const pad2 = (n) => String(Math.floor(n)).padStart(2, '0');
export const clock = (s) => (s >= 3600 ? Math.floor(s / 3600) + ':' + pad2((s % 3600) / 60) : Math.floor(s / 60)) + ':' + pad2(s % 60);

export function createTrainerHud({ parent = document.body } = {}) {
  if (!document.getElementById('trainer-hud-style')) {
    const style = document.createElement('style');
    style.id = 'trainer-hud-style';
    style.textContent = CSS;
    document.head.appendChild(style);
  }
  const el = document.createElement('div');
  el.id = 'trainer-hud';
  el.hidden = true;
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', 'Ride');
  el.innerHTML = `<div class="th-top"><span class="th-watts" data-k="watts">0</span><span class="th-unit">W</span><span class="th-zone" data-k="zone">Z1</span><span class="th-resist" data-k="resist" style="margin-left:8px;font-size:12px;font-weight:700;letter-spacing:.04em;opacity:.9"></span></div>
    <div class="th-bar"><i data-k="bar"></i></div>
    <div class="th-grid">
      <div><b data-k="cadence">0</b><small>RPM</small></div>
      <div><b data-k="hr">--</b><small>BPM</small></div>
      <div><b data-k="speed">0.0</b><small data-k="speedUnit">BIKE MPH</small></div>
      <div><b data-k="dist">0.00</b><small data-k="distUnit">MILES</small></div>
      <div><b data-k="time">0:00</b><small>TIME</small></div>
      <div><b data-k="kcal">0</b><small>KCAL</small></div>
      <div><b data-k="avg">0</b><small>AVG W</small></div>
      <div><b data-k="grade">0%</b><small>GRADE</small></div>
      <div><b data-k="car">0</b><small data-k="carUnit">CAR MPH</small></div>
    </div>
    <div class="th-status" data-k="status"></div>
    <div class="th-hint" data-k="hint" role="status"></div>`;
  parent.appendChild(el);
  const k = Object.fromEntries([...el.querySelectorAll('[data-k]')].map((n) => [n.dataset.k, n]));
  const last = {};
  const set = (key, text) => { if (last[key] !== text) { last[key] = text; k[key].textContent = text; } };
  let bike = false, statusText = '', statusUntil = 0, notice = null, noticeTimer = 0, hintText = '';
  return {
    el,
    setBike(on) { bike = on; },
    /** The line that says what to do now (start a race, the next race coming): main.js sets it each frame, '' for none. */
    hint(text) { hintText = text ?? ''; },
    status(text) { statusText = text ?? ''; statusUntil = performance.now() + 8000; },
    /** A message that shows whether or not the ride card is up (the card hides when nothing is pedalling). */
    notice(text) {
      notice ??= Object.assign(document.createElement('div'), { id: 'trainer-notice', role: 'status' });
      notice.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:40;padding:9px 14px;border-radius:6px;background:#14201fe6;color:#f8f1df;font:600 14px/1.3 system-ui,sans-serif;pointer-events:none';
      if (!notice.isConnected) parent.appendChild(notice);
      notice.textContent = text;
      notice.hidden = false;
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => { notice.hidden = true; }, 8000);
    },
    update({ watts, cadence, heartRate, speed, grade, log, ftp, units, active, carSpeed, gear, resist = '', steering = 'you' }) {
      // (written only when it changes: rewriting the attribute every frame makes the page restyle every frame)
      if (el.hidden !== !active) el.hidden = !active;
      if (!active) return;
      const z = zone(watts, ftp), color = ZONE_COLORS[z - 1];
      set('watts', String(Math.round(watts)));
      set('zone', 'Z' + z);
      set('resist', resist);
      if (last.color !== color) { last.color = color; k.zone.style.background = color; k.bar.style.background = color; }
      const share = Math.min(1, watts / (ftp * 1.5));
      if (Math.abs((last.share ?? -1) - share) > 0.01) { last.share = share; k.bar.style.width = (share * 100).toFixed(1) + '%'; }
      set('cadence', String(Math.round(cadence)));
      set('hr', heartRate ? String(Math.round(heartRate)) : '--');
      const km = units === 'km';
      set('speed', (speed * (km ? 3.6 : 2.23694)).toFixed(1));
      set('speedUnit', km ? 'BIKE KM/H' : 'BIKE MPH');
      set('dist', (km ? log.meters / 1000 : miles(log.meters)).toFixed(2));
      set('distUnit', km ? 'KM' : 'MILES');
      set('time', clock(log.seconds));
      set('kcal', String(Math.round(kcal(log))));
      set('avg', String(Math.round(averageWatts(log))));
      set('grade', (grade * 100).toFixed(1) + '%');
      set('car', String(Math.round(carSpeed * (km ? 3.6 : 2.23694))));
      // (gear 0: the game's speed by effort, ride.mjs; AUTO: the race steers for the rider. On a line of its own: beside the unit it made the card half as wide again,
      //  over the race's words and more of the road)
      set('carUnit', (bike ? (km ? 'GAME KM/H' : 'GAME MPH') : km ? 'CAR KM/H' : 'CAR MPH') + (gear ? ' ' + gear + '×' : '') + (steering === 'auto' ? '\nAUTO' : ''));
      set('status', performance.now() < statusUntil ? statusText : '');
      set('hint', hintText);
    },
  };
}
