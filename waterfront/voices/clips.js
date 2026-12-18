// The recorded game voices on disk: waterfront/assets/voices/<voice>/<line id>.mp3
// (scripts/audio/generate-game-voices.mjs writes them; waterfront/voices/VOICES.md lists them).
import { createVoicePlayer } from './player.mjs';

const clips = import.meta.glob('../assets/voices/*/*.mp3', { eager: true, query: '?url', import: 'default' });
export const voiceClipUrl = (voice, id) => clips[`../assets/voices/${voice}/${id}.mp3`] ?? null;
export const voiceClipCount = () => Object.keys(clips).length;
export const createGameVoices = (ctx, bus) => createVoicePlayer(ctx, bus, voiceClipUrl);
