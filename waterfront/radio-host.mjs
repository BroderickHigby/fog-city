// Bay FM plays the songs on one continuous media clock. Short host breaks have
// their own gain so that talking, skipping or muting never seeks the song.
const musicVolume = .55;
const duckedVolume = .16;
const musicLeadInSeconds = .65;
const lastBarsSeconds = 3;

export function createRadioHost(context, bus, musicGain, player, clips, landmarks, canSpeak) {
  const voiceGain = context.createGain();
  voiceGain.gain.value = .63;
  voiceGain.connect(bus);
  const buffers = new Map();
  const heard = new Set();
  const station = Object.keys(clips).filter(id => clips[id].kind === 'station');
  let stationIndex = 0;
  // Continue the station's rotation across page reloads and short rides.
  try {
    const saved = Number(globalThis.localStorage.getItem('bayFmHostCursor')) || 0;
    stationIndex = Math.max(0,saved) % Math.max(1,station.length);
  } catch { /* Private browsing can disable storage. */ }
  let nextStation = context.currentTime + 6;
  let nextLandmark = 0;
  let nextCheck = 0;
  let generation = 0;
  let loading = null;
  let voice = null;
  let position;
  let lastBreak = null;
  let spokenCount = 0;

  function volume(value, seconds) {
    musicGain.gain.setTargetAtTime(value, context.currentTime, seconds);
  }
  function cancel() {
    generation++;
    loading = null;
    if (voice) {
      voice.onended = null;
      voice.stop();
      voice.disconnect();
      voice = null;
    }
    volume(musicVolume, .12);
  }
  function eligible(length = 0) {
    return canSpeak() && !player.paused && !player.ended && context.state === 'running'
      && player.currentTime >= musicLeadInSeconds
      && Number.isFinite(player.duration) && player.duration - player.currentTime > length + lastBarsSeconds;
  }
  function closestLandmark() {
    let best = null, nearest = Infinity;
    for (const {id, x, z, radius = 115} of landmarks) {
      if (!clips[id] || heard.has(id)) continue;
      const distance = Math.hypot(position.x-x, position.z-z);
      if (distance > radius || distance >= nearest) continue;
      best = id;
      nearest = distance;
    }
    return best;
  }
  async function load(id) {
    if (buffers.has(id)) return buffers.get(id);
    const response = await fetch(clips[id].url);
    if (!response.ok) throw Error('Unavailable Bay FM break');
    const buffer = await context.decodeAudioData(await response.arrayBuffer());
    buffers.set(id, buffer);
    return buffer;
  }
  async function talk(id, stationBreak) {
    const ticket = ++generation;
    loading = id;
    try {
      const buffer = await load(id);
      if (ticket !== generation || !eligible(buffer.duration)) return;
      if (!stationBreak && closestLandmark() !== id) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(voiceGain);
      voice = source;
      source.onended = () => {
        source.disconnect();
        if (source !== voice) return;
        voice = null;
        volume(musicVolume, .22);
      };
      volume(duckedVolume, .035);
      source.start(context.currentTime + .09);
      lastBreak = id;
      spokenCount++;
      if (stationBreak) {
        stationIndex = (stationIndex + 1) % station.length;
        try { globalThis.localStorage.setItem('bayFmHostCursor',String(stationIndex)); } catch { /* optional */ }
      }
      else heard.add(id);
      // Make room for the next sight whilst leaving stretches of uninterrupted music.
      nextLandmark = context.currentTime + buffer.duration + (stationBreak ? 3 : 6);
      nextStation = context.currentTime + buffer.duration + 44;
    } catch {
      if (ticket === generation) {
        cancel();
        nextCheck = context.currentTime + 10;
      }
    } finally {
      if (ticket === generation) loading = null;
    }
  }
  function update(car) {
    position = car;
    const now = context.currentTime;
    if (voice || loading || now < nextCheck) return;
    nextCheck = now + .3;
    if (!eligible()) return;
    const artwork = now >= nextLandmark ? closestLandmark() : null;
    if (artwork) void talk(artwork, false);
    else if (station.length && now >= nextStation) void talk(station[stationIndex], true);
  }
  function status() {
    return {speaking: voice ? lastBreak : null, spokenCount, lastBreak};
  }
  return {update, cancel, status};
}
