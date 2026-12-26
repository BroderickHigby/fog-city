# Fog City for Mac

The desktop edition includes the full waterfront game from [fogcity.fun](https://fogcity.fun/). The streets, cars, landmarks, music and textures load from the app after download. A signed public release targets macOS 15 Sequoia or later on Apple silicon and Intel. The game uses the Mac’s WebKit renderer. First launch still takes time to decode models, compile shaders and render the city. Multiplayer rooms and the shared leaderboard need an internet connection: the game talks only to the two Fog City game servers. The rest of the game needs no connection. With a connection, the app also gets [the newest game](#the-newest-game) by itself.

Open the [Mac disk image](https://github.com/BroderickHigby/fog-city/releases/download/macos-desktop/Fog-City-macOS.dmg), drag **Fog City** to **Applications** and launch it from there. Choose **Take the wheel**. Use the game’s normal keyboard controls and sound switch. Control–Command–F toggles full screen. **Game → Reload Game** returns to the start. Game audio pauses when another application becomes active. If WebKit stops, the window shows one sentence and a **Try Again** button. Choose **Game → Copy Launch Diagnostics** to copy the version, current loading state and recent launch events for support. The app keeps the previous launch locally and sends no diagnostic report. **Fog City → Check for Updates…** says whether a newer game is there.

## The newest game

The direct download always plays the game that the website plays. [Update](./Update) does this, and only `package.sh` compiles that folder (`DIRECT_DOWNLOAD`). The App Store edition has none of it: Apple lets only its store update an app (App Review Guidelines, 2.4.5).

- Each release of the website ([waterfront-pages.yml](../.github/workflows/waterfront-pages.yml), main only) also writes `mac/game/`: a list of all files of the game with their SHA-256 ([game-list.mjs](../scripts/mac-app/game-list.mjs)), and `version.txt`, which names that list, the commit and its time. An Ed25519 signature stands in its first line. After the release, [check-live.mjs](../scripts/mac-app/check-live.mjs) reads the live website as the app does.
- At each opening (start, **Reload Game**, **Try Again**) and every half an hour, the app asks for `version.txt`. For a newer game it fetches the files that it does not have, about 6 MB for a usual release. They go into the app's own folder (`Application Support/Fog City/Game`). The signed app itself never changes, and it still carries a whole game, so a start needs no network.
- A start waits 4 seconds at most for the answer. While files come in, the loading picture shows a bar. After 8 seconds without a new byte, or with **Play Now**, the newest game that is here opens, and the rest comes in behind it for the next opening.
- A new game that shows no first picture on this Mac gives way to the one before it, and is not tried again for a day.
- The page can tell the two editions apart: `<html data-fog-city-shell>` is `mac` here and `mac-store` in the App Store edition.

[update-flow.mjs](./Tests/update-flow.mjs) holds the pass or fail tests. It builds the app around a small stand-in game and starts it again and again against a server on the same Mac. [mac-app.yml](../.github/workflows/mac-app.yml) runs it for each change of this folder.

```sh
node macos/Tests/update-flow.mjs "$(mktemp -d)"
```

1. Nothing new on the website: the app plays its own game and asks one question.
2. A newer game opens at the same start, and only `version.txt`, the list and the files that changed are fetched.
3. The next start opens it at once and fetches nothing.
4. An answer that never comes holds the start for 4 seconds, not longer.
5. No network: the newest game that is here opens at once.
6. A game that somebody else signed is not taken.
7. An older game does not take the place of a newer one.
8. A wrong file is never played, and the next start fetches that file only.
9. A download that breaks off goes on at the next start.
10. A file that got damaged on the Mac is fetched again.
11. On a slow line the game that is here opens after 8 seconds without a byte, and the new one at the next start.
12. **Reload Game** opens the newest game in the running app, with its own files.
13. A new game that cannot start gives way to the one before it, and is not tried again that day.
14. A new game that says nothing gives way too, when its time is up.
15. The good game after them is taken.
16. A game that needs a newer app is not taken.
17. Old versions leave the disk, and the app keeps the signature that we gave it.

After each start they also check that the player's progress went on, and that what the game stored at the moment of quitting is there.

**The key.** [make-update-key.command](./make-update-key.command) makes it once, on the owner's Mac. The private half is the secret `MAC_UPDATE_KEY` of the repository, the public half stands in [Info.plist](./Info.plist) (`FogCityUpdateKeys`). With no key there, the app plays the game that it carries and asks nothing. To change the key, first ship an app that knows both.

**The app itself** changes rarely, and this way brings only new games. When a game needs something new of the app, raise the version in `Info.plist` and `OLDEST_APP` in `game-list.mjs`: an older app then keeps its game and shows a button to [fogcity.fun/mac](https://fogcity.fun/mac/).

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

With `DEVELOPER_ID_APPLICATION` set, `local` signs with that identity and still sends nothing to Apple. Use it for an app that takes the place of an installed one: macOS ties the saved game to the signature.

The package embeds the public static build inside the signed app. An internal WebKit scheme reads those files directly. The app uses App Sandbox with the outbound client entitlement required by WebKit’s helper processes and online play. The app opens no local server. Its WebKit content rules (`onlineContentRules` in [GameSite.swift](./Sources/GameSite.swift)) let the game reach only the two Fog City game servers, the multiplayer rooms (HTTPS and a web socket) and the shared leaderboard (HTTPS), and block every other HTTP and web socket address, for example the website's analytics relay and Google sign-in. The automated check and the App Store screenshots use `offlineContentRules`, which block every address. To build a small QA shell for the current website instead, leave `FOG_CITY_SITE_DIR` unset. That edition requires internet to start and uses the same WebKit renderer.

The verifier extracts the archive, checks its signature, entitlements and minimum system version for both CPU slices, and starts a separate muted QA window behind the active app. It opens the real game, selects driving and sends W only to that window. Its receipt includes actual driving distance, keyboard event provenance, local/online source and HTTP resource count. WebKit suppresses display-frame callbacks for an occluded window on some systems. In QA mode the verifier records whether it had to deliver pending presentation callbacks while hidden. Ordinary play uses WebKit’s own frame clock. Release verification requires native frames, the embedded site with a valid revision, and zero HTTP resources (the check stays offline). Set `FOG_CITY_COMPOSITOR_PROBE=1` to require the same native clock for local QA. The probe uses an eight-pixel-square, non-key, click-through window in the reserved menu-bar area, with a normal-size WebKit rendering surface behind it. This mode requires native frames and skips synthetic presentation entirely.

## What the app adds to the game

The app runs the same game files as the website and changes no rule of the game. [PageBridge.swift](./Sources/PageBridge.swift) holds what the app adds to a game page, and [GameSite.swift](./Sources/GameSite.swift) holds the address rules. The [iPhone and iPad app](../ios/README.md) uses both files.

- A key that the game does not use (Q, M, or any key on the start menu) plays no alert sound.
- Credits and source pages open in their own window, and the game keeps running behind them. Links to other websites open in the default browser.
- The display stays awake while a controller drives or a Ride along plays. Keyboard and pointer play keep it awake without help.
- WebKit allows a page that nobody sees 4 GB of memory, less than the city needs. If macOS stops the game while its window is hidden, the game starts again when the window shows, with no error screen.
- The game comes back in full screen when the player left it in full screen.
- The bundled game starts with visit counts off (`?analytics=off`): the app never sends analytics. Multiplayer and the shared leaderboard work as on the website, through the two Fog City game servers only; the content rules block every other address for the page. (The app itself asks fogcity.fun for a newer game, and sends nothing about the player: [the newest game](#the-newest-game).) The automated check and the App Store screenshots stay offline: their address carries `?mp=0&board=0&analytics=off`, and their content rules block every address. The **Play on Mac** link is hidden.
- The game's `alert()`, `confirm()` and `prompt()` show as Mac dialogs with **OK** and **Cancel**: a sheet on the page's window when it is on screen, else a window of their own. WebKit draws none by itself, and the game asks `confirm()` before it clears the album or deletes the player's leaderboard data. An automated run answers at once, with no dialog.
- **Fog City → About Fog City** shows the app version, the build number of the package, and the build and the date of the game that plays. Launch diagnostics also keep the first uncaught errors of the game page.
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

## Show the full game at Cinematic quality

Use the [Mac demo checklist](AGENTS.md). Build the local archive above with `FOG_CITY_SITE_DIR` set. In a fresh evidence directory, run the demo check on that archive.

```sh
macos/verify.sh demo "$qa_output/Fog-City-macOS-QA.zip" "$demo_evidence"
```

Keep the Mac unlocked with the display on during verification. Demo and release probes stop before loading the city if the main display is asleep. They also reject a hidden WebKit view during the drive. A failed display check leaves a reason in `smoke.json`. Use a fresh evidence directory to retry when the Mac is visible again. Ordinary launches and background local checks keep their existing behavior.

Demo mode requires a bundled city, native WebKit frames and the Cinematic renderer. It drives at least 100 metres along the Embarcadero so an impressive starting frame cannot hide an empty street. The capture probe selects the taxi without changing the player’s saved car. All bundled drive checks require a grounded taxi, drawn city tiles, a Ferry Building model, visible pedestrians, nearby cars, zero HTTP resources and a decodable driving capture. The Ferry Building can still be using its preview model. The nearby vehicle count includes parked cars.

Check `smoke.json` and inspect `driving.jpg` before opening that exact app. The test is muted. Start the race with W to check input and audio in the normal window.

```sh
open -n "$demo_evidence/Fog City.app" --args --cinematic
```

The flag selects the Cinematic look for this launch and leaves the saved quality alone. The demo check is for local play. Keep using release verification for distribution.

## Produce a trusted public archive

`macos/Info.plist` must hold the public half of the update key first ([the newest game](#the-newest-game)): without it `package.sh release` stops. Set `DEVELOPER_ID_APPLICATION` to an installed Developer ID Application identity with its private key, `NOTARY_KEYCHAIN_PROFILE` to an authorized, configured notarytool keychain profile and `FOG_CITY_SITE_DIR` to the built full game. Run the following commands.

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
