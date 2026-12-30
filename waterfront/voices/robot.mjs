// The browser's built-in speech voice ("robot voice") is off in the game (owner, 2026-11-30: "too
// robotic"). A line with no recording shows as a caption only. `?robotVoice=1` brings the old
// built-in voice back, for testing only.
import { voicesOn } from './switch.mjs';

export function robotVoiceOn(search = globalThis.location?.search ?? '') {
  try { return new URLSearchParams(search).get('robotVoice') === '1' && voicesOn(); } catch { return false; }
}
/** The radio host's `speak`: the built-in voice with ?robotVoice=1, otherwise none (the line is a caption). */
export function builtInSpeaker(speak, search) {
  return robotVoiceOn(search) ? speak : () => null; // (the host asks voicesOn() before each break: radio.js)
}
