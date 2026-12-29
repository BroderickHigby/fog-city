import { OPEN_BUDGET } from '../voice-budget.mjs';
import { voicesOn } from '../voices/switch.mjs';

// Spoken when a person steps out of the moving cab's way. The shared voice budget
// (voice-budget.mjs) decides when a shout may play; this file only picks the line and the voice.
// The lines are recorded in three walker voices (waterfront/voices, played by `voices`). A line
// with no recording is not voiced: the browser's built-in voice is used only with `robot` (?robotVoice=1).
export const STREET_LINES = ['Hey, watch it!', 'Whoa, easy!', 'Hey! I’m walking here!', 'Watch the road!'];
const STREET_VOICE_IDS = ['street-1', 'street-2', 'street-3'];

export function createStreetReactions(speech, Utterance, budget = OPEN_BUDGET, { voices = null, robot = false } = {}) {
  const lastDodge = new WeakMap();
  let nextLine = 0, lastTime = -Infinity, current = null, last = null;
  const busy = () => (voices?.speaking() ?? false) || (robot && Boolean(speech && (speech.speaking || speech.pending)));
  function update(car, people, seconds, inCab, enabled) {
    let closest = 10;
    for (const person of people) {
      if (!person || !Number.isFinite(person.dodges)) continue;
      const previous = lastDodge.get(person);
      lastDodge.set(person, person.dodges);
      if (previous === undefined || person.dodges <= previous || !person.dodge || person.visible === false) continue;
      closest = Math.min(closest, Math.hypot(person.x - car.x, person.z - car.z));
    }
    if (closest >= 10 || !enabled || !voicesOn() || Math.abs(car.speed) < 3 || seconds - lastTime < 9 || busy() || !budget.may('street')) return;
    const text = STREET_LINES[nextLine % STREET_LINES.length];
    const volume = (inCab ? .39 : .68) * (1 - .055 * closest);
    const voice = STREET_VOICE_IDS[nextLine % STREET_VOICE_IDS.length];
    if (voices?.play(voice, text, { gain: volume * 1.2 })) {
      last = { text, voice, source: 'recording' };
    } else if (robot && speech && Utterance) {
      const builtIn = speech.getVoices().filter(v => v.localService && /^en\b/i.test(v.lang));
      if (!builtIn.length) return;
      current = new Utterance(text);
      current.voice = builtIn[nextLine % builtIn.length];
      current.rate = 1.13;
      current.volume = volume;
      current.onend = current.onerror = () => { current = null; };
      speech.speak(current);
      last = { text, voice: current.voice?.name ?? null, source: 'built-in' };
    } else return; // no recording and no robot voice: the shout is not voiced
    nextLine++;
    lastTime = seconds;
    budget.spoke('street');
  }
  function silence() {
    voices?.stop();
    if (current) speech.cancel();
    current = null;
  }
  return { update, silence, info: () => ({ said: nextLine, last }) };
}
