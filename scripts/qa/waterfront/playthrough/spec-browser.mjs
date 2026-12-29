// For the tests that look at a small page of their own in a real browser: Playwright's Chromium, or the Chrome of the machine (GitHub's
// Linux machines have one; Playwright's own is installed there only after these tests). With neither the test skips with its reason.
import { launchBrowser } from './session.mjs';

export async function browserOr(t) {
  try { return await launchBrowser(); } catch { /* not installed: the machine's own */ }
  const had = process.env.PLAYTHROUGH_CHANNEL;
  process.env.PLAYTHROUGH_CHANNEL = 'chrome';
  try { return await launchBrowser(); } catch (error) { t.skip('no browser on this machine: ' + String(error.message).split('\n')[0]); return null; }
  finally { if (had === undefined) delete process.env.PLAYTHROUGH_CHANNEL; else process.env.PLAYTHROUGH_CHANNEL = had; }
}
