// The baked planting (sutro-forest.json) as a module of its own, so index.js can load it with the
// Sutro Tower landmark and not with the start's script (load-time T2, 2026-12-14).
// A dynamic import of the JSON file itself does not work everywhere: Node needs `with { type: 'json' }`,
// and with it the Vite dev server (pnpm dev, the e2e suite) fails, because Vite answers a JSON import
// with a script and the browser then refuses the file as a JSON module. This static import works in
// Node, on the dev server and in the build, which puts the data in a chunk of its own.
import forest from './sutro-forest.json' with { type: 'json' };

export default forest;
