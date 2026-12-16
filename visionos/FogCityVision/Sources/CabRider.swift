import Foundation
import RealityKit
import FogCityDriveKit

/// The fare's rider seated beside the driver while aboard, as the web game seats them
/// (waterfront/occupants): the body their id wears, posed by the game's own code in the cab's
/// curbside seat (node `rider` of `rider-<body>.fcm`: export-scene.mjs exportRiders, one file a
/// body, RiderBodies). A child of
/// the cab's sprung body at no offset, as the game adds its occupants to vehicle.js's body. A body
/// loads as soon as its rider is known (the game loads it while they wait at the kerb) and stays
/// loaded; it shows only while the rider is aboard (SeatedRider). This only draws. The game's
/// rider slowly looks about while seated; this body holds its first seated frame's pose.
@MainActor
final class CabRider {
    let root = Entity()
    private let scene: SceneManifest.Rider
    private let files: RiderBodies
    private var bodies: [Int: Entity] = [:]
    private var failed: Set<Int> = []
    private var shown: Int?

    /// `scene`: the scene's seated bodies, loaded by `files` (lit as the rest of the world is).
    init(scene: SceneManifest.Rider, files: RiderBodies) {
        self.scene = scene
        self.files = files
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
        // (the body's file has the F line's poses too: only its node `rider` sits in the cab)
        guard let entity = files.node(i, scene.node) else {
            failed.insert(i)
            say("the rider's body \(scene.bodies[i].file) has no \(scene.node)")
            return nil
        }
        entity.isEnabled = false
        root.addChild(entity)
        bodies[i] = entity
        return entity
    }
}
