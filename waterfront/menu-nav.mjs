// Focus order for the in-game menu, shared by the keyboard (arrow keys) and the gamepad (d-pad).
const FOCUSABLE = 'button, a[href], select, summary';

/** Items a player can reach now: not disabled, not hidden, not inside a closed group. */
export function menuItems(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter((el) => {
    if (el.disabled || el.closest('[hidden]')) return false;
    const closed = el.closest('details:not([open])');
    if (closed && el.tagName !== 'SUMMARY') return false;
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
