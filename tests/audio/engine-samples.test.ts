// Recorded engine loops (public/audio/engine/, built by assets/imports/engine-samples/prepare.mjs):
// every loop is real mono Ogg Opus and a decodable MP3 that hold its loop points; every set comes
// only from CC0 recordings recorded in the import manifest and the README; the player's pure parts.
import { MPEGDecoder } from "mpg123-decoder";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ROOT, readJson } from "../helpers.ts";
import { loadBlend, loopGains, mapRpm, type EngineLoop, type EngineSet } from "../../src/audio/sample-engine.ts";

interface ShippedLoop extends EngineLoop { source: { sounds: string[] }; bytes: { ogg: number; mp3: number } }
interface ShippedSet extends Omit<EngineSet, "loops"> { loops: ShippedLoop[] }
const manifest = readJson<{ sets: Record<string, ShippedSet> }>("public/audio/engine/manifest.json");
const sources = readJson<{ files: Array<{ soundId: string; author: string; page: string; licence: string; sha256: string; acquisitionUrl: string }> }>("assets/imports/engine-samples/manifest.json");
const readme = readFileSync(join(ROOT, "assets/imports/engine-samples/README.md"), "utf8");
const loops = Object.values(manifest.sets).flatMap((s) => s.loops.map((l) => [`${s.id}/${l.name}`, l] as const));

/** Channel count and duration (last granule minus pre-skip) of an Ogg Opus file. */
function opusInfo(bytes: Uint8Array): { channels: number; durationS: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0, pages = 0, last = 0n, head: Uint8Array | null = null;
  while (offset + 27 <= bytes.length) {
    expect(String.fromCharCode(...bytes.subarray(offset, offset + 4))).toBe("OggS");
    const granule = view.getBigInt64(offset + 6, true);
    const segments = bytes[offset + 26]!;
    let body = 0;
    for (let i = 0; i < segments; i++) body += bytes[offset + 27 + i]!;
    const start = offset + 27 + segments;
    if (pages === 0) head = bytes.subarray(start, start + body);
    if (granule >= 0n) last = granule;
    offset = start + body;
    pages++;
  }
  expect(offset).toBe(bytes.length);
  expect(head && String.fromCharCode(...head.subarray(0, 8))).toBe("OpusHead");
  const preSkip = new DataView(head!.buffer, head!.byteOffset, head!.byteLength).getUint16(10, true);
  return { channels: head![9]!, durationS: Number(last - BigInt(preSkip)) / 48_000 };
}

const mp3 = new MPEGDecoder();
beforeAll(async () => { await mp3.ready; });
afterAll(() => mp3.free());

describe("recorded engine loops", () => {
  it("come only from CC0 recordings, each with its page, hash and author, all named in the README", () => {
    const used = new Set(loops.flatMap(([, l]) => l.source.sounds));
    expect(used.size).toBeGreaterThan(1);
    for (const id of used) {
      const s = sources.files.find((f) => f.soundId === id)!;
      expect(s, id).toBeTruthy();
      expect(s.licence, id).toBe("CC0-1.0");
      expect(s.page, id).toMatch(/^https:\/\/freesound\.org\/people\/[^/]+\/sounds\/\d+\/$/);
      expect(s.sha256, id).toMatch(/^[0-9a-f]{64}$/);
      expect(readme, id).toContain(s.page);
    }
  });

  it.each(loops)("%s is mono Ogg Opus holding its whole loop, with an MP3 that decodes", async (_n, l) => {
    const ogg = new Uint8Array(readFileSync(join(ROOT, "public", l.files.ogg)));
    const info = opusInfo(ogg);
    expect(info.channels).toBe(1);
    expect(info.durationS).toBeGreaterThanOrEqual(l.loopEndS + 0.03);
    await mp3.reset();
    const r = mp3.decode(new Uint8Array(readFileSync(join(ROOT, "public", l.files.mp3))));
    expect(r.errors).toEqual([]);
    expect(r.samplesDecoded / r.sampleRate).toBeGreaterThanOrEqual(l.loopEndS);
    let peak = 0;
    for (const v of r.channelData[0]!.subarray(0, r.samplesDecoded)) peak = Math.max(peak, Math.abs(v));
    expect(peak).toBeGreaterThan(0.05);
    expect(peak).toBeLessThanOrEqual(1);
  });

  it("crossfade at equal power, blend by load at equal power, and map a high-revving car into the set", () => {
    const set = manifest.sets.four!;
    const rpms = set.loops.filter((l) => l.load === "on").map((l) => l.rpm).sort((a, b) => a - b);
    for (let r = rpms[0]!; r < rpms[rpms.length - 1]!; r += 113) expect(loopGains(r, rpms).reduce((s, g) => s + g * g, 0)).toBeCloseTo(1, 9);
    expect(loadBlend(0.5).on ** 2 + loadBlend(0.5).off ** 2).toBeCloseTo(1, 9);
    const v8 = manifest.sets.v8!;
    expect(mapRpm(9000, 1000, 9000, v8)).toBeCloseTo(v8.maxRpm, 6);
  });
});
