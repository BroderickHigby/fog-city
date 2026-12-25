// The reasons that a pull request's text gives under a fixed heading, one line each. Used by the checks that let a
// change past only with a written reason: tests-kept.mjs and scripts/qa/waterfront/frame-work.mjs.

/** The lines under the heading, without comments. */
export function reasonsUnder(heading, body) {
  const lines = (body ?? '').replace(/<!--[^]*?-->/g, '').split(/\r?\n/);
  const from = lines.findIndex((l) => new RegExp(`^#{1,4}\\s+${heading}\\s*$`, 'i').test(l));
  if (from < 0) return [];
  const rest = lines.slice(from + 1), to = rest.findIndex((l) => /^#{1,4}\s/.test(l));
  return rest.slice(0, to < 0 ? undefined : to).map((l) => l.trim()).filter(Boolean);
}

/** Whether a line names the thing and says more than its name. */
export const names = (reason, thing, others = []) => reason.toLowerCase().includes(thing.toLowerCase())
  && [thing, ...others].reduce((left, word) => left.toLowerCase().replaceAll(word.toLowerCase(), ''), reason).replace(/[^\p{L}\p{N}]/gu, '').length >= 12;
