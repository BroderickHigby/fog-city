// Page side: where the player's car stands in the picture that is drawn (scenarios/wall-crash.mjs).
/* global pt */
{
  let camera = null, hooked = null;
  // (the game's own camera is the one that draws the scene to the screen: the renderer is asked for each picture)
  const eye = () => {
    const f = window.__fcFrameTest;
    if (f && hooked !== f.renderer) {
      const { renderer, scene } = f, real = renderer.render;
      hooked = renderer;
      renderer.render = function (what, by, ...rest) {
        if (what === scene && by.isPerspectiveCamera && !renderer.getRenderTarget?.()?.isWebGLCubeRenderTarget) camera = by;
        return real.call(this, what, by, ...rest);
      };
    }
    return camera;
  };
  const times = (m, [x, y, z, w]) => [0, 1, 2, 3].map((k) => m[k] * x + m[k + 4] * y + m[k + 8] * z + m[k + 12] * w);
  pt.carView = {
    ready: () => Boolean(eye()),
    /**
     * Now: `inside` the picture, `at` its place there (-1 to 1 each way, null behind the camera), `metres` from the camera, `phase` of a
     * wreck ("wreck", then "blink", then "drive" again), how many `crashes` so far, `foot`: the driver is out.
     */
    look() {
      const i = window.__waterfront.info(), c = i.car, cam = eye(), w = i.wrecks ?? {};
      if (!cam) return null;
      const p = times(cam.projectionMatrix.elements, times(cam.matrixWorldInverse.elements, [c.x, c.y + .7, c.z, 1])), e = cam.matrixWorld.elements;
      const at = p[3] > 0 ? [+(p[0] / p[3]).toFixed(2), +(p[1] / p[3]).toFixed(2)] : null;
      return { t: +(i.simTick / 60).toFixed(2), mph: Math.round(c.speed * 2.236936), at, inside: Boolean(at && Math.abs(at[0]) < 1 && Math.abs(at[1]) < 1), metres: +Math.hypot(c.x - e[12], c.y - e[13], c.z - e[14]).toFixed(1),
        foot: Boolean(i.onFoot), phase: w.phase ?? null, crashes: w.crashes ?? 0 };
    },
    /** One more drawn picture, and the look at it. The game stands still before and after it: pt.hold(true) is on. */
    async next() {
      const before = pt.clock().frames;
      pt.hold(false);
      while (pt.clock().frames === before) await pt.frames(1);
      pt.hold(true);
      return this.look();
    },
  };
}
