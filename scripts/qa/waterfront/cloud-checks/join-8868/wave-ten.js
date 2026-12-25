// Paste in the console with ?perf=1, after the drive began (on foot or in the car). It skips to wave 10, the first one
// with 26 robots at once (the most that ever attack), and keeps the player alive. Then: measure 60 s from 8 s after "ready".
(async () => {
  const W = __waterfront, G = W.guns, live = () => G.robots().filter((r) => ['hunt', 'aim', 'strike', 'stagger'].includes(r.phase) && r.morph >= 1);
  if (!G.info().gun) G.key('3');
  for (let i = 0; i < 6000 && G.info().wave < 10; i++) {
    G.hurt(G.info().health - 100); W.advance(6);
    for (const r of live()) for (let k = 0; k < 16; k++) G.part(r.id, 'head');
    if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0));
  }
  for (let i = 0; i < 400 && live().length < 20; i++) { G.hurt(G.info().health - 100); W.advance(6); if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0)); }
  window.__alive = setInterval(() => G.hurt(G.info().health - 100), 100); // (clearInterval(__alive) ends it)
  console.log('ready', JSON.stringify({ wave: G.info().wave, robots: G.info().robots, attacking: live().length }));
  return { wave: G.info().wave, robots: G.info().robots, attacking: live().length, draws: W.info().draws, triangles: W.info().triangles };
})();
