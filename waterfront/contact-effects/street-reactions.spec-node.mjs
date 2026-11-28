import test from 'node:test';
import assert from 'node:assert/strict';
import {createStreetReactions} from './street-reactions.mjs';

test('only new nearby evasive steps speak, observing mute and a shared cooldown', () => {
  const spoken = [], speech = {getVoices:()=>[{localService:true,lang:'en-US'}],speak:u=>spoken.push(u),cancel:()=>{}};
  const sound = createStreetReactions(speech, class { constructor(line) { this.text=line; } });
  const car={x:0,z:0,speed:11}, person={x:2,z:3,dodges:0};
  const tick=(time,on=true)=>sound.update(car,[person],time,false,on);
  tick(0); person.dodge={}; person.dodges++; tick(1); tick(1.2);
  person.dodges++; tick(3); person.dodges++; tick(12,false); tick(13);
  person.x=20; person.dodges++; tick(15);
  person.x=4; person.dodges++; tick(16);
  assert.equal(spoken.length,2);
  assert.notEqual(spoken[0].text,spoken[1].text);
  assert.ok(spoken[0].volume>spoken[1].volume);
});
