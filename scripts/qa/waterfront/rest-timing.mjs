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
