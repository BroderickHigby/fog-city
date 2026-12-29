import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// A taxi shift's stop, as the web game's markers.js draws it: a bright band on the road round the
/// stop over a pool of light, a low curtain of light rising from the band, one soft beam that reads
/// from blocks away, and a turning beacon, in the pickup's green or the drop's warm gold; at a
/// pickup on empty pavements the game's stand-in rider on its halo. The shapes and the pictures of
/// the game's shaders are the game's own (fare-marks.fcm: export-scene.mjs exportFareMarks); where
/// each piece is and how strongly it shows is the drive's (FareMark after each tick), posed as
/// markers.js poses it (FareMarkPose), the beam turned to the eye. This only draws. The game's pool
/// and curtain add light; RealityKit blends them.
@MainActor
final class FareMarks {
    /// Everything of the marks is under this.
    let root = Entity()
    /// The stop's pieces, in both colours.
    private var pieces: [(piece: String, kind: String, entity: Entity)] = []
    private var standIn: Entity?
    /// Whether anything shows now.
    private var showing = false

    /// How many pieces the file gave (for the log).
    var count: Int { pieces.count + (standIn == nil ? 0 : 1) }

    /// `scene`: the file scene.json names, in `dir`. `light`: lights a new entity as the rest of the
    /// world is lit (the stand-in rider; the rest is unlit, as the game's is).
    init(scene: SceneManifest.Fare, dir: URL, light: (Entity) -> Void) throws {
        root.name = "fare-marks"
        let tree = try FCMeshBuilder().entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file)), name: "fare-marks")
        for kind in scene.kinds {
            for piece in scene.pieces {
                guard let node = tree.findEntity(named: "\(piece)-\(kind)") else {
                    say("the fare marks have no \(piece)-\(kind): export the scene again")
                    continue
                }
                node.removeFromParent()
                node.isEnabled = false
                node.components.set(OpacityComponent(opacity: 1))
                root.addChild(node)
                pieces.append((piece, kind, node))
            }
        }
        if let rider = tree.findEntity(named: scene.rider) {
            rider.removeFromParent()
            rider.isEnabled = false
            light(rider)
            root.addChild(rider)
            standIn = rider
        }
    }

    /// A drawn frame: the mark of the fare the drive has now (nil: none to make for), with the
    /// shift's mark style (ShiftInfo.mark), and the eye in the game's metres (the beam faces it).
    func update(_ mark: FareMark?, style: FareMarkStyle?, eye: SIMD3<Double>) {
        guard let mark, let style else {
            if showing { hideAll() }
            return
        }
        showing = true
        let pose = FareMarkPose(mark, style: style, eye: eye)
        for (piece, kind, entity) in pieces {
            guard kind == pose.kind, let placed = pose.pieces[piece] else {
                if entity.isEnabled { entity.isEnabled = false }
                continue
            }
            entity.transform = Transform(matrix: placed.matrix)
            entity.components.set(OpacityComponent(opacity: Float(min(max(placed.opacity, 0), 1))))
            if !entity.isEnabled { entity.isEnabled = true }
        }
        if let standIn {
            if let m = pose.standIn { standIn.transform = Transform(matrix: m) }
            if standIn.isEnabled != (pose.standIn != nil) { standIn.isEnabled = pose.standIn != nil }
        }
    }

    private func hideAll() {
        showing = false
        for (_, _, entity) in pieces { entity.isEnabled = false }
        standIn?.isEnabled = false
    }
}
