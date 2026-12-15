// swift-tools-version:6.0
// The visionOS drive's logic, kept out of the app so it builds and tests on a Mac without a headset:
// the JavaScriptCore bridge to the game's own driving code, the fixed-step clock, the cockpit rig
// (steady horizon, recenter), comfort, controls, and the scene and mesh readers.
import PackageDescription

let package = Package(
    name: "FogCityDriveKit",
    platforms: [.macOS(.v15), .visionOS(.v2)],
    products: [.library(name: "FogCityDriveKit", targets: ["FogCityDriveKit"])],
    targets: [
        .target(name: "FogCityDriveKit"),
        .testTarget(name: "FogCityDriveKitTests", dependencies: ["FogCityDriveKit"], exclude: ["Fixtures"]),
    ],
    swiftLanguageModes: [.v5]
)
