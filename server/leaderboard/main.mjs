// The leaderboard server: `node server/leaderboard/main.mjs` (or `pnpm board`). Local by default:
// 127.0.0.1:8788, a SQLite file under server/leaderboard/data/, mail printed to the console.
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { createApp } from './app.mjs';
import { readConfig } from './config.mjs';
import { consoleMailer } from './mailer.mjs';
import { mailerFromEnv } from './mailer-env.mjs';
import { openSqliteStore } from './store/sqlite.mjs';

export function startServer({ config = readConfig(), store = openSqliteStore(config.dbFile), mailer = consoleMailer() } = {}) {
  const app = createApp({ store, mailer, config });
  const server = http.createServer(app.handle);
  server.requestTimeout = 10_000;
  server.headersTimeout = 5_000;
  // (used run tokens and stale ones are pruned hourly; a token lives 30 minutes)
  const prune = setInterval(() => store.pruneRuns(Date.now() - 2 * config.runMaxAgeMs).catch(console.error), 60 * 60_000);
  prune.unref();
  return new Promise((resolve) => server.listen(config.port, config.host, () => resolve({
    server, store, url: `http://${config.host}:${server.address().port}`,
    async close() { clearInterval(prune); server.closeIdleConnections(); await new Promise((r) => server.close(r)); await store.close(); },
  })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // MAIL_SENDER picks the mailer (mailer-env.mjs): the console by default, a provider when hosted.
  const { mailer, label } = mailerFromEnv(process.env);
  const running = await startServer({ mailer });
  console.log(`Fog City leaderboard on ${running.url} (${label})`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => running.close().then(() => process.exit(0)));
}
