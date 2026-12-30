// The speed lines' screen layer: one canvas over the game, drawn only while the lines show (speed-lines.mjs has
// the rules). It is drawn at half the screen's size and stretched (soft streaks need no more), and it is hidden,
// not just clear, when the level is 0, so it costs nothing in ordinary driving. Plain alpha, not mix-blend-mode:screen
// (until 2026-12-30): white over the street is the same either way, and a blended layer the size of the screen made
// the browser copy the whole game picture for it every frame from 50 mph on (frame drops at speed, 2026-12-29).
import { createSpeedLines, stepSpeedLines, speedLineShapes } from './speed-lines.mjs';

export function createSpeedLinesView(doc = globalThis.document) {
  if (!doc?.body) return null;
  const el = doc.createElement('canvas');
  el.id = 'race-speed-lines';
  el.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:6;display:none';
  doc.body.append(el);
  const g = el.getContext('2d');
  const state = createSpeedLines();
  let shown = false;
  return {
    el,
    /** Each drawn frame: `want` 0..1, `boost` true while a boost fires; `v` the car's speed, m/s. */
    update(dt, want, boost, v) {
      stepSpeedLines(state, dt, want, boost, v);
      const on = state.level > 0;
      if (on !== shown) { shown = on; el.style.display = on ? 'block' : 'none'; }
      el.dataset.o = state.level.toFixed(3);
      if (!on || !g) return;
      const w = Math.max(2, Math.round((el.clientWidth || doc.documentElement.clientWidth || 1280) / 2));
      const h = Math.max(2, Math.round((el.clientHeight || doc.documentElement.clientHeight || 720) / 2));
      if (el.width !== w || el.height !== h) { el.width = w; el.height = h; }
      g.clearRect(0, 0, w, h);
      const { shapes, color } = speedLineShapes(state, w, h);
      // (a boost also lights the screen's rim a little in the NOS blue)
      if (state.boost > .02) {
        const rim = g.createRadialGradient(w / 2, h / 2, Math.hypot(w, h) * .3, w / 2, h / 2, Math.hypot(w, h) * .56);
        rim.addColorStop(0, 'rgba(90,200,255,0)');
        rim.addColorStop(1, `rgba(90,200,255,${(.2 * state.boost * state.level).toFixed(3)})`);
        g.fillStyle = rim; g.fillRect(0, 0, w, h);
      }
      g.fillStyle = `rgb(${color[0]},${color[1]},${color[2]})`;
      for (const s of shapes) {
        // a wedge: a point toward the centre, its full width at the head
        const dx = s.x1 - s.x0, dy = s.y1 - s.y0, len = Math.hypot(dx, dy) || 1, nx = -dy / len * s.half, ny = dx / len * s.half;
        g.globalAlpha = Math.min(1, s.alpha);
        g.beginPath();
        g.moveTo(s.x0, s.y0); g.lineTo(s.x1 + nx, s.y1 + ny); g.lineTo(s.x1 - nx, s.y1 - ny);
        g.closePath(); g.fill();
      }
      g.globalAlpha = 1;
    },
    info: () => ({ level: state.level, boost: state.boost, shown }),
  };
}
