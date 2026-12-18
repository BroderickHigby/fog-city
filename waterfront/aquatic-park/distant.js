import {rgb} from '../marina-landmarks/geometry.js';
import {seatingBanks,standPoint,standTop} from './stands-site.mjs';
import {SHORE, STEPS, WEST_SAND_START, shoreAt} from './site.mjs';

// A single static draw across the bay. Keep the actual building envelopes and
// glazed openings, which are still legible after individual railings and sash disappear.
export function copyMuseumMassing(output, kit, detail) {
  for (const source of new Set([kit.matte, kit.metal, kit.glass, kit.b.apShell, kit.b.apGlass, detail.glass, detail.matte].filter(Boolean))) {
    for (let i = 0; i < source.p.length; i += 9) {
      const p = source.p, c = source.c;
      if (source === detail.matte) {
        const ax=p[i+3]-p[i], ay=p[i+4]-p[i+1], az=p[i+5]-p[i+2];
        const bx=p[i+6]-p[i], by=p[i+7]-p[i+1], bz=p[i+8]-p[i+2];
        if (Math.hypot(ay*bz-az*by, az*bx-ax*bz, ax*by-ay*bx) < .75) continue;
      }
      for (let k=i; k<i+9; k++) {
        output.p.push(p[k]);
        output.c.push(c[k]);
      }
    }
  }
}

export function addDistantShore(output) {
  const up=[0,1,0], paving=rgb(0xc7c1ad), sand=rgb(0xcdb88e), stairs=rgb(0xb1afa3);
  const stepWidth=STEPS.count*STEPS.run, drop=STEPS.count*STEPS.rise;
  // The upper promenade, the steps, the lower promenade at their foot (site.mjs LOWER_WALK) and the sand.
  function section([x,z,y,walk,width]) {
    const lower=shoreAt(x).lower;
    return [[x,y,z+walk], [x,y,z], [x,y-drop,z-stepWidth], [x,y-drop,z-stepWidth-lower], [x,-.14,z-stepWidth-width]];
  }
  for (let i=1;i<SHORE.length;i++) {
    const a=section(SHORE[i-1]), b=section(SHORE[i]);
    output.quadFacing(a[0],b[0],b[1],a[1],paving,up);
    output.quadFacing(a[1],b[1],b[2],a[2],stairs,up);
    if (a[3][2]!==a[2][2] || b[3][2]!==b[2][2]) output.quadFacing(a[2],b[2],b[3],a[3],paving,up);
    if (SHORE[i-1][0]>=WEST_SAND_START) output.quadFacing(a[3],b[3],b[4],a[4],sand,up);
  }

  for (const bank of seatingBanks) {
    const segments = bank.front.length-1;
    const raked = (s,t) => {
      const [x,z] = standPoint(bank,s,t);
      return [x,standTop(bank,1 + (bank.rows-1)*t),z];
    };
    const foot = ([x,,z]) => [x,bank.floor-.25,z];
    for(let i=0;i<segments;i++) {
      const a=raked(i/segments,0), b=raked((i+1)/segments,0);
      const c=raked((i+1)/segments,1), e=raked(i/segments,1);
      output.quadFacing(a,b,c,e,stairs,up);
      output.quadFacing(a,b,foot(b),foot(a),paving,[0,0,-1]);
      output.quadFacing(c,e,foot(e),foot(c),paving,[0,0,1]);
      if(i===0) output.quadFacing(a,e,foot(e),foot(a),paving,[-1,0,0]);
      if(i+1===segments) output.quadFacing(b,c,foot(c),foot(b),paving,[1,0,0]);
    }
  }
}
