// The live menu pan: once the city has loaded, the start menu's camera pans slowly round the postcard
// views near the start (DWELL_S each, with a cross-fade), with the place name, until the player starts.
// Hook (waterfront/main.js, the camera chain): `else if (mode === 'intro' && menuPan.aim(camera, dt, car)) {}`.
// Off with ?menuPan=0 and in every review or capture URL (perf, postcard, reviewCamera, sight, photo, buildingId).
import { WATERFRONT_VIEWS } from '../sights/views.mjs';
import postcards from './postcards.json' with { type: 'json' };
import { nearViews, fallbackViews, orbitPose, scheduleAt, DWELL_S, FADE_S } from './pan.mjs';

const REVIEW_PARAMS = ['perf', 'postcard', 'reviewCamera', 'sight', 'photo', 'buildingId'];

export function createMenuPan({ params = new URLSearchParams(globalThis.location?.search ?? '') } = {}) {
  // (?menuPan=1 keeps the pan with ?perf, for frame-rate runs of the menu a visitor sees)
  const off = params.get('menuPan') !== '1' && (REVIEW_PARAMS.some(k => params.has(k)) || params.get('menuPan') === '0');
  const still = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let held = false; // (air-perf 4: the view stands still while the city is not complete; a still picture hides slow frames)
  let views = null, anchor = null, t = 0, shown = -1, snapped = -1, copied = -1, caption = null, fade = null, lastFrame = 0;

  function choose(at) {
    anchor = { x: at.x, z: at.z };
    const cards = postcards.views.filter(v => v.pan);
    let list = nearViews(cards, at.x, at.z);
    if (list.length < 4) {
      const sights = Object.entries(WATERFRONT_VIEWS).map(([id, v]) => ({ id, ...v })).filter(v => (v.fov ?? 55) >= 40);
      list = nearViews([...list, ...sights], at.x, at.z, { max: 6 });
    }
    if (list.length < 2) {
      const [district, street] = (document.querySelector('.itinerary')?.textContent ?? '').split(' · ');
      const made = fallbackViews(at.x, at.y ?? 0, at.z, district || 'San Francisco', street ? street + ' · where your shift starts' : 'Where your shift starts');
      list = [...list, ...made.map(v => ({ ...v, kicker: 'Your starting area' }))];
    }
    views = list;
    t = 0;
    shown = -1;
  }

  function build() {
    caption = document.createElement('div');
    caption.id = 'menu-pan-caption';
    caption.setAttribute('aria-live', 'polite');
    caption.innerHTML = '<small>Postcard view</small><strong></strong><span></span>';
    fade = document.createElement('canvas');
    fade.id = 'menu-pan-fade';
    fade.setAttribute('aria-hidden', 'true');
    const intro = document.getElementById('intro');
    intro ? intro.before(fade, caption) : document.body.append(fade, caption);
    if (!document.querySelector('link[data-menu-postcards]')) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = new URL('./menu.css', import.meta.url).href;
      link.dataset.menuPostcards = '';
      document.head.append(link);
    }
  }

  /**
   * Cross-fade, part 1: just before a view ends, the last frame of it is copied to a canvas over the game.
   * The copy runs in a microtask, after the game has drawn this frame and before the browser shows it
   * (the WebGL drawing buffer is cleared once shown).
   */
  function snapshot(lap) {
    const source = document.querySelector('#world canvas');
    if (!source || !fade || still || snapped === lap) return;
    snapped = lap;
    queueMicrotask(() => {
      const w = Math.max(2, Math.round(source.clientWidth / 2)), h = Math.max(2, Math.round(source.clientHeight / 2));
      if (fade.width !== w || fade.height !== h) Object.assign(fade, { width: w, height: h });
      const g = fade.getContext('2d');
      try { g.drawImage(source, 0, 0, w, h); } catch { snapped = -1; return; }
      const p = g.getImageData(w >> 1, h >> 1, 1, 1).data;
      copied = p[3] > 0 && p[0] + p[1] + p[2] > 0 ? lap : -1;
    });
  }

  /** Cross-fade, part 2: the copy (or, without one, a dip through fog colour) fades out over the new view. */
  function crossFade(lap) {
    if (!fade || still) return;
    fade.classList.toggle('dip', copied !== lap);
    fade.style.transition = 'none';
    fade.style.opacity = '1';
    fade.getBoundingClientRect();
    fade.style.transition = `opacity ${FADE_S}s ease-in-out`;
    fade.style.opacity = '0';
  }

  function label(view) {
    caption.querySelector('small').textContent = view.kicker ?? 'Postcard view';
    caption.querySelector('strong').textContent = view.name;
    caption.querySelector('span').textContent = view.place ?? '';
    caption.classList.remove('in');
    caption.getBoundingClientRect();
    caption.classList.add('in');
  }

  return {
    /** Sets the menu camera and returns true while the pan runs; false leaves the game's own intro camera. */
    aim(camera, dt, at) {
      if (off || !at || !document.body.classList.contains('city-ready')) return false;
      if (!caption) build();
      if (!views || Math.hypot(at.x - anchor.x, at.z - anchor.z) > 300) choose(at);
      const now = performance.now();
      // (a long gap: the menu came back from play or flight; start the view again rather than jump)
      if (now - lastFrame > 1500) t = Math.max(0, t - (t % DWELL_S));
      lastFrame = now;
      if (!held) t += Math.min(dt || 0, 0.1);
      const { index, u, lap } = scheduleAt(t, views.length);
      if (index !== shown) {
        if (shown >= 0) crossFade(lap - 1);
        shown = index;
        label(views[index]);
      }
      if (views.length > 1 && (1 - u) * DWELL_S < 0.12) snapshot(lap);
      const pose = orbitPose(views[index], still ? 0.5 : u);
      camera.position.fromArray(pose.eye);
      camera.up.set(0, 1, 0);
      camera.lookAt(...pose.target);
      if (camera.fov !== pose.fov) { camera.fov = pose.fov; camera.updateProjectionMatrix(); }
      return true;
    },
    /** True: the pan does not move (air-perf/ready.js: the city is still arriving). */
    hold(on) { held = Boolean(on); },
    /** For tests and pictures: the views and the one on screen. */
    info() { return { held, fade: fade?.className ?? null, copied, off, views: views?.map(v => v.id) ?? null, shown: views?.[shown]?.id ?? null, t }; },
  };
}

export const menuPan = createMenuPan();
globalThis.__menuPan = menuPan; // (tests and pictures read menuPan.info())
