// Short clips of a trainer ride, for the rider's Strava (issue 906; plan.mjs says when). The picture on the screen is copied into a
// small canvas right after it is drawn, 30 times a second, and the browser's own video encoder makes an MP4 of it.
// Strava takes no video from other apps, so the clips stay in this browser (IndexedDB) until the rider saves or shares them.
import { CLIP, clipFile, clipLabel, createPace, createPlan, crop } from './plan.mjs';

// (H.264 in MP4 only: the one kind that phones and Strava take)
const TYPES = ['video/mp4;codecs=avc1.4D401F', 'video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1', 'video/mp4'];
export const clipType = () => TYPES.find((t) => globalThis.MediaRecorder?.isTypeSupported?.(t)) ?? '';

/** The clips on disk: put, all (newest first), remove. */
function openStore() {
  const ask = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const opened = new Promise((ok, no) => {
    const r = indexedDB.open('fogcity-clips', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('clips', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  const store = async (mode) => (await opened).transaction('clips', mode).objectStore('clips');
  return {
    put: async (clip) => { // (a full disk can also show only when the whole write is closed off)
      const s = await store('readwrite'), t = s.transaction;
      return new Promise((ok, no) => { t.oncomplete = () => ok(); t.onabort = t.onerror = () => no(t.error ?? new Error('not written')); s.put(clip); });
    },
    all: async () => (await ask((await store('readonly')).getAll())).sort((a, b) => b.at - a.at),
    remove: async (id) => ask((await store('readwrite')).delete(id)),
  };
}

export function createClips({ force = false, onChange = () => {}, notice = () => {} } = {}) {
  const type = clipType(), plan = createPlan(), pace = createPace(CLIP, force), store = openStore();
  let list = [], take = null, small = null, ctx = null, ride = null, ofRide = 0;
  const load = async () => { try { list = await store.all(); } catch (e) { console.warn('Clips', e); } onChange(); };
  load();

  function begin(why) {
    if (!small) {
      small = document.createElement('canvas');
      small.width = CLIP.width; small.height = CLIP.height;
      ctx = small.getContext('2d', { alpha: false });
    }
    try {
      const stream = small.captureStream(CLIP.fps), rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: CLIP.bitsPerSecond });
      const t = { why, rec, chunks: [], at: Date.now(), from: performance.now(), last: -Infinity, over: 0, drop: false };
      rec.ondataavailable = (e) => { if (e.data.size) t.chunks.push(e.data); };
      rec.onerror = () => { t.drop = true; end(); };
      rec.onstop = () => { for (const track of stream.getTracks()) track.stop(); keep(t); };
      rec.start();
      take = t;
      pace.begin();
    } catch (e) { console.warn('Clips', e); take = null; }
  }
  function end() {
    const t = take;
    if (!t) return;
    take = null;
    t.seconds = (performance.now() - t.from) / 1000;
    try { t.rec.stop(); } catch { /* (it had stopped by itself) */ }
  }
  async function keep(t) {
    if (t.drop || !(t.seconds >= 5) || !t.chunks.length) return;
    const clip = { id: 'c' + t.at.toString(36), at: t.at, why: t.why, seconds: t.seconds, blob: new Blob(t.chunks, { type: 'video/mp4' }) };
    try {
      const old = await store.all();
      while (old.length >= CLIP.keep) await store.remove(old.pop().id);
      for (;;) {
        try { await store.put(clip); break; } catch (e) { // (the disk is full: the oldest clips make room)
          if (!old.length) throw e;
          await store.remove(old.pop().id);
        }
      }
      ofRide++;
    } catch (e) { console.warn('Clips: not kept', e); }
    load();
  }

  return {
    /** Once a frame, right after the picture was drawn (its pixels are gone in the next task). */
    frame({ canvas, dt, ride: id, phase, left, speed, line }) {
      pace.frame(dt, Boolean(take));
      if (ride && id !== ride && ofRide) { notice(`${ofRide} ${ofRide === 1 ? 'clip' : 'clips'} from this ride: Menu, Trainer`); ofRide = 0; }
      ride = id;
      const why = plan.step({ dt, ride: id, phase, left, speed, recording: Boolean(take) || !type || !pace.ready() });
      if (why) begin(why);
      if (!take) return;
      const now = performance.now();
      if (now - take.last >= 1000 / CLIP.fps - 4) {
        take.last = now;
        ctx.drawImage(canvas, ...crop(canvas.width, canvas.height), 0, 0, CLIP.width, CLIP.height);
        ctx.font = '600 26px system-ui, sans-serif';
        ctx.fillStyle = 'rgba(8, 14, 18, .62)';
        ctx.fillRect(24, CLIP.height - 70, ctx.measureText(line).width + 32, 46);
        ctx.fillStyle = '#fff';
        ctx.fillText(line, 40, CLIP.height - 38);
      }
      if (pace.slow()) { take.drop = true; end(); onChange(); return; }
      if (take.why === 'finish' && phase !== 'racing') take.over ||= now;
      if (!id || now - take.from >= CLIP.seconds * 1000 || (take.over && now - take.over >= CLIP.afterFinishS * 1000)) end();
    },
    /** The player left the drive, or turned clips off. */
    stop: end,
    list: () => list.map((c) => ({ id: c.id, label: clipLabel(c), mb: Math.max(1, Math.round(c.blob.size / 1e6)), url: () => URL.createObjectURL(c.blob) })),
    state: () => ({ supported: Boolean(type), recording: take?.why ?? null, slowed: pace.off() }),
    /** Save one clip as a file, or all of them (no id). */
    async save(id) {
      for (const c of list.filter((it) => !id || it.id === id)) {
        const a = document.createElement('a'), url = URL.createObjectURL(c.blob);
        a.href = url; a.download = clipFile(c); a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        await new Promise((r) => setTimeout(r, 400)); // (a browser drops downloads that start together)
      }
    },
    canShare: () => { try { return navigator.canShare?.({ files: [new File([''], 'a.mp4', { type: 'video/mp4' })] }) === true; } catch { return false; } },
    /** Hand one clip, or all of them (no id), to the phone's or the Mac's share sheet. */
    share(id) {
      const files = list.filter((it) => !id || it.id === id).map((c) => new File([c.blob], clipFile(c), { type: 'video/mp4' }));
      return files.length ? navigator.share({ files }).catch(() => {}) : null; // (closed without sharing)
    },
    async remove(id) { await store.remove(id); await load(); },
  };
}
