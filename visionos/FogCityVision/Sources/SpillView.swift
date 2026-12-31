import Foundation
import RealityKit
import FogCityDriveKit

/// The trash a struck litter bin spills (the web game's waterfront/knockables/spill-view.js: a tied
/// bag, paper cups, crumpled paper and a takeout box; the scene's bin-spill.fcm, a node a kind on its
/// base, in the view's own shapes and looks). Where each piece lies is the drive's (SpillPieces: the
/// "spill" events); this only draws, a model for each piece made the first time the drive tells it.
/// As in the game, the pieces take light and shade but cast no shadow.
@MainActor
final class SpillView {
    let root = Entity()
    private var pieces = SpillPieces()
    private var models: [String: Entity] = [:]
    private var shown: [Int: (kind: String, entity: Entity)] = [:]
    private let light: (Entity) -> Void

    init(scene: SceneManifest.Spill, dir: URL, builder: FCMeshBuilder, light: @escaping (Entity) -> Void) throws {
        root.name = "bin-spill"
        self.light = light
        let tree = try builder.entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file)), name: "bin-spill")
        for kind in scene.kinds {
            guard let node = tree.findEntity(named: kind) else {
                throw CocoaError(.fileReadCorruptFile, userInfo: [NSLocalizedDescriptionKey: "\(scene.file) lacks \(kind)"])
            }
            node.removeFromParent()
            models[kind] = node
        }
    }

    /// A tick's events: pieces newly loose or moved go where the drive says; those cleared away go.
    func take(_ events: [DriveEvent]) {
        let changes = pieces.take(events)
        if changes.isEmpty { return }
        for index in changes.hidden {
            shown.removeValue(forKey: index)?.entity.removeFromParent()
        }
        for index in changes.placed {
            guard let piece = pieces.pieces[index] else { continue }
            let entity: Entity
            if let made = shown[index], made.kind == piece.kind {
                entity = made.entity
            } else {
                shown.removeValue(forKey: index)?.entity.removeFromParent()
                guard let model = models[piece.kind] else { continue }
                entity = model.clone(recursive: true)
                entity.name = "spill:\(index)"
                light(entity)
                root.addChild(entity)
                shown[index] = (piece.kind, entity)
            }
            entity.transform = Transform(matrix: piece.matrix)
        }
    }

    /// A new drive: the bins stand full again.
    func clear() {
        pieces.clear()
        for (_, made) in shown { made.entity.removeFromParent() }
        shown.removeAll()
    }

    /// How many pieces lie about now.
    var count: Int { shown.count }
}
