// How far does the full city get on a real iPad or iPhone? The first script of the city's page, only in the test build
// (make.mjs, README.md). It keeps the page silent, keeps nothing on the device, starts a ride by itself and writes a
// line every second into the app's own log (macos/Sources/PageBridge.swift, `trace`). A touch ends it: then the app
// shows its own game again.
//   probe=tour|race|still   the city drives itself, one race after the other, or only the menu
//   minutes=10  rest=20     how long; seconds in the menu before the ride
(() => {
  const options = new URLSearchParams(location.search), ride = options.get('probe');
  if (!ride) return;
  const minutes = Number(options.get('minutes') ?? 10), rest = Number(options.get('rest') ?? 20);
  const app = globalThis.webkit?.messageHandlers?.fogCity, lines = (globalThis.__probeLines = []);
  const at = () => +(performance.now() / 1000).toFixed(1);
  const send = (line) => {
    lines.push(line);
    try { app?.postMessage({ kind: 'trace', detail: JSON.stringify(line) }); } catch { /* no app: the lines stay in the page */ }
  };
  const step = (name, more = {}) => send({ t: at(), step: name, ...more });
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  const until = async (test, most = 600) => {
    for (const end = performance.now() + most * 1000; performance.now() < end; await wait(250)) {
      try { if (test()) return true; } catch { /* not yet */ }
    }
    return false;
  };
  step('open', { ride, page: location.pathname, query: location.search.slice(0, 160) });

  // Nothing of the test stays on the device: the player's saved game belongs to the same address.
  const kept = new Map();
  const storage = {
    getItem: (key) => kept.get(String(key)) ?? null,
    setItem: (key, value) => { kept.set(String(key), String(value)); },
    removeItem: (key) => { kept.delete(String(key)); },
    clear: () => kept.clear(),
    key: (n) => [...kept.keys()][n] ?? null,
    get length() { return kept.size; },
  };
  try { Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage }); } catch { /* said below */ }
  if (globalThis.localStorage !== storage) {
    // (without this the test does not start)
    step('stop', { why: 'the storage of the page cannot be replaced' });
    globalThis.stop?.();
    location.replace('../index.html');
    return;
  }

  // Silent, whatever the page plays (the game also opens with mute=1).
  const sound = globalThis.AudioNode?.prototype, connect = sound?.connect, quiet = new WeakMap(), routed = new WeakSet();
  if (connect) {
    sound.connect = function (to, ...more) {
      if (!(to instanceof AudioDestinationNode)) return connect.call(this, to, ...more);
      if (!quiet.has(to)) {
        const off = to.context.createGain();
        off.gain.value = 0;
        connect.call(off, to);
        quiet.set(to, off);
      }
      return connect.call(this, quiet.get(to), ...more.slice(0, 1));
    };
    const context = globalThis.AudioContext?.prototype, route = context?.createMediaElementSource;
    if (route) context.createMediaElementSource = function (player) { routed.add(player); return route.call(this, player); };
  }
  const player = globalThis.HTMLMediaElement?.prototype, play = player?.play;
  if (play) player.play = function () { if (!routed.has(this)) this.muted = true; return play.call(this); };
  if (globalThis.speechSynthesis) speechSynthesis.speak = () => {};

  // What came in: how many files, and the last one.
  let files = 0, lastFile = '';
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) { files++; lastFile = entry.name.split('/').pop().slice(0, 36); }
    }).observe({ type: 'resource', buffered: true });
  } catch { /* the count is optional */ }

  // The page's own steps: the classes of its body.
  let marks = '';
  const look = () => {
    const now = document.body?.className ?? '';
    if (now !== marks) step('page', { is: (marks = now).slice(0, 120), files });
  };
  addEventListener('DOMContentLoaded', () => {
    look();
    new MutationObserver(look).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    document.addEventListener('webglcontextlost', () => step('graphics lost'), true);
  });
  addEventListener('error', (event) => step('error', { what: String(event.message ?? '').slice(0, 160) }), true);

  // A line every second.
  let frames = 0, worst = 0, last = 0, since = performance.now(), ending = false;
  const frame = (now) => {
    if (last) { frames++; worst = Math.max(worst, now - last); }
    last = now;
    if (!ending) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  const timer = setInterval(() => {
    const now = performance.now(), line = { t: at(), fps: Math.round(frames * 1000 / (now - since)), worst: Math.round(worst), files };
    frames = 0; worst = 0; since = now;
    try {
      const info = globalThis.__waterfront?.info?.();
      if (info) {
        const { car, cityLoad: load, memory, race } = info;
        Object.assign(line, {
          mode: info.mode, x: Math.round(car.x), z: Math.round(car.z), mph: Math.round(car.speed * 2.237),
          draws: info.draws, tri: Math.round(info.triangles / 1000), shapes: memory?.geometries, pictures: memory?.textures,
          tiles: load?.drawn?.length, far: load?.far?.loaded, whole: Boolean(load?.settled), race: race?.phase, place: race?.place,
        });
      } else line.last = lastFile;
      const air = globalThis.__airPerf?.info?.();
      if (air) Object.assign(line, { level: air.level, ratio: air.pixelRatio });
      line.ask = Math.round(performance.now() - now);
    } catch (problem) { line.ask = String(problem?.message ?? problem).slice(0, 60); }
    send(line);
  }, 1000);

  const click = (id) => document.getElementById(id)?.click();
  const mode = () => globalThis.__waterfront?.info?.().mode;
  async function race() {
    globalThis.__waterfront.raceTest({ autopilot: { race: true } });
    const started = await until(() => {
      const button = document.getElementById('race-start');
      if (!button || button.hidden || button.disabled) return false;
      button.click();
      const course = [...document.querySelectorAll('#race-courses button')].find((row) => row.textContent.includes('Marina Boulevard'));
      course?.click();
      return Boolean(course);
    }, 60);
    step(started ? 'race' : 'no race');
    await until(() => globalThis.__waterfront.info().race.phase === 'racing', 60);
    await until(() => globalThis.__waterfront.info().race.phase !== 'racing', 300);
    step('race over', { place: globalThis.__waterfront.info().race.place });
    await wait(12000);
  }
  async function drive() {
    // (the app holds the display on while the page says that it drives itself: PageBridge.activity)
    await until(() => globalThis.__waterfrontStatus, 600);
    const status = globalThis.__waterfrontStatus;
    globalThis.__waterfrontStatus = () => ({ ...status(), mode: 'tour' });
    const ready = await until(() => document.body.classList.contains('city-ready') && document.getElementById('tour')?.disabled === false, 600);
    step(ready ? 'ready' : 'not ready', { load: globalThis.__fcLoad?.info?.().playable });
    if (globalThis.__fcCurtain) await until(() => document.body.classList.contains('city-shown'), 90);
    await wait(rest * 1000);
    step('go');
    if (ride === 'still') return;
    click(ride === 'race' ? 'drive' : 'tour');
    await until(() => mode() && mode() !== 'intro', 60);
    while (ride === 'race' && !ending) await race();
  }
  function end(why) {
    if (ending) return;
    ending = true;
    clearInterval(timer);
    step('end', { why });
  }
  drive().catch((problem) => step('error', { what: String(problem?.message ?? problem).slice(0, 160) }));
  setTimeout(() => end('time'), minutes * 60000);
  // The person's own touch: the app's own game again.
  addEventListener('pointerdown', (event) => { if (event.isTrusted) { end('touch'); location.replace('../index.html'); } }, true);
})();
