// A bare plane in the shipping post-process. Vite resolves the same copy of
// three for both the floor and the compositor.
import * as T from "three";
import { createPost } from "../../waterfront/look/post.js";
import { lookSettings } from "../../waterfront/look/settings.js";

export function darkestRow() {
  const settings = lookSettings("high", { debug: "ao" });
  const renderer = new T.WebGLRenderer();
  const post = createPost(renderer, () => settings);
  const scene = new T.Scene();
  const ground = new T.Mesh(new T.PlaneGeometry(80, 80), new T.MeshBasicMaterial());
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);
  const width = 256, height = 380;
  const camera = new T.PerspectiveCamera(60, width / height, .15, 3000);
  camera.position.y = 1.7;
  const result = new T.WebGLRenderTarget(width, height);
  post.resize(width, height);
  renderer.setRenderTarget(post.picture);
  renderer.render(scene, camera);
  post.finish(camera, 0, result);
  // A white occlusion mask is unshadowed. Exclude the frame edges and horizon.
  const pixels = new Uint8Array(128 * 100 * 4);
  renderer.readRenderTargetPixels(result, width / 2 - 64, 16, 128, 100, pixels);
  let min = 255;
  for (let row = 0; row < 100; row++) {
    let sum = 0;
    for (let x = 0; x < 128; x++) sum += pixels[4 * (row * 128 + x)];
    min = Math.min(min, sum / 128);
  }
  post.dispose();
  ground.geometry.dispose();
  ground.material.dispose();
  result.dispose();
  renderer.dispose();
  return min;
}
