import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The fare's rider seated beside the driver while aboard, as the web game seats them
/// (waterfront/occupants): the body their id wears, posed by the game's own code in the cab's
/// curbside seat (node `rider` of `rider-<body>.fcm`: export-scene.mjs exportRiders, one file a
/// body, RiderBodies). A child of
/// the cab's sprung body at no offset, as the game adds its occupants to vehicle.js's body. A body
/// loads as soon as its rider is known (the game loads it while they wait at the kerb) and stays
/// loaded; it shows only while the rider is aboard (SeatedRider). This only draws. The rider
/// slowly looks about while seated, as the game's does (seat-pose.mjs pose: the head turned about
/// the cab's up by the scene's `look` of the seconds since they sat, counted by the drawn frames as
/// the game counts them): the body is skinned (RiderBodies.skinned) and its head joint turned each
/// frame. A scene without skins, or `lookAbout` false, holds the first seated frame's pose.
@MainActor
final class CabRider {
    let root = Entity()
    private let scene: SceneManifest.Rider
    private let files: RiderBodies
    private let lookAbout: Bool
    private var bodies: [Int: Entity] = [:]
    private var heads: [Int: (entity: ModelEntity, look: SkinFile.Look, joint: Int)] = [:]
    private var failed: Set<Int> = []
    private var shown: Int?
    /// Seconds since the shown rider sat (the game's rig.time).
    private var seated = 0.0

    /// `scene`: the scene's seated bodies, loaded by `files` (lit as the rest of the world is).
    /// `lookAbout`: the rider's head turns as the game's does.
    init(scene: SceneManifest.Rider, files: RiderBodies, lookAbout: Bool = true) {
        self.scene = scene
        self.files = files
        self.lookAbout = lookAbout
        root.name = "cab-rider"
    }

    /// A drawn frame, with the drive's frame after the last tick; `dt`: the seconds this frame
    /// draws (0 while paused).
    func update(_ frame: DriveFrame, dt: Double) {
        // (the body loads while its rider waits, comes to the cab or rides)
        if let look = frame.riderLook, scene.byLook.indices.contains(look), scene.bodies.indices.contains(scene.byLook[look]) {
            _ = body(scene.byLook[look])
        }
        let want = SeatedRider.body(frame, byLook: scene.byLook)
        if want != shown {
            if let was = shown { bodies[was]?.isEnabled = false }
            shown = nil
            // (occupants/index.js update: a body newly shown starts its look from 0)
            seated = 0
            if let want, let entity = body(want) {
                entity.isEnabled = true
                shown = want
            }
        }
        // (seat-pose.mjs pose(rig, 0, dt): rig.time += dt, then the head turned by the look at that time)
        guard let shown, let head = heads[shown], let look = scene.look else { return }
        seated += max(0, dt)
        let q = SkinFile.turn(head.look, angle: look.angle(at: seated))
        var joints = head.entity.jointTransforms
        guard joints.indices.contains(head.joint) else { return }
        joints[head.joint].rotation = simd_quatf(ix: Float(q.imag.x), iy: Float(q.imag.y), iz: Float(q.imag.z), r: Float(q.real))
        head.entity.jointTransforms = joints
    }

    private func body(_ i: Int) -> Entity? {
        if let entity = bodies[i] { return entity }
        guard !failed.contains(i), scene.bodies.indices.contains(i) else { return nil }
        if lookAbout, scene.look != nil, let skinned = files.skinned(i, scene.node) {
            skinned.entity.isEnabled = false
            root.addChild(skinned.entity)
            bodies[i] = skinned.entity
            heads[i] = skinned
            return skinned.entity
        }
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
