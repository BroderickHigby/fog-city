// Media for QA notes: a full-resolution screenshot of the view, a short clip of the view before
// and during a note, the spoken note, and its text from the browser's speech recognition.
//
// - Clip: after each render the view is copied into a small 640 x 360 canvas (12 frames a
//   second). Two MediaRecorders take turns on it and restart every 16 s, 8 s apart, so at any
//   moment one of them holds the last 8 to 16 s. A note keeps that one running until the note
//   ends; the clip is a complete WebM of about 0.5 MB per 10 s. The rolling clips stay in this
//   page's memory and are dropped unless a note keeps one.
// - Voice: the microphone opens only while a note is recorded (the browser asks for permission
//   the normal way) and its tracks stop when the note ends.
// - Speech to text: the browser's own SpeechRecognition, only when "speech to text" is on. It is
//   the browser that sends audio to its speech service (named in serviceName()); the game code
//   sends nothing. The audio file is kept in every case.

const CLIP_W = 640, CLIP_H = 360, CLIP_FPS = 12, SEGMENT_MS = 16000, STAGGER_MS = 8000, CLIP_BPS = 450_000, MAX_NOTE_MS = 60000;

function pickType(kind) {
  const list = kind === 'video'
    ? ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm', 'video/mp4']
    : ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4'];
  return list.find((t) => globalThis.MediaRecorder?.isTypeSupported?.(t)) ?? '';
}
export const extensionFor = (type) => (/mp4/.test(type) ? 'mp4' : /ogg/.test(type) ? 'ogg' : 'webm');

/** The speech service the browser uses for SpeechRecognition, by its user agent. */
export function serviceName(ua = navigator.userAgent) {
  if (/Edg\//.test(ua)) return 'Microsoft (Edge online speech service)';
  if (/Chrome\//.test(ua)) return 'Google (Chrome online speech service)';
  if (/Safari\//.test(ua)) return 'Apple (Safari speech service)';
  return 'the browser vendor\'s speech service';
}
export const speechAvailable = () => Boolean(globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition);

export function createRecorder({ renderer, camera }) {
  const view = renderer.domElement;
  const small = document.createElement('canvas');
  small.width = CLIP_W; small.height = CLIP_H;
  const smallCtx = small.getContext('2d', { alpha: false });
  let lastCopy = 0, running = false, stream = null, shotWaiters = [], frameWaiters = [], lastInfo = { triangles: 0, calls: 0 };
  const segments = []; // {rec, chunks, started, kept, done}
  const videoType = pickType('video');

  // After every render (same task, so the drawing buffer is still there).
  const render = renderer.render.bind(renderer);
  renderer.render = (scene, cam) => {
    const target = renderer.getRenderTarget();
    render(scene, cam);
    // Only the view itself: not reflections, shadow or other passes into a render target.
    if (target !== null || cam !== camera || (!running && !shotWaiters.length && !frameWaiters.length)) return;
    lastInfo = { triangles: renderer.info.render.triangles, calls: renderer.info.render.calls };
    const now = performance.now();
    if (running && now - lastCopy >= 1000 / CLIP_FPS - 2) {
      lastCopy = now;
      smallCtx.drawImage(view, 0, 0, CLIP_W, CLIP_H);
    }
    if (shotWaiters.length) {
      const full = document.createElement('canvas');
      full.width = view.width; full.height = view.height;
      full.getContext('2d').drawImage(view, 0, 0);
      const waiters = shotWaiters; shotWaiters = [];
      full.toBlob((blob) => { for (const w of waiters) w({ blob, width: full.width, height: full.height }); }, 'image/png');
    }
    if (frameWaiters.length) { const w = frameWaiters; frameWaiters = []; for (const f of w) f(lastInfo); }
  };

  function startSegment() {
    if (!stream || !videoType) return null;
    const seg = { rec: null, chunks: [], started: performance.now(), kept: false, done: null };
    try { seg.rec = new MediaRecorder(stream, { mimeType: videoType, videoBitsPerSecond: CLIP_BPS }); } catch { return null; }
    seg.done = new Promise((resolve) => { seg.rec.onstop = () => resolve(new Blob(seg.chunks, { type: videoType })); });
    seg.rec.ondataavailable = (e) => { if (e.data.size) seg.chunks.push(e.data); };
    seg.rec.start(1000);
    segments.push(seg);
    return seg;
  }
  let roll = null;
  function rollTick() {
    const now = performance.now();
    for (const seg of [...segments]) {
      if (!seg.kept && now - seg.started >= SEGMENT_MS) { try { seg.rec.stop(); } catch {} segments.splice(segments.indexOf(seg), 1); }
    }
    const free = segments.filter((s) => !s.kept);
    const newest = free.reduce((m, s) => Math.max(m, s.started), -Infinity);
    if (free.length < 2 && (!free.length || now - newest >= STAGGER_MS)) startSegment();
  }

  return {
    videoType,
    /** Start the rolling clip (QA ride on). */
    start() {
      if (running) return;
      running = true;
      if (!videoType || !small.captureStream) return;
      stream = small.captureStream(CLIP_FPS);
      startSegment();
      roll = setInterval(rollTick, 250);
    },
    /** Stop the rolling clip and drop it (QA ride off). Kept clips finish on their own. */
    stop() {
      running = false;
      clearInterval(roll); roll = null;
      for (const seg of segments.splice(0)) if (!seg.kept) { try { seg.rec.stop(); } catch {} }
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    },
    /** The next rendered frame as a full-resolution PNG: {blob, width, height}. */
    screenshot() {
      return new Promise((resolve) => { shotWaiters.push(resolve); setTimeout(() => resolve({ blob: null, width: 0, height: 0 }), 3000); });
    },
    /** Resolves after the next render with its triangle and draw-call counts. */
    nextFrame() { return new Promise((resolve) => { frameWaiters.push(resolve); }); },
    lastFrameInfo: () => ({ ...lastInfo }),
    /** Keep the oldest rolling clip for a note. Returns {stop(): Promise<{blob, type, seconds, preRoll}>} or null. */
    keepClip() {
      const free = segments.filter((s) => !s.kept && s.rec?.state === 'recording');
      if (!free.length) return null;
      const seg = free.reduce((a, b) => (a.started <= b.started ? a : b));
      seg.kept = true;
      const keptAt = performance.now(), preRoll = (keptAt - seg.started) / 1000;
      rollTick();
      let stopped = null;
      const finish = () => {
        if (!stopped) {
          stopped = new Promise((resolve) => setTimeout(() => { try { seg.rec.stop(); } catch {} resolve(); }, 600)).then(() => seg.done)
            .then((blob) => { const i = segments.indexOf(seg); if (i >= 0) segments.splice(i, 1); return { blob, type: videoType, seconds: +((performance.now() - seg.started) / 1000).toFixed(1), preRoll: +preRoll.toFixed(1) }; });
        }
        return stopped;
      };
      const cap = setTimeout(finish, MAX_NOTE_MS);
      return { stop: () => { clearTimeout(cap); return finish(); } };
    },
    /**
     * Open the microphone and record until stop(). speech: also run the browser's speech
     * recognition. Returns {stop(): Promise<{blob, type, seconds, transcript}>}; rejects when the
     * microphone is refused or missing.
     */
    async voice({ speech = false, lang = 'en-US' } = {}) {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const type = pickType('audio');
      const rec = new MediaRecorder(mic, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
      const chunks = [], started = performance.now();
      rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      const done = new Promise((resolve) => { rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType || type })); });
      rec.start(500);
      let recognition = null, finals = [], interim = '', ended = null;
      const SR = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition;
      if (speech && SR) {
        try {
          recognition = new SR();
          recognition.lang = lang; recognition.continuous = true; recognition.interimResults = true;
          recognition.onresult = (e) => {
            interim = '';
            for (let i = e.resultIndex; i < e.results.length; i++) {
              const r = e.results[i];
              if (r.isFinal) finals.push(r[0].transcript.trim()); else interim += r[0].transcript;
            }
          };
          ended = new Promise((resolve) => { recognition.onend = resolve; recognition.onerror = resolve; });
          recognition.start();
        } catch { recognition = null; }
      }
      return {
        live: () => [...finals, interim.trim()].filter(Boolean).join(' '),
        async stop() {
          try { rec.stop(); } catch {}
          if (recognition) { try { recognition.stop(); } catch {} await Promise.race([ended, new Promise((r) => setTimeout(r, 2500))]); }
          const blob = await done;
          mic.getTracks().forEach((t) => t.stop());
          const text = [...finals, interim.trim()].filter(Boolean).join(' ').trim();
          return { blob, type: rec.mimeType || type, seconds: +((performance.now() - started) / 1000).toFixed(1), transcript: recognition ? text : null };
        },
      };
    },
  };
}
