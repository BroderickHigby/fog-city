// The panel of the microphone button: record (or type), read and correct the words, send. Nothing is sent
// before Send, except the sound to our own server, which answers with its words and does not keep it.
import { CLIP_MS, canSend, clock, joined } from './setup.mjs';
import { canRecord, startRecording } from './record.mjs';

const LIST = 'https://github.com/BroderickHigby/fog-city/issues?q=' + encodeURIComponent('is:issue label:"from players"');
const CSS = `
#ask-panel { position: fixed; z-index: 36; box-sizing: border-box; top: 74px; right: 22px; width: min(340px, calc(100vw - 24px)); max-height: calc(100dvh - 88px); overflow-y: auto; overscroll-behavior: contain;
  display: grid; gap: 10px; padding: 14px; color: var(--ink, #f8f1df); background: #0e181bfa; border: 1px solid #d9d9c445; border-radius: 10px; box-shadow: 0 10px 40px #02080a8c; font: 14px/1.45 system-ui, sans-serif; pointer-events: auto; }
#ask-panel[hidden] { display: none; }
#ask-panel h2 { margin: 0; padding-right: 40px; font: 700 16px/1.3 system-ui, sans-serif; }
#ask-panel p { margin: 0; color: #b9c6c1; font-size: 12px; }
#ask-panel a { color: #f3cf91; }
#ask-panel button { min-height: 44px; padding: 0 14px; color: #f7efde; background: #27383c; border: 1px solid #78898588; border-radius: 6px; font: 700 14px/1.2 system-ui, sans-serif; cursor: pointer; }
#ask-panel button:disabled { opacity: .5; cursor: default; }
#ask-panel .ask-x { position: absolute; top: 4px; right: 4px; min-width: 44px; padding: 0; background: none; border: 0; color: #b9c6c1; font-size: 20px; }
#ask-panel .ask-rec i { display: inline-block; width: 10px; height: 10px; margin-right: 8px; border-radius: 50%; background: #ff5b5b; }
#ask-panel .ask-rec.on { border-color: #ff5b5b; background: #4a1b1b; font-variant-numeric: tabular-nums; }
#ask-panel .ask-rec.on i { border-radius: 2px; animation: ask-pulse 1s ease-in-out infinite alternate; }
@keyframes ask-pulse { to { opacity: .35; } }
@media (prefers-reduced-motion: reduce) { #ask-panel .ask-rec.on i { animation: none; } }
#ask-panel textarea { box-sizing: border-box; width: 100%; min-height: 76px; padding: 9px 10px; resize: vertical; color: #f8f1df; background: #233337; border: 1px solid #85928c99; border-radius: 6px; font: 16px/1.4 system-ui, sans-serif; }
#ask-panel :is(button, textarea, a):focus-visible { outline: 2px solid var(--gold, #f7c774); outline-offset: 2px; }
#ask-panel .ask-send { color: #16272b; background: var(--gold, #f7c774); border-color: var(--gold, #f7c774); }
#ask-panel .ask-say { min-height: 1.4em; color: var(--gold, #f7c774); font-size: 13px; }
#ask-panel .ask-say.bad { color: #ffb3a1; }
@media (pointer: coarse) { #ask-panel { top: calc(var(--pad-top, 10px) + 52px); right: var(--pad-right, 12px); max-height: calc(100dvh - var(--pad-top, 10px) - 60px); } }
@media (pointer: coarse) and (max-height: 480px) { #ask-panel { gap: 7px; padding: 10px 12px; width: min(430px, calc(100vw - 24px)); } #ask-panel textarea { min-height: 50px; } }
`;
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

export function createPanel({ server, game, buttons }) {
  document.head.append(el('style', { textContent: CSS }));
  const recordText = el('span'), record = el('button', { type: 'button', className: 'ask-rec' }, el('i', { ariaHidden: 'true' }), recordText);
  const words = el('textarea', { id: 'ask-words', maxLength: 600, rows: 3, ariaLabel: 'Your request' });
  const send = el('button', { type: 'button', className: 'ask-send', textContent: 'Send' });
  const say = el('p', { className: 'ask-say', role: 'status' });
  const close = el('button', { type: 'button', className: 'ask-x', textContent: '×', ariaLabel: 'Close' });
  const panel = el('section', { id: 'ask-panel', hidden: true, role: 'dialog', ariaLabel: 'Say what you want in the game' },
    el('h2', { textContent: 'What do you want in Fog City?' }), close, record, words,
    el('p', { className: 'ask-public' }, 'Your words are public: they go on our ', el('a', { href: LIST, target: '_blank', rel: 'noopener noreferrer', textContent: 'list of requests' }),
      '. Leave out names and private details. ', el('a', { href: './privacy/#requests', target: '_blank', rel: 'noopener', textContent: 'Privacy' })),
    send, say);
  document.body.append(panel);

  // busy: null, 'mic' (waiting for the microphone), 'recording', 'hearing' or 'sending'
  let busy = null, tape = null, ticker = null, spoken = false, from = null, visit = 0;
  const tell = (text = '', bad = false) => { say.textContent = text; say.classList.toggle('bad', bad); };
  const mic = canRecord();
  function paint() {
    const on = busy === 'recording';
    record.hidden = !mic;
    record.classList.toggle('on', on);
    record.disabled = busy !== null && !on;
    if (!on) recordText.textContent = busy === 'hearing' ? 'Writing it down…' : busy === 'mic' ? 'Waiting for the microphone…' : words.value.trim() ? 'Record more' : 'Record';
    words.placeholder = mic ? 'Or type it here' : 'Type it here';
    words.readOnly = busy === 'sending';
    send.disabled = busy !== null || !canSend(words.value);
    send.textContent = busy === 'sending' ? 'Sending…' : 'Send';
  }

  /** One question to the server: its answer, or an Error with a line for the player. */
  async function ask(path, type, body) {
    let res, data;
    try {
      res = await fetch(server + path, { method: 'POST', headers: { 'content-type': type }, body, signal: AbortSignal.timeout(30_000) });
      data = await res.json();
    } catch { throw Error('No connection to our server. Your words are still here: try again.'); }
    if (!res.ok) throw Error(data?.message ?? 'That did not work. Please try again.');
    return data;
  }

  async function startTalking() {
    const mine = visit;
    busy = 'mic'; tell(); paint();
    try { tape = await startRecording(); } catch (error) {
      if (mine !== visit) return;
      busy = null; paint();
      tell(error?.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it in your browser, or type your request.' : 'We found no microphone. Type your request instead.', true);
      words.focus();
      return;
    }
    if (mine !== visit) { tape.cancel(); tape = null; return; } // (closed while the browser asked)
    busy = 'recording'; game.hush(true);
    const began = performance.now(), tick = () => { recordText.textContent = `Stop · ${clock(performance.now() - began)} of ${clock(CLIP_MS)}`; };
    tick(); ticker = setInterval(tick, 250); paint();
    const sound = await tape.done;
    clearInterval(ticker); tape = null; game.hush(false);
    if (mine !== visit || !sound) return;
    busy = 'hearing'; paint();
    try {
      const heard = await ask('/transcribe', sound.type, sound);
      if (mine !== visit) return;
      words.value = joined(words.value, heard.words);
      spoken = true; tell('Did we get that right? Fix it here, then send.');
    } catch (error) { if (mine === visit) tell(error.message, true); }
    if (mine !== visit) return;
    busy = null; paint();
    (send.disabled ? record : send).focus();
  }

  async function sendWords() {
    const mine = visit;
    busy = 'sending'; tell(); paint();
    try {
      await ask('/requests', 'application/json', JSON.stringify({ words: words.value, how: spoken ? 'voice' : 'typed', ...game.get() }));
      words.value = ''; spoken = false;
      if (mine === visit) tell('Thank you! It will be on the list within the hour.');
    } catch (error) { if (mine === visit) tell(error.message, true); }
    if (mine !== visit) return;
    busy = null; paint();
    close.focus();
  }

  const api = {
    isOpen: () => !panel.hidden,
    open(button) {
      from = button; panel.hidden = false;
      game.letGo();
      for (const b of buttons) b.setAttribute('aria-expanded', 'true');
      tell(); paint();
      (mic ? record : words).focus({ preventScroll: true });
    },
    /** Ends a recording and drops its sound; typed words stay for the next time. back: the focus goes back to the game. */
    close(back = true) {
      if (panel.hidden) return;
      visit++; tape?.cancel(); tape = null; busy = null;
      panel.hidden = true;
      for (const b of buttons) b.setAttribute('aria-expanded', 'false');
      if (back) (from?.id === 'ask-intro' ? from : document.getElementById('world'))?.focus({ preventScroll: true });
    },
  };
  record.onclick = () => { if (tape) tape.stop(); else startTalking(); };
  send.onclick = sendWords;
  close.onclick = () => api.close();
  words.addEventListener('input', () => { if (!busy) { tell(); paint(); } });
  // (typing must not drive the car)
  for (const type of ['keydown', 'keyup', 'keypress']) panel.addEventListener(type, (e) => { e.stopPropagation(); if (type === 'keydown' && e.key === 'Escape') { e.preventDefault(); api.close(); } });
  addEventListener('pagehide', () => api.close(false));
  return api;
}
