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
///
/// Getting in and out (`boards`): while the drive's boarding poses the rider (BoardingPose, the
/// game's own waterfront/boarding in the drive core: to the rear door, the door pulled open, in and
/// seated; at the drop out over the side), the same skinned body shows with every joint where the
/// boarding put it, the top joint in the cab body's frame as the game's occupants hang. Then the
/// seat takes over with the body back in its seated pose.
@MainActor
final class CabRider {
    let root = Entity()
    private let scene: SceneManifest.Rider
    private let files: RiderBodies
    private let lookAbout: Bool
    private let boards: Bool
    private var bodies: [Int: Entity] = [:]
    private var skins: [Int: RiderBodies.Skinned] = [:]
    private var failed: Set<Int> = []
    /// The body drawn, the one the seat shows, and those whose joints the boarding moved last.
    private var shown: Int?
    private var seat: Int?
    private var moved: Set<Int> = []
    /// Seconds since the shown rider sat (the game's rig.time).
    private var seated = 0.0

    /// `scene`: the scene's seated bodies, loaded by `files` (lit as the rest of the world is).
    /// `lookAbout`: the rider's head turns as the game's does. `boards`: the rider is drawn getting
    /// in and out as the drive's boarding poses them.
    init(scene: SceneManifest.Rider, files: RiderBodies, lookAbout: Bool = true, boards: Bool = true) {
        self.scene = scene
        self.files = files
        self.lookAbout = lookAbout
        self.boards = boards
        root.name = "cab-rider"
    }

    /// A drawn frame, with the drive's frame after the last tick and the rider getting in or out
    /// as this frame draws them (nil while no one is); `dt`: the seconds this frame draws (0 while paused).
    func update(_ frame: DriveFrame, dt: Double, boarding: BoardingPose? = nil) {
        // (the body loads while its rider waits, comes to the cab or rides)
        if let look = frame.riderLook, scene.byLook.indices.contains(look), scene.bodies.indices.contains(scene.byLook[look]) {
            _ = body(scene.byLook[look])
        }
        // (main.js: the boarding has the body while the rider gets in or out; the seat, once aboard)
        var posing: (BoardingPose, RiderBodies.Skinned)?
        if boards, let boarding, body(boarding.body) != nil, let skin = skins[boarding.body], skin.joints.count == boarding.joints.count {
            posing = (boarding, skin)
        }
        let seatWants = posing == nil ? SeatedRider.body(frame, byLook: scene.byLook) : nil
        // (occupants/index.js update: a body newly shown in the seat starts its look from 0)
        if seatWants != seat { seat = seatWants; seated = 0 }
        let want = posing?.0.body ?? seatWants
        if want != shown {
            if let was = shown { bodies[was]?.isEnabled = false }
            shown = nil
            if let want, let entity = body(want) {
                entity.isEnabled = true
                shown = want
            }
        }
        if let posing {
            let (now, skin) = posing
            place(skin, by: now)
            moved.insert(now.body)
            return
        }
        guard let shown else { return }
        // (back in the seat: the seated pose the skin was taken in)
        if moved.contains(shown), let skin = skins[shown] {
            skin.entity.jointTransforms = skin.rests
            moved.remove(shown)
        }
        // (seat-pose.mjs pose(rig, 0, dt): rig.time += dt, then the head turned by the look at that time)
        guard lookAbout, let head = skins[shown], let look = scene.look else { return }
        seated += max(0, dt)
        let q = SkinFile.turn(head.look, angle: look.angle(at: seated))
        var joints = head.entity.jointTransforms
        guard joints.indices.contains(head.joint) else { return }
        joints[head.joint].rotation = simd_quatf(ix: Float(q.imag.x), iy: Float(q.imag.y), iz: Float(q.imag.z), r: Float(q.real))
        head.entity.jointTransforms = joints
    }

    /// Every joint of the skinned body where the boarding put it: each in its parent's frame, the
    /// top joint from the cab body's frame into the entity's.
    private func place(_ skin: RiderBodies.Skinned, by pose: BoardingPose) {
        var joints = skin.entity.jointTransforms
        for (k, bone) in pose.joints.enumerated() where joints.indices.contains(skin.joints[k]) {
            var place = Transform(scale: SIMD3<Float>(Float(bone.scale.x), Float(bone.scale.y), Float(bone.scale.z)),
                                  rotation: simd_normalize(simd_quatf(ix: Float(bone.turn.x), iy: Float(bone.turn.y), iz: Float(bone.turn.z), r: Float(bone.turn.w))),
                                  translation: SIMD3<Float>(Float(bone.position.x), Float(bone.position.y), Float(bone.position.z)))
            if skin.tops.contains(k) { place = Transform(matrix: skin.unplace * place.matrix) }
            joints[skin.joints[k]] = place
        }
        skin.entity.jointTransforms = joints
    }

    private func body(_ i: Int) -> Entity? {
        if let entity = bodies[i] { return entity }
        guard !failed.contains(i), scene.bodies.indices.contains(i) else { return nil }
        if (lookAbout && scene.look != nil) || boards, let skinned = files.skinned(i, scene.node) {
            skinned.entity.isEnabled = false
            root.addChild(skinned.entity)
            bodies[i] = skinned.entity
            skins[i] = skinned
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
