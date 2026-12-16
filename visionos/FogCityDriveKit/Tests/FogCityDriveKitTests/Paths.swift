import Foundation

/// Files of the repository the tests read (the app's resources, the scene exported by
/// visionos/tools/export-scene.mjs, and this target's fixtures).
enum Paths {
    static let visionos = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    static let resources = visionos.appendingPathComponent("FogCityVision/Resources")
    static let bundle = resources.appendingPathComponent("DriveCore.js")
    static let slice = resources.appendingPathComponent("embarcadero.slice.json")
    static let people = resources.appendingPathComponent("embarcadero.people.json")
    static let scene = resources.appendingPathComponent("Scene/embarcadero")
    static let fixtures = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("Fixtures")
}
