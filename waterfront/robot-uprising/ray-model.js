// The waterfront film prop, in metres. The origin is the right grip, -Z forward.
// Merge the fixed fittings so the drum, links and jacket vents all draw together.
import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const BORE = .087;
export const TIP = -.816;
export function createRayModel() {
  const frame = [], coils = [];
  const iron = 0x333944, steel = 0x76808b, rubber = 0x161922, rust = 0xda5324, copper = 0xe48940;
  function add(geo, hex, x, y, z, emissive = false) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.translate(x, y, z);
    g.deleteAttribute('uv');
    const color = new T.Color(hex), n = g.attributes.position.count, rgb = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) color.toArray(rgb, i * 3);
    g.setAttribute('color', new T.BufferAttribute(rgb, 3));
    (emissive ? coils : frame).push(g);
  }
  const box = (x,y,z,w,h,d,c,angle = 0) =>
    add(new RoundedBoxGeometry(w,h,d,1,.008).rotateX(angle), c, x,y,z);
  const tube = (z,r,l,c,lit = false) =>
    add(new T.CylinderGeometry(r,r,l,24).rotateX(Math.PI / 2), c, 0,BORE,z,lit);
  const side = (x,y,z,r,l,c) => add(new T.CylinderGeometry(r,r,l,20).rotateZ(Math.PI/2), c,x,y,z);
  // Recoil pad, sloped shoulder stock, trigger grip, receiver and foregrip.
  box(0,.057,.20,.078,.096,.235,iron,.14);
  box(0,.05,.321,.088,.152,.035,rubber,.10);
  box(0,-.018,.009,.048,.149,.067,rubber,.20);
  box(0,.029,-.121,.095,.068,.39,iron);
  box(0,-.027,-.061,.021,.012,.076,steel);
  box(0,-.004,-.099,.018,.054,.014,steel);
  box(0,-.012,-.201,.052,.118,.064,rubber,-.18);
  // Burnt orange pressure vessel, inset gauge, coil cage and twin swept fins.
  tube(.059,.083,.204,rust);
  tube(.158,.086,.022,rubber);
  tube(-.167,.055,.262,iron);
  tube(-.166,.068,.222,0x056beb,true);
  // A bright line along the core is visible through both sides of the cage.
  for (const sign of [-1,1]) {
    add(new T.CylinderGeometry(.005,.005,.218,8).rotateX(Math.PI/2),0x8deaff,.068*sign,BORE,-.166,true);
  }
  for (const z of [-.039,-.292]) {
    tube(z,.092,.033,rubber);
    tube(z-.015,.093,.006,steel);
  }
  for (let i=0;i<10;i++) {
    const z=-.069-i*.0215;
    if(i<2||i>7) tube(z,.077,.008,copper);
    tube(z-.005,.078,.004,i<2||i>7?0xff752b:0x48a0ff,true);
  }
  for (const s of [-1,1]) {
    side(s*.085,BORE,.057,.035,.017,rubber);
    side(s*.095,BORE,.057,.029,.006,steel);
    side(s*.099,BORE,.057,.021,.004,0xe9d8aa);
    box(s*.102,BORE+.006,.057,.004,.025,.004,rubber,.74);
    box(s*.056,.152,-.162,.019,.017,.303,iron);
    box(s*.057,.036,-.162,.015,.019,.316,iron);
    for(const z of [.134,-.024,-.31,-.38]) side(s*.079,BORE,z,.009,.022,steel);
  }
  box(0,.177,-.144,.055,.022,.273,iron);
  for (const z of [-.213,-.104]) {
    const fin = new T.Shape();
    fin.moveTo(-.043,0); fin.lineTo(.044,0); fin.lineTo(.052,.089); fin.quadraticCurveTo(-.008,.055,-.043,0);
    add(new T.ExtrudeGeometry(fin,{depth:.014,bevelThickness:.002,bevelSize:.002,bevelSegments:1,curveSegments:5}).rotateY(-Math.PI/2),steel,.007,.182,z);
  }
  // Transverse ammunition drum and the exposed belt on both sides.
  tube(-.379,.071,.174,iron);
  side(0,-.106,-.37,.14,.121,rubber);
  for (const s of [-1,1]) {
    for (const [x,r,c] of [[.062,.136,steel],[.069,.13,iron],[.073,.106,rubber],[.076,.093,iron],[.079,.045,steel],[.083,.034,rust]])
      side(s*x,-.106,-.37,r,.008,c);
    for(let i=0;i<10;i++) {
      const a=i*Math.PI/5;
      side(s*.074,-.106+.118*Math.cos(a),-.37+.118*Math.sin(a),.006,.007,steel);
    }
  }
  for(let i=0;i<11;i++) {
    const y=.104-.017*i, z=-.342-.006*i;
    add(new T.CylinderGeometry(.008,.008,.061,8).rotateX(Math.PI/2), i%3===0?copper:steel,.083,y,z);
    box(.082,y,z,.021,.014,.019,iron);
  }
  // Perforated shroud, under-barrel brace, muzzle rings and recessed blue emitter.
  tube(-.592,.052,.31,steel);
  tube(-.455,.075,.049,rubber);
  tube(-.483,.059,.014,iron);
  for(let i=0;i<6;i++) for(let j=0;j<8;j++) {
    const a=j*Math.PI/4;
    add(new T.CylinderGeometry(.012,.012,.004,10).rotateZ(-a),rubber,.051*Math.sin(a),BORE+.051*Math.cos(a),-.512-i*.036);
  }
  box(0,.013,-.586,.027,.028,.308,iron);
  tube(-.72,.067,.049,iron);
  tube(-.745,.068,.011,steel);
  tube(-.776,.055,.059,rubber);
  tube(-.801,.054,.015,steel);
  tube(-.81,.045,.009,rubber);
  tube(TIP,.028,.005,0x5edaff,true);
  const shell = new T.Mesh(mergeGeometries(frame),new T.MeshStandardMaterial({vertexColors:true, metalness:.56, roughness:.4}));
  const core = new T.Mesh(mergeGeometries(coils),new T.MeshBasicMaterial({vertexColors:true, toneMapped:false}));
  shell.name='uprising:ray'; core.name='uprising:coil';
  shell.castShadow=true; shell.frustumCulled=core.frustumCulled=false;
  shell.add(core);
  return {
    shell,
    charge(energy) { core.material.color.setScalar(.36 + 2.1 * energy); },
    dispose() { for(const mesh of [shell,core]) { mesh.geometry.dispose(); mesh.material.dispose(); } },
  };
}
