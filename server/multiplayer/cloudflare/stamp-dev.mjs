// Turns a built copy of the game into the multiplayer dev site: `node stamp-dev.mjs <site folder>`.
// The page's own host serves the rooms (/mp/), the dev site sends nothing to the game's analytics,
// and search engines are told not to list it. The checked-in index.html keeps multiplayer off.
import fs from 'node:fs';
import path from 'node:path';

const site = process.argv[2];
if (!site) { console.error('usage: node stamp-dev.mjs <site folder>'); process.exit(1); }
const file = path.join(site, 'index.html');
let html = fs.readFileSync(file, 'utf8');
function setMeta(name, content) {
  const rule = new RegExp('(<meta\\s+name="' + name + '"\\s+content=")[^"]*(")');
  if (!rule.test(html)) { console.error('stamp-dev: no <meta name="' + name + '"> in ' + file); process.exit(1); }
  html = html.replace(rule, '$1' + content + '$2');
}
setMeta('fog-city-multiplayer', 'same-origin');
setMeta('fog-city-analytics', '');
if (!/<meta\s+name="robots"/.test(html)) html = html.replace('<head>', '<head>\n    <meta name="robots" content="noindex" />');
fs.writeFileSync(file, html);
console.log('stamp-dev: ' + file + ' is the multiplayer dev page');
