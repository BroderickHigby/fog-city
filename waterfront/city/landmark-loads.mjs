// A registry entry is fetched once. Defer only distant models whose registered sites
// are outside the starting camera; their existing surveyed geometry stays in place.
export function createLandmarkLoads({ sites, request, relevant, now = () => performance.now() }) {
  const waiting = [], log = [], unseen = new Set(sites.keys());
  let background = false, active = 0, since = null, disposed = false;
  function launch(job, kind) {
    active++;
    log.push([Math.round(now()), kind, job.url]);
    Promise.resolve().then(() => request(job.url)).then(job.resolve, job.reject).finally(() => active--);
  }
  function pump() {
    // Work still completes if the picture never becomes ready, even on the menu.
    if (since !== null && now() - since >= 8000) background = true;
    for (let i = waiting.length - 1; i >= 0; i--) {
      if (relevant(waiting[i].site)) launch(waiting.splice(i, 1)[0], 'visible');
    }
    if (background && active < 2 && waiting.length) {
      waiting.sort((a,b) => a.site.d - b.site.d);
      launch(waiting.shift(),'background');
    }
  }
  return {
    load(url) {
      unseen.delete(url);
      const site = sites.get(url);
      if (!site || relevant(site)) return request(url);
      if (disposed) return Promise.reject(new Error('City disposed'));
      since ??= now();
      return new Promise((resolve,reject) => waiting.push({url,site,resolve,reject}));
    },
    pump,
    release() { background = true; },
    flush() { background = true; if (!waiting.length) return; for (const job of waiting.splice(0)) launch(job,'full scene'); },
    needsView() { return unseen.size + waiting.length > 0; },
    busy() { return waiting.length + active > 0; },
    info() { return { waiting: waiting.length, active, released: background, started: log.slice() }; },
    dispose() { disposed=true; for(const job of waiting.splice(0)) job.reject(new Error('City disposed')); },
  };
}
