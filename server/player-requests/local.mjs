// The request server on this machine, for `?requests=1`: the same worker.mjs with its tables in memory.
//   node server/player-requests/local.mjs [port]     (pnpm requests)
// There is no speech model here: every recording is "heard" as the same sentence. GET /stored lists what came in.
import http from 'node:http';
import { handle } from './worker.mjs';
import { fakeD1 } from './test/fake-d1.mjs';

const port = Number(process.argv[2]) || 8793;
const env = { DB: fakeD1(), ALLOWED_ORIGINS: '', AI: { run: async () => ({ text: 'I want to drive a cable car up Hyde Street.', transcription_info: { duration: 3 } }) } };
http.createServer(async (req, res) => {
  const parts = [];
  for await (const part of req) parts.push(part);
  const answer = req.url === '/stored'
    ? Response.json((await env.DB.prepare('SELECT * FROM requests ORDER BY at').all()).results)
    : await handle(new Request('http://127.0.0.1:' + port + req.url, { method: req.method, headers: Object.fromEntries(Object.entries(req.headers).filter(([k]) => ['origin', 'content-type'].includes(k))), ...(parts.length ? { body: Buffer.concat(parts) } : {}) }), env);
  res.writeHead(answer.status, Object.fromEntries(answer.headers));
  res.end(Buffer.from(await answer.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log('Player requests: http://127.0.0.1:' + port + ' (open the game with ?requests=1)'));
