// A dev server whose pages never reload while files change, for the long runs of game.mjs:
//   node scripts/qa/waterfront/wild-lab/serve.mjs [4322]      then PORT=4322 node .../game.mjs OUT evals
import { createServer } from 'vite';
const server = await createServer({ server: { host: '127.0.0.1', port: +(process.argv[2] ?? 4322), strictPort: true, hmr: false, watch: null } });
await server.listen();
server.printUrls();
