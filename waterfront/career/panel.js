// The Career panel (waterfront/career): one sheet over the game with a page for the career and a page for
// each of the other loops (gigs, flow, streets, relics). The career owns the sheet; the pages come from
// whoever offers them (pages.mjs), are drawn into an empty host each time they are shown, and are told when
// they are left. A page that throws shows one line and the panel stays usable.
//
// It opens on the career's own page, which has a tile for every other page (page.js). Another page has a back button
// beside its title: no tab strip (17 tabs did not fit a phone).
//
// The pause menu is opened under the sheet (ctx.menu(true)) and closed again with it, but only when the sheet
// opened it: under it the car takes no input, a gamepad works the menu and not the car, and the HUD holds its
// notes. It is not drawn while the sheet covers it. (In free roam the game's menu does not stop the sim: the
// traffic, and the clock of a fare, run on under it as under the menu alone.)
// The panel does not open on the start screen, in a race, in a Playground run or under another
// sheet (the album, the garage, the map). While it is open no key reaches the car, the focus stays inside, and
// I, the close button or a click beside the sheet close it; Esc, and B on a gamepad, go back first when a page was
// opened from the career's own. The left and right arrows (LB and RB) change the page.
import { addStyle, el } from '../loops/ui.js';
import { askPages, pageList, pickPage, stepPage, stepBox } from './pages.mjs';

const CSS = `
#career-panel{position:fixed;inset:0;z-index:44;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(5,11,13,.62);font:500 16px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8f1df;pointer-events:auto;-webkit-tap-highlight-color:transparent}
#career-panel[hidden]{display:none}
/* (the game's style.css sets every <small> in a monospace face: the panel's pages are in the panel's face) */
#career-panel small{font-family:inherit}
/* (the pause menu stays open under the sheet, so the car takes no input: it is not drawn through the backdrop) */
body.career-panel-open #options{visibility:hidden}
#career-panel .cp-sheet{display:flex;flex-direction:column;width:min(760px,100%);height:min(600px,100%);background:#101b1e;border:1px solid rgba(255,255,255,.12);border-radius:16px;box-shadow:0 24px 80px rgba(0,0,0,.55);overflow:hidden;outline:0;animation:career-panel-in .18s ease-out}
#career-panel .cp-top{flex:none;display:flex;align-items:center;gap:4px;min-height:52px;padding:0 6px 0 20px;border-bottom:1px solid rgba(255,255,255,.1)}
#career-panel .cp-title{flex:1;min-width:0;margin:0;overflow:hidden;color:#f8f1df;font:700 18px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:0;text-overflow:ellipsis;white-space:nowrap}
#career-panel :is(.cp-back,.cp-close){appearance:none;-webkit-appearance:none;flex:none;width:44px;height:44px;margin:0;padding:0;border:0;border-radius:10px;background:none;color:#a9b8b4;font:400 26px/1 system-ui,sans-serif;cursor:pointer}
#career-panel .cp-back{margin-left:-14px;font-size:32px;line-height:.8}
#career-panel .cp-back[hidden]{display:none}
#career-panel :is(.cp-back,.cp-close):hover{background:rgba(255,255,255,.1);color:#f8f1df}
#career-panel :is(.cp-back,.cp-close,.lp-btn,button,summary,a,[tabindex]):focus-visible{outline:2px solid #f7c774;outline-offset:-3px}
#career-panel .lp-btn:focus-visible{outline-offset:2px}
#career-panel .cp-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:20px 22px 26px;outline:0}
#career-panel .cp-broken{margin:40px 0;color:#a9b8b4;text-align:center}
@keyframes career-panel-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){#career-panel .cp-sheet{animation:none}}
/* Phones and small windows: the whole screen, and every tap target at least 44 px. */
@media (max-width:640px),(max-height:520px),(pointer:coarse){
  #career-panel{padding:0}
  #career-panel .cp-sheet{width:100%;height:100%;border:0;border-radius:0;background:#0d171a}
  #career-panel .cp-top{padding:env(safe-area-inset-top) max(6px,env(safe-area-inset-right)) 0 max(18px,env(safe-area-inset-left))}
  #career-panel .cp-body{padding:16px max(16px,env(safe-area-inset-right)) max(22px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}
}
@media (pointer:coarse){
  #career-panel .lp-btn{min-height:44px;padding:0 16px;font-size:14px}
  #career-panel summary{min-height:44px}
}
`;

const FOCUSABLE = 'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
/** Another sheet of the game that is open now (the album, the garage, the daily board, the city map). */
const OTHER_SHEETS = '[aria-modal="true"]:not([hidden]),dialog[open],#pg-map';
const typing = (t) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || Boolean(t?.isContentEditable);

/**
 * `ctx`: the loops' ctx (state(), get(), menu(open)); `own`: the career's own page ({ id, title, render, tick?(host) }:
 * tick is called about once a second while it shows); `source`: gives the other pages ([{ id, title, order?, module?,
 * badge?(), render(host) }]), asked each time the panel opens.
 * Returns { open(id?), close(), isOpen(), frame(f), refresh(id?), pages(), info(), root }.
 */
export function createPanel({ ctx, own, source = () => globalThis.__fogLoops?.sections?.() ?? [] }) {
  addStyle('career-panel-css', CSS);
  const backBtn = el('button', { class: 'cp-back', type: 'button', text: '‹', hidden: true, title: 'Back', attrs: { 'aria-label': 'Back to Career' }, on: { click: () => back() } });
  const title = el('h2', { class: 'cp-title', id: 'career-title' });
  const closeBtn = el('button', { class: 'cp-close', type: 'button', text: '×', title: 'Close (I)', attrs: { 'aria-label': 'Close the Career panel' }, on: { click: () => close('button') } });
  const body = el('div', { class: 'cp-body', id: 'career-page', attrs: { tabindex: '-1' } });
  const sheet = el('section', { class: 'cp-sheet', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'career-title', tabindex: '-1' } },
    el('div', { class: 'cp-top' }, backBtn, title, closeBtn), body);
  const root = el('div', { id: 'career-panel', hidden: true }, sheet);
  document.body.append(root);

  let isOpen = false, pages = [own], at = 0, cleanup = null, opener = null, openedMenu = false, underMenu = false, lastInside = null, broken = null, opens = 0;
  // (the page was opened from the career's own: Esc and B go back there; and where that page was scrolled to)
  let fromHome = false, homeTop = 0;
  const padHeld = new Map();
  let padPrimed = false, pads = false;

  // ---------------------------------------------------------------- pages
  function leave() {
    const off = cleanup;
    cleanup = null;
    if (!off) return;
    try { off(); } catch (error) { console.warn('[career] leaving page ' + pages[at]?.id, error); }
  }
  /** Show page `i` in a fresh host. `keep`: stay at the same scroll position (the page is drawn again); `top`: scroll to there. */
  function show(i, { keep = false, top = keep ? body.scrollTop : 0 } = {}) {
    if (at === 0 && !keep && isOpen) homeTop = body.scrollTop;
    leave();
    at = Math.max(0, Math.min(pages.length - 1, i));
    const page = pages[at];
    title.textContent = page.title;
    backBtn.hidden = at === 0;
    const host = el('div', { class: 'cp-host', data: { page: page.id } });
    body.replaceChildren(host);
    broken = null;
    try {
      const off = page.render(host);
      cleanup = typeof off === 'function' ? off : null;
    } catch (error) {
      console.warn('[career] page ' + page.id, error);
      cleanup = null; broken = page.id;
      host.replaceChildren(el('p', { class: 'cp-broken', text: 'This page could not be shown.' }));
    }
    body.scrollTop = top;
    // (the focus follows the page: off a button that went with the old page, and off the back button when it is hidden)
    const on = document.activeElement;
    if (!keep && isOpen && (!sheet.contains(on) || on === backBtn && at === 0)) sheet.focus({ preventScroll: true });
  }
  /** To the career's own page again, where it was left, the focus on the tile of the page left. */
  function back() {
    const was = pages[at]?.id;
    fromHome = false;
    show(0, { top: homeTop });
    [...body.querySelectorAll('[data-page]')].find((n) => n.dataset.page === was && n !== body.firstChild)?.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- open and close
  function blocked() {
    const s = ctx.state?.() ?? {}, g = ctx.get?.() ?? {};
    if (s.intro || s.racing || s.run || g.mode === 'flight') return true;
    if (document.body.classList.contains('album-photo')) return true;
    for (const n of document.querySelectorAll(OTHER_SHEETS)) if (!root.contains(n)) return true;
    return false;
  }
  /** Open the panel on the page `id` (a page id or a module's name; none: the career's own page). False when it cannot open now. */
  function open(id = null) {
    if (isOpen) {
      const i = id ? pickPage(pages, id, pages[at]?.id) : at;
      if (i !== at) { fromHome = at === 0; show(i); }
      return true;
    }
    if (blocked()) return false;
    pages = pageList(own, askPages(source));
    opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // (the game lets go of every held key: the car does not drive on under the sheet)
    try { dispatchEvent(new Event('blur')); } catch { /* no window events here */ }
    openedMenu = false;
    try { if (!ctx.get().menuOpen) { ctx.menu?.(true); openedMenu = true; } } catch (error) { console.warn('[career] menu', error); }
    try { underMenu = Boolean(ctx.get().menuOpen); } catch { underMenu = false; }
    isOpen = true; opens++;
    root.hidden = false;
    document.body.classList.add('career-panel-open');
    fromHome = false; homeTop = 0;
    show(pickPage(pages, id));
    padPrimed = false;
    pads = Boolean(firstPad());
    // (the sheet itself, not a button: a key still held from the menu presses nothing here)
    lastInside = sheet;
    sheet.focus({ preventScroll: true });
    return true;
  }
  function close(why = 'call') {
    if (!isOpen) return;
    isOpen = false;
    leave();
    // (the focus does not stay on a button that is no longer shown)
    if (root.contains(document.activeElement)) document.activeElement.blur();
    root.hidden = true;
    // (before the focus goes back: a menu entry that is not drawn cannot take it)
    document.body.classList.remove('career-panel-open');
    body.replaceChildren();
    lastInside = null;
    let menuOpen = false;
    try { menuOpen = Boolean(ctx.get().menuOpen); } catch { /* the game is gone */ }
    // (the sheet closes the menu it opened; a menu the player had open stays, and gets the focus back)
    if (openedMenu && menuOpen) { try { ctx.menu(false); } catch (error) { console.warn('[career] menu', error); } }
    else if (menuOpen && opener?.isConnected && document.getElementById('options')?.contains(opener)) opener.focus({ preventScroll: true });
    else if (why !== 'photo' && root.ownerDocument.activeElement === document.body) document.getElementById('world')?.focus?.({ preventScroll: true });
    opener = null; openedMenu = false; underMenu = false;
  }

  /** The game closed the menu under the sheet (a gamepad's B or Start, photo mode): the sheet goes with it. */
  function menuGone() {
    if (!isOpen || !underMenu) return false;
    try { if (ctx.get().menuOpen) return false; } catch { return false; }
    close(document.body.classList.contains('album-photo') ? 'photo' : 'menu');
    return true;
  }

  // ---------------------------------------------------------------- keys and focus
  const focusables = () => [...sheet.querySelectorAll(FOCUSABLE)].filter((n) => !n.closest('[hidden]') && n.getClientRects().length > 0 && (n.tabIndex >= 0 || n === document.activeElement));
  function trapTab(e) {
    const list = focusables();
    if (!list.length) { e.preventDefault(); sheet.focus({ preventScroll: true }); return; }
    const first = list[0], last = list[list.length - 1], on = document.activeElement;
    if (!sheet.contains(on)) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    else if (e.shiftKey && on === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && on === last) { e.preventDefault(); first.focus(); }
  }
  function turn(dir) {
    if (at === 0) fromHome = true;
    show(stepPage(pages, at, dir));
  }
  function panelKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key, field = typing(e.target);
    if (k === 'Escape') { e.preventDefault(); if (!e.repeat) { if (at && fromHome) back(); else close('key'); } return; }
    if (k === 'Tab') { trapTab(e); return; }
    if (field) return;
    if (k === 'i' || k === 'I') { e.preventDefault(); if (!e.repeat) close('key'); return; }
    if (k === 'ArrowRight' || k === 'ArrowLeft') { e.preventDefault(); turn(k === 'ArrowRight' ? 1 : -1); return; }
    if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); body.scrollBy({ top: k === 'ArrowDown' ? 72 : -72 }); return; }
    if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); body.scrollBy({ top: (k === 'PageDown' ? 0.85 : -0.85) * body.clientHeight }); return; }
    if (k === 'Home' || k === 'End') { e.preventDefault(); body.scrollTo({ top: k === 'Home' ? 0 : body.scrollHeight }); }
  }
  // Keys from inside the sheet: a page's own handler has had them first; they stop here, before the game's.
  sheet.addEventListener('keydown', (e) => { e.stopPropagation(); if (isOpen && !e.defaultPrevented) panelKey(e); });
  sheet.addEventListener('keyup', (e) => e.stopPropagation());
  sheet.addEventListener('keypress', (e) => e.stopPropagation());
  // Before the game's own handler: I opens the panel; while it is open, a key from outside the sheet is the panel's.
  addEventListener('keydown', (e) => {
    if (!isOpen) {
      if ((e.key === 'i' || e.key === 'I') && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey && !e.defaultPrevented && !typing(e.target) && open()) {
        e.preventDefault(); e.stopImmediatePropagation();
      }
      return;
    }
    if (sheet.contains(e.target)) return;
    e.stopImmediatePropagation();
    panelKey(e);
    if (isOpen && e.key !== 'Tab') (lastInside?.isConnected ? lastInside : sheet).focus({ preventScroll: true });
  }, true);
  addEventListener('keyup', (e) => { if (isOpen && !sheet.contains(e.target)) e.stopImmediatePropagation(); }, true);
  // The focus stays in the sheet: whatever takes it (the menu under the sheet, a gamepad) gives it back.
  document.addEventListener('focusin', (e) => {
    if (!isOpen) return;
    if (sheet.contains(e.target)) { lastInside = e.target; return; }
    if (menuGone()) return;
    (lastInside?.isConnected ? lastInside : sheet).focus({ preventScroll: true });
  });
  root.addEventListener('pointerdown', (e) => { if (e.target === root) { e.preventDefault(); close('outside'); } });

  // ---------------------------------------------------------------- once a frame (only while open)
  const firstPad = () => {
    try { for (const x of navigator.getGamepads?.() ?? []) if (x && x.connected) return x; } catch { /* no gamepads here */ }
    return null;
  };
  // (a gamepad is asked for each frame only while one is plugged in: looked for when the panel opens, and on its events)
  addEventListener('gamepadconnected', () => { pads = true; });
  addEventListener('gamepaddisconnected', () => { pads = Boolean(firstPad()); });
  function pad() {
    const p = firstPad();
    if (!p) { pads = false; return; }
    const edge = (i) => { const down = Boolean(p.buttons[i]?.pressed), was = padHeld.get(i); padHeld.set(i, down); return down && !was; };
    const a = edge(0), lb = edge(4), rb = edge(5);
    const way = [['up', 12], ['down', 13], ['left', 14], ['right', 15]].filter(([, i]) => edge(i)).map(([w]) => w)[0] ?? null;
    // (a button still held from before the panel opened, the A that chose "Career" in the menu, does nothing)
    if (!padPrimed) { padPrimed = true; return; }
    if (lb || rb) turn(rb ? 1 : -1);
    else if (way) step(way);
    else if (a && sheet.contains(document.activeElement) && document.activeElement !== sheet) document.activeElement.click();
  }
  /** The gamepad's cross: to the next button that way; a page with none near scrolls on. */
  function step(way) {
    const list = focusables(), i = list.indexOf(document.activeElement), view = body.getBoundingClientRect();
    if (i < 0) { (list.find((n) => body.contains(n) && n.getBoundingClientRect().bottom > view.top) ?? list[0])?.focus(); return; }
    const to = list[stepBox(list.map((n) => n.getBoundingClientRect()), i, way)] ?? null;
    if (way === 'left' || way === 'right') { to?.focus(); return; }
    const box = to?.getBoundingClientRect(), dir = way === 'down' ? 1 : -1;
    // (the text between two far buttons is read on the way: it scrolls until the next one is near)
    if (!box || (body.contains(to) && (dir > 0 ? box.top > view.bottom + 90 : box.bottom < view.top - 90))) body.scrollBy({ top: dir * view.height * 0.5 });
    else to.focus();
  }
  /** The game closed its menu under the sheet because of a gamepad's B: the page goes back first. */
  function padBack() {
    if (!at || !fromHome || !pads || !firstPad()?.buttons[1]?.pressed) return false;
    try { ctx.menu?.(true); underMenu = Boolean(ctx.get().menuOpen); } catch { return false; }
    if (!underMenu) return false;
    back();
    return true;
  }
  /** While the panel is open: close it when the game moved on under it, and let a gamepad work it. */
  // (the tiles of the career's own page: a page's count can move meanwhile, Humbled's drafts and likes; looked at
  // about once a second)
  let tickWait = 0;
  function frame(f) {
    if (!isOpen) return;
    const s = f.state;
    if (s.intro || s.racing || s.run) { close('state'); return; }
    if (underMenu && !f.g.menuOpen) { if (!padBack()) close(document.body.classList.contains('album-photo') ? 'photo' : 'menu'); return; }
    if (pads) pad();
    if (at === 0 && (tickWait -= f.dt ?? 0) <= 0) {
      tickWait = 1;
      try { own.tick?.(body); } catch (error) { console.warn('[career] tick', error); }
    }
  }

  return {
    open, close: () => close('call'), isOpen: () => isOpen, frame, root,
    /** Draw the page shown again (its numbers changed); with `id`, only when that page is the one shown. */
    refresh(id = null) {
      if (!isOpen || (id && pages[at]?.id !== id)) return;
      const inPage = body.contains(document.activeElement);
      show(at, { keep: true });
      // (the thing that had the focus was drawn again: the focus stays in the page)
      if (inPage && !sheet.contains(document.activeElement)) body.focus({ preventScroll: true });
    },
    /** The pages as of the last time the panel opened (pages.mjs pageList). */
    pages: () => pages,
    info: () => ({ open: isOpen, page: isOpen ? pages[at]?.id ?? null : null, pages: pages.map((p) => p.id), broken, opens, openedMenu }),
  };
}
