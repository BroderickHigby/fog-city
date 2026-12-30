// One recording from the microphone. It opens when start() is called and closes when the recording ends, for
// whatever reason: stop(), cancel(), the time limit, or a microphone that goes away.
import { CLIP_MS } from './setup.mjs';

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
export const canRecord = (scope = globalThis) => Boolean(scope.navigator?.mediaDevices?.getUserMedia && scope.MediaRecorder);

/** Resolves once the microphone is on: { stop(), cancel(), done }. done: the sound as a Blob, or null after cancel(). Rejects when there is no microphone. */
export async function startRecording({ scope = globalThis, most = CLIP_MS } = {}) {
  const mic = await scope.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
  const release = () => { for (const t of mic.getTracks()) t.stop(); };
  try {
    const type = TYPES.find((t) => scope.MediaRecorder.isTypeSupported?.(t));
    const recorder = new scope.MediaRecorder(mic, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 });
    const parts = [];
    let dropped = false, timer = null;
    recorder.ondataavailable = (e) => { if (e.data?.size) parts.push(e.data); };
    const done = new Promise((resolve) => {
      recorder.onstop = () => { clearTimeout(timer); release(); resolve(dropped ? null : new Blob(parts, { type: recorder.mimeType || type || 'audio/webm' })); };
    });
    const stop = () => { if (recorder.state !== 'inactive') recorder.stop(); };
    recorder.start();
    timer = setTimeout(stop, most);
    return { done, stop, cancel() { dropped = true; stop(); } };
  } catch (error) { release(); throw error; }
}
