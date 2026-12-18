// One QA note as plain JSON, the ride's NOTES.md, and the name rules for ride and note folders.
// Pure: the page (waterfront/qa-ride/notes.js), the dev-server endpoint (notes-server.ts) and the
// node specs share it. One note is one task for an agent; NOTES.md lists them in order.

export const NOTE_VERSION = 1;

export const TAGS = [
  { key: "1", id: "wrong-building", label: "Wrong building" },
  { key: "2", id: "missing-building", label: "Missing building" },
  { key: "3", id: "bad-texture", label: "Bad texture" },
  { key: "4", id: "floating-sunk", label: "Floating or sunk" },
  { key: "5", id: "gap", label: "Gap" },
  { key: "6", id: "wrong-height", label: "Wrong height" },
  { key: "7", id: "missing-sign", label: "Missing sign" },
  { key: "8", id: "road-fault", label: "Road fault" },
  { key: "9", id: "other", label: "Other" },
] as const;

export type TagId = (typeof TAGS)[number]["id"];

/** The only file names a note folder may hold. */
export const NOTE_FILES = ["note.json", "screenshot.png", "clip.webm", "clip.mp4", "voice.webm", "voice.mp4", "voice.ogg"] as const;
const RIDE_ID = /^\d{4}-\d{2}-\d{2}-[a-z0-9]{4,24}$/;
const NOTE_ID = /^n\d{3,5}-\d{6}$/;

export function isRideId(id: unknown): id is string {
  return typeof id === "string" && RIDE_ID.test(id);
}
export function isNoteId(id: unknown): id is string {
  return typeof id === "string" && NOTE_ID.test(id);
}
export function isNoteFile(name: unknown): name is (typeof NOTE_FILES)[number] {
  return typeof name === "string" && (NOTE_FILES as readonly string[]).includes(name);
}

export interface Place {
  street: string;
  crossFrom: string | null;
  crossTo: string | null;
  district: string | null;
  districtName: string | null;
  lat: number;
  lon: number;
  x: number;
  z: number;
  /** Compass bearing of the ride, radians clockwise from north. */
  heading: number;
  rideMetre: number;
  repeat: boolean;
}

export interface BuildingInfo {
  /** Footprint record id (the city data's building id), when the point is on one. */
  id: string | null;
  /** generic: a city footprint drawn by the tile builder; hero: a hand-made front module; landmark: a placed landmark model. */
  kind: "generic" | "hero" | "landmark" | "none";
  /** What drew it: "tile t-5_-3", "landmark palace-of-fine-arts", "marina-houses". */
  module: string;
  /** Landmark or front name, when it has one. */
  name: string | null;
  /** Street address stand-in: the frontage street and its cross streets. */
  address: string | null;
  triangles: number;
  objectName: string | null;
  distance: number | null;
  /** Storefront categories recorded on this footprint (no shop names). */
  categories?: string[];
  heightM?: number | null;
}

export interface CameraPose {
  eye: [number, number, number];
  target: [number, number, number];
  fov: number;
  view: string;
}

export interface NoteInput {
  ride: string;
  index: number;
  createdAt: Date;
  rideSeconds: number;
  tag: TagId | null;
  written: string | null;
  transcript: { text: string; source: "browser-speech" | "none"; service: string | null } | null;
  place: Place;
  building: BuildingInfo | null;
  camera: CameraPose;
  weather: { id: string; label: string };
  files: { screenshot: string | null; clip: string | null; voice: string | null };
  media: { clipSeconds: number | null; clipPreRollSeconds: number | null; voiceSeconds: number | null; bytes: Record<string, number> };
}

export interface QaNote {
  version: number;
  id: string;
  ride: string;
  index: number;
  createdAt: string;
  localTime: string;
  rideClock: string;
  tag: TagId | null;
  tagLabel: string | null;
  text: string;
  written: string | null;
  transcript: NoteInput["transcript"];
  place: Place & { headingDeg: number; compass: string };
  building: BuildingInfo | null;
  camera: CameraPose & { pose: number[] };
  world: { weather: string; weatherLabel: string };
  files: NoteInput["files"];
  media: NoteInput["media"];
  reproduce: { url: string; capturePose: number[] };
}

const pad = (n: number, w = 2): string => String(Math.trunc(n)).padStart(w, "0");
export function localStamp(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${pad(s / 3600)}:${pad((s % 3600) / 60)}:${pad(s % 60)}`;
}
export function compass(heading: number): string {
  const deg = ((heading * 180) / Math.PI + 360) % 360;
  return ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][Math.round(deg / 45) % 8]!;
}
const round = (n: number, d = 2): number => Math.round(n * 10 ** d) / 10 ** d;

/** A new ride folder name: the local date and a random id ("2026-11-29-k3v9q2"). */
export function newRideId(now: Date, random: () => number = Math.random): string {
  let id = "";
  for (let i = 0; i < 6; i++) id += "abcdefghijkmnpqrstuvwxyz23456789"[Math.floor(random() * 32)];
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${id}`;
}

export function noteId(index: number, at: Date): string {
  return `n${pad(index, 3)}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`;
}

/** Build the stored note from what the page knows at the moment the note starts. */
export function makeNote(input: NoteInput): QaNote {
  const tag = TAGS.find((t) => t.id === input.tag) ?? null;
  const text = [input.written?.trim(), input.transcript?.text?.trim()].filter(Boolean).join(" / ");
  const { eye, target, fov } = input.camera;
  const pose = [...eye.map((v) => round(v)), ...target.map((v) => round(v)), round(fov, 1)];
  const query = new URLSearchParams({ qa: "ride", qaAt: String(Math.round(input.place.rideMetre)), qaView: input.camera.view, weather: input.weather.id });
  return {
    version: NOTE_VERSION,
    id: noteId(input.index, input.createdAt),
    ride: input.ride,
    index: input.index,
    createdAt: input.createdAt.toISOString(),
    localTime: localStamp(input.createdAt),
    rideClock: clock(input.rideSeconds),
    tag: tag?.id ?? null,
    tagLabel: tag?.label ?? null,
    text,
    written: input.written?.trim() || null,
    transcript: input.transcript,
    place: {
      ...input.place,
      lat: round(input.place.lat, 6), lon: round(input.place.lon, 6), x: round(input.place.x), z: round(input.place.z),
      heading: round(input.place.heading, 4), rideMetre: round(input.place.rideMetre, 1),
      headingDeg: Math.round((((input.place.heading * 180) / Math.PI) + 360) % 360), compass: compass(input.place.heading),
    },
    building: input.building,
    camera: { ...input.camera, eye: eye.map((v) => round(v)) as CameraPose["eye"], target: target.map((v) => round(v)) as CameraPose["target"], pose },
    world: { weather: input.weather.id, weatherLabel: input.weather.label },
    files: input.files,
    media: input.media,
    reproduce: { url: `/waterfront/?${query}`, capturePose: pose },
  };
}

const kb = (n: number | undefined): string => (n ? (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`) : "");

function placeLine(p: QaNote["place"]): string {
  const between = p.crossFrom && p.crossTo && p.crossFrom !== p.crossTo ? `, between ${p.crossFrom} and ${p.crossTo}` : p.crossFrom || p.crossTo ? `, at ${p.crossFrom ?? p.crossTo}` : "";
  return `${p.street}${between} · ${p.districtName ?? p.district ?? "no district"} · ${p.lat}, ${p.lon} · game x ${p.x}, z ${p.z} · heading ${p.headingDeg}° (${p.compass}) · ride metre ${p.rideMetre}`;
}

/** One note as a NOTES.md section. Links are relative to the ride folder. */
export function noteMarkdown(n: QaNote): string {
  const title = `${n.index}. ${n.tagLabel ?? "Note"} · ${n.place.street}${n.place.crossFrom ? ` at ${n.place.crossFrom}` : ""} (${n.place.districtName ?? n.place.district ?? "?"})`;
  const b = n.building;
  const building = b && b.kind !== "none"
    ? `${b.id ?? "no footprint id"} · ${b.kind === "generic" ? "generic footprint" : b.kind === "hero" ? "hero front" : "landmark"} · drawn by ${b.module}${b.name ? ` · "${b.name}"` : ""} · ${b.triangles.toLocaleString("en-US")} triangles${b.distance != null ? ` · ${b.distance} m away` : ""}${b.address ? ` · ${b.address}` : ""}${b.categories?.length ? ` · shops: ${b.categories.join(", ")}` : ""}`
    : "none in the centre of the view";
  const files = Object.entries(n.files).filter(([, f]) => f).map(([k, f]) => `[${f}](${n.id}/${f})${n.media.bytes[k] ? ` ${kb(n.media.bytes[k])}` : ""}`);
  const lines = [
    `## ${title}`,
    "",
    `- id: \`${n.id}\` · folder [${n.id}/](${n.id}/) · [note.json](${n.id}/note.json)`,
    `- time: ${n.localTime} (ride clock ${n.rideClock})`,
    `- tag: ${n.tagLabel ?? "none"}`,
    `- text: ${n.text ? JSON.stringify(n.text) : n.files.voice ? "(none: listen to the voice file)" : "(none)"}${n.transcript?.text ? ` (speech to text: ${n.transcript.service ?? "browser"}${n.written ? "; written part first" : ""})` : ""}`,
    `- place: ${placeLine(n.place)}${n.place.repeat ? " · on a repeated stretch" : ""}`,
    `- building: ${building}`,
    `- camera: eye ${n.camera.eye.join(", ")} · target ${n.camera.target.join(", ")} · fov ${n.camera.fov} · view ${n.camera.view}`,
    `- weather: ${n.world.weatherLabel} (\`${n.world.weather}\`)`,
    `- files: ${files.length ? files.join(" · ") : "none"}${n.media.clipSeconds ? ` · clip ${n.media.clipSeconds} s (${n.media.clipPreRollSeconds ?? 0} s before the note)` : ""}${n.media.voiceSeconds ? ` · voice ${n.media.voiceSeconds} s` : ""}`,
    `- reproduce: \`${n.reproduce.url}\` · capture pose \`[${n.reproduce.capturePose.join(", ")}]\``,
    "",
  ];
  return lines.join("\n");
}

/** The ride's NOTES.md: a header that says how to use it, then every note in order. */
export function notesMarkdown(ride: string, notes: readonly QaNote[], started: string | null = null): string {
  const sorted = [...notes].sort((a, b) => a.index - b.index || a.id.localeCompare(b.id));
  const head = [
    `# QA ride ${ride}`,
    "",
    `${started ? `Started ${/^\d{4}-\d{2}-\d{2}T/.test(started) ? localStamp(new Date(started)) : started}. ` : ""}${sorted.length} ${sorted.length === 1 ? "note" : "notes"}. One note is one task.`,
    "Each note has a folder with note.json (all fields), screenshot.png (full view at the start of the note),",
    "clip.webm (the view before and during the note) and voice.webm (the spoken note). See docs/qa-ride.md.",
    "",
  ];
  return head.join("\n") + "\n" + sorted.map(noteMarkdown).join("\n");
}
