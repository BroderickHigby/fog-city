// South room of Pier 1½ on the Embarcadero. Stations increase southeast on
// the county's west wall. USGS 2023 returns put the jambs at 112.728 / 118.54.
export const lobbyBarBay = {start:110.355, end:120.790, center:115.634};

const plaster = [.95,.928,.864], stone = [.97,.95,.882], shadowStone = [.68,.627,.535];
const darkWood = [.047,.056,.042], bead = [.118,.112,.076], oak = [.31,.184,.082];
const teal = [.056,.24,.23], bronze = [.31,.255,.119];
const shelfWood = [.221,.133,.074], ivory = [.80,.721,.568];

export function addPierHalfLobbyBar({p,builder:b,stucco=b,glass,lighting,joinEnd}) {
  const {start:left,end:right,center} = lobbyBarBay;
  const l=112.728,r=118.54,sill=.855,spring=4.65,rise=.72;
  const at=(x,y,d)=>p(x,y,d);
  const face=(mesh,l,r,b,t,d,color)=>
    mesh.quad(at(l,b,d),at(r,b,d),at(r,t,d),at(l,t,d),color);
  function casing(l,r,lo,hi,back,front,color,mesh=b,bottom=true,foot=false) {
    if(foot)plasterFoot(l,r,lo,hi,front,color);
    else face(mesh,l,r,lo,hi,front,color);
    mesh.quad(at(l,hi,front),at(r,hi,front),at(r,hi,back),at(l,hi,back),color);
    if(bottom)mesh.quad(at(l,lo,back),at(r,lo,back),at(r,lo,front),at(l,lo,front),color);
    mesh.quad(at(l,lo,back),at(l,lo,front),at(l,hi,front),at(l,hi,back),color);
    mesh.quad(at(r,lo,front),at(r,lo,back),at(r,hi,back),at(r,hi,front),color);
  }
  function pane(vertices, color, low, high) {
    if (!glass) return;
    glass.quad(...vertices,color);
    (glass.pierAlpha??=[]).push(low,low,high,low,high,high);
  }
  function glow(l,r,b,t,d,bottom,top) {
    if (!lighting) return;
    const points=[at(l,b,d),at(r,b,d),at(r,t,d),at(l,t,d)];
    for (const i of [0,1,2,0,2,3]) {
      const k=i<2?bottom:top;
      lighting.p.push(...points[i]); lighting.c.push(k,k*.65,k*.31);
    }
  }
  function room(l,r,lo,hi,near,back,floor,walls,ceil) {
    b.quad(at(l,lo,near),at(r,lo,near),at(r,lo,back),at(l,lo,back),floor);
    b.quad(at(l,hi,back),at(r,hi,back),at(r,hi,near),at(l,hi,near),ceil);
    for(const x of [l,r]) b.quad(at(x,lo,back),at(x,lo,near),at(x,hi,near),at(x,hi,back),walls);
    face(b,l,r,lo,hi,back,walls);
  }
  // Each run shares its boundary vertices with the masonry above; the only
  // surface spanning the carved opening at eye height is recessed clear glass.
  const rad=(r-l)/2, trim=.22, depth=-.36;
  function curve(t,w,d) {
    return at(center+(rad+w)*Math.cos(t),spring+(rise+w)*Math.sin(t),d);
  }
  // The foot of the historic wall is exposed to pavement spray. Put the
  // stain in the plaster vertex colours so the underlying scan and its
  // normal map carry through, with no decal over the sidewalk.
  function plasterFoot(l,r,lo,hi,d,color) {
    const cols=Math.max(2,Math.ceil((r-l)/.38));
    const rows=[lo,Math.max(lo+.015,.09),.31,.54,hi];
    const damp=(x,y)=>{
      const lift=.15+.07*Math.sin(x*3.17)+.047*Math.sin(x*7.08)
        +.14*Math.exp(-((x-left)**2)/.40)+.11*Math.exp(-((x-right)**2)/.48);
      return Math.max(0,Math.min(1,(lift+.38-y)/.49))**1.35;
    };
    for(let i=0;i<cols;i++)for(let j=0;j<rows.length-1;j++){
      const x0=l+(r-l)*i/cols,x1=l+(r-l)*(i+1)/cols,y0=rows[j],y1=rows[j+1];
      const c0=stucco.c.length;
      face(stucco,x0,x1,y0,y1,d,color);
      const points=[[x0,y0],[x1,y0],[x1,y1],[x0,y0],[x1,y1],[x0,y1]];
      points.forEach(([x,y],v)=>{
        const k=damp(x,y);
        [0.54,0.59,0.62].forEach((loss,ch)=>{stucco.c[c0+3*v+ch]=color[ch]*(1-loss*k);});
      });
    }
  }
  // The fine finishes are distance-culled. Use the permanent zone's solid
  // buffer for a second punched shell 10 cm behind the plaster face, like
  // the adjoining south wing. Keep every aperture clear through both tiers.
  const shell=[.70,.665,.574];
  function wall(l,r,lo,hi) {
    if(stucco!==b)face(b,l,r,lo,hi,-.104,shell);
    face(stucco,l,r,lo,hi,0,plaster);
  }
  if(stucco!==b)face(b,left,joinEnd,-.44,sill,-.104,shell);
  plasterFoot(left,joinEnd,-.44,sill,0,plaster);
  wall(left,l-trim,sill,5.94);
  wall(r+trim,joinEnd,sill,5.94);
  if(stucco!==b) {
    // A coarser segment count is sufficient at distance. The inner edge stays
    // just behind the carved rebate at normal playing range.
    for(let i=0;i<12;i++) {
      const a=Math.PI*(1-i/12),c=Math.PI*(1-(i+1)/12);
      const v=curve(a,.012,-.104),u=curve(c,.012,-.104);
      const top=p(0,5.94,0)[1]; b.quad(v,u,[u[0],top,u[2]],[v[0],top,v[2]],shell);
    }
    for(let x of [l,r]){
      const sg=x<center?-1:1,e=x+sg*trim;
      x=x+sg*.012;
      face(b,Math.min(x,e),Math.max(x,e),sill,5.94,-.104,shell);
    }
  }
  const profiles=[
    [trim,0],[trim,.058],[.151,.084],[.135,.131],[.069,.142],[.038,.110],[0,.104],[0,depth],
    [-.069,depth],[-.086,depth-.027],
  ];
  for(let i=0;i<22;i++) {
    const a=Math.PI*(1-i/22),c=Math.PI*(1-(i+1)/22);
    const av=curve(a,trim,0),cv=curve(c,trim,0);
    stucco.quad(av,cv,[cv[0],p(0,5.94,0)[1],cv[2]],[av[0],p(0,5.94,0)[1],av[2]],plaster);
    for(let j=1;j<profiles.length;j++) {
      const [oa,da]=profiles[j-1],[ob,db]=profiles[j];
      (j<8?stucco:b).quad(curve(a,oa,da),curve(c,oa,da),curve(c,ob,db),curve(a,ob,db),
        j===7?shadowStone:j>7?darkWood:stone);
    }
    // Curved transom meets the straight transom rail; all clear lights form
    // a physical plane. Their alpha remains in the existing glass draw.
    const v=curve(a,-.086,depth-.075),u=curve(c,-.086,depth-.075);
    const base=p(0,spring-.04,0)[1];
    pane([[v[0],base,v[2]],[u[0],base,u[2]],u,v],[.35,.46,.49],.17,.27);
  }
  for(const sign of [-1,1]) {
    const side=sign<0?l:r;
    for(let j=1;j<profiles.length;j++) {
      const [oa,da]=profiles[j-1],[ob,db]=profiles[j];
      const x=side+sign*oa,z=side+sign*ob;
      (j<8?stucco:b).quad(at(x,sill,da),at(z,sill,db),at(z,spring,db),at(x,spring,da),
        j===7?shadowStone:j>7?darkWood:stone);
    }
  }
  casing(l-.10,r+.10,sill-.105,sill,-.43,.145,stone,stucco);
  const frameD=depth-.03, glassD=depth-.075;
  pane([at(l+.086,sill,glassD),at(r-.086,sill,glassD),
    at(r-.086,spring-.04,glassD),at(l+.086,spring-.04,glassD)],[.23,.31,.31],.083,.135);
  for(const x of [l+.09,l+1.16,center,r-1.16,r-.09]) {
    const h=spring+rise*Math.sqrt(Math.max(0,1-((x-center)/rad)**2));
    casing(x-.048,x+.048,sill,h-.075,frameD-.03,frameD+.045,darkWood);
    casing(x-.014,x+.014,sill+.031,h-.1,frameD+.045,frameD+.063,bead);
  }
  for(const y of [sill+.14,3.23,spring-.06]) {
    casing(l+.065,r-.065,y-.047,y+.047,frameD-.01,frameD+.075,darkWood);
    casing(l+.071,r-.071,y+.025,y+.051,frameD+.075,frameD+.087,bead);
  }
  // The operators' plan places the Pisco/Lobby Bar behind this window.
  // The service counter, teak screens, turquoise seats and pendants are
  // dimensioned furniture facing the street, not graphics applied to the pane.
  room(left+.17,right-.15,.025,5.87,-.42,-5.59,[.345,.30,.227],[.433,.328,.212],[.55,.485,.369]);
  casing(l-.27,r+.42,.15,1.05,-3.49,-2.76,shelfWood);
  casing(l-.34,r+.46,1.05,1.17,-3.61,-2.65,ivory);
  for(let x=l-.23;x<r+.36;x+=.19)
    casing(x,x+.042,.22,1.025,-2.76,-2.737,oak);
  casing(l-.11,r+.29,.25,.286,-2.62,-2.60,bronze);
  for(const x of [l+.49,l+1.69,l+2.90,l+4.10,l+5.31]) {
    casing(x-.20,x+.20,.68,.76,-2.23,-1.87,teal);
    casing(x-.15,x+.15,.76,.96,-1.909,-1.865,teal);
    for(const dx of [-.143,.143]) for(const dz of [-2.2,-1.9])
      casing(x+dx-.018,x+dx+.018,.03,.68,dz-.018,dz+.018,bronze);
  }
  // The architect's view along the bar shows a dark framed backbar with
  // grouped pisco bottles, a specials board and hanging opal lamps.
  const teak=[.155,.085,.043], backL=l-.46,backR=r+.43;
  const colors=[[.083,.244,.126],[.47,.231,.066],[.097,.302,.288],[.53,.45,.22]];
  casing(backL,backR,1.07,4.63,-5.54,-5.47,teak);
  casing(backL-.09,backR+.09,4.63,4.79,-5.55,-5.14,oak);
  for(const x of [backL,backL+1.82,backL+3.55,backR-1.45,backR])
    casing(x-.049,x+.049,1.10,4.64,-5.47,-5.14,shelfWood);
  for(const [row,y] of [1.32,2.07,2.84].entries()) {
    casing(backL,backR,y-.085,y,-5.47,-5.05,oak);
    const wells=row===0?[[0,4],[1.24,3],[2.64,5],[4.67,6]]:
      row===1?[[.13,3],[1.88,6],[3.85,3],[5.03,3]]:[[.44,5],[2.46,3],[3.81,2],[4.89,5]];
    for(const [offset,count] of wells) for(let j=0;j<count;j++) {
      const n=Math.round(offset*10)+j*5+row*3, x=l+offset+j*.156;
      const h=.216+(n%7)*.042,w=.089+(n%4)*.017,col=colors[n%4];
      casing(x,x+w,y,y+h,-5.31,-5.15,col,b,false);
      casing(x+w*.30,x+w*.70,y+h,y+h+.09,-5.255,-5.18,col,b,false);
      face(b,x+.01,x+w-.01,y+h*.24,y+h*.58,-5.146,n%3?ivory:teal);
    }
    for(const [x,w] of [[backL+.14,1.52],[backL+1.96,1.45],[backL+3.69,1.35],[backR-1.31,1.17]])
      glow(x,x+w,y+.012,y+.687,-5.456,row===2?.87:1.27,row===2?.22:.60);
  }
  casing(backL+.19,backL+1.65,3.53,4.40,-5.47,-5.40,[.048,.072,.058]);
  for(const [i,w] of [.91,.72,.62].entries())for(const [off,f] of [[0,.26],[.31,.18],[.55,.42]])
    face(b,backL+.29+off*w,backL+.29+(off+f)*w,4.14-i*.146,4.16-i*.146,-5.396,[.54,.53,.42]);
  for(const x of [backL+1.99,backL+3.76,backR-1.29])
    glow(x,x+1.09,3.48,4.60,-5.449,.26,.96);
  for(const x of [l+.36,l+2.27,r-.90]) {
    casing(x-.074,x+.074,5.53,5.85,-4.31,-.49,teak);
    casing(x-.015,x+.015,3.38,5.53,-2.43,-2.40,bronze);
    casing(x-.267,x+.267,3.28,3.38,-2.65,-2.15,bronze);
    casing(x-.232,x+.232,3.02,3.28,-2.63,-2.19,ivory);
    casing(x-.143,x+.143,2.91,3.02,-2.53,-2.27,ivory);
    glow(x-.230,x+.230,3.022,3.278,-2.186,1.75,2.23);
    glow(x-.14,x+.14,2.914,3.018,-2.266,1.38,1.78);
  }
  // The actual back wall receives overlapping pools from the pendant lamps.
  // Fade in both image axes so edges and the ceiling remain directional.
  if(lighting)for(const source of [l+.47,r-.62])for(let j=0;j<4;j++)for(let i=0;i<6;i++) {
    for(const [ii,jj] of [[i,j],[i+1,j],[i+1,j+1],[i,j],[i+1,j+1],[i,j+1]]) {
      const u=ii/3-1,v=jj/2-1,k=1.45*(1-u*u)**1.8*(1-v*v)**1.25;
      lighting.p.push(...p(source+u*1.73,4.46+v*1.39,-5.578));
      lighting.c.push(k,k*.705,k*.407);
    }
  }
  for(const x of [l+.72,r-.48]) {
    casing(x-.144,x+.144,1.17,1.41,-2.97,-2.77,[.32,.43,.40]);
    casing(x-.047,x+.047,1.41,1.52,-2.92,-2.83,[.48,.55,.47]);
  }
  for(const x of [l+1.88,l+2.04,l+2.20]) {
    casing(x-.048,x+.048,1.17,1.31,-2.92,-2.83,ivory);
    casing(x-.053,x+.053,1.31,1.329,-2.926,-2.824,[.46,.49,.435]);
  }
  // A restrained strip of cobalt under the counter follows the source interior.
  casing(l-.26,r+.35,.92,1.00,-2.755,-2.731,[.026,.102,.267]);
  if(lighting) {
    const d=-2.727,verts=[at(l-.26,.948,d),at(r+.35,.948,d),at(r+.35,.978,d),at(l-.26,.978,d)];
    for(const i of [0,1,2,0,2,3]) { lighting.p.push(...verts[i]);lighting.c.push(.022,.145,.66); }
  }
  // Source shows four tall upright timber windows with dark jamb shadows.
  const upperB=6.24,upperT=8.62, halfWidth=.505;
  wall(left,joinEnd,5.94,upperB);
  let prev=left;
  for(const x of [112.81,114.68,116.55,118.42]) {
    const a=x-halfWidth,c=x+halfWidth;
    wall(prev,a,upperB,upperT);
    for(const q of [a,c]) stucco.quad(at(q,upperB,0),at(q,upperB,-.31),at(q,upperT,-.31),at(q,upperT,0),shadowStone);
    stucco.quad(at(a,upperT,0),at(c,upperT,0),at(c,upperT,-.31),at(a,upperT,-.31),stone);
    casing(a-.057,c+.057,upperB-.07,upperB,-.34,.11,stone,stucco);
    for(const m of [a+.031,c-.031]) casing(m-.031,m+.031,upperB,upperT,-.32,-.252,darkWood);
    for(const y of [upperB+.06,upperB+.99,upperT-.07])
      casing(a+.043,c-.043,y-.024,y+.024,-.319,-.247,darkWood);
    pane([at(a,upperB,-.33),at(c,upperB,-.33),at(c,upperT,-.33),at(a,upperT,-.33)],[.345,.459,.507],.24,.52);
    room(a-.04,c+.04,upperB-.01,upperT+.02,-.335,-1.52,[.36,.30,.21],[.25,.235,.193],[.53,.50,.432]);
    if(x>114&&x<118) {
      const blind=upperT-(x<115?.66:1.04);
      casing(a+.036,c-.036,blind,upperT-.05,-.64,-.58,[.68,.598,.454]);
      casing(a+.03,c-.03,blind-.042,blind,-.64,-.565,bronze);
      glow(a+.04,c-.04,blind+.01,upperT-.06,-.576,.68,.91);
      glow(a,c,upperB+.01,upperT-.1,-1.503,.40,1.31);
    } else {
      glow(a,c,upperB+.01,upperT-.1,-1.503,.077,x>115?.46:.24);
    }
    prev=c;
  }
  wall(prev,joinEnd,upperB,upperT);
  wall(left,joinEnd,upperT,10.15);
  for(const [y,h,front] of [[5.96,.12,.14],[9.18,.19,.20],[9.43,.30,.34],[9.94,.24,.38]])
    casing(left,joinEnd,y,y+h,.006,front,stone,stucco);
  b.quad(at(left,10.041,-2.65),at(joinEnd,10.041,-2.65),at(joinEnd,10.061,0),at(left,10.061,0),shadowStone);
  // Scored pier blocks break up the wide buff wall framing the glazing.
  for(const x of [left,right]) {
    const a=x-.32,c=x+.32;
    casing(a,c,.02,9.18,.018,.132,stone,stucco);
    for(let y=.75;y<9.05;y+=.65)
      face(stucco,a,c,y,y+.016,.135,shadowStone);
    casing(a-.06,c+.06,-.12,.63,.136,.198,stone,stucco,false,true);
  }
}
