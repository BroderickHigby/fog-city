// From the north rail entrance to the Pier 3 pavilion, the measured western
// elevation has two tall windows, one pair of doors and six mezzanine sashes.
// Y is the absolute 2023 survey datum. D increases toward the Embarcadero.
export const NORTH_WING = {
  limits: [20.375, 37.425],
  windows: [[24.266, 26.034], [27.803, 29.588]],
  door: [34.046, 35.909],
  upper: [[23.650, 24.680], [25.483, 26.515], [27.081, 28.125],
    [28.944, 30.030], [33.480, 34.575], [35.427, 36.462]],
};

const lime = [.941,.928,.861], stone = [.878,.860,.795], shadow = [.495,.482,.422];
const frame = [.020,.025,.023], endgrain = [.073,.071,.046];
const casingStone=[.977,.960,.902];
const plank = [.110,.077,.047], iron = [.100,.106,.093], interior = [.017,.022,.021];

export function addPierThreeNorth({p,builder:b,stucco=b,glass,lighting}) {
  const datum=p(0,0,0)[1], P=(s,y,d)=>p(s,y-datum,d);
  const [left,right]=NORTH_WING.limits;
  const front=(l,r,lo,hi,d)=>[P(l,lo,d),P(r,lo,d),P(r,hi,d),P(l,hi,d)];
  const face=(m,l,r,lo,hi,d,c)=>m.quad(...front(l,r,lo,hi,d),c);
  const flat=(m,l,r,y,back,nose,c)=>m.quad(P(l,y,back),P(l,y,nose),P(r,y,nose),P(r,y,back),c);
  const side=(m,s,lo,hi,a,z,c)=>m.quad(P(s,lo,a),P(s,lo,z),P(s,hi,z),P(s,hi,a),c);
  function lamp(points,energy,tint=[1,.766,.487]){
    if(!lighting)return;
    for(const i of [0,1,2,0,2,3]){
      lighting.p.push(...points[i]);
      lighting.c.push(...tint.map(t=>t*energy[i]));
    }
  }
  const plane=.60, toe=1.85, top=14.27;
  function surface(l,r,lo,hi) {
    if(r<=l||hi<=lo)return;
    face(stucco,l,r,lo,hi,plane,lime);
    if(stucco!==b)face(b,l,r,lo,hi,plane-.125,shadow);
  }
  function course(l,r,bottom,height,projection,c) {
    const nose=plane+projection;
    face(stucco,l,r,bottom,bottom+height,nose,c);
    flat(stucco,l,r,bottom,plane,nose,shadow);
    flat(stucco,l,r,bottom+height,plane,nose,c);
  }
  const apertures=[
    ...NORTH_WING.windows.map(([l,r])=>({l,r,lo:4.16,hi:8.0,kind:'window'})),
    {l:NORTH_WING.door[0],r:NORTH_WING.door[1],lo:3.03,hi:7.99,kind:'door'},
    ...NORTH_WING.upper.map(([l,r])=>({l,r,lo:9.82,hi:11.95,kind:'upper'})),
  ];
  for(const [openings,lo,hi] of [[apertures.slice(0,3),toe,9.82],[apertures.slice(3),9.82,top]]){
    let s=left;
    for(const a of openings){
      surface(s,a.l,lo,hi);surface(a.l,a.r,lo,a.lo);surface(a.l,a.r,a.hi,hi);
      s=a.r;
    }
    surface(s,right,lo,hi);
  }
  // Survey returns hold the same coping elevation along the entire northern
  // wing. Continue only its shared top above the existing rail bay and windows.
  // The long front, upper ledges and roof are continuous, including at oblique angles.
  const upperJoin=12.00;
  surface(0,left,upperJoin,top);
  flat(stucco,0,left,upperJoin,-.03,plane,shadow);
  side(b,0,upperJoin,top,-.535,plane,stone);
  side(b,left,toe,upperJoin,-2.68,plane,stone);
  flat(b,0,left,top,-.535,plane,stone);
  face(b,0,left,upperJoin,top,-.535,shadow);
  flat(b,left,right,top,-2.68,plane,stone);
  face(b,left,right,datum+10.00,top,-2.68,shadow);
  side(b,left,datum+10.00,top,-2.68,-.535,shadow);
  course(left,right,9.55,.14,.105,stone);
  for(const [y,h,out,c] of [[12.57,.11,.15,stone],[13.35,.12,.19,shadow],
    [13.47,.30,.32,stone],[13.87,.14,.21,stone],[14.01,.26,.36,lime]])
    course(0,right,y,h,out,c);

  // The generic door bay formerly extended 2.375 m into the real, solid tower
  // shoulder. Match its surveyed footprint and the standing pavilion's cap.
  // Its actual gable, entrance, pilaster and flag are drawn by the pavilion.
  const shoulderEnd=39.80, shoulderFace=.875, shoulderCap=datum+12.82;
  face(stucco,right,shoulderEnd,toe,shoulderCap-.35,shoulderFace,stone);
  if(stucco!==b)face(b,right,shoulderEnd,toe,shoulderCap-.35,shoulderFace-.066,shadow);
  side(stucco,right,toe,shoulderCap-.35,plane,shoulderFace,stone);
  side(b,right,top,shoulderCap,-2.68,shoulderFace,stone);
  flat(b,right,shoulderEnd,shoulderCap,-2.68,shoulderFace,stone);
  face(b,right,shoulderEnd,datum+10.0,shoulderCap,-2.68,shadow);
  face(stucco,right,shoulderEnd,shoulderCap-.35,shoulderCap,.963,stone);
  flat(stucco,right,shoulderEnd,shoulderCap-.35,shoulderFace,.963,shadow);
  flat(stucco,right,shoulderEnd,shoulderCap,shoulderFace,.963,lime);
  side(stucco,right,shoulderCap-.35,shoulderCap,shoulderFace,.963,stone);
  side(stucco,shoulderEnd,toe,shoulderCap-.35,.53,shoulderFace,stone);

  // Raised, horizontally scored pilaster divides the former commissary's
  // larger window bay from its narrow door bay. Dark joints have actual depth.
  const pier=[30.90,32.65];
  for(let i=0;i<11;i++){
    const lo=4.68+i*.669, hi=Math.min(11.95,lo+.64);
    face(stucco,...pier,lo,hi,.79,stone);
    flat(stucco,...pier,lo,.60,.79,shadow);
    for(const x of pier)side(stucco,x,lo,hi,.60,.79,stone);
  }
  for(const [l,r] of [[left,NORTH_WING.door[0]-.115],[NORTH_WING.door[1]+.115,right]]){
    const n=Math.ceil((r-l)/1.9);
    for(let i=0;i<n;i++){
      const x=l+(r-l)*i/n,z=l+(r-l)*(i+1)/n;
      const stain=s=>3.12+.083*Math.sin(s*1.30)+.052*Math.cos(s*.86);
      const at=stucco.c.length;
      stucco.quad(P(x,toe,.702),P(z,toe,.702),P(z,stain(z),.702),P(x,stain(x),.702),[.295,.306,.274]);
      for(const v of [2,4,5])stucco.c.splice(at+v*3,3,.53,.53,.46);
      stucco.quad(P(x,stain(x),.702),P(z,stain(z),.702),P(z,4.05,.702),P(x,4.05,.702),[.530,.530,.46]);
    }
    course(l,r,4.05,.11,.17,[.66,.651,.572]);
  }

  function sash({l,r,lo,hi,kind}) {
    const isDoor=kind==='door',high=kind==='upper',glassD=high?.185:.135;
    const doorHead=5.36;
    const w=r-l, casing=high?.062:.122, nose=plane+(high?.056:.093);
    for(const [a,z] of [[l-casing,l],[r,r+casing]])face(stucco,a,z,lo,hi+casing,nose,casingStone);
    face(stucco,l,r,hi,hi+casing,nose,casingStone);
    flat(stucco,l-casing,r+casing,hi+casing,plane,nose,lime);
    for(const x of [l,r])side(stucco,x,lo,hi,nose,glassD,[.448,.438,.379]);
    for(const x of [l-casing,r+casing])side(stucco,x,lo,hi+casing,plane,nose,stone);
    flat(stucco,l,r,hi,glassD,nose,shadow);
    flat(stucco,l-casing,r+casing,lo,glassD,isDoor?plane:nose+.045,stone);
    if(high)face(stucco,l-casing,r+casing,lo-.102,lo,nose+.045,stone);
    const post=(x,lo,hi,half=.032,d=glassD+.057)=>face(b,x-half,x+half,lo,hi,d,frame);
    const rail=(y,h,d=glassD+.079)=>{
      face(b,l,r,y,y+h,d,frame);
      flat(b,l,r,y+h,glassD,d,endgrain);
    };
    for(const [x,edge] of [[l+.036,l+.071],[r-.036,r-.071]]){
      post(x,lo,hi,.036,glassD+.090);
      side(b,edge,lo,hi,glassD,glassD+.090,endgrain);
    }
    rail(lo,.076);rail(hi-.085,.085);
    if(high){rail((lo+hi)/2-.044,.088);}
    else if(isDoor){
      const center=(l+r)/2,head=doorHead;
      rail(head-.052,.12);rail(6.69,.095);
      post(center,lo,head,.058,glassD+.135);
      post(center,head,hi,.034);
      for(const x of [l+w*.25,l+w*.75])post(x,head,hi,.019);
      // Painted, fielded timber leaves stop the light below the two-tier
      // glazed transom. Model the recessed field, bevel and seated kick rail.
      for(const [a,z] of [[l,center],[center,r]]){
        const leaf=[.047,.053,.043],edge=[.061,.064,.047],field=[.036,.044,.037];
        face(b,a,z,lo,head,.197,leaf);
        const x0=a+.102,x1=z-.102,y0=lo+.315,y1=head-.129;
        face(b,x0+.032,x1-.032,y0+.032,y1-.032,.220,field);
        b.quad(P(x0,y0,.245),P(x1,y0,.245),P(x1-.032,y0+.032,.220),P(x0+.032,y0+.032,.220),[.073,.076,.055]);
        b.quad(P(x1,y0,.245),P(x1,y1,.245),P(x1-.032,y1-.032,.220),P(x1-.032,y0+.032,.220),edge);
        b.quad(P(x1,y1,.245),P(x0,y1,.245),P(x0+.032,y1-.032,.220),P(x1-.032,y1-.032,.220),[.029,.034,.026]);
        b.quad(P(x0,y1,.245),P(x0,y0,.245),P(x0+.032,y0+.032,.220),P(x0+.032,y1-.032,.220),edge);
        for(const [start,end] of [[a+.031,x0],[x1,z-.031]])face(b,start,end,y0,y1,.245,leaf);
        face(b,a+.031,z-.031,y1,head-.032,.245,leaf);
        face(b,a+.031,z-.031,lo+.048,y0,.245,[.040,.047,.036]);
      }
      for(const offset of [-.125,.125]){
        const x=center+offset;
        for(const y of [4.05,4.34])side(b,x,y-.022,y+.022,glassD+.131,glassD+.216,iron);
        face(b,x-.017,x+.017,4.04,4.36,glassD+.218,[.34,.324,.244]);
      }
    } else {
      rail(6.73,.125);
      for(const f of [.25,.5,.75])post(l+w*f,lo+.08,hi-.08,f===.5?.032:.021);
      for(const y of [5.11,5.95,7.36])rail(y,.045,glassD+.049);
    }
    if(glass){
      const before=glass.c.length;
      face(glass,l,r,isDoor?doorHead:lo,hi,glassD,[.032,.056,.066]);
      // The higher lights pick up the cool sky; the door stays under its deep head.
      const reflection=kind==='window'?[.104,.197,.277]:[.057,.102,.128];
      for(const vertex of [2,4,5])for(let k=0;k<3;k++)glass.c[before+3*vertex+k]=reflection[k];
      const alphaTop=kind==='window'?.27:.204;
      (glass.pierAlpha??=[]).push(.125,.125,alphaTop,.125,alphaTop,alphaTop);
    }
  }
  apertures.forEach(sash);

  // Place the fittings in separate, enclosed rooms behind real glass.
  // The Port records warehouse/office uses, but no current occupant of either bay.
  function room(l,r,floor,ceiling,rear,c){
    face(b,l,r,floor,ceiling,rear,c);
    for(const x of [l,r])side(b,x,floor,ceiling,.12,rear,c);
    flat(b,l,r,floor,rear,.12,[.057,.050,.037]);
    flat(b,l,r,ceiling,rear,.12,[.045,.047,.041]);
  }
  room(22.85,30.58,2.87,8.66,-4.31,interior);
  room(33.01,36.88,2.87,8.55,-3.92,[.017,.021,.024]);
  room(22.89,36.92,9.45,12.37,-2.22,[.020,.022,.021]);
  const shelfFront=-2.64,shelfBack=-3.34;
  face(b,23.54,26.53,3.20,6.55,shelfBack,[.062,.048,.035]);
  for(const x of [23.54,26.53])side(b,x,3.20,6.55,shelfFront,shelfBack,plank);
  for(const y of [3.80,4.66,5.53,6.47]){
    flat(b,23.54,26.53,y,shelfBack,shelfFront,plank);
    face(b,23.54,26.53,y-.073,y,shelfFront,[.144,.094,.059]);
  }
  for(const [x,y,w,h,c] of [[23.79,4.66,.47,.39,[.33,.272,.17]],[24.32,4.66,.65,.51,[.212,.188,.141]],
    [25.47,4.66,.62,.34,[.172,.106,.048]],[23.69,5.53,.64,.47,[.254,.213,.149]],
    [24.45,5.53,.29,.58,[.126,.117,.088]],[25.55,5.53,.52,.31,[.168,.125,.085]]]){
    face(b,x,x+w,y,y+h,shelfFront-.15,c);flat(b,x,x+w,y+h,shelfBack,shelfFront-.15,c);
    side(b,x+w,y,y+h,shelfBack,shelfFront-.15,c);
    face(b,x+.068,x+w-.068,y+h*.64,y+h*.75,shelfFront-.145,[.47,.422,.292]);
  }
  // Raking task lights under two shelf lips, reflected against the small
  // rear panels, keep reflected light off the outer plaster and glass.
  for(const y of [4.66,5.53]){
    face(b,23.90,26.04,y+.725,y+.785,shelfFront+.026,iron);
    lamp(front(23.91,26.03,y+.726,y+.744,shelfFront+.029),[1.15,1.0,.81,.93]);
    const xs=[23.55,24.26,25.11,26.00,26.51], k=[.065,.58,1.18,.64,.047];
    for(let i=0;i<4;i++)lamp(front(xs[i],xs[i+1],y+.018,y+.736,shelfBack+.011),
      [k[i]*.36,k[i+1]*.36,k[i+1],k[i]]);
  }
  flat(b,27.46,29.73,4.07,-2.47,-1.45,plank);
  face(b,27.46,29.73,3.96,4.07,-1.45,[.130,.093,.062]);
  for(const x of [27.58,29.58])side(b,x,2.94,3.96,-2.39,-1.54,plank);
  face(b,28.23,28.91,3.56,4.54,-2.75,[.082,.101,.076]);
  flat(b,28.23,28.91,3.56,-2.75,-2.13,[.068,.075,.046]);
  flat(b,27.77,28.33,4.077,-2.18,-1.77,[.42,.37,.27]);
  const lx=28.53, ld=-1.99;
  face(b,lx-.015,lx+.015,5.91,8.66,ld,iron);
  const shade=[P(lx-.37,5.68,ld+.15),P(lx+.37,5.68,ld+.15),P(lx+.14,5.92,ld),P(lx-.14,5.92,ld)];
  b.quad(...shade,[.146,.155,.111]);
  lamp(front(lx-.34,lx+.34,5.666,5.685,ld+.14),[1.23,1.13,.83,.91]);
  const backX=[26.89,27.68,28.49,29.32,30.49],nearLamp=[0,.45,1,.47,0];
  const heights=[3.32,4.35,5.32,6.31,7.23],strength=[0,.43,1.11,.53,0];
  for(let i=0;i<4;i++)for(let j=0;j<4;j++)
    lamp(front(backX[i],backX[i+1],heights[j],heights[j+1],-4.303),
      [nearLamp[i]*strength[j],nearLamp[i+1]*strength[j],nearLamp[i+1]*strength[j+1],nearLamp[i]*strength[j+1]]);
  // The door's view retains a distinct, dim vestibule and interior timber lining.
  for(const x of [33.22,33.56,33.91,34.27,34.66,35.04,35.46,35.91,36.30,36.69])
    face(b,x,x+.021,3.025,7.93,-3.898,[.049,.046,.034]);
  face(b,34.57,35.35,3.02,5.17,-3.825,[.072,.067,.050]);
  face(b,34.67,35.25,4.04,4.97,-3.811,[.029,.042,.042]);

  // A small practical above the inner door throws light down the timber.
  // The tiny point of light and its wide, graduated reflection are both indoors.
  face(b,35.34,35.65,6.57,6.83,-3.789,iron);
  face(b,35.36,35.63,6.60,6.77,-3.777,[.634,.525,.319]);
  lamp(front(35.36,35.63,6.60,6.77,-3.771),[1.06,.83,.93,1.14]);
  const hallX=[33.12,34.31,35.49,36.26,36.80],lampFall=[0,.41,1,.51,0];
  const wallY=[4.43,5.74,6.39,6.86,7.76],wallLight=[.0,.43,.88,.53,0];
  for(let i=0;i<4;i++)for(let j=0;j<4;j++)
    lamp(front(hallX[i],hallX[i+1],wallY[j],wallY[j+1],-3.89),
      [lampFall[i]*wallLight[j],lampFall[i+1]*wallLight[j],
       lampFall[i+1]*wallLight[j+1],lampFall[i]*wallLight[j+1]]);
  NORTH_WING.upper.forEach(([l,r],i)=>{
    const hem=[11.57,10.55,11.30,10.45,10.28,11.66][i],d=-.525;
    face(b,l-.023,r+.023,hem,12.01,d,[.195,.179,.132]);
    face(b,l-.023,r+.023,hem-.033,hem,d+.012,[.074,.072,.052]);
    if(i===1||i===3||i===4){
      lamp(front(l-.01,r+.01,hem,11.98,d+.009),[.48,.32,1.13,.82],[1,.821,.610]);
      lamp(front(l-.10,r+.10,9.86,hem+.06,-2.212),[.038,.082,.40,.27]);
    }
  });
}
