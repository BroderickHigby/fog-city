import * as T from 'three';
import { roleAnisotropy } from '../look/texture-roles.mjs';

// The Port describes cement stucco scored to resemble masonry. Use the existing
// one-metre white plaster scan, with its rain marks upright on jambs and walls.
// The Marina kit derives the three maps from Rob Tuytel's CC0 white_plaster_02
// scan (https://polyhaven.com/a/white_plaster_02). They keep the kit's physical scale.
function plasterGeometry(builder) {
  const geo = builder.geometry();
  const {position, normal} = geo.attributes;
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const nx = normal.getX(i), nz = normal.getZ(i);
    const horizontal = Math.hypot(nx, nz);
    if (horizontal < 0.01) {
      uv.set([x, z], i * 2);
    } else {
      uv.set([(x * nz - z * nx) / horizontal, y], i * 2);
    }
  }
  geo.setAttribute('uv', new T.BufferAttribute(uv, 2));
  return geo;
}

function plasterMaterial(disposables) {
  const material = new T.MeshStandardMaterial({
    name: 'Pier 1 scored stucco', vertexColors: true, roughness: 1, side: T.DoubleSide,
  });
  if (typeof document === 'undefined' || !document.createElementNS) return material;
  const loader = new T.TextureLoader();
  const map = url => {
    const texture = loader.load(url.href);
    texture.wrapS = texture.wrapT = T.RepeatWrapping;
    texture.anisotropy = roleAnisotropy('facade',8);
    disposables.push(texture);
    return texture;
  };
  material.map = map(new URL('../marina-houses/textures/plaster-ornament_albedo.webp', import.meta.url));
  material.map.colorSpace = T.SRGBColorSpace;
  material.normalMap = map(new URL('../marina-houses/textures/plaster-ornament_normal.webp', import.meta.url));
  material.normalScale.set(.55, .55);
  material.roughnessMap = map(new URL('../marina-houses/textures/plaster-ornament_orm.webp', import.meta.url));
  return material;
}

export function installPierOneWingFinishes(zone, {stucco, glass}, disposables, shadows) {
  if (!stucco.triangles) return;
  const glassGeometry=glass.geometry();
  const tint=glassGeometry.getAttribute('color');
  // Three uses a fourth vertex-color component as physical surface opacity.
  const rgba=new Float32Array(4*tint.count);
  for (let i=0;i<tint.count;i++)
    rgba.set([tint.getX(i),tint.getY(i),tint.getZ(i),glass.pierAlpha[i]],4*i);
  glassGeometry.setAttribute('color',new T.BufferAttribute(rgba,4));
  const glazing = new T.MeshStandardMaterial({
    name: 'Pier 1 sash glass', vertexColors: true, transparent: true,
    opacity: 1, roughness: .11, metalness: .18, envMapIntensity: .84,
    side: T.DoubleSide, forceSinglePass: true, depthWrite: false,
  });
  for (const [geometry, material, casts] of [
    [plasterGeometry(stucco), plasterMaterial(disposables), shadows],
    [glassGeometry, glazing, false],
  ]) {
    geometry.computeBoundingBox();
    const mesh = new T.Mesh(geometry, material);
    mesh.name = material.name;
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    // Past this distance the whole two-bay facade is about fifteen pixels wide.
    // Its punched solid wall, room recesses and cornice still draw with the pier.
    mesh.userData.detailDistance = 800;
    zone.group.add(mesh);
    zone.meshes.push(mesh);
    disposables.push(geometry, material);
  }
}
