// The screen for a browser with no 3D graphics (./check.mjs says what to show). Broderick, 2026-12-05: "it's
// not the user's fault that they don't have 3D graphic acceleration on. It's our fault that we're not
// prompting them to get it going." A web page cannot open or change browser settings (chrome:// pages
// refuse links from the web), so this walks the player through it: the settings address with one Copy
// button, a picture of the switch going on, the steps for their own browser, and Check again.
// It takes over the failure dialog (#game-recovery).
import { browserFamily, graphicsHelp } from './check.mjs';

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

/** A settings row with its switch flipping on, drawn here (no browser's own artwork). */
function togglePicture(label) {
  const row = el('div', { className: 'graphics-toggle', role: 'img', ariaLabel: `The "${label}" switch, turned on` },
    el('span', { className: 'graphics-toggle-label', textContent: label }),
    el('span', { className: 'graphics-switch' }, el('span', { className: 'graphics-knob' })));
  return el('div', { className: 'graphics-picture' }, row,
    el('div', { className: 'graphics-relaunch' }, el('span', { textContent: 'To apply your changes, relaunch' }), el('span', { className: 'graphics-relaunch-button', textContent: 'Relaunch' })));
}

export function showGraphicsHelp(dialog, reason = 'no-webgl') {
  const family = browserFamily(navigator.userAgent, navigator.userAgentData?.brands ?? []);
  const help = graphicsHelp(family, reason);
  const copy = (label, text, primary = false) => {
    const b = el('button', { type: 'button', className: primary ? 'graphics-copy primary' : 'graphics-copy', textContent: label });
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(text); b.textContent = 'Copied ✓'; setTimeout(() => { b.textContent = label; }, 2500); }
      catch { b.textContent = 'Select it and copy'; }
    };
    return b;
  };
  const [first, ...rest] = help.steps;
  const panel = el('div', { className: 'graphics-help' },
    el('h2', { textContent: help.title }),
    ...(help.intro && reason !== 'webgl1-only' ? [el('p', { className: 'graphics-intro', textContent: help.intro })] : []),
    el('ol', {},
      el('li', {}, el('span', { textContent: first ?? '' }),
        ...(help.address ? [el('div', { className: 'graphics-address' }, el('code', { textContent: help.address }), copy('Copy address', help.address, true))] : [])),
      ...rest.map((s, i) => el('li', {}, el('span', { textContent: s }), ...(i === 0 && help.toggle ? [togglePicture(help.toggle)] : [])))),
    ...(help.note && reason !== 'webgl1-only' ? [el('p', { className: 'graphics-note', textContent: help.note })] : []));
  dialog.querySelector('.graphics-help')?.remove();
  dialog.querySelector('#recovery-message').hidden = true;
  dialog.classList.add('graphics');
  dialog.prepend(panel);
  const retry = dialog.querySelector('#retry-game');
  if (retry) retry.textContent = 'I switched it on: start Fog City';
  return { family, help };
}
