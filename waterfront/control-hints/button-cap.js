// A button to press, drawn as the button itself (owner, 2026-12-28: "the like play X should be like a button, like an oval
// button"). On a controller the face buttons are round in their colours (A green, B red, X blue, Y yellow), the bumpers,
// triggers and the rest an oval; on the keys a key cap. Used by the control hints at the bottom of the screen, the "Play"
// of an offer (missions/hud.js) and the "Next:" tip (sticky/index.js). DOM only; the CSS goes into the page once.
const CSS = `
.btn-cap{display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;vertical-align:middle;min-width:1.7em;height:1.7em;padding:0 .5em;
  margin:0 .1em;border-radius:.45em;background:#f4ecd6;color:#1a1406;font:800 .82em/1 'Avenir Next',system-ui,sans-serif;letter-spacing:0;
  box-shadow:0 2px 0 rgba(0,0,0,.45);white-space:nowrap;font-style:normal}
.btn-cap.pad{border-radius:999px;background:#2b3135;color:#f4f1e8;box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.55),0 2px 0 rgba(0,0,0,.5)}
.btn-cap.pad.face{width:1.7em;padding:0;font-size:.86em}
.btn-cap.pad.b-a{background:#5dbb2f;color:#0e1a06}.btn-cap.pad.b-b{background:#e2403a;color:#fff}
.btn-cap.pad.b-x{background:#2f7be0;color:#fff}.btn-cap.pad.b-y{background:#f3c517;color:#1a1406}
`;
const FACE = new Set(['A', 'B', 'X', 'Y']);

function styleOnce(doc) {
  if (!doc || doc.getElementById('btn-cap-style')) return;
  const s = doc.createElement('style');
  s.id = 'btn-cap-style';
  s.textContent = CSS;
  doc.head.append(s);
}

/** The class of a cap for `name` on `device` ('pad', 'keys'): 'btn-cap pad face b-x' for X on a controller. */
export function capClass(name, device) {
  if (device !== 'pad') return 'btn-cap key';
  return FACE.has(name) ? 'btn-cap pad face b-' + name.toLowerCase() : 'btn-cap pad';
}

/** A <span> that draws `name` as the button on `device`, or null without a name (a touch screen has no key to name). */
export function buttonCap(doc, name, device) {
  if (!name || !doc) return null;
  styleOnce(doc);
  const span = doc.createElement('span');
  span.className = capClass(name, device);
  span.textContent = name;
  return span;
}
