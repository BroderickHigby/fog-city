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
    <button id="trainer-sim" type="button">Try without a trainer</button>
    <label class="opt-field" id="trainer-sim-row" hidden><span>Simulated watts <output id="trainer-sim-out">220</output></span>
      <input id="trainer-sim-watts" type="range" min="0" max="900" step="10" value="220" aria-label="Simulated watts"></label>
    <button id="trainer-bike" type="button" aria-pressed="false" aria-keyshortcuts="K">Ride the bike<span class="key-name">&nbsp;· K</span></button>
    <button id="trainer-pedal" type="button" aria-pressed="true">Pedal to drive the car: on</button>
    <label class="opt-field"><span>Car speed for the bike</span><select id="trainer-gear" aria-label="Car speed for the bike"></select></label>
    <label class="opt-field"><span>Hills on the trainer</span><select id="trainer-hills" aria-label="Hills on the trainer">
      <option value="0">Off (flat)</option><option value="0.25">25 %</option><option value="0.5">50 %</option><option value="0.75">75 %</option><option value="1">100 % (real grade)</option></select></label>
    <label class="opt-field"><span>Rider weight (kg)</span><input id="trainer-mass" type="number" min="35" max="160" step="1" inputmode="numeric"></label>
    <label class="opt-field"><span>FTP (watts)</span><input id="trainer-ftp" type="number" min="80" max="600" step="5" inputmode="numeric"></label>
    <label class="opt-field"><span>Bike paint</span><select id="trainer-paint" aria-label="Bike paint"></select></label>
    <label class="opt-field"><span>Units</span><select id="trainer-units" aria-label="Units"><option value="mi">Miles</option><option value="km">Kilometres</option></select></label>
    <p class="opt-note" id="trainer-totals"></p>
    <button id="trainer-reset" type="button">New ride (zero the counters)</button>
    <button id="trainer-off" type="button" hidden>Disconnect</button>`;
  const settingsGroup = options.querySelector('[aria-labelledby="opt-settings"]');
  options.insertBefore(section, settingsGroup ?? null);
  const $ = (id) => section.querySelector('#' + id);
  const gear = $('trainer-gear');
  for (const [key, x] of Object.entries(api.gears)) gear.add(new Option(`${key[0].toUpperCase() + key.slice(1)} (${x}× the bike)`, key));
  const paint = $('trainer-paint');
  for (const [key, p] of Object.entries(api.paints)) paint.add(new Option(p.name, key));

  $('trainer-connect').addEventListener('click', () => api.connect());
  $('trainer-hr').addEventListener('click', () => api.heartRate());
  $('trainer-sim').addEventListener('click', () => api.simulate());
  $('trainer-off').addEventListener('click', () => api.disconnect());
  $('trainer-bike').addEventListener('click', () => api.toggleBike());
  $('trainer-pedal').addEventListener('click', () => api.change('pedalToDrive', !api.settings.pedalToDrive));
  $('trainer-reset').addEventListener('click', () => { api.resetRide(); refresh(); });
  $('trainer-sim-watts').addEventListener('input', (e) => { api.setSimWatts(Number(e.target.value)); $('trainer-sim-out').textContent = e.target.value; });
  gear.addEventListener('change', () => api.change('gear', gear.value));
  $('trainer-hills').addEventListener('change', (e) => api.change('hills', Number(e.target.value)));
  $('trainer-mass').addEventListener('change', (e) => { const v = Number(e.target.value); if (v >= 35 && v <= 160) api.change('massKg', v); });
  $('trainer-ftp').addEventListener('change', (e) => { const v = Number(e.target.value); if (v >= 80 && v <= 600) api.change('ftp', v); });
  paint.addEventListener('change', () => api.change('paint', paint.value));
  $('trainer-units').addEventListener('change', (e) => api.change('units', e.target.value));
  // (the keys typed into a number field are not the car's)
  for (const input of section.querySelectorAll('input')) input.addEventListener('keydown', (e) => e.stopPropagation());

  function refresh() {
    const s = api.settings, connected = api.connected(), simulated = api.simulated();
    $('trainer-status').textContent = api.status();
    $('trainer-connect').textContent = connected ? 'Connect another trainer' : 'Connect trainer (Bluetooth)';
    $('trainer-off').hidden = !connected && !simulated;
    $('trainer-sim-row').hidden = !simulated;
    $('trainer-sim').hidden = simulated;
    $('trainer-bike').setAttribute('aria-pressed', String(api.onBike()));
    $('trainer-bike').firstChild.textContent = api.onBike() ? 'Back to the car' : 'Ride the bike';
    $('trainer-pedal').setAttribute('aria-pressed', String(s.pedalToDrive));
    $('trainer-pedal').textContent = 'Pedal to drive the car: ' + (s.pedalToDrive ? 'on' : 'off');
    gear.value = s.gear;
    $('trainer-hills').value = String(s.hills);
    $('trainer-mass').value = String(s.massKg);
    $('trainer-ftp').value = String(s.ftp);
    paint.value = s.paint;
    $('trainer-units').value = s.units;
    const { ride, lifetime } = api.totals(), km = s.units === 'km';
    const dist = (m) => (km ? (m / 1000).toFixed(1) + ' km' : miles(m).toFixed(1) + ' mi');
    $('trainer-totals').textContent = `This ride ${dist(ride.meters)}, ${clock(ride.seconds)}, ${Math.round(kcal(ride))} kcal. All rides ${dist(lifetime.meters)}, ${clock(lifetime.seconds)}.`;
  }
  refresh();
  // (the menu is opened often: it reads the totals afresh each time)
  new MutationObserver(() => { if (!options.hidden) refresh(); }).observe(options, { attributes: true, attributeFilter: ['hidden'] });
  return { refresh, section };
}
