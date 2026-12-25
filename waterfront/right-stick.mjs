// How the right stick of a controller looks around: one place for the camera of the car and of the walker (camera-input.js) and for a gun
// (robot-uprising/aim.js), so that one push means the same in all of them. To the right looks to the right, down looks down. A player
// who wants the sides or the heights the other way round picks that in the menu's settings (GitHub issue 518). The browser keeps it.
const KEY = 'fogcity.rightStick';
/** The choices, as [to the side, up and down]: 1 as above, -1 the other way round. */
export const WAYS = Object.freeze({ standard: [1, 1], sides: [-1, 1], heights: [1, -1], both: [-1, -1] });
const NAMES = { standard: 'Standard', sides: 'Swap left and right', heights: 'Swap up and down', both: 'Swap both' };

/** The browser's own storage; a browser that blocks it throws already when it is read. */
const kept = () => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** `doc` null: no setting in the menu. */
export function createRightStick({ storage = kept(), doc = globalThis.document } = {}) {
  let way = 'standard', label = null;
  try { const last = storage?.getItem(KEY); if (Object.hasOwn(WAYS, last)) way = last; } catch { /* storage blocked: the standard way */ }
  const choose = (next) => {
    if (!Object.hasOwn(WAYS, next)) return;
    way = next;
    try { storage?.setItem(KEY, way); } catch { /* good for this visit */ }
  };
  /** The setting, under the weather's: there only while a controller is. */
  function place() {
    const anchor = doc?.getElementById('weather')?.closest('label');
    if (!anchor) return;
    const span = doc.createElement('span'), select = doc.createElement('select');
    label = doc.createElement('label');
    label.className = 'opt-field'; label.hidden = true; span.textContent = 'Right stick';
    select.id = 'right-stick'; select.title = 'Which way the right stick looks'; select.setAttribute('aria-label', 'Right stick');
    for (const [id, name] of Object.entries(NAMES)) select.append(new Option(name, id, false, id === way));
    select.addEventListener('change', () => choose(select.value));
    label.append(span, select);
    anchor.after(label);
  }
  place();
  return {
    get way() { return way; }, choose,
    /** Is a controller there now? (Asked here, not in read: a gun that is out reads no stick while the menu is open.) */
    here(there) { if (label && label.hidden === there) label.hidden = !there; },
    /** The stick of `pad` past its dead zone, x to the right and y down, 0 to 1 each, as this player wants it. */
    read(pad, dead) {
      const axis = (i) => { const v = pad?.axes[i] ?? 0; return Math.abs(v) > dead ? Math.sign(v) * (Math.abs(v) - dead) / (1 - dead) * WAYS[way][i - 2] : 0; };
      return { x: axis(2), y: axis(3) };
    },
  };
}
