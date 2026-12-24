// What a block driven for the first time tells the rest of the game (waterfront/streets-driven): the events for
// the bus, the notes for the HUD and the cash for the wallet. Pure: no DOM; the caller sends them off.
//
// The HUD stays quiet (owner, 2026-12-24: less on the screen). A new block says nothing, and nor does the first block of a
// new street: the game's own street sign names it, and the event feeds XP and gigs. The notes are for what is done:
//   Every block of Lombard St    a street finished, when it is a street of some length (rules STREET_NEWS)
//   Marina 25% driven            a district milestone with its cash; "every block driven" at 100% is a big note
//   1% of San Francisco driven   a city milestone with its cash
// Cash only at milestones, each under a wallet id that is unique for ever ('streets:district:marina:25').
import { CITY_STEPS, DISTRICT_STEPS, milesOf, nextStep } from './rules.mjs';

const dollars = (cents) => '$' + String(Math.round(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const groups = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/**
 * news: what tally.add() returned; stats: tally.stats() after it; money, count: the game's formats (loops/ui.js).
 * Returns { events: [{ type, detail }], notes: [note for hud-notes], pay: [{ id, cents }] }.
 */
export function tellBlock(news, stats, { money = dollars, count = groups } = {}) {
  const events = [{ type: 'street', detail: { id: news.id, name: news.name, district: news.district, metres: news.metres, newName: news.newName } }];
  const notes = [], pay = [];
  const district = news.district ? stats.districts.list.find((d) => d.id === news.district) : null;

  if (news.street?.news) {
    const s = news.street;
    notes.push({
      kind: 'street', key: 'street-done', tone: 'mint', glyph: '✓', priority: 1,
      title: (s.free ? 'All of ' : 'Every block of ') + s.name,
      line: (stats.streets.done === 1 ? '1 street' : count(stats.streets.done) + ' streets') + ' done',
    });
  }
  if (news.districtSteps.length && district) {
    let cents = 0;
    for (const { step, cents: c } of news.districtSteps) {
      events.push({ type: 'district', detail: { district: news.district, percent: step } });
      if (c > 0) { pay.push({ id: 'streets:district:' + news.district + ':' + step, cents: c }); cents += c; }
    }
    const top = news.districtSteps[news.districtSteps.length - 1].step, next = nextStep(DISTRICT_STEPS, top);
    notes.push(top >= 100
      ? { kind: 'district', tone: 'gold', glyph: '★', priority: 2, title: district.name + ': every block driven', line: '+' + money(cents) + ' · ' + count(stats.districts.done) + ' of ' + count(stats.districts.total) + ' districts done' }
      : { kind: 'district', tone: 'gold', glyph: '%', priority: 1, title: district.name + ' ' + top + '% driven', line: '+' + money(cents) + ' · next at ' + next + '%' });
  }
  if (news.citySteps.length) {
    let cents = 0;
    for (const { step, cents: c } of news.citySteps) if (c > 0) { pay.push({ id: 'streets:city:' + step, cents: c }); cents += c; }
    const top = news.citySteps[news.citySteps.length - 1].step, next = nextStep(CITY_STEPS, top);
    notes.push({
      kind: 'district', tone: 'gold', glyph: '★', priority: top >= 25 ? 2 : 1,
      title: top >= 100 ? 'Every street in San Francisco driven' : top + '% of San Francisco driven',
      line: '+' + money(cents) + ' · ' + (next ? milesOf(stats.city.driven, stats.city.metres) : count(stats.city.blocks) + ' blocks'),
    });
  }
  return { events, notes, pay };
}
