// The story's lines and recordings, in a chunk of their own: main.js loads it when the game runs, and a recording is
// fetched only when its line is said. Files: assets/story-voices/<speaker>/<line id>.mp3 (scripts/audio/story-voices.py).
// A button in the pause menu, beside the sound, turns the words of the voices on (off at first; remembered).
import lines from './lines.json';
import { createStoryVoices } from './player.mjs';

const clips = import.meta.glob('../assets/story-voices/*/*.mp3', { eager: true, query: '?url', import: 'default' });
export const storyClipUrl = (speaker, id) => clips[`../assets/story-voices/${speaker}/${id}.mp3`] ?? null;
const KEY = 'fogcity.captions';
function captionsSetting() {
  let on = false;
  try { on = localStorage.getItem(KEY) === '1'; } catch { /* no storage: off at each visit */ }
  const button = Object.assign(document.createElement('button'), { id: 'captions', type: 'button' });
  const show = () => { button.textContent = on ? 'Captions on' : 'Captions off'; button.setAttribute('aria-pressed', String(on)); };
  button.addEventListener('click', () => { on = !on; show(); try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* as above */ } });
  show();
  document.getElementById('mute')?.after(button);
  return () => on;
}
/** The story (waterfront/story) finds the voices at globalThis.__fogStoryVoices: say(id), has(id), speaking(), stop(). */
export function attachStoryVoices(parts) {
  return (globalThis.__fogStoryVoices = createStoryVoices({ lines, clipUrl: storyClipUrl, captions: captionsSetting(), ...parts }));
}
