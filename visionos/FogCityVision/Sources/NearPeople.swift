import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The people nearest the cab as the web game draws those nearest its camera (waterfront/promenade/
/// view.js's near tier): not the humanoid figure everyone further off is (PeopleFigures) but one of
/// the game's skinned crowd bodies, its bones moved by the clips its PlayerBodies plays. Who has a
/// body, which clips weigh on it and how, where it stands and the way it faces are the game's own
/// CrowdHumans and PlayerBodies in the drive core; the bones are posed from the scene's clips as
/// three.js's mixer poses them, the shoes kept on the floor as the game's HumanFeet keeps them and
/// the head turned to a passing cab as glances.mjs turns it (NearPoser, on the game's thread). This
/// only draws: each body is its rider's file (`rider-<body>.fcm`, node `rider`) skinned by its
/// skin, one mesh a body shared by everyone wearing it; each person's model takes its pose through
/// `jointTransforms`. The nearest people stand on the soft shadow the system grounds them with,
/// as the game draws a contact shadow under each. A jogger wears one of the view's runner bodies
/// (promenade/runners: `runner-<id>.fcm`, its own node), drawn the same way. Not here: the game's
/// dyed clothes (one of seven dyes a person, wardrobe.mjs, a shader the app cannot run: everyone
/// wearing a body is dressed in its own colours), portraits, market bags and the hand-over of a
/// fare's rider to the cab.
@MainActor
final class NearPeople {
    private struct Model {
        let mesh: MeshResource
        let materials: [RealityKit.Material]
        /// The entity's joint for each of the skin's joints (RealityKit may name a joint with its path).
        let joints: [Int]
    }
    private struct Person {
        let entity: ModelEntity
        let body: Int
        var unseen: Int
    }

    /// Everyone drawn is under this.
    let root = Entity()
    private let scene: SceneManifest.NearBodies
    private let dir: URL
    private let light: (Entity) -> Void
    private var models: [Int: Model] = [:]
    private var failed: Set<Int> = []
    private var people: [Int: Person] = [:]
    private var shown: Set<Int> = []
    /// A model not drawn for this many frames is let go (the game keeps a body until its sweep).
    static let keepFrames = 600

    /// How many people are drawn as bodies now.
    var count: Int { shown.count }
    /// How many bodies have their mesh made.
    var made: Int { models.count }

    /// `scene`: the scene's near bodies, their files in `dir`. `light`: lights a new entity as the rest of the world is lit.
    init(scene: SceneManifest.NearBodies, dir: URL, light: @escaping (Entity) -> Void) {
        self.scene = scene
        self.dir = dir
        self.light = light
        root.name = "near-people"
    }

    /// Makes each body's mesh ahead of the drive, a body a call (so that the first people near the
    /// cab do not wait for theirs); false once all are made.
    func preload(_ i: Int) -> Bool {
        guard scene.bodies.indices.contains(i) else { return false }
        _ = model(i)
        return i + 1 < scene.bodies.count
    }

    /// A drawn frame: the near bodies where the drive has them, each posed, and the rest hidden.
    func update(_ poses: [NearPose]) {
        var seen: Set<Int> = []
        for pose in poses {
            guard let model = model(pose.body) else { continue }
            var person: Person
            if let had = people[pose.id], had.body == pose.body {
                person = had
            } else {
                people[pose.id]?.entity.removeFromParent()
                let entity = ModelEntity(mesh: model.mesh, materials: model.materials)
                entity.name = "near:\(pose.id)"
                // (view.js: `shadows.add(x,y,z,w.heading,.62,.5)` under each body)
                entity.components.set(GroundingShadowComponent(castsShadow: true))
                light(entity)
                root.addChild(entity)
                person = Person(entity: entity, body: pose.body, unseen: 0)
            }
            person.unseen = 0
            people[pose.id] = person
            // (PlayerBodies: `root.position.set(x,y,z)`, `root.rotation.set(0,-body.yaw,0)`; HumanFeet lifts the body within it)
            person.entity.transform = Transform(scale: SIMD3(repeating: 1), rotation: simd_quatf(angle: Float(-pose.yaw), axis: SIMD3(0, 1, 0)),
                                                translation: SIMD3<Float>(Float(pose.position.x), Float(pose.position.y), Float(pose.position.z)))
            var joints = person.entity.jointTransforms
            if joints.count >= model.joints.count, model.joints.count == pose.joints.count {
                for (j, bone) in pose.joints.enumerated() {
                    joints[model.joints[j]] = Transform(scale: SIMD3<Float>(Float(bone.scale.x), Float(bone.scale.y), Float(bone.scale.z)),
                                                        rotation: simd_normalize(simd_quatf(ix: Float(bone.turn.x), iy: Float(bone.turn.y), iz: Float(bone.turn.z), r: Float(bone.turn.w))),
                                                        translation: SIMD3<Float>(Float(bone.position.x), Float(bone.position.y), Float(bone.position.z)))
                }
                person.entity.jointTransforms = joints
            }
            if !person.entity.isEnabled { person.entity.isEnabled = true }
            seen.insert(pose.id)
        }
        for id in shown.subtracting(seen) { people[id]?.entity.isEnabled = false }
        shown = seen
        // (and one long gone is let go)
        for (id, person) in people where !seen.contains(id) {
            if person.unseen + 1 > Self.keepFrames {
                person.entity.removeFromParent()
                people[id] = nil
            } else {
                people[id]?.unseen = person.unseen + 1
            }
        }
    }

    /// Body `i`'s shared skinned mesh, its materials and its joints, made the first time it is asked for.
    private func model(_ i: Int) -> Model? {
        if let model = models[i] { return model }
        guard !failed.contains(i), scene.bodies.indices.contains(i) else { return nil }
        let body = scene.bodies[i], nodeName = body.node ?? scene.node
        do {
            let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(body.file))
            let skin = try SkinFile(contentsOf: dir.appendingPathComponent(body.skin))
            guard let node = file.header.nodes.first(where: { $0.name == nodeName }) else {
                failed.insert(i)
                say("the near body \(body.file) has no \(nodeName)")
                return nil
            }
            let materials = try FCMeshBuilder().materials(for: file)
            let mesh = try FCMeshBuilder.skinnedMesh(for: node, in: file, skin: skin, id: "near-body:\(i)")
            // (the entity's joints by the skin's names: RealityKit may give a joint's name with its path)
            let probe = ModelEntity(mesh: mesh, materials: [])
            let names = probe.jointNames
            var joints: [Int] = []
            for (k, joint) in skin.header.joints.enumerated() {
                if let at = names.firstIndex(where: { $0 == joint.name || $0.hasSuffix("/" + joint.name) }) { joints.append(at) }
                else if names.count == skin.header.joints.count { joints.append(k) }
                else {
                    failed.insert(i)
                    say("the near body \(body.file) has no joint \(joint.name); those who wear it stay figures")
                    return nil
                }
            }
            let model = Model(mesh: mesh, materials: node.parts.map { materials[$0.material] }, joints: joints)
            models[i] = model
            return model
        } catch {
            failed.insert(i)
            say("could not make the near body \(body.file): \(error)")
            return nil
        }
    }
}
