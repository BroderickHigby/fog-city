import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The F line's two streetcars on the Fisherman's Wharf loop (since Dec 30), drawn as the web game's
/// waterfront/wharf-streetcar/index.js draws them: the Embarcadero's PCC car (streetcar.fcm: the body's
/// paint, glass, metal and lamps) without a cabin, its glass darker (scene: `wharf.glassOpacity`),
/// eight folding door leaves swung open on the kerb side while a car dwells at a stop, and the 'F
/// Fisherman’s Wharf' sign at both ends (model.js's canvas, as the scene took it). Nothing is drawn
/// until the viewer first comes within the loop's wake reach, and then only within its hide reach
/// (index.js view). A car a race holds off the street is not drawn. Where each car is comes from the
/// drive (WharfStreetcarPose after each tick). The rails and the overhead line are the scenery's.
/// This only draws.
@MainActor
final class WharfStreetcars {
    /// Everything of the Wharf cars is under this.
    let root = Entity()
    private let info: WharfStreetcarInfo
    private let scene: SceneManifest.Streetcars
    private var view = WharfStreetcarView()
    private struct Car {
        let root: Entity
        let leaves: [(entity: Entity, z0: Double, z1: Double, side: Double, leaf: Int)]
        var open = -1.0
    }
    private var cars: [Car] = []

    /// `scene`: the streetcar model scene.json names, in `dir`, with its Wharf record. `info`: the
    /// drive's Wharf cars. `light`: lights a new entity as the rest of the world is lit.
    init(scene: SceneManifest.Streetcars, wharf: SceneManifest.Streetcars.Wharf, info: WharfStreetcarInfo, dir: URL, light: (Entity) -> Void) throws {
        self.info = info
        self.scene = scene
        root.name = "wharf-streetcars"
        root.isEnabled = false
        let tree = try FCMeshBuilder().entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file)), name: "wharf-streetcar")
        func take(_ name: String) -> Entity? {
            guard let node = tree.findEntity(named: name) else {
                say("the streetcar model has no \(name): export the scene again")
                return nil
            }
            node.removeFromParent()
            return node
        }
        guard let body = take("body"), let door = take("door") else { return }
        // (index.js's glass, with no seats behind it: its own opacity on the body's glass part)
        body.forEachModel { model in
            guard var parts = model.components[ModelComponent.self], wharf.glassPart < parts.materials.count,
                  var glass = parts.materials[wharf.glassPart] as? PhysicallyBasedMaterial else { return }
            glass.blending = .transparent(opacity: .init(floatLiteral: Float(wharf.glassOpacity)))
            parts.materials[wharf.glassPart] = glass
            model.components.set(parts)
        }
        body.forEachModel { $0.components.set(GroundingShadowComponent(castsShadow: true)) }
        light(body)
        light(door)
        let sign = scene.sign.nodes[wharf.sign].flatMap { take($0) }
        let doors = scene.doors.filter { $0.count >= 3 }
        for id in info.cars {
            let car = Entity()
            car.name = "wharf-streetcar-\(id)"
            car.isEnabled = false
            car.addChild(body.clone(recursive: true))
            var leaves: [(entity: Entity, z0: Double, z1: Double, side: Double, leaf: Int)] = []
            for d in doors {
                for leaf in 0...1 {
                    let e = door.clone(recursive: true)
                    car.addChild(e)
                    leaves.append((e, d[0], d[1], d[2], leaf))
                }
            }
            if let sign {
                for end in [-1, 1] {
                    let e = sign.clone(recursive: true)
                    e.transform = Transform(matrix: StreetcarPose.sign(end: end, y: scene.sign.y, z: scene.sign.z))
                    car.addChild(e)
                }
            }
            root.addChild(car)
            cars.append(Car(root: car, leaves: leaves))
        }
    }

    /// A drawn frame: the cars where the drive has them, seen by a viewer at `viewer` (the eye, in
    /// the game's coordinates).
    func update(_ poses: [WharfStreetcarPose], viewer: SIMD3<Double>) {
        // (index.js view(): built once the viewer comes within WAKE_M of the loop, drawn within HIDE_M)
        let shown = view.shown(info, x: viewer.x, z: viewer.z)
        if root.isEnabled != shown { root.isEnabled = shown }
        guard shown else { return }
        for i in cars.indices {
            // (index.js draw(): a car away while a race holds its street is folded out of sight)
            guard i < poses.count, !poses[i].away else {
                if cars[i].root.isEnabled { cars[i].root.isEnabled = false }
                continue
            }
            let pose = poses[i]
            cars[i].root.transform = Transform(matrix: pose.matrix)
            if !cars[i].root.isEnabled { cars[i].root.isEnabled = true }
            if pose.open != cars[i].open {
                cars[i].open = pose.open
                for leaf in cars[i].leaves {
                    leaf.entity.transform = Transform(matrix: StreetcarPose.doorLeaf(z0: leaf.z0, z1: leaf.z1, side: leaf.side, leaf: leaf.leaf,
                                                                                     open: pose.open, halfWidth: scene.halfWidth, doors: info.doors))
                }
            }
        }
    }
}
