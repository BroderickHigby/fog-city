/** The most one drawn frame counts against the starting-streets deadline, milliseconds. */
export const STARTUP_FRAME_COUNTED_MS = 1000;

/**
 * Keep the first view covered until its streets have reached the actual draw loop.
 *
 * The deadline is for streets that never arrive (a tile that fails to load), so it counts the
 * time spent waiting between frames in full but at most STARTUP_FRAME_COUNTED_MS of each drawn
 * frame. The first frames compile every shader of the scene: on software WebGL that one frame is
 * about 17 s on an idle machine and over 45 s beside another page, and counting it whole failed
 * a boot that was making progress. A boot that never becomes ready still ends: after `timeoutMs`
 * of waiting on a fast renderer, after at most `timeoutMs / STARTUP_FRAME_COUNTED_MS` frames on a slow one.
 */
export async function prepareStartingStreets(options: {
  render: () => void;
  ready: () => boolean;
  nextFrame?: () => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
}): Promise<void> {
  const now = options.now ?? (() => performance.now());
  const nextFrame = options.nextFrame ?? (() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())));
  const timeoutMs = options.timeoutMs ?? 45_000;
  let counted = 0, last = now();
  let stableFrames = 0;
  for (;;) {
    const before = now();
    options.render();
    const after = now();
    counted += (before - last) + Math.min(after - before, STARTUP_FRAME_COUNTED_MS);
    last = after;
    stableFrames = options.ready() ? stableFrames + 1 : 0;
    if (stableFrames >= 2) return;
    if (counted >= timeoutMs) throw new Error("Starting streets did not finish loading. Reload to try again.");
    await nextFrame();
  }
}
