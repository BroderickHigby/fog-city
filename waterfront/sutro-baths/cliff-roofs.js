// Cut every slope in its own eave frame so slate courses stay horizontal
// around the octagonal towers and the long, rectangular hip roof alike.
import * as T from 'three';
import { axis, SURFACES, surfaceMaterials, UvBuilder } from '../marina-houses/surfaces.js';

const { sizeM, vEave }=SURFACES.roofSlate;
const slate=new T.Color(0x4b5862).toArray();
export function slateRoofs() {
  const roof=new UvBuilder();

  function slope(a,b,c,d) {
    const mid=(p,q)=>p.map((x,i)=>(x+q[i])/2);
    roof.frame={ o:a, u:axis(a,b,sizeM), v:axis(mid(a,b),mid(c,d),sizeM), uv0:[0,vEave] };
    roof.quadFacing(a,b,c,d,slate,[0,1,0]);
  }

  function hip(x,y,z,w,h,d,sides,ratio) {
    const half=Math.PI/sides;
    function ring(i,scale,rise) {
      const a=(2*i-1)*half, r=.5*scale/Math.cos(half);
      return [x+w*r*Math.sin(a),y+rise,z+d*r*Math.cos(a)];
    }
    for(let i=0;i<sides;i++)
      slope(ring(i,1,0),ring(i+1,1,0),ring(i+1,ratio,h),ring(i,ratio,h));
  }

  function finish(house,low) {
    const material=low ? new T.MeshStandardMaterial({vertexColors:true,roughness:.74})
      : surfaceMaterials(['roofSlate']).roofSlate;
    const mesh=new T.Mesh(roof.geometry(),material);
    mesh.name='Cliff House slate';
    mesh.receiveShadow=mesh.castShadow=true;
    house.add(mesh);
    return mesh;
  }
  return {slope,hip,finish};
}
