// The distribution script only emits this file after notarization and Gatekeeper verification.
// The game and Dock instructions work while GitHub is offline or before the first Mac release.
async function showMacRelease() {
  const response = await fetch('https://api.github.com/repos/BroderickHigby/fog-city/releases/tags/macos-desktop', {
    credentials: 'omit', referrerPolicy: 'no-referrer',
  });
  if (!response.ok) return;
  const release = await response.json();
  const url = document.getElementById('mac-download').href;
  if (release.tag_name === 'macos-desktop' && !release.draft && !release.prerelease &&
      release.assets?.some(asset => asset.browser_download_url === url && asset.state === 'uploaded' && asset.size > 0)) {
    document.getElementById('mac-release').hidden = false;
  }
}
showMacRelease().catch(() => {});
