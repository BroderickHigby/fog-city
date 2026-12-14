# Fog City for Mac

The desktop edition includes the full waterfront game from [fogcity.fun](https://fogcity.fun/). The streets, cars, landmarks, music and textures load from the app after download. A signed public release targets macOS 15 Sequoia or later on Apple silicon and Intel. The game uses the Mac’s WebKit renderer. First launch still takes time to decode models, compile shaders and render the city. Multiplayer rooms and the shared leaderboard need an internet connection: the app talks only to the two Fog City game servers. The rest of the game needs no connection.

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

The package embeds the public static build inside the signed app. An internal WebKit scheme reads those files directly. The app uses App Sandbox with the outbound client entitlement required by WebKit’s helper processes and online play. The bundled edition opens no local server. Its WebKit content rules (`onlineContentRules` in [GameSite.swift](./Sources/GameSite.swift)) let the game reach only the two Fog City game servers, the multiplayer rooms (HTTPS and a web socket) and the shared leaderboard (HTTPS), and block every other HTTP and web socket address, for example the website's analytics relay and Google sign-in. The automated check and the App Store screenshots use `offlineContentRules`, which block every address. To build a small QA shell for the current website instead, leave `FOG_CITY_SITE_DIR` unset. That edition requires internet to start and uses the same WebKit renderer.

The verifier extracts the archive, checks its signature, entitlements and minimum system version for both CPU slices, and starts a separate muted QA window behind the active app. It opens the real game, selects driving and sends W only to that window. Its receipt includes actual driving distance, keyboard event provenance, local/online source and HTTP resource count. WebKit suppresses display-frame callbacks for an occluded window on some systems. In QA mode the verifier records whether it had to deliver pending presentation callbacks while hidden. Ordinary play uses WebKit’s own frame clock. Release verification requires native frames, the embedded site with a valid revision, and zero HTTP resources (the check stays offline). Set `FOG_CITY_COMPOSITOR_PROBE=1` to require the same native clock for local QA. The probe uses an eight-pixel-square, non-key, click-through window in the reserved menu-bar area, with a normal-size WebKit rendering surface behind it. This mode requires native frames and skips synthetic presentation entirely.

## What the app adds to the game

The app runs the same game files as the website and changes no rule of the game. [PageBridge.swift](./Sources/PageBridge.swift) holds what the app adds to a game page, and [GameSite.swift](./Sources/GameSite.swift) holds the address rules. The [iPhone and iPad app](../ios/README.md) uses both files.

- A key that the game does not use (Q, M, or any key on the start menu) plays no alert sound.
- Credits and source pages open in their own window, and the game keeps running behind them. Links to other websites open in the default browser.
- The display stays awake while a controller drives or a Ride along plays. Keyboard and pointer play keep it awake without help.
- WebKit allows a page that nobody sees 4 GB of memory, less than the city needs. If macOS stops the game while its window is hidden, the game starts again when the window shows, with no error screen.
- The game comes back in full screen when the player left it in full screen.
- The bundled game starts with visit counts off (`?analytics=off`): the app never sends analytics. Multiplayer and the shared leaderboard work as on the website, through the two Fog City game servers only; the content rules block every other address. The automated check and the App Store screenshots stay offline: their address carries `?mp=0&board=0&analytics=off`, and their content rules block every address. The **Play on Mac** link is hidden.
- The game's `alert()`, `confirm()` and `prompt()` show as Mac dialogs with **OK** and **Cancel**: a sheet on the page's window when it is on screen, else a window of their own. WebKit draws none by itself, and the game asks `confirm()` before it clears the album or deletes the player's leaderboard data. An automated run answers at once, with no dialog.
- **Fog City → About Fog City** shows the app version, the build number of the package and the game build. Launch diagnostics also keep the first uncaught errors of the game page.
- The sandbox lets WebKit read USB and wireless game controllers.
- **Help → Fog City Support** and **Help → Privacy Policy** open [fogcity.fun/support/](https://fogcity.fun/support/) and [fogcity.fun/privacy/](https://fogcity.fun/privacy/) in the browser. Apple asks that the privacy policy can be reached from inside the app; the game menu (**Privacy, sources and credits**) links both pages too, and the bundled edition opens them from the app. Email links open Mail.

The app carries a [privacy manifest](./PrivacyInfo.xcprivacy). The bundled edition does not track and has no analytics or ads. For online play the game servers keep an online account ID, the driver name and the reports the player sends, and gameplay (race results, best times, ghost runs, the car's place in the game city while online), linked to the online account and used only to run the game. The player can delete it in the game (**Delete my online data**). The App Store privacy answers must say the same: [App Store privacy answers](../docs/app-store-privacy.md) lists each answer (see also [the iPhone and iPad notes](../ios/README.md#online-or-bundled)). `package.sh` gives each package a build number from the UTC date and time; set `FOG_CITY_BUILD` to choose one. For the Mac App Store, the FogCityMac target in [the shared Xcode project](../ios/README.md) builds the same sources with Xcode, which App Store Connect requires. The verifier checks that the running app reports the version in its `Info.plist`, that the page got the app's additions, and it prints each error the game page reported. Set `FOG_CITY_FRONT=1` for a local run that also proves the alert sound fix: the QA window then takes the keyboard for about one minute, so do not type during that run.

## App Store screenshots

[StoreShots.swift](./Sources/StoreShots.swift) takes the five App Store screenshots from the game inside the app: the race against Dax from the Ferry Building, Marine Drive at dusk with the Golden Gate Bridge, Greenwich Street in North Beach with Coit Tower up the hill, Fisherman's Wharf at night, and the start menu at the Ferry Building at dusk. The [iPhone and iPad app](../ios/README.md#app-store-screenshots) uses the same file. Each scene opens the game at its own start and weather, plays to its moment, holds the game still, waits until the city round the camera has loaded, hides the test overlay and saves a PNG with no alpha channel. In these runs the game draws at the screen's own resolution (`?perf&pixelRatio=device`) and hides its challenge columns (`?perf&storeShot=`); players get the usual picture.

```sh
FOG_CITY_SITE_DIR="$game_site" macos/store-shots.sh "$shots"         # all five, 2880 x 1800
FOG_CITY_SITE_DIR="$game_site" macos/store-shots.sh "$shots" race    # one scene
```

The script builds the app for this Mac and puts the built game from `FOG_CITY_SITE_DIR` inside it. On APFS that copy of the game is a clone, so it takes no extra disk space. The window (1440 x 900 points, 2880 x 1800 pixels on a Retina display) opens in front of the other windows for a few minutes; the keyboard stays with the app in use. The script checks each picture against the sizes App Store Connect accepts for a Mac app. `store-shots.json` notes the weather, speed, place and frame counts of each picture.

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
