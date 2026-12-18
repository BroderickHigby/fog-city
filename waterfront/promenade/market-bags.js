import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

// Metres in the hand frame. Y=0 is the middle of the two straps, which sits
// in the fingers. The long seam hangs fore-and-aft beside the walker's thigh.
function sewnTote(){
  const parts=[];
  function part(geometry,color){
    const g=geometry.index?geometry.toNonIndexed():geometry;
    for(const k of Object.keys(g.attributes))if(!['position','normal'].includes(k))g.deleteAttribute(k);
    const rgb=new T.Color(color),array=new Float32Array(g.attributes.position.count*3);
    for(let i=0;i<array.length;i+=3){array[i]=rgb.r;array[i+1]=rgb.g;array[i+2]=rgb.b;}
    g.setAttribute('color',new T.BufferAttribute(array,3));parts.push(g);
    if(g!==geometry)geometry.dispose();
  }
  // Two panels and inward-folded gussets. A dark inset leaves an open mouth.
  const positions=[];
  const quad=(a,b,c,d)=>positions.push(...a,...b,...c,...a,...c,...d);
  const profile=(x,z,y)=>[[x,y,z],[0,y,z-.018],[-x,y,z],[-x,y,-z],[0,y,-z+.018],[x,y,-z]];
  const hem=profile(.050,.123,-.413),middle=profile(.066,.149,-.31),top=profile(.051,.153,-.124);
  for(const [a,b] of [[hem,middle],[middle,top]])for(let i=0;i<a.length;i++){
    const j=(i+1)%a.length;quad(a[i],a[j],b[j],b[i]);
  }
  const cloth=new T.BufferGeometry();cloth.setAttribute('position',new T.Float32BufferAttribute(positions,3));cloth.computeVertexNormals();
  part(cloth,'#e0d6bc');
  part(new T.BoxGeometry(.091,.012,.268).translate(0,-.151,0),'#554c3e');
  part(new T.BoxGeometry(.10,.008,.242).translate(0,-.412,0),'#c1b389');
  for(const side of [-1,1]){
    const points=[[.050,-.14,-.090],[.044,-.073,-.068],[.012,-.003,-.019],
      [.012,-.003,.019],[.044,-.073,.068],[.050,-.14,.090]].map(([x,y,z])=>new T.Vector3(side*x,y,z));
    const strap=new T.TubeGeometry(new T.CatmullRomCurve3(points),14,.0065,5,false);
    part(strap,'#dfd1b2');
    part(new T.BoxGeometry(.003,.026,.284).translate(side*.064,-.333,0),'#998963');
  }
  const merged=mergeGeometries(parts,false);for(const g of parts)g.dispose();return merged;
}

const COLORS=['#d9b785','#90a68f','#e1c8a5','#b59472','#af9a87'];

export function createMarketBags(group,capacity){
  const geometry=sewnTote(),material=new T.MeshStandardMaterial({vertexColors:true,roughness:.98,side:T.DoubleSide});
  const mesh=new T.InstancedMesh(geometry,material,capacity);
  mesh.name='market canvas totes';mesh.count=0;mesh.visible=false;mesh.frustumCulled=false;
  mesh.castShadow=true;mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);group.add(mesh);
  const pose=new T.Object3D(),hand=new T.Vector3(),rootPos=new T.Vector3(),color=new T.Color();
  const hands=new WeakMap();
  let count=0;
  return {
    begin(){count=0;},
    add(w,root){
      if(!root||count>=capacity)return;
      let grip=hands.get(root);
      if(!grip){
        const side=w.id%2?'L':'R';
        grip=root.getObjectByName('Bip01_'+side+'_Finger21')??root.getObjectByName('Bip01_'+side+'_Finger2');
        if(!grip)return;
        hands.set(root,grip);
      }
      grip.getWorldPosition(hand);root.getWorldPosition(rootPos);
      // Leave the top of the straps at the fingers while the weight of the
      // bag pulls it down. The small outward cant clears the swinging thigh.
      const yaw=-root.rotation.y,across=(hand.x-rootPos.x)*Math.cos(yaw)+(hand.z-rootPos.z)*Math.sin(yaw);
      pose.position.copy(hand);pose.rotation.order='YXZ';
      pose.rotation.set(0,root.rotation.y,Math.sign(across)*.14,'YXZ');
      pose.scale.setScalar(.93+(w.id%5)*.025);pose.updateMatrix();
      mesh.setMatrixAt(count,pose.matrix);mesh.setColorAt(count,color.set(COLORS[w.id%COLORS.length]));count++;
    },
    end(){mesh.count=count;mesh.visible=count>0;mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;},
    get count(){return count;},
    dispose(){mesh.removeFromParent();mesh.dispose();geometry.dispose();material.dispose();},
  };
}
