#!/usr/bin/env node
// Serve the built waterfront game (scripts/build-waterfront.mjs) as a web host does:
//   node scripts/serve-waterfront.mjs [dir=dist-waterfront] [port=4173]    then open http://127.0.0.1:<port>/
// A file with a .br or .gz beside it is sent compressed (Content-Encoding br or gzip) to a browser that
// takes it;
// other text files (html, js, css, json) are compressed on the fly. Loopback only.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css', '.json': 'application/json', '.map': 'application/json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.ktx2': 'image/ktx2', '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream', '.hdr': 'application/octet-stream', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2', '.mp4': 'video/mp4' };
const TEXT = /\.(html|js|mjs|css|json|map|svg|txt)$/;

/**
 * Start serving `dir` on 127.0.0.1:`port`; resolves to the http.Server.
 * compress: the files compressed on the fly (the public host also compresses .glb and .bin: pass
 * /\.(html|js|mjs|css|json|map|svg|txt|glb|bin)$/ to download what a player downloads).
 * line: a shared download line (qa/waterfront/line.mjs createLine) that every answer goes through.
 */
export function serveDir(dir, port, { gzip = true, compress = TEXT, line = null } = {}) {
  const root = path.resolve(dir);
  const onFly = new Map();
  const server = createServer((req, res) => {
    let file = path.join(root, decodeURIComponent((req.url ?? '/').split('?')[0]));
    if (file !== root && !file.startsWith(root + path.sep)) { res.writeHead(403); return res.end(); }
    try { if (statSync(file).isDirectory()) file = path.join(file, 'index.html'); } catch { res.writeHead(404); return res.end(); }
    if (!existsSync(file)) { res.writeHead(404); return res.end(); }
    const ext = path.extname(file).toLowerCase();
    // An ETag lets a no-cache file (city-assets, the page) be revalidated with a 304 instead of sent again
    // (a texture several loaders ask for was downloaded once per loader).
    const st = statSync(file), etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const headers = { 'content-type': TYPES[ext] ?? 'application/octet-stream', 'cache-control': /\/assets\//.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache', etag };
    // (with a line every answer is read whole and sent through it; without one, files stream as they are)
    const answer = (status, extra, from, range) => {
      if (line) return line.send(res, status, { ...headers, ...extra }, typeof from === 'string'
        ? (range ? readFileSync(from).subarray(range.start, range.end + 1) : readFileSync(from)) : from);
      res.writeHead(status, { ...headers, ...extra });
      if (typeof from === 'string') return createReadStream(from, range ?? undefined).pipe(res);
      return res.end(from ?? undefined);
    };
    if (req.headers['if-none-match'] === etag) return answer(304, {}, null);
    const takesGzip = gzip && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    const takesBr = gzip && /\bbr\b/.test(req.headers['accept-encoding'] ?? '');
    if (takesBr && existsSync(file + '.br')) {
      return answer(200, { 'content-encoding': 'br', 'content-length': statSync(file + '.br').size, vary: 'accept-encoding' }, file + '.br');
    }
    if (takesGzip && existsSync(file + '.gz')) {
      return answer(200, { 'content-encoding': 'gzip', 'content-length': statSync(file + '.gz').size, vary: 'accept-encoding' }, file + '.gz');
    }
    if (takesGzip && compress.test(ext)) {
      let z = onFly.get(file);
      if (!z) { z = gzipSync(readFileSync(file), { level: 6 }); onFly.set(file, z); }
      return answer(200, { 'content-encoding': 'gzip', 'content-length': z.byteLength, vary: 'accept-encoding' }, z);
    }
    // A file sent as it is answers a range request, as the host does (the radio asks for its first 32 s so).
    const size = st.size, range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      if (start > end) { res.writeHead(416, { 'content-range': `bytes */${size}` }); return res.end(); }
      return answer(206, { 'accept-ranges': 'bytes', 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 }, file, { start, end });
    }
    answer(200, { 'accept-ranges': 'bytes', 'content-length': size }, file);
  });
  return new Promise((done) => server.listen(port, '127.0.0.1', () => done(server)));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = path.resolve(process.argv[2] ?? 'dist-waterfront');
  const port = Number(process.argv[3] ?? 4173);
  if (!existsSync(path.join(dir, 'index.html'))) { console.error(`${dir}/index.html is missing: run node scripts/build-waterfront.mjs first`); process.exit(1); }
  await serveDir(dir, port);
  console.log(`Fog City waterfront: http://127.0.0.1:${port}/  (serving ${dir}; Ctrl-C stops)`);
}
