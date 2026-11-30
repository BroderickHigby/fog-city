// WGS survey references: 2008 Embarcadero photo by Mike Hofmann, confirmed against the
// 2018/2020 Pi.1415926535 photographs and the Port's National Register nomination.
// Station increases from the Ferry Building toward Mission. Depth is positive indoors.
const sage = 0xa6a99a, cream = 0xcac7af, putty = 0xb3ae98;
const iron = 0x40483e, paleIron = 0xd2cbbb, trimShadow = 0x606555;

function screenDoor(kit, left, right, bottom, top, depth, color, pitch) {
  const {face} = kit;
  // Lozenge grille clipped to its own iron frame at both ends of every run.
  const w=right-left, h=top-bottom, slope=.63;
  for (const sign of [-1,1]) {
    for(let origin=-h*slope;origin<=w+.001;origin+=pitch) {
      const t0=Math.max(0,-origin/slope), t1=Math.min(h,(w-origin)/slope);
      if(t1-t0<.04) continue;
      const x=y=>sign===1?left+origin+y*slope:right-origin-y*slope;
      const a=x(t0), b=x(t1), strand=Math.min(.016,pitch*.09);
      face('metal',color,[[a,bottom+t0,depth],[a+strand,bottom+t0,depth],[b+strand,bottom+t1,depth],[b,bottom+t1,depth]]);
    }
  }
}

function office(kit, opening, lit) {
  const {box,face}=kit, {left:l,right:r,bottom:b,top:t,index}=opening;
  const w=r-l, h=t-b, c=(l+r)/2, upper=opening.kind==='upper';
  const floor=b-(upper?.55:.60), rear=upper?3.69:4.15, back=rear-.07;
  const plane=(mat,col,x0,x1,y0,y1,d)=>face(mat,col,[[x0,y0,d],[x0,y1,d],[x1,y1,d],[x1,y0,d]]);
  const room0=l-.54, room1=r+.54, ceiling=t+.17;
  const tone=[0x9b9b88,0xaf9e82,0x888f83,0xb1a48b][index%4];
  box('interior',0x826956,room0,room1,floor-.10,floor,.40,rear);
  box('interior',0xa8a48c,room0,room1,ceiling,ceiling+.10,.41,rear);
  box('interior',0x928d78,room0,room0+.07,floor,ceiling,.41,rear);
  box('interior',0xa8a595,room1-.07,room1,floor,ceiling,.41,rear);
  plane('interior',tone,room0,room1,floor,ceiling,rear);
  // Deep secondary reveal opening at the back of occupied offices; the surrounding
  // plaster, shelf standards and working desk remain legible over the warm room.
  if(lit) {
    const partition = upper ? 2.38 : index === 2 ? 2.70 : 3.32;
    const p0=l-.14, p1=r-w*(index===2?.46:.13);
    const lampLo=upper?b-.12:index===2?b+.92:b+.22, lampHi=t-h*(index===2?.29:.09);
    plane('lit',0xc9aa80,p0,p1,lampLo,lampHi,partition);
    box('wood',0x76664d,p0-.06,p0,lampLo,lampHi,partition-.05,partition+.05);
    box('wood',0x76664d,p1,p1+.06,lampLo,lampHi,partition-.05,partition+.05);
    box('wood',0x83765e,p0-.06,p1+.06,lampHi,lampHi+.09,partition-.07,partition+.05);
    if(index===2 && !upper) {
      // Half-height shelving separates the lit records alcove from its desk.
      for(const y of [lampLo+.25,lampLo+.72]) {
        box('wood',0x806748,p0+.05,p1-.06,y,y+.042,partition-.19,partition-.01);
        for(let j=0;j<3;j++) {
          const x=p0+.11+j*.17;
          box('interior',[0x6f786c,0x9d8a68,0xa39c7d][j],x,x+.12,y+.042,y+.24,partition-.15,partition-.04);
        }
      }
    }
  }
  const deskHeight=floor+.85, front=1.43+(index%3)*.20;
  box('wood',0x825e40,l+.07,r-.08,deskHeight-.07,deskHeight,front,front+.72);
  box('wood',0x675443,l+.11,l+.27,floor,deskHeight-.07,front+.10,front+.63);
  box('wood',0x86684c,r-.43,r-.12,floor+.07,deskHeight-.07,front+.09,front+.63);
  for(const y of [.31,.54]) box('metal',0x514e43,r-.34,r-.21,floor+y,floor+y+.018,front+.07,front+.09);
  const chairU=c+w*.12;
  box('wood',0x665442,chairU-.21,chairU+.21,floor+.41,floor+.48,front+.92,front+1.33);
  box('wood',0x8c7151,chairU-.20,chairU+.20,floor+.46,floor+.90,front+1.28,front+1.35);
  for(const ux of [chairU-.16,chairU+.16]) box('wood',0x69523c,ux-.025,ux+.025,floor,floor+.43,front+.95,front+1.27);
  if(lit) {
    const lampU=l+w*.26, d=front+.34;
    box('metal',0x5a584d,lampU-.10,lampU+.10,deskHeight,deskHeight+.025,d-.08,d+.08);
    box('metal',0x776b59,lampU-.017,lampU+.017,deskHeight+.025,deskHeight+.33,d-.017,d+.017);
    box('lit',0xe1c497,lampU-.14,lampU+.14,deskHeight+.30,deskHeight+.47,d-.11,d+.11);
  }
  if(!upper) {
    const unitU=r-w*.12;
    box('wood',0x746044,unitU-.28,unitU+.27,floor,floor+1.24,back-.62,back-.15);
    for(const sh of [.32,.70,1.08]) {
      box('wood',0x9a7957,unitU-.3,unitU+.29,floor+sh,floor+sh+.05,back-.66,back-.14);
      for(let n=0;n<3;n++){
        const x=unitU-.21+n*.14;
        box('interior',[0x827e6b,0x96866b,0x677164][(n+index)%3],x,x+.11,floor+sh+.05,floor+sh+.24,back-.61,back-.34);
      }
    }
  }
}

function sash(kit,o) {
  const {box,face}=kit, {left:l,right:r,bottom:b,top:t,index,kind}=o;
  const w=r-l,h=t-b,c=(l+r)/2,upper=kind==='upper',service=kind==='service';
  const depth=.425;
  const occupied=upper?[1,3,5,8].includes(index):(!service&&[1,2,3,5].includes(index));
  office(kit,o,occupied);
  const frame=service?.042:upper?.055:.074;
  box('wood',trimShadow,l,r,b,b+frame,.349,.47);
  box('wood',sage,l,l+frame,b,t,.354,.48);
  box('wood',cream,r-frame,r,b,t,.354,.48);
  box('wood',putty,l+frame,r-frame,t-frame,t,.35,.48);
  const il=l+frame,ir=r-frame,ib=b+frame,it=t-frame;
  face('glass',0xb1bdbc,[[il,ib,depth],[il,it,depth],[ir,it,depth],[ir,ib,depth]]);
  if(!service) box('wood',cream,c-.029,c+.029,ib,it,.365,.461);
  const cols=service?2:4;
  for(let i=1;i<cols;i++) {
    if(!service && i===2)continue;
    const u=il+(ir-il)*i/cols;
    box('wood',sage,u-.013,u+.013,ib,it,.383,.446);
  }
  const transom=upper?b+.49*h:service?b+.56*h:b+.68*h;
  box('wood',cream,il,ir,transom-.036,transom+.038,.345,.459);
  for(const fraction of upper?[.25,.75]:service?[.28,.78]:[.14,.28,.42,.55,.84]) {
    const y=b+fraction*h;
    box('wood',putty,il,ir,y-.014,y+.014,.381,.447);
  }
  if(!upper && !service && index>4) {
    // The three south-side windows have pale roller blinds pulled to unequal levels.
    const hem=[.40,.36,.34][index-5] ?? .39, y=b+h*hem;
    for(const [side0,side1] of [[il+.02,c-.028],[c+.028,ir-.02]]) {
      face('interior',index%2?0xcac6b9:0xbcbcac,
        [[side0,y,.487],[side0,it-.005,.487],[side1,it-.005,.487],[side1,y,.487]]);
      box('metal',0x98968c,side0,side1,y-.015,y+.012,.47,.50);
    }
  } else if(upper && index%3===0) {
    const hem=t-h*(index===3?.27:.17);
    box('interior',0xbab8a7,il+.01,c-.04,hem,it-.03,.50,.53);
  }
  if(!upper && !service && [1,2,3,5,7].includes(index)) {
    // Slim window-mounted air conditioners appear in both street photographs.
    const x = index%2?l+w*.30:r-w*.28, hw=Math.min(.31,w*.21);
    box('metal',0xb5b3a7,x-hw,x+hw,b+.03,b+.39,.21,.61);
    for(let j=0;j<5;j++)
      box('metal',0x626960,x-hw*.78,x+hw*.78,b+.09+j*.049,b+.11+j*.049,.197,.217);
  }
}

function entrance(kit,o) {
  const {box,face}=kit,{left:l,right:r,bottom:b,top:t,index}=o;
  const c=(l+r)/2,w=r-l,h=t-b,central=o.kind==='centerEntrance';
  const south=!central&&index>4;
  const metal=central?paleIron:0xa29c89, d=.458;
  const frame=(color,x0,x1,y0,y1,d0,d1)=>box('metal',color,x0,x1,y0,y1,d0,d1);
  const plane=(mat,col,x0,x1,y0,y1,depth)=>face(mat,col,[[x0,y0,depth],[x0,y1,depth],[x1,y1,depth],[x1,y0,depth]]);
  const bar=b+h*(central?.72:.69), upperRail=b+h*(central?.63:.59);
  const il=l+.09,ir=r-.09;
  frame(metal,l,il,b,t,.34,.53);
  frame(metal,ir,r,b,t,.34,.53);
  frame(metal,l,r,t-.09,t,.345,.51);
  frame(metal,l-.035,r+.035,upperRail-.075,upperRail+.065,.322,.52);
  frame(0x868372,il,ir,bar-.035,bar+.035,.334,.49);
  plane('glass',0x879593,il,ir,bar+.04,t-.08,d);
  screenDoor(kit,il+.02,ir-.02,bar+.04,t-.08,d-.028,0xada99a,.142);
  plane('interior',0x625e50,il,ir,bar+.04,t-.08,1.73);
  plane('stone',0xb4ae99,il,ir,upperRail+.04,bar-.03,.42);
  const doorHi=upperRail-.08;
  if(south) {
    // The original south door is now a light shutter/infill aperture with a stone kick.
    plane('stone',0xb9b5a2,il,ir,b,doorHi,.453);
    const sill=b+.23*h;
    plane('glass',0xb2c2bb,il+.09,ir-.09,sill,doorHi-.17,.425);
    plane('interior',0xd1d2bf,il+.09,ir-.09,sill,doorHi-.17,.497);
    for(let k=1;k<14;k++){
      const y=sill+(doorHi-.17-sill)*k/14;
      frame(0xbcbbaa,il+.10,ir-.10,y-.010,y+.010,.482,.507);
    }
    frame(paleIron,c-.027,c+.027,sill,doorHi-.17,.365,.46);
    return;
  }
  const leaves=central?2:1, leaf=(ir-il)/leaves;
  plane('interior',0x9f8a73,l-.4,r+.4,b,t,3.80);
  for(const edge of [l-.24,r+.16]) box('interior',0xa59a83,edge,edge+.08,b,t,.51,3.82);
  box('stone',0xc5ac99,l-.26,r+.25,b-.06,b,.48,3.86);
  if(central) {
    // The central entrance retains the stair hall. The first risers are visible under its iron grille.
    for(let i=0;i<4;i++) box('stone',i%2?0xb29985:0xbaa28c,l-.08,r+.08,b,b+.16*(i+1),2.05+i*.31,2.38+i*.31);
    // Warm light falls along the stair landing and the side return nearest the
    // two doors. Its continuation on the perpendicular wall is visible in oblique views.
    const landing=2.22, lightLo=b+.67, lightHi=upperRail-.16;
    plane('lit',0xc1a37e,l-.15,r+.20,lightLo,lightHi,landing);
    face('lit',0xb69c78,[[r+.20,lightLo,1.23],[r+.20,lightHi,1.23],
      [r+.20,lightHi,landing],[r+.20,lightLo,landing]]);
    box('wood',0x746651,l-.15,r+.20,b+.96,b+1.01,landing-.065,landing+.05);
    for(const x of [l+.16,r-.15]) {
      frame(0x6e6756,x-.06,x+.06,b+1.45,b+1.79,1.37,1.49);
      box('lit',0xe1c095,x-.11,x+.11,b+1.68,b+1.98,1.20,1.40);
      frame(0x8d8069,x-.12,x+.12,b+1.96,b+2.0,1.18,1.41);
    }
  }
  for(let i=0;i<leaves;i++) {
    const x0=il+i*leaf+.02,x1=x0+leaf-.04;
    const low=b+h*.14, high=doorHi-.16, stile=central?.073:.092;
    plane('glass',0xa2afaa,x0+stile,x1-stile,low,high,d);
    frame(metal,x0,x0+stile,b,doorHi,.361,.49);
    frame(metal,x1-stile,x1,b,doorHi,.361,.49);
    frame(metal,x0+stile,x1-stile,b,low,.374,.46);
    frame(central?0xafaf9e:0x786d59,x0+stile+.09,x1-stile-.09,b+.075,low-.06,.369,.38);
    frame(metal,x0+stile,x1-stile,high,doorHi,.362,.49);
    if(central) screenDoor(kit,x0+stile,x1-stile,low,high,.401,0xbab8a9,.118);
    else plane('interior',0x605647,x0+stile,x1-stile,low,high,1.79);
    const handle=i===1?x0+.12:x1-.12;
    frame(iron,handle-.021,handle+.021,b+.95,b+1.20,.29,.37);
  }
}

/** Insert a measured window or portal after the surrounding wall has been opened.
 * Heights are absolute world heights and depths are metres inward from the street wall.
 */
export function addAgricultureOpening(kit, opening) {
  if(opening.kind==='entrance'||opening.kind==='centerEntrance') entrance(kit,opening);
  else sash(kit,opening);
}
