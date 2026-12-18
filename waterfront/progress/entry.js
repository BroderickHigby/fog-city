// Progress S5: the start menu's one entry, "Garage". It loads nothing until it is pressed; then the
// garage opens over the start screen with the saved progress and wallet (shop purchases work there too).
export function garageEntry(group = document.querySelector('#intro .entry')) {
  if (!group || document.getElementById('intro-garage')) return null;
  const b = document.createElement('button');
  b.id = 'intro-garage';
  b.className = 'quiet';
  b.textContent = 'Garage';
  b.title = 'Paint, horns, upgrades and your rivals';
  b.addEventListener('click', () => import('./index.js').then((m) => m.openGarage({}, 'paint'))
    .catch((error) => console.warn('[progress] garage', error)));
  group.append(b);
  return b;
}
