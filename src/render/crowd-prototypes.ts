// One parsed copy of each crowd body file for the whole page. The sidewalk crowd (CrowdHumans) and the
// people in parks and at street acts (waterfront/park-life/near-bodies.js) wear the same files: whoever
// asks first fetches, parses and compacts the file (~2 MB, tens of ms), everybody else gets that copy.
// Bodies are clones that share its geometry and materials, so nobody may change the prototype itself.
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";

export type CrowdPrototype = Readonly<{
  gltf: Pick<GLTF, "scene" | "animations">;
  /** Give the copy back. True for the last user, who then frees it; a second call does nothing. */
  release: () => boolean;
}>;
type Entry = { loading: Promise<Pick<GLTF, "scene" | "animations">>; users: number };

const entries = new Map<string, Entry>();

/**
 * The file's shared copy. `read` runs only when nobody has parsed the file yet, `parse` once for everybody.
 * People share from the parse on: a download that hangs for one crowd never holds up another one.
 * A failed parse is forgotten, so the file can be tried again.
 */
export async function crowdPrototype(file: string, read: () => Promise<Uint8Array>, parse: (bytes: Uint8Array) => Promise<GLTF>): Promise<CrowdPrototype> {
  let entry = entries.get(file);
  const bytes = entry ? null : await read();
  entry ??= entries.get(file); // (somebody else may have been faster)
  if (!entry) {
    // The parser keeps the superseded primitive maps after compaction: keep only what bodies need.
    entry = { users: 0, loading: parse(bytes!).then(({ scene, animations }) => ({ scene, animations })) };
    entries.set(file, entry);
  }
  const own = entry;
  own.users++;
  const leave = (): boolean => {
    if (--own.users > 0) return false;
    if (entries.get(file) === own) entries.delete(file);
    return true;
  };
  try {
    const gltf = await own.loading;
    let held = true;
    return { gltf, release: () => { if (!held) return false; held = false; return leave(); } };
  } catch (error) {
    leave();
    throw error;
  }
}
