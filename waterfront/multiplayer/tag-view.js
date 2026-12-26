// Live multiplayer, tag: the offer, the line over the drive (who is it, which way, how far, the time) and the result.
import { ordinal } from './protocol.mjs';
import { clock } from './tag-cue.mjs';

import { distanceText } from '../units.mjs';
import { withKey } from '../key-names.mjs';
const STYLE = `
#mp-tag { position: absolute; top: 122px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 12px; padding: 7px 14px; white-space: nowrap;
  background: var(--panel, rgba(15,26,29,.87)); border-bottom: 3px solid #8de36b; border-radius: 4px; color: #fff4d7; font-size: 14px; font-variant-numeric: tabular-nums; pointer-events: none; }
#mp-tag.it { border-color: #ff7a59; }
#mp-tag[hidden] { display: none; }
#mp-tag b { font: 700 18px/1 'Avenir Next', sans-serif; color: #8de36b; }
#mp-tag.it b { color: #ff9d82; }
#mp-tag i { display: inline-block; width: 0; height: 0; border: 7px solid transparent; border-bottom: 14px solid currentColor; border-top: 0; }
#mp-tag i[hidden] { display: none; }
#mp-tag time { font: 600 13px/1 Menlo, monospace; color: #c3d1c2; }
@media (max-width: 720px) { #mp-tag { top: calc(190px + env(safe-area-inset-top, 0px)); gap: 8px; padding: 5px 10px; font-size: 12px; } #mp-tag b { font-size: 14px; } }
`;
const el = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };

/** on: { start(), join(), leave() } (each returns { ok, message? }), skip(). say(text, bad): the panel's note. */
export function createTagView({ hud, on, say }) {
  document.head.append(el('style', { textContent: STYLE }));
  const head = el('b'), arrow = el('i'), where = el('span'), time = el('time');
  const line = el('div', { id: 'mp-tag', hidden: true }, head, arrow, where, time);
  const title = el('small', { textContent: 'TAG' }), text = el('p'), list = el('ol');
  const join = el('button', { type: 'button', className: 'main', textContent: withKey('Join', 'Y') }), skip = el('button', { type: 'button', textContent: withKey('Skip', 'N') });
  const again = el('button', { type: 'button', className: 'main', textContent: 'Play again' }), shut = el('button', { type: 'button', textContent: 'Close' });
  const row = el('div', { className: 'row' }, join, skip, again, shut);
  row.style.marginTop = '8px';
  const card = el('div', { className: 'mp-card', id: 'mp-tag-card', hidden: true, role: 'status' }, title, text, list, row);
  hud?.append(line, card);
  const act = (fn, note) => { const r = fn(); if (r?.ok === false) note(r.message); return r; };
  const onCard = (m) => { text.textContent = m; };
  join.onclick = () => act(on.join, onCard);
  again.onclick = () => act(on.start, onCard);
  skip.onclick = () => on.skip();
  let closed = null, shown = '';
  shut.onclick = () => { closed = shown; card.hidden = true; };

  // (the panel's row: one button that starts, joins or leaves)
  const button = el('button', { type: 'button', textContent: 'Play tag' }), note = el('p', { className: 'quiet-text' });
  let mode = 'start';
  button.onclick = () => act(on[mode], (m) => say(m, true));

  return {
    panel: [el('h3', { textContent: 'Tag' }), el('div', { className: 'row' }, button), note],
    /** view: the room's game; me; inIt: this player is in it; skipped: they said no; blocked: why they cannot join, or null; now; busy: a race card is up. */
    set({ view, me, inIt, skipped, blocked, now, busy }) {
      const live = view.phase === 'wait' || view.phase === 'on', n = live ? view.in.length : 0;
      mode = inIt ? 'leave' : live ? 'join' : 'start';
      button.textContent = inIt ? 'Leave tag' : live ? 'Join tag' : 'Play tag';
      note.textContent = live ? n + (n === 1 ? ' driver is' : ' drivers are') + ' playing.' : 'One driver is it. Touch another car to pass it on. The longest free wins.';
      let key = '', body = '';
      if (busy) key = '';
      else if (view.phase === 'result' && view.rows.some((r) => r.i === me)) {
        key = 'result:' + view.id;
        const own = view.rows.find((r) => r.i === me);
        body = own.place === 1 ? 'You win! Free for ' + clock(own.free) + '.' : 'You came ' + ordinal(own.place) + ' of ' + view.rows.length + '.';
      } else if (view.phase === 'wait' && inIt) { key = 'wait:' + view.id; body = 'Waiting for another driver. ' + clock(view.until - now); }
      else if (live && !inIt && !skipped) { key = 'offer:' + view.id + ':' + view.byName + (blocked ? ':blocked' : ''); body = view.byName + ' is playing tag. ' + (blocked ?? 'Join any time.'); }
      const kind = key.split(':')[0], fresh = key !== shown;
      shown = key;
      card.hidden = !key || closed === key;
      if (card.hidden || (!fresh && kind !== 'wait')) return;
      text.textContent = body;
      join.hidden = kind !== 'offer' || Boolean(blocked); skip.hidden = kind !== 'offer';
      again.hidden = kind !== 'result'; shut.hidden = kind === 'offer';
      list.replaceChildren(...(kind === 'result' ? view.rows.map((r) => el('li', { className: r.i === me ? 'me' : '' }, el('span', { textContent: ordinal(r.place) }), el('span', { textContent: r.name }), el('span', { textContent: clock(r.free) }))) : []));
    },
    /** Each frame: tag-cue.mjs tagCue(), or null. */
    cue(c) {
      line.hidden = !c;
      if (!c) return;
      line.className = c.it ? 'it' : '';
      head.textContent = c.it ? 'You are it' : 'Free ' + clock(c.free);
      arrow.hidden = !c.target;
      if (c.target) arrow.style.transform = 'rotate(' + c.target.turn.toFixed(2) + 'rad)';
      const far = c.target ? c.target.name + ' · ' + distanceText(c.target.metres) : '';
      where.textContent = c.it ? (c.wait > 0 ? 'Go in ' + Math.ceil(c.wait / 1000) + ' · ' + far : 'Touch ' + far) : 'Get away from ' + far;
      time.textContent = clock(c.left);
    },
    info: () => ({ line: line.hidden ? null : line.textContent, card: card.hidden ? null : text.textContent, button: button.textContent }),
  };
}
