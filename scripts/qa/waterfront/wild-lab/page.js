// The wild lab: one animal of waterfront/wild on a plain lawn, without the game (look.mjs drives it).
import * as T from 'three';
import { loadAnimal } from '../../../../waterfront/wild/animal.js';
const urls = import.meta.glob('../../../../waterfront/wild/models/*', { eager: true, query: '?url', import: 'default' });
const url = (f) => Object.entries(urls).find(([k]) => k.endsWith('/' + f))?.[1];

const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight); renderer.toneMapping = T.ACESFilmicToneMapping; renderer.shadowMap.enabled = true;
document.body.append(renderer.domElement);
const scene = new T.Scene(); scene.background = new T.Color('#a9c3d6');
scene.add(new T.HemisphereLight('#cfe3f5', '#6b6248', 1.5));
const sun = new T.DirectionalLight('#fff0d8', 3.2); sun.position.set(18, 26, -14); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 80 }); sun.shadow.normalBias = 0.05; scene.add(sun);
const lawn = new T.Mesh(new T.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: '#66743f', roughness: 1 })); lawn.receiveShadow = true; scene.add(lawn);
const car = new T.Mesh(new T.BoxGeometry(1.9, 1.5, 4.6), new T.MeshStandardMaterial({ color: '#e8b81f', roughness: 0.4 })); car.position.set(0, 0.75, 0); car.castShadow = true; scene.add(car); car.visible = false;
const camera = new T.PerspectiveCamera(40, innerWidth / innerHeight, 0.1, 600);
window.lab = {
  T, scene, car, url, loadAnimal, camera,
  view(eye, at, fov = 40) { camera.fov = fov; camera.updateProjectionMatrix(); camera.position.set(...eye); camera.lookAt(...at); renderer.render(scene, camera); },
  mod: (path) => import(/* @vite-ignore */ path),
};
