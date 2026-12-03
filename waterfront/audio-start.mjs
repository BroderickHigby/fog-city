// A district change starts driving on the next page's first frame. WebKit can
// leave that document's audio suspended until a real key press or tap.
export function startAudioContext(context, input = window) {
  if (context.state === 'running' || context.state === 'closed') return;
  const listeners = new AbortController();
  const options = { capture: true, passive: true, signal: listeners.signal };
  function resume() { context.resume().catch(() => {}); }
  function resumeOnInput(event) { if (event.isTrusted) resume(); }
  for (const type of ['keydown', 'keyup', 'pointerdown', 'pointerup', 'touchend', 'click']) {
    input.addEventListener(type, resumeOnInput, options);
  }
  context.addEventListener('statechange', () => {
    if (context.state === 'running' || context.state === 'closed') listeners.abort();
  }, { signal: listeners.signal });
  resume();
}
