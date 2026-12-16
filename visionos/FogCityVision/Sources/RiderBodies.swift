import Foundation
import RealityKit
import FogCityDriveKit

/// The bodies the game seats (waterfront/occupants RIDER_FILES), one file a body
/// (`rider-<body>.fcm`: export-scene.mjs exportRiders), each loaded once when first asked for and
/// kept: the fare's rider in the cab's curbside seat (node `rider`) and the F line's riders seated
/// and standing in its cars (nodes `streetcar-seated` and `streetcar-standing`) are clones of its
/// nodes, sharing its meshes and pictures.
@MainActor
final class RiderBodies {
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
