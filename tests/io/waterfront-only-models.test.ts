// The hosted build (scripts/build-web.ts) leaves out the model folders only the waterfront app
// reads (WATERFRONT_ONLY_MODELS), so the text build fits the host's 240 MB. This guards that no
// code of the hosted game (src/) asks for a file in one of them.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { WATERFRONT_ONLY_MODELS } from "../../scripts/build-web.ts";
import { ROOT } from "../helpers.ts";

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? sources(join(dir, e.name)) : /\.(ts|js|json)$/.test(e.name) ? [join(dir, e.name)] : [],
  );
}

describe("the hosted build's model folders", () => {
  it("names no folder that the hosted game's code reads", () => {
    const text = sources(join(ROOT, "src")).map((f) => readFileSync(f, "utf8").replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "")).join("\n");
    for (const folder of WATERFRONT_ONLY_MODELS) {
      expect(text.includes(`models/${folder}/`), `src/ reads models/${folder}/`).toBe(false);
    }
  });
});
