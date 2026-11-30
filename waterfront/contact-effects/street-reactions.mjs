import { OPEN_BUDGET } from '../voice-budget.mjs';

// Spoken when a person steps out of the moving cab's way. The shared voice budget
// (voice-budget.mjs) decides when a shout may play; this file only picks the line.
const LINES = ['Hey, watch it!', 'Whoa, easy!', 'Hey! I’m walking here!', 'Watch the road!'];

export function createStreetReactions(speech, Utterance, budget = OPEN_BUDGET) {
  const lastDodge = new WeakMap();
  let nextLine = 0, lastTime = -Infinity, current = null;
  function update(car, people, seconds, inCab, enabled) {
    let closest = 10;
    for (const person of people) {
      if (!person || !Number.isFinite(person.dodges)) continue;
      const previous = lastDodge.get(person);
      lastDodge.set(person, person.dodges);
      if (previous === undefined || person.dodges <= previous || !person.dodge || person.visible === false) continue;
      closest = Math.min(closest, Math.hypot(person.x - car.x, person.z - car.z));
    }
    if (closest >= 10 || !enabled || Math.abs(car.speed) < 3 ||
        seconds - lastTime < 9 || !speech || !Utterance || speech.speaking || speech.pending || !budget.may('street')) return;
    const voices = speech.getVoices().filter(v => v.localService && /^en\b/i.test(v.lang));
    if (!voices.length) return;
    current = new Utterance(LINES[nextLine % LINES.length]);
    current.voice = voices[nextLine % voices.length];
    current.rate = 1.13;
    current.volume = (inCab ? .39 : .68) * (1 - .055 * closest);
    current.onend = current.onerror = () => { current = null; };
    nextLine++;
    lastTime = seconds;
    budget.spoke('street');
    speech.speak(current);
  }
  function silence() {
    if (current) speech.cancel();
    current = null;
  }
  return {update, silence};
}
