// node waterfront/assets/fleet/export.mjs
import { writeFile, mkdir } from 'node:fs/promises';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import specs from '../../../src/render/vehicle-models.json' with { type: 'json' };
import { makeFleetFamily } from './body.mjs';

// GLTFExporter reads geometry Blob payloads through FileReader in browser builds.
globalThis.FileReader = class {
  readAsArrayBuffer(blob) {
    void blob.arrayBuffer().then((result) => {
      this.result = result;
      this.onloadend();
    });
  }
};

const output = new URL('../../../public/models/waterfront-fleet/', import.meta.url);
await mkdir(output, { recursive: true });
const exporter = new GLTFExporter();
for (const spec of specs) {
  const root = makeFleetFamily(spec);
  const glb = await exporter.parseAsync(root, { binary: true });
  await writeFile(new URL(spec.id + '.glb', output), Buffer.from(glb));
  console.log(spec.id, glb.byteLength);
}
