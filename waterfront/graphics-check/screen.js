// The screen for a browser with no 3D graphics (./check.mjs says what to show): the steps for this browser,
// the settings address to copy, "Check again", and the game's link to open somewhere else. It fills the
// failure dialog (#game-recovery) in place of its one line.
import { browserFamily, graphicsHelp } from './check.mjs';

export function showGraphicsHelp(dialog, reason = 'no-webgl') {
  const family = browserFamily(navigator.userAgent, navigator.userAgentData?.brands ?? []);
  const help = graphicsHelp(family, reason);
  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const copyButton = (label, text) => {
    const b = el('button', { type: 'button', className: 'graphics-copy', textContent: label });
    b.onclick = async () => {
      try { await navigator.clipboard.writeText(text); b.textContent = 'Copied'; } catch { b.textContent = text; }
    };
    return b;
  };
  const panel = el('div', { className: 'graphics-help' },
    el('h2', { textContent: help.title }),
    ...(help.browser ? [el('p', { textContent: `In ${help.browser}:` })] : []),
    el('ol', {}, ...help.steps.map((s) => el('li', { textContent: s }))),
    ...(help.address ? [el('p', { className: 'graphics-address' }, el('code', { textContent: help.address }), copyButton('Copy', help.address))] : []),
    ...(help.note ? [el('p', { className: 'graphics-note', textContent: help.note })] : []),
    el('p', { className: 'graphics-actions' }, copyButton('Copy the game link', 'https://fogcity.fun/')));
  dialog.querySelector('.graphics-help')?.remove();
  dialog.querySelector('#recovery-message').hidden = true;
  dialog.prepend(panel);
  const retry = dialog.querySelector('#retry-game');
  if (retry) retry.textContent = 'Check again';
  return { family, help };
}
