// What the player reads: the place, the speed, the boosts in hand and how far it still is. Nothing else in the race.
const MPH = 2.236936;

const ORDINAL = ['', 'st', 'nd', 'rd'];
export const ordinal = (n) => (n % 100 > 10 && n % 100 < 14 ? 'th' : ORDINAL[n % 10] ?? 'th');
/** 2:07.4. Rounded first: 119.96 seconds are 2:00.0, not 1:60.0. */
export const clock = (seconds) => { const t = Math.round(seconds * 10) / 10; return `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`; };

export function createHud(page = document) {
  const $ = (id) => page.getElementById(id), shown = new Map();
  const set = (id, text) => { if (shown.get(id) !== text) { shown.set(id, text); $(id).textContent = text; } };
  const pips = [...$('pips').children], dots = new Map();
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
    /** Every drawn frame of the race. */
    race(race, speed) {
      set('place', String(race.place)); set('nth', ordinal(race.place)); set('speed', String(Math.round(Math.abs(speed) * MPH)));
      const { pips: ready, firing } = race.boost;
      pips.forEach((pip, i) => pip.classList.toggle('on', i < ready));
      $('boost').classList.toggle('ready', ready > 0 || firing); $('boost').classList.toggle('firing', firing);
      const { start, length } = race.course, part = (s) => Math.max(0, Math.min(1, (s - start) / length));
      const put = (key, s) => {
        let dot = dots.get(key);
        if (!dot) { dot = page.createElement('i'); if (key === 'player') dot.className = 'me'; $('way').append(dot); dots.set(key, dot); }
        dot.style.left = (part(s) * 100).toFixed(1) + '%';
      };
      for (const it of race.rivals) put(it.key, it.d.progress.best);
      put('player', race.progress.best);
    },
    /** The result. `best`: the best time so far (seconds), or null after the first race; `record`: this race beat it; `next`: what the button starts. */
    finish(place, seconds, { best = null, record = false, next = 'Race again' } = {}) {
      set('end-place', String(place)); set('end-nth', ordinal(place)); set('end-time', clock(seconds));
      set('end-best', record ? 'Your best time' : best ? `Best ${clock(best)}` : ''); $('end-best').classList.toggle('record', record); set('again', next);
    },
  };
}
