// Progress S5: the rival cards of the garage's Rivals tab. Each card shows the rival's car as an
// outline until it is won (then in the rival's paint), "Beaten 2 of 3", and the rematch offer with
// its button while it is open. Loaded with the garage, never at boot.
import { STORIES, RIVAL_IDS, rivalCard } from './rivals-story.mjs';
import { itemOf } from './catalog.mjs';

// Side silhouettes (viewBox 0 0 200 80, nose to the right): body path, the two wheel centres.
const SHAPES = {
  'foschia-spider': { d: 'M14 56 L16 42 L30 38 L62 34 L78 27 L82 38 L112 38 L124 27 L142 38 L176 43 L190 51 L190 56 Z', w: [50, 160] },
  'riptide-spider': { d: 'M14 56 L18 46 L46 41 L74 30 L104 29 L124 38 L170 42 L188 48 L190 56 Z', w: [50, 160] },
  'longshore-roadster': { d: 'M12 56 L14 45 L50 40 L80 31 L108 31 L130 39 L172 43 L188 49 L189 56 Z', w: [48, 158] },
  'taxi-sedan': { d: 'M10 56 L12 42 L44 38 L64 22 L130 22 L150 37 L184 41 L190 56 Z', w: [46, 156] },
  sedan: { d: 'M10 56 L12 42 L46 38 L66 23 L128 23 L148 37 L184 41 L190 56 Z', w: [46, 156] },
  'compact-hatch': { d: 'M22 56 L22 30 L44 18 L118 18 L140 34 L176 39 L180 56 Z', w: [52, 150] },
  'utility-suv': { d: 'M10 58 L10 22 L28 12 L136 12 L152 30 L186 34 L190 58 Z', w: [44, 158] },
  'short-pickup': { d: 'M8 58 L8 36 L84 36 L84 14 L134 14 L150 32 L186 36 L190 58 Z', w: [42, 158] },
};

/** An SVG of a car side: outlined (not won) or painted. */
export function carSilhouette(model, paint, won) {
  const s = SHAPES[model] ?? SHAPES.sedan;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 200 80');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('pg-car', won ? 'won' : 'outline');
  const body = document.createElementNS(ns, 'path');
  body.setAttribute('d', s.d);
  body.setAttribute('fill', won ? paint : 'none');
  body.setAttribute('stroke', won ? 'rgba(0,0,0,.35)' : 'currentColor');
  body.setAttribute('stroke-width', won ? '1.5' : '2');
  body.setAttribute('stroke-dasharray', won ? '' : '5 4');
  body.setAttribute('stroke-linejoin', 'round');
  svg.append(body);
  for (const cx of s.w) {
    const tyre = document.createElementNS(ns, 'circle');
    tyre.setAttribute('cx', cx); tyre.setAttribute('cy', 58); tyre.setAttribute('r', 13);
    tyre.setAttribute('fill', won ? '#16181b' : 'none');
    tyre.setAttribute('stroke', 'currentColor'); tyre.setAttribute('stroke-width', '2');
    if (!won) tyre.setAttribute('stroke-dasharray', '5 4');
    svg.append(tyre);
  }
  return svg;
}

/**
 * The Rivals tab into `root`. `rivals`: the store's rivals; `ctx.courseName(id)`; `ctx.startRematch(id)`
 * (only in the game; from the start menu the button says where to find the rematch).
 */
export function renderRivals(root, rivals, ctx) {
  const cards = RIVAL_IDS.map((id) => {
    const story = STORIES[id], card = rivalCard(id, rivals[id]), car = itemOf('car', story.car);
    const el = document.createElement('article');
    el.className = 'pg-rival' + (card.won ? ' won' : '') + (card.offer ? ' offer' : '');
    el.dataset.rival = id;
    el.style.setProperty('--rival', car.paint);
    const head = document.createElement('div');
    head.className = 'pg-rival-head';
    head.append(Object.assign(document.createElement('strong'), { textContent: story.name }), Object.assign(document.createElement('small'), { textContent: story.style }));
    const pic = document.createElement('div');
    pic.className = 'pg-rival-car';
    pic.append(carSilhouette(car.model, car.paint, card.won));
    const meter = document.createElement('div');
    meter.className = 'pg-beats';
    meter.setAttribute('aria-label', card.beatenText);
    for (let i = 0; i < 3; i++) meter.append(Object.assign(document.createElement('i'), { className: i < Math.min(3, rivals[id]?.beats ?? 0) ? 'on' : '' }));
    meter.append(Object.assign(document.createElement('span'), { textContent: card.won ? 'Rematch won' : card.beatenText }));
    const line = document.createElement('p');
    line.className = 'pg-line';
    line.textContent = card.won ? '“' + story.won + '”' : card.step >= 1 ? '“' + story.first + '”' : 'Finish ahead of ' + story.name.split(' ')[0] + ' in any race.';
    el.append(head, pic, meter, line);
    if (card.won) el.append(Object.assign(document.createElement('p'), { className: 'pg-prize', textContent: car.name + ' is in your garage' }));
    else if (card.offer) {
      const b = document.createElement('button');
      b.className = 'pg-primary';
      b.dataset.action = 'rematch';
      b.textContent = ctx.startRematch ? 'Race the rematch · ' + ctx.courseName(card.home) : 'Rematch ready · ' + ctx.courseName(card.home);
      b.disabled = !ctx.startRematch;
      b.addEventListener('click', () => ctx.startRematch?.(id));
      el.append(b, Object.assign(document.createElement('small'), { className: 'pg-note', textContent: card.tries ? 'Tried ' + card.tries + (card.tries === 1 ? ' time' : ' times') + '. No stake: a loss costs nothing.' : 'One against one, at full pace. No stake.' }));
    } else el.append(Object.assign(document.createElement('p'), { className: 'pg-prize dim', textContent: 'Win the rematch to take this car' }));
    return el;
  });
  root.replaceChildren(...cards);
}
