// The daily shift and the album as a scenario reads them (view.extra.daily, view.extra.album). Looks only:
// the scenarios press the buttons and keys themselves. Runs in the page after page.js, with `pt` in reach.
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
const shown = (el) => { if (!el || !el.isConnected) return false; const b = el.getBoundingClientRect(), cs = getComputedStyle(el); return b.width > 0 && b.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05; };
const focusName = () => { const a = document.activeElement; if (!a || a === document.body) return 'body'; return (a.id ? '#' + a.id : a.tagName.toLowerCase()) + (a.className && typeof a.className === 'string' ? '.' + a.className.split(' ')[0] : '') + ' ' + (text(a) ?? '').slice(0, 30); };
const box = (el) => { if (!shown(el)) return null; const b = el.getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; };

pt.views.daily = () => {
  const d = globalThis.__daily?.info();
  if (!d) return null;
  const card = document.querySelector('.daily-card'), sheet = document.querySelector('.daily-sheet');
  const toast = document.getElementById('daily-toast');
  return {
    day: d.day, rule: d.rule, version: d.shift?.version ?? null, start: d.shift?.start ?? null, error: d.error,
    fares: d.shift?.fares.map((f) => ({ pickup: f.pickup, drop: f.drop, metres: f.metres, clock: f.clock, fareCents: f.fareCents })) ?? null,
    course: d.shift?.race.course ?? null, run: d.run, sheet: d.sheet, result: d.result, streak: d.streak, beacon: d.beacon,
    record: { lastDay: d.record.lastDay, streak: d.record.streak, longest: d.record.longest, streakFrom: d.record.streakFrom, days: d.record.days, attempts: d.record.attempts, paid: d.record.paid, claimed: d.record.claimed },
    card: card && { shown: shown(card), inMore: Boolean(card.closest('.mc-more')), text: text(card), go: text(card.querySelector('button.go')), goDisabled: Boolean(card.querySelector('button.go')?.disabled), streak: text(card.querySelector('.daily-streak')) },
    sheetText: sheet ? text(sheet) : null, sheetKind: sheet?.dataset.kind ?? null,
    hud: shown(document.getElementById('daily-hud')) ? text(document.getElementById('daily-hud')) : null,
    toast: toast && Number(getComputedStyle(toast).opacity) > 0.05 ? text(toast) : null,
    unlocks: (() => { try { return JSON.parse(localStorage.getItem('fog-city-unlocks.v1') ?? 'null'); } catch { return null; } })(),
    focus: focusName(), introShown: shown(document.getElementById('intro')), moreOpen: shown(document.querySelector('#intro .mc-more')),
  };
};

pt.views.album = () => {
  const a = globalThis.__album?.info();
  if (!a) return null;
  const guide = document.querySelector('#album-photo .guide'), result = document.querySelector('#album-photo .result');
  return {
    open: a.open, photo: a.photo, page: a.page, found: a.found, total: a.total, pages: a.pages, last: a.last && { ids: a.last.ids, newly: a.last.newly, cents: a.last.cents, found: a.last.found },
    storage: a.storage, blobs: a.blobs, guideId: a.guide, cam: a.cam,
    guide: shown(guide) ? text(guide) : null, match: Boolean(document.querySelector('#album-photo.match')),
    result: result ? { text: text(result), box: box(result) } : null,
    book: a.open ? { title: text(document.querySelector('#album h2')), count: text(document.querySelector('#album .count strong')), found: document.querySelectorAll('#album .card:not(.empty)').length, empty: document.querySelectorAll('#album .card.empty').length,
      imgs: [...document.querySelectorAll('#album .card:not(.empty) img')].map((i) => Boolean(i.getAttribute('src'))) } : null,
    introBtn: text(document.getElementById('album-intro')), introBtnShown: shown(document.getElementById('album-intro')),
    menuBtn: text(document.getElementById('album-menu')), hudBtn: box(document.getElementById('album-photo-btn')),
    focus: focusName(),
  };
};

/** Boxes of the controls a notice must not cover, and of the notices: the HUD's own buttons and the touch pads. */
pt.views.covers = () => {
  const controls = ['#menu', '#album-photo-btn', '.touch-pad', '#touch-controls', '#sticky-next'].flatMap((q) => [...document.querySelectorAll(q)]).filter(shown).map((el) => ({ q: el.id || el.className, ...box(el) }));
  const notices = ['#daily-toast', '#album-toast', '#album-guide', '#album-photo .result', '.daily-sheet'].flatMap((q) => [...document.querySelectorAll(q)]).filter(shown).map((el) => ({ q: el.id || el.className, ...box(el) }));
  return { controls, notices };
};
