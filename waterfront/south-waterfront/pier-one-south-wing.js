// Pier 1, west front immediately south of the main portal. Opening widths and
// sash patterns follow the August 2016 Embarcadero photograph. The Port's
// district registration (sec. 7, p. 148) identifies the scored finish as stucco.
const width = 20.6;
const shellDepth = -.10;
const shellWall = [.67, .625, .53], shellTrim = [.725, .683, .595];
const wall = [.90, .855, .752], molding = [.96, .915, .813], reveal = [.68, .644, .562];
const wood = [.045, .051, .043], edge = [.084, .091, .071], metal = [.125, .119, .088];
const oak = [.28, .178, .103], plaster = [.31, .273, .214], floor = [.18, .149, .119];
const openings = [
  {center: 2.96, width: 2.03, sill: .83, kind: 'window'},
  {center: 6.94, width: 2.11, sill: .04, kind: 'paneled-door'},
  {center: 13.56, width: 2.04, sill: .04, kind: 'glazed-door'},
  {center: 17.45, width: 2.05, sill: .04, kind: 'shop-glass'},
];
const upperCenters = [1.92, 3.95, 5.98, 8.01, 12.54, 14.56, 16.57, 18.58];

export function addPierOneSouthWing({p, length, builder, stucco = builder, glass, lighting}) {
  const at = (x, y, d) => p(length - width + x, y, d);
  function face(target, l, r, bottom, top, depth, color) {
    target.quad(at(l,bottom,depth), at(r,bottom,depth), at(r,top,depth), at(l,top,depth), color);
  }
  // Five exposed sides of a molding, sash member, or furnishing. The mounting
  // face is omitted; the top and side faces still read from the sidewalk.
  function trim(l, r, b, t, back, front, color, target = builder) {
    face(target,l,r,b,t,front,color);
    target.quad(at(l,t,front),at(r,t,front),at(r,t,back),at(l,t,back),color);
    target.quad(at(l,b,back),at(r,b,back),at(r,b,front),at(l,b,front),color);
    target.quad(at(l,b,back),at(l,b,front),at(l,t,front),at(l,t,back),color);
    target.quad(at(r,b,front),at(r,b,back),at(r,t,back),at(r,t,front),color);
  }
  // Connect the edges of two apertures. In the room the rear rectangle is
  // wider, so the player can see past the jambs even while approaching obliquely.
  function lining(target, l, r, b, t, d, left, right, bottom, top, back, colors) {
    target.quad(at(l,b,d),at(left,bottom,back),at(left,top,back),at(l,t,d),colors[0]);
    target.quad(at(right,bottom,back),at(r,b,d),at(r,t,d),at(right,top,back),colors[0]);
    target.quad(at(l,b,d),at(r,b,d),at(right,bottom,back),at(left,bottom,back),colors[1]);
    target.quad(at(l,t,d),at(left,top,back),at(right,top,back),at(r,t,d),colors[2]);
  }
  // Muntins have their own front, underside, and cheek; a broad clear light
  // simply has one row and column. The glass remains behind their glazing bead.
  function sash(l, r, b, t, columns, rows, depth, skyLight = false) {
    const bar = .043;
    if (glass) {
      face(glass,l,r,b,t,depth-.045,skyLight?[.39,.62,.82]:[.18,.25,.25]);
      // Clear lower leaves admit a view of the room. The top lights pick up
      // more sky, with a soft vertical change across each pane.
      const alpha=glass.pierAlpha??=[];
      alpha.push(...(skyLight?[.15,.15,.42,.15,.42,.42]:[.085,.085,.12,.085,.12,.12]));
    }
    for (let i=1;i<columns;i++) {
      const x = l+(r-l)*i/columns;
      trim(x-bar/2,x+bar/2,b,t,depth-.025,depth,wood);
    }
    for (let i=1;i<rows;i++) {
      const y = b+(t-b)*i/rows;
      trim(l,r,y-bar/2,y+bar/2,depth-.024,depth+.006,wood);
    }
  }
  function lampGlow(l, r, b, t, d, brightness) {
    if (!lighting) return;
    // Soft falloff on the interior plaster leaves frames and furnishings in silhouette.
    const level = [brightness,brightness*.68,brightness*.36], dim = level.map(k=>k*.16);
    const a=at(l,b,d), c=at(r,b,d), e=at(r,t,d), f=at(l,t,d);
    for (const [v,col] of [[a,dim],[c,dim],[e,level],[a,dim],[e,level],[f,level]]) {
      lighting.p.push(...v);
      lighting.c.push(...col);
    }
  }
  function sidePanel(x, near, far, b, t, color, target=builder) {
    target.quad(at(x,b,near),at(x,b,far),at(x,t,far),at(x,t,near),color);
  }
  function cafeTable(x, d) {
    const dark=[.050,.051,.043], seat=[.25,.115,.053];
    trim(x-.41,x+.41,.74,.813,d-.34,d+.34,oak);
    trim(x-.06,x+.06,.065,.74,d-.06,d+.06,dark);
    trim(x-.26,x+.26,.02,.065,d-.22,d+.22,dark);
    for (const side of [-1,1]) {
      const cx=x+side*.65;
      trim(cx-.22,cx+.22,.425,.495,d-.205,d+.205,seat);
      trim(cx+side*.18-.028,cx+side*.18+.028,.48,.89,d-.205,d+.205,seat);
      for(const dz of [-.15,.15])
        trim(cx-.125,cx+.125,.035,.425,d+dz-.028,d+dz+.028,dark);
    }
  }
  function cafeRoom() {
    // A single room spans both retail bays. The restaurant shell stays open
    // behind the central pier so the view continues across the dining room.
    const l=10.98,r=20.54,b=.01,t=4.62,near=-.32,back=-4.35;
    const umber=[.111,.078,.051], tile=[.51,.436,.333], dark=[.046,.040,.035];
    lining(builder,l,r,b,t,near,l,r,b,t,back,[umber,[.195,.130,.085],[.36,.288,.214]]);
    face(builder,l,r,b,t,back,[.173,.137,.092]);
    // Returning wainscot, a ribbed banquette, and framed inset tile catch the
    // oblique line of sight through the window closest to the south corner.
    const end=r-.022;
    sidePanel(end,near,back,.05,1.22,[.12,.148,.106]);
    sidePanel(end-.018,near,back,1.17,1.24,oak);
    sidePanel(end-.014,-.88,-2.66,1.42,2.92,dark);
    sidePanel(end-.029,-.96,-2.58,1.49,2.85,tile);
    for(const dz of [-1.34,-1.80,-2.25])
      sidePanel(end-.037,dz+.014,dz-.014,1.49,2.85,[.32,.274,.212]);
    for(const y of [1.91,2.39]) sidePanel(end-.039,-.96,-2.58,y,y+.024,[.32,.274,.212]);
    trim(r-.48,r-.08,.42,.55,-2.93,-.85,[.19,.18,.109]);
    cafeTable(13.45,-1.62);
    cafeTable(17.60,-1.65);
    // The bar faces the two windows. A long worktop, espresso machine and
    // crockery continue across both openings with space for circulation.
    trim(13.7,19.49,.08,.97,-3.90,-3.43,[.225,.125,.063]);
    for(let x=13.76;x<19.47;x+=.27)trim(x,x+.034,.14,.92,-3.43,-3.409,[.139,.077,.044]);
    trim(13.62,19.58,.97,1.075,-4.01,-3.32,[.70,.647,.528]);
    trim(16.30,17.03,1.08,1.46,-3.85,-3.56,dark);
    trim(16.27,17.07,1.43,1.53,-3.86,-3.52,[.42,.388,.316]);
    face(builder,14.13,19.72,1.29,2.76,back+.035,[.265,.297,.232]);
    for(const height of [1.70,2.26]) {
      trim(14.15,19.55,height,height+.075,back+.04,back+.36,oak);
      for(const x of [14.40,14.63,15.02,15.27,16.31,16.57,18.20,18.39,18.68])
        trim(x,x+.14,height+.075,height+.26,back+.10,back+.25,tile);
    }
    for(const x of [14.35,17.85]) {
      trim(x-.012,x+.012,3.13,t,-2.44,-2.41,dark);
      trim(x-.17,x+.17,3.03,3.15,-2.58,-2.27,[.50,.307,.145]);
      lampGlow(x-.14,x+.14,3.025,3.065,-2.261,.95);
    }
    lampGlow(13.46,19.88,1.12,3.45,back+.013,.89);
  }
  function room(l, r, b, t, frameDepth, upper, lit, kind) {
    const left=l-.48, right=r+(kind==='window'?1.55:.48), bottom=upper?b-.15:0, top=t+.10;
    const back=upper?-1.42:-2.35, c=(l+r)/2;
    lining(builder,l,r,b,t,frameDepth,left,right,bottom,top,back,[plaster,floor,plaster]);
    face(builder,left,right,bottom,top,back,lit?[.41,.353,.27]:[.215,.215,.19]);
    if (lit) lampGlow(left,right,bottom+.12,top-.08,back+.012,.96);
    if (upper) {
      if (kind === 'shade') trim(l,r,t-.49,t,-.57,-.55,[.43,.411,.344]);
      return;
    }
    if (kind === 'window') {
      // The original fixed-sash room has a projecting right-hand bookcase.
      const side=right-.026;
      for(const y of [1.42,1.88,2.34])
        trim(side-.28,side,y,y+.065,back+.09,-1.72,oak);
      cafeTable(c-.13,-1.23);

      trim(c+.43,c+.81,.90,1.31,-1.69,-1.63,[.28,.20,.13]); // chair back
      for (const y of [1.72,2.24]) trim(c-.95,c+.75,y,y+.072,back+.04,back+.37,oak);
    } else {
      trim(left+.12,left+.24,.04,2.57,back+.03,back+.18,oak);
      trim(left+.24,c+.20,2.44,2.57,back+.03,back+.18,oak);
      face(builder,left+.24,c+.20,.04,2.44,back+.02,[.117,.119,.096]);
    }
  }
  function aperture(l,r,b,t,upper,lit,kind) {
    const inset=.075, depth=upper?-.24:-.32;
    lining(stucco,l,r,b,t,0,l+inset,r-inset,b,t-inset,depth,[reveal,molding,reveal]);
    // The permanent jambs sit behind the splayed plaster. Lower the back
    // edge of the sill so it never shares the detailed sill's horizontal face.
    if (stucco!==builder)
      lining(builder,l,r,b,t,shellDepth,l+inset,r-inset,b-.018,t-inset,depth+shellDepth,
        [shellWall,shellTrim,shellWall]);
    l+=inset; r-=inset; t-=inset;
    if (kind!=='glazed-door' && kind!=='shop-glass') room(l,r,b,t,depth,upper,lit,kind);
    const side=upper?.053:.094;
    for (const x of [l,r-side]) trim(x,x+side,b,t,depth-.070,depth+.012,wood);
    for (const y of [b,t-side]) trim(l,r,y,y+side,depth-.072,depth+.018,edge);
    l+=side; r-=side; b+=side; t-=side;
    if (upper || kind === 'window') {
      const meeting=b+(t-b)*(upper?.50:.69), thick=upper?.087:.13;
      trim(l,r,meeting-thick/2,meeting+thick/2,depth-.053,depth+.027,edge);
      const columns=upper?2:4;
      sash(l,r,b,meeting-thick/2,columns,upper?2:5,depth-.015);
      sash(l,r,meeting+thick/2,t,columns,2,depth-.045,upper);
      return;
    }
    const historic=kind==='paneled-door', doorHead=2.12, transom=3.12;
    for (const y of [doorHead,transom]) trim(l,r,y-.073,y+.073,depth-.078,depth+.024,edge);
    sash(l,r,transom+.073,t,historic?4:1,historic?2:1,depth-.044,!historic);
    sash(l,r,doorHead+.073,transom-.073,historic?4:2,historic?2:1,depth-.028);
    const center=(l+r)/2;
    trim(center-.047,center+.047,b,doorHead-.073,depth-.065,depth+.018,wood);
    for (const [left,right] of [[l,center-.047],[center+.047,r]]) {
      const kick=historic?1.08:.20;
      trim(left,right,b,kick,depth-.070,depth,wood);
      if (historic) trim(left+.095,right-.095,b+.15,kick-.092,depth,depth+.018,edge);
      sash(left,right,kick,doorHead-.073,1,1,depth-.024);
    }
    if (kind!=='shop-glass') {
      for (const x of [center-.138,center+.138])
        trim(x-.018,x+.018,.91,1.17,depth+.019,depth+.083,metal);
    }
  }

  function wallPanel(l,r,b,t) {
    // Both distance tiers use the same punched wall strips.
    if (stucco!==builder) face(builder,l,r,b,t,shellDepth,shellWall);
    face(stucco,l,r,b,t,0,wall);
    // The plaster has fine horizontal ruled joints. Clip each to solid wall.
    for (const y of [.33,.82,2.04,3.29,4.55,5.66,7.90])
      if (y>b && y<t-.017) face(stucco,l,r,y,y+.017,.003,[.78,.743,.654]);
  }
  function row(items,b,t) {
    let from = 0;
    for (const item of items) {
      const l=item.center-item.width/2, r=item.center+item.width/2;
      wallPanel(from,l,b,t);
      if (item.sill>b) wallPanel(l,r,b,item.sill);
      aperture(l,r,item.sill,t,item.upper,item.lit,item.kind);
      if (item.sill>.50)
        trim(l-.045,r+.045,item.sill-.072,item.sill,-.015,.066,molding,stucco);
      from=r;
    }
    wallPanel(from,width,b,t);
  }
  cafeRoom();
  // The neighboring central pavilion projects 53 cm streetward. Close the
  // exposed vertical return at the north boundary, including the solid tier.
  sidePanel(0,.53,0,-.08,10.15,reveal,stucco);
  if (stucco!==builder) sidePanel(-.021,.53,shellDepth,-.08,10.15,shellWall);
  const head=4.30, upperSill=5.98, upperHead=7.85;
  row(openings.map((item,i)=>({...item,lit:i===0 || i===3})),0,head);
  wallPanel(0,width,head,upperSill);
  row(upperCenters.map((center,i)=>({center,width:1.03,sill:upperSill,upper:true,
    lit:[0,3,5,6].includes(i),kind:i===1 || i===5?'shade':'clear'})),upperSill,upperHead);
  wallPanel(0,width,upperHead,10.15);

  // Set each boss out from its joint bed to produce an actual rusticated return.
  for (const [l,r] of [[9.48,11.12],[19.55,width]]) {
    face(stucco,l,r,0,8.04,.035,[.74,.700,.606]);
    for(let y=0;y<8.04;y+=.666)
      trim(l,r,y+.027,Math.min(y+.666,8.04),.036,.127,molding,stucco);
  }
  for (const [bed,cap,projection] of [[5.83,5.89,.056],[8.02,8.10,.078],
    [8.91,9.01,.100],[9.01,9.08,.145],[9.08,9.18,.245],[9.18,9.33,.320],
    [9.33,9.39,.217],[10.04,10.15,.166]])
    trim(0,width,bed,cap,-.008,projection,molding,stucco);
  if (stucco!==builder) {
    // Keep the large cornice step, coping and roof return on the skyline after
    // the close plaster draw is culled. End faces sit inside the fine moldings.
    trim(.018,width-.018,9.185,9.315,shellDepth,.247,shellTrim);
    trim(.018,width-.018,10.055,10.135,shellDepth,.105,shellTrim);
    builder.quad(at(0,10.15,shellDepth),at(width,10.15,shellDepth),
      at(width,10.15,-.195),at(0,10.15,-.195),shellTrim);
    builder.quad(at(0,10.15,-.195),at(width,10.15,-.195),
      at(width,10.02,-.218),at(0,10.02,-.218),shellWall);
  }
  builder.quad(at(0,10.02,0),at(width,10.02,0),at(width,10.02,-2.65),at(0,10.02,-2.65),[.41,.405,.38]);
}
