// Where QA notes go. With the dev server's notes endpoint (notes-server.ts) each note is saved
// at once to ~/workspace/ai-output/fog-city-qa-notes/<ride>/<note>/ and NOTES.md is rewritten.
// Without it (a built game, another server) the notes stay in this page and the ride's notes
// download as one zip with the same layout (Z, or on leaving the ride). Nothing is uploaded.
import { isNoteFile, isNoteId, isRideId, newRideId, notesMarkdown } from './note-record.ts';
import { zipStore } from './zip.mjs';

const BASE = '/__qa-notes/';

export function createNoteStore() {
  let endpoint = null; // null: not probed yet; true / false
  let root = null;
  const ride = newRideId(new Date());
  const started = new Date();
  const notes = []; // {note, files: {name: Blob}, saved: bool}
  let rideSaved = false;

  async function probe() {
    try {
      const r = await fetch(BASE + 'status', { cache: 'no-store' });
      const j = r.ok ? await r.json() : null;
      endpoint = Boolean(j?.ok); root = j?.root ?? null;
    } catch { endpoint = false; }
    return endpoint;
  }
  const ready = probe();
  const put = (path, body, type) => fetch(BASE + path, { method: 'PUT', body, headers: { 'x-qa-notes': '1', 'content-type': type } })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))));

  async function saveRemote(entry) {
    if (!isRideId(ride) || !isNoteId(entry.note.id)) throw Error('bad id');
    if (!rideSaved) { await put(`${ride}/ride.json`, JSON.stringify({ ride, started: started.toISOString() }), 'application/json'); rideSaved = true; }
    for (const [name, blob] of Object.entries(entry.files)) {
      if (!blob || !isNoteFile(name)) continue;
      await put(`${ride}/${entry.note.id}/${name}`, blob, blob.type || 'application/octet-stream');
    }
    // note.json last: the endpoint rewrites NOTES.md when it arrives
    await put(`${ride}/${entry.note.id}/note.json`, JSON.stringify(entry.note, null, 2), 'application/json');
  }

  return {
    ride, started, ready,
    get endpoint() { return endpoint; },
    get root() { return root; },
    get folder() { return root ? `${root}/${ride}` : null; },
    list: () => notes.map((n) => n.note),
    count: () => notes.length,
    nextIndex: () => (notes.length ? notes[notes.length - 1].note.index + 1 : 1),
    /** Save a note and its files ({'screenshot.png': Blob, ...}). Resolves to 'saved' or 'kept' (in the zip). */
    async add(note, files) {
      const entry = { note, files, saved: false };
      notes.push(entry);
      await ready;
      if (!endpoint) return 'kept';
      try { await saveRemote(entry); entry.saved = true; return 'saved'; } catch (e) { console.warn('QA note not saved to disk; it stays for the zip', e); return 'kept'; }
    },
    /** Remove the last note (the endpoint moves it to <ride>/_deleted/). */
    async removeLast() {
      const entry = notes.pop();
      if (!entry) return null;
      if (entry.saved) {
        try { await fetch(`${BASE}${ride}/${entry.note.id}`, { method: 'DELETE', headers: { 'x-qa-notes': '1' } }); } catch {}
      }
      return entry.note;
    },
    unsaved: () => notes.filter((n) => !n.saved).length,
    /** The ride as one zip (notes not saved to disk, or all with all = true). */
    async zip(all = false) {
      const pick = notes.filter((n) => all || !n.saved);
      const files = [];
      for (const n of pick) {
        files.push({ name: `${ride}/${n.note.id}/note.json`, data: JSON.stringify(n.note, null, 2) });
        for (const [name, blob] of Object.entries(n.files)) if (blob) files.push({ name: `${ride}/${n.note.id}/${name}`, data: new Uint8Array(await blob.arrayBuffer()) });
      }
      files.push({ name: `${ride}/NOTES.md`, data: notesMarkdown(ride, pick.map((n) => n.note), started.toLocaleString()) });
      return new Blob([zipStore(files)], { type: 'application/zip' });
    },
    async download(all = false) {
      if (!all && !notes.some((n) => !n.saved)) return false;
      const blob = await this.zip(all), a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `qa-notes-${ride}.zip`;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      for (const n of notes) n.saved = true;
      return true;
    },
  };
}
