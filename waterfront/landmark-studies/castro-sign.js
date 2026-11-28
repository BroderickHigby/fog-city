import * as THREE from 'three';
import image from './surfaces/castro-blade.webp';
import portalImage from './surfaces/castro-portal.webp';
import marqueeImage from './surfaces/castro-marquee.webp';
import sources from './surfaces/sources.json';

// West face of the theatre footprint on Castro Street, between Market and 18th.
// The sign projects across the sidewalk. Both faces are legible along the street.
function photographedFace(url) {
  const map = new THREE.TextureLoader().load(url);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({map, roughness:0.72});
}

export function addCastroTheatre(scene, ground) {
  const sign = new THREE.Group();
  sign.name = 'Castro Theatre blade';
  sign.position.set(-3641.1, ground(-3641.1, 3718.7) + 7.7, 3718.7);
  sign.rotation.y = 0.073;
  sign.userData.attribution = sources[0];

  const width = 1.7, height = 10.35, depth = 0.41;
  // Normalized outline on the rectified reference. UV origin is the lower left.
  const outline = [[0,0.962],[0.20,0.970],[0.35,1],[0.58,0.995],[0.77,0.977],
    [1,0.962],[1,0.055],[0.78,0.025],[0.49,0],[0.21,0.038],[0,0.055]];
  const shape = new THREE.Shape();
  outline.forEach(([u,v], i) => shape[i ? 'lineTo' : 'moveTo']((u-.5)*width,v*height));
  shape.closePath();
  const metal = new THREE.MeshStandardMaterial({color:0x533735,roughness:0.7});
  const casework = new THREE.ExtrudeGeometry(shape,{depth,bevelEnabled:false});
  casework.translate(0,0,-depth/2);
  sign.add(new THREE.Mesh(casework,metal));
  const face = photographedFace(image);
  const panels = new THREE.ShapeGeometry(shape);
  const positions = panels.attributes.position, uvs = panels.attributes.uv;
  for (let i=0;i<uvs.count;i++) {
    uvs.setXY(i, positions.getX(i)/width+.5, positions.getY(i)/height);
  }
  for (const side of [-1,1]) {
    const panel = new THREE.Mesh(panels,face);
    panel.position.z = side*(depth/2+.009);
    panel.rotation.y = side<0 ? Math.PI : 0;
    sign.add(panel);
  }
  const bracket = new THREE.BoxGeometry(1.06,0.16,0.19);
  for (const y of [2.15,7.8]) {
    const support = new THREE.Mesh(bracket,metal);
    support.position.set(1.34,y,0);
    sign.add(support);
  }
  scene.add(sign);

  const frontage = new THREE.Group();
  frontage.name = 'Castro Theatre entrance';
  frontage.userData.attribution = sources.slice(1);
  frontage.position.set(-3640.02,ground(-3641.1,3718.7),3718.7);
  frontage.rotation.y = -Math.PI/2 + 0.073;
  // The blade hides one jamb in the source. Reflect the visible half around the window axis.
  const plaster = photographedFace(portalImage);
  for (const side of [-1,1]) {
    const jamb = new THREE.PlaneGeometry(2.75,12.7);
    const uv = jamb.attributes.uv;
    for (let i=0;i<uv.count;i++) {
      const u = side>0 ? uv.getX(i) : 1-uv.getX(i);
      uv.setX(i,0.22+u*0.78);
    }
    const panel = new THREE.Mesh(jamb,plaster);
    panel.position.set(side*1.375,13.55,0.09);
    frontage.add(panel);
  }
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(7.4,1.68,2.65),metal);
  canopy.position.set(0,6.40,1.2);
  frontage.add(canopy);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(7.4,1.68),photographedFace(marqueeImage));
  board.position.set(0,6.40,2.54);
  frontage.add(board);
  const sideBoard = new THREE.PlaneGeometry(2.64,1.42);
  const boardUV=sideBoard.attributes.uv;
  for (let i=0;i<boardUV.count;i++) boardUV.setY(i,boardUV.getY(i)*0.56);
  for (const side of [-1,1]) {
    const lightbox = new THREE.Mesh(sideBoard,board.material);
    lightbox.rotation.y=side*Math.PI/2;
    lightbox.position.set(side*3.711,6.37,1.2);
    frontage.add(lightbox);
  }
  const trim = new THREE.MeshStandardMaterial({color:0x71604d,metalness:0.45,roughness:0.46});
  const glazing = new THREE.MeshStandardMaterial({color:0x28302e,metalness:0.3,roughness:0.24});
  const lobby = new THREE.Mesh(new THREE.BoxGeometry(6.6,5.5,0.18),metal);
  lobby.position.set(0,2.75,0.12);frontage.add(lobby);
  const glass = new THREE.PlaneGeometry(1.38,2.36);
  const rail = new THREE.BoxGeometry(1.34,0.065,0.06);
  for (const x of [-2.28,-0.76,0.76,2.28]) {
    const door = new THREE.Mesh(glass,glazing);
    door.position.set(x,1.38,0.224);frontage.add(door);
    const handle = new THREE.Mesh(rail,trim);
    handle.position.set(x,1.07,0.26);frontage.add(handle);
  }
  scene.add(frontage);
}
