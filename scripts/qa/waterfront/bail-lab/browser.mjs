// Chromium with software WebGL, from the repository's Playwright.
import { existsSync } from 'node:fs';

export function chromiumOf(require) {
  const { chromium } = require('@playwright/test');
  const own = '/opt/pw-browsers/chromium'; // (the cloud container's browser)
  return chromium.launch({ ...(existsSync(own) ? { executablePath: own } : {}), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
}
