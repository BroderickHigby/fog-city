// Focus order for the in-game menu, shared by the keyboard (arrow keys) and the gamepad (d-pad).
const FOCUSABLE = 'button, a[href], select, summary';

/**
 * Inside a closed group: a closed <details> holds the item, and the item is not that group's own summary.
 * (A summary of a group nested in a closed group is inside it too: the credits' "Credits" in the menu's
 * closed "Sources and credits" took no focus, and the down arrow and the d-pad stayed on "Sources and
 * credits" for ever: playthrough menu-pause-keys and menu-pause-pad, 2026-12-14.)
 */
export function inClosedGroup(el) {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (p.tagName === 'DETAILS' && !p.open && !(el.tagName === 'SUMMARY' && el.parentElement === p)) return true;
  }
  return false;
}

/** Items a player can reach now: not disabled, not hidden, not inside a closed group. */
export function menuItems(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter((el) => {
    if (el.disabled || el.closest('[hidden]') || inClosedGroup(el)) return false;
    return el.getClientRects().length > 0;
  });
}

/** Move focus one item down (1) or up (-1), wrapping at the ends. */
export function stepMenuFocus(root, direction) {
  const items = menuItems(root);
  if (!items.length) return null;
  const at = items.indexOf(root.ownerDocument.activeElement);
  const next = items[(at < 0 ? (direction > 0 ? 0 : items.length - 1) : (at + direction + items.length) % items.length)];
  next.focus({ preventScroll: false });
  return next;
}

/**
 * In the pause menu the up and down arrows move the focus, on a list (select) too, as the d-pad does and as the
 * start menu does. A closed list takes the arrows to change itself (Chrome on Windows and Linux): the down arrow
 * on "Start in another neighborhood" chose the next start and loaded it at once, so a player who went down the
 * menu by keys left the drive (playthrough menu-pause-keys, 2026-12-14). Left and right still turn a list.
 * `key`: KeyboardEvent.key in lower case; `inMenu`: the list is in the pause menu.
 */
export function arrowMovesMenuFocus(key, inMenu) {
  return Boolean(inMenu) && (key === 'arrowup' || key === 'arrowdown');
}
