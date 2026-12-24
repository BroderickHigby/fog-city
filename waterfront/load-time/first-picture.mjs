/** Resolves when the first picture is on screen (body.city-ready, start-menu.js firstFrame). With no page, in a test, at once. */
export function firstPicture(body = globalThis.document?.body) {
  const shown = () => body.classList.contains('city-ready');
  if (!body || shown()) return Promise.resolve();
  return new Promise((done) => {
    const watch = new MutationObserver(() => { if (shown()) { watch.disconnect(); done(); } });
    watch.observe(body, { attributes: true, attributeFilter: ['class'] });
  });
}
