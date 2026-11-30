// Two glazed openings in the office bulkhead immediately south of Pier 3.
// Stations on the west facade come from the municipal survey. The corresponding
// street photograph shows tall square casings and a darker multi-light transom.
const lower = [[71.90,73.80],[75.49,77.53]];
const upper = [[71.41,72.51],[73.32,74.30],[75.11,76.20],[76.91,77.88]];
const lime = [.946,.927,.863], limestone = [.966,.946,.875];
const sandstone = [.69,.655,.567], joinery = [.015,.018,.016], wood = [.114,.070,.032];
const soffit = [.485,.458,.382], wallColor = [.008,.013,.011];

export function addPierThreePair({p,builder:b,stucco=b,glass,lighting,from,to}) {
  const front=(l,r,lo,hi,d)=>[p(l,lo,d),p(r,lo,d),p(r,hi,d),p(l,hi,d)];
  const face=(mesh,l,r,lo,hi,d,color)=>mesh.quad(...front(l,r,lo,hi,d),color);
  const horizontal=(mesh,l,r,y,d0,d1,color)=>
    mesh.quad(p(l,y,d0),p(r,y,d0),p(r,y,d1),p(l,y,d1),color);
  const side=(mesh,x,lo,hi,d0,d1,color)=>
    mesh.quad(p(x,lo,d0),p(x,lo,d1),p(x,hi,d1),p(x,hi,d0),color);
  function light(points,levels,tint=[1,.69,.36]) {
    if(!lighting)return;
    for(const i of [0,1,2,0,2,3]){
      lighting.p.push(...points[i]);
      lighting.c.push(...tint.map(c=>c*levels[i]));
    }
  }
  // An unbroken coarse shell stays visible when the shared close-up plaster
  // and glass layers fade out. Both meshes have the same six actual apertures.
  function wall(l,r,lo,hi) {
    if(stucco!==b)face(b,l,r,lo,hi,-.105,sandstone);
    face(stucco,l,r,lo,hi,0,lime);
  }
  function surround(openings,lo,hi){
    let left=from;
    for(const [l,r] of openings){wall(left,l,lo,hi);left=r;}
    wall(left,to,lo,hi);
  }
  const sill=.66,head=4.64,upperSill=6.23,upperHead=8.59;
  if(stucco!==b)face(b,from,to,-1.21,sill,-.105,sandstone);
  // The curb falls below the elevation of the wing. Extend the footing
  // below its lowest end and vary the tide of pavement splash across its run.
  const segments=9, plinthLeft=from+.294,plinthRight=to-.011;
  const stoneFace=.104,capDepth=.185,capTop=sill-.01;
  face(stucco,from,plinthLeft,-1.21,sill,0,lime);
  face(stucco,plinthRight,to,-1.21,sill,0,lime);
  for(let i=0;i<segments;i++) {
    const a=plinthLeft+(plinthRight-plinthLeft)*i/segments,c=plinthLeft+(plinthRight-plinthLeft)*(i+1)/segments;
    const fade=x=>.03+.065*Math.sin(x*2.07)+.038*Math.cos(x*.61);
    const dark=[.247,.246,.216],washed=[.459,.452,.396],clean=[.552,.549,.495];
    const foot=(loA,loC,hiA,hiC,c0,c1)=>{
      const at=stucco.c.length;
      stucco.quad(p(a,loA,stoneFace),p(c,loC,stoneFace),p(c,hiC,stoneFace),p(a,hiA,stoneFace),c0);
      for(const v of [2,4,5])for(let ch=0;ch<3;ch++)stucco.c[at+v*3+ch]=c1[ch];
    };
    foot(-1.21,-1.21,fade(a),fade(c),dark,washed);
    foot(fade(a),fade(c),capTop-.082,capTop-.082,washed,clean);
  }
  // One capped base course continues from pilaster to pilaster. Only the
  // horizontal weathering surface turns inward to each window seat.
  face(stucco,plinthLeft,plinthRight,capTop-.082,capTop,capDepth,[.535,.527,.471]);
  horizontal(stucco,plinthLeft,plinthRight,capTop,capDepth,0,[.759,.744,.668]);
  horizontal(stucco,plinthLeft,plinthRight,capTop-.082,stoneFace,capDepth,[.35,.341,.297]);
  for(const x of [plinthLeft,plinthRight]){
    side(stucco,x,-1.21,capTop-.082,0,stoneFace,[.479,.466,.403]);
    side(stucco,x,capTop-.082,capTop,0,capDepth,[.571,.557,.485]);
  }
  surround(lower,sill,head);
  wall(from,to,head,upperSill);surround(upper,upperSill,upperHead);wall(from,to,upperHead,10.15);

  function sash(l,r,lo,hi,down){
    const depth=down?-.391:-.345,outer=down?.104:.056;
    const skirt=down?.176:.065;
    const edge=.052, width=r-l;
    // Flat raised casing. Jamb, head and weathered stool turn all the way
    // back to the glass. The sill projects past the wall on both ends.
    for(const [a,z] of [[l-skirt,l],[r,r+skirt]])
      face(stucco,a,z,lo,hi+skirt,outer,limestone);
    face(stucco,l,r,hi,hi+skirt,outer,limestone);
    horizontal(stucco,l-skirt,r+skirt,hi+skirt,outer,0,sandstone);
    for(const x of [l-skirt,r+skirt]){
      side(stucco,x,lo,hi+skirt,0,outer,limestone);
      if(!down)side(stucco,x,lo-.102,lo,0,outer+.053,sandstone);
    }
    if(!down)horizontal(stucco,l-skirt,r+skirt,lo-.102,0,outer+.053,sandstone);
    for(const x of [l,r])side(stucco,x,lo,hi,outer,depth,sandstone);
    horizontal(stucco,l,r,hi,outer,depth,soffit);
    horizontal(stucco,l-skirt,r+skirt,lo,depth,down?.18:outer+.053,limestone);
    if(!down)face(stucco,l-skirt,r+skirt,lo-.102,lo,outer+.053,sandstone);
    if(down){
      const outline=[.619,.593,.501];
      // A narrow bevel encloses the square reveal. Its shadow is most
      // legible along the two top corners in the historical street image.
      for(const x of [l-skirt,r+skirt])
        face(stucco,x-.016,x+.016,lo,hi+skirt,outer+.009,outline);
      face(stucco,l-skirt-.016,r+skirt+.016,hi+skirt-.022,hi+skirt+.015,outer+.012,outline);
      for(const x of [l+.015,r-.015])
        face(stucco,x-.031,x+.031,lo,hi,outer+.015,[.97,.961,.921]);
    }
    for(const [x,inward] of [[l+edge/2,l+edge],[r-edge/2,r-edge]]){
      face(b,x-edge/2,x+edge/2,lo,hi,depth+.074,joinery);
      side(b,inward,lo,hi,depth+.074,depth,joinery);
    }
    for(const y of [lo+.043,hi-.043])face(b,l+edge,r-edge,y-.04,y+.04,depth+.074,joinery);
    const meeting=down?hi-(hi-lo)*.305:(hi+lo)/2;
    face(b,l+edge,r-edge,meeting-.065,meeting+.065,depth+.089,joinery);
    horizontal(b,l+edge,r-edge,meeting+.065,depth+.089,depth+.005,wood);
    if(down){
      for(const f of [.25,.50,.75]){
        const x=l+f*width;
        face(b,x-.020,x+.020,lo+.06,hi-.05,depth+.037,joinery);
      }
      for(const height of [lo+.59,lo+1.23,lo+1.89,meeting+.59]){
        face(b,l+edge,r-edge,height-.018,height+.018,depth+.048,joinery);
      }
    }
    if(glass){
      // Vertex tints are linear, not display RGB. Keep the tall opening
      // dark under its deep head. Outside reflections come from the shared
      // environment map; adjoining old lights have slight tint variations.
      const cuts=down?[l,l+width*.25,l+width*.50,l+width*.75,r]:[l,r];
      for(let j=0;j<cuts.length-1;j++){
        const tint=j%2?[.027,.052,.071]:[.035,.057,.068];
        face(glass,cuts[j],cuts[j+1],lo,hi,depth,tint);
        const foot=down?.095+.012*j:.12,top=down?.15+.012*j:.21;
        (glass.pierAlpha??=[]).push(foot,foot,top,foot,top,top);
      }
    }
  }
  for(const [l,r] of lower)sash(l,r,sill,head,true);
  for(const [l,r] of upper)sash(l,r,upperSill,upperHead,false);

  // The rooms are visible across the high sills. The use of the individual
  // rooms is undocumented; ordinary timber desks and roller shades give
  // them scale without suggesting a shopfront or another public entrance.
  function room(l,r,lo,hi,rear,color) {
    face(b,l,r,lo,hi,rear,color);
    for(const x of [l,r])side(b,x,lo,hi,-.34,rear,color);
    horizontal(b,l,r,lo,-.34,rear,[.035,.026,.016]);
    horizontal(b,l,r,hi,-.34,rear,[.018,.018,.015]);
  }
  room(71.23,78.53,-.12,5.29,-4.25,wallColor);
  const deskX=72.59,deskDepth=-1.86;
  horizontal(b,deskX-1.04,deskX+.91,1.08,deskDepth+.47,deskDepth-.44,wood);
  face(b,deskX-1.04,deskX+.91,.96,1.08,deskDepth+.47,[.070,.045,.028]);
  for(const x of [deskX-.94,deskX+.73])side(b,x,-.04,.96,deskDepth+.34,deskDepth-.34,wood);
  horizontal(b,72.71,73.22,.52,-2.37,-2.94,[.046,.071,.055]);
  face(b,72.71,73.22,.52,1.34,-2.94,[.053,.079,.058]);
  horizontal(b,72.45,72.85,1.113,-1.67,-2.0,[.39,.344,.233]);
  face(b,72.45,72.85,1.08,1.113,-1.67,[.178,.142,.092]);

  // The right-hand window looks past a tall timber cabinet. Individual
  // punched file spines break up the deeper background as the observer walks.
  const cabinet=[75.24,77.31],frontDepth=-3.03,rear=-3.51;
  face(b,...cabinet,-.06,2.46,rear,[.045,.035,.021]);
  for(const x of cabinet)side(b,x,-.06,2.46,frontDepth,rear,wood);
  face(b,...cabinet,-.06,.73,frontDepth,[.065,.051,.034]);
  for(const y of [.74,1.33,1.93,2.46]){
    horizontal(b,...cabinet,y,frontDepth+.045,rear,wood);
    face(b,...cabinet,y-.047,y,frontDepth+.046,[.146,.10,.055]);
  }
  for(const [offset,y,h,color] of [
    [.12,.74,.38,[.091,.109,.081]],[.27,.74,.41,[.15,.115,.074]],
    [.43,.74,.36,[.15,.155,.128]],[1.22,.74,.44,[.129,.07,.04]],
    [1.44,.74,.47,[.15,.141,.100]],[.33,1.33,.41,[.092,.112,.112]],
    [.49,1.33,.36,[.135,.142,.124]],[.69,1.33,.35,[.105,.077,.042]],
    [1.38,1.93,.33,[.095,.068,.042]],[1.55,1.93,.32,[.113,.133,.127]]
  ]){
    const x=cabinet[0]+offset;
    face(b,x,x+.123,y,y+h,frontDepth-.075,color);
    face(b,x+.018,x+.102,y+h-.091,y+h-.069,frontDepth-.070,[.276,.251,.188]);
    if(y>.8){
      // The fittings are recessed behind the shelf edge. Light catches the
      // printed file labels on the way to the inner face of the cabinet.
      const distance=Math.abs(x+.06-76.31),intensity=Math.max(.13,.62-.43*distance);
      light(front(x,x+.123,y,y+h,frontDepth-.069),[.041,.035,intensity*.45,intensity*.51]);
      light(front(x+.019,x+.101,y+h-.09,y+h-.07,frontDepth-.064),
        [intensity,intensity*.84,intensity*.91,intensity]);
    }
  }
  const shelfLightColor=[1,.786,.53],shelfStops=[75.27,75.76,76.36,76.98,77.29];
  const shelfLevel=[.18,.94,1.32,.86,.12];
  for(const [bottom,top] of [[1.33,1.93],[1.93,2.46]]){
    const bracket=[.084,.074,.052],nearEdge=frontDepth+.014;
    face(b,75.59,76.99,top-.104,top-.045,nearEdge,bracket);
    horizontal(b,75.59,76.99,top-.104,nearEdge,nearEdge-.074,bracket);
    light([p(75.64,top-.105,nearEdge-.013),p(76.94,top-.105,nearEdge-.013),
      p(76.94,top-.105,nearEdge-.059),p(75.64,top-.105,nearEdge-.059)],
      [.52,.64,.98,.86],shelfLightColor);
    for(let j=0;j<shelfStops.length-1;j++){
      const l=shelfStops[j],r=shelfStops[j+1],a=shelfLevel[j],z=shelfLevel[j+1];
      light(front(l,r,bottom+.018,top-.050,rear+.008),[a*.48,z*.48,z*1.18,a*1.18],shelfLightColor);
      light([p(l,bottom+.006,frontDepth+.024),p(r,bottom+.006,frontDepth+.024),
        p(r,bottom+.006,rear+.013),p(l,bottom+.006,rear+.013)],[a*.16,z*.16,z*.73,a*.73],shelfLightColor);
    }
  }
  // One reading pendant lights the desk, a small pool on the rear wall and
  // the table surface. The cabinet at the other end has its own recessed task lights.
  const lx=72.44,lz=-2.15;
  face(b,lx-.016,lx+.016,2.86,5.29,lz,[.033,.030,.022]);
  const lamp=[p(lx-.29,2.69,lz+.074),p(lx+.29,2.69,lz+.074),p(lx+.13,2.88,lz),p(lx-.13,2.88,lz)];
  b.quad(...lamp,[.162,.15,.103]);
  light(front(lx-.26,lx+.26,2.675,2.704,lz+.081),[.80,.80,.64,.64]);
  const spread=[-1.40,-.57,0,.57,1.40],fall=[.005,.60,1,.60,.005];
  for(let i=0;i<4;i++)for(const [lo,hi,k0,k1] of [[.48,1.28,0,.36],[1.28,2.12,.36,.81],[2.12,3.03,.81,.30],[3.03,3.68,.30,0]]){
    light(front(Math.max(71.24,lx+spread[i]),lx+spread[i+1],lo,hi,-4.239),
      [fall[i]*k0,fall[i+1]*k0,fall[i+1]*k1,fall[i]*k1]);
  }
  light([p(deskX-.91,1.087,-1.43),p(deskX+.65,1.087,-1.43),p(deskX+.65,1.087,-2.23),p(deskX-.91,1.087,-2.23)],
    [.12,.025,.12,.37]);

  room(70.91,78.4,upperSill-.10,upperHead+.15,-2.38,[.014,.019,.017]);
  upper.forEach(([l,r],i)=>{
    const hem=upperHead-[.31,1.37,.48,.22][i],d=-.721;
    face(b,l-.014,r+.014,hem,upperHead+.035,d,[.213,.184,.138]);
    face(b,l-.014,r+.014,hem-.027,hem,d+.008,[.080,.073,.052]);
    if(i===1){
      light(front(l-.01,r+.01,hem,upperHead+.023,d+.008),[.41,.28,1.15,.86]);
      light(front(l-.10,r+.19,upperSill+.16,hem+.09,-2.373),[.006,.028,.13,.25]);
    }
    if(i===2){
      // An independent, cooler office light is screened by the partially
      // drawn roller shade. Its falloff illuminates the room's rear wall.
      const offwhite=[1,.799,.571];
      light(front(l-.01,r+.01,hem,upperHead+.023,d+.008),[.89,.67,1.53,1.16],offwhite);
      const split=l+(r-l)*.56;
      for(const [a,z,k0,k1] of [[l-.15,split,.37,1.14],[split,r+.22,1.14,.40]]){
        for(const [lo,hi,kb,kt] of [[upperSill+.08,upperSill+.89,.17,.78],[upperSill+.89,hem+.06,.78,1.08]]){
          light(front(a,z,lo,hi,-2.372),[k0*kb,k1*kb,k1*kt,k0*kt],offwhite);
        }
      }
    }
  });
  // Continue the stepped stone belt and parapet across the surveyed seam.
  for(const [y,h,d] of [[5.98,.105,.14],[9.18,.19,.20],[9.43,.30,.34],[9.94,.24,.38]]){
    face(stucco,from,to,y,y+h,d,limestone);
    horizontal(stucco,from,to,y,0,d,sandstone);horizontal(stucco,from,to,y+h,d,0,limestone);
  }
  b.quad(p(from,10.042,-2.65),p(to,10.042,-2.65),p(to,10.061,0),p(from,10.061,0),sandstone);
}
