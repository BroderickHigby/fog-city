// Local-space reconstructions of the twelve western Big Art Loop installations.
// Sizes other than Naga's published 100 × 25 ft are estimated from the organizer's views.
const pi = Math.PI, turn = 2 * pi;
const add = (p, q) => p.map((x, i) => x + q[i]);
const times = (p, k) => p.map(x => x * k);
const mix = (p, q, t) => p.map((x, i) => x + (q[i] - x) * t);

function hoop(s, center, radius, thickness, color, rotation = [0, 0, 0], scale = [1, 1, 1]) {
  const g = new s.T.TorusGeometry(radius, thickness, s.detail ? 7 : 4, s.detail ? 34 : 18);
  s.add(g, color, center, rotation, scale);
}

function silhouette(s, ring, depth, center, color, holes = []) {
  const outline = points => new s.T.Shape(points.map(([x,y]) => new s.T.Vector2(x,y)));
  const shape = outline(ring);
  shape.holes = holes.map(outline);
  const g = new s.T.ExtrudeGeometry(shape, {depth, bevelEnabled:false, curveSegments:6});
  s.add(g, color, add(center, [0, 0, -depth / 2]));
}

function crows(s) {
  function crow(x, z, dir, lean) {
    const P = (a,b,c) => [x + a*dir,b,z+c];
    const charcoal = 0x24262b;
    s.ellipsoid(P(0,1.40,0), [1.05,.48,.49], charcoal, [0,0,dir*lean]);
    s.ellipsoid(P(.78,1.81,0), [.45,.42,.38], 0x24252b);
    s.ellipsoid(P(.48,1.71,0), [.57,.46,.39], 0x292b2e, [0,0,dir*.32]);
    s.rod(P(.98,1.85,0),P(1.64,1.70,0),.235,0x363639,.015);
    s.rod(P(-.53,1.38,0),P(-1.76,.67,0),.37,charcoal,.12);
    for (const side of [-1,1]) {
      s.ellipsoid(P(-.22,1.47,side*.35), [.94,.28,.18],0x303236,[0,0,dir*.22]);
      s.ellipsoid(P(.99,1.91,side*.33), [.05,.05,.035],0x111214);
      const ankle=P(-.13,.33,side*.23);
      s.rod(P(.02,1.05,side*.24),ankle,.064,0x25272a,.05);
      s.rod(ankle,P(.20,.095,side*.23),.046,0x25272a,.037);
      for(let toe=-1;toe<=1;toe++) s.rod(P(.20,.095,side*.23),P(.58,.055,side*.23+toe*.18),.033,0x232429,.010);
      if(s.detail) for(let j=0;j<7;j++) {
        const d=j*.063;
        s.rod(P(.22-d,1.70-d*.18,side*.49),P(-1.15+d*.45,1.14-d*.55,side*(.44-d*.47)),.045, j%2?0x393a3e:0x45474a,.014);
      }
    }
  }
  crow(-2.5,.25,1,.21);
  crow(2.4,-.58,-1,.50);
}

function tires(s) {
  const gold=0xddac4e, rubber=0x302c26;
  const groups=[[-3.5,0],[-1.8,0],[0,0],[2.45,-2.15],[4.20,-2.15],[5.95,-2.15]];
  for(const [x,z] of groups) {
    s.box([x,.29,z],[1.42,.58,.82],0x575452);
    s.box([x,.64,z],[1.00,.18,.66],0x918b80);
    hoop(s,[x,1.45,z],.605,.190,rubber,[0,0,0],[1,1,1.23]);
    for(const side of [-1,1]) {
      hoop(s,[x,1.45,z+side*.17],.595,.026,gold);
      if(s.detail) for(let i=0;i<11;i++) {
        const a=i*turn/11;
        const at=[x+.612*Math.cos(a),1.45+.612*Math.sin(a),z+side*.20];
        s.add(new s.T.RingGeometry(.072,.093,9),i%3?gold:0xdfd4ac,at,[0,side<0?pi:0,0]);
        s.panel([[-.054,-.012,0],[.052,-.012,0],[.052,.012,0],[-.054,.012,0]].map(p=>add(at,p)),gold);
      }
    }
  }
}

function jax(s) {
  const pieces=[[-5.2,1.6,.3],[-4.1,-1.4,1.5],[-2.25,.67,-.8],[-.6,-1.36,2.1],[.6,.48,.2],[2.5,-1.7,.65],[3.9,1.52,2.65],[5.85,-.05,-1.2]];
  const diagonal=Math.sqrt(2/3), lift=Math.sqrt(1/3);
  for(const [x,z,angle] of pieces) {
    const center=[x,.78,z];
    s.add(new s.T.SphereGeometry(.22,s.detail?14:8,s.detail?8:5),0xb8bbb7,center);
    for(let axis=0;axis<3;axis++)for(const sign of [-1,1]) {
      const a=angle+turn*axis/3;
      const delta=times([diagonal*Math.cos(a),lift,diagonal*Math.sin(a)],sign*1.00);
      const end=add(center,delta), tipped=axis===2;
      s.rod(center,end,.135,axis%2?0xb6b9b5:0xd0d0c8,tipped?.022:.082);
      if(!tipped) s.add(new s.T.SphereGeometry(.20,s.detail?14:8,s.detail?8:5),0xd1d2ca,end);
    }
  }
}

// The photographs show the visitor forming the missing I between the other wooden letters.
const GLYPHS={
  S:[[.94,1],[.12,1],[0,.85],[0,.51],[.20,.41],[.70,.41],[.73,.22],[.08,.22],[.08,0],[.82,0],[.98,.15],[.98,.49],[.79,.62],[.28,.62],[.25,.78],[.94,.78]],
  M:[[0,0],[.22,0],[.22,.58],[.47,.22],[.55,.22],[.79,.58],[.79,0],[1.02,0],[1.02,1],[.79,1],[.51,.58],[.24,1],[0,1]],
  L:[[0,0],[.90,0],[.90,.23],[.25,.23],[.25,1],[0,1]],
  E:[[0,0],[.96,0],[.96,.21],[.25,.21],[.25,.40],[.79,.40],[.79,.61],[.25,.61],[.25,.78],[.96,.78],[.96,1],[0,1]],
  K:[[0,0],[.25,0],[.25,.39],[.65,0],[.99,0],[.47,.53],[.93,1],[.61,1],[.25,.61],[.25,1],[0,1]],
  N:[[0,0],[.25,0],[.25,.60],[.71,0],[.99,0],[.99,1],[.74,1],[.74,.40],[.27,1],[0,1]],
  D:[[0,0],[.57,0],[.82,.10],[.97,.30],[1,.53],[.95,.75],[.80,.90],[.56,1],[0,1]],
};
const D_HOLE=[[.24,.22],[.51,.22],[.67,.30],[.74,.52],[.69,.69],[.53,.78],[.24,.78]];

function intervalsAt(rings,y) {
  const crossings=[];
  for(const points of rings)for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];
    if ((a[1]>y)!==(b[1]>y)) crossings.push(a[0]+(y-a[1])*(b[0]-a[0])/(b[1]-a[1]));
  }
  return crossings.sort((a,b)=>a-b);
}

function word(s, chars) {
  const w=1.14,h=1.71, gap=.12, span=chars.length*(w+gap), base=.20;
  s.box([0,.10,0],[span+.22,.20,1.06],0x825733);
  const wood=[0xf0b538,0xd88e30,0xdfa138,0xc78035,0xeaa346,0xbb6236];
  [...chars].forEach((c,index)=>{
    if(c===' ')return;
    const x=-span/2+(w+gap)*index, holes=c==='D'?[D_HOLE]:[];
    const rings=[GLYPHS[c],...holes], scaled=(ring)=>ring.map(([a,b])=>[a*w,b*h]);
    silhouette(s,scaled(GLYPHS[c]),.27,[x,base,0],wood[index%wood.length],holes.map(scaled));
    if(!s.detail)return;
    const ys=[...new Set([0,1,...rings.flat().map(p=>p[1]),...Array.from({length:13},(_,i)=>i/12)])].sort((a,b)=>a-b);
    for(let j=1;j<ys.length;j++){
      const y0=ys[j-1],y1=ys[j],lo=intervalsAt(rings,y0+.00001),hi=intervalsAt(rings,y1-.00001);
      if(lo.length!==hi.length)continue;
      const shade=wood[(Math.floor((y0+y1)*6)+index)%wood.length];
      for(let i=0;i<lo.length;i+=2)for(const side of [-1,1]){
        const z=side*.137,points=[[x+w*lo[i],base+h*y0,z],[x+w*lo[i+1],base+h*y0,z],[x+w*hi[i+1],base+h*y1,z],[x+w*hi[i],base+h*y1,z]];
        s.panel(side===1?points:points.reverse(),shade);
      }
    }
  });
}

function marineLayer(s) {
  const low=[[-.55,.18,-.42],[.39,.09,-.69],[.73,.09,.32],[-.25,.12,.73]];
  const mid=[[-.91,1.75,-.73],[.83,1.33,-.61],[1.1,2.14,.35],[-.42,1.83,.93]];
  const high=[[-.53,3.18,-.19],[.21,3.39,-.38],[.64,2.96,.45],[-.22,2.70,.62]];
  const copper=[0xa64c29,0x8c3b21,0xbb6035,0x77311d,0x9e4825,0x7c381f];
  for(const [bottom,top] of [[low,mid],[mid,high]]){
    for(let i=0;i<4;i++){
      const j=(i+1)%4,rows=s.detail?7:2,cols=s.detail?9:4;
      const point=(u,v)=>mix(mix(bottom[i],bottom[j],u),mix(top[i],top[j],u),v);
      for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
        if(row%2===1&&(col+row)%5===0)continue;
        const u=col/cols,du=1/cols,v=row/rows,dv=1/rows;
        s.panel([point(u,v),point(u,v+dv),point(u+du,v+dv),point(u+du,v)],copper[(i+Math.floor((row*cols+col)*.007)+((row*37+col*53)%31===7?1:0))%copper.length]);
      }
    }
  }
  s.panel(high,0x8d4327);
}

// A curved, tapered limb or neck. Rings follow the local tangent and retain the
// authored widths, including narrow tips. Palette callbacks can mark scales or suckers.
function skin(s, points, radii, palette, resolution, sides) {
  const T=s.T, curve=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)));
  const rings=[];
  for(let i=0;i<=resolution;i++){
    const t=i/resolution, center=curve.getPoint(t), tangent=curve.getTangent(t);
    const ref=Math.abs(tangent.y)>.98?new T.Vector3(0,0,1):new T.Vector3(0,1,0);
    const across=new T.Vector3().crossVectors(tangent,ref).normalize(), up=new T.Vector3().crossVectors(across,tangent);
    const index=Math.min(radii.length-2,Math.floor(t*(radii.length-1)));
    const r=radii[index]+(radii[index+1]-radii[index])*(t*(radii.length-1)-index);
    rings.push(Array.from({length:sides},(_,j)=>center.clone().addScaledVector(across,Math.cos(turn*j/sides)*r)
      .addScaledVector(up,Math.sin(turn*j/sides)*r).toArray()));
  }
  for(let i=0;i<resolution;i++)for(let j=0;j<sides;j++){
    const n=(j+1)%sides;
    s.panel([rings[i][j],rings[i][n],rings[i+1][n],rings[i+1][j]],palette(i,j,sides,resolution));
  }
  s.panel(rings[0].slice().reverse(),palette(0,0,sides,resolution));
  s.panel(rings.at(-1),palette(resolution-1,0,sides,resolution));
}

function naga(s) {
  const green=0x75b5aa, teal=0x5b9a95, pale=0xbdd7c0;
  const neck=[[8.8,.12,0],[9.4,1.55,-.11],[9.3,3.15,-.22],[9.65,4.75,-.1],[10.49,5.80,.04],[11.35,6.08,.04]];
  skin(s,neck,[1.01,1.02,.89,.66,.54,.47],(i,j,n)=>j<n/2?(i%3?0xc4d4be:0xb0c4b0):(i%4===0?teal:green),s.detail?35:16,s.detail?16:10);
  s.ellipsoid([11.48,6.13,.05],[1.01,.57,.58],green,[0,0,-.13]);
  s.ellipsoid([12.18,5.92,.08],[.78,.38,.45],green,[0,0,-.14]);
  s.ellipsoid([12.11,5.72,.07],[.73,.15,.38],0x456966,[0,0,-.06]);
  for(const side of [-1,1]){
    s.ellipsoid([11.72,6.24,.05+side*.48],[.18,.12,.075],0x263636);
    s.ellipsoid([12.59,6.02,.05+side*.29],[.09,.055,.047],0x243b38);
    const ear=[[11.22,6.43,.05+side*.28],[10.01,7.55,.05+side*.89],[10.33,6.63,.05+side*.83],[10.71,6.32,.05+side*.66],[10.44,6.03,.05+side*.8],[11.25,6.12,.05+side*.47]];
    s.panel(ear,pale);
    if(s.detail) for(const n of [1,2,3,4])s.rod(ear[0],ear[n],.030,teal,.012);
  }
  for(const [off,height] of [[0,.52],[-.45,.70],[-.91,.58]])s.rod([11.35+off,6.44,.05],[11.20+off,6.44+height,.04],.17,pale,.006);
  const colors=[0x89bbb0,0x97c8ba,0x639f99,0x85b9b0];
  for(const [x,z,height,len] of [[5.3,-.67,2.0,3.1],[-.5,.64,1.75,3.8],[-7.1,-.06,1.47,3.3],[-12.9,.45,.91,2.35]]){
    const pts=[[x-len/2,-.05,z],[x-len*.34,height*.60,z-.20],[x,height,z],[x+len*.32,height*.69,z+.20],[x+len/2,-.08,z]];
    skin(s,pts,[.49,.67,.79,.68,.38],(i,j)=>colors[(i*7+j*3)%colors.length],s.detail?20:8,s.detail?14:8);
    for(let i=-1;i<=1;i++)s.rod([x+i*.48,height+.57-.18*Math.abs(i),z],[x+i*.48-.2,height+1.04-.22*Math.abs(i),z],.145,pale,.012);
  }
}

function rockSpinner(s) {
  s.box([0,.075,0],[3.6,.15,3.1],0xb5aa95);
  s.rod([0,.12,0],[0,.57,0],.27,0x444541);
  const levels=[[.34,.49,.05,0],[.78,.94,.06,-.1],[1.75,1.06,-.06,.10],[2.77,.85,-.18,.11],[3.57,.47,-.08,.02],[3.78,.18,-.20,0]];
  const count=s.detail?27:8, colors=[0xb1aaa0,0xaca79e,0xbfb7a9,0xaaa59e,0x999388,0xb3ab9d,0x96938b];
  if(s.detail){
    const original=levels.splice(0);
    for(let i=1;i<original.length;i++){
      for(let j=0;j<4;j++) levels.push(mix(original[i-1],original[i],j/4));
    }
    levels.push(original.at(-1));
  }
  const rings=levels.map(([y,r,dx,dz],i)=>Array.from({length:count},(_,j)=>{
    const a=turn*(j+.2*Math.sin(i+j))/count, k=r*(.98+.121*Math.sin(3.43*j+5.83*i));
    return [dx+k*Math.cos(a),y+.089*Math.sin(3.78*j+2.35*i),dz+k*.75*Math.sin(a)];
  }));
  for(let i=1;i<rings.length;i++)for(let j=0;j<count;j++){
    const next=(j+1)%count;
    s.panel([rings[i-1][j],rings[i][j],rings[i][next]],colors[(i*2+j*3)%colors.length]);
    s.panel([rings[i-1][j],rings[i][next],rings[i-1][next]],colors[(i+j*3+2)%colors.length]);
  }
  s.panel(rings.at(-1),colors[1]);
}

function seed(s) {
  // The closed brass half holds a mirrored sphere. The other half is an open rib cage.
  const bronze=0xa1562c, edge=0xc0793c, r=1.39, y=1.49;
  for(const x of [-.56,.60])hoop(s,[x,y,0],r,.092,edge,[0,pi/2,0]);
  for(let i=0;i<10;i++){
    const a=turn*i/10, pts=Array.from({length:6},(_,j)=>{
      const t=j*pi/10;
      return [-.56-1.1*Math.sin(t), y+r*Math.cos(t)*Math.cos(a), r*Math.cos(t)*Math.sin(a)];
    });
    s.tube(pts,.045,bronze);
    const b=turn*(i+1)/10;
    const other=Array.from({length:6},(_,j)=>{
      const t=j*pi/10;
      return [.60+1.04*Math.sin(t), y+r*Math.cos(t)*Math.cos(a), r*Math.cos(t)*Math.sin(a)];
    });
    for(let j=0;j<5;j++){
      const point=t=>[.60+1.04*Math.sin(t),y+r*Math.cos(t)*Math.cos(b),r*Math.cos(t)*Math.sin(b)];
      s.panel([other[j],other[j+1],point((j+1)*pi/10),point(j*pi/10)], i%3?bronze:edge);
    }
    s.tube(other,.030,edge);
    if(s.detail)s.tube([[.59,y+.63*Math.cos(a),.63*Math.sin(a)],[.60,y+.97*Math.cos(a+.20),.97*Math.sin(a+.20)],[.60,y+r*Math.cos(a),r*Math.sin(a)]],.025,0xbd944b);
  }
  if(s.detail)for(const size of [.46,.79,1.08])hoop(s,[.58,y,0],size,.027,0xcca157,[0,pi/2,0]);
  s.ellipsoid([.69,y,0],[.34,.36,.36],0xc0bdac);
  s.box([0,.55,0],[1.42,.15,1.09],0x855c41);
  for(const z of [-.4,.4])s.box([0,.27,z],[.58,.51,.15],0x713a20);
}

function axisMundi(s) {
  // A truncated octahedron has six square faces and eight hexagons. Build each cell from
  // those actual face outlines, leaving the characteristic patterned openings visible.
  const nodes=[];
  for(let a=0;a<3;a++)for(let b=0;b<3;b++){
    if(a===b)continue;
    for(const i of [-1,1])for(const j of [-1,1]){const v=[0,0,0];v[a]=i;v[b]=2*j;nodes.push(v);}
  }
  const faceNormals=[];
  for(const i of [-1,1])for(const j of [-1,1])for(const k of [-1,1])faceNormals.push([[i,j,k],3]);
  for(let a=0;a<3;a++)for(const sign of [-1,1]){const v=[0,0,0];v[a]=sign;faceNormals.push([v,2]);}
  const centers=[[0,.76,0],[.59,1.83,.6],[-.60,1.83,-.60],[-1.18,2.94,-.04],[0,2.94,1.16],[-.61,4.07,.6],[.57,4.07,-.60],[0,5.19,-.02]];
  for(const [ci,center] of centers.entries()){
    for(const [normal,d] of faceNormals){
      const n=new s.T.Vector3(...normal).normalize(),u=n.clone().cross(new s.T.Vector3(0,Math.abs(n.y)<.9?1:0,Math.abs(n.y)<.9?0:1)).normalize(),v=n.clone().cross(u);
      const pts=nodes.filter(p=>p.reduce((k,x,i)=>k+x*normal[i],0)===d).map(p=>new s.T.Vector3(...p));
      const face=pts.reduce((sum,p)=>sum.add(p),new s.T.Vector3()).multiplyScalar(1/pts.length);
      pts.sort((a,b)=>Math.atan2(a.clone().sub(face).dot(v),a.clone().sub(face).dot(u))-Math.atan2(b.clone().sub(face).dot(v),b.clone().sub(face).dot(u)));
      const outer=pts.map(p=>add(center,times(p.toArray(),.37))), mid=add(center,times(face.toArray(),.37));
      const inset=outer.map(p=>mix(mid,p,s.detail?.79:.62));
      for(let i=0;i<outer.length;i++){
        const j=(i+1)%outer.length;
        s.panel([outer[i],outer[j],inset[j],inset[i]],ci%2?0xbe985c:0xc7a663);
        if(s.detail){
          s.panel([inset[i],inset[j],mix(mid,inset[i],.37)],0xa68c62);
          s.panel([mix(mid,inset[i],.37),mix(mid,inset[j],.37),mix(mid,inset[j],.31),mix(mid,inset[i],.31)],0xd3b574);
        }
      }
    }
  }
}

function octavius(s) {
  const orange=[0xcb451b,0xe95517,0xf47624,0xed6520,0xf9852f], cobalt=[0x225084,0x3879a3,0x257baf,0x345a90];
  for(let i=0;i<8;i++){
    const angle=turn*(i+.23)/8, handed=i%2?1:-1;
    const extend=i%3===0?4.15:3.4, curl=i%3===0?1.05:.68;
    const points=[[.53,1.13,0],[1.1,.50,-.12],[1.95,.30,.12],
      [extend-.72,.24,.38],[extend,.27,.82],[extend+.18,.56,1.34],
      [extend-.09,curl+.21,1.55],[extend-.56,curl+.28,1.34],[extend-.62,curl,.99]];
    const arm=points.map(([r,y,t])=>[Math.cos(angle)*r-Math.sin(angle)*t*handed,y,Math.sin(angle)*r+Math.cos(angle)*t*handed]);
    skin(s,arm,[.48,.43,.31,.24,.21,.17,.13,.085,.025],(row,side,count)=>{
      const blue=row>4 && (side/count<.42 || (row*11+side*7)%19<2);
      const swatch=blue?cobalt:orange;
      return swatch[(row*7+side*3+i)%swatch.length];
    },s.detail?24:11,s.detail?12:7);
  }
  // The mantle is laid like curved rows of glass tesserae. Keep the points off
  // the exact poles so the caps and rows have finite face normals.
  const around=s.detail?30:16, rows=s.detail?19:10;
  const p=(j,i)=>{
    const a=turn*j/around,lat=-pi*.493 + pi*.986*i/rows, co=Math.cos(lat);
    return [1.35*co*Math.cos(a),1.72+1.5*Math.sin(lat),-.24-.31*Math.sin(lat)+1.3*co*Math.sin(a)];
  };
  for(let i=0;i<rows;i++)for(let j=0;j<around;j++){
    const c=(i*23+j*37)%61;
    s.panel([p(j,i),p(j,i+1),p(j+1,i+1),p(j+1,i)],c===7?0xffbc57:orange[(j+Math.floor(i/2))%5]);
  }
  for(const side of [-1,1]){
    const c=[side*.86,1.79,.78], yaw=side*.67;
    s.ellipsoid(c,[.42,.40,.29],0xb34820,[0,yaw,0]);
    const lens=add(c,[side*.10,.025,.13]);
    s.ellipsoid(lens,[.32,.19,.13],0x976a38,[0,yaw,0]);
    hoop(s,lens,.275,.04,0xe6aa4b,[0,yaw,0],[1.18,.70,.9]);
    s.ellipsoid(add(lens,[side*.062,0,.12]),[.23,.117,.048],0x2c2624,[0,yaw,0]);
  }
}

function unsafeToSwim(s) {
  const rings=[[.04,-1.86,1.86,.46],[.32,-1.62,1.69,.46],[.76,-1.13,1.48,.42],
    [1.26,-.71,1.28,.37],[1.79,-.45,1.06,.30],[2.31,-.25,.82,.23],
    [2.83,-.13,.56,.16],[3.25,-.05,.32,.09],[3.53,.036,.059,.008]];
  const cols=s.detail?22:5, palette=[0xc3d2d6,0x94b1bc,0xd4d6d0,0xa2a8ab,0x789cae,0xcacece,0xb3aea3,0xe2e1d9,0x9dabb2];
  function point(row,col,side){
    const [y,left,right,depth]=rings[row];
    const inner=col>0&&col<cols,shift=inner?Math.sin(2.2*col+4.2*row)*.19:0;
    const u=(col+shift)/cols, v=inner&&row>0&&row<rings.length-1?Math.sin(3.8*col+5.4*row)*.08:0;
    return [left+(right-left)*u-.60*(y/3.53),y+v,side*depth*Math.sin(pi*u)];
  }
  for(const side of [-1,1])for(let row=0;row<rings.length-1;row++)for(let col=0;col<cols;col++){
    const A=point(row,col,side),B=point(row,col+1,side),C=point(row+1,col+1,side),D=point(row+1,col,side);
    const tiles=(col+row)%2?[[A,B,D],[B,C,D]]:[[A,B,C],[A,C,D]];
    tiles.forEach((t,k)=>s.panel(side===1?t:t.reverse(),palette[(row*47+col*13+k*7+(side+1)*3)%palette.length]));
  }
}

export const PARK_MODELS=Object.freeze({
  'attempted-murder':crows, 'tires-to-totems':tires, 'the-jax':jax,
  smile:s=>word(s,'SM LE'), kind:s=>word(s,'K ND'), 'marine-layer':marineLayer,
  naga, 'rock-spinner':rockSpinner, 'seed-of-self':seed, 'axis-mundi':axisMundi,
  octavius, 'unsafe-to-swim':unsafeToSwim,
});
