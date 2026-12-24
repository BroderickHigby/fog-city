// The bar counts completed stages. No time estimate or invented network percentage.
// The grid can start this before the game module or any 3D assets have arrived.
const stages = [
  ['download', 'Opening Fog City'],
  ['start', 'Loading the taxi'],
  ['world', 'Building streets'],
  ['streets', 'Placing traffic'],
  ['city', 'Preparing controls'],
  ['built', 'Drawing the first frame'],
  ['playable', 'Ready'],
];

export function startupMeter(root, retry, delay = 15000) {
  const track = root.querySelector('[role="progressbar"]');
  const label = root.querySelector('[role="status"]');
  const count = root.querySelector('.load-count');
  const button = root.querySelector('button');
  const total = stages.length - 1;
  let current = -1, timer;
  button.onclick = retry;
  return function advance(name) {
    const next = stages.findIndex(([id]) => id === name);
    if (next <= current) return;
    current = next;
    clearTimeout(timer);
    button.hidden = true;
    const stage = Math.min(total, next + 1);
    label.textContent = stages[next][1];
    count.textContent = stage + ' / ' + total;
    track.setAttribute('aria-valuenow', next);
    track.setAttribute('aria-valuetext', next === total ? 'Ready' : label.textContent + ', step ' + stage + ' of ' + total);
    track.style.setProperty('--completed', next / total);
    if (next === total) {
      root.hidden = true;
      return;
    }
    // A slow network may still succeed. Leave the original load running.
    timer = setTimeout(() => { button.hidden = false; }, delay);
  };
}

let advance;
export function startupStage(name) {
  const root = globalThis.document?.getElementById?.('startup-progress');
  if (!root || root.hidden) return;
  advance ??= startupMeter(root, () => location.reload());
  advance(name);
}
