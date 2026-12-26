// Road watch: what the screen puts over the road while the player drives (the owner, 2026-12-24, on the driving
// screen: "way too much text"). Runs in the page after page.js, with `pt` in reach. Once a second of game time, on
// the bot's own read, it looks for every drawn box of the page (text, a panel, a button, a picture) that lies over
// the road ahead of the taxi or over the taxi and its lane.
//
// pt.roadLog(): { looks: { race, pickup, ride }, boxes: [{ what, over, seconds, most, text, when }], rockets, taxi }
//   what: the id of the box (or of the panel it is in); over: 'road' | 'taxi'; seconds: the looks that found it;
//   most: the largest share of that part of the screen it took (0 to 1); when: the looks in each stage
//   rockets: every rocket control or word on the screen, with the looks that found it (the loop teaches driving: it has none)
//   taxi: every line that says "taxi" while the player drives another car, with the looks that found it
// pt.rivalLog(): { seconds, behind, mph, pack, slow }: the seconds of racing, those with a rival in front that the bot
//   could not pass (a field that slows down for a slow player can stand in the player's way), its mean speed there,
//   every ten seconds [race seconds, course metres, mph, rivals up to 50 m ahead, their mean mph], and every second
//   under 18 mph [race seconds, course metres, mph, the bot's reason, what is in front, metres to it, its mph]
// pt.coachLog(): the lines of the short tutorial (#sticky-coach, waterfront/sticky/coach.mjs) as they came:
//   [{ text, stage, after: seconds since that stage began, seconds: how long it stood there }]
(() => {
  const HZ = 60;
  // (parts of the screen as the chase camera shows them, in shares of its width and height: x0, y0, x1, y1)
  const PARTS = { road: [.35, .38, .65, .62], taxi: [.3, .62, .7, .92] };
  const COLS = 24, ROWS = 12, FAINT = .15;
  const { shows, drawn, nameOf, opacityOf, textOf } = pt.screen;
  const boxes = new Map(), rockets = new Map(), taxi = new Map(), looks = { race: 0, pickup: 0, ride: 0 }, rivals = { seconds: 0, behind: 0, mph: 0, pack: [], slow: [] };
  const coach = [], began = {};
  let last = -Infinity;
  const realRead = pt.bot.read;
  pt.bot.read = function () {
    const i = realRead.call(pt.bot);
    if (i && i.simTick - last >= HZ) {
      last = i.simTick;
      try { look(i); } catch (error) { pt.notes.push('road watch: ' + (error?.message ?? error)); }
    }
    return i;
  };

  const stageOf = (i) => (i.mode !== 'driver' || i.onFoot ? null : ['countdown', 'racing'].includes(i.race?.phase) ? 'race' : i.phase === 'pickup' ? 'pickup' : i.phase === 'drop' ? 'ride' : null);
  /** The other panels in the same place as the element `id`: [{ what, share of the element, text }], largest first; null when it is not on the screen. */
  pt.boxesOn = (id) => {
    const el = document.getElementById(id);
    if (!el || !shows(el)) return null;
    const r = el.getBoundingClientRect(), found = new Map();
    for (const n of document.body.querySelectorAll('*')) {
      if (n === el || el.contains(n) || n.contains(el) || !shows(n)) continue;
      const box = drawn(n);
      if (!box?.width || opacityOf(n) < FAINT) continue;
      const w = Math.min(box.right, r.right) - Math.max(box.left, r.left), h = Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top);
      if (w <= 0 || h <= 0) continue;
      const what = nameOf(n), share = +(w * h / (r.width * r.height)).toFixed(2);
      if (share > (found.get(what)?.share ?? 0)) found.set(what, { what, share, text: n.textContent.replace(/\s+/g, ' ').trim().slice(0, 60) });
    }
    return [...found.values()].sort((a, b) => b.share - a.share);
  };

  /** Every rocket control or word that the screen shows now. */
  function lookForRockets() {
    const words = [...document.body.querySelectorAll('*')].filter((n) => !/^(SCRIPT|STYLE)$/.test(n.tagName) && textOf(n).some((t) => /rocket/i.test(t.data)));
    for (const n of new Set([...document.querySelectorAll('[id*="rocket" i], [class*="rocket" i], [data-key="rocket"]'), ...words])) {
      if (!shows(n) || opacityOf(n) < FAINT) continue;
      const what = nameOf(n) + ' "' + n.textContent.replace(/\s+/g, ' ').trim().slice(0, 40) + '"';
      rockets.set(what, (rockets.get(what) ?? 0) + 1);
    }
  }

  /** Every line on the screen that says "taxi" while the player's car is another one (the Foschia, PR 348). */
  function lookForTaxi() {
    for (const n of document.body.querySelectorAll('*')) {
      if (/^(SCRIPT|STYLE)$/.test(n.tagName) || !textOf(n).some((t) => /\btaxi/i.test(t.data)) || !shows(n) || opacityOf(n) < FAINT) continue;
      const what = nameOf(n) + ' "' + n.textContent.replace(/\s+/g, ' ').trim().slice(0, 80) + '"';
      taxi.set(what, (taxi.get(what) ?? 0) + 1);
    }
  }

  function look(i) {
    if (i.vehicle !== 'taxi') lookForTaxi();
    const stage = stageOf(i);
    if (!stage) return;
    looks[stage]++;
    lookForRockets();
    began[stage] ??= i.simTick;
    const tutor = document.getElementById('sticky-coach'), line = tutor && shows(tutor) ? tutor.textContent.trim() : '';
    if (line && coach.at(-1)?.text !== line) coach.push({ text: line, stage, after: Math.round(stage === 'race' ? i.race.raceSeconds : (i.simTick - began[stage]) / HZ), seconds: 0 });
    if (line) coach.at(-1).seconds++;
    if (i.race?.phase === 'racing') {
      if (rivals.seconds++ % 10 === 0) {
        const c = i.car, fx = Math.sin(c.heading), fz = -Math.cos(c.heading);
        const near = i.race.field.cars.filter((r) => { const dx = r.x - c.x, dz = r.z - c.z, along = dx * fx + dz * fz; return along > 0 && along < 50 && Math.abs(dz * fx - dx * fz) < 10; });
        rivals.pack.push([Math.round(i.race.raceSeconds), Math.round(i.race.player.best), Math.round(c.speed * 2.237), near.length, near.length ? Math.round(near.reduce((sum, r) => sum + r.v, 0) / near.length * 2.237) : null]);
      }
      const plan = pt.bot.plan, lead = plan?.lead;
      if (lead?.kind === 'rival' && ['following', 'no way round'].includes(plan.why)) { rivals.behind++; rivals.mph += i.car.speed * 2.237; }
      if (i.car.speed < 8 && i.race.raceSeconds > 5 && rivals.slow.length < 90) {
        rivals.slow.push([Math.round(i.race.raceSeconds), Math.round(i.race.player.best), Math.round(i.car.speed * 2.237), pt.bot.input?.reverse ? 'backs up' : plan?.why ?? null,
          lead ? lead.id ?? lead.kind : null, lead ? Math.round(lead.along) : null, lead ? Math.round((lead.speed ?? 0) * 2.237) : null]);
      }
    }
    const W = innerWidth, H = innerHeight, found = new Map();
    for (const n of document.body.querySelectorAll('*')) {
      const r = n.getBoundingClientRect();
      if (r.right < W * .3 || r.left > W * .7 || r.bottom < H * .38 || r.top > H * .92 || !shows(n)) continue;
      const box = drawn(n);
      if (!box?.width || opacityOf(n) < FAINT) continue;
      for (const [over, [x0, y0, x1, y1]] of Object.entries(PARTS)) {
        const cw = (x1 - x0) * W / COLS, ch = (y1 - y0) * H / ROWS, key = nameOf(n) + '|' + over;
        for (let c = 0; c < COLS; c++) for (let q = 0; q < ROWS; q++) {
          const x = x0 * W + (c + .5) * cw, y = y0 * H + (q + .5) * ch;
          if (x < box.left || x > box.right || y < box.top || y > box.bottom) continue;
          let f = found.get(key);
          if (!f) found.set(key, f = { cells: new Set(), text: '' });
          f.cells.add(c * ROWS + q);
          if (!f.text) f.text = n.textContent.replace(/\s+/g, ' ').trim().slice(0, 60);
        }
      }
    }
    for (const [key, f] of found) {
      const [what, over] = key.split('|');
      const b = boxes.get(key) ?? { what, over, seconds: 0, most: 0, text: '', when: {} };
      b.seconds++;
      b.when[stage] = (b.when[stage] ?? 0) + 1;
      const share = f.cells.size / (COLS * ROWS);
      if (share > b.most) { b.most = +share.toFixed(2); b.text = f.text; }
      boxes.set(key, b);
    }
  }
  const list = (found) => [...found].map(([what, seconds]) => ({ what, seconds }));
  pt.coachLog = () => coach;
  pt.rivalLog = () => ({ seconds: rivals.seconds, behind: rivals.behind, mph: rivals.behind ? Math.round(rivals.mph / rivals.behind) : null, pack: rivals.pack, slow: rivals.slow });
  pt.roadLog = () => ({ looks, boxes: [...boxes.values()].sort((a, b) => b.seconds * b.most - a.seconds * a.most), rockets: list(rockets), taxi: list(taxi) });
})();
