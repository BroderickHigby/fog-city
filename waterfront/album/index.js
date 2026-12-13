// The postcard album and photo mode (sticky plan S2, "see everything").
//
// - The album: a page for each part of the city, up to six postcard frames on each (the postcard cameras of
//   menu-postcards/postcards.json: the loading stills and the menu pan show the same views). An empty frame
//   shows a grey outline of the view, its district and a hint (when, how, how far and which way), and
//   "Guide me" puts a small compass at the top of the screen. A "My photos" page keeps the last photos.
// - Photo mode (P, or the Photo button): a free camera a short way round the player, the HUD hidden, a
//   few filters (F), a framing guide that turns gold when a postcard's subject is framed from its place,
//   and the shutter (Space or Enter). The photo goes into the album; Download saves it as a file.
// - A postcard is collected when the player reaches its place and takes a photo there (rules.mjs).
//   Each new postcard books $25 on the shift meter, each full page $100 (once each).
// - Stored locally: the record in localStorage, the photos in IndexedDB (store.mjs). No server.
//
// Hook (waterfront/main.js, once, at the end of start()):
//   attachAlbum({ $, renderer, scene, camera, meter, ground, menu, get: () => ({ mode, car, walker, flight, weather, weatherLabel }) })
// Others call globalThis.__album.open() (the sticky loop's "Explore" choice) and __album.photo().
import * as T from 'three';
import postcards from '../menu-postcards/postcards.json' with { type: 'json' };
import { playableViews, albumPages, progress, matchShot, framable, judge, hint, REWARD, rewardId, pageRewardId, AIR } from './rules.mjs';
import { createAlbumStore, indexedBlobs } from './store.mjs';
import { startCam, stepCam, forwardOf, eyeOf, RANGE, FILTERS, applyFilter, caption, fileName } from './photo.mjs';

// The outline pictures by file name. A URL built from a variable is invisible to the build, which then
// leaves the pictures out of the release, so the build is shown every outline here.
const OUTLINE_URLS = import.meta.env
  ? import.meta.glob('./outlines/*.webp', { eager: true, query: '?url', import: 'default' })
  : {};

const ALL_VIEWS = postcards.views;
const SAVE_W = 1600, ALBUM_W = 720;
/** The note after a photo goes by itself after this long (ms): a plain photo, a collected postcard. */
export const RESULT_MS = Object.freeze({ photo: 3500, postcard: 6000 });

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'dataset') Object.assign(n.dataset, v);
    else if (k.startsWith('aria-') || k === 'role') n.setAttribute(k, v);
    else n[k] = v;
  }
  n.append(...kids.filter(k => k != null));
  return n;
}
const CAMERA_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h3l2-2h6l2 2h3v12H4z"/><circle cx="12" cy="13" r="3.6"/></svg>';

export function attachAlbum({ $, renderer, scene, camera, meter, ground, menu, get, params = new URLSearchParams(location.search) }) {
  const VIEWS = playableViews(ALL_VIEWS, params);
  const PAGES = albumPages(VIEWS);
  const BY_ID = new Map(VIEWS.map(v => [v.id, v]));
  let storage = null;
  try { storage = localStorage; } catch { storage = null; }
  const store = createAlbumStore({ storage, blobs: indexedBlobs() });
  // Old saves already received bonuses for full pages. Newly complete street
  // pages can now claim theirs even if only the aerial frames were missing.
  const foundOnLoad = store.found();
  for (const old of progress(albumPages(ALL_VIEWS), foundOnLoad).pages) {
    if (old.done) store.claimPage(old.id);
  }
  function payPages(pages) {
    let cents = 0;
    for (const p of pages) if (p.done && store.claimPage(p.id)) {
      meter?.adjust(pageRewardId(p.id), REWARD.page);
      cents += REWARD.page;
    }
    return cents;
  }
  payPages(progress(PAGES, foundOnLoad).pages);
  const link = el('link', { rel: 'stylesheet', href: new URL('./album.css', import.meta.url).href });
  document.head.append(link);

  // ------------------------------------------------------------------ the player and the camera
  function player() {
    const g = get();
    if (g.mode === 'flight' && g.flight) return { at: [g.flight.x, g.flight.y, g.flight.z], air: true };
    const p = g.walker ?? g.car;
    if (!p) return null;
    const y = Number.isFinite(p.y) ? p.y : ground(p.x, p.z);
    return { at: [p.x, y + (g.walker ? 1.6 : 1.3), p.z], air: false };
  }
  const playing = () => { const m = get().mode; return m && m !== 'intro'; };

  // ------------------------------------------------------------------ photo mode
  let photo = null; // { cam, anchor, air, filter, grid, held:Set, fov0, last, result }
  let ui = null;
  const scratch = new T.PerspectiveCamera();
  const lookAt = new T.Vector3(), tmp = new T.Vector3();
  const priorBeforeRender = scene.onBeforeRender;
  scene.onBeforeRender = function (r, s, cam, target) {
    if (photo && cam === camera) poseCamera(camera);
    return priorBeforeRender.call(this, r, s, cam, target);
  };
  function anchorNow() {
    const p = player();
    if (p && photo) { photo.anchor = p.at; photo.air = p.air; }
    return photo?.anchor;
  }
  function poseCamera(c) {
    const a = anchorNow(), e = eyeOf(photo.cam, a), f = forwardOf(photo.cam);
    c.position.set(e[0], e[1], e[2]);
    c.up.set(0, 1, 0);
    c.lookAt(lookAt.set(e[0] + f[0], e[1] + f[1], e[2] + f[2]));
    if (c.fov !== photo.cam.fov) { c.fov = photo.cam.fov; c.updateProjectionMatrix(); }
    c.updateMatrixWorld();
  }
  function shotNow() {
    const a = photo.anchor, eye = eyeOf(photo.cam, a), g = get();
    const floor = ground(eye[0], eye[2]);
    return { eye, forward: forwardOf(photo.cam), fov: photo.cam.fov, aspect: innerWidth / innerHeight, weather: g.weather,
      height: Number.isFinite(floor) ? eye[1] - floor : 0 };
  }

  function buildPhotoUi() {
    const frame = el('div', { className: 'frame' }, el('i'), el('i'), el('i'), el('i'));
    const guide = el('div', { className: 'guide', role: 'status', 'aria-live': 'polite' });
    const pointer = el('div', { className: 'pointer', hidden: true });
    const filterBtn = el('button', { type: 'button', textContent: 'Filter: Natural', title: 'Change the filter (F)' });
    const gridBtn = el('button', { type: 'button', textContent: 'Grid', title: 'Framing grid (G)', 'aria-pressed': 'true' });
    const shutter = el('button', { type: 'button', className: 'shutter', textContent: 'SNAP', 'aria-label': 'Take the photo (Space)' });
    const albumBtn = el('button', { type: 'button', textContent: 'Album' });
    const done = el('button', { type: 'button', textContent: 'Done · P', title: 'Leave photo mode (P or Esc)' });
    filterBtn.onclick = () => cycleFilter(1);
    gridBtn.onclick = () => setGrid(!photo.grid);
    shutter.onclick = () => shoot();
    albumBtn.onclick = () => { leavePhoto(); open(); };
    done.onclick = () => leavePhoto();
    const pad = el('div', { className: 'pad', 'aria-label': 'Move the camera' });
    for (const [label, key] of [['↑', 'w'], ['Up', 'e'], ['', ''], ['←', 'a'], ['↓', 's'], ['→', 'd'], ['', ''], ['Down', 'q'], ['', '']]) {
      if (!key) { pad.append(el('span')); continue; }
      const b = el('button', { type: 'button', textContent: label, 'aria-label': 'Camera ' + key });
      const on = (v) => (e) => { e.preventDefault(); if (photo) v ? photo.held.add(key) : photo.held.delete(key); };
      b.onpointerdown = on(true); b.onpointerup = b.onpointerleave = b.onpointercancel = on(false);
      pad.append(b);
    }
    const keys = el('div', { className: 'photo-keys' });
    keys.innerHTML = '<kbd>WASD</kbd> move · <kbd>Q</kbd><kbd>E</kbd> down, up · drag or <kbd>←↑↓→</kbd> look<br>' +
      'wheel or <kbd>+</kbd><kbd>−</kbd> zoom · <kbd>F</kbd> filter · <kbd>G</kbd> grid · <kbd>Space</kbd> photo · <kbd>P</kbd> done';
    const root = el('div', { id: 'album-photo', 'aria-label': 'Photo mode' },
      el('div', { className: 'grid' }), frame, el('div', { className: 'cross' }), pointer, guide, keys, pad,
      el('div', { className: 'bar' }, filterBtn, gridBtn, shutter, albumBtn, done), el('div', { className: 'flash' }));
    return { root, guide, pointer, filterBtn, gridBtn, shutter, grid: root.querySelector('.grid'), flash: root.querySelector('.flash') };
  }

  function canPhoto() {
    if (!playing()) return 'Start the game to take photos';
    return player() ? null : 'No camera here';
  }
  function enterPhoto() {
    if (photo) return true;
    const why = canPhoto();
    if (why) { toast(why); return false; }
    closeAlbum(true);
    if (!$('options').hidden) menu(false);
    dispatchEvent(new Event('blur')); // the game lets go of every held key
    const p = player();
    const eye = [camera.position.x, camera.position.y, camera.position.z];
    camera.getWorldDirection(tmp);
    photo = { cam: startCam(eye, [tmp.x, tmp.y, tmp.z], p.at, Math.min(60, camera.fov)), anchor: p.at, air: p.air, filter: 0, grid: true,
      held: new Set(), fov0: camera.fov, last: performance.now(), drag: null, result: null, nextGuide: 0 };
    ui ??= buildPhotoUi();
    ui.root.querySelector('.result')?.remove();
    document.body.append(ui.root);
    document.body.classList.add('album-photo');
    setFilter(0); setGrid(true);
    renderer.domElement.addEventListener('pointerdown', dragStart);
    renderer.domElement.addEventListener('wheel', wheel, { passive: false });
    requestAnimationFrame(photoFrame);
    // (the shutter has the focus: Space or Enter takes the photo however photo mode was opened)
    ui.shutter.focus({ preventScroll: true });
    return true;
  }
  function leavePhoto() {
    if (!photo) return;
    renderer.domElement.style.filter = '';
    renderer.domElement.removeEventListener('pointerdown', dragStart);
    renderer.domElement.removeEventListener('wheel', wheel);
    camera.fov = photo.fov0; camera.updateProjectionMatrix();
    photo = null;
    ui.root.remove();
    document.body.classList.remove('album-photo');
    $('world').focus?.({ preventScroll: true });
  }
  function setFilter(i) {
    photo.filter = (i + FILTERS.length) % FILTERS.length;
    const f = FILTERS[photo.filter];
    renderer.domElement.style.filter = f.css === 'none' ? '' : f.css;
    ui.filterBtn.textContent = 'Filter: ' + f.label;
  }
  const cycleFilter = (d) => setFilter(photo.filter + d);
  function setGrid(on) { photo.grid = on; ui.grid.hidden = !on; ui.gridBtn.setAttribute('aria-pressed', String(on)); }
  function dragStart(e) {
    if (!photo || e.button > 0) return;
    photo.drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    const move = (m) => {
      if (!photo?.drag || m.pointerId !== photo.drag.id) return;
      const k = (photo.cam.fov / 60) * 0.0042;
      photo.cam = { ...photo.cam, yaw: photo.cam.yaw + (m.clientX - photo.drag.x) * k, pitch: Math.max(-1.45, Math.min(1.45, photo.cam.pitch - (m.clientY - photo.drag.y) * k)) };
      photo.drag.x = m.clientX; photo.drag.y = m.clientY;
    };
    const up = () => { if (photo) photo.drag = null; removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  }
  function wheel(e) { if (!photo) return; e.preventDefault(); photo.cam = stepCam(photo.cam, { zoom: -e.deltaY * 0.02 }, 0, photo.anchor, Infinity); }

  function photoFrame(ms) {
    if (!photo) return;
    const dt = Math.min(0.1, Math.max(0, (ms - photo.last) / 1000));
    photo.last = ms;
    const h = photo.held, k = (a, b) => Number(h.has(a)) - Number(h.has(b));
    const look = 1.2 * dt * (photo.cam.fov / 60);
    anchorNow();
    photo.cam = stepCam(photo.cam, { forward: k('w', 's'), right: k('d', 'a'), up: k('e', 'q'), turn: k('arrowright', 'arrowleft') * look,
      tilt: k('arrowup', 'arrowdown') * look, zoom: (k('+', '-') + k('=', '_')) * 30 * dt },
    dt, photo.anchor, photo.air ? RANGE.air : RANGE.ground, (x, z) => ground(x, z), h.has('shift') ? 14 : 6);
    if (ms >= photo.nextGuide) { photo.nextGuide = ms + 150; updateGuide(); }
    requestAnimationFrame(photoFrame);
  }
  function updateGuide() {
    const shot = shotNow();
    const near = framable(VIEWS, shot);
    const best = near[0];
    ui.root.classList.toggle('match', Boolean(best?.inFrame));
    ui.pointer.hidden = true;
    if (!best) {
      const target = guideId && BY_ID.get(guideId);
      // (no postcard spot here: nothing to say; any photo is kept all the same)
      ui.guide.textContent = target ? 'Postcard "' + placeOf(target) + '": ' + hint(target, photo.anchor) : '';
      ui.guide.hidden = !target;
      return;
    }
    ui.guide.hidden = false;
    const v = BY_ID.get(best.id), owned = store.has(best.id);
    if (best.inFrame) { ui.guide.textContent = v.name + (owned ? ' · in your album already. Take a new one?' : ' · in frame. Take the photo!'); return; }
    ui.guide.textContent = 'Turn to frame ' + v.name + (owned ? ' (in your album)' : '');
    // the pointer at the screen edge, toward the subject
    poseCamera(scratch); scratch.aspect = innerWidth / innerHeight; scratch.updateProjectionMatrix();
    const p = tmp.set(...v.target).project(scratch);
    let x = p.x, y = p.y;
    if (p.z > 1) { x = -x; y = -y; }
    const m = Math.max(Math.abs(x), Math.abs(y)) || 1, s = m > 0.85 ? 0.85 / m : 1;
    x *= s; y *= s;
    ui.pointer.hidden = false;
    ui.pointer.style.left = ((x + 1) / 2) * 100 + '%';
    ui.pointer.style.top = ((1 - y) / 2) * 100 + '%';
    ui.pointer.style.transform = 'rotate(' + Math.atan2(-y, x) + 'rad)';
  }

  /** Take the photo: render this frame, keep the picture, collect the postcards it shows. */
  async function shoot() {
    if (!photo) return null;
    poseCamera(camera);
    renderer.render(scene, camera);
    const src = renderer.domElement, w = Math.min(SAVE_W, src.width), h = Math.round((src.height * w) / src.width);
    const big = el('canvas', { width: w, height: h }), ctx = big.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(src, 0, 0, w, h);
    ui.flash.classList.add('on');
    requestAnimationFrame(() => ui?.flash.classList.remove('on'));
    const shot = shotNow(), g = get(), f = FILTERS[photo.filter];
    if (f.id !== 'natural') { const img = ctx.getImageData(0, 0, w, h); applyFilter(img.data, w, h, f.id); ctx.putImageData(img, 0, 0); }
    const hits = matchShot(VIEWS, shot), ids = hits.map(x => x.id), date = new Date();
    const names = [...new Set(ids.map(id => BY_ID.get(id).name))];
    drawCaption(ctx, w, h, caption(names.slice(0, 2), date, g.weatherLabel));
    const small = el('canvas', { width: ALBUM_W, height: Math.round((h * ALBUM_W) / w) });
    small.getContext('2d').drawImage(big, 0, 0, small.width, small.height);
    const [fileBlob, albumBlob] = await Promise.all([toBlob(big, 'image/jpeg', 0.9), toBlob(small, 'image/webp', 0.82)]);
    const { newly } = await store.addPhoto(albumBlob ?? fileBlob, { weather: g.weather, w, h, filter: f.id }, ids);
    const after = progress(PAGES, store.found());
    let cents = 0;
    for (const id of newly) { cents += REWARD.postcard; meter?.adjust(rewardId(id), REWARD.postcard); }
    cents += payPages(after.pages);
    if (newly.includes(guideId)) setGuide(null);
    last = { ids, newly, cents, file: fileName(names, date), at: date.toISOString(), found: after.found, total: after.total };
    if (photo) showResult(fileBlob, last, shot);
    refreshButtons();
    return last;
  }
  let last = null;
  const toBlob = (c, type, q) => new Promise(ok => { try { c.toBlob(b => ok(b), type, q); } catch { ok(null); } });
  function drawCaption(ctx, w, h, text) {
    const s = Math.max(12, Math.round(w / 70));
    const grad = ctx.createLinearGradient(0, h - s * 4, 0, h);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = grad; ctx.fillRect(0, h - s * 4, w, s * 4);
    ctx.font = '600 ' + s + 'px "Avenir Next", "Trebuchet MS", sans-serif';
    ctx.fillStyle = 'rgba(251,243,226,0.95)';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(text, s * 1.2, h - s * 1.1);
  }
  function showResult(blob, res, shot) {
    ui.root.querySelector('.result')?.remove();
    const url = URL.createObjectURL(blob);
    let title, line;
    if (res.newly.length) {
      title = 'Postcard collected: ' + res.newly.map(id => BY_ID.get(id).name).join(', ');
      line = res.found + ' of ' + res.total + ' postcards';
    } else if (res.ids.length) {
      title = BY_ID.get(res.ids[0]).name; line = 'Already in your album. This photo is on "My photos".';
    } else {
      title = 'Photo saved';
      const miss = VIEWS.map(v => ({ v, j: judge(v, { ...shot }) })).find(x => x.j.why === 'weather' || x.j.why === 'air');
      line = miss ? (miss.j.why === 'air' ? miss.v.name + ' is a postcard from the air: fly up to take it.' : miss.v.name + ': ' + hint(miss.v)) : 'It is in the album under "My photos".';
    }
    // (owner, 2026-12-03: "there's no reason to keep this button up. I'm done shooting": the note asks nothing
    // and goes by itself; Download is the one thing only this moment offers, the album keeps the rest)
    const dl = el('button', { type: 'button', textContent: 'Download' });
    dl.onclick = () => download(blob, res.file);
    const card = el('div', { className: 'result', role: 'status' }, el('img', { src: url, alt: title }), el('b', { textContent: title }),
      el('p', {}, line, res.cents ? el('span', { className: 'reward', textContent: '  +$' + (res.cents / 100).toFixed(0) + ' on your shift' }) : null),
      el('div', { className: 'row' }, dl));
    ui.root.append(card);
    const gone = () => { card.remove(); URL.revokeObjectURL(url); }; // (also when a newer photo or leaving photo mode took the note away first)
    setTimeout(() => { card.classList.add('going'); setTimeout(gone, 400); }, res.newly.length ? RESULT_MS.postcard : RESULT_MS.photo);
  }
  function download(blob, name) {
    const url = URL.createObjectURL(blob), a = el('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  // ------------------------------------------------------------------ the album
  let book = null, page = 0, opener = null, bigUrl = null;
  const urls = new Set();
  function placeOf(v) { return v.place; }
  function open(focusId = null) {
    if (photo) leavePhoto();
    opener = document.activeElement;
    if (focusId) { const i = PAGES.findIndex(p => p.views.some(v => v.id === focusId)); if (i >= 0) page = i; }
    if (!book) {
      book = el('section', { id: 'album', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Postcard album' });
      book.addEventListener('click', (e) => { if (e.target === book) closeAlbum(); });
    }
    document.body.append(book);
    render();
    book.querySelector('.close')?.focus({ preventScroll: true });
    return true;
  }
  function closeAlbum(quiet = false) {
    if (!book?.isConnected) return;
    book.remove();
    for (const u of urls) URL.revokeObjectURL(u);
    urls.clear();
    if (!quiet && opener?.isConnected) opener.focus?.({ preventScroll: true });
  }
  const isOpen = () => Boolean(book?.isConnected);
  function objectUrl(blob) { const u = URL.createObjectURL(blob); urls.add(u); return u; }

  function render() {
    for (const u of urls) URL.revokeObjectURL(u);
    urls.clear();
    const found = store.found(), prog = progress(PAGES, found), roll = page === PAGES.length;
    const p = roll ? null : PAGES[page], pp = roll ? null : prog.pages[page];
    const close = el('button', { type: 'button', className: 'close', textContent: '×', 'aria-label': 'Close the album (Esc)' });
    close.onclick = () => closeAlbum();
    const head = el('header', { className: 'top' },
      el('div', {}, el('small', { textContent: 'Postcard album' }), el('h2', { textContent: roll ? 'My photos' : p.title })),
      el('div', { className: 'count' }, el('strong', { textContent: prog.found + ' of ' + prog.total }), el('div', { textContent: 'postcards found' }),
        el('div', { className: 'meter' }, el('i', { style: 'width:' + (100 * prog.found / Math.max(1, prog.total)).toFixed(1) + '%' }))),
      close);
    const tabs = el('div', { className: 'tabs', role: 'tablist' });
    PAGES.forEach((pg, i) => {
      const b = el('button', { type: 'button', role: 'tab', 'aria-selected': String(i === page), className: prog.pages[i].done ? 'done' : '' },
        pg.title, el('span', { className: 'n', textContent: prog.pages[i].found + '/' + prog.pages[i].total }));
      b.onclick = () => { page = i; render(); };
      tabs.append(b);
    });
    const rb = el('button', { type: 'button', role: 'tab', 'aria-selected': String(roll) }, 'My photos', el('span', { className: 'n', textContent: String(store.roll().length) }));
    rb.onclick = () => { page = PAGES.length; render(); };
    tabs.append(rb);
    const cards = el('div', { className: 'cards' });
    const from = player()?.at ?? null;
    if (roll) {
      const list = store.roll().reverse();
      // Keep old air photos accessible after they leave the recent roll.
      for (const id of AIR) {
        const photo = found[id];
        if (photo && !BY_ID.has(id) && !list.some(item => item.key === photo.key)) {
          list.push({ ...photo, postcards: [id] });
        }
      }
      if (!list.length) cards.append(el('p', { className: 'empty-roll', textContent: 'No photos yet. Press P while you play to take one.' }));
      list.forEach((r, n) => cards.append(photoCard(r, r.postcards?.length ? ALL_VIEWS.find(v => v.id === r.postcards[0])?.name ?? 'Photo' : 'Photo', n)));
    } else p.views.forEach((v, n) => cards.append(found[v.id] ? photoCard(found[v.id], v.name, n, v) : emptyCard(v, n, from)));
    const foot = el('div', { className: 'foot' });
    if (!roll) foot.append(pp.done ? el('span', { className: 'done', textContent: 'Page complete · +$' + REWARD.page / 100 + ' bonus booked' })
      : el('span', { textContent: 'Drive to a sight, press P and snap it: that is its postcard. +$' + REWARD.postcard / 100 + ' each, +$' + REWARD.page / 100 + ' for the page (' + pp.found + ' of ' + pp.total + ').' }));
    const reset = el('button', { type: 'button', className: 'reset', textContent: 'Start the album over' });
    reset.onclick = async () => { if (confirm('Remove every photo and start the album over? Money already booked stays.')) { await store.clear(); render(); refreshButtons(); } };
    foot.append(reset);
    if (playing()) {
      const shootBtn = el('button', { type: 'button', className: 'go', textContent: 'Take a photo · P' });
      shootBtn.onclick = () => { closeAlbum(true); enterPhoto(); };
      foot.append(shootBtn);
    }
    book.replaceChildren(el('div', { className: 'book' }, head, tabs, cards, foot));
  }
  const tilt = (n) => [-1.2, 0.8, -0.4, 1.1, -0.9, 0.5][n % 6] + 'deg';
  function photoCard(entry, name, n, view = null) {
    const img = el('img', { alt: name, loading: 'lazy' });
    store.photo(entry.key).then(b => { if (b) img.src = objectUrl(b); });
    const when = new Date(entry.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    const btn = el('button', { type: 'button', className: 'open', 'aria-label': 'Open ' + name }, el('div', { className: 'pic' }, img));
    btn.onclick = () => showBig(entry, name);
    return el('figure', { className: 'card', style: '--tilt:' + tilt(n) }, btn,
      view ? el('span', { className: 'stamp', textContent: 'FOUND' }) : null,
      el('figcaption', {}, el('b', { textContent: name }), el('span', { textContent: (view ? view.place + ' · ' : '') + when + (entry.weather ? ' · ' + entry.weather : '') })));
  }
  function emptyCard(v, n, from) {
    const src = OUTLINE_URLS['./outlines/' + v.id + '.webp'];
    const img = src ? el('img', { alt: '', loading: 'lazy', src }) : null;
    if (img) img.onerror = () => img.remove();
    const guide = el('button', { type: 'button', className: 'act', textContent: guideId === v.id ? 'Guiding you there' : 'Guide me', 'aria-pressed': String(guideId === v.id) });
    guide.onclick = () => { setGuide(guideId === v.id ? null : v.id); render(); };
    return el('figure', { className: 'card empty', style: '--tilt:' + tilt(n) }, el('div', { className: 'pic' }, img),
      el('figcaption', {}, el('b', { textContent: v.place }), el('span', { textContent: 'Postcard ' + (n + 1) + ' of this page' }),
        el('div', { className: 'hint', textContent: hint(v, from) })), guide);
  }
  async function showBig(entry, name) {
    const blob = await store.photo(entry.key);
    if (!blob) return;
    if (bigUrl) URL.revokeObjectURL(bigUrl);
    bigUrl = URL.createObjectURL(blob);
    const dl = el('button', { type: 'button', textContent: 'Download' });
    dl.onclick = () => download(blob, fileName([name], new Date(entry.at)).replace('.jpeg', blob.type === 'image/webp' ? '.webp' : '.jpeg'));
    const back = el('button', { type: 'button', textContent: 'Back' });
    const layer = el('div', { className: 'big' }, el('figure', {}, el('img', { src: bigUrl, alt: name }), el('figcaption', {}, el('b', { textContent: name }), dl, back)));
    back.onclick = () => layer.remove();
    layer.onclick = (e) => { if (e.target === layer) layer.remove(); };
    book.append(layer);
    back.focus();
  }

  // ------------------------------------------------------------------ the guide chip
  let guideId = null, chip = null, guideTimer = 0;
  function setGuide(id) {
    guideId = BY_ID.has(id) ? id : null;
    clearInterval(guideTimer);
    chip?.remove(); chip = null;
    if (!guideId) return;
    const v = BY_ID.get(id), stop = el('button', { type: 'button', textContent: '×', 'aria-label': 'Stop guiding' });
    stop.onclick = () => setGuide(null);
    const arrow = el('span', { className: 'arrow', textContent: '↑' }), text = el('span');
    chip = el('div', { id: 'album-guide', role: 'status' }, arrow, text, stop);
    document.body.append(chip);
    const tick = () => {
      const p = player(), spot = AIR.includes(id) ? v.target : v.eye;
      if (!p) { text.textContent = v.place + ' postcard'; return; }
      const dx = spot[0] - p.at[0], dz = spot[2] - p.at[2], d = Math.hypot(dx, dz);
      camera.getWorldDirection(tmp);
      const rel = Math.atan2(dx, -dz) - Math.atan2(tmp.x, -tmp.z);
      arrow.style.transform = 'rotate(' + rel + 'rad)';
      text.textContent = 'Postcard · ' + v.place + ' · ' + (d < 60 ? 'here: press P and frame it' : hint(v, p.at).split(' · ').pop());
    };
    tick();
    guideTimer = setInterval(tick, 300);
  }

  // ------------------------------------------------------------------ buttons in the menus and the HUD
  let introBtn = null, menuBtn = null, menuPhoto = null, hudBtn = null;
  function label() { const p = progress(PAGES, store.found()); return 'Postcard album · ' + p.found + ' of ' + p.total; }
  function refreshButtons() {
    if (introBtn) introBtn.textContent = label();
    if (menuBtn) menuBtn.textContent = label();
  }
  function addButtons() {
    const links = document.querySelector('#intro .sight-links') ?? document.querySelector('#intro .start-panel');
    if (links) {
      introBtn = el('button', { type: 'button', id: 'album-intro', className: 'quiet' });
      introBtn.onclick = () => open();
      links.append(introBtn);
    }
    const explore = $('fly-drive');
    if (explore) {
      menuBtn = el('button', { type: 'button', id: 'album-menu' });
      menuBtn.onclick = () => open(); // the pause menu stays open under the album, so the game stays paused
      menuPhoto = el('button', { type: 'button', id: 'album-menu-photo', textContent: 'Photo mode · P', 'aria-keyshortcuts': 'P' });
      menuPhoto.onclick = () => enterPhoto();
      explore.after(menuBtn, menuPhoto);
    }
    const nav = $('menu')?.parentElement;
    if (nav) {
      hudBtn = el('button', { type: 'button', id: 'album-photo-btn', title: 'Photo mode (P)', 'aria-keyshortcuts': 'P' });
      hudBtn.innerHTML = CAMERA_SVG + '<span>Photo</span>';
      hudBtn.onclick = () => enterPhoto();
      $('menu').before(hudBtn);
    }
    refreshButtons();
  }
  addButtons();
  store.ready.then(refreshButtons);

  // ------------------------------------------------------------------ keys (before the game's own handler)
  const typing = (t) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t?.isContentEditable;
  const PHOTO_HELD = new Set(['w', 'a', 's', 'd', 'q', 'e', 'shift', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', '+', '-', '=', '_']);
  addEventListener('keydown', (e) => {
    const k = e.key.toLowerCase();
    if (photo) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (k === 'tab') return;
      e.stopImmediatePropagation();
      // (a focused photo-bar button takes its own Space or Enter; a button left focused outside photo mode, the HUD's
      // Photo button that opened it, does not: owner, 2026-12-03, "I can't snap photos")
      if (e.target instanceof HTMLButtonElement && ui?.root.contains(e.target) && (k === 'enter' || k === ' ')) return;
      e.preventDefault();
      if (PHOTO_HELD.has(k)) photo.held.add(k);
      else if (e.repeat) return;
      else if (k === ' ' || k === 'enter') shoot();
      else if (k === 'f') cycleFilter(e.shiftKey ? -1 : 1);
      else if (k === 'g') setGrid(!photo.grid);
      else if (k === 'p' || k === 'escape') leavePhoto();
      return;
    }
    if (isOpen()) {
      if (k === 'tab' || e.metaKey || e.ctrlKey) return;
      e.stopImmediatePropagation();
      if (k === 'escape') { e.preventDefault(); const big = book.querySelector('.big'); big ? big.remove() : closeAlbum(); }
      else if ((k === 'arrowright' || k === 'arrowleft') && !typing(e.target)) { e.preventDefault(); page = (page + (k === 'arrowright' ? 1 : -1) + PAGES.length + 1) % (PAGES.length + 1); render(); }
      return;
    }
    if (k === 'p' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e.target) && playing()) {
      e.stopImmediatePropagation(); e.preventDefault(); enterPhoto();
    }
  }, true);
  addEventListener('keyup', (e) => {
    if (!photo) return;
    e.stopImmediatePropagation();
    photo.held.delete(e.key.toLowerCase());
  }, true);
  addEventListener('blur', () => photo?.held.clear());

  function toast(text) {
    const t = el('div', { id: 'album-toast', role: 'status', textContent: text });
    document.getElementById('album-toast')?.remove();
    document.body.append(t);
    setTimeout(() => { t.style.opacity = '0'; setTimeout(() => t.remove(), 500); }, 2200);
  }

  // ------------------------------------------------------------------ the one function others call
  const api = {
    open, close: () => closeAlbum(), photo: enterPhoto, leavePhoto, shoot,
    guide: setGuide,
    info: () => ({ open: isOpen(), photo: Boolean(photo), page: page < PAGES.length ? PAGES[page].id : 'roll', ...progress(PAGES, store.found()),
      found: Object.keys(store.found()).filter(id => BY_ID.has(id)), last, guide: guideId, storage: store.persistent(), blobs: store.blobKind(),
      cam: photo ? { eye: eyeOf(photo.cam, photo.anchor), yaw: photo.cam.yaw, pitch: photo.cam.pitch, fov: photo.cam.fov, filter: FILTERS[photo.filter].id } : null }),
  };
  if (params.has('perf')) {
    // test hooks: aim the photo camera at a point; choose a filter
    api.test = {
      aim(x, y, z) { if (!photo) return false; const e = eyeOf(photo.cam, photo.anchor), d = [x - e[0], y - e[1], z - e[2]], n = Math.hypot(...d);
        photo.cam = { ...photo.cam, yaw: Math.atan2(d[0], -d[2]), pitch: Math.asin(d[1] / n) }; return true; },
      filter(id) { if (!photo) return false; setFilter(FILTERS.findIndex(f => f.id === id)); return true; },
      views: () => VIEWS.map(v => ({ id: v.id, eye: v.eye, target: v.target })),
    };
  }
  globalThis.__album = Object.freeze(api);
  return api;
}
