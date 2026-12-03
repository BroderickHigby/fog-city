// Bake the game's clear-weather shader into a native skybox. Only used at build time.
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../../", import.meta.url));
const host = await createServer({
  root,
  configFile: false,
  optimizeDeps: { entries: [], include: ["three"] },
  server: { host: "127.0.0.1", port: 0 },
  logLevel: "error",
});
await host.listen();
const browser = await chromium.launch({
  args: ["--mute-audio", "--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error(error));
  const origin = host.resolvedUrls.local[0];
  await page.route(origin + "sky-bake", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Fog City sky bake</title>",
    }),
  );
  await page.goto(origin + "sky-bake");
  const jpeg = await page.evaluate(async () => {
    const T = await import("/node_modules/three/build/three.module.js");
    const { createAtmosphere } = await import("/waterfront/atmosphere.js");
    const renderer = new T.WebGLRenderer({
      preserveDrawingBuffer: true,
      antialias: false,
    });
    renderer.setSize(2048, 1024, false);
    renderer.toneMapping = T.ACESFilmicToneMapping;
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera();
    const atmosphere = createAtmosphere(scene, renderer, {
      landforms: false,
      environment: false,
    });
    atmosphere.setWeather("clear", { instant: true });
    const sky = scene.getObjectByName("atmosphere-sky");
    const material = sky.material;
    material.vertexShader =
      "varying vec3 vDir; varying vec2 panorama; void main(){panorama=uv;vDir=vec3(0.0);gl_Position=vec4(position.xy,0.0,1.0);}";
    material.fragmentShader =
      "varying vec2 panorama;\n" +
      material.fragmentShader.replace(
        "vec3 d = normalize(vDir);",
        "float lng=(panorama.x-0.5)*2.0*PI; float lat=(panorama.y-0.5)*PI; vec3 d=vec3(sin(lng)*cos(lat),sin(lat),-cos(lng)*cos(lat));",
      );
    material.side = T.DoubleSide;
    const out = new T.Scene();
    out.fog = scene.fog;
    out.add(new T.Mesh(new T.PlaneGeometry(2, 2), material));
    renderer.render(out, camera);
    return renderer.domElement.toDataURL("image/jpeg", 0.94).split(",")[1];
  });
  const target = new URL("../FogCity/Assets/MarinaSky.jpg", import.meta.url);
  await fs.writeFile(target, Buffer.from(jpeg, "base64"));
} finally {
  await browser.close();
  await host.close();
}
