// The narrow north bay between the shared rusticated pier and the Pier 5
// pavilion. The August 2021 Broadway view resolves the divided tall window,
// single personnel entrance and four separate upper lights.
export const PIER_FIVE_NORTH = Object.freeze({
  window: [13.99,15.51], door: [17.64,19.37],
  upper: [[13.63,14.63],[15.54,16.52],[17.43,18.42],[19.32,20.32]],
  sill: 1.05, head: 4.36, upperSill: 6.19, upperHead: 8.01,
  threshold: .115, jamb: .042, sillNose: .098, doorFace: -.331, windowGlass: -.184,
  lever: [19.09,19.30], leverFace: -.267,
});

const wash=[.946,.928,.860], cut=[.707,.677,.584], soffit=[.458,.444,.388];
const bronze=[.064,.057,.044], bead=[.178,.158,.121], doorMetal=[.283,.285,.260];
const back=[.047,.047,.039], lining=[.128,.113,.088];

export function northWingSurfaces({p,builder,stucco=builder,glass,panel,lighting},bay) {
  const points=(l,r,low,high,d)=>[p(l,low,d),p(r,low,d),p(r,high,d),p(l,high,d)];
  const face=(b,l,r,low,high,d,color)=>b.quad(...points(l,r,low,high,d),color);
  const solid=panel??((...args)=>face(builder,...args));
  const horizontal=(b,l,r,y,near,far,color)=>b.quad(p(l,y,near),p(r,y,near),p(r,y,far),p(l,y,far),color);
  const vertical=(b,s,low,high,near,far,color)=>b.quad(p(s,low,near),p(s,high,near),p(s,high,far),p(s,low,far),color);

  // Punch the surveyed openings completely through the street wall. Scattered
  // street-level splash on the original plaster fades into the brighter body.
  function wall(l,r,low,high) {
    if(r<=l || high<=low)return;
    if(stucco!==builder)solid(l,r,low,high,-.12,soffit);
    if(low>=.55){face(stucco,l,r,low,high,0,wash);return;}
    const count=Math.ceil((r-l)/.75);
    for(let i=0;i<count;i++){
      const a=l+(r-l)*i/count, z=l+(r-l)*(i+1)/count;
      const h=s=>.34+.07*Math.sin(s*3.1)+.02*Math.cos(s*7);
      const stain=s=>.61+.074*Math.cos(s*2.65);
      const at=stucco.c.length;
      stucco.quad(p(a,low,0),p(z,low,0),p(z,h(z),0),p(a,h(a),0),wash);
      for(const [j,s] of [[0,a],[1,z],[3,a]]) {
        const k=stain(s);stucco.c.splice(at+j*3,3,k,k*.99,k*.90);
      }
      stucco.quad(p(a,h(a),0),p(z,h(z),0),p(z,high,0),p(a,high,0),wash);
    }
  }
  function light(l,r,low,high,d,levels,tint) {
    if(!lighting)return;
    const q=points(l,r,low,high,d);
    for(const i of [0,1,2,0,2,3]){
      lighting.p.push(...q[i]);lighting.c.push(...tint.map(v=>v*levels[i]));
    }
  }
  // The dark closed linings sit behind the transparent sashes. Their returns
  // stay inside the opening and catch oblique sightlines from either sidewalk.
  function recess(l,r,lo,hi,d,isDoor=false,window=false) {
    const inset=.035, lip=bay.jamb, outer=isDoor?lip:bay.sillNose;
    for(const s of [l,r]) {
      const x=s===l?s-inset:s;
      face(stucco,x,x+inset,lo,hi+inset,lip,wash);
      if(window){
        // The square aperture splays onto the bead of the street sash; behind
        // the glass the wall opens back into the thicker interior window seat.
        const inner=s+(s===l?.042:-.042), rebate=-.117, room=s+(s===l?-.38:.38);
        const stroke=s===l?[.649,.632,.551]:[.915,.884,.761];
        const side=(mesh,s0,d0,s1,d1,c)=>{
          const a=p(s0,lo,d0),b=p(s0,hi,d0),z=p(s1,hi,d1),e=p(s1,lo,d1);
          if(s===l)mesh.quad(e,z,b,a,c);else mesh.quad(a,b,z,e,c);
        };
        side(stucco,s,lip,inner,rebate,stroke);
        side(builder,inner,rebate,inner,d-.019,bronze);
        side(builder,inner,d-.019,room,-.52,s===l?[.042,.043,.034]:[.373,.322,.235]);
        vertical(builder,room,lo,hi,s===l?-1.44:-.52,s===l?-.52:-1.44,lining);
      }else{
        vertical(stucco,s,lo,hi,s===l?d-.02:lip,s===l?lip:d-.02,cut);
        const inside=isDoor&&s===l?[.029,.030,.026]:lining;
        vertical(builder,s,lo,hi,s===l?-1.44:d,s===l?d:-1.44,inside);
      }
    }
    face(stucco,l,r,hi,hi+inset,lip,wash);
    if(window){
      horizontal(stucco,l,r,hi,-.105,lip,soffit);
      // The deeper rebate under the head overhangs the glazing and frames
      // its upper corners in raking sun. The shade is set below this lip.
      builder.quad(p(l,hi-.038,d-.022),p(r,hi-.038,d-.022),p(r,hi,-.105),p(l,hi,-.105),bronze);
      solid(l,r,hi-.058,hi-.038,d-.022,bead);
    }else horizontal(stucco,l,r,hi,d-.02,lip,soffit);
    horizontal(stucco,l-inset,r+inset,lo,outer,d-.02,cut);
    face(stucco,l-inset,r+inset,lo-(isDoor?.17:.073),lo,outer,cut);
    const roomL=window?l-.38:l,roomR=window?r+.38:r;
    horizontal(builder,roomL,roomR,lo,d,-1.44,lining);
    horizontal(builder,roomL,roomR,hi,-1.44,d,back);
    solid(roomL,roomR,lo,hi,-1.44,back);
  }
  function pane(l,r,lo,hi,d,tint,opacity) {
    if(!glass)return;
    face(glass,l,r,lo,hi,d,tint);
    (glass.pierAlpha??=[]).push(opacity,opacity,opacity,opacity,opacity,opacity);
  }
  function slats(l,r,lo,hi,d,cols,rows) {
    for(let i=0;i<=cols;i++){
      const x=l+(r-l)*i/cols, half=i===0||i===cols?.029:.020;
      const a=Math.max(l,x-half),z=Math.min(r,x+half);
      solid(a,z,lo,hi,d,bronze);
      vertical(builder,z,lo,hi,d,d-.036,bead);
    }
    for(const [h,w] of rows){
      solid(l,r,h,h+w,d+.012,bronze);
      horizontal(builder,l,r,h+w,d+.013,d-.036,bead);
    }
  }
  function shade(l,r,lo,hi,d,color,glow) {
    solid(l,r,lo,hi,d,color);
    solid(l,r,lo,lo+.032,d+.014,bead);
    if(glow)light(l,r,lo+.034,hi,d+.012,glow,[1,.846,.593]);
  }

  return {wall,recess,pane,slats,shade,light,solid,horizontal,vertical};
}

export function addPierFiveNorthBay(options) {
  const {from,to,builder}=options, bay=PIER_FIVE_NORTH;
  const {wall,recess,pane,slats,shade,light,solid,horizontal,vertical}=northWingSurfaces(options,bay);
  const [wl,wr]=bay.window, [dl,dr]=bay.door;
  wall(from,wl,-.24,bay.upperSill); wall(wl,wr,-.24,bay.sill);
  wall(wl,wr,bay.head,bay.upperSill); wall(wr,dl,-.24,bay.upperSill);
  wall(dl,dr,bay.head,bay.upperSill); wall(dr,to,-.24,bay.upperSill);
  let prior=from;
  for(const [l,r] of bay.upper){wall(prior,l,bay.upperSill,bay.upperHead);prior=r;}
  wall(prior,to,bay.upperSill,bay.upperHead);wall(from,to,bay.upperHead,10.15);

  // The Broadway approach sees warm linen through the sash; the second
  // approach sees a deep jamb and a much darker clear strip below the shade.
  const wd=bay.windowGlass,beadL=wl+.042,beadR=wr-.042;
  recess(wl,wr,bay.sill,bay.head,wd,false,true);
  // The warm blind hangs from the meeting rail over the southern two
  // lights. The uncovered northern third opens onto the dark room from
  // the reverse approach. Its hem sits above the sill.
  const screenL=wl+(wr-wl)/3,screenR=wr+.165;
  shade(screenL,screenR,1.32,3.12,-.327,[.675,.542,.346],[.40,.34,.94,.78]);
  solid(screenL,screenR,3.10,3.16,-.306,bead);
  horizontal(builder,screenL,screenR,3.16,-.306,-.355,lining);
  light(wl-.38,wr+.38,bay.sill,bay.head,-1.426,[.09,.24,.57,.19],[1,.79,.57]);
  pane(beadL,beadR,bay.sill,bay.head-.038,wd,[.137,.153,.130],.21);
  slats(beadL,beadR,bay.sill,bay.head-.038,wd+.039,3,[
    [bay.sill,.064],[1.61,.044],[2.08,.045],[2.56,.055],[3.06,.119],
    [3.63,.052],[4.03,.053],[bay.head-.068,.068],
  ]);

  // One narrow glazed leaf under a two stages of rectangular transom
  // lights. The slender pale stiles belong to the leaf alone; the fixed
  // transom and its meeting rails remain dark.
  const df=bay.doorFace, dd=df-.049, leafHead=2.34;
  recess(dl,dr,bay.threshold,bay.head,dd,true);
  pane(dl,dr,bay.threshold,bay.head,dd,[.094,.117,.110],.27);
  for(const x of [dl,dr-.083])solid(x,x+.083,bay.threshold,leafHead,df,doorMetal);
  solid(dl,dr,bay.threshold,bay.threshold+.17,df,doorMetal);
  solid(dl,dr,leafHead-.085,leafHead,df,doorMetal);
  solid(dl+.083,dr-.083,1.00,1.053,df,doorMetal);
  const [pullL,pullR]=bay.lever;
  const stem=pullR-.025;
  // The small projection at the southern stile is visible in the Broadway
  // photo. A short neutral lever touches its backplate at the meeting rail.
  solid(stem-.033,stem+.034,1.00,1.135,df+.010,bead);
  horizontal(builder,stem-.021,stem+.021,1.083,bay.leverFace,df+.009,doorMetal);
  vertical(builder,stem+.021,1.049,1.083,bay.leverFace,df+.009,bead);
  solid(pullL,pullR,1.049,1.083,bay.leverFace,doorMetal);
  horizontal(builder,pullL,pullR,1.083,bay.leverFace,bay.leverFace-.025,bead);
  // A closed inner partition, glimpsed through the leaf at ground level.
  solid(dl,dl+.38,bay.threshold,leafHead,-.98,[.154,.156,.137]);
  solid(dl+.38,dl+.414,bay.threshold,leafHead,-.966,lining);
  slats(dl,dr,leafHead,bay.head,dd+.061,3,[
    [leafHead,.105],[2.88,.045],[3.34,.105],[3.92,.046],[bay.head-.07,.07],
  ]);
  for(const [i,[l,r]] of bay.upper.entries()){
    const d=-.374;
    recess(l,r,bay.upperSill,bay.upperHead,d);
    const hem=[7.10,6.65,7.43,7.15][i];
    shade(l,r,hem,bay.upperHead,-.69,[.42,.391,.312],i===1?[.57,.77,.94,.81]:null);
    if(i===2)light(l,r,bay.upperSill,hem,-1.426,[.24,.17,.66,.52],[1,.77,.51]);
    pane(l,r,bay.upperSill,bay.upperHead,d,[.114,.138,.124],.27);
    slats(l,r,bay.upperSill,bay.upperHead,d+.045,2,[
      [bay.upperSill,.053],[6.66,.043],[7.18,.078],[7.69,.045],[bay.upperHead-.058,.058],
    ]);
  }
}
