// The website's start. The page asks for the files of the start itself, before the game's own program is there: in the order
// in which the game needs them, so the line is never idle. One at a time while the program itself is on its way (nothing
// happens without it), then a few at once. The game reads them with fetch() as always and knows nothing of this. build.mjs
// --web writes this function and the list of files into the head of the page; the app, which reads from its own disk, has
// neither.

/**
 * The race can start on the grid before the rest of the street is here. Its count waits at the top until the rest is expected
 * at its end (`seconds`: about how long that takes), and on the last second until it is there.
 */
export const countWaits = ({ phase, count }, seconds) => phase === 'count' && (count === 1 || !(seconds <= count));

/**
 * files: [[address, bytes, bytes on the line, 0 for the title view or 1 for what comes behind it]], in the order of need.
 * Returns { here(tell), part(done), later(), seconds(), names() }:
 *   here(tell)  the game's program runs: `tell` is called after every piece that arrives.
 *   part(done)  how far the start is, 0 to 1. `done`: the part of the game's own steps that is over.
 *   later()     how much of what comes behind the title view is there, 0 to 1.
 *   seconds()   about how long it takes until all files are there.
 *   names()     the files that nobody has read yet.
 */
export function askAhead(files, { page = globalThis, base = page.document?.baseURI, most = 6, tries = 3, work = 1.5 } = {}) {
  const plain = page.fetch.bind(page), now = () => page.performance.now() / 1000, began = now(), waiting = new Map(), KEY = 'fogcity.phone.work';
  const list = files.map(([url, bytes, sent, wave]) => {
    const file = { url: new URL(url, base).href, bytes, sent, wave, got: 0 };
    file.answer = new Promise((yes, no) => { file.yes = yes; file.no = no; });
    file.answer.catch(() => {}); // (whoever asks for it gets the error)
    waiting.set(file.url, file);
    return file;
  });
  const behind = list.reduce((sum, file) => sum + file.wave * file.sent, 0);
  let next = 0, busy = 0, far = 0, ends = null, tell = null, over = false;
  try { work = Number(page.localStorage.getItem(KEY)) || work; } catch { /* storage is optional */ }
  const left = (wave) => list.reduce((sum, file) => sum + (file.wave <= wave ? file.sent * (1 - Math.min(1, file.got / file.bytes)) : 0), 0);
  const rate = () => { const all = list.reduce((sum, file) => sum + file.sent * Math.min(1, file.got / file.bytes), 0); return all > 5e4 ? all / (now() - began) : 1.5e6; };
  async function read(file, more) {
    try {
      const answer = await plain(file.url, { priority: 'low' });
      if (!answer.ok) throw new Error(`${answer.status} ${file.url}`);
      const reader = answer.body.getReader(), pieces = [];
      for (;;) { const { done, value } = await reader.read(); if (done) break; pieces.push(value); file.got += value.length; tell?.(); fill(); }
      file.got = file.bytes;
      file.yes(new Response(new Blob(pieces), { headers: { 'content-type': answer.headers.get('content-type') ?? '' } }));
    } catch (error) {
      file.got = 0;
      if (more < 1) return file.no(error);
      await new Promise((done) => setTimeout(done, 400 * (tries - more)));
      return read(file, more - 1);
    }
  }
  function fill() {
    // (what comes behind the title waits until all files of the title view are asked for and nearly there)
    while (busy < (tell ? most : 1) && next < list.length && (list[next].wave === 0 || left(0) < 3e5)) { busy++; read(list[next++], tries - 1).then(() => { busy--; tell?.(); fill(); }); }
  }
  page.fetch = (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? input, base).href, file = waiting.get(url);
    if (!file) return plain(input, init);
    waiting.delete(url); // (one reader for each)
    return file.answer;
  };
  const it = {
    here(told) { tell = told; fill(); },
    part(done) {
      const ms = left(0);
      if (!ms && ends === null) ends = now();
      const t = now() - began, rest = ms / rate() + work * (1 - done);
      if (done >= 1 && ends !== null && !over) { over = true; try { page.localStorage.setItem(KEY, String(Math.min(8, Math.max(.3, now() - ends)))); } catch { /* storage is optional */ } }
      return far = Math.max(far, done >= 1 ? 1 : t / (t + rest));
    },
    later: () => (behind ? 1 - (left(1) - left(0)) / behind : 1),
    seconds: () => left(1) / rate() + (list.every((file) => file.got >= file.bytes) ? 0 : .3),
    names: () => [...waiting.keys()],
  };
  fill();
  return it;
}
