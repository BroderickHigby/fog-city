// Loaded only after stepping out of a car. These imports are URLs, not decoded audio.
import { characterFor } from '../../src/render/crowd-humans.ts';
import { RIDER_FILES } from '../occupants/roster.mjs';
import { createOverheard } from './overheard.mjs';

const clips = import.meta.glob('./clips/*.mp3', { eager: true, query: '?url&no-inline', import: 'default' });

export function streetVoices(context, bus, promenade) {
  return createOverheard(context, bus, () => promenade.visiblePeople().closest, async (line, id) => {
    const rig = RIDER_FILES[characterFor(id, RIDER_FILES.length)];
    const cast = rig.includes('/Female_') ? 'f' : 'm';
    const response = await fetch(clips[`./clips/${line}-${cast}.mp3`], { priority: 'low' });
    if (!response.ok) throw Error('Street audio unavailable');
    return context.decodeAudioData(await response.arrayBuffer());
  });
}
