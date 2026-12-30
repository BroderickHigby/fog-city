import {beachSandTexture} from './sand-detail.js';
// Crissy Field and Marina Green: the photographed open ground (surfaces.json, SOURCES.md) and
// the grass on it.
//
// Each site is one mesh on the city's 10 m ground lattice, 4.5 cm above the drawn city ground,
// textured with its NAIP orthophoto crop. The crop's alpha is the traced outline, so the city
// ground shows only outside it. Where the outlines and the photograph agree that turf grows
// (turf.mjs), the ground shader adds the photographed blade scan at two scales, patchy growth,
// the lighter blade sides seen at grazing angles, and shade between the blades near the cab.
// High frequencies fade by the screen size of a pixel, not by distance, so nothing shimmers.
// Near the cab, blades.js draws the same turf as instanced blades.
import * as T from 'three';
import coastal from './surfaces.json' with { type: 'json' };
import clearance from './turf.json' with { type: 'json' };
import { pointInPolygon } from '../../src/sim/world.ts';
import { fcUniforms } from '../../src/render/materials.ts';
import { turfRaster, turfRasterSteps } from './turf.mjs';
import { PATCH_CELL, PATCH_LIFT, patchTop } from './patch.mjs';
import { phase } from '../air-perf/ready.js';
import { createBladeField } from './blades.js';
import { createParkBlades } from './park-blades.js';
import { patchCoastalGround } from './coastal-shader.mjs';
import detailUrl from './turf-detail.webp?url';
import west from './west.webp?url';
import marina from './marina.webp?url';
import upperPhoto from './fort-mason/upper.webp?url';
import campus from './washington-campus.json' with {type:'json'};
import upperFort from './fort-mason/upper-surfaces.json' with {type:'json'};
import meadow from './fort-mason/great-meadow.webp?url';
import fortMason from './fort-mason/surfaces.json' with { type: 'json' };
import fortMasonClearance from './fort-mason/turf.json' with { type: 'json' };

const surfaces = [...coastal, ...upperFort, ...fortMason, campus];
import {fieldFurniture,fieldPaint} from './washington-field.js';
import campusPhoto from './washington-campus.webp?url';
const photos = { west, marina, 'washington-campus':campusPhoto, 'upper-fort-mason':upperPhoto, 'great-meadow': meadow };
const CELL = PATCH_CELL;

function* groundPatchSteps({ bounds, areas }, height) {
  const [x0, z0, x1, z1] = bounds;
  const left = Math.floor(x0 / CELL) * CELL, top = Math.floor(z0 / CELL) * CELL;
  const nx = Math.ceil((x1 - left) / CELL) + 1, nz = Math.ceil((z1 - top) / CELL) + 1;
  const xyz = [], uv = [], indices = [], turf = [], sand = [];
  const beaches = areas.filter(area=>area.kind==='sand');
  const meadows = areas.filter((area) => area.kind === 'meadow');
  for (let iz = 0; iz < nz; iz++) {
    if (iz % 4 === 3) yield;
    for (let ix = 0; ix < nx; ix++) {
      const x = left + ix * CELL, z = top + iz * CELL;
      sand.push(beaches.some(a=>pointInPolygon(x,z,a.ring)) ? 1 : 0);
      turf.push(meadows.some((a) => pointInPolygon(x, z, a.ring) && !a.holes?.some(h=>pointInPolygon(x,z,h))) ? 1 : 0);
      xyz.push(x, height(x, z) + PATCH_LIFT, z);
      uv.push((x - x0) / (x1 - x0), 1 - (z - z0) / (z1 - z0));
      if (ix + 1 < nx && iz + 1 < nz) {
        // Same diagonal as heightOnField and the San Francisco terrain mesh.
        const a = iz * nx + ix;
        indices.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1);
      }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3));
  g.setAttribute('sandMask', new T.Float32BufferAttribute(sand,1));
  g.setAttribute('turf', new T.Float32BufferAttribute(turf, 1));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** The photograph's RGBA bytes, north row first, for the turf raster. */
function photoPixels(image) {
  const width = image.naturalWidth ?? image.width, height = image.naturalHeight ?? image.height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return { width, height, data: context.getImageData(0, 0, width, height).data };
}

/** Time a lawn's steps may take in one frame: in play, and before it. */
const STEP_MS = 3, MENU_STEP_MS = 40;

export function createCoastalGround(scene, ground, renderer, bikeClearance=[]) {
  const loader = new T.TextureLoader();
  const low = typeof location !== 'undefined' && new URLSearchParams(location.search).get('quality') === 'low';
  const field = createBladeField(scene, { ground, quality: low ? 'low' : 'high', wet: fcUniforms.fcWet });
  // The park lawns share the blade field. Low (phones and tablets) keeps the drawn lawn only.
  const parks = low ? null : createParkBlades(field);
  const anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  let grassTexture;
  function material(texture, turfTexture) {
    const mat = new T.MeshStandardMaterial({
      map: texture, roughness: 1, metalness: 0,
      transparent: true, depthWrite: false, alphaTest: 0.015, polygonOffset: true, polygonOffsetFactor: -1,
    });
    if (!grassTexture) {
      grassTexture = loader.load(detailUrl);
      grassTexture.wrapS = grassTexture.wrapT = T.RepeatWrapping;
      grassTexture.anisotropy = anisotropy;
    }
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, field.uniforms, { blades: { value: grassTexture }, beachGrain:{value:beachSandTexture()}, turfMap: { value: turfTexture } });
      patchCoastalGround(shader);
    };
    mat.customProgramCacheKey = () => 'coastal-ground:v8';
    return mat;
  }
  function turfTextureOf(raster) {
    const texture = new T.DataTexture(raster.density, raster.width, raster.height, T.RedFormat, T.UnsignedByteType);
    texture.unpackAlignment = 1;
    texture.magFilter = T.LinearFilter;
    texture.minFilter = T.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = anisotropy;
    texture.needsUpdate = true;
    return texture;
  }
  // A lawn is made in steps after its photograph has arrived (the whole was 60 ms in one frame).
  const making = [];
  function make() {
    if (!making.length) return;
    const playing = !phase.settling && document.body.classList.contains('playing');
    const ms = playing ? phase.room('lawns', STEP_MS * (phase.stretch ?? 1)) : MENU_STEP_MS;
    if (!(ms > 0)) return;
    const from = performance.now(), end = from + ms;
    do {
      let done = true;
      try { done = making[0].next().done; }
      finally { if (done) making.shift(); }
    } while (making.length && performance.now() < end);
    if (playing) phase.spend(performance.now() - from);
  }
  function* siteSteps(site, texture) {
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = anisotropy;
    try {
      const photo = photoPixels(texture.image);
      yield;
      site.raster = yield* turfRasterSteps(site.spec, { photo, clearance: [...(clearance.sites?.[site.spec.id] ?? fortMasonClearance.sites?.[site.spec.id] ?? []), ...bikeClearance], dunes: !low });
      field.addSite(site.raster);
    } catch (error) {
      console.warn('Coastal grass', site.spec.id, error);
    }
    yield;
    const turf = site.raster ? turfTextureOf(site.raster) : new T.DataTexture(new Uint8Array([0]), 1, 1, T.RedFormat);
    turf.needsUpdate = true;
    if(site.spec.id===campus.id){
      texture.image=fieldPaint(texture.image,site.spec);
      texture.needsUpdate=true;
      yield;
    }
    const mesh = new T.Mesh(yield* groundPatchSteps(site.spec, ground), material(texture, turf));
    mesh.name = 'Coastal ground ' + site.spec.id;
    mesh.receiveShadow = true;
    if(site.spec.id===campus.id)mesh.add(fieldFurniture(ground,site.spec));
    site.mesh = mesh;
    scene.add(mesh);
  }
  const sites = surfaces.map((spec) => ({ spec, mesh: null, loading: false, raster: null }));
  function update(car, eyeY) {
    for (const site of sites) {
      const [x0, z0, x1, z1] = site.spec.bounds;
      const distance = Math.hypot(Math.max(x0 - car.x, 0, car.x - x1), Math.max(z0 - car.z, 0, car.z - z1));
      if (site.mesh) {
        site.mesh.visible = distance < 1150;
        continue;
      }
      if (distance > 1000 || site.loading || !photos[site.spec.id]) continue;
      site.loading = true;
      loader.load(photos[site.spec.id], (texture) => { making.push(siteSteps(site, texture)); }, undefined, (error) => console.warn('Coastal ground', site.spec.id, error));
    }
    make();
    parks?.update(car);
    field.update(car, performance.now() / 1000, eyeY);
  }
  return {
    addPlantedBed(id, ring, height, photo, photoBounds, grass=[.055,.14]) {
      const xs = ring.map(p=>p[0]), zs = ring.map(p=>p[1]);
      const bounds = [Math.floor(Math.min(...xs)),Math.floor(Math.min(...zs)),Math.ceil(Math.max(...xs)),Math.ceil(Math.max(...zs))];
      const width=bounds[2]-bounds[0], depth=bounds[3]-bounds[1];
      const canvas=document.createElement('canvas'); canvas.width=width; canvas.height=depth;
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      if(photoBounds){
        const [x0,z0,x1,z1]=photoBounds,px=photo.width/(x1-x0),pz=photo.height/(z1-z0);
        ctx.drawImage(photo,(bounds[0]-x0)*px,(bounds[1]-z0)*pz,width*px,depth*pz,0,0,width,depth);
      }else{
        const brannan=id==='brannan-lawn';
        ctx.drawImage(photo,brannan ? 664+4*(bounds[0]-500) : 4*(bounds[0]-268),4*(bounds[1]-(brannan ? 1202 : 350)),
          width*4,depth*4,0,0,width,depth);
      }
      const spec={id,bounds,areas:[{kind:'meadow',ring,grass}]};
      const raster=turfRaster(spec,{photo:ctx.getImageData(0,0,width,depth)});
      raster.ground=height;
      field.addSite(raster);
    },
    /** How high it is drawn at a point (also before its photographs are in), or -Infinity where none of it lies. */
    top: patchTop(surfaces, ground),
    update,
    info: () => sites.filter((s) => s.mesh?.visible).map((s) => s.spec.id),
    /** Blade field counters: tufts drawn, chunks cached and built, capacity and radius. */
    grass: () => field.info(),
  };
}
