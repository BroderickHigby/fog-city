// What the player reads: the place and what it is worth, the speed, the boosts in hand and how far it still is. Nothing else in
// the race. After it: the result, the money and the best times.
import { dollars } from './purse.mjs';

const MPH = 2.236936;

const ORDINAL = ['', 'st', 'nd', 'rd'];
export const ordinal = (n) => (n % 100 > 10 && n % 100 < 14 ? 'th' : ORDINAL[n % 10] ?? 'th');
/** 2:07.4. Rounded first: 119.96 seconds are 2:00.0, not 1:60.0. */
export const clock = (seconds) => { const t = Math.round(seconds * 10) / 10; return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`; };

export function createHud(page = document) {
  const $ = (id) => page.getElementById(id), shown = new Map();
  const set = (id, text) => { if (shown.get(id) !== text) { shown.set(id, text); $(id).textContent = text; } };
  const dots = new Map(); let pips = null, boost = null; // (controls.js draws them)
  /** The rows of the board (board.mjs) in `list`. */
  const rows = (list, times) => list.replaceChildren(...times.map(({ rank, name, seconds, me, fresh }) => {
    const row = page.createElement('li'); if (me) row.className = 'me'; if (fresh) row.classList.add('fresh');
    for (const [tag, text] of [['i', rank], ['span', name], ['b', clock(seconds)]]) row.append(Object.assign(page.createElement(tag), { textContent: text }));
    return row;
  }));
  let screen = '';
  return {
    /** Which screen is on: 'load', 'title', 'race', 'finish', 'fail'. */
    show(name) { if (name !== screen) { screen = name; page.body.dataset.screen = name; } },
    get screen() { return screen; },
    loading(part) { $('bar').style.transform = `scaleX(${part.toFixed(3)})`; },
    count(n) {
      const text = n > 0 ? String(n) : '';
      if (shown.get('count') === text) return;
      set('count', text);
      const box = $('count'); box.classList.remove('beat'); if (text) { void box.offsetWidth; box.classList.add('beat'); }
    },
    /** A race begins: only its own drivers have a dot on the way. */
    begin() { for (const dot of dots.values()) dot.remove(); dots.clear(); },
    /** Every drawn frame of the race. `worth`: the money that this place brings now, or null before Go. */
    race(race, speed, worth = null) {
      set('place', String(race.place)); set('nth', ordinal(race.place)); set('speed', String(Math.round(Math.abs(speed) * MPH)));
      set('stake', worth ? dollars(worth, true) : ''); $('stake').classList.toggle('up', worth > 0);
      const { pips: ready, firing } = race.boost; pips ??= [...$('pips').children]; boost ??= $('pips').closest('.shift');
      pips.forEach((pip, i) => pip.classList.toggle('on', i < ready));
      boost.classList.toggle('ready', ready > 0 || firing); boost.classList.toggle('firing', firing);
      const { start, length } = race.course, part = (s) => Math.max(0, Math.min(1, (s - start) / length));
      const put = (key, s) => {
        let dot = dots.get(key);
        if (!dot) { dot = page.createElement('i'); if (key === 'player') dot.className = 'me'; $('way').append(dot); dots.set(key, dot); }
        dot.style.left = (part(s) * 100).toFixed(1) + '%';
      };
      for (const it of race.rivals) put(it.key, it.d.progress.best);
      put('player', race.progress.best);
    },
    /** The money on the first picture and what the race button costs. */
    purse(money, entry) { set('purse', dollars(money)); set('entry', entry ? `for ${dollars(entry)}` : 'Free entry'); },
    /** What it costs to give this race up now. */
    leaving(cost) { for (const id of ['restart', 'leave']) $(id).querySelector('small').textContent = cost ? dollars(-cost) : ''; },
    /** The result. `won`: the money this race brought or took, `money`: what the player has now; `next`: what the button starts. */
    finish(place, seconds, { won = 0, money = 0, next = 'Next race' } = {}) {
      set('end-place', String(place)); set('end-nth', ordinal(place)); set('end-time', clock(seconds));
      set('end-won', won ? dollars(won, true) : ''); $('end-won').classList.toggle('up', won > 0); set('end-purse', dollars(money)); set('again-words', next);
    },
    /** The best times on the result, and `part` of the wait for the next race (0: it waits for a tap). */
    times(list) { rows($('end-board'), list); },
    next(part) { $('again').style.setProperty('--part', part.toFixed(3)); },
    /** The sheet with the best times: [{ words, rows }], one for each way. */
    board(ways) {
      $('board').firstElementChild.replaceChildren(...ways.map((way) => {
        const box = page.createElement('section'), list = page.createElement('ol');
        if (way.rows.length) rows(list, way.rows); else list.append(Object.assign(page.createElement('li'), { className: 'none', textContent: 'No race yet' }));
        box.append(Object.assign(page.createElement('h2'), { textContent: way.words }), list); return box;
      }));
    },
  };
}
