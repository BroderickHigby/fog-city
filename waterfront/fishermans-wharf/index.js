import * as T from 'three';
import {Builder,rgb,triangulate} from '../marina-landmarks/geometry.js';
import {decks} from './sites.mjs';
import {addPier35Deck} from './pier35.js';
import {createDeckTop,deckMaterial,tintOf} from '../deck-surfaces/index.js';
import {runSteps} from '../air-perf/steps.mjs';

export const addFishermansWharf=(...given)=>runSteps(fishermansWharfSteps(...given));
/** The same in steps (air-perf/steps.mjs), a deck each: the wharf is built after the loading photo (wharf/index.js). */
export function* fishermansWharfSteps(scene){
  const kit=new Builder(),planks=new Builder();
  // Deck tops carry tiling timber and concrete maps with world-scale UVs (../deck-surfaces).
  // Each deck keeps its old flat colour as a tint, so the average colour does not change.
  const concreteTop=createDeckTop('concrete'),timberTop=createDeckTop('timber');
  const edge=rgb('#6b6256'),timber=rgb('#5f5041');
  for(const {name,kind,top,ring,holes} of decks){
    if(kind==='cruise-pier'){
      addPier35Deck(kit,{ring,top},concreteTop);
      yield;
      continue;
    }
    // The two fixed Hyde landings are part of the timber pier.
    const backshore=name==='Quayside',wood=name==='Hyde Street Pier'||kind==='boardwalk'||kind==='fixed-landing',floating=kind==='floating';
    // Floats were #b3b0a2. At full strength that tint bleaches the boards under the noon sun.
    const colour=floating?'#a39f91':wood?'#918778':backshore?'#938e84':'#a6a196';
    if(kind==='boardwalk'){
      const surface=rgb(colour);
      for(const tri of triangulate(ring,holes))planks.triFacing(...tri.map(([x,z])=>[x,top,z]),surface,[0,1,0]);
    }else if(wood||floating)timberTop.add(ring,holes,top,tintOf(colour,'timber'));
    else concreteTop.add(ring,holes,top,tintOf(colour,'concrete'));
    for(const loop of [ring,...holes])for(let i=0;i<loop.length;i++){
      const [x,z]=loop[i],[xx,zz]=loop[(i+1)%loop.length],dx=xx-x,dz=zz-z,len=Math.hypot(dx,dz);
      const bottom=backshore?-1.2:top-(floating?.24:.55);
      kit.panel([x,bottom,z],[xx,bottom,zz],[xx,top,zz],[x,top,z],edge);
      if(backshore||floating||len<4)continue;
      const n=Math.ceil(len/6.8);
      for(let j=0;j<n;j++){
        const t=(j+.5)/n;
        kit.cylinder(x+t*dx,-1.15,z+t*dz,.22,top+1.02,timber,6);
      }
    }
    yield;
  }
  const mesh=new T.Mesh(kit.geometry(),new T.MeshStandardMaterial({vertexColors:true,roughness:.95}));
  mesh.name='Fisherman’s Wharf quays and pier decks';mesh.receiveShadow=true;scene.add(mesh);
  yield;
  for(const [tops,name] of [[concreteTop,'Fisherman’s Wharf concrete deck tops'],[timberTop,'Fisherman’s Wharf timber deck tops']]){
    const deck=tops.mesh(name);
    if(deck)scene.add(deck);
    yield;
  }
  const wood=planks.geometry(),pos=wood.attributes.position,uv=[];
  // Run the grain lengthwise along the surveyed central boardwalk.
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i)+1440,z=pos.getZ(i)+1590;
    uv.push((x*.98-z*.20)/2.56,(z*.98+x*.20)/8);
  }
  wood.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  // ../pier39/timber.webp with its normal and ORM companions.
  const mat=deckMaterial('boardwalk',{vertexColors:false,color:0x8b8072});
  const boardwalk=new T.Mesh(wood,mat);boardwalk.name='Pier 39 timber boardwalk';
  boardwalk.receiveShadow=true;scene.add(boardwalk);
}
