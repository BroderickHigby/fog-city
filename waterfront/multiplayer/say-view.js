// Live multiplayer: the preset messages (protocol.mjs SAY) as buttons. In the panel they are always
// there; over the drive, U opens a strip of them and 1 to 8 says one. The strip closes by itself.
import { SAY } from './protocol.mjs';

const STYLE = `
.mp-say { display: flex; flex-wrap: wrap; gap: 6px; }
#mp-panel .mp-say button { min-height: 32px; padding: 0 10px; font-size: 12px; }
#mp-say { position: absolute; left: 50%; bottom: 150px; transform: translateX(-50%); justify-content: center; width: min(560px, 92vw); padding: 8px 10px;
  background: var(--panel, rgba(15,26,29,.87)); border-bottom: 2px solid #58c7ff; border-radius: 6px; z-index: 6; pointer-events: auto; }
#mp-say[hidden] { display: none; }
#mp-say button { min-height: 32px; padding: 0 10px; color: #f7efde; background: #1c2b2f; border: 1px solid #d9d9c45c; border-radius: 6px; font: inherit; font-size: 13px; cursor: pointer; }
#mp-say b { margin-right: 6px; color: var(--gold, #f7c774); font-weight: 700; }
.mp-say .mp-say-who { flex-basis: 100%; margin: 0 0 2px; color: #c9ecff; font-size: 12px; text-align: center; }
`;
const OPEN_MS = 7_000;
const lines = Object.entries(SAY);

/** Who hears a line, for the strip's top line: everyone else in the room ([names]). */
export function audienceLine(names) {
  if (!names.length) return 'Nobody else is in your room yet.';
  const list = names.length <= 3 ? names.join(', ') : names.slice(0, 3).join(', ') + ' and ' + (names.length - 3) + ' more';
  return 'Everyone in your room hears it: ' + list;
}

/** The strip in the hud. onSay(id). audience(): the names of the others in the room. Returns { buttons(after) for the panel, toggle(), key(k) -> true when it was the strip's, close(), isOpen() }. */
export function createSay({ hud, onSay, audience = () => [] }) {
  const doc = document;
  const style = doc.createElement('style');
  style.textContent = STYLE;
  doc.head.append(style);
  function row(numbered, after) {
    const box = doc.createElement('div');
    const who = doc.createElement('p');
    who.className = 'mp-say-who';
    box.append(who);
    box.className = 'mp-say';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Say to the room');
    lines.forEach(([id, text], k) => {
      const button = doc.createElement('button');
      button.type = 'button';
      if (numbered) { const n = doc.createElement('b'); n.textContent = String(k + 1); button.append(n); }
      button.append(text);
      button.onclick = () => { onSay(id); after?.(); };
      box.append(button);
    });
    return box;
  }
  let timer = null;
  const strip = row(true, close);
  strip.id = 'mp-say';
  strip.hidden = true;
  hud?.append(strip);
  function close() { strip.hidden = true; clearTimeout(timer); }
  function toggle() {
    if (!strip.hidden) { close(); return; }
    strip.querySelector('.mp-say-who').textContent = audienceLine(audience());
    strip.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(close, OPEN_MS);
  }
  return {
    buttons: (after) => row(false, after),
    toggle, close,
    key(k) {
      const line = strip.hidden || !/^[1-9]$/.test(k) ? null : lines[Number(k) - 1];
      if (!line) return false;
      onSay(line[0]);
      close();
      return true;
    },
    isOpen: () => !strip.hidden,
  };
}
