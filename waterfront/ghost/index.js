// Ghost races for the waterfront game: race the recorded run of the next driver ahead of you on
// the leaderboard, of the course leader, or of your own best. Every race is recorded; your best
// run per course is kept on this device and, when the board takes the time, sent to it.
//
// Hook (waterfront/main.js): const ghosts = attachGhosts({ scene, race }) once the race exists;
// ghosts.tick(car) after race.tick(...) and ghosts.frame(alpha, viewer) after race.frame(...).
// The leaderboard (waterfront/profile) hands over its client with ghosts.useBoard(client, panel).
import { createGhostRace } from './race.mjs';
import { GHOST_CHOICES, createGhostShelf } from './run.mjs';
import { createGhostView } from './view.js';

// (a small pill hung under the race's status bar, so the bar keeps its width beside the Photo and Menu buttons)
const STYLE = `
#race-ghost { position: absolute; top: calc(100% + 2px); left: 50%; transform: translateX(-50%); padding: 3px 9px; white-space: nowrap;
  font: 600 11px/1 Menlo, monospace; color: #9fe8ff; background: #101d22e0; border: 1px solid #9fe8ff55; border-radius: 999px; }
#race-ghost.ahead { color: #9ff0b4; border-color: #9ff0b455; } #race-ghost.behind { color: #ffb3a1; border-color: #ffb3a155; }
#race-ghost[hidden] { display: none; }
/* (the sign of the next turn stands where the pill hangs: it makes room, or a turn hides the time against the ghost) */
body:has(#race-ghost:not([hidden])) #race-turn { top: 80px; }
body:has(#race-ghost:not([hidden])) #race-recovery { top: 126px; }
`;

function createGhostLine() {
  const host = document.getElementById('race-status');
  if (!host) return { show() {}, hide() {} };
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.append(style);
  const span = Object.assign(document.createElement('span'), { id: 'race-ghost', hidden: true });
  host.append(span);
  let text = '', tone = null;
  return {
    show(t, k) {
      if (t !== text) { span.textContent = t; text = t; }
      if (k !== tone) { span.className = k ?? ''; tone = k; }
      span.hidden = false;
    },
    hide() { span.hidden = true; },
  };
}

export function attachGhosts({ scene, race }) {
  let storage = null;
  try { storage = localStorage; } catch { /* private mode: ghosts last this page only */ }
  const shelf = createGhostShelf(storage);
  const view = createGhostView({ scene });
  let client = null;
  const ghosts = createGhostRace({ race, shelf, view, line: createGhostLine(), board: () => client });
  return {
    ...ghosts,
    shelf,
    /** The leaderboard's client, and its panel in the start menu: the choice of ghost goes in it. */
    useBoard(boardClient, panel = null) {
      client = boardClient;
      if (!panel) return;
      const select = Object.assign(document.createElement('select'), { ariaLabel: 'Ghost to race' });
      for (const c of GHOST_CHOICES) select.append(Object.assign(document.createElement('option'), { value: c.id, textContent: 'Ghost: ' + c.label }));
      select.value = shelf.choice;
      select.addEventListener('change', () => { shelf.choice = select.value; });
      const row = Object.assign(document.createElement('div'), { className: 'row' });
      row.append(select);
      (panel.querySelector('ol') ?? panel.querySelector('summary'))?.after(row);
    },
    info: () => ({ choice: shelf.choice, ...ghosts.info(), view: view.info() }),
  };
}
