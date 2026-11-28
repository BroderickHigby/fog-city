import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import assets from './assets.json' with { type:'json' };
import { prismTriangles } from './prisms.mjs';

for (const asset of Object.values(assets)) {
  test(asset.address+' preserves surveyed dimensions, shared room lighting, and facade detail budget', () => {
    const source=new URL('../../tools/facade-fit/cases/'+asset.address+'.json',import.meta.url);
    const {site}=JSON.parse(fs.readFileSync(source,'utf8'));
    assert.equal(asset.width,site.width);
    assert.equal(asset.height,site.height);
    const structuralRooms=new Set(asset.prisms.filter(p=>!p.detail && p.room).map(p=>p.room));
    for (const part of asset.prisms) {
      const triangles=prismTriangles(part);
      if (part.detail) {
        assert.equal(triangles.length,part.xy.length-2);
        if (asset.materials[part.material].surface==='glass') {
          assert.ok(structuralRooms.has(part.room));
          assert.equal(asset.rooms[part.room].length,3);
        }
      } else {
        assert.equal(triangles.length,4*part.xy.length-4);
      }
    }
  });
}
