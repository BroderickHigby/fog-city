// The top-right mic button for players' requests (issue 721). Only the button is made at start;
// the card, its styles and the microphone code load on the first press (test 9: no start-up work).
//
// On for everyone (the owner, Dec 29 2026); ?feedback=0 hides it. ?feedbackUrl= points it at another
// server (a local one: `node server/feedback/main.mjs`).

export const FEEDBACK = Object.freeze({
  on: true,
  url: 'https://fog-city-feedback.broderickhigby.workers.dev',
  // 'browser': the browser's own speech to text (Chrome, Edge, Safari); others type.
  // 'server': record, then the feedback server transcribes (needs its AI binding).
  speech: 'browser',
});

/** Touch-first screens (tablets) keep their crowded top bar for now; ?feedback=1 still shows the button there. */
const touchFirst = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;

export function feedbackSettings(params, base = FEEDBACK, touch = touchFirst()) {
  const on = params.get('feedback') === '1' || (base.on && params.get('feedback') !== '0' && !touch);
  const asked = params.get('feedbackUrl');
  // (only the owner's own Workers or this machine: a shared link must not send players' words elsewhere)
  const url = asked && /^(https:\/\/[\w-]+\.broderickhigby\.workers\.dev|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)\/?$/.test(asked) ? asked.replace(/\/$/, '') : base.url;
  const speech = ['browser', 'server'].includes(params.get('feedbackSpeech')) ? params.get('feedbackSpeech') : base.speech;
  return { on, url, speech };
}

const MIC = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';

/**
 * Puts the button first in the drive nav (beside Menu, top right). Returns null when off.
 * @param {HTMLElement} nav   the HUD's top-right nav
 * @param {object} settings   feedbackSettings()
 * @param {object} [hooks]    { opened(), closed() } so the game can close its own menu
 */
export function mountFeedbackButton(nav, settings, hooks = {}) {
  if (!settings.on || !nav) return null;
  const button = document.createElement('button');
  button.id = 'feedback-button';
  button.type = 'button';
  button.title = 'Report a bug or ask for a feature';
  button.setAttribute('aria-label', 'Report a bug or ask for a feature');
  button.setAttribute('aria-expanded', 'false');
  button.innerHTML = MIC; // (a fixed icon: no player text is ever put in innerHTML)
  Object.assign(button.style, { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: '44px', minHeight: '38px', padding: '0 12px' });
  nav.prepend(button);
  let card = null;
  button.addEventListener('click', async () => {
    if (!card) {
      const { createFeedbackCard } = await import('./card.js');
      card = createFeedbackCard({ anchor: button, settings, hooks });
    }
    card.toggle();
  });
  return { button, open: () => button.click(), close: () => { if (card && !card.element.hidden) card.close(); } };
}
