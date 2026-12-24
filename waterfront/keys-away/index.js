// Another program took the keyboard while the game still shows: a small window over the page (a chat or search field that a
// double press of a key opens) gets every key, and the car stops for no visible reason. A web page cannot prevent that, so
// it says so in the middle of the screen until the page has the keyboard again.
//
//   createKeysAway({ parent, driving: () => mode !== 'intro' });

/** How long the page may be without the keyboard before it says so: a switch between programs passes by in less. */
const AFTER_MS = 500;

/** Whether the page should say that its keys go to another program (pure, for the spec). */
export const keysGone = ({ visible, focused, driving, pad, touch }) => visible && !focused && driving && !pad && !touch;

const CSS = `#keys-away{position:fixed;left:50%;top:42%;transform:translate(-50%,-50%);z-index:60;padding:14px 22px;border:1px solid #f7c774;border-radius:14px;background:rgba(15,26,29,.92);color:#f8f1df;font:700 18px/1.3 system-ui,-apple-system,"Segoe UI",sans-serif;text-align:center;cursor:pointer}
#keys-away small{display:block;margin-top:3px;font-weight:500;font-size:13px;color:#d9e0dc}
#keys-away[hidden]{display:none}`;

export function createKeysAway({ parent, driving, page = document, view = window }) {
  let box = null, timer = 0;
  const now = () => keysGone({
    visible: page.visibilityState === 'visible', focused: page.hasFocus(), driving: driving(),
    pad: [...(view.navigator.getGamepads?.() ?? [])].some(Boolean), touch: view.matchMedia('(pointer: coarse)').matches,
  });
  function show(on) {
    if (on && !box) {
      const style = page.createElement('style');
      style.textContent = CSS;
      page.head.append(style);
      box = page.createElement('button');
      box.type = 'button';
      box.id = 'keys-away';
      box.innerHTML = 'Click to keep driving<small>Your keys are going to another app</small>';
      box.addEventListener('click', () => { view.focus(); box.blur(); show(false); }); // (Space must not press it again)
      parent.append(box);
    }
    if (box) box.hidden = !on;
  }
  view.addEventListener('blur', () => { clearTimeout(timer); timer = setTimeout(() => show(now()), AFTER_MS); });
  view.addEventListener('focus', () => { clearTimeout(timer); show(false); });
  page.addEventListener('visibilitychange', () => { if (page.visibilityState !== 'visible') show(false); });
  return { shown: () => Boolean(box && !box.hidden) };
}
