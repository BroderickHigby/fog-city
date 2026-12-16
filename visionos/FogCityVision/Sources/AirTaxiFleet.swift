import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The game's electric air taxis over the city, as its view draws them (waterfront/air-taxis:
/// four loops of six aircraft on fixed routes; within 2,300 m of the eye each is drawn, near ones
/// within 440 m in the detailed body with six spinning propeller discs, far ones in the plain
/// body, the lamps within 740 m, every other aircraft of a loop in the orange livery). Where each
/// flies and which of these it shows are the drive core's (core/air-taxis.mjs runs the game's
/// routes and the view's choices on the page's clock; the kit mixes them between two ticks), and
/// the shapes and the propeller picture are the game's own (the scene's air-taxis.fcm). This only draws.
///
/// The game turns the discs' one shared picture; here each disc turns about its own centre, which
/// shows the same, as the picture is round.
@MainActor
final class AirTaxiFleet {
    /// Every aircraft drawn is under this.
    let root = Entity()
    /// The scene's shapes by node name, each made once and cloned for each aircraft that uses it.
    private var shapes: [String: Entity] = [:]
    private let scene: SceneManifest.AirTaxis
    @MainActor private final class Drawn {
        let aircraft = Entity()
        var far: Entity?
        var near: Entity?
        var lamps: Entity?
        var discs: [Entity] = []
    }
    private var drawn: [Int: Drawn] = [:]
    private var shownNow = 0
    private let light: (Entity) -> Void

    /// How many aircraft are drawn now.
    var shown: Int { shownNow }

    /// `light`: lights a new entity as the rest of the world is lit.
    init(scene: SceneManifest.AirTaxis, dir: URL, builder: FCMeshBuilder, light: @escaping (Entity) -> Void) throws {
        let tree = try builder.entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file)), name: "air-taxis")
        var shapes: [String: Entity] = [:]
        for child in Array(tree.children) {
            child.removeFromParent()
            shapes[child.name] = child
        }
        let wanted = scene.bodies.flatMap { $0 } + [scene.lamps, scene.prop]
        for name in wanted where shapes[name] == nil {
            throw CocoaError(.fileReadCorruptFile, userInfo: [NSLocalizedDescriptionKey: "\(scene.file) has no \(name)"])
        }
        guard scene.bodies.allSatisfy({ $0.count == 2 }), scene.propCentres.allSatisfy({ $0.count == 3 }) else {
            throw CocoaError(.fileReadCorruptFile, userInfo: [NSLocalizedDescriptionKey: "scene.json's air taxis are not as this app reads them"])
        }
        self.shapes = shapes
        self.scene = scene
        self.light = light
        root.name = "air-taxis"
    }

    /// Show the aircraft as the drive has them now; any not among them is hidden.
    func update(_ taxis: [AirTaxiInSight]) {
        var seen = Set<Int>()
        for taxi in taxis {
            let shown = drawn[taxi.key] ?? make(taxi.key)
            seen.insert(taxi.key)
            shown.aircraft.transform = Transform(matrix: taxi.matrix())
            shown.aircraft.isEnabled = true
            // (model.js draw: `const body=(close ? near : far)[id%2];`, the lamps within 740 m, the discs when close)
            let livery = scene.bodies[min(max(taxi.livery, 0), scene.bodies.count - 1)]
            if taxi.near {
                if shown.near == nil { shown.near = clone(livery[1], into: shown.aircraft) }
                if shown.discs.isEmpty { shown.discs = scene.propCentres.compactMap { (centre: [Double]) -> Entity? in
                    let disc = clone(scene.prop, into: shown.aircraft)
                    disc?.position = SIMD3<Float>(Float(centre[0]), Float(centre[1]), Float(centre[2]))
                    return disc
                } }
                let turn = AirTaxiInSight.disc(spin: taxi.spin)
                for disc in shown.discs { disc.orientation = turn }
            } else if shown.far == nil {
                shown.far = clone(livery[0], into: shown.aircraft)
            }
            shown.near?.isEnabled = taxi.near
            shown.far?.isEnabled = !taxi.near
            for disc in shown.discs { disc.isEnabled = taxi.near }
            if taxi.lit, shown.lamps == nil { shown.lamps = clone(scene.lamps, into: shown.aircraft) }
            shown.lamps?.isEnabled = taxi.lit
        }
        for (key, shown) in drawn where !seen.contains(key) { shown.aircraft.isEnabled = false }
        shownNow = seen.count
    }

    private func make(_ key: Int) -> Drawn {
        let made = Drawn()
        made.aircraft.name = "air-taxi-\(key)"
        root.addChild(made.aircraft)
        drawn[key] = made
        return made
    }

    private func clone(_ name: String, into parent: Entity) -> Entity? {
        guard let shape = shapes[name] else { return nil }
        let copy = shape.clone(recursive: true)
        light(copy)
        parent.addChild(copy)
        return copy
    }
}
