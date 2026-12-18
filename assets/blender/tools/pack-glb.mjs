// Package a Blender export using the same meshopt codec as the map tiles.
import { NodeIO } from '@gltf-transform/core';
import { writeFile } from 'node:fs/promises';
import { writeGlb } from '../../../pipeline/lib/glb.ts';

const [input, output] = process.argv.slice(2);
const doc = await new NodeIO().read(input);
await writeFile(output, await writeGlb(doc));
