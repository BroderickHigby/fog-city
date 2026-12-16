import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// A taxi shift's stop and the chevrons along the streets to it, as the web game's markers.js and
/// fare-arrows.mjs draw them: a bright band on the road round the stop over a faint disc, a column
/// of light that reads from blocks away, a turning beacon, and the chevrons, in the pickup's green
/// or the drop's amber; at a pickup on empty pavements the game's stand-in rider on its halo. The
/// shapes are the game's own (fare-marks.fcm: export-scene.mjs exportFareMarks); where each piece
/// is and how strongly it shows is the drive's (FareMark after each tick), posed as markers.js
/// poses it (FareMarkPose). This only draws. The game's column glows additively; RealityKit blends it.
@MainActor
final class FareMarks {
    /// Everything of the marks is under this.
    let root = Entity()
    /// The stop's pieces, in both colours.
    private var pieces: [(piece: String, kind: String, entity: Entity)] = []
    private var standIn: Entity?
    /// A chevron to copy in each colour, and the copies made so far (the game draws nine at most).
    private var chevronModels: [String: Entity] = [:]
    private var chevrons: [String: [Entity]] = [:]
    /// Whether anything shows now.
    private var showing = false

    /// How many pieces the file gave (for the log).
    var count: Int { pieces.count + (standIn == nil ? 0 : 1) + chevronModels.count }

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
                if piece == "chevron" {
                    chevronModels[kind] = node
                } else {
                    node.components.set(OpacityComponent(opacity: 1))
                    root.addChild(node)
                    pieces.append((piece, kind, node))
                }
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
    /// shift's mark style (ShiftInfo.mark).
    func update(_ mark: FareMark?, style: FareMarkStyle?) {
        guard let mark, let style else {
            if showing { hideAll() }
            return
        }
        showing = true
        let pose = FareMarkPose(mark, style: style)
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
        for (kind, model) in chevronModels {
            var copies = chevrons[kind] ?? []
            let wanted = kind == pose.kind ? pose.chevrons : []
            while copies.count < wanted.count {
                let copy = model.clone(recursive: true)
                copy.name = "chevron-\(kind)-\(copies.count)"
                root.addChild(copy)
                copies.append(copy)
            }
            for (i, copy) in copies.enumerated() {
                if i < wanted.count {
                    copy.transform = Transform(matrix: wanted[i])
                    if !copy.isEnabled { copy.isEnabled = true }
                } else if copy.isEnabled {
                    copy.isEnabled = false
                }
            }
            chevrons[kind] = copies
        }
    }

    private func hideAll() {
        showing = false
        for (_, _, entity) in pieces { entity.isEnabled = false }
        standIn?.isEnabled = false
        for copies in chevrons.values { for copy in copies { copy.isEnabled = false } }
    }
}
