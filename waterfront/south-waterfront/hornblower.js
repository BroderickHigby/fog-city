// Hornblower Landing, looking out along the finger pier. The two shelter roofs,
// parking rows and berths are located from the USDA NAIP aerial. Deck heights
// and the two vessels' cabin details are visual estimates.
import { addLandingStripes } from './landing-parking.mjs';

const heading = 54 * Math.PI / 180;
const east = Math.sin(heading), north = Math.cos(heading);
const metal = [.33,.36,.36], white = [.77,.79,.76];
const glass = [.08,.15,.18], hullColor = [.10,.15,.18];
function location(x,z,along,across) {
  return [x+east*along+north*across,z-north*along+east*across];
}
function canopy(builder,x,z,floor,length,width) {
  const roofY = floor+3.25;
  for (const side of [-1,1]) for (let t=-length/2+1;t<length/2;t+=5) {
    const [px,pz]=location(x,z,t,side*(width/2-.28));
    builder.box(px,floor,pz,.11,3.28,.11,heading,metal);
  }
  const corner=(t,d,y)=>{const [px,pz]=location(x,z,t,d);return [px,y,pz];};
  for (const side of [-1,1]) {
    const a=corner(-length/2,side*width/2,roofY), b=corner(length/2,side*width/2,roofY);
    builder.quad(a,b,corner(length/2,0,roofY+.72),corner(-length/2,0,roofY+.72),white);
    builder.beam(a,b,.12,.22,metal);
  }
}
function mooredVessel(builder, x, z, length, width, levels, paddle, waterY) {
  const point = (s,t,y) => { const [px,pz] = location(x,z,s,t); return [px,y,pz]; };
  const box = (s,t,y,w,h,d,color) => {
    const [px,pz] = location(x,z,s,t);
    builder.box(px,y,pz,w,h,d,heading,color);
  };
  const pale = [.84,.85,.80], deckPaint = [.59,.62,.60], canvas = [.88,.87,.80];
  const red = [.49,.16,.12], gold = [.70,.51,.22], darkGlass = [.095,.17,.20];
  const stations = paddle
    ? [[0,.16],[.03,.58],[.09,.88],[.18,1],[.87,1],[.97,.91],[1,.70]]
    : [[0,.04],[.08,.55],[.21,.90],[.34,1],[.85,1],[.97,.90],[1,.71]];
  function outline(bow,stern,beam) {
    const port = stations.map(([s,t]) => [bow+s*(stern-bow),t*beam*.5]);
    return [...port,...port.slice().reverse().map(([s,t]) => [s,-t])];
  }
  function slab(ring,base,top,color,topColor) {
    builder.polygon(ring.map(([s,t]) => location(x,z,s,t)),top,topColor);
    for (let i=0;i<ring.length;i++) {
      const [s,t]=ring[i], [v,w]=ring[(i+1)%ring.length];
      builder.quad(point(s,t,base),point(v,w,base),point(v,w,top),point(s,t,top),color);
    }
  }
  function guards(ring,y,railColor) {
    for(let i=0;i<ring.length;i++) {
      const [s,t]=ring[i], [v,w]=ring[(i+1)%ring.length];
      const distance=Math.hypot(v-s,w-t), count=Math.ceil(distance/3.15);
      const at=(f,h)=>point(s+(v-s)*f,t+(w-t)*f,y+h);
      for(const h of [.47,.93]) builder.quad(at(0,h),at(1,h),at(1,h+.085),at(0,h+.085),railColor);
      for(let k=0;k<count;k++) {
        const l=k/count, r=l+Math.min(.10/distance,.5/count);
        builder.quad(at(l,0),at(r,0),at(r,1),at(l,1),pale);
      }
    }
  }
  function cabin(bow,stern,beam,base,height,arched) {
    const ring = outline(bow,stern,beam);
    slab(ring,base,base+height,pale,pale);
    for(let i=0;i<ring.length;i++) {
      const [s,t]=ring[i], [v,w]=ring[(i+1)%ring.length];
      const span=Math.hypot(v-s,w-t);
      const step=Math.max(1,Math.round(span/(arched?2.0:2.6)));
      const at=(f,y)=>point(s+(v-s)*f-.045*(w-t)/span,t+(w-t)*f+.045*(v-s)/span,y);
      for(let k=0;k<step;k++) {
        const l=(k+(arched?.12:.045))/step, r=(k+(arched?.88:.955))/step;
        const sill=base+height*.22, head=base+height*(arched?.72:.84);
        builder.quad(at(l,sill),at(r,sill),at(r,head),at(l,head),darkGlass);
        if(arched) for(let n=0;n<5;n++) {
          const a=n*Math.PI/5, b=(n+1)*Math.PI/5;
          const arch=angle=>at((l+r)/2-(r-l)*Math.cos(angle)/2,head+height*.15*Math.sin(angle));
          builder.tri(at((l+r)/2,head),arch(b),arch(a),darkGlass);
        }
      }
    }
  }
  const first=waterY+2.15;
  const hull=outline(-length*.49,length*.46,width);
  slab(hull,waterY-.65,first,hullColor,deckPaint);
  const interval=paddle?2.8:3.05;
  let lastDeck=hull;
  for(let i=0;i<levels;i++) {
    const base=first+i*interval;
    const bow=length*((paddle?-.37:-.35)+i*(paddle?.025:.073));
    const stern=length*((paddle?.42:.41)-i*(paddle?.014:.033));
    const beam=width*((paddle?.76:.89)-i*(paddle?.025:.064));
    cabin(bow,stern,beam,base,interval-.19,paddle);
    guards(lastDeck,base,paddle?pale:metal);
    lastDeck=outline(bow-(paddle?3.1:3.8),stern+1.25,Math.min(width-.25,beam+(paddle?2.9:1.55)));
    slab(lastDeck,base+interval-.19,base+interval,pale,deckPaint);
  }
  const upper=first+levels*interval;
  guards(lastDeck,upper,paddle?[.53,.25,.18]:metal);
  const pilot=paddle?-length*.24:-length*.12;
  cabin(pilot-3.9,pilot+3.4,width*.43,upper,2.28,false);
  slab(outline(pilot-4.2,pilot+3.8,width*.48),upper+2.28,upper+2.52,pale,pale);
  box(pilot,0,upper+2.52,.14,2.55,.14,metal);
  box(pilot,0,upper+4.24,1.9,.12,.12,metal);
  if(paddle) {
    // The operator's Pier 3 aerial shows the two raised gangways forward,
    // a long white canopy amidships and the exposed red sternwheel aft.
    const a=-length*.046, b=length*.29, half=width*.32;
    const canopyPoint=(s,i)=>point(s,half*Math.cos(i*Math.PI/8),upper+2.65+1.35*Math.sin(i*Math.PI/8));
    for(let i=0;i<8;i++)
      builder.quad(canopyPoint(a,i),canopyPoint(b,i),canopyPoint(b,i+1),canopyPoint(a,i+1),canvas);
    for(const side of [-1,1]) {
      for(let n=0;n<8;n++) box(a+(b-a)*n/7,side*half,upper,.11,2.67,.11,pale);
      const t=side*(half+.09);
      box((a+b)/2,t,upper+1.37,.13,.78,11.1,gold);
      box((a+b)/2,t+side*.075,upper+1.47,.08,.57,10.76,red);
      const d=side*2.3, y=first+.18;
      const foot=point(-length*.431,d,y), tip=point(-length*.548,d,y+1.48);
      builder.beam(foot,tip,.86,.22,pale);
      for(const rail of [-.43,.43]) {
        builder.beam(point(-length*.431,d+rail,y+.78),point(-length*.548,d+rail,y+2.26),.055,.06,metal);
        for(let j=0;j<=4;j++) box(-length*(.431+.117*j/4),d+rail,y+1.48*j/4,.065,.81,.065,metal);
      }
    }
    const center=length*.472, radius=2.76, axis=waterY+2.7;
    for(let i=0;i<18;i++) {
      const a=i*Math.PI/9, b=(i+1)*Math.PI/9;
      const rim=(angle,t)=>point(center+radius*Math.cos(angle),t,axis+radius*Math.sin(angle));
      builder.beam(rim(a,-width*.29),rim(a,width*.29),.48,.20,red);
      for(const side of [-1,1]) {
        const d=side*width*.24;
        builder.beam(point(center,d,axis),rim(a,d),.12,.15,red);
        builder.beam(rim(a,d),rim(b,d),.12,.16,red);
      }
    }
  } else {
    // A stepped bridge, rooflights and aft vents interrupt the yacht's sun deck.
    for(const side of [-1,1]) {
      for(let n=0;n<3;n++) {
        const s=length*(.045+.078*n), t=side*width*.20;
        box(s,t,upper,1.35,.32,3.36,pale);
        box(s,t,upper+.32,1.11,.10,3.11,[.23,.32,.34]);
      }
      const [px,pz]=location(x,z,length*.20,side*width*.093);
      builder.column(px,pz,upper,upper+1.53,.46,.50,10,pale);
      builder.column(px,pz,upper+1.53,upper+1.73,.55,.50,10,hullColor);
    }
    box(length*.009,0,upper,2.20,.65,3.6,pale);
  }
}
export function addHornblowerLanding(zone,deck,waterY) {
  const y=deck.top;
  canopy(zone.solid,-89.3,-322.6,y,34.5,5.95);
  canopy(zone.solid,-72.3,-300.3,y,34.1,5.92);
  addLandingStripes(zone.solid,y+.035);
  mooredVessel(zone.solid,-147.8,-305.9,73.0,15.1,3,false,waterY);
  mooredVessel(zone.solid,-49.5,-383.0,87.5,19.2,3,true,waterY);
}
