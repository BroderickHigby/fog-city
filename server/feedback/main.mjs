// The feedback server on this machine, for trying the game's mic button (issue 721):
//   node server/feedback/main.mjs            then open the game with ?feedback=1&feedbackUrl=http://localhost:8790
// Memory store (gone on exit), no GitHub, no server speech to text unless FEEDBACK_FAKE_SPEECH=1.
// FEEDBACK_ADMIN_TOKEN (24+ characters) turns on /admin/feedback for scripts/feedback/review.mjs.
import { createServer } from 'node:http';
import { createFeedbackApp } from './app.mjs';
import { memoryStore } from './store-memory.mjs';

const port = Number(process.env.PORT ?? 8790);
const origins = (process.env.FEEDBACK_ORIGINS ?? 'http://localhost:5173,http://127.0.0.1:5173').split(',');
const app = createFeedbackApp({
  store: memoryStore(),
  config: { origins, adminToken: process.env.FEEDBACK_ADMIN_TOKEN ?? '', salt: 'local' },
  transcribe: process.env.FEEDBACK_FAKE_SPEECH === '1' ? async (bytes) => `(a ${bytes.byteLength} byte recording)` : null,
  // FEEDBACK_FAKE_SCREEN=1 accepts what the rules let through (no Claude call), FIXER_ON=1 shows the time estimate
  screen: process.env.FEEDBACK_FAKE_SCREEN === '1' ? async () => ({ verdict: 'work_on_it', summary: '(local, not screened)', reason: 'local' }) : null,
  fixer: { on: process.env.FIXER_ON === '1', minutesPerFix: 60 },
});

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
  headers.set('cf-connecting-ip', req.socket.remoteAddress ?? 'local');
  const body = ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks);
  const out = await app(new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers, body }));
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log(`feedback server on http://localhost:${port} (origins: ${origins.join(', ')})`));
