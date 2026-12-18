// node --test waterfront/streetcar/cabin/pose.spec-node.mjs
// The streetcar's seated and standing riders against the real assets: every character the
// promenade's near walkers wear (view.js RIDER_FILES), seated by pose.mjs on layout.mjs SEAT and
// baked to a static mesh. Soles on the floor, buttocks just into the cushion, the back no deeper
// than 3 cm into the seat back, the head under the ceiling, nothing out of its place across the
// pair or into the row ahead. GLB images are dropped before parsing (no DOM in Node).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {RIDER_FILES} from '../../occupants/roster.mjs';
import {SEAT,cushionTopAt,seatBackZ,PITCH} from './layout.mjs';
import {seatRocketbox,standRocketbox,bakeSkinned,measure,measureRoot,eachVertex,SIT,HEAD_LIMIT} from './pose.mjs';

const root=new URL('../../../',import.meta.url);
function withoutImages(buf){
  const len=buf.readUInt32LE(12),json=JSON.parse(buf.subarray(20,20+len).toString());
  delete json.images;delete json.textures;delete json.samplers;
  for(const m of json.materials??[]){delete m.pbrMetallicRoughness?.baseColorTexture;delete m.pbrMetallicRoughness?.metallicRoughnessTexture;delete m.normalTexture;delete m.occlusionTexture;delete m.emissiveTexture;}
  let text=JSON.stringify(json);while(text.length%4)text+=' ';
  const rest=buf.subarray(20+len),out=Buffer.alloc(20+text.length+rest.length);
  buf.copy(out,0,0,12);out.writeUInt32LE(text.length,12);out.writeUInt32LE(0x4E4F534A,16);out.write(text,20);rest.copy(out,20+text.length);
  out.writeUInt32LE(out.length,8);return out.buffer.slice(out.byteOffset,out.byteOffset+out.byteLength);
}
async function idle(file){
  const g=await new GLTFLoader().parseAsync(withoutImages(fs.readFileSync(new URL('public/'+file,root))),'');
  const mixer=new T.AnimationMixer(g.scene);mixer.clipAction(g.animations.find(a=>a.name==='idle')).play();mixer.update(0);
  mixer.stopAllAction();mixer.uncacheRoot(g.scene);
  const seat=new T.Group();seat.add(g.scene);
  return {scene:g.scene,seat};
}
const skinned=root=>{const out=[];root.traverse(o=>{if(o.isSkinnedMesh)out.push(o);});return out;};
const cm=v=>(v*100).toFixed(1);

const rows=[];
test('every near walker sits on the streetcar seat: soles, cushion, back, head, place',async()=>{
  for(const file of RIDER_FILES){
    const {scene,seat}=await idle(file);
    const {rig,measures:m}=seatRocketbox(scene);
    assert.equal(scene.parent,seat,'the root stays in its seat frame');
    // Bake every skinned part and check the bake matches the live skinning.
    const parts=skinned(scene).map(bakeSkinned),bm=parts.map(measure);
    const union={minX:Math.min(...bm.map(b=>b.minX)),maxX:Math.max(...bm.map(b=>b.maxX)),minY:Math.min(...bm.map(b=>b.minY)),
      maxY:Math.max(...bm.map(b=>b.maxY)),minZ:Math.min(...bm.map(b=>b.minZ)),maxZ:Math.max(...bm.map(b=>b.maxZ))};
    for(const k of Object.keys(union))assert.ok(Math.abs(union[k]-m[k])<.002,`${file} bake ${k} ${union[k]} vs live ${m[k]}`);
    // Buttocks (pelvis, thighs, lower spine) on the cushion; the back on the seat back; the row ahead.
    let sink=Infinity,backDeep=-Infinity,ahead=Infinity,sole=Infinity,soleBehind=-Infinity;
    eachVertex(scene,(v,bone)=>{
      if(/Pelvis$|Thigh$|_Spine$/.test(bone)&&v.z>.04&&v.z<SEAT.depth&&Math.abs(v.x)<.22)sink=Math.min(sink,v.y-cushionTopAt(v.z));
      if(v.y>SEAT.cushionY-.03&&v.y<SEAT.backTop)backDeep=Math.max(backDeep,v.z-seatBackZ(v.y));
      if(v.y<1.0)ahead=Math.min(ahead,v.z);
      if(/Foot|Toe/.test(bone)){sole=Math.min(sole,v.y);soleBehind=Math.max(soleBehind,v.z);}
    });
    const name=file.replace(/.*\//,'').replace('.glb','');
    assert.ok(Math.abs(m.soleY)<=.015,`${name} soles ${cm(m.soleY)} cm off the floor`);
    assert.ok(Math.abs(sole)<=.015,`${name} shoes ${cm(sole)} cm off the floor`);
    assert.ok(sink>=-.025&&sink<=.01,`${name} buttocks ${cm(-sink)} cm into the cushion`);
    assert.ok(backDeep<=.03,`${name} ${cm(backDeep)} cm into the seat back`);
    assert.ok(m.headTop>=1.05&&m.headTop<=HEAD_LIMIT,`${name} head top ${m.headTop.toFixed(3)}`);
    assert.ok(Math.max(-m.minX,m.maxX)<.36,`${name} reaches ${Math.max(-m.minX,m.maxX).toFixed(3)} across`);
    assert.ok(ahead>=SIT.kneeFront-.0001,`${name} reaches ${cm(-ahead)} cm in front of the cushion below the window line`);
    assert.ok(soleBehind<SEAT.depth,`${name} foot behind the seat front`);
    assert.ok(ahead>-(PITCH-SEAT.depth),'clear of the next row');
    // Standing: a fresh copy in its idle.
    const st=await idle(file),s=standRocketbox(st.scene);
    assert.ok(Math.abs(s.soleY)<=.015,`${name} standing soles ${cm(s.soleY)}`);
    assert.ok(s.headTop<1.95&&s.headTop>1.45,`${name} standing head ${s.headTop.toFixed(3)}`);
    rows.push({name,head:+m.headTop.toFixed(3),sole:+cm(m.soleY),sink:+cm(-sink),back:+cm(backDeep),front:+cm(-ahead),
      halfW:+Math.max(-m.minX,m.maxX).toFixed(3),ankleZ:+rig.ankleZ.toFixed(3),slouch:rig.slouch,stand:+s.headTop.toFixed(3),tris:parts.reduce((n,g)=>n+(g.index?g.index.count:g.attributes.position.count)/3,0)});
  }
  console.table(rows);
});

test('the bake is static and keeps uv and index; the skinned source is untouched',async()=>{
  const {scene}=await idle(RIDER_FILES[0]);
  seatRocketbox(scene);
  const mesh=skinned(scene)[0],g=bakeSkinned(mesh);
  assert.ok(g.getAttribute('position')&&g.getAttribute('normal')&&g.getAttribute('uv'));
  assert.equal(g.getAttribute('skinIndex'),undefined);
  assert.equal(g.getAttribute('position').count,mesh.geometry.getAttribute('position').count);
  if(mesh.geometry.index)assert.equal(g.index.count,mesh.geometry.index.count);
  const nrm=g.getAttribute('normal');
  for(let i=0;i<nrm.count;i+=97)assert.ok(Math.abs(Math.hypot(nrm.getX(i),nrm.getY(i),nrm.getZ(i))-1)<1e-3);
  assert.ok(SIT.sink>0&&SIT.sink<.025);
  const live=measureRoot(scene),baked=measure(g);
  assert.ok(baked.headTop<=live.headTop+.002);
});
