// How fast this machine's JavaScript interpreter runs, for the timing tests that run the bundle
// without a JIT (bundle.spec-node.mjs, traffic.spec-node.mjs). Their bounds are my own, set on the
// cloud container these tests were written on; GitHub's shared runners differ from run to run (on
// Dec 16 2026 one ran the whole suite, the bundle's start and every tick about 1.55 times slower than
// the run before, with the same code), so each bound is scaled by how much slower than that
// container this machine runs a fixed piece of plain JavaScript in the same jitless process.

/** Source to put at the top of a `node --jitless -e` script: it sets `pace`, the median milliseconds of five runs of a fixed loop. */
export const PACE_SOURCE = `
    const pace = (() => {
      const runs = [];
      for (let r = 0; r < 5; r++) {
        let x = 0; const o = { a: 1, b: [1, 2, 3] }; const t = performance.now();
        for (let i = 0; i < 400000; i++) { x += Math.sin(i * 0.001) * o.b[i % 3] + (o.a = (o.a * 1103515245 + 12345) % 2147483648) * 1e-12; }
        if (!Number.isFinite(x)) throw Error('the pace loop went wrong');
        runs.push(performance.now() - t);
      }
      return runs.sort((a, b) => a - b)[2];
    })();`;

/** The loop's median on the container the bounds were set on (ms, jitless, three runs: 37.5 to 37.8). */
export const PACE_HERE_MS = 37.6;

/** How many times slower than that container this machine is (never less than 1: a faster machine keeps the bounds as they are). */
export function slowness(pace) {
  return Math.max(1, pace / PACE_HERE_MS);
}
