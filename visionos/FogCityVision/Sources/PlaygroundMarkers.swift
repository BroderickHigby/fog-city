import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The playground's markers on the street, as the web game's playground/view.js draws them: for each
/// thing to do along the drive a light column in its kind's colour (it reads from blocks away), a
/// ring on the road and a badge with the kind's letter and the thing's name over it; during a run
/// the gold target column and its ring. The shapes and the badges' pictures are the game's own
/// (playground.fcm: export-scene.mjs exportPlayground, the badges painted by view.js's own code:
/// capture-playground-badges.mjs); where each marker stands is the drive core's (playgroundInfo),
/// and how big and how strong each piece shows from the eye is view.js's update (PlaygroundMarks).
/// This only draws. The game's columns glow additively; RealityKit blends them.
@MainActor
final class PlaygroundMarkers {
    /// Everything of the markers is under this.
    let root = Entity()
    private struct Marker {
        var group: Entity
        var column: Entity
        var core: Entity
        var ring: Entity
        var badge: Entity
        var shown = true
    }
    private var markers: [String: Marker] = [:]
    private let target: (group: Entity, column: Entity, core: Entity, ring: Entity)
    private var marks: PlaygroundMarks

    /// How many markers stand (for the log).
    var count: Int { markers.count }

    /// `scene`: the file scene.json names, in `dir`; `info`: the drive core's markers and view.js's numbers.
    init(scene: SceneManifest.Playground, info: PlaygroundInfo, dir: URL) throws {
        root.name = "playground"
        let tree = try FCMeshBuilder().entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file)), name: "playground")
        func node(_ name: String) throws -> Entity {
            guard let found = tree.findEntity(named: name) else { throw CocoaError(.fileReadCorruptFile, userInfo: [NSLocalizedDescriptionKey: "the playground has no \(name): export the scene again"]) }
            return found
        }
        marks = PlaygroundMarks(info)
        for m in info.markers {
            let group = Entity()
            group.name = "playground-marker:\(m.id)"
            group.position = SIMD3(Float(m.x), Float(m.y), Float(m.z))
            let column = try node("column-\(m.kind)").clone(recursive: true)
            let core = try node("core-\(m.kind)").clone(recursive: true)
            let ring = try node("ring-\(m.kind)").clone(recursive: true)
            guard let badgeNode = scene.badges[m.id] else { continue }
            let badge = try node(badgeNode).clone(recursive: true)
            column.components.set(OpacityComponent(opacity: Float(scene.opacity.column)))
            core.components.set(OpacityComponent(opacity: Float(scene.opacity.core)))
            ring.components.set(OpacityComponent(opacity: Float(scene.opacity.ring)))
            // (a sprite faces the camera: the badge turns to the eye about its foot)
            badge.components.set(BillboardComponent())
            for piece in [column, core, ring, badge] { group.addChild(piece) }
            root.addChild(group)
            markers[m.id] = Marker(group: group, column: column, core: core, ring: ring, badge: badge)
        }
        let group = Entity()
        group.name = "playground-target"
        let column = try node("target-column").clone(recursive: true)
        let core = try node("target-core").clone(recursive: true)
        let ring = try node("target-ring").clone(recursive: true)
        column.components.set(OpacityComponent(opacity: Float(scene.target.column)))
        core.components.set(OpacityComponent(opacity: Float(scene.target.core)))
        ring.components.set(OpacityComponent(opacity: Float(scene.target.ring)))
        for piece in [column, core, ring] { group.addChild(piece) }
        group.isEnabled = false
        root.addChild(group)
        target = (group, column, core, ring)
    }

    /// A drawn frame of `dt` s: the eye in the game's frame and how the markers show now (the
    /// drive's playground text; nil shows them all, as before the first tick).
    func update(dt: Double, eye: SIMD3<Double>, shown: PlaygroundText.Shown?) {
        let drawn = marks.update(dt: dt, eye: eye, shown: shown ?? PlaygroundText.Shown())
        for (id, var m) in markers {
            let look = drawn.markers[id] ?? .hidden
            if m.shown != look.shown {
                m.group.isEnabled = look.shown
                m.shown = look.shown
                markers[id] = m
            }
            guard look.shown else { continue }
            let w = Float(look.width)
            m.column.scale = SIMD3(w, 1, w)
            m.core.scale = SIMD3(w, 1, w)
            if m.column.isEnabled != look.columns { m.column.isEnabled = look.columns; m.core.isEnabled = look.columns }
            m.ring.components.set(OpacityComponent(opacity: Float(min(max(look.ring, 0), 1))))
            m.badge.position = SIMD3(0, Float(look.badgeUp), 0)
            m.badge.scale = SIMD3(Float(look.badge.x), Float(look.badge.y), 1)
        }
        if let t = drawn.target {
            if !target.group.isEnabled { target.group.isEnabled = true }
            target.group.position = SIMD3(Float(t.at.x), Float(t.at.y), Float(t.at.z))
            let w = Float(t.width)
            target.column.scale = SIMD3(w, 1, w)
            target.core.scale = SIMD3(w, 1, w)
            target.ring.components.set(OpacityComponent(opacity: Float(min(max(t.ring, 0), 1))))
        } else if target.group.isEnabled {
            target.group.isEnabled = false
        }
    }
}
