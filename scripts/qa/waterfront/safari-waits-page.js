// The first script of the page in the study safari-waits.mjs (issue 909). How long does the page wait in each call for the graphics, what had
// it sent since the last answer, and when does it answer nobody? `__study` is read from outside. (Safari gives up after 15 s.)
(() => {
  const now = performance.now.bind(performance), LONG_MS = 1000;
  const study = (globalThis.__study = { long: [], by: {}, gaps: [], told: [], bitmaps: [0, 0, 0], numbered: [0, 0], refused: 0, sent: null, open: 0, worker: { asked: 0, done: 0, most: 0, still: [] } });
  // Where Safari's driver finds no Safari (GitHub's Intel Macs) the page asks for each script itself, by a POST that stays open until there is one.
  const HANDS = false; // (the driver writes it here)
  const SHOT = false; // (the driver writes true into it for one picture of the game, 22 s after the photo: the smoothing of edges with 2 samples exists only on a real chip)
  if (HANDS) {
    Object.defineProperty(navigator, 'webdriver', { get: () => true }); // (as with the driver: the start at the Ferry Building, and the marks of the start stay)
    const send = window.fetch.bind(window), box = { said: null };
    const turn = () => send('/__study', { method: 'POST', body: JSON.stringify(box.said) }).then((r) => r.json()).then(({ id, script }) => {
      box.said = { id }; try { box.said.value = new Function(script)() ?? null; } catch (error) { box.said.error = String(error); }
    }).catch(() => { box.said = null; return new Promise((done) => setTimeout(done, 500)); }).then(turn);
    turn();
  }
  // The game changes its finishing picture by itself when the computer is slow or quick (air-perf/governor.js): 39 s after the photo a slow one loses the
  // smoothing of edges and the shade in corners. When exactly, and what comes after it? PART says which part of that change is made: whole (as the game does
  // it), noedges (all but the smoothing), onlyedges (the smoothing alone), none (neither), up (what a quick computer gets, at the same moment), upnoedges.
  const PART = 'whole'; // (the driver writes it here)
  // LEVEL: the quality that the game's own watch has kept from an earlier visit (Chrome names the chip, so a Mac with a Pro chip starts at High there: Medium makes it the same game as Safari's).
  const LEVEL = ''; // (the driver writes it here)
  if (LEVEL) try { localStorage.setItem('fogcity.quality.auto', LEVEL); } catch { /* (nothing is kept) */ }
  // fog: 20 s after the photo the player picks fog. The street gets wet, and its mirror draws the city into a picture with another kind of depth (wet-pavement/).
  if (PART === 'fog') { const picks = setInterval(() => {
    const list = document.getElementById('weather');
    if (!study.shown || now() - study.shown < 20000 || !list || list.disabled) return;
    clearInterval(picks); study.told.push(['look', Math.round(now()), `the player picks fog in place of ${list.value}`]);
    list.value = 'fog'; list.dispatchEvent(new Event('change'));
  }, 500); }
  let look;
  Object.defineProperty(globalThis, '__look', { configurable: true, enumerable: true, get: () => look, set(api) {
    look = api; const own = api?.setLevel;
    if (typeof own !== 'function') return;
    api.setLevel = (next) => {
      const was = structuredClone(api.settings), to = typeof next === 'string' ? next : structuredClone(next), from = Math.round(now());
      if (typeof to === 'object') {
        if (PART === 'noedges' || PART === 'none') to.msaa = was.msaa;
        if (PART === 'onlyedges' || PART === 'none') { to.ao = was.ao; to.anisotropy = was.anisotropy; }
        if (PART.startsWith('up')) { to.msaa = PART === 'up' ? 4 : was.msaa; to.ao = { ...was.ao, on: true, samples: 12 }; to.anisotropy = 16; }
      }
      own(to);
      const is = api.settings, shade = (it) => (it.ao.on ? it.ao.samples : 0);
      study.told.push(['look', from, `smoothing ${was.msaa} to ${is.msaa}, shade ${shade(was)} to ${shade(is)}`]);
    };
  } });
  const NAMES = { 0x8B80: 'DELETE_STATUS', 0x8B81: 'COMPILE_STATUS', 0x8B82: 'LINK_STATUS', 0x8B83: 'VALIDATE_STATUS', 0x8B86: 'ACTIVE_UNIFORMS', 0x8B89: 'ACTIVE_ATTRIBUTES', 0x8A36: 'ACTIVE_UNIFORM_BLOCKS', 0x91B1: 'COMPLETION_STATUS', 0x9114: 'SYNC_STATUS' };
  // What the page has sent since the graphics last answered a question, and the programs that nobody has been told to be ready.
  const none = () => ({ links: 0, draws: 0, fresh: 0, again: 0, pics: 0, MB: 0, mips: 0, bufMB: 0, since: Math.round(now()) });
  const open = new Set(), drawn = new WeakSet();
  let sent = none(), program = null;
  // Metal makes a program once for each kind of picture that is drawn into: its samples, its colors, its depth. `again` counts the programs that had been
  // drawn before and now meet another kind; study.kinds is the list of those moments: [from, to, how many programs, the kind].
  const formats = new WeakMap(), parts = new WeakMap(), met = new WeakMap(), bound = new Map();
  let into = null, unit = 0, kind = 'the screen', stale = false;
  study.kinds = [];
  const hex = (n) => (n ?? 0).toString(16), spot = (target) => unit * 65536 + (target >= 0x8515 && target <= 0x851A ? 0x8513 : target);
  const is = (thing, format) => { if (thing) { formats.set(thing, format); stale = true; } };
  const part = (slot, thing) => { if (!into) return; let its = parts.get(into); if (!its) parts.set(into, its = new Map()); if (thing) its.set(slot, thing); else its.delete(slot); stale = true; };
  const FOLLOWS = {
    bindFramebuffer: (a) => { if (a[0] !== 0x8CA8 && into !== a[1]) { into = a[1]; stale = true; } },
    bindRenderbuffer: (a) => { bound.set('buffer', a[1]); },
    renderbufferStorage: (a) => is(bound.get('buffer'), hex(a[1])),
    renderbufferStorageMultisample: (a) => is(bound.get('buffer'), `${hex(a[2])} x${a[1]}`),
    activeTexture: (a) => { unit = a[0]; },
    bindTexture: (a) => { bound.set(spot(a[0]), a[1]); },
    texStorage2D: (a) => is(bound.get(spot(a[0])), hex(a[2])),
    texStorage3D: (a) => is(bound.get(spot(a[0])), hex(a[2])),
    texImage2D: (a) => { if (!a[1]) is(bound.get(spot(a[0])), hex(a[2])); },
    framebufferRenderbuffer: (a) => part(a[1], a[3]),
    framebufferTexture2D: (a) => part(a[1], a[3]),
    framebufferTextureLayer: (a) => part(a[1], a[2]),
  };
  const PARTS = { 0x8D00: 'depth', 0x821A: 'depth and stencil', 0x8D20: 'stencil' };
  const meets = (at) => {
    if (stale) { stale = false; kind = into ? [...(parts.get(into) ?? [])].map(([slot, thing]) => `${PARTS[slot] ?? 'color'} ${formats.get(thing) ?? '?'}`).sort().join(', ') || 'a picture without parts' : 'the screen'; }
    let kinds = met.get(program); if (!kinds) met.set(program, kinds = new Set());
    if (kinds.has(kind)) return;
    kinds.add(kind);
    if (kinds.size === 1) return;
    sent.again++;
    const last = study.kinds.findLast((row) => row[3] === kind);
    if (last && at - last[1] < 500) { last[1] = Math.round(at); last[2]++; } else if (study.kinds.length < 300) study.kinds.push([Math.round(at), Math.round(at), 1, kind]);
  };
  const ASKS = /^(getProgram(Parameter|InfoLog)|getShader(Parameter|InfoLog)|getActive|getError|getSyncParameter|getBufferSub|getQueryParameter|check|read|clientWait|finish)/;
  const pixels = (name, a) => {
    if (name === 'texImage2D') return a.length >= 9 ? (a[8] ? a[3] * a[4] : 0) : (a[5]?.width || 0) * (a[5]?.height || 0);
    if (name === 'texSubImage2D') return a.length >= 9 ? a[4] * a[5] : (a[6]?.width || 0) * (a[6]?.height || 0);
    return name === 'texImage3D' ? (a[9] ? a[3] * a[4] * a[5] : 0) : a[5] * a[6] * a[7];
  };
  // At the end of the visit: did the browser refuse one of the programs? (The game never asks.)
  const made = [], { getProgramParameter: askOf, getProgramInfoLog: whyOf, isProgram: isOne } = globalThis.WebGL2RenderingContext?.prototype ?? {};
  Object.defineProperty(study, 'check', { value() {
    study.checked = 0; study.refused = 0;
    for (const [one, that] of made) {
      const gl = one.deref(), p = that.deref();
      if (!gl || !p || gl.isContextLost() || !isOne.call(gl, p)) continue;
      study.checked++;
      if (askOf.call(gl, p, 0x8B82) === false) { study.refused++; study.why ??= String(whyOf.call(gl, p)).slice(0, 400); }
    }
    return study;
  } });
  const where = () => {
    let photo = null, mark = null;
    try { photo = JSON.stringify(globalThis.__fcCurtain.info()).slice(0, 260); } catch { /* (no photo now) */ }
    try { mark = globalThis.__fcLoad.info().detail.marks.at(-1)?.[0]; } catch { /* (not begun) */ }
    return { mark, photo };
  };
  const note = (name, from, ms, before) => {
    const row = (study.by[name] ??= { n: 0, ms: 0, most: 0 });
    row.n++; row.ms += ms; row.most = Math.max(row.most, ms);
    if (ms >= LONG_MS && study.long.length < 120) study.long.push([name, Math.round(from), Math.round(ms), before, where()]);
  };
  const gl = globalThis.WebGL2RenderingContext?.prototype;
  // A new player's machine has none of the game's graphics programs ready. This visit's number goes into the text of each program, in a line that
  // never does anything, so the machine has never seen it: nothing has to be deleted there, and "Try again" in the same visit finds its programs.
  const NUMBER = 0; // (the driver writes the number here; 0 = the texts as they are)
  if (gl && NUMBER) {
    const kinds = new WeakMap(), create = gl.createShader, source = gl.shaderSource, MAIN = /\bvoid\s+main\s*\(\s*(?:void)?\s*\)\s*\{/g;
    gl.createShader = function (kind) { const shader = create.call(this, kind); if (shader) kinds.set(shader, kind); return shader; };
    gl.shaderSource = function (shader, text) {
      const line = kinds.get(shader) === 0x8B30 ? ` if (gl_FragCoord.x < -${NUMBER}.5) return;` : /^\s*#version 300 es/.test(text) ? ` if (gl_VertexID < -${NUMBER}) return;` : '';
      const its = line ? text.replace(MAIN, (main) => main + line) : text;
      study.numbered[its === text ? 1 : 0]++;
      return source.call(this, shader, its);
    };
  }
  for (const name of gl ? Object.getOwnPropertyNames(gl) : []) {
    const call = Object.getOwnPropertyDescriptor(gl, name)?.value;
    if (typeof call !== 'function' || name === 'constructor') continue;
    const asks = ASKS.test(name), draws = /^draw(Arrays|Elements|Range)/.test(name), tex = /^tex(Sub)?Image/.test(name), about = /^get(Program|Shader|Sync|Query)Parameter$/.test(name);
    const follows = FOLLOWS[name], link = name === 'linkProgram', use = name === 'useProgram', mips = name === 'generateMipmap', buffer = /^buffer(Sub)?Data$/.test(name);
    gl[name] = function () {
      const from = now(), answer = call.apply(this, arguments), ms = now() - from;
      let fresh = false;
      follows?.(arguments);
      if (draws) { sent.draws++; if (program && !drawn.has(program)) { drawn.add(program); sent.fresh++; fresh = true; } if (program) meets(from); }
      else if (use) program = arguments[0];
      else if (tex) { const px = pixels(name, arguments); if (px) { sent.pics++; sent.MB += px * 4 / 1e6; } }
      else if (buffer) sent.bufMB += (arguments[name === 'bufferData' ? 1 : 2]?.byteLength || 0) / 1e6;
      else if (mips) sent.mips++;
      else if (link) { sent.links++; open.add(arguments[0]); made.push([new WeakRef(this), new WeakRef(arguments[0])]); }
      if (ms >= 8) note(about ? `${name} ${NAMES[arguments[1]] ?? arguments[1]}` : fresh ? `${name}, the program's first draw` : tex ? `${name} ${(pixels(name, arguments) * 4 / 1e6).toFixed(1)} MB` : name, from, ms,
        ms >= LONG_MS ? { ...sent, MB: Math.round(sent.MB), bufMB: Math.round(sent.bufMB), open: open.size } : null);
      if (asks) {
        if (about && open.size && (arguments[1] === 0x8B82 || (arguments[1] === 0x91B1 && answer))) open.delete(arguments[0]);
        sent = none();
      }
      return answer;
    };
  }
  const time = (kind, tag, which) => {
    const own = globalThis[kind]?.prototype;
    for (const name of own ? Object.getOwnPropertyNames(own) : []) {
      const call = Object.getOwnPropertyDescriptor(own, name)?.value;
      if (typeof call !== 'function' || !which.test(name)) continue;
      own[name] = function () { const from = now(), answer = call.apply(this, arguments), ms = now() - from; if (ms >= 8) note(tag + name, from, ms, ms >= LONG_MS ? { ...sent, open: open.size } : null); return answer; };
    }
  };
  for (const kind of ['CanvasRenderingContext2D', 'OffscreenCanvasRenderingContext2D']) time(kind, '2d.', /^(getImageData|putImageData|drawImage)$/);
  time('HTMLCanvasElement', 'canvas.', /^(getContext|toDataURL)$/);
  // (pictures opened by the page itself)
  const openPicture = globalThis.createImageBitmap;
  if (openPicture) globalThis.createImageBitmap = function (...all) {
    const from = now(), answer = openPicture.apply(this, all);
    study.bitmaps[0]++;
    answer.then(() => { const ms = now() - from; study.bitmaps[1]++; study.bitmaps[2] = Math.max(study.bitmaps[2], Math.round(ms)); if (ms >= 3000) note('createImageBitmap, until its answer', from, ms, null); }, () => { study.bitmaps[1]++; });
    return answer;
  };
  // A worker has a line of its own to the graphics process, with the same 15 s. The game makes its workers from texts: a part of ours goes in front.
  const inWorker = () => {
    const now = performance.now.bind(performance), door = new BroadcastChannel('__study'), sum = { asked: 0, done: 0, most: 0 }, openPicture = self.createImageBitmap;
    let last = now(), told = '';
    if (openPicture) self.createImageBitmap = (...all) => {
      const from = now(), answer = openPicture(...all), done = () => { sum.done++; sum.most = Math.max(sum.most, Math.round(now() - from)); };
      sum.asked++; answer.then(done, done); return answer;
    };
    setInterval(() => {
      const t = now(), still = t - last >= 1000 ? [Math.round(performance.timeOrigin + last), Math.round(t - last)] : null, text = JSON.stringify(sum); last = t;
      if (still || (text !== told && sum.asked === sum.done)) { told = text; door.postMessage({ ...sum, still }); }
    }, 50);
  };
  const texts = new Map(), toUrl = URL.createObjectURL.bind(URL), OwnWorker = globalThis.Worker;
  if (OwnWorker && globalThis.BroadcastChannel) {
    URL.createObjectURL = (thing) => { const url = toUrl(thing); if (/javascript/.test(thing?.type ?? '')) texts.set(url, thing); return url; };
    globalThis.Worker = function (url, options) { const text = texts.get(String(url)); return new OwnWorker(text ? toUrl(new Blob([`(${inWorker})();\n`, text], { type: 'text/javascript' })) : url, options); };
    globalThis.Worker.prototype = OwnWorker.prototype;
    new BroadcastChannel('__study').onmessage = ({ data: { still, ...sum } }) => { Object.assign(study.worker, sum); if (still && study.worker.still.length < 40) study.worker.still.push([Math.round(still[0] - performance.timeOrigin), still[1]]); };
  }
  let last = now();
  // How many pictures a second, in pieces of five seconds: [the second of the page, pictures a second].
  const next = globalThis.requestAnimationFrame?.bind(globalThis); let beats = 0, from5 = now(), shownAt = from5; study.pace = []; study.still = [];
  const beat = () => { beats++; const t = now(); if (t - shownAt >= 500 && study.still.length < 300) study.still.push([Math.round(shownAt), Math.round(t - shownAt)]); shownAt = t; if (t - from5 >= 5000) { study.pace.push([Math.round(t / 1000), Math.round(beats * 10000 / (t - from5)) / 10]); beats = 0; from5 = t; } next(beat); };
  next?.(beat);
  // (Right after a frame of the game, in the same turn: later its canvas is empty. The first frame that shows something is taken.)
  const shoot = () => {
    const own = globalThis.requestAnimationFrame; let tries = 0;
    globalThis.requestAnimationFrame = (run) => own.call(globalThis, (t) => {
      run(t);
      if (globalThis.__shot || tries++ > 60) { globalThis.requestAnimationFrame = own; return; }
      const from = document.querySelector('#world canvas'), to = document.createElement('canvas'); if (!from) return;
      to.width = from.width; to.height = from.height;
      const c = to.getContext('2d', { willReadFrequently: true }); c.drawImage(from, 0, 0);
      if (c.getImageData(from.width >> 1, from.height >> 1, 8, 8).data.some((v, k) => k % 4 < 3 && v)) globalThis.__shot = `${to.width}x${to.height} ${to.toDataURL('image/png').split(',')[1]}`;
    });
  };
  let shooting = !SHOT;
  setInterval(() => { const t = now(); if (!shooting && study.shown && t - study.shown > 22000) { shooting = true; shoot(); } if (!study.shown && document.body?.classList.contains('city-shown')) study.shown = Math.round(t); if (t - last >= LONG_MS && study.gaps.length < 200) study.gaps.push([Math.round(last), Math.round(t - last)]); last = t; study.sent = sent; study.open = open.size; }, 50);
  for (const kind of ['webglcontextlost', 'webglcontextrestored', 'contextlost']) addEventListener(kind, (event) => study.told.push([kind, Math.round(now()), event.target?.parentElement?.id || event.target?.id || '', event.statusMessage || '', where().mark]), true);
  addEventListener('error', (event) => { if (study.told.length < 40) study.told.push(['error', Math.round(now()), String(event.message).slice(0, 120)]); });
})();
