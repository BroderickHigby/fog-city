import test from 'node:test';
import assert from 'node:assert/strict';
import {buildingRecords, buildingRecordMap} from './building-records.mjs';

test('partial, repeated and mixed queries keep tile order, duplicate IDs, and original record identity', () => {
  const buildings = ['d','b','a','d','c','b'].map(id=>({id}));
  const tiles = [{buildings:buildings.slice(0,3)}, {}, {buildings:buildings.slice(3)}];
  for (const keys of [[], ['b','x'], ['d','c','b','d'], ['a','b','x'], ['c','a','d','b']]) {
    const wanted = new Set(keys);
    const expected = buildings.filter(b=>wanted.has(b.id));
    const hits = buildingRecords(tiles, keys);
    assert.equal(hits.length, expected.length);
    hits.forEach((b,i)=>assert.equal(b,expected[i]));
    const map = buildingRecordMap(tiles, wanted);
    assert.deepEqual([...map], [...new Map(expected.map(b=>[b.id,b]))]);
    map.clear();
  }
  assert.deepEqual(buildingRecords([{buildings:[{id:'b',other:true}]}], ['b']), [{id:'b',other:true}]);
});

test('empty and already cached queries never revisit the tile records, including misses', () => {
  const record={id:'a'}; let visits=0;
  const tiles=[{get buildings(){ visits++; return [record]; }}];
  assert.deepEqual(buildingRecords(tiles, []), []);assert.equal(visits,0);
  assert.deepEqual(buildingRecords(tiles, ['b','a']), [record]);assert.equal(visits,1);
  assert.deepEqual(buildingRecords(tiles, ['b']), []);assert.equal(visits,1);
  assert.deepEqual(buildingRecords(tiles, ['a']), [record]);assert.equal(visits,1);
});
