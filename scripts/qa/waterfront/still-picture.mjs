// The release check's picture of the running game, and a look at it: does it show what the game drew last?
// The game's next frame is held back for the moment of the picture and let go after it, so there is one last frame to compare with.
// An empty, an old or a covered picture fails. A frame with only some of its things missing is not found by this.
// This makes the picture no faster: the browser first ends all the frames it was sent. Measure frames before this, never during it.

/** The game's last frame, small and gray, and what holds the next one. Runs in the page. */
async function holdFrames([width, height]) {
  const real = window.requestAnimationFrame, cancel = window.cancelAnimationFrame, waiting = new Map();
  let next = -1;
  const held = window.__heldFrames = { frames: 0, let() { window.requestAnimationFrame = real; window.cancelAnimationFrame = cancel; for (const f of waiting.values()) real.call(window, f); waiting.clear(); } };
  window.requestAnimationFrame = (f) => { waiting.set(next, f); return next--; };
  window.cancelAnimationFrame = (id) => { if (!waiting.delete(id)) cancel.call(window, id); };
  // The parts of the canvas with no word, button or panel over them.
  const open = (canvas) => {
    const free = new Array(width * height).fill(true), w = innerWidth / width, h = innerHeight / height;
    for (const e of document.body.querySelectorAll('*')) {
      if (e === canvas || e.contains(canvas) || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const look = getComputedStyle(e), words = [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
      if (!words && !/^(svg|img|canvas|video)$/i.test(e.tagName) && !look.backgroundImage.includes('url(') && /^rgba\(.*, 0\)$/.test(look.backgroundColor)) continue;
      const r = e.getBoundingClientRect();
      if (!words && r.width >= innerWidth && r.height >= innerHeight && /^rgba\(.*, 0\)$/.test(look.backgroundColor)) continue; // (the vignette, the lines of speed: the game is seen through them)
      for (let y = Math.max(0, Math.floor(r.top / h)); y < Math.min(height, r.bottom / h); y++) for (let x = Math.max(0, Math.floor(r.left / w)); x < Math.min(width, r.right / w); x++) free[y * width + x] = false;
    }
    return free;
  };
  // (what was asked for before is drawn once more, and this comes right after it, before the browser takes the canvas)
  return new Promise((done) => real.call(window, () => {
    const canvas = [...document.querySelectorAll('canvas')].filter((c) => c.checkVisibility()).sort((a, b) => b.width * b.height - a.width * a.height)[0];
    const small = Object.assign(document.createElement('canvas'), { width, height }), pen = small.getContext('2d', { willReadFrequently: true });
    pen.drawImage(canvas, 0, 0, width, height);
    const { data } = pen.getImageData(0, 0, width, height), gray = [];
    for (let i = 0; i < data.length; i += 4) gray.push(Math.round((data[i] * 3 + data[i + 1] * 6 + data[i + 2]) / 10));
    done({ gray, asked: waiting.size, free: open(canvas) });
  }));
}
async function readPicture([data, width, height]) {
  const bitmap = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + data)).blob());
  const small = Object.assign(document.createElement('canvas'), { width, height }), pen = small.getContext('2d', { willReadFrequently: true });
  pen.drawImage(bitmap, 0, 0, width, height);
  const { data: d } = pen.getImageData(0, 0, width, height), gray = [];
  for (let i = 0; i < d.length; i += 4) gray.push(Math.round((d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10));
  return gray;
}
const mean = (a) => a.reduce((n, v) => n + v, 0) / a.length;
const spread = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };
/** How alike two pictures are, -1 to 1. */
export function alike(a, b) {
  const x = mean(a), y = mean(b), s = spread(a) * spread(b);
  return s ? mean(a.map((v, i) => (v - x) * (b[i] - y))) / s : 0;
}
// (measured on 2026-12-30 in six kinds of light, 48 pictures on GitHub's machines and 35 in the cloud: a right one 0.86 to 1.00, one of an
// earlier moment -0.2 to 0.67, a covered one -0.2 to 0.19, an empty frame's spread 0.0, a right one's 28 or more; in the first 16: 0.80)
export const WANT = Object.freeze({ free: .2, spread: 8, alike: .73 });
/** What the picture shows: the share of it that is free of words and buttons, how lively the game's last frame is there, and how alike the two are there. */
export function judge(drawn, shown, free) {
  const at = free.flatMap((f, i) => (f ? [i] : [])), a = at.map((i) => drawn[i]), b = at.map((i) => shown[i]);
  return { free: at.length / free.length, spread: at.length ? spread(a) : 0, alike: at.length ? alike(a, b) : 0 };
}
/** What is wrong with it, or null. */
export function wrong(v) {
  if (v.free < WANT.free) return `something lies over the game (${Math.round(v.free * 100)} percent of the picture is free)`;
  if (v.spread < WANT.spread) return `the game drew an empty frame (spread ${v.spread.toFixed(1)})`;
  return v.alike < WANT.alike ? `the picture is not what the game drew last (alike ${v.alike.toFixed(2)})` : null;
}
const SIZE = [48, 32];
/** take(): the picture as base64. Returns { data, times, asked, free, spread, alike }. The caller puts one time limit on all of it. */
export async function stillPicture(page, take) {
  const t0 = Date.now(), last = await page.evaluate(holdFrames, SIZE), t1 = Date.now();
  let data, t2, t3;
  try { data = await take(); t2 = Date.now(); } finally {
    // (the game draws on: two more frames of its own)
    await page.evaluate(() => new Promise((done) => { window.__heldFrames.let(); requestAnimationFrame(() => requestAnimationFrame(done)); })); t3 = Date.now();
  }
  return { data, asked: last.asked, times: { hold: t1 - t0, picture: t2 - t1, on: t3 - t2 }, ...judge(last.gray, await page.evaluate(readPicture, [data, ...SIZE]), last.free) };
}
