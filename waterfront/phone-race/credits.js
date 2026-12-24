// The credits sheet of the first screen: who made what, the privacy policy and help. It is built when it is first opened.
import photos from '../north-beach/credits.html?url&no-inline';
import { renderGameCredits } from '../credits/render.mjs';
import { phoneCredits } from './credits.mjs';

const PAGES = Object.freeze([['Privacy policy', 'https://fogcity.fun/privacy/'], ['Help', 'https://fogcity.fun/support/']]);

export function createCredits(page = document) {
  const sheet = page.getElementById('credits'), list = sheet.querySelector('div');
  function open(on) {
    if (on && !list.childElementCount) {
      const links = page.createElement('p');
      for (const [text, href] of PAGES) { const a = page.createElement('a'); Object.assign(a, { href, target: '_blank', rel: 'noopener', textContent: text }); links.append(a); }
      const credits = renderGameCredits(page, phoneCredits(photos)); credits.open = true;
      list.append(links, credits);
    }
    sheet.hidden = !on;
  }
  page.getElementById('credits-open').onclick = () => open(true);
  page.getElementById('credits-close').onclick = () => open(false);
  return { open, get shown() { return !sheet.hidden; } };
}
