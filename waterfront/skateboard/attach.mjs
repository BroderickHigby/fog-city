// The way in to the hill runs. The board, the rider and the hill load when a run starts (skateboard/index.js), so a player
// who never rides pays nothing for them.
import { HILLS, hillOf, makeCourse } from './hills.mjs';

export function attachSkateboard(ctx) {
  if (!ctx.foot || ctx.params?.get('skate') === 'off') return null;
  let skate = null, loading = null;
  const load = () => (loading ??= import('./index.js').then((m) => (skate = m.createSkate({ scene: ctx.scene, ground: ctx.ground, shadows: ctx.foot.shadows, walking: ctx.foot.walking, chase: ctx.foot.chase, mount: ctx.foot.mount,
    vehicles: () => ctx.get().vehicles, audio: ctx.audio, menuOpen: () => ctx.get().menuOpen })), (error) => { loading = null; throw error; }));
  /** The top of a hill, where a run begins: { x, z, heading }. */
  const top = (id) => { const h = hillOf(id); return h && makeCourse(h).at(0, 2.2); };
  const api = {
    hills: HILLS.map(({ id, name }) => ({ id, name })), top, load,
    /** Begin a run (loads what it needs). Gives true when the rider stands on the board. */
    start: async (options) => {
      const { walking } = ctx.foot;
      walking.preload();
      const board = await load();
      // (the rider's body too, for at most 5 s: a board with nobody on it is no start)
      for (let i = 0; i < 50 && !walking.ready; i++) await new Promise((done) => setTimeout(done, 100));
      return board.start(options);
    },
    go: () => skate?.go(),
    stop: () => skate?.stop(),
    /** After a run: back at the wheel, on a clear street spot near where the board came to rest. */
    drive() { const p = ctx.foot.walking.player; skate?.stop(); return Boolean(p && ctx.act.travel(p.x, p.z)); },
    get on() { return Boolean(skate?.on); },
    info: () => skate?.info() ?? null,
  };
  globalThis.__fogSkate = api;
  return { api, info: () => ({ on: api.on, ...(api.info() ?? {}) }) };
}
