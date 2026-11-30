// The QA notes endpoint: a development-only Vite plugin that saves the QA ride's notes to disk
// with no clicks. It exists only on the dev server (apply: serve, never preview or build) and
// writes only under one fixed folder: ~/workspace/ai-output/fog-city-qa-notes/<ride>/.
//
//   GET    /__qa-notes/status                     -> {ok, root}
//   PUT    /__qa-notes/<ride>/ride.json           ride start time (rewrites NOTES.md)
//   PUT    /__qa-notes/<ride>/<note>/<file>       note.json, screenshot.png, clip.webm, voice.webm (note.json rewrites NOTES.md)
//   DELETE /__qa-notes/<ride>/<note>              moves the note to <ride>/_deleted/ (rewrites NOTES.md)
//
// It refuses: any address but 127.0.0.1, a Host other than 127.0.0.1 or localhost, a foreign
// Origin, a request without the x-qa-notes header (so another web page cannot post here), a
// name outside the fixed patterns (note-record.ts), any "%", "..", "\" or empty path part, and a
// resolved path outside the root. Nothing is sent anywhere: files go to this Mac's disk only.
import type { IncomingMessage, ServerResponse } from "node:http";
import { mkdir, readFile, readdir, realpath, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import type { Plugin } from "vite";
import { isNoteFile, isNoteId, isRideId, notesMarkdown, type QaNote } from "./note-record.ts";

export const QA_NOTES_ROOT = resolve(homedir(), "workspace", "ai-output", "fog-city-qa-notes");
export const QA_NOTES_PREFIX = "/__qa-notes/";
export const MAX_NOTE_FILE_BYTES = 64 * 1024 * 1024;
const LOCAL_ADDRESSES = new Set(["127.0.0.1", "::ffff:127.0.0.1"]);
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

type Next = (error?: unknown) => void;
type Handler = (req: IncomingMessage, res: ServerResponse, next: Next) => Promise<void>;

/** The absolute path for `parts` under `root`, or null when it would leave the root. */
export function insideRoot(root: string, ...parts: string[]): string | null {
  const base = resolve(root);
  const target = resolve(base, ...parts);
  return target.startsWith(base + sep) ? target : null;
}

/** Why a request is refused (local-only rule), or null when it may go on. */
export function refusal(req: Pick<IncomingMessage, "headers" | "method"> & { socket: { remoteAddress?: string | undefined } }): string | null {
  const address = req.socket.remoteAddress ?? "";
  if (!LOCAL_ADDRESSES.has(address)) return "only 127.0.0.1 may use the notes endpoint";
  const host = String(req.headers.host ?? "");
  const hostname = host.replace(/:\d+$/, "");
  if (!LOCAL_HOSTS.has(hostname)) return "host must be 127.0.0.1 or localhost";
  const origin = req.headers.origin;
  if (origin !== undefined && origin !== `http://${host}`) return "foreign origin";
  const site = req.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin") return "not a same-origin request";
  if (req.method !== "GET" && req.headers["x-qa-notes"] !== "1") return "missing x-qa-notes header";
  return null;
}

/** The parts of a notes URL after the prefix, or null when any part is unsafe. */
export function urlParts(url: string): string[] | null {
  const path = url.split("?")[0]!;
  if (!path.startsWith(QA_NOTES_PREFIX)) return null;
  const parts = path.slice(QA_NOTES_PREFIX.length).split("/");
  if (parts.some((p) => !p || p === "." || p === ".." || /[%\\\0]/.test(p))) return null;
  return parts;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    size += b.length;
    if (size > limit) throw Object.assign(new Error("too large"), { status: 413 });
    chunks.push(b);
  }
  return Buffer.concat(chunks);
}

async function atomicWrite(file: string, data: Buffer | string): Promise<void> {
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, data);
  await rename(tmp, file);
}

/** Rewrite <ride>/NOTES.md from every note.json in the ride folder. */
export async function writeNotesIndex(rideDir: string, ride: string): Promise<number> {
  const notes: QaNote[] = [];
  for (const entry of await readdir(rideDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !isNoteId(entry.name)) continue;
    try { notes.push(JSON.parse(await readFile(join(rideDir, entry.name, "note.json"), "utf8")) as QaNote); } catch { /* a note still being written */ }
  }
  let started: string | null = null;
  try { started = (JSON.parse(await readFile(join(rideDir, "ride.json"), "utf8")) as { started?: string }).started ?? null; } catch { /* no ride.json yet */ }
  await atomicWrite(join(rideDir, "NOTES.md"), notesMarkdown(ride, notes, started));
  return notes.length;
}

/** The request handler, for any root (the plugin passes the fixed root; the specs pass a temp one). */
export function createNotesHandler({ root }: { root: string }): Handler {
  const base = resolve(root);
  return async (req, res, next) => {
    const url = req.url ?? "";
    if (!url.startsWith(QA_NOTES_PREFIX)) return next();
    const refused = refusal(req);
    if (refused) return send(res, 403, { ok: false, error: refused });
    const parts = urlParts(url);
    if (!parts) return send(res, 400, { ok: false, error: "bad path" });
    try {
      if (req.method === "GET" && parts.length === 1 && parts[0] === "status") return send(res, 200, { ok: true, root: base });
      const [ride, second, third] = parts;
      if (!isRideId(ride)) return send(res, 400, { ok: false, error: "bad ride id" });
      const rideDir = insideRoot(base, ride);
      if (!rideDir) return send(res, 400, { ok: false, error: "outside the notes folder" });
      if (req.method === "PUT" && parts.length === 2 && second === "ride.json") {
        const body = await readBody(req, 64 * 1024);
        JSON.parse(body.toString("utf8"));
        await mkdir(rideDir, { recursive: true });
        await confined(base, rideDir);
        await atomicWrite(join(rideDir, "ride.json"), body);
        const count = await writeNotesIndex(rideDir, ride);
        return send(res, 200, { ok: true, notes: count });
      }
      if (!isNoteId(second)) return send(res, 400, { ok: false, error: "bad note id" });
      const noteDir = insideRoot(base, ride, second);
      if (!noteDir) return send(res, 400, { ok: false, error: "outside the notes folder" });
      if (req.method === "PUT" && parts.length === 3) {
        if (!isNoteFile(third)) return send(res, 400, { ok: false, error: "file name not allowed" });
        const file = insideRoot(base, ride, second, third);
        if (!file) return send(res, 400, { ok: false, error: "outside the notes folder" });
        const body = await readBody(req, MAX_NOTE_FILE_BYTES);
        if (third === "note.json") {
          const note = JSON.parse(body.toString("utf8")) as Partial<QaNote>;
          if (note.id !== second || note.ride !== ride) return send(res, 400, { ok: false, error: "note.json does not match its folder" });
        }
        // The ride folder is checked before anything is made inside it (a link must not lead out).
        await mkdir(rideDir, { recursive: true });
        await confined(base, rideDir);
        await mkdir(noteDir, { recursive: true });
        await confined(base, noteDir);
        await atomicWrite(file, body);
        const count = third === "note.json" ? await writeNotesIndex(rideDir, ride) : null;
        return send(res, 200, { ok: true, bytes: body.length, notes: count, path: file });
      }
      if (req.method === "DELETE" && parts.length === 2) {
        const bin = insideRoot(base, ride, "_deleted");
        if (!bin) return send(res, 400, { ok: false, error: "outside the notes folder" });
        await confined(base, rideDir);
        await confined(base, noteDir);
        await mkdir(bin, { recursive: true });
        await rename(noteDir, join(bin, `${second}-${Date.now()}`));
        const count = await writeNotesIndex(rideDir, ride);
        return send(res, 200, { ok: true, notes: count });
      }
      return send(res, 405, { ok: false, error: "method not allowed" });
    } catch (error) {
      const status = (error as { status?: number }).status ?? ((error as { code?: string }).code === "ENOENT" ? 404 : 500);
      return send(res, status, { ok: false, error: status === 500 ? "write failed" : String((error as Error).message) });
    }
  };
}

/** A folder that a symbolic link has moved outside the root is refused. */
async function confined(base: string, dir: string): Promise<void> {
  const [realBase, realDir] = await Promise.all([realpath(base), realpath(dir)]);
  if (!realDir.startsWith(realBase + sep)) throw Object.assign(new Error("outside the notes folder"), { status: 400 });
}

/** The Vite plugin. Dev server only: never in a preview or a build. */
export function qaNotesPlugin(root: string = QA_NOTES_ROOT): Plugin {
  return {
    name: "fogcity-qa-notes",
    apply: (_config, env) => env.command === "serve" && !env.isPreview,
    configureServer(server) {
      server.middlewares.use(createNotesHandler({ root }));
    },
  };
}
