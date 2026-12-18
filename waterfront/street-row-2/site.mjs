// Street repair row 2: the F line Ferry Building boarding platform (SFMTA stop s7283, "The
// Embarcadero / Ferry Bldg"), in the paved median west of the southbound track. Pure: no three.js.
//
// Frame: the streetcar alignment's reference line (waterfront/streetcar/layout.mjs). "a" is metres
// along the northbound Embarcadero centreline from Mission St, "d" the offset to the right of
// northbound travel, so the median and this platform are negative.
//
// Evidence (SOURCES.md of the build): Wikimedia Commons photographs of the stop from Steuart Tower
// (2009) and from the platform (2010 to 2025), the city's 2025 orthophoto plan of the shelter
// footprint (asset-owner-repairs row 2), and SFMTA stop s7283 in public/tiles/sf/muni.json.
// The real stop has a long segmented canopy with rounded ends, not the Lundberg "wave" shelter
// Muni uses at kerbside stops. The canopy sits on a raised side platform west of the track with
// a railing on the plaza side and ramps at both ends.
import {SPEC,LAYOUT} from '../streetcar/layout.mjs';
import {frameLocal} from '../streetcar/alignment.mjs';

export const SITE=Object.freeze({
  /** Level platform; ramps run down to the trackway beyond each end. */
  a0:158,a1:196,ramp:2.5,
  /** Track-side kerb face (at the trackway slab edge) and back edge. A car body swings to -16.29 entering the crossover. */
  inner:-16.42,outer:-21.0,
  /** Platform top above the trackway slab top. */
  height:.20,
  /** Yellow truncated-dome strip along the kerb (24 in). */
  tactile:.61,
  /** Canopy: 36 m long, a barrel vault with half-dome ends. The track edge stays behind the kerb line,
   *  so no roof hangs over the car path. */
  canopy:Object.freeze({a0:159,a1:195,track:-16.45,back:-20.75,pitch:2.6,joint:.12,
    /** Roof underside height above the platform at both eaves and at the crown (centre line). */
    hEave:3.0,hCrown:4.3,bulge:.10,thick:.16,
    /** One round column on every second segment, on the crown line (photographs r09, r11). */
    column:-18.6,columnRadius:.20}),
  /** SFMTA stop flag at the stop point (s7283 is at a = 162.7). */
  flag:Object.freeze({a:162.6,d:-17.45}),
  benches:Object.freeze([{a:169.5,d:-20.25},{a:178.2,d:-20.25},{a:189.4,d:-20.25}]),
  /** Two medallions on columns (segment indices; both carry a column), as in the photographs. */
  medallions:Object.freeze([2,10]),
});

export const SOURCES=Object.freeze([
  'Stop position: SFMTA Muni Stops via DataSF i28k-bkz6, stop s7283 (public/tiles/sf/muni.json), ODC PDDL 1.0.',
  'Canopy footprint: 2025 City of San Francisco orthophoto plan in the asset-owner-repairs evidence (row 2), not shipped.',
  'Form, materials and fittings: Wikimedia Commons photographs listed in the build SOURCES.md, not shipped.',
]);

const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));

/** 0 off the platform, 1 on the level part, linear along the end ramps. */
export function rampFactor(a){
  const S=SITE;
  if(a<S.a0-S.ramp||a>S.a1+S.ramp)return 0;
  if(a<S.a0)return (a-(S.a0-S.ramp))/S.ramp;
  if(a>S.a1)return ((S.a1+S.ramp)-a)/S.ramp;
  return 1;
}

/**
 * Canopy segment boundaries along a. Nominal pitch, but a joint is snapped to every overhead
 * pole that stands under the roof, and widened there so the pole passes through the joint.
 */
export function canopySegments(poleAs=LAYOUT.poles.at){
  const C=SITE.canopy,n=Math.round((C.a1-C.a0)/C.pitch);
  const edges=Array.from({length:n+1},(_,i)=>C.a0+(C.a1-C.a0)*i/n);
  const gaps=edges.map(()=>C.joint);
  for(const p of poleAs){
    if(p<=C.a0+.5||p>=C.a1-.5)continue;
    let k=1,best=Infinity;
    for(let i=1;i<n;i++){const e=Math.abs(edges[i]-p);if(e<best){best=e;k=i;}}
    edges[k]=p;gaps[k]=.5;
  }
  const segs=[];
  for(let i=0;i<n;i++)segs.push({a0:edges[i]+gaps[i]/2,a1:edges[i+1]-gaps[i+1]/2,first:i===0,last:i===n-1});
  return segs;
}

const vault=t=>{const C=SITE.canopy,u=clamp(Math.abs(t),0,1);return C.hEave+(C.hCrown-C.hEave)*(1-u*u);};

/** Roof underside height above the platform top at lateral offset d (barrel vault, no bulge). */
export function roofProfile(d){
  const C=SITE.canopy,mid=(C.track+C.back)/2,half=(C.track-C.back)/2;
  return vault((d-mid)/half);
}

/** Roof underside height at (a, d): the vault, closing as a half dome beyond each end centre. */
export function roofHeight(a,d){
  const C=SITE.canopy,mid=(C.track+C.back)/2,R=(C.track-C.back)/2;
  const c0=C.a0+R,c1=C.a1-R;
  if(a<c0)return vault(Math.hypot(a-c0,d-mid)/R);
  if(a>c1)return vault(Math.hypot(a-c1,d-mid)/R);
  return vault((d-mid)/R);
}

/** Along-track positions of the canopy columns: the centre of every second segment. */
export function columnAs(segs=canopySegments()){
  return segs.filter((s,i)=>i%2===0).map(s=>(s.a0+s.a1)/2);
}

/** The along-range [a0, a1] a segment covers at offset d; the end segments are rounded in plan. */
export function segmentSpan(seg,d){
  const C=SITE.canopy,R=(C.track-C.back)/2,mid=(C.track+C.back)/2,e=Math.sqrt(Math.max(0,R*R-(d-mid)**2));
  let a0=seg.a0,a1=seg.a1;
  if(seg.first)a0=Math.max(a0,C.a0+R-e);
  if(seg.last)a1=Math.min(a1,C.a1-R+e);
  return [a0,Math.max(a0,a1)];
}

/** Platform height above the road at (x, z) for tyres and feet (0 elsewhere), like the streetcar island. */
export function platformContact(alignment,x,z){
  const S=SITE,am=(S.a0+S.a1)/2,dm=(S.inner+S.outer)/2,p=alignment.frameWorld(am,dm);
  if(Math.abs(x-p.x)>26||Math.abs(z-p.z)>26)return 0;
  const {a,d}=frameLocal(alignment.ref,x,z,am);
  const r=rampFactor(a);
  if(r<=0)return 0;
  const inD=Math.min(S.inner-d,d-S.outer),edge=.12;
  if(inD<-edge)return 0;
  return S.height*r*Math.min(1,(inD+edge)/(2*edge));
}

/** Platform top (world y) at frame position (a, d): the trackway slab top plus the platform rise. */
export function platformTop(alignment,a,d){
  return alignment.railTop(a,d)-(SPEC.railLift-SPEC.slabLift)+SITE.height*rampFactor(a);
}
