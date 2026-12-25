// The screen for a browser with no 3D graphics (./check.mjs says what to show). Broderick, 2026-12-05: "it's
// not the user's fault that they don't have 3D graphic acceleration on. It's our fault that we're not
// prompting them", and then: fewer words, point at the address bar, follow them through 3 steps.
// A web page cannot open or change browser settings (chrome:// pages refuse links from the web), so this is
// the shortest walk there is: one button copies a settings link that lands on the switch, an arrow points at
// the address bar with the three keys to press, then a picture of the switch, then Relaunch.
// It takes over the failure dialog (#game-recovery).
import { browserFamily, graphicsHelp } from './check.mjs';

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

/** A settings row with its switch flipping (on, or off for Firefox's "recommended" row), drawn here. */
const switchRow = (label, turnOff = false) => el('div', { className: 'graphics-toggle' + (turnOff ? ' off' : '') },
  el('span', { textContent: label }), el('span', { className: 'graphics-switch' }, el('span', { className: 'graphics-knob' })));

export function showGraphicsHelp(dialog, reason = 'no-webgl') {
  const family = browserFamily(navigator.userAgent, navigator.userAgentData?.brands ?? []);
  const mac = /Mac/.test(navigator.platform || navigator.userAgent);
  // (a phone, or a window of its size)
  const phone = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 500;
  const help = graphicsHelp(family, reason, { mac, phone });
  const retry = dialog.querySelector('#retry-game');
  dialog.querySelector('.graphics-help')?.remove();
  dialog.querySelector('.graphics-arrow')?.remove();
  dialog.querySelector('#recovery-message').hidden = true;
  dialog.classList.add('graphics');
  const panel = el('div', { className: 'graphics-help' }, el('h2', { textContent: help.title }));
  dialog.prepend(panel);
  if (help.text) {
    panel.append(el('p', { className: 'graphics-text', textContent: help.text }));
    return { family, help };
  }

  // The arrow up to the address bar, shown with step 1.
  const arrow = el('div', { className: 'graphics-arrow', ariaHidden: 'true' }, el('span', { className: 'graphics-arrow-head', textContent: '↑' }),
    el('span', { textContent: 'Paste it up here, in a new tab' }));
  dialog.append(arrow); // (inside the dialog: a modal dialog's backdrop covers the rest of the page)

  const keys = el('p', { className: 'graphics-keys' }, ...help.keys.flatMap((k, i) => [...(i ? [el('span', { textContent: ' then ' })] : []), el('kbd', { textContent: k })]));
  const copy = el('button', { type: 'button', className: 'graphics-primary', textContent: 'Copy the settings link' });
  const steps = [
    el('section', {}, el('h3', { textContent: '1 · Copy, then paste in a new tab' }), copy, keys),
    el('section', {}, el('h3', { textContent: family === 'firefox' ? '2 · Untick the first, tick the second' : '2 · Turn this on' }),
      el('div', { className: 'graphics-picture' }, ...help.toggles.map((t, i) => switchRow(t, help.firstOff && i === 0)))),
    el('section', {}, el('h3', { textContent: `3 · Press ${help.restart}` }),
      el('div', { className: 'graphics-picture' }, el('div', { className: 'graphics-relaunch' },
        el('span', { textContent: 'To apply your changes, relaunch' }), el('span', { className: 'graphics-relaunch-button', textContent: help.restart.replace(/ Firefox$/, '') }))),
      el('p', { className: 'graphics-text', textContent: `${help.browser} reopens your tabs, Fog City included.` })),
  ];
  const dots = el('p', { className: 'graphics-dots' }, ...steps.map(() => el('span')));
  const back = el('button', { type: 'button', className: 'graphics-link', textContent: '← Back' });
  const next = el('button', { type: 'button', className: 'graphics-next', textContent: 'Done, next →' });
  panel.append(...steps, el('div', { className: 'graphics-nav' }, back, dots, next));
  let at = 0;
  const show = (n) => {
    at = Math.max(0, Math.min(steps.length - 1, n));
    steps.forEach((s, i) => { s.hidden = i !== at; });
    [...dots.children].forEach((d, i) => d.classList.toggle('on', i === at));
    back.style.visibility = at ? 'visible' : 'hidden';
    next.hidden = at === steps.length - 1;
    arrow.hidden = at !== 0;
    // (the way out at every step, and the thing to press once the switch is on)
    retry?.classList.toggle('graphics-quiet', at !== steps.length - 1);
  };
  copy.onclick = async () => {
    let copied = false;
    try { await navigator.clipboard.writeText(help.address); copied = true; } catch { /* shown below to copy by hand */ }
    copy.textContent = copied ? 'Copied ✓' : help.address;
    copy.classList.toggle('copied', copied);
    keys.classList.add('show');
  };
  back.onclick = () => show(at - 1);
  next.onclick = () => show(at + 1);
  show(0);
  return { family, help };
}
