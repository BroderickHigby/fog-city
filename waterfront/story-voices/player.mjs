// The voices that tell the story while the player drives (owner, 2026-12-25): Dax on the car phone, his engineer, the Bay
// FM host and riders. This part only says a line when it can be heard, shows it as a caption, and knows when somebody
// last spoke. Which line comes when is not decided here (waterfront/story does that).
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
 * audio(): the game's street audio; radio(): Bay FM; caption: { show(name, text, seconds), hide() };
 * busy(): somebody else's words are on the screen; clock(): seconds.
 */
export function createStoryVoices({ lines, clipUrl, audio, radio = () => null, caption = null, busy = () => false, clock }) {
  const byId = new Map(lines.map((l) => [l.id, l]));
  let mine = null, spokeAt = -Infinity, said = 0;
  const fileOf = (l) => (l && SPEAKERS[l.speaker] ? clipUrl(l.speaker, lineId(l.text)) : null);
  const recorded = new Set(lines.filter(fileOf).map((l) => l.id));
  const has = (id) => recorded.has(id);
  /** Any voice of the game: the race, the street, a story line, Bay FM's host. */
  const speaking = () => Boolean(audio()?.speaking?.() || radio()?.onAir?.());
  function over(heard) {
    const { onEnd } = mine;
    mine = null;
    caption?.hide();
    onEnd?.(heard);
  }
  /** Says a line. True only when it will be heard: recorded, the sound on, and nobody else speaks. onEnd(true) at its end, onEnd(false) when it was cut off. */
  function say(id, { onEnd } = {}) {
    const line = byId.get(id), file = fileOf(line), a = audio();
    if (!file || !a || mine || speaking() || busy()) return false;
    const { name, gain } = SPEAKERS[line.speaker];
    if (!a.voiceLine(line.speaker, line.text, { gain, file })) return false;
    mine = { id, onEnd, name, text: line.text, clip: a.voices().air, shown: false };
    return true;
  }
  /** Stops the story line on air (a race or a mission begins); other voices go on. */
  function stop() {
    if (!mine) return;
    if (audio()?.voices().air === mine.clip) audio().fadeLine();
    over(false);
  }
  /** Once a frame. `hold`: a race begins, the story is quiet. */
  function frame(hold = false) {
    if (hold) stop();
    if (mine) {
      const { clip } = mine, now = audio()?.voices();
      if (clip.state === 'playing' && now?.air === clip && now.speaking) {
        if (!mine.shown) { mine.shown = true; said++; caption?.show(mine.name, mine.text, clip.seconds + 0.5); }
      } else if (clip.state !== 'loading' || now?.air !== clip) over(clip.state === 'ended');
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
