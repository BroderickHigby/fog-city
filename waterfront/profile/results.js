// The small results card after a race: your time, your best and your rank (rank only online).
import { formatTime } from './watch.mjs';

const STYLE = `
.board-result { position: fixed; left: max(14px, env(safe-area-inset-left)); bottom: max(96px, env(safe-area-inset-bottom)); z-index: 30;
  min-width: 210px; max-width: min(320px, calc(100vw - 28px)); padding: 12px 14px; color: #fbf2d9; font-size: 13px;
  background: linear-gradient(110deg, #122329f7, #142428ed); border: 1px solid #d7c49755; border-top: 3px solid var(--gold, #f7c774);
  border-radius: 8px; box-shadow: 0 12px 40px #07151d52; }
.board-result h2 { margin: 0 0 6px; font-size: 13px; letter-spacing: .08em; text-transform: uppercase; color: var(--gold, #f7c774); }
.board-result dl { display: grid; grid-template-columns: auto 1fr; gap: 3px 12px; margin: 0; }
.board-result dt { color: #d5dddb; } .board-result dd { margin: 0; text-align: right; font: 600 13px Menlo, monospace; }
.board-result p { margin: 8px 0 0; color: #d5dddb; font-size: 12px; }
`;

export function createResultsCard({ parent = document.body, holdMs = 12_000 } = {}) {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.append(style);
  const card = document.createElement('section');
  card.className = 'board-result';
  card.setAttribute('role', 'status');
  card.setAttribute('aria-label', 'Race result');
  card.hidden = true;
  parent.append(card);
  let timer = 0;

  return {
    element: card,
    /** { courseName, timeMs, bestMs, improved, rank, of, note } */
    show(r) {
      const rows = [['Your time', formatTime(r.timeMs)], ['Best', formatTime(r.bestMs) + (r.improved ? ' · new' : '')]];
      if (r.rank) rows.push(['Rank', `#${r.rank} of ${r.of}`]);
      const h = document.createElement('h2');
      h.textContent = r.courseName ?? 'Race result';
      const dl = document.createElement('dl');
      for (const [k, v] of rows) {
        const dt = document.createElement('dt'), dd = document.createElement('dd');
        dt.textContent = k; dd.textContent = v;
        dl.append(dt, dd);
      }
      const children = [h, dl];
      if (r.note) { const p = document.createElement('p'); p.textContent = r.note; children.push(p); }
      card.replaceChildren(...children);
      card.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(() => { card.hidden = true; }, holdMs);
    },
  };
}
