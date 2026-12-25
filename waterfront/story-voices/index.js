// The story's lines and recordings, in a chunk of their own: main.js loads it when the game runs, and a recording is
// fetched only when its line is said. Files: assets/story-voices/<speaker>/<line id>.mp3 (scripts/audio/story-voices.py).
import lines from './lines.json';
import { createStoryVoices } from './player.mjs';

const clips = import.meta.glob('../assets/story-voices/*/*.mp3', { eager: true, query: '?url', import: 'default' });
export const storyClipUrl = (speaker, id) => clips[`../assets/story-voices/${speaker}/${id}.mp3`] ?? null;
/** The story (waterfront/story) finds the voices at globalThis.__fogStoryVoices: say(id), has(id), speaking(), stop(). */
export function attachStoryVoices(parts) {
  return (globalThis.__fogStoryVoices = createStoryVoices({ lines, clipUrl: storyClipUrl, ...parts }));
}
