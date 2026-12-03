import test from 'node:test';
import assert from 'node:assert/strict';
import {createStreetReactions, STREET_LINES} from './street-reactions.mjs';

function scene(sound) {
  const car={x:0,z:0,speed:11}, person={x:2,z:3,dodges:0};
  const tick=(time,on=true)=>sound.update(car,[person],time,false,on);
  return {car,person,tick};
}

test('with ?robotVoice=1 only new nearby evasive steps speak, observing mute and a shared cooldown', () => {
  const spoken = [], speech = {getVoices:()=>[{localService:true,lang:'en-US'}],speak:u=>spoken.push(u),cancel:()=>{}};
  const sound = createStreetReactions(speech, class { constructor(line) { this.text=line; } }, undefined, {robot:true});
  const {person,tick}=scene(sound);
  tick(0); person.dodge={}; person.dodges++; tick(1); tick(1.2);
  person.dodges++; tick(3); person.dodges++; tick(12,false); tick(13);
  person.x=20; person.dodges++; tick(15);
  person.x=4; person.dodges++; tick(16);
  assert.equal(spoken.length,2);
  assert.notEqual(spoken[0].text,spoken[1].text);
  assert.ok(spoken[0].volume>spoken[1].volume);
});

test('shouts play recordings in turn across the walker voices, never the built-in voice', () => {
  const builtIn = [], played = [];
  const speech = {getVoices:()=>[{localService:true,lang:'en-US'}],speak:u=>builtIn.push(u),cancel:()=>{}};
  const voices = {speaking:()=>false, stop(){}, play:(voice,text,{gain})=>{played.push({voice,text,gain});return true;}};
  const sound = createStreetReactions(speech, class { constructor(line) { this.text=line; } }, undefined, {voices});
  const {person,tick}=scene(sound);
  tick(0); person.dodge={};
  for (const t of [1, 11, 21]) { person.dodges++; tick(t); }
  assert.equal(builtIn.length, 0);
  assert.deepEqual(played.map(p=>p.voice), ['street-1','street-2','street-3']);
  assert.deepEqual(played.map(p=>p.text), STREET_LINES.slice(0,3));
  assert.equal(sound.info().last.source, 'recording');
});

test('a shout with no recording and no robot voice stays silent and does not use the voice budget', () => {
  const builtIn = [], spent = [];
  const speech = {getVoices:()=>[{localService:true,lang:'en-US'}],speak:u=>builtIn.push(u),cancel:()=>{}};
  const voices = {speaking:()=>false, stop(){}, play:()=>false};
  const budget = {may:()=>true, spoke:g=>spent.push(g)};
  const sound = createStreetReactions(speech, class {}, budget, {voices});
  const {person,tick}=scene(sound);
  tick(0); person.dodge={}; person.dodges++; tick(1);
  assert.deepEqual([builtIn.length, spent.length, sound.info().said], [0, 0, 0]);
});
