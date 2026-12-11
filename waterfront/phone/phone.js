// The phone page: explains that Fog City is desktop-only for now and emails the visitor the link.
// Counts (analytics.mjs, anonymous): phone_gate_shown, desktop_link_requested, desktop_link_failed,
// desktop_link_copied. The address itself never goes to analytics.
import { startAnalytics, track } from '../analytics.mjs';
import { CURRENT_LINK_TEXT, LINK_TEXTS, emailProblem, linkServer, requestLink, wantsPhonePage } from './gate.mjs';

const GAME_URL = 'https://fogcity.fun/';
const $ = (id) => document.getElementById(id);

if (!wantsPhonePage({ search: location.search, userAgent: navigator.userAgent }) && new URLSearchParams(location.search).get('phone') !== '0') {
  // (a computer or tablet that was handed this page's address: on to the game)
  location.replace('../' + location.search);
} else {
  const form = $('link-form'), field = $('link-email'), send = $('link-send'), status = $('link-status'), done = $('link-done');
  const texts = LINK_TEXTS[CURRENT_LINK_TEXT];
  $('link-consent').textContent = texts.line;
  $('link-notify-text').textContent = texts.notify;
  const meta = document.querySelector('meta[name="fog-city-board"]')?.content ?? null;
  const base = linkServer(location.search, meta, location.hostname);
  const say = (text) => { status.textContent = text; field.setAttribute('aria-invalid', text ? 'true' : 'false'); };

  field.addEventListener('input', () => say(''));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (send.disabled) return;
    const problem = emailProblem(field.value);
    if (problem) { say(problem); field.focus(); return; }
    const notify = $('link-notify').checked;
    send.disabled = true;
    send.textContent = 'Sending…';
    const result = await requestLink({ base, email: field.value, notify });
    send.disabled = false;
    send.textContent = 'Email me the link';
    if (!result.ok) {
      say(result.message);
      track('desktop_link_failed', { reason: result.reason });
      return;
    }
    track('desktop_link_requested', { notify });
    say('');
    $('link-sent-to').textContent = field.value.trim();
    // (a board with no mail service yet keeps the request and mails it once it has one)
    $('link-done-title').textContent = result.mailing ? 'Check your inbox.' : 'You are on the list.';
    $('link-done-when').textContent = result.mailing ? 'If it is not there in a few minutes, look in spam.' : 'It may take a little while to arrive.';
    form.hidden = true;
    done.hidden = false;
    done.focus();
  });
  $('link-again').addEventListener('click', () => { done.hidden = true; form.hidden = false; field.select(); });
  $('link-copy').addEventListener('click', async () => {
    let copied = false;
    try { await navigator.clipboard.writeText(GAME_URL); copied = true; } catch { /* no clipboard permission */ }
    $('link-copied').textContent = copied ? 'Copied.' : GAME_URL;
    track('desktop_link_copied', { copied });
  });

  // (for browser tests: what the page decided and where it sends)
  globalThis.__fogPhone = { base, state: () => (done.hidden ? 'form' : 'done') };
  track('phone_gate_shown', { referrer: document.referrer ? new URL(document.referrer).hostname : 'direct' });
  startAnalytics();
}
