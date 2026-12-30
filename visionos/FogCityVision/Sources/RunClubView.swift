import Foundation
import RealityKit
import FogCityDriveKit

/// The Marina run club's coffee truck, its board, the club's chalkboard and the lead runner's towel
/// and bottles (the web game's waterfront/marina-trail/run-club.js; the scene's run-club.fcm, each a
/// node about its own base, already turned as it stands). Where each stands or lies is the drive's
/// (RunClubThings: their places, the "knock" events that move them, the bench that hides the towel);
/// this only draws. The club's runners are near bodies (NearPeople).
@MainActor
final class RunClubView {
    let root = Entity()
    private var things: RunClubThings
    private var entities: [String: Entity] = [:]

    init(scene: SceneManifest.RunClub, dir: URL, builder: FCMeshBuilder, light: (Entity) -> Void) throws {
        root.name = "run-club"
        things = RunClubThings(scene)
        let tree = try builder.entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file)), name: "run-club")
        for name in scene.things.map(\.node) + [scene.towel.node] {
            guard let node = tree.findEntity(named: name) else {
                throw CocoaError(.fileReadCorruptFile, userInfo: [NSLocalizedDescriptionKey: "\(scene.file) lacks \(name)"])
            }
            node.removeFromParent()
            node.forEachModel { $0.components.set(GroundingShadowComponent(castsShadow: true)) }
            light(node)
            root.addChild(node)
            entities[name] = node
        }
        place(Set(entities.keys))
    }

    /// A tick's events: a struck thing goes where the drive says, and the towel with the bench.
    func take(_ events: [DriveEvent]) {
        let moved = things.take(events)
        if !moved.isEmpty { place(moved) }
    }

    /// A new drive: every thing stands at its place, the towel on the bench.
    func standAll() {
        things.standAll()
        place(Set(entities.keys))
    }

    private func place(_ nodes: Set<String>) {
        for name in nodes {
            guard let entity = entities[name] else { continue }
            if name == things.towel {
                entity.isEnabled = things.towelShown
            }
            if let matrix = things.matrix(name) {
                entity.transform = Transform(matrix: matrix)
            }
        }
    }
}
