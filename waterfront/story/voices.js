// The voices of the story in the game: joins voices.mjs (when, and which line) to what happens, and to the player of the recordings.
//
// The player is globalThis.__fogStoryVoices (story-voices/): { say(id, { onEnd(whole) }) → true when it will be heard, has(id), speaking() (any voice of the
// game), seconds?(id) (its length) }. While it is not there, nothing is said. ?story=off is without the voices too; ?voices=off only without
// them. globalThis.__fogStory.info(), for the computer drivers: { chapter (the one that is on), next, played, said: [{ t (s, the game's own
// time), id, speaker, text, seconds }] }.
import { airTime } from '../missions/lines.mjs';
import { riderOf } from '../voices/riders.mjs';
import { createDeeds, createStoryVoices } from './voices.mjs';

/** Asked so often (s), not every frame: nobody hears a quarter of a second. */
const LOOK_S = 0.25;

export function attachStoryVoices(ctx) {
  const off = (key) => ctx.params?.get?.(key) === 'off';
  if (off('story') || off('voices')) return null;
  const voices = createStoryVoices({ store: ctx.storage }), deeds = createDeeds(), log = [];
  ctx.on?.((e) => voices.happened(e.type === 'fare' ? 'fare' : e.won ? 'race-won' : 'race-lost'), ['fare', 'race']);
  let left = 0;
  const ask = { dt: 0, on: false, talking: false, chapter: null, rider: null, has: null };
  function frame(f) {
    const s = f.state, car = f.g.car, player = globalThis.__fogStoryVoices, dt = f.ticks / 60;
    if (car && s.driving && !s.menu) { const kind = deeds(car, dt); if (kind) voices.happened(kind); }
    if ((left -= dt) > 0 || !dt) { ask.dt += dt; return; }
    left = LOOK_S; ask.dt += dt;
    if (!player) { ask.dt = 0; return; }
    // (a race and a challenge have voices of their own, and so has the start of a mission; on foot nobody calls. In a mission that goes on
    // for a while somebody has a light word too, or a long chase is silent: nothing of the story, that waits until it is over. Not where
    // the people of the mission speak themselves: the one on the back seat is not on the phone as well. And not while the robots come:
    // Robot night is no mission, main.js tells of it)
    const inMission = Boolean(s.mission) && !s.paid, missions = globalThis.__fogMissions;
    ask.on = s.driving && !s.menu && !s.map && !s.racing && !s.run && !ctx.night?.on() && (!inMission || (missions?.phase?.() === 'live' && !missions.speaks?.()));
    ask.talking = player.speaking();
    ask.chapter = inMission ? null : missions?.nextChapter?.() ?? null;
    ask.rider = s.fare === 'drop' ? riderOf(f.g.fare?.tripId) : null;
    ask.has = (line) => player.has(line.id);
    const line = voices.step(ask);
    ask.dt = 0;
    if (!line || !player.say(line.id, { onEnd: (whole) => { if (!whole) voices.cutOff(line); } })) return;
    voices.said(line);
    log.push({ t: +((f.g.simTick ?? 0) / 60).toFixed(1), id: line.id, speaker: line.speaker, text: line.text, seconds: player.seconds?.(line.id) ?? +airTime(line.text).toFixed(1) });
    if (log.length > 200) log.shift();
  }
  const missions = () => globalThis.__fogMissions ?? null;
  globalThis.__fogStory = Object.freeze({ info: () => ({ chapter: missions()?.live?.() ?? null, next: missions()?.nextChapter?.() ?? null, played: missions()?.story?.played?.() ?? [], said: log.map((l) => ({ ...l })) }) });
  return { frame, info: () => ({ ...voices.info(), said: log.length }), again: voices.again };
}
