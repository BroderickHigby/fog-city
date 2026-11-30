// Inverse projection of the southwest-looking August 2021 street panorama
// places the tall sash and paired personnel leaves between two existing piers.
// Local heights are above the registered Pier 5 datum, depth toward the street.
export const PIER_FIVE_STAFF = Object.freeze({
  window: [46.90,48.65], door: [50.66,52.54],
  sill: 1.12, windowNose: .118, head: 4.23,
  doorFace: -.332, kickDepth: -.315, handleDepth: -.236,
  upper: [[46.58,47.46],[48.47,49.37],[50.29,51.21],[52.10,53.00]],
});
const lime=[.94,.925,.867], stone=[.855,.838,.768], reveal=[.505,.503,.447];
const wood=[.031,.046,.035], edge=[.061,.077,.063], metal=[.22,.218,.176];

export function addPierFiveStaffBay({p,builder:b,stucco=b,glass,lighting,from,to}){
  const bay=PIER_FIVE_STAFF;
  const quad=(l,r,lo,hi,d)=>[p(l,lo,d),p(r,lo,d),p(r,hi,d),p(l,hi,d)];
  const face=(mesh,l,r,lo,hi,d,color)=>mesh.quad(...quad(l,r,lo,hi,d),color);
  const shelf=(mesh,l,r,y,d0,d1,c)=>mesh.quad(p(l,y,d0),p(r,y,d0),p(r,y,d1),p(l,y,d1),c);
  const side=(mesh,s,lo,hi,d0,d1,c)=>mesh.quad(p(s,lo,d0),p(s,lo,d1),p(s,hi,d1),p(s,hi,d0),c);
  function wall(l,r,lo,hi){
    face(stucco,l,r,lo,hi,0,lime);
    if(stucco!==b)face(b,l,r,lo,hi,-.13,reveal);
  }
  function pane(l,r,lo,hi,d,tint,alpha){
    if(!glass)return;
    face(glass,l,r,lo,hi,d,tint);
    (glass.pierAlpha??=[]).push(alpha,alpha,alpha,alpha,alpha,alpha);
  }
  function light(l,r,lo,hi,d,levels,tint){
    if(!lighting)return;
    const points=quad(l,r,lo,hi,d);
    for(const i of [0,1,2,0,2,3]){
      lighting.p.push(...points[i]);
      lighting.c.push(...tint.map(value=>value*levels[i]));
    }
  }
  const [wl,wr]=bay.window,[dl,dr]=bay.door;
  const upperSill=6.09, upperHead=8.09;
  wall(from,wl,-.40,upperSill);wall(wl,wr,-.40,bay.sill);
  wall(wl,wr,bay.head,upperSill);wall(wr,dl,-.40,upperSill);
  wall(dl,dr,bay.head,upperSill);wall(dr,to,-.40,upperSill);
  let start=from;
  for(const [l,r] of bay.upper){wall(start,l,upperSill,upperHead);start=r;}
  wall(start,to,upperSill,upperHead);wall(from,to,upperHead,10.15);
  shelf(b,from,to,10.02,-2.65,0,[.41,.405,.38]);
  // Carry the neighboring bay's four shallow courses to the pavilion.
  for(const [lo,h,nose] of [[5.96,.12,.14],[9.18,.19,.20],[9.43,.30,.34],[9.94,.24,.38]]){
    face(stucco,from,to,lo,lo+h,nose,stone);
    shelf(stucco,from,to,lo,0,nose,reveal);shelf(stucco,from,to,lo+h,0,nose,stone);
    for(const s of [from,to])side(stucco,s,lo,lo+h,0,nose,stone);
  }
  // Low pavement splash directly on the plaster; the raised old boundary
  // piers carry through this new bay and remain the garage's exactly shared trim.
  for(const [l,r] of [[from+.285,dl-.068],[dr+.068,to-.285]]){
    // Rain and pavement splash dry at different rates beside the opening.
    // Fade into the same scanned plaster at the top rather than a drawn stripe.
    const pieces=Math.max(1,Math.ceil((r-l)/.52));
    const wash=x=>.5+.27*Math.sin((x-from)*2.35)+.15*Math.sin((x-from)*5.13);
    const color=(x,row)=>{
      const k=wash(x);
      return row===0?[.442+.10*k,.441+.09*k,.39+.08*k]:
        row===1?[.620+.13*k,.616+.12*k,.558+.11*k]:lime;
    };
    const height=(x,row)=>row===0?-.42:row===1?.14+.18*wash(x):.42+.17*wash(x);
    for(let i=0;i<pieces;i++){
      const a=l+(r-l)*i/pieces,z=l+(r-l)*(i+1)/pieces;
      for(const row of [0,1]){
        const corners=[[a,row],[z,row],[z,row+1],[a,row+1]];
        const offset=stucco.c.length;
        stucco.quad(...corners.map(([x,h])=>p(x,height(x,h),.024)),lime);
        for(const [n,index] of [0,1,2,0,2,3].entries())
          stucco.c.splice(offset+3*n,3,...color(...corners[index]));
      }
    }
  }

  function opening(l,r,lo,hi,d,isDoor=false,small=false){
    const casing=small?.043:.065,front=small?.046:.069;
    for(const [a,z] of [[l-casing,l],[r,r+casing]])face(stucco,a,z,lo,hi+casing,front,stone);
    face(stucco,l,r,hi,hi+casing,front,stone);
    shelf(stucco,l-casing,r+casing,hi+casing,0,front,stone);
    for(const x of [l,r])side(stucco,x,lo,hi,front,d,reveal);
    shelf(stucco,l,r,hi,d,front,reveal);
    const nose=isDoor?.023:small?.08:bay.windowNose;
    shelf(stucco,l-casing,r+casing,lo,d,nose,stone);
    face(stucco,l-casing,r+casing,lo-(isDoor?.15:.085),lo,nose,reveal);
  }
  function rail(l,r,at,h,d,c=wood) {
    face(b,l,r,at,at+h,d,c);
    shelf(b,l,r,at+h,d-.046,d,edge);
  }
  function grille(l,r,lo,hi,d,columns,heights,transom=hi){
    // The historic bars have lighter painted faces and darker rebates.
    // Widen and project only their transom portion above the pale lower glass.
    const patina=[.254,.277,.238],sashSide=[.110,.129,.107];
    for(let i=0;i<=columns;i++){
      const x=l+(r-l)*i/columns,half=i===0||i===columns?.034:.014;
      if(lo<transom){
        face(b,x-half,x+half,lo,transom,d,wood);
        if(i>0&&i<columns)side(b,x+half,lo,transom,d-.038,d,edge);
      }
      if(transom<hi){
        const w=half+.010,nose=d+.032;
        face(b,x-w,x+w,transom,hi,nose,patina);
        for(const edgeX of [x-w,x+w])side(b,edgeX,transom,hi,d-.038,nose,sashSide);
      }
    }
    for(const [height,h] of heights){
      if(height>=transom && transom<hi)
        rail(l,r,height,h+.008,d+.046,patina);
      else rail(l,r,height,h,d+.009);
    }
  }
  // A dark, enclosed reveal behind each glazing unit supports parallax at
  // sidewalk height. Keep its interior entirely within the opening's width.
  function box(l,r,lo,hi,front,back){
    face(b,l,r,lo,hi,back,[.059,.070,.060]);
    for(const x of [l,r])side(b,x,lo,hi,front,back,[.10,.109,.091]);
    shelf(b,l,r,lo,front,back,[.128,.119,.095]);
    shelf(b,l,r,hi,front,back,[.081,.087,.076]);
  }
  const olive=[.176,.196,.157],vision=[.185,.279,.228],glazing=-.423;
  opening(wl,wr,bay.sill,bay.head,glazing);
  box(wl-.09,wr+.09,bay.sill-.05,bay.head+.11,glazing-.014,-1.46);
  // Pale privacy screen behind the lower street window. Its hem and slight
  // recess remain visible behind the muntins; the transom above stays clear.
  face(b,wl-.079,wr+.079,bay.sill-.023,2.84,-.70,[.56,.60,.503]);
  rail(wl-.071,wr+.071,2.79,.054,-.681,[.35,.378,.31]);
  for(const x of [wl+.35,wl+.79,wl+1.24])face(b,x,x+.010,bay.sill,2.79,-.679,[.478,.512,.438]);
  pane(wl,wr,bay.sill,bay.head,glazing,[.103,.164,.145],.24);
  grille(wl,wr,bay.sill,bay.head,glazing+.056,5,[[bay.sill,.06],[1.57,.036],[2.08,.040],[2.65,.054],
    [2.87,.109],[3.51,.054],[3.93,.041],[bay.head-.065,.065]],2.87);
  // Broad light behind the translucent screen, with its strongest patch
  // nearest the door. The surrounding plaster and the upper transom stay dark.
  const stops=[wl,wl+.44,wl+.97,wr],levels=[.26,.77,1.12,.55];
  for(let i=0;i<3;i++)light(stops[i],stops[i+1],bay.sill,2.786,-.673,
    [.42*levels[i],.42*levels[i+1],levels[i+1],levels[i]],[1,.889,.692]);

  opening(dl,dr,-.095,bay.head,glazing,true);
  box(dl-.09,dr+.09,-.18,bay.head+.11,glazing-.014,-1.54);
  const center=(dl+dr)/2,doorHead=2.30;
  // The photographed leaf pair is closed. In each leaf a light rectangular
  // vision pane stands above the opaque green lower sheet.
  for(const [l,r] of [[dl,center],[center,dr]]){
    const a=l+.16,z=r-.16,lo=l===dl?.89:1.18,hi=1.99,df=bay.doorFace;
    face(b,l,a,-.12,doorHead,df,olive);face(b,z,r,-.12,doorHead,df,olive);
    face(b,a,z,-.12,lo,df,olive);face(b,a,z,hi,doorHead,df,olive);
    for(const x of [a,z])side(b,x,lo,hi,df,-.42,edge);
    for(const y of [lo,hi])shelf(b,a,z,y,df,-.42,edge);
    face(b,a-.034,z+.034,lo-.024,hi+.024,-.485,[.528,.577,.490]);
    pane(a,z,lo,hi,-.421,vision,.31);
    rail(l+.018,r-.018,.035,.144,bay.kickDepth,[.142,.157,.135]);
  }
  face(b,center-.021,center+.021,-.10,doorHead,bay.doorFace+.007,edge);
  for(const s of [center-.128,center+.128]){
    for(const y of [1.028,1.285])side(b,s,y-.022,y+.022,bay.doorFace,bay.handleDepth,metal);
    face(b,s-.018,s+.018,1.01,1.303,bay.handleDepth,metal);
  }
  for(const x of [dl,dr])face(b,x-.047,x+.047,-.11,doorHead,bay.doorFace+.023,wood);
  pane(dl,dr,doorHead,bay.head,glazing,[.088,.134,.11],.23);
  grille(dl,dr,doorHead,bay.head,glazing+.056,4,[[doorHead,.085],[2.67,.048],[3.17,.088],[3.76,.045],[bay.head-.065,.065]],doorHead);
  // The slim opaque transom cap and bright vision glazing distinguish the
  // entrance from the tall screen and from the much wider rolling garage.
  rail(dl,dr,doorHead-.034,.068,bay.doorFace+.024,edge);
  for(const [i,[l,r]] of bay.upper.entries()){
    const d=-.344;
    opening(l,r,upperSill,upperHead,d,false,true);
    box(l-.047,r+.047,upperSill-.05,upperHead+.05,d-.022,-1.24);
    const shadeBottom=[7.61,7.19,7.85,7.42][i];
    face(b,l-.03,r+.03,shadeBottom,upperHead+.02,-.67,[.38,.398,.328]);
    rail(l-.021,r+.021,shadeBottom,.027,-.651,[.223,.243,.194]);
    pane(l,r,upperSill,upperHead,d,[.116,.166,.14],.24);
    grille(l,r,upperSill,upperHead,d+.047,2,[[upperSill,.052],[6.58,.035],[7.08,.082],[7.68,.04],[upperHead-.05,.05]]);
    if(i===0||i===2){
      light(l,r,shadeBottom+.035,upperHead,-.637,[.74,.56,1.02,.84],[1,.856,.638]);
      light(l,r,upperSill,shadeBottom,-1.224,[.26,.18,.62,.46],[1,.844,.683]);
    }
  }
}
