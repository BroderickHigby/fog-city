/** The crawl at phase `t`, hips under the surface (y 0). */
export function crawl(t) {
  const roll=.33*Math.sin(t), kick=.10*Math.sin(3*t);
  // A bent elbow clears the water on recovery. The opposite hand pulls
  // beneath the surface while the face rolls toward the recovering arm.
  const p={ground:true,hipY:-.17,pBend:1.36,cTurn:roll,hNod:-.22,hTurn:1.0*Math.max(0,Math.sin(t)),
    footL:[-.11,-.31+kick,.84],footR:[.11,-.31-kick,.84],toeL:Math.PI,toeR:Math.PI,
    kneeL:[0,-1,.4],kneeR:[0,-1,.4]};
  for(const s of [-1,1]) {
    const side=s<0?'L':'R', reach=s*Math.cos(t),lift=s*Math.sin(t);
    p['hand'+side]=[s*(.23+.11*Math.max(0,lift)),-.11+.30*lift,-.55-.56*reach];
    p['elbow'+side]=[s*.45,.15+lift,.16];
  }
  return p;
}
