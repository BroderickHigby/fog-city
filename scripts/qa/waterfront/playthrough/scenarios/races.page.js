// Page part of the race scenarios (scenarios/races.mjs): what a player sees of a race on the page.
// view.extra.raceUi: the Start race button, the course list, the result card and its buttons, the notice.
// Runs in the page with `pt` in reach (session.mjs addonScript). It only looks: it does not act.
pt.views.raceUi = () => {
  const $ = (id) => document.getElementById(id);
  const shown = (el) => Boolean(el && !el.hidden && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none');
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const start = $('race-start'), list = $('race-courses'), card = $('race-card');
  // How many px one shown thing lies on another, 0 beside each other.
  const over = (a, b) => {
    const [p, q] = [a, b].map((el) => el.getBoundingClientRect());
    return Math.min(p.right, q.right) > Math.max(p.left, q.left) ? Math.max(0, Math.round(Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top))) : 0;
  };
  const ghost = $('race-ghost'), turn = $('race-turn');
  return {
    // (on a desktop the button is drawn only on a touch screen: style.css hides it, T is the way; `shown` is its own state)
    button: start ? { shown: !start.hidden, drawn: shown(start), disabled: Boolean(start.disabled), label: text(start) } : null,
    list: shown(list) ? [...list.querySelectorAll('button:not([aria-label="Close"])')].map((b) => text(b)) : null,
    card: shown(card) ? { title: text($('race-card-title')), text: text($('race-card-text')), lines: [...($('race-card-lines')?.children ?? [])].map((r) => text(r)) } : null,
    actions: shown($('race-actions')),
    notice: shown($('notice')) ? text($('notice')) : null,
    count: shown($('race-count')) ? text($('race-count')) : null,
    // (a race driven again: the time against the own best run, and the sign of the next turn under it)
    ghost: shown(ghost) ? { text: text(ghost), turn: shown(turn) ? text(turn) : null, over: shown(turn) ? over(ghost, turn) : 0 } : null,
    menuOpen: shown($('options')),
  };
};

// The 3, 2, 1 count-in after the race's menu closes (waterfront/race/pause.mjs): 1.5 s of drawn frames, so a look
// can come before its first digit or after its last (on a slow machine the look after the menu closed came after
// it). pt.watchCount(true) notes every digit #race-count shows from then on; pt.watchCount(false) stops and
// returns them: ['3', '2', '1'].
pt.countWatch = { observer: null, digits: [] };
pt.watchCount = (on) => {
  const watch = pt.countWatch;
  watch.observer?.disconnect();
  watch.observer = null;
  if (!on) return watch.digits;
  watch.digits = [];
  const el = document.getElementById('race-count');
  if (!el) return watch.digits;
  const note = () => {
    const text = (el.textContent ?? '').trim();
    if (!el.hidden && getComputedStyle(el).display !== 'none' && /^[1-3]$/.test(text) && watch.digits.at(-1) !== text) watch.digits.push(text);
  };
  watch.observer = new MutationObserver(note);
  watch.observer.observe(el, { attributes: true, attributeFilter: ['hidden', 'class', 'style'], childList: true, characterData: true, subtree: true });
  note();
  return watch.digits;
};
