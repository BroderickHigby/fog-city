// The Career panel (waterfront/career): one sheet over the game with a page for the career and a page for
// each of the other loops (gigs, flow, streets, relics). The career owns the sheet; the pages come from
// whoever offers them (pages.mjs), are drawn into an empty host each time they are shown, and are told when
// they are left. A page that throws shows one line and the panel stays usable.
//
// The pause menu is opened under the sheet (ctx.menu(true)) and closed again with it, but only when the sheet
// opened it: under it the car takes no input, a gamepad works the menu and not the car, and the HUD holds its
// notes. It is not drawn while the sheet covers it. (In free roam the game's menu does not stop the sim: the
// traffic, and the clock of a fare, run on under it as under the menu alone.)
// The panel does not open on the start screen, in a race, in a Playground run or under another
// sheet (the album, the garage, the map). While it is open no key reaches the car, the focus stays inside, and
// Esc, I, the close button or a click beside the sheet close it. The left and right arrows change the page.
import { addStyle, el } from '../loops/ui.js';
import { askPages, pageList, pickPage, stepPage, badgeOf } from './pages.mjs';

const CSS = `
#career-panel{position:fixed;inset:0;z-index:44;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(5,11,13,.62);font:500 16px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8f1df;pointer-events:auto;-webkit-tap-highlight-color:transparent}
#career-panel[hidden]{display:none}
/* (the game's style.css sets every <small> in a monospace face: the panel's pages are in the panel's face) */
#career-panel small{font-family:inherit}
/* (the pause menu stays open under the sheet, so the car takes no input: it is not drawn through the backdrop) */
body.career-panel-open #options{visibility:hidden}
#career-panel .cp-sheet{display:flex;flex-direction:column;width:min(760px,100%);height:min(780px,100%);background:#101b1e;border:1px solid rgba(255,255,255,.12);border-radius:16px;box-shadow:0 24px 80px rgba(0,0,0,.55);overflow:hidden;outline:0;animation:career-panel-in .18s ease-out}
#career-panel .cp-top{flex:none;display:flex;align-items:stretch;gap:8px;padding:0 8px 0 14px;border-bottom:1px solid rgba(255,255,255,.1)}
#career-panel .cp-tabs{position:relative;flex:1;min-width:0;display:flex;gap:2px;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:none;-webkit-mask-image:linear-gradient(90deg,transparent,#000 var(--fl,0px),#000 calc(100% - var(--fr,0px)),transparent);mask-image:linear-gradient(90deg,transparent,#000 var(--fl,0px),#000 calc(100% - var(--fr,0px)),transparent)}
#career-panel .cp-tabs::-webkit-scrollbar{display:none}
#career-panel .cp-tab{appearance:none;-webkit-appearance:none;flex:none;display:inline-flex;align-items:center;gap:7px;min-height:52px;margin:0;padding:0 13px;border:0;border-bottom:3px solid transparent;border-radius:0;background:none;color:#a9b8b4;font:600 15px/1 system-ui,-apple-system,"Segoe UI",sans-serif;white-space:nowrap;cursor:pointer}
#career-panel .cp-tab:hover{color:#f8f1df}
#career-panel .cp-tab[aria-selected=true]{color:#f8f1df;border-bottom-color:#f7c774}
#career-panel .cp-badge{padding:2px 7px;border-radius:999px;background:rgba(255,255,255,.12);color:#f8f1df;font:700 11px/1.4 system-ui,sans-serif;font-variant-numeric:tabular-nums}
#career-panel .cp-tab[aria-selected=true] .cp-badge{background:#f7c774;color:#16272b}
#career-panel .cp-close{appearance:none;-webkit-appearance:none;flex:none;align-self:center;width:44px;height:44px;margin:0;padding:0;border:0;border-radius:10px;background:none;color:#a9b8b4;font:400 26px/1 system-ui,sans-serif;cursor:pointer}
#career-panel .cp-close:hover{background:rgba(255,255,255,.1);color:#f8f1df}
#career-panel :is(.cp-tab,.cp-close,.lp-btn,summary,a,[tabindex]):focus-visible{outline:2px solid #f7c774;outline-offset:-3px}
#career-panel .lp-btn:focus-visible{outline-offset:2px}
#career-panel .cp-body{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:20px 22px 26px;outline:0}
#career-panel .cp-broken{margin:40px 0;color:#a9b8b4;text-align:center}
#career-panel .cp-foot{flex:none;padding:7px 16px 8px;border-top:1px solid rgba(255,255,255,.08);color:#8d9c98;font:500 12px/1.3 system-ui,sans-serif;text-align:center}
#career-panel kbd{display:inline-block;min-width:18px;padding:0 5px;border:1px solid rgba(255,255,255,.22);border-radius:4px;color:#d9e0dc;font:600 11px/16px system-ui,sans-serif;text-align:center}
@keyframes career-panel-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){#career-panel .cp-sheet{animation:none}}
/* Phones and small windows: the whole screen, and every tap target at least 44 px. */
@media (max-width:640px),(max-height:520px),(pointer:coarse){
  #career-panel{padding:0}
  #career-panel .cp-sheet{width:100%;height:100%;border:0;border-radius:0;background:#0d171a}
  #career-panel .cp-top{padding:env(safe-area-inset-top) max(6px,env(safe-area-inset-right)) 0 max(8px,env(safe-area-inset-left))}
  #career-panel .cp-body{padding:16px max(16px,env(safe-area-inset-right)) max(22px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}
  #career-panel .cp-foot{display:none}
}
@media (pointer:coarse){
  #career-panel .lp-btn{min-height:44px;padding:0 16px;font-size:14px}
  #career-panel summary{min-height:44px}
}
`;

/** The width of the fade at an end of the tab strip that scrolls on (px). */
const FADE = 26;
const FOCUSABLE = 'button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
/** Another sheet of the game that is open now (the album, the garage, the daily board, the city map). */
const OTHER_SHEETS = '[aria-modal="true"]:not([hidden]),dialog[open],#pg-map';
const typing = (t) => t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || Boolean(t?.isContentEditable);

/**
 * `ctx`: the loops' ctx (state(), get(), menu(open)); `own`: the career's own page ({ id, title, render });
 * `source`: gives the other pages ([{ id, title, order?, module?, badge?(), render(host) }]), asked each time the
 * panel opens. Returns { open(id?), close(), isOpen(), frame(f), refresh(id?), pages(), info(), root }.
 */
export function createPanel({ ctx, own, source = () => globalThis.__fogLoops?.sections?.() ?? [] }) {
  addStyle('career-panel-css', CSS);
  const tabs = el('div', { class: 'cp-tabs', attrs: { role: 'tablist', 'aria-label': 'Career pages' } });
  const closeBtn = el('button', { class: 'cp-close', type: 'button', text: '×', title: 'Close (Esc)', attrs: { 'aria-label': 'Close the Career panel' }, on: { click: () => close('button') } });
  const body = el('div', { class: 'cp-body', id: 'career-page', attrs: { role: 'tabpanel', tabindex: '-1' } });
  const foot = el('div', { class: 'cp-foot' }, el('kbd', { text: '←' }), ' ', el('kbd', { text: '→' }), ' pages  ·  ', el('kbd', { text: 'I' }), ' or ', el('kbd', { text: 'Esc' }), ' close');
  const sheet = el('section', { class: 'cp-sheet', attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Career', tabindex: '-1' } },
    el('div', { class: 'cp-top' }, tabs, closeBtn), body, foot);
  const root = el('div', { id: 'career-panel', hidden: true }, sheet);
  document.body.append(root);

  let isOpen = false, pages = [own], at = 0, cleanup = null, opener = null, openedMenu = false, underMenu = false, lastInside = null, broken = null, opens = 0;
  let tabNodes = [], fadeL = false, fadeR = false;
  const padHeld = new Map();
  let padPrimed = false, pads = false;

  // ---------------------------------------------------------------- pages
  function leave() {
    const off = cleanup;
    cleanup = null;
    if (!off) return;
    try { off(); } catch (error) { console.warn('[career] leaving page ' + pages[at]?.id, error); }
  }
  function drawTabs() {
    tabNodes = pages.map((p, i) => {
      const badge = badgeOf(p);
      return el('button', { class: 'cp-tab', type: 'button', id: 'career-tab-' + i, data: { page: p.id }, attrs: { role: 'tab', 'aria-selected': 'false', 'aria-controls': 'career-page', tabindex: '-1' }, on: { click: () => show(i) } },
        p.title, badge ? el('span', { class: 'cp-badge', text: badge }) : null);
    });
    tabs.replaceChildren(...tabNodes);
  }
  /** Show page `i` in a fresh host. `keep`: stay at the same scroll position (the page is drawn again). */
  function show(i, { keep = false } = {}) {
    const top = keep ? body.scrollTop : 0;
    leave();
    at = Math.max(0, Math.min(pages.length - 1, i));
    const page = pages[at];
    tabNodes.forEach((t, n) => { t.setAttribute('aria-selected', String(n === at)); t.tabIndex = n === at ? 0 : -1; });
    body.setAttribute('aria-labelledby', 'career-tab-' + at);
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
    if (keep) return;
    revealTab(tabNodes[at]);
    // (the focus follows the page: off the tab that was left, and off a button that went with the old page)
    const on = document.activeElement;
    if (isOpen && (!sheet.contains(on) || tabs.contains(on))) tabNodes[at]?.focus({ preventScroll: true });
  }

  /** Bring a tab into view in its strip (a page change, never a frame: the layout is read here). */
  function revealTab(tab) {
    if (!tab) return;
    const left = tab.offsetLeft, right = left + tab.offsetWidth;
    if (left < tabs.scrollLeft + FADE) tabs.scrollLeft = Math.max(0, left - FADE - 8);
    else if (right > tabs.scrollLeft + tabs.clientWidth - FADE) tabs.scrollLeft = right - tabs.clientWidth + FADE + 8;
    hintTabs();
  }
  /** The strip fades at an end that has more tabs to scroll to (on a scroll or a page change, never a frame). */
  function hintTabs() {
    const more = tabs.scrollWidth - tabs.clientWidth;
    const l = more > 4 && tabs.scrollLeft > 4, r = more > 4 && tabs.scrollLeft < more - 4;
    if (l !== fadeL) { fadeL = l; tabs.style.setProperty('--fl', l ? FADE + 'px' : '0px'); }
    if (r !== fadeR) { fadeR = r; tabs.style.setProperty('--fr', r ? FADE + 'px' : '0px'); }
  }
  tabs.addEventListener('scroll', hintTabs, { passive: true });
  addEventListener('resize', () => { if (isOpen) hintTabs(); });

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
      if (i !== at) show(i);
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
    drawTabs();
    show(pickPage(pages, id));
    padPrimed = false;
    pads = Boolean(firstPad());
    lastInside = tabNodes[at] ?? sheet;
    lastInside.focus({ preventScroll: true });
    return true;
  }
  function close(why = 'call') {
    if (!isOpen) return;
    isOpen = false;
    leave();
    // (the focus does not stay on a tab that is no longer shown)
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
  function turn(dir, focusTab) {
    show(stepPage(pages, at, dir));
    if (focusTab) tabNodes[at]?.focus({ preventScroll: true });
  }
  function panelKey(e) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key, field = typing(e.target);
    if (k === 'Escape') { e.preventDefault(); if (!e.repeat) close('key'); return; }
    if (k === 'Tab') { trapTab(e); return; }
    if (field) return;
    if (k === 'i' || k === 'I') { e.preventDefault(); if (!e.repeat) close('key'); return; }
    if (k === 'ArrowRight' || k === 'ArrowLeft') { e.preventDefault(); turn(k === 'ArrowRight' ? 1 : -1, !sheet.contains(document.activeElement) || tabs.contains(document.activeElement) || document.activeElement === sheet); return; }
    if (k === 'ArrowDown' || k === 'ArrowUp') { e.preventDefault(); body.scrollBy({ top: k === 'ArrowDown' ? 72 : -72 }); return; }
    if (k === 'PageDown' || k === 'PageUp') { e.preventDefault(); body.scrollBy({ top: (k === 'PageDown' ? 0.85 : -0.85) * body.clientHeight }); return; }
    if (k === 'Home' || k === 'End') { e.preventDefault(); body.scrollTo({ top: k === 'Home' ? 0 : body.scrollHeight }); return; }
    if (/^[1-9]$/.test(k) && Number(k) <= pages.length && !e.repeat) { e.preventDefault(); show(Number(k) - 1); tabNodes[at]?.focus({ preventScroll: true }); }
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
    if (isOpen && e.key !== 'Tab') (lastInside?.isConnected ? lastInside : tabNodes[at] ?? sheet).focus({ preventScroll: true });
  }, true);
  addEventListener('keyup', (e) => { if (isOpen && !sheet.contains(e.target)) e.stopImmediatePropagation(); }, true);
  // The focus stays in the sheet: whatever takes it (the menu under the sheet, a gamepad) gives it back.
  document.addEventListener('focusin', (e) => {
    if (!isOpen) return;
    if (sheet.contains(e.target)) { lastInside = e.target; return; }
    if (menuGone()) return;
    (lastInside?.isConnected ? lastInside : tabNodes[at] ?? sheet).focus({ preventScroll: true });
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
    const a = edge(0), up = edge(12), down = edge(13), dl = edge(14), dr = edge(15), lb = edge(4), rb = edge(5);
    // (a button still held from before the panel opened, the A that chose "Career" in the menu, does nothing)
    if (!padPrimed) { padPrimed = true; return; }
    if (dl || lb || dr || rb) { turn(dr || rb ? 1 : -1, true); return; }
    if (up || down) {
      const list = focusables(), i = list.indexOf(document.activeElement);
      list[i < 0 ? 0 : (i + (down ? 1 : -1) + list.length) % list.length]?.focus();
    } else if (a && sheet.contains(document.activeElement) && document.activeElement !== sheet) document.activeElement.click();
  }
  /** While the panel is open: close it when the game moved on under it, and let a gamepad work it. */
  function frame(f) {
    if (!isOpen) return;
    const s = f.state;
    if (s.intro || s.racing || s.run) { close('state'); return; }
    if (underMenu && !f.g.menuOpen) { close(document.body.classList.contains('album-photo') ? 'photo' : 'menu'); return; }
    if (pads) pad();
  }

  return {
    open, close: () => close('call'), isOpen: () => isOpen, frame, root,
    /** Draw the page shown again (its numbers changed); with `id`, only when that page is the one shown. */
    refresh(id = null) {
      if (!isOpen || (id && pages[at]?.id !== id)) return;
      const inPage = body.contains(document.activeElement);
      drawBadges();
      show(at, { keep: true });
      // (the thing that had the focus was drawn again: the focus stays in the page)
      if (inPage && !sheet.contains(document.activeElement)) body.focus({ preventScroll: true });
    },
    /** The pages as of the last time the panel opened: [{ id, module, title }]. */
    pages: () => pages.map((p) => ({ id: p.id, module: p.module ?? null, title: p.title })),
    info: () => ({ open: isOpen, page: isOpen ? pages[at]?.id ?? null : null, pages: pages.map((p) => p.id), broken, opens, openedMenu }),
  };

  function drawBadges() {
    pages.forEach((p, i) => {
      const badge = badgeOf(p), node = tabNodes[i]?.querySelector('.cp-badge');
      if (!tabNodes[i] || (node?.textContent ?? null) === badge) return;
      if (!badge) node.remove();
      else if (node) node.textContent = badge;
      else tabNodes[i].append(el('span', { class: 'cp-badge', text: badge }));
    });
  }
}
