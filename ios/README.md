# Fog City Marina for iPhone, iPad and Mac

On iPhone, play in landscape with either side up. On iPad, the game fills a wide window. In a tall window, it centers a 4:3 landscape view so the accelerator and steering stick stay within reach. The Mac window remains resizable.

Open [FogCity.xcodeproj](FogCity.xcodeproj) in Xcode, select the FogCity scheme and an iPhone or iPad simulator, and run. The application uses UIKit and RealityKit in non-AR mode. Its bundled Marina Boulevard scene works offline. The deployment target is iOS 18.

Slide the left thumbstick sideways to steer. Slide the right thumbstick upward for gas and downward to brake. Keep holding down through a stop to reverse. Both sticks are analog and spring back when released. Stop near the gold pickup marker to collect a fare, then stop at the drop-off marker. The restart button returns the cab to its lane.

## Play on Mac

In Xcode, select the FogCity scheme and **My Mac (Mac Catalyst)**. Run to open the offline Marina game in a resizable desktop window. W or Up accelerates, S or Down brakes through a stop into reverse, and A/D or Left/Right steer. The Mac window displays the keyboard controls. iPhone and iPad use the two on-screen thumbsticks.

For a local Release bundle without a developer account, run from the repository root:

```sh
xcodebuild -project ios/FogCity.xcodeproj -scheme FogCity -configuration Release \
  -destination 'platform=macOS,variant=Mac Catalyst' -derivedDataPath "$output" \
  CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY=- build
open "$output/Build/Products/Release-maccatalyst/Fog City Marina.app"
```

Set `output` to a local build directory first. This produces an ad-hoc-signed app for local use with a macOS 15 (Sequoia) minimum. The Mac app uses bundled USDZ and sky assets and has no network client or server entitlement.

## Included in this slice

The playable road follows about 0.9 km of the game's Marina Boulevard street centerline. The native scene contains 66 Marina facades, terrain elevations, street trees, the Golden Gate Bridge, the Marin Headlands, the game's clear afternoon sky and the yellow convertible. Driving is confined to the Marina corridor. Citywide free roam, pedestrians, traffic, Bay FM, engine audio and web-game progression are future native work.

## Assets and verification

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
