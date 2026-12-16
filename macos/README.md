# Fog City for Mac

The desktop edition includes the full waterfront game from [fogcity.fun](https://fogcity.fun/). The streets, cars, landmarks, music and textures load from the app after download. A signed public release targets macOS 15 Sequoia or later on Apple silicon and Intel. The game uses the Mac’s WebKit renderer. First launch still takes time to decode models, compile shaders and render the city. Shared online services require a connection in the [web edition](https://fogcity.fun/).

Open the [Mac disk image](https://github.com/BroderickHigby/fog-city/releases/download/macos-desktop/Fog-City-macOS.dmg), drag **Fog City** to **Applications** and launch it from there. Choose **Take the wheel**. Use the game’s normal keyboard controls and sound switch. Control–Command–F toggles full screen. **Game → Reload Game** returns to the start. Game audio pauses when another application becomes active. If WebKit stops, the window shows a diagnostic and a **Try Again** button. Choose **Game → Copy Launch Diagnostics**, or **Copy Diagnostics** on the recovery screen, to copy the version, current loading state and recent launch events for support. The app keeps the previous launch locally and sends no diagnostic report.

## Build the local game

Use a Mac with Xcode and the macOS SDK installed, the repository’s Node/pnpm dependencies and fresh output directories. The static build includes its redistribution credits. From the repository root, run the following commands with your chosen paths.

```sh
pnpm install --frozen-lockfile
node waterfront/build.mjs --public-release --check-host-limits "$game_site"
node scripts/qa/waterfront/stamp-pages.mjs "$game_site" "$(git rev-parse HEAD)"
export FOG_CITY_SITE_DIR="$game_site"
macos/package.sh local "$qa_output"
macos/verify.sh local "$qa_output/Fog-City-macOS-QA.zip" "$qa_evidence"
```

The package embeds the public static build inside the signed app. An internal WebKit scheme reads those files directly. The app uses App Sandbox with the outbound client entitlement required by WebKit’s helper processes. The bundled edition blocks HTTP resources in WebKit and opens no local server. To build a small QA shell for the current website instead, leave `FOG_CITY_SITE_DIR` unset. That edition requires internet to start and uses the same WebKit renderer.

The verifier extracts the archive, checks its signature, entitlements and minimum system version for both CPU slices, and starts a separate muted QA window behind the active app. It opens the real game, selects driving and sends W only to that window. Its receipt includes actual driving distance, keyboard event provenance, local/online source and HTTP resource count. WebKit suppresses display-frame callbacks for an occluded window on some systems. In QA mode the verifier records whether it had to deliver pending presentation callbacks while hidden. Ordinary play uses WebKit’s own frame clock. Release verification requires native frames, the embedded site with a valid revision, and zero HTTP resources. Set `FOG_CITY_COMPOSITOR_PROBE=1` to require the same native clock for local QA. The probe uses an eight-pixel-square, non-key, click-through window in the reserved menu-bar area, with a normal-size WebKit rendering surface behind it. This mode requires native frames and skips synthetic presentation entirely.

## Show the full game at Cinematic quality

Use the [Mac demo checklist](AGENTS.md). Build the local archive above with `FOG_CITY_SITE_DIR` set. In a fresh evidence directory, run the demo check on that archive.

```sh
macos/verify.sh demo "$qa_output/Fog-City-macOS-QA.zip" "$demo_evidence"
```

Keep the Mac unlocked with the display on during verification. Demo and release probes stop before loading the city if the main display is asleep. They also reject a hidden WebKit view during the drive. A failed display check leaves a reason in `smoke.json`. Use a fresh evidence directory to retry when the Mac is visible again. Ordinary launches and background local checks keep their existing behavior.

Demo mode requires a bundled city, native WebKit frames and the Cinematic renderer. It drives at least 100 metres along the Embarcadero so an impressive starting frame cannot hide an empty street. All bundled checks require a grounded taxi, drawn city tiles, a Ferry Building model, visible pedestrians, nearby cars, zero HTTP resources and a decodable driving capture. The Ferry Building can still be using its preview model. The nearby vehicle count includes parked cars.

Check `smoke.json` and inspect `driving.jpg` before opening that exact app. The test is muted. Start the race with W to check input and audio in the normal window.

```sh
open -n "$demo_evidence/Fog City.app" --args --cinematic
```

The flag selects the Cinematic look for this launch and leaves the saved quality alone. The demo check is for local play. Keep using release verification for distribution.

## Produce a trusted public archive

Set `DEVELOPER_ID_APPLICATION` to an installed Developer ID Application identity with its private key, `NOTARY_KEYCHAIN_PROFILE` to an authorized, configured notarytool keychain profile and `FOG_CITY_SITE_DIR` to the built full game. Run the following commands.

```sh
macos/package.sh release "$release_output"
macos/verify.sh release "$release_output/Fog-City-macOS.zip" "$release_evidence"
```

The release command signs with hardened runtime and a trusted timestamp, submits for notarization, staples the accepted ticket and checks Gatekeeper on a fresh extraction. On success it emits **Fog-City-macOS.zip**, its SHA-256 sidecar and the notarization receipt. The separately named ad-hoc QA archive is for local verification.

## Make the drag installer

Use the verified, stapled release app as the input. [The disk image layout](./disk-image.py) puts the application on the left and a shortcut to Applications on the right. Build, mount and test a copy before uploading the image and checksum to the [Mac release](https://github.com/BroderickHigby/fog-city/releases/tag/macos-desktop). Keep the ZIP available for existing links. The website links directly to the disk image.

```sh
app="$release_evidence/Fog City.app"
image="$release_output/Fog-City-macOS.dmg"
codesign --verify --deep --strict "$app" && xcrun stapler validate "$app" && spctl --assess --type execute "$app" || exit 1
uvx --from dmgbuild==2.0.0 dmgbuild -s macos/disk-image.py -D app="$app" 'Fog City' "$image"
hdiutil verify "$image"
(cd "$release_output" && shasum -a 256 Fog-City-macOS.dmg > Fog-City-macOS.dmg.sha256)
```
