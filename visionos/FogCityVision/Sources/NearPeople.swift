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
/// wearing a body is dressed in its own colours), portraits and the hand-over of a fare's rider to
/// the cab. One who carries a canvas tote (every third plaza walker, some on the wharf) has the
/// game's own sewn bag (the scene's totes, market-bags.js) hung from the hand on their side where
/// NearPoser puts it (NearTote), casting its shadow as the game's does. One who cheers a cab going
/// by fast, or films it, has the arms raised as gestures.mjs raises them (NearPoser, GesturePose),
/// and one filming holds up the game's phone (the scene's phone, view.js's) where the kit puts it.
/// Marina Green's visitors are near bodies too (the crowd's bodies and the runners', and
/// `visitor-<id>.fcm` for the one the riders leave out), their push-ups, dances, laughs, hugs and
/// kisses laid over the clips as green-poses.js lays them (NearPoser, GreenPose).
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
        /// Their tote (made the first time they carry it, in their colour), shown while they carry it.
        var tote: Entity? = nil
        /// Their phone (made the first time they film), shown while they film.
        var phone: Entity? = nil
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
    /// The scene's totes, a colour each (nil until asked for; empty when the file could not be read).
    private var toteModels: [Entity]?
    /// The scene's phone (nil until asked for; an empty list when the file could not be read).
    private var phoneModels: [Entity]?
    /// A model not drawn for this many frames is let go (the game keeps a body until its sweep).
    static let keepFrames = 600

    /// How many people are drawn as bodies now.
    var count: Int { shown.count }
    /// How many of them carry a tote now.
    private(set) var totes = 0
    /// How many of them film the cab on a phone now.
    private(set) var films = 0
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
        var carried = 0, filming = 0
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
            // (view.js: `if(w.tote)bags.add(w,humans.rootOf(rigId));`, the bag where NearPoser hung it)
            if let tote = pose.tote {
                if person.tote == nil { person.tote = bag(tote.colour) }
                if let bag = person.tote {
                    bag.transform = Transform(matrix: tote.transform)
                    if !bag.isEnabled { bag.isEnabled = true }
                    carried += 1
                }
            } else if let bag = person.tote, bag.isEnabled {
                bag.isEnabled = false
            }
            // (view.js: `phones.setMatrixAt(films++,phoneAt)`, where gestures.mjs holds it between the filming hands)
            if let held = pose.phone {
                if person.phone == nil { person.phone = handset() }
                if let shown = person.phone {
                    shown.transform = Transform(matrix: GesturePose.single(held))
                    if !shown.isEnabled { shown.isEnabled = true }
                    filming += 1
                }
            } else if let shown = person.phone, shown.isEnabled {
                shown.isEnabled = false
            }
            people[pose.id] = person
            seen.insert(pose.id)
        }
        totes = carried
        films = filming
        for id in shown.subtracting(seen) {
            people[id]?.entity.isEnabled = false
            people[id]?.tote?.isEnabled = false
            people[id]?.phone?.isEnabled = false
        }
        shown = seen
        // (and one long gone is let go)
        for (id, person) in people where !seen.contains(id) {
            if person.unseen + 1 > Self.keepFrames {
                person.entity.removeFromParent()
                person.tote?.removeFromParent()
                person.phone?.removeFromParent()
                people[id] = nil
            } else {
                people[id]?.unseen = person.unseen + 1
            }
        }
    }

    /// A new tote in colour `k` (NearTote.colours), under the root; nil without the scene's totes.
    private func bag(_ k: Int) -> Entity? {
        if toteModels == nil {
            toteModels = []
            if let totes = scene.totes {
                do {
                    let tree = try FCMeshBuilder().entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(totes.file)), name: "totes")
                    var made: [Entity] = []
                    for name in totes.nodes {
                        guard let node = tree.findEntity(named: name) else { throw CocoaError(.fileReadCorruptFile) }
                        made.append(node)
                    }
                    toteModels = made
                } catch {
                    say("could not make the totes \(totes.file): \(error); the near people carry none")
                }
            }
        }
        guard let models = toteModels, models.indices.contains(k) else { return nil }
        let bag = models[k].clone(recursive: true)
        bag.name = "tote"
        // (market-bags.js: `mesh.castShadow=true`)
        bag.components.set(GroundingShadowComponent(castsShadow: true))
        light(bag)
        root.addChild(bag)
        return bag
    }

    /// A new phone under the root; nil without the scene's phone.
    private func handset() -> Entity? {
        if phoneModels == nil {
            phoneModels = []
            if let phone = scene.phone {
                do {
                    let tree = try FCMeshBuilder().entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(phone.file)), name: "phone")
                    guard let node = tree.findEntity(named: phone.node) else { throw CocoaError(.fileReadCorruptFile) }
                    phoneModels = [node]
                } catch {
                    say("could not make the phone \(phone.file): \(error); the near people film with none")
                }
            }
        }
        guard let model = phoneModels?.first else { return nil }
        let made = model.clone(recursive: true)
        made.name = "phone"
        // (view.js's phones cast no shadow)
        light(made)
        root.addChild(made)
        return made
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
