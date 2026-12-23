// Page part of the race scenarios (scenarios/races.mjs): what a player sees of a race on the page.
// view.extra.raceUi: the Start race button, the course list, the result card and its buttons, the notice.
// Runs in the page with `pt` in reach (session.mjs addonScript). It only looks: it does not act.
pt.views.raceUi = () => {
  const $ = (id) => document.getElementById(id);
  const shown = (el) => Boolean(el && !el.hidden && el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none');
  const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
  const start = $('race-start'), list = $('race-courses'), card = $('race-card');
  return {
    // (on a desktop the button is drawn only on a touch screen: style.css hides it, T is the way; `shown` is its own state)
    button: start ? { shown: !start.hidden, drawn: shown(start), disabled: Boolean(start.disabled), label: text(start) } : null,
    list: shown(list) ? [...list.querySelectorAll('button')].map((b) => text(b)) : null,
    card: shown(card) ? { title: text($('race-card-title')), text: text($('race-card-text')), lines: [...($('race-card-lines')?.children ?? [])].map((r) => text(r)) } : null,
    actions: shown($('race-actions')),
    notice: shown($('notice')) ? text($('notice')) : null,
    count: shown($('race-count')) ? text($('race-count')) : null,
    menuOpen: shown($('options')),
  };
};
