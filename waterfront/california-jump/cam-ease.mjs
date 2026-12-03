// Small pure easings for the California cameras (index.js).

/** x, but coming softly to rest at `hold`: unchanged below hold - soft, then eased (same slope) up to hold, never past it. */
export function softHold(x, hold, soft) {
  const a = hold - soft;
  return x <= a ? x : hold - soft * Math.exp(-(x - a) / soft);
}
