// Captions (Menu, Settings): are the words of a voice written on the road too? Off at first: a voice that is heard shows only who
// speaks, and words stand there only when it cannot be heard. The choice is remembered.
const KEY = 'fogcity.captions.v1';

export function createCaptions(store = null) {
  let on = false;
  try { on = store?.getItem(KEY) === '1'; } catch { /* off */ }
  return {
    on: () => on,
    toggle() { on = !on; try { store?.setItem(KEY, on ? '1' : '0'); } catch { /* this session only */ } return on; },
  };
}
