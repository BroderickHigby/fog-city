// Menu → Trainer: connect the trainer (and a heart rate strap), try it without one, get on the bike, and the ride's
// settings: how fast the car goes for the bike, how much of the hills the legs feel, rider weight, FTP, paint, units.
import { miles, kcal } from './ride.mjs';
import { clock } from './hud.js';
import { setupMarkup, setupCss, wireSetup } from './strava-setup.mjs';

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
    <button id="trainer-hawk" type="button">Ride to Hawk Hill (from the Golden Gate Bridge)</button>
    <button id="trainer-pedal" type="button" aria-pressed="true">Pedal to drive the car: on</button>
    <label class="opt-field"><span>Game speed</span><select id="trainer-gear" aria-label="Game speed"></select></label>
    <label class="opt-field"><span>Hills on the trainer</span><select id="trainer-hills" aria-label="Hills on the trainer">
      <option value="0">Off (flat)</option><option value="0.25">25 %</option><option value="0.5">50 %</option><option value="0.75">75 %</option><option value="1">100 % (real grade)</option></select></label>
    <label class="opt-field"><span>Pedal feel</span><select id="trainer-style" aria-label="Pedal feel">
      <option value="spin">Spin: easy, fast cadence</option><option value="mixed">Mixed</option><option value="climb">Hill training: real climbs</option></select></label>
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
    <button id="trainer-off" type="button" hidden>Disconnect</button>
    <div id="strava" hidden>
      <h3 id="strava-title" style="margin:14px 0 4px;font-size:15px">Strava</h3>
      <p class="opt-note" id="strava-status" aria-live="polite"></p>
      <button id="strava-connect" type="button">Connect Strava</button>
      <button id="strava-finish" type="button" hidden>Finish this ride and send it</button>
      <button id="strava-earlier" type="button" hidden></button>
      <button id="strava-skip-earlier" type="button" hidden>Don't send the earlier riding</button>
      <ul id="strava-rides" style="list-style:none;margin:6px 0;padding:0;font-size:13px"></ul>
      <style>${setupCss('#trainer-menu')}</style>
      <button id="clips-on" type="button" aria-pressed="true"></button>
      <p class="opt-note" id="clips-note"></p>
      <ul id="clips-list" style="list-style:none;margin:6px 0;padding:0;font-size:13px"></ul>
      <details id="strava-own" style="margin:6px 0;font-size:13px"><summary>Set up Strava (once on each computer)</summary>
        ${setupMarkup('strava-menu')}
      </details>
      <button id="strava-off" type="button" hidden>Disconnect Strava on this computer</button>
    </div>`;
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
  // (hawk-hill/: on the bike at the Welcome Center, ready to ride over the bridge; the ride loads when it is asked for)
  // (asked for before the ride's few kilobytes are in, as on the start menu: it starts as soon as they are, hawk-hill/index.js)
  $('trainer-hawk').addEventListener('click', () => { if (globalThis.__hawkHill?.go) globalThis.__hawkHill.go(); else globalThis.__hawkHillWanted = true; });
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
  $('trainer-style').addEventListener('change', (e) => api.setStyle?.(e.target.value));
  $('trainer-easier').addEventListener('click', () => api.shift(-1));
  $('trainer-harder').addEventListener('click', () => api.shift(1));

  const strava = api.strava;
  if (strava) {
    $('strava').hidden = false;
    // (no Strava app known yet: the one-time setup opens in place of a dead end)
    $('strava-connect').addEventListener('click', async () => {
      const r = await strava.connect();
      if (r === false) { $('strava-own').open = true; menuSetup.focus(); }
      else if (r === 'ready') { $('strava-connect').textContent = 'Sign in to Strava now'; $('strava-connect').focus(); }
      else $('strava-connect').textContent = 'Connect Strava';
    });
    $('strava-off').addEventListener('click', () => strava.disconnect());
    $('strava-finish').addEventListener('click', () => { strava.finish(); refresh(); });
    $('strava-earlier').addEventListener('click', () => strava.sendEarlier());
    $('strava-skip-earlier').addEventListener('click', () => strava.skipEarlier());
    const menuSetup = wireSetup($('strava-own'), 'strava-menu', {
      save: (id, secret) => { strava.setCredentials(id, secret); menuSetup.say('Saved in this browser.'); strava.connect(); refresh(); },
    });
  }
  const STATUS = { waiting: 'waiting to send', sending: 'sending…', sent: 'on Strava', failed: 'not taken' };
  function refreshStrava(dist) {
    if (!strava) return;
    const v = strava.view();
    $('strava-status').textContent = v.message || (v.connected ? `Connected${v.athlete ? ' as ' + v.athlete : ''}. Each ride goes to Strava five minutes after you stop pedalling.` : 'Connect once on each computer. Rides wait here until then.');
    $('strava-connect').hidden = v.connected;
    $('strava-off').hidden = !v.connected;
    $('strava-finish').hidden = !v.current;
    const e = v.earlier, open = e && (e.status === 'waiting' || e.status === 'failed' || e.status === 'sending');
    $('strava-earlier').hidden = !open;
    $('strava-skip-earlier').hidden = !open || e.status === 'sending';
    if (open) {
      $('strava-earlier').disabled = !v.connected || e.status === 'sending';
      $('strava-earlier').textContent = e.status === 'sending' ? 'Sending the earlier riding…'
        : `Send ${dist(e.meters)} ridden before ${new Date(e.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} as one Strava entry` + (e.status === 'failed' ? ' (try again)' : '') + (v.connected ? '' : ' (connect first)');
    }
    const list = $('strava-rides');
    list.replaceChildren();
    const rows = v.rides.slice(0, 8);
    if (e?.status === 'sent') rows.push({ id: 'earlier', label: 'Earlier riding (one entry) · ' + dist(e.meters), status: 'sent', activityId: e.activityId });
    for (const r of rows) {
      const li = document.createElement('li');
      li.style.cssText = 'display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:3px 0';
      const text = document.createElement('span');
      text.textContent = `${r.label} · ${STATUS[r.status] ?? r.status}` + (r.error && r.status !== 'sent' ? ` (${r.error})` : '');
      li.append(text);
      const link = (label, fn, href) => {
        const b = document.createElement(href ? 'a' : 'button');
        b.textContent = label;
        if (href) { b.href = href; b.target = '_blank'; b.rel = 'noopener'; b.style.color = '#f2c230'; } else { b.type = 'button'; b.className = 'quiet'; b.addEventListener('click', fn); }
        li.append(b);
      };
      if (r.status === 'sent' && r.activityId) link('Open', null, 'https://www.strava.com/activities/' + encodeURIComponent(r.activityId));
      if (r.status === 'failed') link('Retry', () => strava.retry(r.id));
      if (r.id !== 'earlier') link('Save file', () => strava.download(r.id));
      list.append(li);
    }
  }

  if (strava) $('clips-on').addEventListener('click', () => api.change('clips', !api.settings.clips));
  function refreshClips() {
    if (!strava || document.getElementById('options')?.hidden) return;
    const clips = api.clips?.(), on = api.settings.clips, state = clips?.state();
    $('clips-on').setAttribute('aria-pressed', String(on));
    $('clips-on').textContent = 'Record clips of my rides: ' + (on ? 'on' : 'off');
    $('clips-note').textContent = state && !state.supported ? 'This browser cannot record MP4 clips. Chrome and Safari can.'
      : state?.slowed ? 'No more clips this time: recording slowed the game down.'
        : 'Clips of 30 seconds: race starts, finishes and the ride. Strava takes no video from other apps, so save or share them and add them to the ride in the Strava app.';
    const list = clips?.list() ?? [], share = list.length > 0 && clips.canShare();
    const rows = list.map((c) => [`${c.label} · ${c.mb} MB`, ['Save', () => clips.save(c.id)], share && ['Share', () => clips.share(c.id)], ['Delete', () => clips.remove(c.id)]]);
    if (rows.length > 1) rows.unshift([`${rows.length} clips`, ['Save all', () => clips.save()], share && ['Share all', () => clips.share()]]);
    $('clips-list').replaceChildren(...rows.map(([name, ...buttons]) => {
      const li = document.createElement('li');
      li.style.cssText = 'display:flex;gap:8px;align-items:center;margin:4px 0';
      const text = document.createElement('span');
      text.style.cssText = 'flex:1;min-width:0';
      text.textContent = name;
      li.append(text);
      for (const [label, fn] of buttons.filter(Boolean)) {
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = label;
        b.style.cssText = 'width:auto;flex:none';
        b.addEventListener('click', fn);
        li.append(b);
      }
      return li;
    }));
  }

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
    $('trainer-style').value = s.style ?? 'mixed';
    $('trainer-resist-now').textContent = s.resist === 'erg' ? `The trainer holds ${s.ergWatts} W.` : `Gear ${s.shift > 0 ? '+' : ''}${s.shift}: ${s.shift === 0 ? 'the street as it is' : s.shift > 0 ? s.shift + ' % steeper than the street' : -s.shift + ' % flatter than the street'}.`;
    const { ride, lifetime } = api.totals(), km = s.units === 'km';
    const dist = (m) => (km ? (m / 1000).toFixed(1) + ' km' : miles(m).toFixed(1) + ' mi');
    refreshStrava(dist);
    refreshClips();
    $('trainer-totals').textContent = `This ride ${dist(ride.meters)}, ${clock(ride.seconds)}, ${Math.round(kcal(ride))} kcal. All rides ${dist(lifetime.meters)}, ${clock(lifetime.seconds)}.`;
  }
  refresh();
  // (the menu is opened often: it reads the totals afresh each time)
  new MutationObserver(() => { if (!options.hidden) refresh(); }).observe(options, { attributes: true, attributeFilter: ['hidden'] });
  return { refresh, section };
}
