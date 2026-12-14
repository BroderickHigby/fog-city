// The rank chip on the driving HUD (waterfront/career): one small item at the end of the shift-total box
// (loops/hud.js, slot 'chips'): a star, the rank number, the title on a wide screen, and a thin XP bar to the
// next rank. A gain shows for a moment as "+120" beside the box. The chip is a button: a click or a tap opens
// the Career panel (the key is I).
//
// It writes to the page only when a value changes, reads no layout, and never takes the focus by itself: the
// keys stay with the car.
import { addStyle, el, count } from '../loops/ui.js';

const CSS = `
#career-chip{appearance:none;-webkit-appearance:none;position:relative;display:inline-flex;align-items:baseline;gap:4px;margin:0;padding:0 0 0 7px;border:0;border-left:1px solid #adc6b94c;border-radius:0;background:none;color:#c3d1c2;font:inherit;font-size:10px;line-height:1.25;white-space:nowrap;cursor:pointer;pointer-events:auto;-webkit-tap-highlight-color:transparent}
#career-chip::after{content:"";position:absolute;inset:-7px -9px -7px -4px}
#career-chip .star{color:#f7c774;font-size:11px;line-height:1;display:inline-block}
#career-chip b{color:#ebead7;font-weight:700;font-size:12px;line-height:1}
#career-chip .title{max-width:136px;overflow:hidden;text-overflow:ellipsis}
#career-chip:hover .title,#career-chip:hover b{color:#f7c774}
#career-chip:focus-visible{outline:2px solid #f7c774;outline-offset:4px;border-radius:2px}
#career-chip .bar{position:absolute;left:7px;right:0;bottom:-3px;height:2px;border-radius:1px;background:#adc6b938;overflow:hidden}
#career-chip .bar>i{display:block;width:100%;height:100%;border-radius:1px;background:#f7c774;transform-origin:0 50%;transform:scaleX(var(--p,0));transition:transform .6s cubic-bezier(.2,.8,.2,1)}
#career-chip .gain{position:absolute;left:100%;top:50%;margin:-9px 0 0 16px;padding:1px 7px;border:1px solid #f7c77466;border-radius:999px;background:#142721f2;color:#f7c774;font:700 11px/16px Menlo,ui-monospace,monospace;letter-spacing:-.02em;opacity:0;pointer-events:none}
#career-chip .glow{position:absolute;inset:-5px -10px -5px -2px;border-radius:4px;box-shadow:0 0 0 1px #f7c774,0 0 18px 2px #f7c77499;opacity:0;pointer-events:none}
/* One more item in the box: on a narrow phone the box may now be wider than the place name above it, and its
   other items must not break into two lines for that ("128 rides"). */
.shift-meter>span{white-space:nowrap}
/* Narrow windows and phones: the number only. The tap target is larger than the chip. */
@media (max-width:760px){#career-chip .title{display:none}}
@media (pointer:coarse){
  #career-chip .title{display:none}
  #career-chip::after{inset:-16px -16px -16px -8px}
  #career-chip .bar{bottom:-2px}
  #career-chip .gain{margin-left:12px}
}
`;

const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

/**
 * Make the chip and put it on the HUD. `slot(node)` places it (ctx.hud.slot('chips', node)); `open()` is called
 * on a click. Returns { set(standing), gain(xp), celebrate(), info(), node }.
 */
export function createChip({ slot, open }) {
  addStyle('career-chip-css', CSS);
  const star = el('span', { class: 'star', text: '★', attrs: { 'aria-hidden': 'true' } });
  const num = el('b', { text: '1' });
  const title = el('span', { class: 'title' });
  const fill = el('i');
  const gainEl = el('span', { class: 'gain', attrs: { 'aria-hidden': 'true' } });
  const glow = el('span', { class: 'glow', attrs: { 'aria-hidden': 'true' } });
  const node = el('button', { id: 'career-chip', type: 'button', title: 'Career (I)', attrs: { 'aria-keyshortcuts': 'I' }, on: { click: () => open() } },
    star, num, title, el('i', { class: 'bar' }, fill), glow, gainEl);
  slot(node);

  let shown = { rank: 0, title: '', p: -1 }, pending = 0, gainAnim = null, gainUntil = 0, ups = 0;

  /** Show where the driver stands (ranks.mjs standing). Writes only what changed. */
  function set(s) {
    if (s.rank !== shown.rank) num.textContent = String(s.rank);
    if (s.title !== shown.title) title.textContent = s.title;
    if (s.rank !== shown.rank || s.title !== shown.title) {
      node.setAttribute('aria-label', 'Career: rank ' + s.rank + ', ' + s.title + (s.next ? ', ' + count(s.next.need) + ' XP to the next rank' : '') + '. Open the Career panel.');
    }
    const p = Math.round(s.progress * 200) / 200;
    if (p !== shown.p) fill.style.setProperty('--p', String(p));
    shown = { rank: s.rank, title: s.title, p };
  }

  /** XP was earned: "+120" beside the box for a moment. Gains that follow each other add up while it shows. */
  function gain(xp) {
    if (!(xp > 0)) return;
    const now = performance.now();
    pending = now < gainUntil ? pending + xp : xp;
    gainUntil = now + 1900;
    gainEl.textContent = '+' + count(pending);
    gainAnim?.cancel();
    if (!gainEl.animate) return;
    const rise = reduced() ? 'none' : 'translateY(5px)';
    gainAnim = gainEl.animate([
      { opacity: 0, transform: rise }, { opacity: 1, transform: 'none', offset: 0.1 }, { opacity: 1, transform: 'none', offset: 0.8 }, { opacity: 0, transform: 'none' },
    ], { duration: 1900, easing: 'ease-out' });
  }

  /** A new rank: the star turns and the box glows gold, once. */
  function celebrate() {
    ups++;
    if (!glow.animate) return;
    glow.animate([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 0.85, offset: 0.55 }, { opacity: 0 }], { duration: 2400, easing: 'ease-out' });
    if (reduced()) return;
    star.animate([{ transform: 'scale(1) rotate(0)' }, { transform: 'scale(2.1) rotate(144deg)', offset: 0.35 }, { transform: 'scale(1) rotate(288deg)' }], { duration: 1100, easing: 'cubic-bezier(.2,.8,.2,1)' });
    num.animate([{ transform: 'translateY(6px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'ease-out' });
  }

  return { set, gain, celebrate, node, info: () => ({ rank: shown.rank, title: shown.title, progress: shown.p, gain: performance.now() < gainUntil ? pending : 0, celebrations: ups }) };
}
