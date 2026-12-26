import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createCityGuide, estimateSeconds, nearestUnplayed, LINE_GAP_SECONDS, GENERAL_GAP_SECONDS} from './city-guide.mjs';

const places=[{id:'near',x:0,z:0,radius:100,text:'a'},{id:'far',x:60,z:0,radius:100,text:'b'},{id:'away',x:900,z:0,radius:80,text:'c'}];
const general=[{id:'ident',when:'any',text:'d'},{id:'fog',when:'fog',text:'e'},{id:'night',when:'night',text:'f'}];
const guide=()=>createCityGuide({places,general});

test('the nearest unplayed place wins, and a place plays once per session',()=>{
  const g=guide();
  const first=g.next({x:10,z:0,driving:true,weather:'clear',now:0});
  assert.deepEqual([first.kind,first.line.id],['place','near']);
  g.began('place',first.line,0,8);
  assert.equal(g.next({x:10,z:0,driving:true,now:8+LINE_GAP_SECONDS-.1}),null,'a long quiet after a line');
  const second=g.next({x:10,z:0,driving:true,now:8+LINE_GAP_SECONDS});
  assert.equal(second.line.id,'far','the played place is skipped; the next nearest plays');
  g.began('place',second.line,8+LINE_GAP_SECONDS,8);
  assert.equal(g.next({x:10,z:0,driving:true,weather:'clear',now:16+2*LINE_GAP_SECONDS+1}),null,'both places are spent and no general line is due yet');
  assert.deepEqual(g.status().played,['near','far']);
});
test('nothing starts over another line or while the player is on foot',()=>{
  const g=guide();
  assert.equal(g.next({x:0,z:0,driving:false,weather:'clear',now:500}),null,'on foot inside a radius: silence');
  const line=g.next({x:0,z:0,driving:true,now:501}).line;
  g.began('place',line,501,9);
  assert.equal(g.next({x:60,z:0,driving:true,now:505}),null,'a line is on air');
  assert.equal(g.next({x:60,z:0,driving:false,now:700}),null,'still on foot');
  assert.equal(g.next({x:60,z:0,driving:true,now:700}).line.id,'far');
});
test('general lines fill long gaps away from any sight and follow the weather',()=>{
  const g=guide();
  assert.equal(g.next({x:5000,z:5000,driving:true,weather:'fog',now:0}),null);
  const ident=g.next({x:5000,z:5000,driving:true,weather:'fog',now:41});
  assert.deepEqual([ident.kind,ident.line.id],['general','ident']);
  g.began('general',ident.line,41,5);
  assert.equal(g.next({x:5000,z:5000,driving:true,weather:'fog',now:41+5+GENERAL_GAP_SECONDS-1}),null,'a long quiet between general lines');
  const fog=g.next({x:5000,z:5000,driving:true,weather:'fog',now:300});
  assert.equal(fog.line.id,'fog');
  g.began('general',fog.line,300,5);
  assert.equal(g.next({x:5000,z:5000,driving:true,weather:'clear',now:600}).line.id,'ident','the night line waits for night');
  assert.equal(g.next({x:900,z:0,driving:true,weather:'clear',now:600}).line.id,'away','a place beats a general line');
});
test('a cut-off line frees the air but keeps the gap',()=>{
  const g=guide();
  g.began('place',places[0],0,10);
  g.stopped(2);
  assert.equal(g.next({x:60,z:0,driving:true,now:2+LINE_GAP_SECONDS-1}),null);
  assert.equal(g.next({x:60,z:0,driving:true,now:2+LINE_GAP_SECONDS}).line.id,'far');
});
test('the shipped script: 50 to 100 sourced place lines under 12 seconds, 15 general lines, two hosts',()=>{
  const script=JSON.parse(readFileSync(new URL('./guide-lines.json',import.meta.url),'utf8'));
  assert.ok(script.places.length>=50 && script.places.length<=100);
  assert.equal(script.general.length,15);
  assert.deepEqual(Object.keys(script.hosts),['a','b']);
  assert.ok((script.places.length+script.general.length)*2<=240,'at most 240 recordings for two hosts');
  const ids=new Set();
  for(const line of [...script.places,...script.general]){
    assert.ok(!ids.has(line.id),line.id);ids.add(line.id);
    assert.ok(estimateSeconds(line.text)<=12,line.id+' is too long');
    assert.ok(!/[—–]/.test(line.text),line.id);
  }
  for(const place of script.places){
    assert.match(place.source,/^https:\/\//,place.id);
    assert.ok(place.fact.length>20 && place.radius>=50 && place.radius<=220,place.id);
    assert.ok(place.roadMetres<=place.radius*.6,place.id+' has no road inside its radius');
    assert.equal(nearestUnplayed(script.places,new Set(),place.x,place.z).id,place.id,place.id+' is hidden behind a nearer place');
  }
  const weathers=new Set(script.general.map(line=>line.when));
  for(const id of ['any','morning','clear','dusk','blue-hour','night','fog'])assert.ok(weathers.has(id),id);
});
