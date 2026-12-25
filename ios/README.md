# Fog City for iPhone and iPad

[FogCity.xcodeproj](FogCity.xcodeproj) holds three apps. Generate it from [project.yml](project.yml) with `xcodegen generate --spec ios/project.yml` after a change to that file.

| App | Scheme | What it is |
|---|---|---|
| **Fog City** for iPhone and iPad | FogCityGame | The [small race](../waterfront/phone-race/README.md) from the Ferry Building to Marina Boulevard, in a full-screen WebKit view, all of it inside the app. iOS 18 or later. |
| **Fog City** for Mac | FogCityMac | The [Mac app](../macos/README.md) as an Xcode target, for App Store archives. macOS 15 or later. |
| **Fog City Marina** | FogCity | A native RealityKit slice: about 0.9 km of Marina Boulevard, offline. It also runs on Mac. |

The two **Fog City** apps share the bundle ID `fun.fogcity.player`, so one App Store record can sell both (Universal Purchase).

App Store name (owner, 2026-12-23): **FogCity**, subtitle **San Francisco racing**. If App Store Connect says the name is taken, use **FogCity - San Francisco racing** (30 characters, Apple's limit for a name). The iPhone and iPad app shows **FogCity** under its icon (`CFBundleDisplayName`); the Mac app keeps the file name `Fog City.app`.

## Fog City for iPhone and iPad

The app carries a game of its own: one race, there and back, that loads before the start and holds about 750 MB (an iPad Pro of 2018, 60 frames a second). The full city needs about 2 GB, and iOS stops a page of that size on an iPhone 17 Pro as on that iPad (measured 2026-12-24). So the full game stays on computers, and the same app shell can still show it for a test ([below](#the-small-race-or-the-full-game)).

The game supports either landscape direction on iPhone. iPad keeps all four orientations for multitasking. [GameController.swift](FogCityGame/GameController.swift) adds what only an app can do.

- The game uses the whole screen. The status bar is hidden. The home indicator stays, dimmed: the first swipe from a screen edge only wakes it, so a stick near the edge does not leave the game.
- The app has one window, also on iPad: a second window would run a second copy of the game.
- The game view does not pinch-zoom, and a long press shows no picture menu.
- Credits and source pages open in a sheet with a **Done** button, and the game keeps running under it. Links to other websites open in Safari.
- The first picture is there at once: iOS shows the race's own loading picture ([Opening.storyboard](FogCityGame/Opening.storyboard)), and the app keeps it over the page until the page has drawn the same one. iOS keeps a copy of the launch screen for a file name: give the storyboard a new name when its picture's place or size changes.
- If WebKit stops while the game is on screen, the app shows one sentence and a **Try Again** button. It never starts the game again by itself. The reason goes into the launch record (`fogCityLaunchEvents` in the app's settings file, and the launch before it in `fogCityPreviousLaunch`).
- The small race writes one line about itself every second into `Documents/trace.jsonl` (the launch before: `trace-before.jsonl`): frames, what is drawn, how much is loaded, where the car is. Nothing leaves the device.
- A hit, a boost and the start give a light knock in the hand on an iPhone.
- For the full game only: a device with less than 7 GiB of memory starts on the lighter picture (`?quality=low&texMax=256&raceCars=8`: the pictures at half their size a side and 8 cars in a race), and so does **Try Again**; the app keeps that choice for this build.
- If iOS takes the memory back while the app is in the background, the game starts again when the player comes back, on the same picture.
- The display stays awake while a controller drives or a Ride along plays.

The app shares three files with the Mac app: [GameSite.swift](../macos/Sources/GameSite.swift) (which addresses belong to the game, and the address the app opens), [BundledSite.swift](../macos/Sources/BundledSite.swift) (reads the game files from the app) and [PageBridge.swift](../macos/Sources/PageBridge.swift) (what the app adds to a game page).

### The small race or the full game

`FOG_CITY_SITE_DIR` names the built game that [the build phase](Tools/embed-game.sh) copies into the app.

```sh
node waterfront/phone-race/build.mjs "$game_site"   # the small race, about 50 MB: what the App Store app carries
```

The small race plays alone and needs no connection. It has no analytics, no ads, no accounts and no messages. It sends nothing.

Without `FOG_CITY_SITE_DIR` the app opens fogcity.fun. It needs a connection, always has the current full game, and multiplayer and the shared leaderboard work as on the website.

With the full game in `FOG_CITY_SITE_DIR` (for a test on a simulator, and as the Mac app does it), the app plays online with the two Fog City game servers only: the multiplayer rooms (HTTPS and a web socket) and the shared leaderboard (HTTPS). Its WebKit content rules (`onlineContentRules` in [GameSite.swift](../macos/Sources/GameSite.swift)) block every other HTTP and web socket address, for example the website's analytics relay and Google sign-in, and the game starts with visit counts off (`analytics=off`). The rest of the game needs no connection. The automated check and the App Store screenshots stay offline: their address carries `mp=0&board=0&analytics=off`, and their content rules (`offlineContentRules`) block every address. Build the static game as [the Mac instructions](../macos/README.md#build-the-local-game) say.

The full game's App Store edition, for the Mac app, is built by `node waterfront/build.mjs --public-release --app-store`: [edition.mjs](../waterfront/app-store/edition.mjs) gives Bay FM four songs with Creative Commons licenses in place of the website's songs, takes the real logos off the ballpark's signs, and leaves out the Mac download and the TestFlight link. It does not track and has no analytics or ads. Its [privacy manifest](FogCityGame/PrivacyInfo.xcprivacy) lists what online play sends to the game servers, all linked to the player's online account and used only to run the game: the online account ID (User ID), the driver name and the reports the player sends (Other User Content), and race results, best times, ghost runs and the car's place in the game city while online (Gameplay Content). The player can delete it in the game (**Delete my online data**). The App Store privacy answers must say the same: these three types, linked to the user, for App Functionality, with no tracking. [App Store privacy answers](../docs/app-store-privacy.md) lists each answer, the types to leave unselected and the notes for App Review. An edition that opens fogcity.fun also sends the website's visit counts, so it needs a different manifest and App Store privacy answers. For that reason an archive (**Product → Archive**, for both FogCityGame and FogCityMac) stops with an error when `FOG_CITY_SITE_DIR` is not set; `FOG_CITY_ALLOW_ONLINE_ARCHIVE=1` lets a test archive of the online edition through.

The game menu (**Privacy, sources and credits**) links the [privacy policy](../waterfront/privacy/index.html) and [support](../waterfront/support/index.html) pages, which App Store Connect also names (fogcity.fun/privacy/ and fogcity.fun/support/). In the bundled app they open from the app, without a connection. Email links open Mail, other web links open Safari.

### Build and check

Select the FogCityGame scheme and an iPhone or iPad simulator in Xcode and run. The simulator build does not require a development team. A run on a real iPhone or iPad needs a development team in Xcode's Signing settings.

From the repository root, [verify.sh](verify.sh) builds the app for a simulator, starts it there with `--smoke-test` and reads the receipt. No Simulator window is needed.

```sh
ios/verify.sh "$evidence"                                  # the online game, first iPhone of the newest iOS
FOG_CITY_SITE_DIR="$game_site" ios/verify.sh "$evidence"   # the bundled game
ios/verify.sh "$evidence" 'iPad Pro 13-inch (M4)'          # a named simulator
```

The built-in check ([GameCheck.swift](FogCityGame/GameCheck.swift)) waits for the WebGL start menu, mutes the game, takes the wheel and holds the W key: it sends the page the key event, then a repeat four times a second, as a held key does. It passes when the car moved more than 5 m on the ground. The receipt counts the frames the page drew, the keys it got and the times it lost focus or visibility (the game lets go of held keys then). In a simulator with no window WebKit can stop handing the page its frames: an automated run then hands them over itself after 1.5 s without one, as the Mac check does for a hidden window, and `frames` in the receipt counts both kinds (`nativeFrames`, `handedFrames`). When the check fails, the receipt also gives the game's last input, an open menu or graphics message, and whether the page had focus and was visible; `failure.jpg` shows the screen. The receipt (`smoke.json`) holds the time to the menu, when each step of the load ended (`loadSteps`, in ms), the distance, the picture quality, the viewport, the count of HTTP resources and the errors the game page reported. `driving.jpg` is a picture of the drive. A simulator has the memory of the Mac, so the check does not show whether the city fits in the memory of a real iPhone: that needs a run on a device.

The check never joins a real lobby, writes to the shared leaderboard or counts as a visit: its address always carries `mp=0&board=0&analytics=off`, and in the bundled app its content rules block every address. The App Store screenshots do the same.

The game's `alert()`, `confirm()` and `prompt()` show as iOS alerts with **OK** and **Cancel**: WebKit draws none by itself, and the game asks `confirm()` before it clears the album or deletes the player's leaderboard data. When the game cannot show one (a credits sheet is open), and in an automated run, the app answers at once: OK for an alert, Cancel for the others.

[Unit tests](FogCityGameTests/GameSiteTests.swift) cover the address rules, the offline content rules and the memory rule. They run from the FogCityGame scheme. The app opens no game page while it hosts the tests. [online-servers.spec-node.mjs](../scripts/qa/apple/online-servers.spec-node.mjs) (part of `pnpm test:waterfront`) checks that the online content rules let through exactly the two servers that `waterfront/index.html` names, and nothing else, and that both servers accept the app's origin `fogcity-game://local`.

`--light-picture` and `--full-picture` choose the picture for one launch. [make-app-icon.swift](Tools/make-app-icon.swift) draws the app icon from the game's loading logo; [make-icon.swift](../macos/make-icon.swift) draws the Mac icon set (`macos/Assets.xcassets/AppIcon.appiconset`).

### App Store screenshots

[store-shots.sh](store-shots.sh) builds the bundled app for a named simulator and starts it with `--store-shots`: the five scenes of the Mac app ([StoreShots.swift](../macos/Sources/StoreShots.swift)), in landscape on iPhone and in portrait on iPad, at the simulator's own resolution. App Store Connect needs the iPhone with Dynamic Island (large and medium displays) and the 13-inch iPad. Run the script once for each:

```sh
FOG_CITY_SITE_DIR="$game_site" ios/store-shots.sh "$shots/iphone-large" 'iPhone 17 Pro Max'       # 2868 x 1320
FOG_CITY_SITE_DIR="$game_site" ios/store-shots.sh "$shots/iphone-medium" 'iPhone 17 Pro'          # 2622 x 1206
FOG_CITY_SITE_DIR="$game_site" ios/store-shots.sh "$shots/ipad" 'iPad Pro 13-inch (M5)'           # 2064 x 2752 (portrait)
FOG_CITY_SITE_DIR="$game_site" ios/store-shots.sh "$shots/race" 'iPhone 17 Pro' race              # one scene
```

The app saves each picture from WebKit. The script also keeps the simulator's own screenshot of each moment in `simulator/` (in the display's portrait orientation), in case a WebKit picture lacks the 3D view. It checks each picture against the sizes App Store Connect accepts. The iPad pictures are portrait: the iPad simulator runs apps in windows, and iPadOS refuses the app's turn to landscape there. App Store Connect accepts portrait iPad screenshots. In a Debug build on APFS the copy of the game inside the app is a clone, so it takes no extra disk space.

### Send to App Store Connect

[app-store.sh](app-store.sh) makes the App Store archive of one app, signs it and exports it, or sends it to App Store Connect. Use a released Xcode (`DEVELOPER_DIR` chooses one): App Review does not take an app built with a beta, so the script stops such an upload (`FOG_CITY_ALLOW_BETA_XCODE=1` sends it for TestFlight only). Before the first upload, add the team's Apple Account in Xcode (**Settings → Accounts**) and make the app record in App Store Connect (bundle ID `fun.fogcity.player`).

```sh
pnpm install --frozen-lockfile
FOG_CITY_TEAM="$team_id" ios/app-store.sh FogCityGame "$out/iphone" upload   # the iPhone and iPad app
FOG_CITY_TEAM="$team_id" ios/app-store.sh FogCityMac "$out/mac" upload       # the Mac app
FOG_CITY_TEAM="$team_id" ios/app-store.sh FogCityGame "$out/check"           # export only: writes the .ipa
```

The script builds the game's App Store edition from the same commit and stamps it with that commit (or uses the one in `FOG_CITY_SITE_DIR`; it stops when that is the other app's game or the website's build). It refuses to upload from a checkout with changes that are not committed. Signing is automatic: Xcode makes or gets the distribution certificate and the App Store profile (`-allowProvisioningUpdates`). An API key without the Admin role cannot do that ("Cloud signing permission error"); then name a certificate and a profile that are on this Mac with `FOG_CITY_CERTIFICATE` and `FOG_CITY_PROFILE` (and `FOG_CITY_INSTALLER_CERTIFICATE` for the Mac app), and they sign the export. The build number is the UTC date and time, as for the Mac download; `FOG_CITY_BUILD` chooses another, which must be higher than the last build sent for the same version. To sign in with an App Store Connect API key instead of the Xcode account, set `FOG_CITY_ASC_KEY_ID` and `FOG_CITY_ASC_ISSUER_ID` and keep the key at `~/.appstoreconnect/private_keys/AuthKey_<key ID>.p8`: the script gives Xcode its path and never reads the key. After the archive it checks that the app carries the game, has the build number and is signed for the team. `FOG_CITY_DRY_RUN=1` prints the commands and runs nothing; [app-store-script.spec-node.mjs](../scripts/qa/apple/app-store-script.spec-node.mjs) checks them. After Apple processes an upload (about 5 to 30 minutes), it shows in TestFlight and can be chosen for App Review.

### Fill in the App Store page

[app-store-page.mjs](app-store-page.mjs) writes the page on the App Store and sends a build to App Review, through Apple's App Store Connect API. It signs in with the same API key as `app-store.sh` (`FOG_CITY_ASC_KEY_ID` and `FOG_CITY_ASC_ISSUER_ID`; the role App Manager or Admin), and it prints no key, no token and no contact details. The texts and answers are in [app-store/](app-store/page.json): change them there, not on the page, because the next run writes them again.

```sh
node ios/app-store-page.mjs status                              # read only: what the page still needs
node ios/app-store-page.mjs fill --shots "$shots"               # write the texts, answers and screenshots
node ios/app-store-page.mjs testflight --build 261223.2200      # give a build to the public TestFlight link
node ios/app-store-page.mjs submit --build 261223.2200          # attach the build and send it to App Review
```

`--platform MAC_OS` does the same for the Mac version, and `--dry-run` says what a command would write. `$shots` holds one folder for each display, with the names in `page.json` (`iphone-6.9in`, `iphone-6.3in`, `ipad-13in`, `mac`). `submit` stops while anything on the page is open, for example a new age rating question from Apple that `page.json` does not answer. The version goes on sale by itself after approval (`releaseType`).

Apple's API has no command for three things, so the owner does them in App Store Connect: the App Privacy answers ([the list](../docs/app-store-privacy.md)), the agreements, and the EU trader status. [app-store-page.spec-node.mjs](../scripts/qa/apple/app-store-page.spec-node.mjs) runs the command against a stand-in for Apple's server.

## Fog City Marina: the native slice

Open [FogCity.xcodeproj](FogCity.xcodeproj) in Xcode, select the FogCity scheme and an iPhone or iPad simulator, and run. The application uses UIKit and RealityKit in non-AR mode. Its bundled Marina Boulevard scene works offline.

On iPhone, play in landscape with either side up. On iPad, the game fills a wide window. In a tall window, it centers a 4:3 landscape view so the accelerator and steering stick stay within reach. The Mac window remains resizable.

Slide the left thumbstick sideways to steer. Slide the right thumbstick upward for gas and downward to brake. Keep holding down through a stop to reverse. Both sticks are analog and spring back when released. Stop near the gold pickup marker to collect a fare, then stop at the drop-off marker. The restart button returns the cab to its lane.

### Play on Mac

In Xcode, select the FogCity scheme and **My Mac (Mac Catalyst)**. Run to open the offline Marina game in a resizable desktop window. W or Up accelerates, S or Down brakes through a stop into reverse, and A/D or Left/Right steer. The Mac window displays the keyboard controls. iPhone and iPad use the two on-screen thumbsticks.

For a local Release bundle without a developer account, run from the repository root:

```sh
xcodebuild -project ios/FogCity.xcodeproj -scheme FogCity -configuration Release \
  -destination 'platform=macOS,variant=Mac Catalyst' -derivedDataPath "$output" \
  CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY=- build
open "$output/Build/Products/Release-maccatalyst/Fog City Marina.app"
```

Set `output` to a local build directory first. This produces an ad-hoc-signed app for local use with a macOS 15 (Sequoia) minimum. The Mac app uses bundled USDZ and sky assets and has no network client or server entitlement.

### Included in this slice

The playable road follows about 0.9 km of the game's Marina Boulevard street centerline. The native scene contains 66 Marina facades, terrain elevations, street trees, the Golden Gate Bridge, the Marin Headlands, the game's clear afternoon sky and the yellow convertible. Driving is confined to the Marina corridor. Citywide free roam, pedestrians, traffic, Bay FM, engine audio and web-game progression are future native work.

### Assets and verification

- [Native scene and HUD](FogCity/MarinaController.swift), [drive and fares](FogCity/MarinaDrive.swift), and [thumbsticks](FogCity/Thumbstick.swift).
- [Marina house exporter](Tools/marina-homes.mjs) calls the game's existing Marina frontage builder and compacts the surveyed [Marin Headlands](../waterfront/art/marin-elevation.md). [Scene baker](Tools/marina-scene.py) adds streets, terrain and trees from the city's [game tile data](../public/tiles/sf).
- [Cab and bridge exporter](Tools/convert-models.py) converts the existing game GLBs to USDZ. [Sky exporter](Tools/marina-sky.mjs) bakes the game's clear-weather shader into a static skybox.
- [Driving and fare unit tests](FogCityTests/MarinaDriveTests.swift) and [touch and rotation UI tests](FogCityUITests/MarinaUITests.swift) run from the FogCity scheme.

The USDZ files and skybox are checked in. Rebuilding them is optional. From the repository root, use the game's installed Node dependencies, Playwright Chromium and Blender 5.2. Choose a scratch directory outside the checkout.

```sh
node ios/Tools/marina-homes.mjs "$scratch/marina.json"
blender -b -P ios/Tools/marina-scene.py -- "$scratch/marina.json"
blender -b -P ios/Tools/convert-models.py
node ios/Tools/marina-sky.mjs
```

The committed project can be regenerated with `xcodegen generate --spec ios/project.yml`. The simulator build does not require a development team. App Store distribution and device signing are separate from this build.
