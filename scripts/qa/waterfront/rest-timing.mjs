// Runner time measures responsiveness. Page time measures the observed age of the city upgrade.
export function restTiming(metrics, clock = () => performance.now()) {
  let lastResponse;
  return async (read) => {
    const start = clock();
    let state;
    try {
      state = await read();
    } catch (error) {
      const end = clock();
      metrics.failedReadMs = Math.round(end - start);
      if (lastResponse != null) metrics.unansweredGapMs = Math.round(end - lastResponse);
      throw error;
    }
    const end = clock();
    metrics.maxReadMs = Math.max(metrics.maxReadMs ?? 0, Math.round(end - start));
    if (lastResponse != null) {
      metrics.maxResponseGapMs = Math.max(metrics.maxResponseGapMs ?? 0, Math.round(end - lastResponse));
    }
    lastResponse = end;
    const marks = state?.rest?.marks;
    const mark = marks?.find(([name]) => name === 'full-world')?.[1];
    if (Number.isFinite(mark) && Number.isFinite(state.elapsedMs)) {
      const age = state.elapsedMs - mark;
      if (state.restPending) metrics.lastPendingMs = age;
      if (state.restPending === false) metrics.observedSettledMs ??= age;
      const done = marks.find(([name]) => name === 'full-world-done')?.[1];
      if (Number.isFinite(done)) metrics.worldWorkMs = done - mark;
    }
    return state;
  };
}

// The full-city request can start at 40 s while the near view is still behind the curtain.
// Wait only during a known build or fade. A poster left over an open game is still a failure.
export function visibleCity(state, hadPoster) {
  if (!state || state.restPending !== false) return false;
  const photo = state.photo;
  if (!photo) {
    if (hadPoster) throw Error('Lost the loading photo status before settlement');
    return true;
  }
  if (photo.gone) return true;
  if (photo.loading && !photo.shown && ['build', 'smooth'].includes(photo.curtain?.phase)) return false;
  if (photo.fading && photo.shown && !photo.loading) return false;
  throw Error('The loading photo is still there over the game ' + JSON.stringify(photo));
}
