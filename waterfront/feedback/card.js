// The request card under the mic button (issue 721): ask first, record up to 30 s, let the player
// check or edit the words, then send. Loaded on the first press of the button.
//
// The microphone is asked for only when the player presses Record (test 2). While the card is open
// its keys never reach the car (test 3). No player text is ever put in innerHTML.
import { checkRequest, kindFromSpeech, LIMITS, scrubPersonal, tidy } from './text.mjs';

const KINDS = [['bug', 'Report a bug'], ['feature', 'Ask for a feature'], ['question', 'Ask a question']];

const STYLE = `
#feedback-card { position: absolute; top: 70px; right: 22px; width: 340px; max-width: calc(100vw - 24px); z-index: 30;
  display: flex; flex-direction: column; gap: 10px; padding: 14px; pointer-events: auto;
  color: #f7efde; background: var(--panel, #142124ee); border: 1px solid #d9d9c45c; border-radius: 8px;
  box-shadow: 0 10px 30px #0008; font-size: 13px; line-height: 1.45; }
#feedback-card[hidden] { display: none; }
#feedback-card h2 { margin: 0; font-size: 15px; font-weight: 700; }
#feedback-card p { margin: 0; color: #e8dccb; }
#feedback-card ul { margin: 0; padding-left: 18px; color: #e8dccb; }
#feedback-card .fb-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
#feedback-card button { min-height: 36px; padding: 0 12px; color: #f7efde; background: #1c2b2f; border: 1px solid #d9d9c45c;
  border-radius: 6px; font: inherit; font-weight: 600; cursor: pointer; }
#feedback-card button.fb-go { color: #1e1608; background: var(--gold, #f7c774); border-color: var(--gold, #f7c774); }
#feedback-card button:disabled { opacity: .55; cursor: default; }
#feedback-card button:focus-visible, #feedback-card textarea:focus-visible { outline: 2px solid var(--gold, #f7c774); outline-offset: 2px; }
#feedback-card .fb-close { position: absolute; top: 8px; right: 8px; min-height: 30px; width: 30px; padding: 0; background: transparent; border: 0; font-size: 18px; }
#feedback-card textarea { width: 100%; box-sizing: border-box; min-height: 88px; resize: vertical; padding: 8px; color: #f7efde;
  background: #0d1719; border: 1px solid #d9d9c45c; border-radius: 6px; font: inherit; }
#feedback-card .fb-live { min-height: 40px; padding: 8px; border-radius: 6px; background: #0d1719; color: #f7efde; font-style: italic; }
#feedback-card .fb-meter { display: flex; align-items: center; gap: 8px; color: #f0b3a3; font-weight: 700; }
#feedback-card .fb-dot { width: 10px; height: 10px; border-radius: 50%; background: #e5484d; animation: fb-pulse 1s infinite; }
@keyframes fb-pulse { 50% { opacity: .3; } }
#feedback-card .fb-note { font-size: 12px; color: #cdbfae; }
#feedback-card .fb-error { color: #ffb4a6; font-size: 12px; }
#feedback-card .fb-kinds { display: flex; flex-wrap: wrap; gap: 6px; }
#feedback-card .fb-kinds button { min-height: 32px; font-weight: 500; border-radius: 16px; }
#feedback-card .fb-kinds button[aria-pressed="true"] { color: var(--gold, #f7c774); border-color: var(--gold, #f7c774); background: #2a2614; }
#feedback-card .fb-typed { min-height: 64px; padding: 10px 12px; border-radius: 10px 10px 10px 2px; background: #1d3a33; color: #f7efde; font-size: 14px; }
#feedback-card .fb-caret { display: inline-block; width: 2px; height: 1em; margin-left: 1px; vertical-align: -2px; background: currentColor; animation: fb-pulse .8s infinite; }
#feedback-card .fb-eta { color: var(--gold, #f7c774); font-weight: 700; font-size: 12px; }
#feedback-button.fb-on { border-color: #e5484d; color: #ffb4a6; }
@media (max-width: 640px) { #feedback-card { top: 62px; right: 10px; } }
`;

function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  for (const k of kids) node.append(k);
  return node;
}

function speechEngine() {
  return globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition ?? null;
}

/**
 * @param {object} o
 * @param {HTMLElement} o.anchor   the mic button
 * @param {object} o.settings      { url, speech }
 * @param {object} [o.hooks]       { opened(), closed() }
 * @param {Function} [o.fetchImpl]
 */
export function createFeedbackCard({ anchor, settings, hooks = {}, fetchImpl = (...a) => fetch(...a) }) {
  if (!document.getElementById('feedback-style')) document.head.append(el('style', { id: 'feedback-style', textContent: STYLE }));
  const card = el('div', { id: 'feedback-card', hidden: true });
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'Report a bug or ask for a feature');
  (anchor.closest('#hud') ?? document.body).append(card);

  // Keys typed in the card work the card, never the car (test 3).
  const keep = (event) => {
    if (event.type === 'keydown' && event.key === 'Escape') { event.preventDefault(); close(); }
    event.stopPropagation();
  };
  card.addEventListener('keydown', keep);
  card.addEventListener('keyup', keep);

  let stopRecording = null, timer = null, words = '', spoken = false, kind = 'feature';

  function show(...nodes) {
    card.replaceChildren(el('button', { className: 'fb-close', type: 'button', textContent: '×', title: 'Close', onclick: () => close() }), ...nodes);
    card.querySelector('.fb-close').setAttribute('aria-label', 'Close');
  }
  const errorLine = () => el('p', { className: 'fb-error', hidden: true });
  function fail(line, text) { line.textContent = text; line.hidden = false; }

  function intro() {
    const canSpeak = settings.speech === 'server' ? Boolean(navigator.mediaDevices?.getUserMedia && globalThis.MediaRecorder) : Boolean(speechEngine());
    const err = errorLine();
    const record = el('button', { type: 'button', className: 'fb-go', textContent: '● Record', disabled: !canSpeak, onclick: () => listen(err) });
    const kinds = el('div', { className: 'fb-kinds' });
    kinds.setAttribute('role', 'group');
    kinds.setAttribute('aria-label', 'What is it?');
    for (const [id, label] of KINDS) {
      const b = el('button', { type: 'button', textContent: label, onclick: () => { kind = id; for (const k of kinds.children) k.setAttribute('aria-pressed', String(k === b)); } });
      b.setAttribute('aria-pressed', String(id === kind));
      kinds.append(b);
    }
    show(
      el('h2', { textContent: 'Tell us about Fog City' }),
      kinds,
      el('p', { textContent: 'Say it in up to 30 seconds. You can also start with "bug", "feature request" or "question".' }),
      el('ul', {}, el('li', { textContent: 'We get only your words, never your voice. We and an AI read them, and they may become a public request on GitHub.' }),
        el('li', { textContent: 'Your browser turns your speech into text. Some browsers send the sound to their maker to do that.' }),
        el('li', { textContent: 'Please do not say your name, email, phone number or address.' })),
      el('div', { className: 'fb-row' }, record, el('button', { type: 'button', textContent: 'Type instead', onclick: () => review('') })),
      canSpeak ? err : el('p', { className: 'fb-note', textContent: 'This browser cannot turn speech into text. You can type instead.' }),
    );
    (canSpeak ? record : card.querySelector('.fb-row button:last-child')).focus();
  }

  function recordingView(onStop) {
    const live = el('div', { className: 'fb-live', textContent: 'Listening…' });
    const left = el('span', { textContent: `${LIMITS.maxSeconds} s` });
    show(el('h2', { textContent: 'Listening' }), el('div', { className: 'fb-meter' }, el('span', { className: 'fb-dot' }), left), live,
      el('div', { className: 'fb-row' }, el('button', { type: 'button', className: 'fb-go', textContent: '■ Stop', onclick: onStop })));
    card.querySelector('.fb-go').focus();
    anchor.classList.add('fb-on');
    const started = performance.now();
    timer = setInterval(() => {
      const s = Math.max(0, LIMITS.maxSeconds - Math.floor((performance.now() - started) / 1000));
      left.textContent = `${s} s`;
      if (s <= 0) onStop(); // (stops by itself at 30 s: test 4)
    }, 250);
    return live;
  }
  function endTimer() { clearInterval(timer); timer = null; anchor.classList.remove('fb-on'); }

  // The microphone starts here and nowhere else (test 2).
  async function listen(err) {
    words = '';
    if (settings.speech === 'server') return listenServer(err);
    const Engine = speechEngine();
    const rec = new Engine();
    Object.assign(rec, { lang: navigator.language || 'en-US', continuous: true, interimResults: true });
    let finished = false;
    const finish = () => { if (finished) return; finished = true; endTimer(); stopRecording = null; review(words); };
    const live = recordingView(() => { try { rec.stop(); } catch { finish(); } });
    stopRecording = () => { finished = true; endTimer(); try { rec.abort(); } catch { /* already stopped */ } };
    rec.onresult = (event) => {
      let text = '';
      for (const r of event.results) text += r[0].transcript;
      words = tidy(text).slice(0, LIMITS.maxChars);
      live.textContent = words || 'Listening…';
    };
    rec.onerror = (event) => {
      if (finished) return;
      finished = true; endTimer(); stopRecording = null;
      intro();
      const line = card.querySelector('.fb-error');
      if (line) fail(line, event.error === 'not-allowed' || event.error === 'service-not-allowed'
        ? 'The microphone is blocked. You can allow it in the browser, or type instead.' : 'That could not be heard. Try again or type instead.');
    };
    rec.onend = finish;
    try { rec.start(); } catch { rec.onerror({ error: 'start' }); }
  }

  async function listenServer(err) {
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { fail(err, 'The microphone is blocked. You can allow it in the browser, or type instead.'); return; }
    const chunks = [];
    const recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const live = recordingView(() => recorder.state !== 'inactive' && recorder.stop());
    stopRecording = () => { endTimer(); recorder.onstop = null; if (recorder.state !== 'inactive') recorder.stop(); stream.getTracks().forEach((t) => t.stop()); };
    recorder.onstop = async () => {
      endTimer(); stopRecording = null;
      stream.getTracks().forEach((t) => t.stop());
      live.textContent = 'Turning it into words…';
      card.querySelector('.fb-go').disabled = true;
      try {
        const res = await fetchImpl(settings.url + '/feedback/transcribe', { method: 'POST', headers: { 'content-type': recorder.mimeType || 'audio/webm' }, body: new Blob(chunks) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw Error(body.message || 'That could not be heard. Try again or type it.');
        review(body.text ?? '');
      } catch (e) { review(''); fail(card.querySelector('.fb-error'), e.message); }
    };
    recorder.start();
  }

  function review(text) {
    spoken = Boolean(text);
    const said = kindFromSpeech(text);
    if (said.kind) { kind = said.kind; text = said.text; }
    const box = el('textarea', { value: text, maxLength: LIMITS.maxChars, placeholder: 'What would you like to see?' });
    box.setAttribute('aria-label', 'Your request');
    const note = el('p', { className: 'fb-note' });
    const err = errorLine();
    const send = el('button', { type: 'button', className: 'fb-go', textContent: 'Send' });
    const update = () => {
      const { removed } = scrubPersonal(box.value);
      note.textContent = removed ? `${removed} personal detail${removed > 1 ? 's' : ''} (like an email or phone number) will be removed.` : 'Check the words, fix anything that was misheard, then send.';
    };
    box.addEventListener('input', update);
    update();
    send.onclick = async () => {
      const problem = checkRequest(scrubPersonal(box.value).text);
      if (problem) return fail(err, problem);
      send.disabled = true;
      try {
        const res = await fetchImpl(settings.url + '/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: box.value, spoken, kind }) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw Error(body.message || 'That did not send. Please try again later.');
        thanks(body.reply);
      } catch (e) { send.disabled = false; fail(err, /fetch|network/i.test(e.message) ? 'That did not send. Please try again later.' : e.message); }
    };
    const label = KINDS.find(([id]) => id === kind)[1];
    show(el('h2', { textContent: text ? `${label}: is this right?` : label }), box, note, err,
      el('div', { className: 'fb-row' }, send, el('button', { type: 'button', textContent: text ? 'Record again' : 'Back', onclick: () => intro() })));
    box.focus();
  }

  // The server's reply, typed out a letter at a time in a little chat bubble.
  function thanks(reply) {
    const full = reply?.text || 'Thanks! We read every request.';
    const typed = el('span');
    const bubble = el('div', { className: 'fb-typed' }, typed, el('span', { className: 'fb-caret' }));
    bubble.setAttribute('aria-live', 'polite');
    show(el('h2', { textContent: 'Sent' }), bubble);
    let i = 0;
    const step = setInterval(() => {
      typed.textContent = full.slice(0, ++i);
      if (i >= full.length) {
        clearInterval(step);
        bubble.querySelector('.fb-caret')?.remove();
        if (reply?.eta) card.append(el('p', { className: 'fb-eta', textContent: `Estimated time: ${reply.eta}` }));
        setTimeout(() => { if (!card.hidden && card.contains(bubble)) close(); }, 6000);
      }
    }, 28);
  }

  function open() {
    card.hidden = false;
    anchor.setAttribute('aria-expanded', 'true');
    // (a driving key held while the card opens would never see its keyup: let go of them all, as on blur)
    globalThis.dispatchEvent(new Event('blur'));
    hooks.opened?.();
    intro();
  }
  function close() {
    stopRecording?.();
    stopRecording = null;
    card.hidden = true;
    anchor.setAttribute('aria-expanded', 'false');
    if (hooks.closed) hooks.closed(); else anchor.focus();
  }
  return { open, close, toggle: () => (card.hidden ? open() : close()), element: card };
}
