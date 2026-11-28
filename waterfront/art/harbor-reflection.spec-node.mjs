import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { createHarborReflection } from './harbor-reflection.js';

test('the harbor mirror waits for the first depth-shadow map and then renders', () => {
  const scene = new T.Scene();
  const reflector = new T.Mesh(new T.BoxGeometry(), new T.MeshStandardMaterial());
  const sun = new T.DirectionalLight();
  sun.castShadow = true;
  scene.add(reflector, sun);
  const camera = new T.PerspectiveCamera(58, 1.6, 0.1, 1200);
  camera.position.set(-3900, 6, -1230);
  camera.lookAt(-3910, 0, -1350);
  let renders = 0;
  const renderer = {
    shadowMap: { enabled: true, autoUpdate: true },
    xr: { enabled: false },
    getRenderTarget: () => null,
    getClearAlpha: () => 1,
    getClearColor: (out) => out.set(0),
    setRenderTarget() {},
    setClearColor() {},
    clear() {},
    render() {
      renders++;
    },
  };
  const uniforms = {
    uReflectHarbor: { value: 0 },
    uHarborProjection: { value: new T.Matrix4() },
    tHarborMirror: { value: null },
  };
  const water = createHarborReflection(scene, renderer, uniforms, [sun]);
  water.setReflectors([reflector]);
  water.update(camera, 0, 0);
  assert.equal(renders, 0);
  assert.equal(uniforms.uReflectHarbor.value, 0);
  sun.shadow.map = new T.WebGLRenderTarget(1, 1);
  water.update(camera, 0.017, 0);
  assert.equal(renders, 1);
  assert.equal(uniforms.uReflectHarbor.value, 1);
  assert.equal(renderer.shadowMap.autoUpdate, true);
  water.dispose();
  sun.shadow.map.dispose();
});
