// Builds the credits list as DOM (no browser globals: the caller passes the document).
import { GAME_CREDITS } from './credits-data.mjs';

const STYLE = '.fc-game-credits{margin-top:8px}.fc-game-credits summary{cursor:pointer;font-weight:700}'
  + '.fc-game-credits h3{margin:10px 0 4px;font-size:12px;text-transform:uppercase;letter-spacing:.06em;opacity:.8}'
  + '.fc-game-credits ul{margin:0;padding-left:18px}.fc-game-credits li{margin:3px 0;font-size:13px;line-height:1.35}'
  + '.opt-sources .fc-game-credits a,.opt-sources .fc-osm a{display:inline;padding:0}'
  + '.opt-sources .fc-game-credits:not([open])>summary::after{content:"+"}'
  + '.opt-sources .fc-osm{font-size:13px;margin:6px 0 0}'
  + '.fc-game-credits .fc-credit-note{margin:0 0 4px;font-size:12px;line-height:1.35;opacity:.85}';

/** Builds the credits list. `hrefs` maps a `more` link key (for example "radio") to its URL. */
export function renderGameCredits(doc, groups = GAME_CREDITS, hrefs = {}) {
  const root = doc.createElement('details'); root.className = 'fc-game-credits'; root.id = 'game-credits';
  const style = doc.createElement('style'); style.textContent = STYLE;
  const summary = doc.createElement('summary'); summary.textContent = 'Credits';
  const link = (href, text) => { const a = doc.createElement('a'); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = text; return a; };
  root.append(style, summary);
  for (const group of groups) {
    const title = doc.createElement('h3'); title.textContent = group.title;
    const list = doc.createElement('ul');
    for (const entry of group.entries) {
      const item = doc.createElement('li');
      item.append(doc.createTextNode(entry.what + ': '));
      item.append(entry.url && entry.linkWho ? link(entry.url, entry.who) : doc.createTextNode(entry.who));
      item.append(doc.createTextNode(' · '));
      item.append(entry.licenceUrl ? link(entry.licenceUrl, entry.licence) : doc.createTextNode(entry.licence));
      if (entry.url && !entry.linkWho) {
        // Seventeen links read "source": the label names which one for a screen reader.
        const source = link(entry.url, 'source'); source.setAttribute('aria-label', 'Source: ' + entry.what);
        item.append(doc.createTextNode(' · '), source);
      }
      list.append(item);
    }
    for (const more of group.more || []) {
      const item = doc.createElement('li');
      item.append(link(hrefs[more.href] || more.href, more.label));
      list.append(item);
    }
    root.append(title);
    const note = [group.note, group.shareAlikeNote].filter(Boolean).join(' ');
    if (note) { const p = doc.createElement('p'); p.className = 'fc-credit-note'; p.textContent = note; root.append(p); }
    root.append(list);
  }
  return root;
}

/** The two car credit links written straight into index.html before this list existed (direct children only). */
export const OLD_CAR_LINKS = ':scope > a[href*="CarConcept"], :scope > a[href*="casual-effects.com"]';

/** Removes those two links from the sources block once the list (which holds both credits) is in place. */
export function removeOldCarLinks(host) {
  const old = [...host.querySelectorAll(OLD_CAR_LINKS)];
  for (const a of old) a.remove();
  return old.length;
}
