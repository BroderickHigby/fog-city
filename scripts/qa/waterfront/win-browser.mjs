// A browser of this computer that draws with Direct3D, if there is one (the study of the game on Windows).
import { chromium, firefox } from '@playwright/test';

const { ANGLE = '', CHANNEL, CHROMIUM_PATH, BROWSER = 'chromium' } = process.env;
const chipOf = async (browser) => {
  const page = await browser.newPage();
  const chip = await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'), known = gl?.getExtension('WEBGL_debug_renderer_info'); return gl ? gl.getParameter(known?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) : 'no WebGL 2'; }).catch((e) => String(e).slice(0, 200));
  await page.close();
  return chip;
};

/** env ANGLE: one way to draw, or several with commas: the first with which Direct3D draws is taken (else the last). */
export async function openBrowser(more = []) {
  const ways = ANGLE.split(',');
  for (const [i, way] of ways.entries()) {
    const browser = BROWSER === 'firefox'
      ? await firefox.launch({ firefoxUserPrefs: { 'webgl.force-enabled': true, 'webgl.disabled': false, 'media.volume_scale': '0.0', ...(/d3d11/.test(way) ? { 'webgl.angle.force-d3d11': true } : {}), ...(/warp/.test(way) ? { 'webgl.angle.force-warp': true } : {}) } })
      : await chromium.launch({ ...(CHANNEL ? { channel: CHANNEL } : { executablePath: CHROMIUM_PATH || undefined }),
        args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...(way ? [`--use-angle=${way}`] : []), ...more] });
    const chip = await chipOf(browser);
    if (i === ways.length - 1 || /direct3d|d3d11/i.test(chip)) return { browser, chip, way };
    console.log(`(with --use-angle=${way} this browser draws with ${chip})`);
    await browser.close();
  }
}
