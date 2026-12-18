// Moored small craft in the two Pier 39 basins. Positions, long axes, beam,
// length and pale hull tints are fitted to the public USDA NAIP orthophoto.
// Class, bow direction and canvas are estimates; some slips were ambiguous.
// https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPImagery/ImageServer
import * as T from 'three';
import { createBoatGeometries, REF } from '../harbor/models.js';
import berths from './berths.json' with { type:'json' };

function berthMaterial() {
  const mat = new T.MeshStandardMaterial({vertexColors:true, roughness:0.54, metalness:0.04});
  mat.name = 'Moored hull, canvas and brightwork';
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aPart;\nattribute vec3 berthHull;\nattribute vec3 berthCanvas;\nattribute float berthFlybridge;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (aPart > 2.5 && berthFlybridge < 0.5) transformed = vec3(0.0, -2.0, 0.0);`)
      .replace('#include <color_vertex>', `#include <color_vertex>
        if (aPart > 0.5 && aPart < 1.5) vColor.rgb *= berthHull;
        if (aPart > 1.5 && aPart < 2.5) vColor.rgb *= berthCanvas;
        if (aPart > 2.5 && position.y > 4.05) vColor.rgb *= berthCanvas;`);
  };
  return mat;
}

/** Adds static, instanced sailboats and cabin cruisers. Three.js selects mesh detail by camera distance. */
export function addBerths(scene, waterY = 0) {
  const group = new T.Group();
  group.name = 'Pier 39 photographed small craft';
  const material = berthMaterial(), models = createBoatGeometries();
  const transform = new T.Object3D(), colour = new T.Color();
  for (const basin of ['east','west']) {
    const boats = berths.filter(b => b.basin === basin);
    const x = boats.reduce((sum,b) => sum+b.x,0)/boats.length;
    const z = boats.reduce((sum,b) => sum+b.z,0)/boats.length;
    const lod = new T.LOD();
    lod.name = 'Pier 39 ' + basin + ' berths';
    lod.position.set(x,waterY,z);
    for (const [detail, distance] of [['near',0],['far',195]]) {
      const level = new T.Group();
      for (const kind of ['sail','motor']) {
        const selected = boats.filter(b => b.kind === kind);
        if (!selected.length) continue;
        const geometry = models[kind][detail].clone();
        const hull = [], canvas = [], flybridge = [];
        const mesh = new T.InstancedMesh(geometry,material,selected.length);
        mesh.name = basin + ' ' + kind + ' ' + detail;
        selected.forEach((b,i) => {
          const size = b.l/REF[kind].length;
          transform.position.set(b.x-x,0,b.z-z);
          transform.rotation.y = -T.MathUtils.degToRad(b.h);
          transform.scale.set(b.b/REF[kind].beam,Math.pow(size,0.92),size);
          transform.updateMatrix();
          mesh.setMatrixAt(i,transform.matrix);
          hull.push(...colour.set('#'+b.hull).toArray());
          canvas.push(...colour.set('#'+b.canvas).toArray());
          // The smaller covered motorboats fit a single cabin.
          flybridge.push(kind === 'motor' && b.l > 10.6 && b.b > 3.7 ? 1 : 0);
        });
        geometry.setAttribute('berthHull',new T.InstancedBufferAttribute(new Float32Array(hull),3));
        geometry.setAttribute('berthCanvas',new T.InstancedBufferAttribute(new Float32Array(canvas),3));
        geometry.setAttribute('berthFlybridge',new T.InstancedBufferAttribute(new Float32Array(flybridge),1));
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        level.add(mesh);
      }
      lod.addLevel(level,distance,0.12);
    }
    lod.addLevel(new T.Group(),1900,0.1);
    group.add(lod);
  }
  for (const kind of Object.values(models)) for (const geometry of Object.values(kind)) geometry.dispose();
  scene.add(group);
  return group;
}
