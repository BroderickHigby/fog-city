// The count of gnomes hit, at the top middle of the screen for a moment after each new one (owner, 2026-12-29: "when they
// hit gnomes, it should be like you just pop up at the top saying like 35 of 100 gnomes hit"; issue 723). The total is
// every gnome the city has in this drive (spots.mjs census). Text only: it takes no clicks, and it hides with the
// driving HUD (photo mode, trailer shots) and whenever the silly things are hidden (a race, a mission, a fare).

/** How long it stays after a hit (ms). */
export const SHOWN_MS = 2600;
const CSS = `
#gnome-tally{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 14px);z-index:31;pointer-events:none;transform:translate(-50%,-10px);opacity:0;transition:opacity .25s,transform .25s;
  padding:7px 16px 8px;border-radius:999px;background:rgba(15,26,29,.88);border:2px solid #c7241c;box-shadow:0 6px 22px rgba(0,0,0,.35);
  font:700 17px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f8f1df;white-space:nowrap;font-variant-numeric:tabular-nums}
#gnome-tally.on{opacity:1;transform:translate(-50%,0)}
#gnome-tally b{color:#ffd23f}
#gnome-tally.bump b{display:inline-block;animation:gnome-tally-bump .35s ease-out}
@keyframes gnome-tally-bump{40%{transform:scale(1.35)}}
@media (prefers-reduced-motion:reduce){#gnome-tally,#gnome-tally.bump b{transition:none;animation:none}}
@media (pointer:coarse) and (max-height:480px){#gnome-tally{font-size:14px;padding:5px 12px 6px;top:calc(env(safe-area-inset-top,0px) + 8px)}}
`;

/** "35 of 33,335 gnomes hit". */
export const tallyText = (hit, of) => `${hit.toLocaleString('en-US')} of ${of.toLocaleString('en-US')} ${of === 1 ? 'gnome' : 'gnomes'} hit`;

export function createTally(doc = globalThis.document) {
  let box = null, until = 0, timer = 0;
  function make() {
    if (box || !doc?.body) return box;
    if (!doc.getElementById('gnome-tally-css')) { const s = doc.createElement('style'); s.id = 'gnome-tally-css'; s.textContent = CSS; doc.head.append(s); }
    box = doc.createElement('div'); box.id = 'gnome-tally'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'polite');
    doc.body.append(box);
    return box;
  }
  const hide = () => { clearTimeout(timer); until = 0; box?.classList.remove('on', 'bump'); };
  return {
    show(hit, of) {
      const b = make();
      if (!b) return;
      // (not over a hidden driving HUD: a photo, a trailer shot)
      if (doc.getElementById('hud')?.hidden) return;
      const [n, ...rest] = tallyText(hit, of).split(' ');
      b.replaceChildren(Object.assign(doc.createElement('b'), { textContent: n }), ' ' + rest.join(' '));
      b.classList.remove('bump'); void b.offsetWidth; b.classList.add('on', 'bump');
      until = performance.now() + SHOWN_MS; clearTimeout(timer); timer = setTimeout(hide, SHOWN_MS);
    },
    hide,
    /** What it says now, or null. */
    shown: () => (box && until > performance.now() ? box.textContent : null),
  };
}
