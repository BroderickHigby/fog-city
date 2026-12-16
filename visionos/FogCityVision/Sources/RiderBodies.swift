import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The bodies the game seats (waterfront/occupants RIDER_FILES), one file a body
/// (`rider-<body>.fcm`: export-scene.mjs exportRiders), each loaded once when first asked for and
/// kept: the fare's rider in the cab's curbside seat (node `rider`) and the F line's riders seated
/// and standing in its cars (nodes `streetcar-seated` and `streetcar-standing`) are clones of its
/// nodes, sharing its meshes and pictures. The cab's rider can be skinned instead (skinned), so
/// that its head turns as the game's seated rider looks about, and the whole body moves as the
/// game's boarding moves it getting into and out of the cab.
@MainActor
final class RiderBodies {
    /// A body skinned by its skin file, its joints as the entity names them.
    struct Skinned {
        let entity: ModelEntity
        /// The joint the seated rider looks about with, and the entity's index for it.
        let look: SkinFile.Look
        let joint: Int
        /// The entity's joint for each of the skin's joints, in the skin's order.
        let joints: [Int]
        /// The skin's joints with no parent (their places are in the frame the skin is drawn in).
        let tops: Set<Int>
        /// The entity's joints as made: the seated pose the skin was taken in.
        let rests: [Transform]
        /// From the frame the skin is drawn in (the cab's sprung body) to the entity's own.
        let unplace: simd_float4x4
    }

    private let scene: SceneManifest.Rider
    private let dir: URL
    private let light: (Entity) -> Void
    private var trees: [Int: Entity] = [:]
    private var failed: Set<Int> = []

    /// `scene`: the scene's seated bodies, their files in `dir`. `light`: lights a new entity as the
    /// rest of the world is lit.
    init(scene: SceneManifest.Rider, dir: URL, light: @escaping (Entity) -> Void) {
        self.scene = scene
        self.dir = dir
        self.light = light
    }

    /// How many bodies the scene has.
    var count: Int { scene.bodies.count }

    /// A new copy of node `name` of body `i` (its place in the scene's bodies), not yet in any
    /// scene; nil if the body or the node is not there.
    func node(_ i: Int, _ name: String) -> Entity? {
        guard let tree = tree(i), let node = tree.children.first(where: { $0.name == name }) else { return nil }
        let copy = node.clone(recursive: true)
        copy.name = "\(name):\(i)"
        return copy
    }

    /// Body `i`'s node `name` skinned (its skin file, `rider-<body>.skin`: SkinFile), not yet in
    /// any scene, with its joints as the entity's `jointTransforms` name them; nil if the body has
    /// no skin or it cannot be made (then the posed node is drawn as it is).
    func skinned(_ i: Int, _ name: String) -> Skinned? {
        guard scene.bodies.indices.contains(i), let skinName = scene.bodies[i].skin else { return nil }
        do {
            let file = try FCMeshFile(contentsOf: dir.appendingPathComponent(scene.bodies[i].file))
            let skin = try SkinFile(contentsOf: dir.appendingPathComponent(skinName))
            guard let node = file.header.nodes.first(where: { $0.name == name }), let look = skin.header.look else { return nil }
            let materials = try FCMeshBuilder().materials(for: file)
            let mesh = try FCMeshBuilder.skinnedMesh(for: node, in: file, skin: skin, id: "\(name):\(i)")
            let entity = ModelEntity(mesh: mesh, materials: node.parts.map { materials[$0.material] })
            entity.name = "\(name):\(i)"
            entity.transform = Transform(matrix: node.transform)
            // (the entity's joints by its own names: RealityKit may give a joint's name with its path)
            let names = entity.jointNames
            let at = { (name: String, k: Int) -> Int? in
                names.firstIndex(where: { $0 == name || $0.hasSuffix("/" + name) }) ?? (names.count == skin.header.joints.count ? k : nil)
            }
            guard let joint = at(look.name, look.joint) else {
                say("the rider's body \(scene.bodies[i].file) has no joint \(look.name) to look about with")
                return nil
            }
            var joints: [Int] = []
            for (k, j) in skin.header.joints.enumerated() {
                guard let e = at(j.name, k) else {
                    say("the rider's body \(scene.bodies[i].file) has no joint \(j.name)")
                    return nil
                }
                joints.append(e)
            }
            let tops = Set(skin.header.joints.indices.filter { skin.header.joints[$0].parent < 0 })
            light(entity)
            return Skinned(entity: entity, look: look, joint: joint, joints: joints, tops: tops, rests: entity.jointTransforms,
                           unplace: node.transform.inverse)
        } catch {
            say("could not skin the rider's body \(scene.bodies[i].file): \(error)")
            return nil
        }
    }

    private func tree(_ i: Int) -> Entity? {
        if let tree = trees[i] { return tree }
        guard !failed.contains(i), scene.bodies.indices.contains(i) else { return nil }
        let file = scene.bodies[i].file
        do {
            let tree = try FCMeshBuilder().entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(file)), name: "rider-body:\(i)")
            light(tree)
            trees[i] = tree
            return tree
        } catch {
            failed.insert(i)
            say("could not load the rider's body \(file): \(error)")
            return nil
        }
    }
}
