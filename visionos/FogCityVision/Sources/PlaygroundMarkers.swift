import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The playground's markers on the street, as the web game's playground/view.js draws them: for each
/// thing to do along the drive a light beam in its kind's colour (light-beam.js: brightest along its
/// middle, clear at its sides, fading out toward the top; it reads from blocks away and is gone near
/// the marker), a ring on the road and a badge with the kind's letter and the thing's name over it
/// (shown near the marker, or from the air); during a run the target's beam and ring. The shapes, the
/// beam's light and the badges' pictures are the game's own (playground.fcm: export-scene.mjs
/// exportPlayground, the badges painted by view.js's own code: capture-playground-badges.mjs); where
/// each marker stands is the drive core's (playgroundInfo), and how big and how strong each piece
/// shows from the eye is view.js's update (PlaygroundMarks). The game's beam is a cylinder whose
/// shader lights the middle as seen; here it is a strip with that light in its picture, turned to the
/// eye about the vertical each frame. This only draws.
@MainActor
final class PlaygroundMarkers {
    /// Everything of the markers is under this.
    let root = Entity()
    private struct Marker {
        var group: Entity
        var beam: Entity
        var ring: Entity
        var badge: Entity
        var foot: SIMD3<Double>
        var shown = true
    }
    private var markers: [String: Marker] = [:]
    private let target: (group: Entity, beam: Entity, ring: Entity)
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
            let beam = try node("beam-\(m.kind)").clone(recursive: true)
            let ring = try node("ring-\(m.kind)").clone(recursive: true)
            guard let badgeNode = scene.badges[m.id] else { continue }
            let badge = try node(badgeNode).clone(recursive: true)
            beam.components.set(OpacityComponent(opacity: 0))
            ring.components.set(OpacityComponent(opacity: Float(scene.opacity.ring)))
            // (a sprite faces the camera: the badge turns to the eye about its foot)
            badge.components.set(BillboardComponent())
            for piece in [beam, ring, badge] { group.addChild(piece) }
            root.addChild(group)
            markers[m.id] = Marker(group: group, beam: beam, ring: ring, badge: badge, foot: SIMD3(m.x, m.y, m.z))
        }
        let group = Entity()
        group.name = "playground-target"
        let beam = try node("target-beam").clone(recursive: true)
        let ring = try node("target-ring").clone(recursive: true)
        beam.components.set(OpacityComponent(opacity: 0))
        ring.components.set(OpacityComponent(opacity: Float(scene.target.ring)))
        for piece in [beam, ring] { group.addChild(piece) }
        group.isEnabled = false
        root.addChild(group)
        target = (group, beam, ring)
    }

    /// A beam as updateBeam leaves it: shown or not, its width, its light's strength, its face to the eye.
    private static func place(_ beam: Entity, _ look: PlaygroundMarks.Beam?, foot: SIMD3<Double>, eye: SIMD3<Double>) {
        guard let look else {
            if beam.isEnabled { beam.isEnabled = false }
            return
        }
        if !beam.isEnabled { beam.isEnabled = true }
        let w = Float(look.width)
        beam.scale = SIMD3(w, 1, w)
        beam.orientation = simd_quatf(angle: Float(RaceCellView.facing(from: foot, to: eye)), axis: SIMD3(0, 1, 0))
        beam.components.set(OpacityComponent(opacity: Float(min(max(look.strength, 0), 1))))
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
            PlaygroundMarkers.place(m.beam, look.beam, foot: m.foot, eye: eye)
            m.ring.components.set(OpacityComponent(opacity: Float(min(max(look.ring, 0), 1))))
            if m.badge.isEnabled != look.badgeShown { m.badge.isEnabled = look.badgeShown }
            m.badge.position = SIMD3(0, Float(look.badgeUp), 0)
            m.badge.scale = SIMD3(Float(look.badge.x), Float(look.badge.y), 1)
        }
        if let t = drawn.target {
            if !target.group.isEnabled { target.group.isEnabled = true }
            target.group.position = SIMD3(Float(t.at.x), Float(t.at.y), Float(t.at.z))
            PlaygroundMarkers.place(target.beam, t.beam, foot: t.at, eye: eye)
            target.ring.components.set(OpacityComponent(opacity: Float(min(max(t.ring, 0), 1))))
        } else if target.group.isEnabled {
            target.group.isEnabled = false
        }
    }
}
