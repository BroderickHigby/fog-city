// One picture of the game draws the same people in two or three passes (the main one, the mirrors, the late ones), and
// nobody moves between them. three.js calculates and uploads the bones of every person again for each pass. Within
// onceAFrame(draw) that happens in the first pass only.
import * as T from 'three';

export function createFrameOnce() {
  let frame = 0, drawing = false;
  const done = new WeakMap(), stats = { frames: 0, bones: 0, bonesSaved: 0 };
  const proto = T.Skeleton.prototype, update = proto.update;
  proto.update = function () {
    if (drawing && done.get(this) === frame) { stats.bonesSaved++; return; }
    if (drawing) done.set(this, frame);
    stats.bones++;
    return update.call(this);
  };
  return {
    stats,
    /** Draws one picture: draw() may render the scene any number of times. */
    onceAFrame(draw) {
      if (drawing) return draw();
      frame++; stats.frames++; drawing = true;
      try { return draw(); } finally { drawing = false; }
    },
    dispose() { proto.update = update; },
  };
}
