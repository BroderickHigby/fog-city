// Menu → Trainer: connect the trainer (and a heart rate strap), try it without one, get on the bike, and the ride's
// settings: how fast the car goes for the bike, how much of the hills the legs feel, rider weight, FTP, paint, units.
import { miles, kcal } from './ride.mjs';
import { clock } from './hud.js';

export function createTrainerMenu(options, api) {
  const section = document.createElement('section');
  section.className = 'opt-group';
  section.id = 'trainer-menu';
  section.setAttribute('aria-labelledby', 'opt-trainer');
  section.innerHTML = `<h2 id="opt-trainer">Trainer</h2>
    <p class="opt-note" id="trainer-status" aria-live="polite"></p>
    <button id="trainer-connect" type="button">Connect trainer (Bluetooth)</button>
    <button id="trainer-hr" type="button">Add heart rate strap</button>
    <button id="trainer-zwift" type="button">Connect Zwift controller</button>
    <button id="trainer-sim" type="button">Try without a trainer</button>
    <label class="opt-field" id="trainer-sim-row" hidden><span>Simulated watts</span><select id="trainer-sim-watts" aria-label="Simulated watts"></select></label>
    <button id="trainer-bike" type="button" aria-pressed="false" aria-keyshortcuts="K">Ride the bike<span class="key-name">&nbsp;· K</span></button>
    <button id="trainer-pedal" type="button" aria-pressed="true">Pedal to drive the car: on</button>
    <label class="opt-field"><span>Game speed</span><select id="trainer-gear" aria-label="Game speed"></select></label>
    <label class="opt-field"><span>Hills on the trainer</span><select id="trainer-hills" aria-label="Hills on the trainer">
      <option value="0">Off (flat)</option><option value="0.25">25 %</option><option value="0.5">50 %</option><option value="0.75">75 %</option><option value="1">100 % (real grade)</option></select></label>
    <label class="opt-field"><span>Resistance</span><select id="trainer-resist" aria-label="Resistance">
      <option value="gears">Virtual gears (D-pad ↑ ↓)</option><option value="erg">ERG: hold the watts (D-pad ↑ ↓)</option></select></label>
    <p class="opt-note" id="trainer-resist-now"></p>
    <button id="trainer-easier" type="button">Easier</button>
    <button id="trainer-harder" type="button">Harder</button>
    <label class="opt-field"><span>Rider weight (kg)</span><select id="trainer-mass" aria-label="Rider weight (kg)"></select></label>
    <label class="opt-field"><span>FTP (watts)</span><select id="trainer-ftp" aria-label="FTP (watts)"></select></label>
    <label class="opt-field"><span>Bike paint</span><select id="trainer-paint" aria-label="Bike paint"></select></label>
    <label class="opt-field"><span>Units</span><select id="trainer-units" aria-label="Units"><option value="mi">Miles</option><option value="km">Kilometres</option></select></label>
    <p class="opt-note" id="trainer-totals"></p>
    <button id="trainer-reset" type="button">New ride (zero the counters)</button>
    <button id="trainer-off" type="button" hidden>Disconnect</button>`;
  const settingsGroup = options.querySelector('[aria-labelledby="opt-settings"]');
  options.insertBefore(section, settingsGroup ?? null);
  const $ = (id) => section.querySelector('#' + id);
  const gear = $('trainer-gear');
  // (Effort: the game's speed by how hard you push for you, ride.mjs effortSpeed; the others: the bike's own speed times the number)
  for (const [key, x] of Object.entries(api.gears)) gear.add(new Option(x ? `${key[0].toUpperCase() + key.slice(1)} (${x}× the bike)` : 'Effort (100 mph at your hard watts)', key));
  // (lists, not typed fields: the controller's d-pad reaches them and left and right change them, menu-nav.mjs)
  const range = (el, from, to, step, label) => { for (let v = from; v <= to; v += step) el.add(new Option(label(v), String(v))); };
  range($('trainer-sim-watts'), 0, 900, 10, (v) => v + ' W');
  range($('trainer-mass'), 35, 160, 1, (v) => v + ' kg');
  range($('trainer-ftp'), 80, 600, 5, (v) => v + ' W');
  const pick = (el, v) => { el.value = String(v); if (el.value !== String(v)) { el.add(new Option(String(v), String(v))); el.value = String(v); } };
  const paint = $('trainer-paint');
  for (const [key, p] of Object.entries(api.paints)) paint.add(new Option(p.name, key));

  $('trainer-connect').addEventListener('click', () => api.connect());
  $('trainer-hr').addEventListener('click', () => api.heartRate());
  $('trainer-zwift').addEventListener('click', () => api.zwift?.());
  $('trainer-sim').addEventListener('click', () => api.simulate());
  $('trainer-off').addEventListener('click', () => api.disconnect());
  $('trainer-bike').addEventListener('click', () => api.toggleBike());
  $('trainer-pedal').addEventListener('click', () => api.change('pedalToDrive', !api.settings.pedalToDrive));
  $('trainer-reset').addEventListener('click', () => { api.resetRide(); refresh(); });
  $('trainer-sim-watts').addEventListener('change', (e) => api.setSimWatts(Number(e.target.value)));
  gear.addEventListener('change', () => api.change('gear', gear.value));
  $('trainer-hills').addEventListener('change', (e) => api.change('hills', Number(e.target.value)));
  $('trainer-mass').addEventListener('change', (e) => { const v = Number(e.target.value); if (v >= 35 && v <= 160) api.change('massKg', v); });
  $('trainer-ftp').addEventListener('change', (e) => { const v = Number(e.target.value); if (v >= 80 && v <= 600) api.change('ftp', v); });
  paint.addEventListener('change', () => api.change('paint', paint.value));
  $('trainer-units').addEventListener('change', (e) => api.change('units', e.target.value));
  $('trainer-resist').addEventListener('change', (e) => api.setResist(e.target.value));
  $('trainer-easier').addEventListener('click', () => api.shift(-1));
  $('trainer-harder').addEventListener('click', () => api.shift(1));

  function refresh() {
    const s = api.settings, connected = api.connected(), simulated = api.simulated();
    $('trainer-status').textContent = api.status();
    $('trainer-connect').textContent = connected ? 'Connect another trainer' : 'Connect trainer (Bluetooth)';
    $('trainer-off').hidden = !connected && !simulated && !api.strap?.();
    $('trainer-sim-row').hidden = !simulated;
    $('trainer-sim').hidden = simulated;
    $('trainer-bike').setAttribute('aria-pressed', String(api.onBike()));
    $('trainer-bike').firstChild.textContent = api.onBike() ? 'Back to the car' : 'Ride the bike';
    $('trainer-pedal').setAttribute('aria-pressed', String(s.pedalToDrive));
    $('trainer-pedal').textContent = 'Pedal to drive the car: ' + (s.pedalToDrive ? 'on' : 'off');
    gear.value = s.gear;
    $('trainer-hills').value = String(s.hills);
    pick($('trainer-mass'), Math.round(s.massKg));
    pick($('trainer-ftp'), Math.round(s.ftp));
    if (simulated) pick($('trainer-sim-watts'), Math.round(api.simWatts() / 10) * 10);
    paint.value = s.paint;
    $('trainer-units').value = s.units;
    $('trainer-resist').value = s.resist;
    $('trainer-resist-now').textContent = s.resist === 'erg' ? `The trainer holds ${s.ergWatts} W.` : `Gear ${s.shift > 0 ? '+' : ''}${s.shift}: ${s.shift === 0 ? 'the street as it is' : s.shift > 0 ? s.shift + ' % steeper than the street' : -s.shift + ' % flatter than the street'}.`;
    const { ride, lifetime } = api.totals(), km = s.units === 'km';
    const dist = (m) => (km ? (m / 1000).toFixed(1) + ' km' : miles(m).toFixed(1) + ' mi');
    $('trainer-totals').textContent = `This ride ${dist(ride.meters)}, ${clock(ride.seconds)}, ${Math.round(kcal(ride))} kcal. All rides ${dist(lifetime.meters)}, ${clock(lifetime.seconds)}.`;
  }
  refresh();
  // (the menu is opened often: it reads the totals afresh each time)
  new MutationObserver(() => { if (!options.hidden) refresh(); }).observe(options, { attributes: true, attributeFilter: ['hidden'] });
  return { refresh, section };
}
