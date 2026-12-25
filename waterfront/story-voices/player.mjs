// The voices that tell the story while the player drives (owner, 2026-12-25): Dax on the car phone, his engineer, the Bay
// FM host and riders. This part says a line, shows who speaks (its words are written when it cannot be heard: the sound is
// off, or the recording does not come), and knows when somebody last spoke. Which line comes when is not decided here (waterfront/story does that).
// The recordings play through the game's one voice player (street-audio.js voiceLine), so a line of the race or the
// street takes the air from a story line, and the music and the engine step back under it (main.js).
import { lineId } from '../voices/lines.mjs';

/** The name over the caption, and the level of the voice. */
export const SPEAKERS = Object.freeze({
  dax: { name: 'Dax', gain: 0.85 },
  engineer: { name: 'Nell', gain: 0.85 },
  bayfm: { name: 'Bay FM', gain: 0.8 },
  'rider-1': { name: 'Rider', gain: 0.85 },
  'rider-2': { name: 'Rider', gain: 0.85 },
  'rider-3': { name: 'Rider', gain: 0.85 },
});

/**
 * lines: [{ id, speaker, text }]. clipUrl(speaker, lineId(text)): the recording's address or null.
 * audio(): the game's street audio; radio(): Bay FM; caption: { show(name, text, seconds, heard), hide() };
 * busy(): somebody else's words are on the screen; clock(): seconds of the sound; now(): seconds that also run without it.
 */
export function createStoryVoices({ lines, clipUrl, audio, radio = () => null, caption = null, busy = () => false, clock, now = () => performance.now() / 1000 }) {
  const byId = new Map(lines.map((l) => [l.id, l]));
  let mine = null, spokeAt = -Infinity, said = 0;
  const fileOf = (l) => (l && SPEAKERS[l.speaker] ? clipUrl(l.speaker, lineId(l.text)) : null);
  const recorded = new Set(lines.filter(fileOf).map((l) => l.id));
  const has = (id) => recorded.has(id);
  /** Any voice of the game: the race, the street, a story line, Bay FM's host. */
  const speaking = () => Boolean(mine?.until || audio()?.speaking?.() || radio()?.onAir?.());
  /** The words instead of the voice, for as long as they take to read. */
  function write() { mine.until = now() + 2.6 + mine.text.length * 0.045; mine.shown = true; said++; caption?.show(mine.name, mine.text, mine.until - now(), false); }
  function over(heard) {
    const { onEnd } = mine;
    mine = null;
    caption?.hide();
    onEnd?.(heard);
  }
  /** Says a line. True when it will be heard, or read because the sound is off: it has a recording, and nobody else speaks. onEnd(true) at its end, onEnd(false) when it was cut off. */
  function say(id, { onEnd } = {}) {
    const line = byId.get(id), file = fileOf(line), a = audio();
    if (!file || mine || speaking() || busy()) return false;
    const { name, gain } = SPEAKERS[line.speaker];
    const heard = Boolean(a?.voiceLine(line.speaker, line.text, { gain, file }));
    mine = { id, onEnd, name, text: line.text, clip: heard ? a.voices().air : null, shown: false, until: 0 };
    if (!heard) write();
    return true;
  }
  /** Stops the story line on air (a race or a mission begins); other voices go on. */
  function stop() {
    if (!mine) return;
    if (mine.clip && audio()?.voices().air === mine.clip) audio().fadeLine();
    over(false);
  }
  /** Once a frame. `hold`: a race begins, the story is quiet. */
  function frame(hold = false) {
    if (hold) stop();
    if (mine?.until) { if (now() >= mine.until) over(true); }
    else if (mine) {
      const { clip } = mine, sound = audio()?.voices();
      if (clip.state === 'playing' && sound?.air === clip && sound.speaking) {
        if (!mine.shown) { mine.shown = true; said++; caption?.show(mine.name, mine.text, clip.seconds + 0.5, true); }
      } else if (clip.state === 'failed' && sound?.air === clip) write();
      else if (clip.state !== 'loading' || sound?.air !== clip) over(clip.state === 'ended');
    }
    if (speaking()) spokeAt = clock();
  }
  return {
    has, say, stop, speaking, frame,
    /** The clock's time when a voice was last on air (-Infinity: none yet), and the seconds since. */
    lastSpokeAt: () => spokeAt,
    quietFor: () => clock() - spokeAt,
    info: () => ({ said, id: mine?.id ?? null, quietFor: Number.isFinite(spokeAt) ? clock() - spokeAt : null, lines: byId.size, recorded: recorded.size }),
  };
}
