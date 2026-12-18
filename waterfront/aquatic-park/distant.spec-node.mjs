import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene } from 'three';
import { createMarinaLandmarks, SITES } from '../marina-landmarks/index.js';

for (const quality of ['high','low']) {
  test('museum and pier independently switch into one distant draw at '+quality+' quality', async () => {
    const scene = new Scene();
    const names = ['aquatic-park','municipal-pier'];
    const model = createMarinaLandmarks(scene,{ground:()=>3.8, sites:names, quality, cars:false});
    await model.ready;
    const far = model.group.getObjectByName('Aquatic Park distant shoreline, museum and pier');
    assert.ok(far);
    const near = quality==='high' ? 420 : 260;
    // Approach from town to see just the offshore pier in its distant representation.
    model.update({x:SITES['aquatic-park'].centre[0],z:-880});
    assert.equal(model.sites['aquatic-park'].main.visible,true);
    assert.equal(model.sites['municipal-pier'].main.visible,false);
    assert.ok(far.visible && far.geometry.drawRange.start>0);
    const pierVertices = far.geometry.drawRange.count;
    // Approach from the bay to see just the museum's distant representation.
    model.update({x:-2814,z:-1540-near-105});
    assert.ok(far.visible && far.geometry.drawRange.start===0);
    assert.equal(model.sites['municipal-pier'].main.visible,true);
    const museumVertices = far.geometry.drawRange.count;
    assert.ok(museumVertices>0 && pierVertices>0);
    for (const z of [-2300,-2600]) {
      model.update({x:-2660,z});
      const info=model.info();
      assert.equal(info.draws,1);
      assert.equal(far.geometry.drawRange.count,museumVertices+pierVertices);
      assert.equal(info.triangles,(museumVertices+pierVertices)/3);
      for(const name of names) assert.ok(info.sites[name].distant && !model.sites[name].main.visible);
    }
    model.update({x:-2725,z:-1375});
    assert.equal(far.visible,false);
    assert.ok(model.info().triangles>(museumVertices+pierVertices)/3);
    model.update({x:5000,z:4000});
    assert.equal(model.info().draws,0);
    let released=false;
    far.geometry.addEventListener('dispose',()=>{released=true;});
    model.dispose();
    assert.ok(released && scene.children.length===0);
  });
}
