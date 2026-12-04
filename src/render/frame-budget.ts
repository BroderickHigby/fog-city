// How much main-thread time the streaming layers (tiles, street detail, grass) may take from a frame.

/** The most streaming work one slow frame is asked to carry, milliseconds per layer. */
export const FRAME_WORK_MAX_MS = 100;

/**
 * A layer's budget for the frame that follows one of `frameSeconds`: a tenth of that frame, never
 * less than the layer's own `baseMs` nor more than FRAME_WORK_MAX_MS. At 25 frames a second and
 * faster (base 4 ms) it is the fixed base. A fixed budget on a renderer that takes a second or
 * more a frame (software WebGL, a loaded machine) built one small piece a frame: the spawn's lawns
 * alone are about 60 pieces (0.35 s of work), so the streets took a minute to fill in at one frame
 * a second and five at one every five seconds. A tenth of the frame slows such a frame by at most
 * 10% a layer and fills them in a few frames.
 */
export function frameWorkBudgetMs(frameSeconds: number, baseMs: number): number {
  if (!(frameSeconds > 0)) return baseMs;
  return Math.max(baseMs, Math.min(FRAME_WORK_MAX_MS, frameSeconds * 100));
}
