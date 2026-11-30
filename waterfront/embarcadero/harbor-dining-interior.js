// The operator's lounge has leather banquettes, round dining tables, a counter
// with stools, warm bottle shelves and mounted fish. Compose them in real depth
// so the sightlines shift between the two windows and the revolving entrance.
export function addDiningRoom({face, panel, box}, width) {
  const floor = .14, ceiling = 3.63, back = 4.92;
  const walnut = 0x684936, oak = 0xac815b, brass = 0xa48053, leather = 0x82503b;
  box('wood',0x8c7053,.03,width-.03,-.02,floor,.04,back+.09);
  box('wood',0x554a41,.02,width-.02,ceiling,ceiling+.12,.06,back+.09);
  box('wood',walnut,.02,width-.02,floor,ceiling,back,back+.09);
  for(const x of [.01,width-.10]) box('wood',0x796351,x,x+.09,floor,ceiling,.10,back+.1);

  // Revolved convex sections let chairs, bottles, pendant shades and tabletops
  // share simple closed surfaces while retaining their individual profiles.
  function turned(kind,color,x,d,rings,steps=12) {
    const ring = ([y,r])=>Array.from({length:steps},(_,i)=>{
      const a=i*Math.PI*2/steps;
      return [x+r*Math.cos(a),y,d+r*Math.sin(a)];
    });
    let last=ring(rings[0]);
    face(kind,color,last);
    for(const shape of rings.slice(1)) {
      const next=ring(shape);
      for(let i=0;i<steps;i++) {
        const j=(i+1)%steps;
        face(kind,color,[last[i],last[j],next[j],next[i]]);
      }
      last=next;
    }
    face(kind,color,last);
  }
  function pendant(x,d,y,r) {
    turned('metal',brass,x,d,[[y+.28,.012],[ceiling,.012]],8);
    turned('metal',0x82613d,x,d,[[y+.19,.10],[y+.27,.048]],12);
    turned('shade',0xffdb9c,x,d,[[y,.68*r],[y+.045,r],[y+.11,.95*r],[y+.205,.27*r]],20);
    turned('metal',brass,x,d,[[y+.035,r+.009],[y+.052,r+.009]],20);
  }
  function chair(x,d,dir) {
    const b=floor+.42;
    box('wood',walnut,x-.24,x+.24,b-.07,b,d-.22,d+.22);
    box('room',leather,x-.246,x+.246,b,b+.075,d-.22,d+.22);
    for(const off of [-.183,.183]) {
      for(const z of [-.16,.16]) box('wood',walnut,x+off-.025,x+off+.025,floor,b,d+z-.025,d+z+.025);
      box('wood',walnut,x+off-.027,x+off+.027,b,b+.43,d+.19*dir-.024,d+.19*dir+.024);
    }
    for(const [l,r,z] of [[-.235,-.13,.16],[-.13,.13,.21],[.13,.235,.16]]) {
      box('room',0x945e46,x+l,x+r,b+.215,b+.405,d+dir*z-.042,d+dir*z+.042);
    }
  }
  function table(x,d,r) {
    turned('metal',0x70624f,x,d,[[floor,.23],[floor+.045,.23],[floor+.09,.075],[floor+.69,.05]]);
    turned('wood',oak,x,d,[[floor+.68,r-.025],[floor+.70,r],[floor+.76,r]],24);
    for(const delta of [-.21,.19]) {
      turned('room',0xeadfc4,x+.04,d+delta,[[floor+.762,.101],[floor+.775,.117]],12);
      turned('crystal',0xd3d5c3,x-.18,d+delta,[[floor+.775,.026],[floor+.84,.012],[floor+.90,.04],[floor+.94,.035]],8);
    }
  }

  // Left window: a plaster-lined dining niche over channel-tufted leather.
  // The banquette is broken into individual cushions, with piping along its crest.
  box('room',0xc0a688,.25,5.85,.26,3.42,3.57,3.73);
  box('wood',0x634530,.28,5.82,1.47,1.53,3.43,3.68);
  box('wood',walnut,.31,5.82,floor,.51,2.85,3.52);
  for(let x=.34,i=0;x<5.70;x+=.43,i++) {
    const col=[0x89543b,0x965f44,0x8d593e][i%3], r=Math.min(x+.413,5.80);
    box('room',col,x,r,.51,.67,2.77,3.51);
    face('room',col,[[x,.65,3.27],[r,.65,3.27],[r,1.43,3.47],[x,1.43,3.47]]);
    box('room',0xb27a56,x,r,1.416,1.45,3.44,3.51);
  }
  for(const [x,d,r] of [[1.38,2.12,.49],[3.26,2.08,.53],[4.98,2.32,.44]]) {
    table(x,d,r);chair(x+.22,d-.63,-1);
  }
  for(const x of [1.12,3.87]) {
    box('wood',walnut,x-.33,x+.33,1.80,2.60,3.49,3.59);
    panel('room',0xbdb9a3,x-.285,x+.285,1.85,2.55,3.48);
    panel('room',0x697f79,x-.24,x+.24,1.92,2.07,3.47);
  }
  pendant(1.58,1.99,2.43,.245);pendant(3.54,2.30,2.37,.295);

  // The physical bar is visible from the other window; localized amber glass
  // shelf backs, brass rails and a lit counter edge separate staff and guests.
  const lo=width*.51, hi=width-.30, backbar=3.76;
  box('wood',0x674431,lo,hi,floor,3.41,backbar,backbar+.15);
  box('wood',0x6b4730,lo-.08,hi,.17,1.04,3.22,backbar+.04);
  box('stone',0xb5a38e,lo-.12,hi,1.04,1.11,3.14,backbar+.04);
  const cell=(hi-lo)/3;
  for(let c=0;c<3;c++) {
    const l=lo+c*cell+.08,r=lo+(c+1)*cell-.08;
    panel('shade',[0xe5b67b,0xf2d09a,0xd8af76][c],l,r,1.30,2.23,backbar-.015);
    for(const edge of [l-.045,r]) box('wood',0x513c30,edge,edge+.045,1.16,2.34,3.40,backbar);
    for(const [s,y] of [1.18,1.74].entries()) {
      box('wood',oak,l,r,y,y+.052,3.36,backbar);
      box('glow',0xffca85,l+.035,r-.035,y+.005,y+.028,3.345,3.36);
      for(let n=0;n<8;n++) {
        if((n+s+c)%6===0)continue;
        const step=(r-l-.22)/8, x=l+.13+n*step, d=3.50+.026*((n+c)%3);
        const base=y+.053, h=.20+.045*((n+s+2*c)%4), rad=.043+.007*(n%3);
        const col=[0x505c3e,0x91663c,0x725342,0x414d4a][(n+s+c)%4];
        turned('room',col,x,d,[[base,rad],[base+h,rad],[base+h+.037,.021],[base+h+.102,.02]],8);
        box('room',0xe7dec0,x-rad*.7,x+rad*.7,base+.061,base+h-.028,d-rad-.001,d-rad+.015);
      }
    }
  }
  // A small brass fish on the timber above the backbar reflects the lounge reference.
  const fish=lo+(hi-lo)*.60, y=2.73;
  face('metal',0xc7b28b,[[fish-.62,y,3.64],[fish-.21,y+.19,3.53],[fish+.33,y+.11,3.55],[fish+.55,y,3.60],
    [fish+.18,y-.10,3.53],[fish-.30,y-.12,3.54]]);
  face('metal',brass,[[fish-.56,y,3.64],[fish-.83,y+.17,3.60],[fish-.81,y-.12,3.59]]);
  const start=width*.61,end=width-.21;
  box('wood',0x996b49,start,end,floor,1.025,1.97,2.68);
  box('stone',0xb3a28e,start-.045,end+.045,1.025,1.105,1.88,2.75);
  box('shade',0xefbe83,start+.025,end-.025,.955,.991,1.96,2.01);
  for(let x=start+.12;x<end-.07;x+=.20) box('wood',0x76543d,x,x+.027,.22,.94,1.944,1.97);
  for(const x of [start+.48,start+1.52,start+2.80,end-.45]) {
    turned('metal',0x716452,x,1.36,[[floor,.19],[floor+.04,.18],[floor+.10,.031],[.79,.031]]);
    turned('room',0x7b523e,x,1.36,[[.76,.185],[.79,.215],[.85,.21]],16);
  }
  pendant(start+.93,2.14,2.31,.205);pendant(end-.95,2.14,2.31,.205);
}
