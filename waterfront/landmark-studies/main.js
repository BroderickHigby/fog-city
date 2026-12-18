import castroSources from './surfaces/sources.json';
import neighborhoodSources from '../district-landmarks/surfaces/sources.json';
import * as THREE from 'three';
import {createGltfLoader} from '../../src/render/gltf-loader.ts';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';

import { CITY_ASSET_ROOT } from '../asset-root.mjs';
const dataRoot=new URL(CITY_ASSET_ROOT+'landmark-studies/',location.origin);
const el=id=>document.getElementById(id);
const catalog=await (await fetch(new URL('catalog.json',dataRoot))).json();
for(const entry of catalog){
  const option=document.createElement('option');
  option.value=entry.id;option.textContent=entry.name;el('site').append(option);
}
const initial=new URLSearchParams(location.search).get('site');
el('site').value=catalog.some(entry=>entry.id===initial)?initial:'painted-ladies';
const stage=el('stage');
let renderer,controls,camera,current,token=0;
function release(model){
  model?.traverse(object=>{
    if(!object.isMesh)return;
    object.geometry.dispose();
    object.material.map?.dispose();
    object.material.dispose();
  });
}
function link(href,title){
  const anchor=document.createElement('a');
  anchor.href=href;anchor.textContent=title;return anchor;
}
function credit(photo){
  const box=document.createElement('span');
  box.append(link(photo.source,photo.title),document.createTextNode(' · '+photo.author+' · '));
  if(photo.licenseUrl)box.append(link(photo.licenseUrl,photo.license));
  else box.append(photo.license);
  return box;
}
async function display(showMesh){
  const version=++token;
  const entry=catalog.find(s=>s.id===el('site').value);
  const mesh=Boolean(showMesh&&entry.model);
  el('mesh').hidden=!entry.model;
  el('mesh').setAttribute('aria-pressed',String(mesh));el('refs').setAttribute('aria-pressed',String(!mesh));
  stage.hidden=!mesh;el('photos').hidden=mesh;el('source').replaceChildren();
  const uniquePhotos=new Map(neighborhoodSources.filter(row=>row.site===entry.id).map(row=>[row.photo,row]));
  for(const row of uniquePhotos.values()){
    const line=document.createElement('div');
    line.append('Game texture cropped and rectified from ',credit({...row,source:row.photo,title:'source photograph'}));
    el('source').append(line);
  }
  el('game').hidden=!entry.sight;el('game').href='../?sight='+encodeURIComponent(entry.sight||'')+'&weather=clear';
  el('asset').hidden=!mesh;if(mesh)el('asset').href=new URL(entry.id+'/scene.glb',dataRoot);
  controls?.dispose();controls=null;release(current);current=null;resizeFrame=()=>{};
  el('photos').replaceChildren();
  if(!mesh){
    for(const photo of entry.photos){
      const figure=document.createElement('figure'),image=document.createElement('img'),caption=document.createElement('figcaption');
      image.loading='lazy';image.alt=photo.title;image.src=new URL(photo.thumb,dataRoot);
      const full=link(photo.source,'');full.append(image);caption.append(credit(photo));figure.append(full,caption);el('photos').append(figure);
    }
    el('note').textContent=entry.photos.length+' source photographs · '+entry.registered+' COLMAP camera poses · '+entry.points.toLocaleString()+' triangulated points.';
    return;
  }
  el('note').textContent='Loading the '+entry.name+' mesh…';
  try{
    renderer??=new THREE.WebGLRenderer({antialias:true,alpha:true});
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));stage.replaceChildren(renderer.domElement);
    const {scene:model}=await createGltfLoader(renderer).loadAsync(new URL(entry.id+'/scene.glb',dataRoot).href);
    if(version!==token){release(model);return;}
    current=model;
    model.traverse(object=>{
      if(object.isMesh){
        const old=object.material;object.material=new THREE.MeshBasicMaterial({map:old.map});old.dispose();
      }
    });
    const scene=new THREE.Scene();scene.add(model);
    camera=new THREE.PerspectiveCamera(45,1,.001,10000);
    const target=new THREE.Vector3(...entry.model.target);

    const direction=target.clone().normalize();
    controls=new OrbitControls(camera,renderer.domElement);
    controls.target.copy(target);controls.enablePan=false;
    function frame(){
      const width=stage.clientWidth,height=stage.clientHeight;if(!width||!height)return;
      camera.aspect=width/height;
      const [w,h]=entry.model.extent;
      camera.fov=THREE.MathUtils.radToDeg(2*Math.atan(.57*Math.max(h,w/camera.aspect)));
      camera.updateProjectionMatrix();renderer.setSize(width,height,false);renderer.render(scene,camera);
    }
    const distance=entry.model.radius;
    camera.position.copy(target).addScaledVector(direction,-distance);
    controls.update();
    const az=controls.getAzimuthalAngle(),polar=controls.getPolarAngle();
    const [yaw,pitch]=entry.model.orbitRadians ?? [.12,.09];
    controls.minAzimuthAngle=az-yaw;controls.maxAzimuthAngle=az+yaw;
    controls.minPolarAngle=polar-pitch;controls.maxPolarAngle=polar+pitch;
    controls.minDistance=distance*.45;controls.maxDistance=distance*1.5;
    controls.addEventListener('change',frame);
    resizeFrame=frame;frame();
    el('note').textContent=entry.model.subject+' · '+entry.model.triangles.toLocaleString()+' textured triangles. Drag to look around the photographed side.';
    const source=entry.photos.find(p=>p.file===entry.model.anchor);
    if(source)el('source').append(document.createTextNode('Surface photograph · '),credit(source));
    if(entry.id==='castro-theatre'){
      const facade=castroSources.find(s=>s.surface==='castro-portal');
      if(facade)el('source').append(document.createElement('br'),'Game entrance and marquee · ',
        credit({...facade,source:facade.photo,title:'Calibrated facade photograph'}),' · Visible window surround reflected across its center.');
    }
  }catch(error){
    if(version===token)el('note').textContent='Mesh could not be displayed. The source photographs are available above.';
    console.error(error);
  }
}
let resizeFrame=()=>{};
new ResizeObserver(()=>{if(!stage.hidden)resizeFrame();}).observe(stage);
let preferMesh = new URLSearchParams(location.search).get('view') !== 'photos';
function chooseView(mesh) {
  preferMesh = mesh;
  const url = new URL(location.href);
  url.searchParams.set('site', el('site').value);
  if (mesh) url.searchParams.delete('view');
  else url.searchParams.set('view', 'photos');
  history.replaceState(null, '', url);
  display(mesh);
}
el('site').onchange = () => chooseView(preferMesh);
el('mesh').onclick = () => chooseView(true);
el('refs').onclick = () => chooseView(false);
display(preferMesh);
