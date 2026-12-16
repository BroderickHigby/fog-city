import Foundation
import RealityKit
import FogCityDriveKit

/// The fare's rider seated beside the driver while aboard, as the web game seats them
/// (waterfront/occupants): the body their id wears, posed by the game's own code in the cab's
/// curbside seat (`rider-<body>.fcm`: export-scene.mjs exportRiders, one file a body). A child of
/// the cab's sprung body at no offset, as the game adds its occupants to vehicle.js's body. A body
/// loads as soon as its rider is known (the game loads it while they wait at the kerb) and stays
/// loaded; it shows only while the rider is aboard (SeatedRider). This only draws. The game's
/// rider slowly looks about while seated; this body holds its first seated frame's pose.
@MainActor
final class CabRider {
    let root = Entity()
    private let scene: SceneManifest.Rider
    private let dir: URL
    private let light: (Entity) -> Void
    private var bodies: [Int: Entity] = [:]
    private var failed: Set<Int> = []
    private var shown: Int?

    /// `scene`: the scene's seated bodies, their files in `dir`. `light`: lights a new entity as the
    /// rest of the world is lit.
    init(scene: SceneManifest.Rider, dir: URL, light: @escaping (Entity) -> Void) {
        self.scene = scene
        self.dir = dir
        self.light = light
        root.name = "cab-rider"
    }

    /// A drawn frame, with the drive's frame after the last tick.
    func update(_ frame: DriveFrame) {
        // (the body loads while its rider waits, comes to the cab or rides)
        if let look = frame.riderLook, scene.byLook.indices.contains(look), scene.bodies.indices.contains(scene.byLook[look]) {
            _ = body(scene.byLook[look])
        }
        let want = SeatedRider.body(frame, byLook: scene.byLook)
        guard want != shown else { return }
        if let was = shown { bodies[was]?.isEnabled = false }
        shown = nil
        if let want, let entity = body(want) {
            entity.isEnabled = true
            shown = want
        }
    }

    private func body(_ i: Int) -> Entity? {
        if let entity = bodies[i] { return entity }
        guard !failed.contains(i), scene.bodies.indices.contains(i) else { return nil }
        let file = scene.bodies[i].file
        do {
            let entity = try FCMeshBuilder().entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(file)), name: "rider:\(i)")
            entity.isEnabled = false
            light(entity)
            root.addChild(entity)
            bodies[i] = entity
            return entity
        } catch {
            failed.insert(i)
            say("could not load the rider's body \(file): \(error)")
            return nil
        }
    }
}
