// The last street bay before the gap to Pier 3. The August 2021 street view
// shows four small upper sashes and a closed, translucent industrial door.
const plaster = [.94,.925,.867], stone = [.855,.838,.768], shade = [.47,.456,.402];
const green = [.042,.064,.048], railGreen = [.066,.087,.068], iron = [.091,.105,.093];
const sill = 6.18, head = 8.46, top = 10.15;

export function addPierFiveLoadingBay({p, builder, stucco=builder, glass, lighting, from, to}) {
  const width = to-from, mid = from+width*.515;
  const half = width*.291, left = mid-half, right = mid+half;
  const front = (a,b,lo,hi,d) => [p(a,lo,d),p(b,lo,d),p(b,hi,d),p(a,hi,d)];
  const face = (mesh,a,b,lo,hi,d,c) => mesh.quad(...front(a,b,lo,hi,d),c);
  const shelf = (mesh,a,b,y,back,nose,c) =>
    mesh.quad(p(a,y,back),p(b,y,back),p(b,y,nose),p(a,y,nose),c);
  const side = (mesh,x,lo,hi,back,nose,c) =>
    mesh.quad(p(x,lo,back),p(x,lo,nose),p(x,hi,nose),p(x,hi,back),c);
  function wall(a,b,lo,hi) {
    face(stucco,a,b,lo,hi,0,plaster);
    if(stucco!==builder)face(builder,a,b,lo,hi,-.135,shade);
  }
  function ledge(a,b,lo,hi,nose,c) {
    face(stucco,a,b,lo,hi,nose,c);
    shelf(stucco,a,b,lo,0,nose,shade);
    shelf(stucco,a,b,hi,0,nose,c);
    side(stucco,to,lo,hi,0,nose,c);
  }
  function pane(a,b,lo,hi,d,tint,opacity) {
    if(!glass)return;
    face(glass,a,b,lo,hi,d,tint);
    (glass.pierAlpha??=[]).push(opacity,opacity,opacity,opacity,opacity,opacity);
  }
  function light(a,b,lo,hi,d,power,tint) {
    if(!lighting)return;
    const corners=front(a,b,lo,hi,d);
    for(const i of [0,1,2,0,2,3]) {
      lighting.p.push(...corners[i]);
      lighting.c.push(...tint.map(component=>component*power[i]));
    }
  }

  // Continue the existing cornice up to the south end, and cap its return.
  // The original adjoining door and its projecting pier already own the join.
  wall(from,left,-.51,sill); wall(right,to,-.51,sill);
  const spring=4.64, rise=.52, surround=.19, leaf=-.51, glazing=leaf-.079;
  const arch=t=>spring+rise*(1-t*t);
  const crown=(t,h,d)=>p(mid+half*t,arch(t)+h,d);
  for(let i=0;i<10;i++){
    const a=i/5-1,b=(i+1)/5-1;
    stucco.quad(crown(a,surround,0),crown(b,surround,0),p(mid+half*b,sill,0),p(mid+half*a,sill,0),plaster);
    if(stucco!==builder)builder.quad(crown(a,surround,-.135),crown(b,surround,-.135),
      p(mid+half*b,sill,-.135),p(mid+half*a,sill,-.135),shade);
    stucco.quad(crown(a,0,.073),crown(b,0,.073),crown(b,surround,.073),crown(a,surround,.073),stone);
    stucco.quad(crown(a,surround,.073),crown(b,surround,.073),crown(b,surround,0),crown(a,surround,0),plaster);
    stucco.quad(crown(a,0,.073),crown(b,0,.073),crown(b,0,leaf-.04),crown(a,0,leaf-.04),shade);
    // The straight sectional leaf rolls underneath the segmental opening.
    // A dark fixed head and curved inner bead fill the space above it.
    builder.quad(p(mid+half*a,4.43,leaf),p(mid+half*b,4.43,leaf),crown(b,0,leaf),crown(a,0,leaf),green);
    builder.quad(crown(a,-.07,leaf+.034),crown(b,-.07,leaf+.034),crown(b,0,leaf+.034),crown(a,0,leaf+.034),railGreen);
  }
  for(const [x,sign] of [[left,-1],[right,1]]){
    const outside=x+sign*surround;
    face(stucco,Math.min(x,outside),Math.max(x,outside),-.20,spring+surround,.073,stone);
    side(stucco,x,-.20,spring,.073,leaf-.04,shade);
    side(stucco,outside,-.20,spring+surround,0,.073,stone);
    const inner=x-sign*.08;
    face(builder,Math.min(inner,x),Math.max(inner,x),-.19,4.46,leaf+.021,iron);
  }

  // Unfurnished, obscured glazing. Its diffuse green backing, mullions and
  // inset rebates remain separate surfaces in the five sectional columns.
  const sections=[[-.18,.91],[.99,2.15],[2.48,3.65],[3.72,4.43]];
  const panelW=(right-left)/5;
  // The opal sheet and its continuous rebate overlap the steel joint.
  // An inclined eye ray can otherwise pass behind a rail and above a panel.
  const backing=glazing-.152;
  face(builder,left-.16,right+.16,-.40,4.69,backing-.05,[.244,.291,.256]);
  for(const x of [left,right])side(builder,x,-.40,4.69,backing-.05,leaf-.005,iron);
  const spill=[.10,.47,1.14,.94,.41,.13];
  const lowPower=[.10,.47,1.17,.99], highPower=[.44,1.12,1.02,.58];
  for(let col=0;col<5;col++){
    const a=left+col*panelW,b=a+panelW;
    for(const [row,[lo,hi]] of sections.entries()){
      const lift=[.008,.035,.042,.022,.002][col]+row*.008;
      const vertex=builder.c.length;
      face(builder,a,b,lo-.030,hi+.030,backing,[.358+lift,.446+lift,.379+lift]);
      // The upper edge reflects the brighter sky. Mottling in the original
      // 2021 photograph is subtle enough to leave the sectional frame dominant.
      for(const i of [2,4,5]) {
        builder.c[vertex+i*3]+=.026;
        builder.c[vertex+i*3+1]+=.039;
        builder.c[vertex+i*3+2]+=.043;
      }
      pane(a+.039,b-.039,lo,hi,glazing,[.186,.298,.235],.34);
      // A work light diffuses over the opal leaf from just left of centre.
      // Sample the same falloff on both sides of the broad meeting rail.
      light(a,b,lo-.006,hi+.006,backing+.012,
        [lowPower[row]*spill[col],lowPower[row]*spill[col+1],
         highPower[row]*spill[col+1],highPower[row]*spill[col]],[1,.938,.747]);
    }
  }
  for(let i=0;i<=5;i++){
    const x=left+i*panelW,halfWidth=i===0||i===5?.067:.040;
    face(builder,x-halfWidth,x+halfWidth,-.19,4.46,leaf+.021,green);
    for(const edge of [x-halfWidth,x+halfWidth])side(builder,edge,-.19,4.46,glazing,leaf+.021,railGreen);
  }
  for(const [lo,hi] of [[-.22,.018],[.91,.99],[2.15,2.48],[3.65,3.72],[4.43,4.53]]){
    face(builder,left,right,lo,hi,leaf+.031,lo===2.15?green:railGreen);
    shelf(builder,left,right,hi,glazing,leaf+.031,iron);
    shelf(builder,left,right,lo,glazing,leaf+.031,green);
  }
  // Stone threshold and the slightly damp foot of the plaster jambs.
  shelf(stucco,left,right,-.103,leaf-.025,.055,shade);
  for(const [a,b] of [[from+.286,left-surround],[right+surround,to]]){
    face(stucco,a,b,-.51,.13,.026,[.458,.449,.403]);
    face(stucco,a,b,.13,.28,.026,[.634,.617,.556]);
    shelf(stucco,a,b,.28,.0,.026,stone);
  }
  for(let j=0;j<11;j++){
    const lo=.37+j*.70,hi=lo+.665;
    // Shallow rusticated ends and narrow shadow joints in the lime plaster.
    for(const [a,b] of [[from+.29,from+1.03],[to-1.38,to]]){
      face(stucco,a,b,lo,hi,.072,stone);
      shelf(stucco,a,b,lo,0,.072,shade);
      for(const x of [a,b])side(stucco,x,lo,hi,0,.072,stone);
    }
  }

  let start=from;
  for(const [index,ratio] of [.185,.39,.595,.80].entries()){
    const center=from+ratio*width,a=center-.60,b=center+.60,d=-.36;
    wall(start,a,sill,head);
    side(stucco,a,sill,head,0,d,shade);side(stucco,b,sill,head,0,d,shade);
    shelf(stucco,a,b,head,d,0,shade);shelf(stucco,a-.061,b+.061,sill,d,.102,stone);
    face(stucco,a-.061,b+.061,sill-.09,sill,.102,stone);
    face(builder,a,b,sill,head,-.99,[.078,.098,.081]);
    const hem=[7.74,7.16,7.98,7.48][index];
    face(builder,a,b,hem,head,-.65,[.19,.215,.174]);
    pane(a,b,sill,head,d,[.105,.162,.139],.26);
    for(const x of [a,center,b])face(builder,x-.025,x+.025,sill,head,d+.038,green);
    for(const [height,thick] of [[sill,.068],[sill+.56,.036],[sill+1.12,.092],[sill+1.71,.036],[head-.068,.068]])
      face(builder,a,b,height,height+thick,d+.05,green);
    if(index===1||index===3){
      light(a,b,hem,head,-.637,[.80,.60,1.06,.92],[1,.86,.68]);
      light(a,b,sill,hem,-.975,[.19,.23,.68,.53],[1,.86,.68]);
    }
    start=b;
  }
  wall(start,to,sill,head);wall(from,to,head,top);
  for(const [y,h,projection] of [[5.96,.12,.14],[9.18,.19,.20],[9.43,.30,.34],[9.94,.24,.38]])
    ledge(from,to,y,y+h,projection,stone);
  shelf(builder,from,to,top-.13,-2.65,0,[.41,.405,.38]);
}
