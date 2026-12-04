import * as T from 'three';
import {Builder} from '../marina-landmarks/geometry.js';
import {createConcreteMaterial} from '../harbor-grade/concrete.js';

// Battery Street divides the hard plaza from the winding walks in the soft park.
// Vertices follow visible paving in the NAIP mosaic, stopping at the curb.
const court=[[-772,-757],[-766,-766],[-753,-765],[-746,-761],[-715,-767],[-713,-748],[-738,-744],[-750,-742],[-753,-734],[-765,-739],[-772,-747]];
const walks=[
  [[-696,-762],[-698,-770],[-696,-775],[-692,-778],[-687,-779],[-681,-779],[-675,-780],[-671,-783],[-669,-787],[-671,-793],[-671,-800],[-675,-808],[-677,-815],[-677,-823]],
  [[-671,-784],[-670,-778],[-668,-772],[-665,-767],[-662,-766],[-655,-766],[-645,-768],[-633,-770],[-625,-771]],
];

export function drawPlaza(scene,ground) {
  const pieces=new Builder(),ink=[1,1,1];
  pieces.drape(court,ground,.052,ink,2);
  const courtVertices=pieces.triangles*3;
  for (const line of walks) {
    const left=[],right=[];
    for(let i=0;i<line.length;i++){
      const [x,z]=line[i],a=line[Math.max(0,i-1)],b=line[Math.min(i+1,line.length-1)];
      const dx=b[0]-a[0],dz=b[1]-a[1],width=1.45/Math.hypot(dx,dz);
      left.push([x-dz*width,z+dx*width]);right.push([x+dz*width,z-dx*width]);
    }
    pieces.drape([...left,...right.reverse()],ground,.055,ink,1.6);
  }
  const g=pieces.geometry(),pos=g.getAttribute('position'),slabs=[],parts=[];
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i)+746,z=pos.getZ(i)+753;
    slabs.push((x+z)*Math.SQRT1_2,(x-z)*Math.SQRT1_2);
    parts.push(i<courtVertices?-3:-2);
  }
  g.setAttribute('slab',new T.Float32BufferAttribute(slabs,2));g.setAttribute('part',new T.Float32BufferAttribute(parts,1));
  const mat=createConcreteMaterial({name:'levis-plaza-pours'}),compile=mat.onBeforeCompile;
  mat.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer);
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',`
      if(vHgPart < -2.5){
        vec2 d=abs(fract(vHgSlab/5.8+.5)-.5)*5.8;
        vec2 aa=max(fwidth(vHgSlab),vec2(.001));
        vec2 strips=1.-smoothstep(vec2(.13)-aa,vec2(.13)+aa,d);
        vec2 p=d.x<d.y?vHgSlab.xy:vHgSlab.yx;
        float unit=floor(p.y/.207);
        float endJoint=abs(fract(p.y/.207+.5)-.5)*.207;
        float bedJoint=abs(fract((p.x+.1035*mod(unit,2.))/.105+.5)-.5)*.105;
        float joint=1.-smoothstep(0.,.009+min(.035,max(aa.x,aa.y)),min(bedJoint,endJoint));
        vec3 brick=mix(vec3(.32,.105,.061)*( .90+.17*hgHash(floor(p*vec2(9.5,4.83)))),vec3(.32,.24,.17),joint);
        diffuseColor.rgb=mix(diffuseColor.rgb,brick,max(strips.x,strips.y));
      }
      #include <emissivemap_fragment>`);
  };
  mat.side=T.DoubleSide;
  const mesh=new T.Mesh(g,mat);mesh.name="Greenwich Plaza courts and paths";mesh.receiveShadow=true;scene.add(mesh);
}
