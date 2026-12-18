// Center field after the 2020 bullpen move. The 2025 city aerial resolves the two warm-up
// lanes, short bleacher banks and garden courtyard in front of the videoboard.
import { rgb } from './geometry.mjs';

const PAD=rgb(0x293e36), CONCRETE=rgb(0xa39989), ALUMINUM=rgb(0xa8aaa2);
const STEEL=rgb(0x344b43), SOIL=rgb(0x66503c), TURF=rgb(0x4d6947), CLAY=rgb(0xaa7959);
const CHALK=rgb(0xdcd9c5), FOLIAGE=rgb(0x526746), SHADE=rgb(0x416753);
const longitudinal=[.083,.9965], cross=[.9965,-.083];

function bleachers(out,y,x,z,north,south) {
  const p=(s,d,h)=>[x+s*longitudinal[0]+d*cross[0],y+h,z+s*longitudinal[1]+d*cross[1]];
  const rows=15, run=1.16;
  // North and south limits change with depth because these two seat banks terminate on diagonals.
  for(let i=0;i<rows;i++) {
    const d=i*run, h=3.26+i*.39;
    const limits=(row)=>[north[0]+north[1]*row/rows,south[0]+south[1]*row/rows];
    const [n,s]=limits(i),[nn,ss]=limits(i+1);
    out.solid.quad(p(n,d,h),p(s,d,h),p(ss,d+run,h),p(nn,d+run,h),CONCRETE);
    out.solid.quad(p(s,d,h),p(n,d,h),p(n,d,h-.39),p(s,d,h-.39),PAD);
    // Two blocks of metal benches flank a continuous access stair.
    const aisle=n+(s-n)*.58;
    for(const [a,b] of [[n+.24,aisle-.55],[aisle+.55,s-.24]]) {
      out.solid.quad(p(a,d+.43,h+.39),p(b,d+.43,h+.39),p(b,d+.85,h+.39),p(a,d+.85,h+.39),ALUMINUM);
      out.solid.quad(p(b,d+.43,h+.39),p(a,d+.43,h+.39),p(a,d+.43,h+.28),p(b,d+.43,h+.28),STEEL);
    }
    for(const [a,b] of [[n,nn],[s,ss]]) {
      const a0=p(a,d,0),a1=p(a,d,h),b1=p(b,d+run,h),b0=p(b,d+run,0);
      out.solid.quad(a0,a1,b1,b0,CONCRETE);
      out.solid.quad(b0,b1,a1,a0,CONCRETE);
    }
  }
  const [n0,s0]=[north[0],south[0]];
  out.solid.quad(p(s0,0,3.26),p(n0,0,3.26),p(n0,0,0),p(s0,0,0),PAD);
  const d=rows*run,h=3.26+(rows-1)*.39,n=n0+north[1],s=s0+south[1];
  const base=p(n,d,0),top=p(n,d,h),top2=p(s,d,h),base2=p(s,d,0);
  out.solid.quad(base,base2,top2,top,STEEL); out.solid.quad(top,top2,base2,base,STEEL);
  out.steel.beam(p(n,d,h+.88),p(s,d,h+.88),.085,STEEL);
  for(let k=n;k<=s;k+=2.8)out.steel.beam(p(k,d,h),p(k,d,h+.88),.075,STEEL);
}

function bullpen(out,y,x,z) {
  const len=22.8, width=6.1;
  const p=(s,d,h)=>[x+s*longitudinal[0]+d*cross[0],y+h,z+s*longitudinal[1]+d*cross[1]];
  const ring=[p(0,0,.03),p(len,0,.03),p(len,width,.03),p(0,width,.03)];
  out.solid.quad(...ring,TURF);
  const heading=Math.atan2(longitudinal[0],-longitudinal[1]);
  for(const lane of [1.65,4.52]) {
    const [mx,,mz]=p(len-2.5,lane,0);
    out.solid.cylinder(mx,mz,1.13,.75,y+.035,y+.21,12,CLAY);
    out.solid.box(mx,mz,heading,.15,.61,y+.211,y+.23,CHALK);
    const [hx,,hz]=p(1.92,lane,0);
    out.solid.box(hx,hz,heading,.44,.43,y+.037,y+.06,CHALK);
  }
  // Padded dividers separate the two bullpen decks from the garden and bleachers.
  for(const s of [0,len]){
    const a=p(s,0,.04),b=p(s,width,.04),c=p(s,width,1.52),d=p(s,0,1.52);
    out.solid.quad(a,b,c,d,PAD);out.solid.quad(d,c,b,a,PAD);
  }
  out.steel.beam(p(0,width,1.22),p(len,width,1.22),.095,STEEL);
  for(let s=0;s<=len;s+=3.2)out.steel.beam(p(s,width,.03),p(s,width,1.22),.075,STEEL);
}

export function buildCenterField(out,y) {
  bullpen(out,y,452.0,1871.2);
  bullpen(out,y,455.3,1903.6);
  bleachers(out,y,460.0,1875.4,[-6.8,-9.9],[0,0]);
  bleachers(out,y,462.2,1903.7,[0,0],[21.4,-4.7]);

  const heading=1.654;
  out.solid.box(482.8,1889.2,heading,1.38,24.1,y+.02,y+7.1,PAD);
  const patio=[[459.7,1877.8],[481.3,1876.1],[483.2,1899.4],[461.7,1901.2]];
  out.solid.floor(patio,y+.065,rgb(0xa69b88));
  // Shallow timber beds massed along the patio edges enclose an open central walking aisle.
  for(const [x,z,l] of [[462.6,1880.9,7.8],[466.4,1880.6,7.8],[472,1882.9,9.2],
    [467.6,1895.8,8.2],[473.4,1895.2,8.2],[479.4,1886.9,12.0]]) {
    out.solid.box(x,z,heading,.94,l,y+.065,y+.58,SOIL,{topColor:FOLIAGE});
    out.solid.box(x,z,heading,.64,l-.3,y+.58,y+.74,SHADE);
  }
  for(const [x,z] of [[462.2,1884.3],[463.1,1888.1],[465.6,1891.7],[478.0,1894.3]]) {
    out.steel.cylinder(x,z,.06,.06,y+.08,y+2.1,6,STEEL);
    out.solid.cylinder(x,z,1.07,.1,y+2.0,y+2.4,8,CHALK);
    out.solid.cylinder(x,z,.55,.55,y+.74,y+.82,8,CONCRETE);
  }
}
