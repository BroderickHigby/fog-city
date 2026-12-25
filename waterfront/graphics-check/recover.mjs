// Keep this retry local to the current navigation. Even a WKWebView with no
// storage can retry once. Do not overwrite the user's saved graphics preference.
export function lighterAddress(href) {
  const url = new URL(href);
  url.searchParams.set('quality', 'low');
  url.searchParams.set('graphicsRetry', '1');
  return url.href;
}

// WebKit can report a lost context to GL calls a frame before dispatching
// webglcontextlost. Stop drawing in both cases. Only abandon a start automatically
// when there is no ride to lose, and only after a visible grace period.
export function watchGraphics({ canvas, gl, page, notify, resume, retry, canRetry, delay = 6000 }) {
  let paused = false, interrupted = false, timer = null;
  function cancel() {
    clearTimeout(timer);
    timer = null;
  }
  function schedule() {
    cancel();
    if (!paused || page.hidden) return;
    timer = setTimeout(() => {
      if (!paused || page.hidden) return;
      if (canRetry()) retry();
      else notify('The graphics stopped. Press Try again to restart the game.');
    }, delay);
  }
  function lost(event) {
    event?.preventDefault();
    if (paused) return;
    paused = true;
    notify('The graphics paused. The game goes on by itself in a moment, or press Try again to restart it.');
    schedule();
  }
  function restored() {
    // A thrown startup promise has no animation loop to resume.
    if (!paused || interrupted) return;
    cancel();
    paused = false;
    resume();
  }
  canvas.addEventListener('webglcontextlost', lost);
  canvas.addEventListener('webglcontextrestored', restored);
  page.addEventListener('visibilitychange', schedule);
  return {
    paused() {
      if (!paused && gl.isContextLost()) lost();
      return paused;
    },
    startupFailed() {
      if (!this.paused()) return false;
      interrupted = true;
      return true;
    },
    dispose() {
      cancel();
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restored);
      page.removeEventListener('visibilitychange', schedule);
    },
  };
}
