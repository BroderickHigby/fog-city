import Foundation
import RealityKit
import simd
import FogCityDriveKit

/// The Bay's boats and the catamaran at the Ferry Building's float, as the web game draws them
/// (waterfront/bay-water/boats.js: the ferries, container ships, sloops and motor launches on their
/// lanes, one instance each, every lane's boat at any distance; waterfront/ferries/index.js: the
/// catamaran lying at the downtown float, shown within 1,750 m). Where each floats, its turn, its
/// size and a sloop's tack are the drive core's (core/boats.mjs runs the game's lanes and the
/// views' pose lines on the page's clock; the kit mixes them between two ticks), and the shapes are
/// the game's own (the scene's boats.fcm). This only draws.
///
/// The game draws a sloop's sails as one of two meshes by its tack, the other scaled to nothing;
/// here both are children of the sloop and the tack shows one. Not drawn: the wakes the bay's
/// shader draws behind each boat (the drive's water is a plain surface) and the navigation lights
/// the game lights after sunset (the drive is by day).
@MainActor
final class BayBoats {
    /// Every boat drawn is under this.
    let root = Entity()
    /// The scene's shapes by node name, each made once and cloned for each boat that uses it.
    private var shapes: [String: Entity] = [:]
    private let kinds: [BoatKind: String]
    private let sails: SceneManifest.Boats.Sails
    private struct Drawn {
        let hull: Entity
        let port: Entity?
        let starboard: Entity?
    }
    private var drawn: [Int: Drawn] = [:]
    private var shownNow = 0
    private let light: (Entity) -> Void

    /// How many boats are drawn now.
    var shown: Int { shownNow }

    /// `light`: lights a new entity as the rest of the world is lit.
    init(scene: SceneManifest.Boats, dir: URL, builder: FCMeshBuilder, light: @escaping (Entity) -> Void) throws {
        let tree = try builder.entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file)), name: "boats")
        var shapes: [String: Entity] = [:]
        for child in Array(tree.children) {
            child.removeFromParent()
            shapes[child.name] = child
        }
        var kinds: [BoatKind: String] = [:]
        for (raw, name) in scene.kinds {
            guard let value = Int(raw), let kind = BoatKind(rawValue: value) else { continue }
            guard shapes[name] != nil else {
                throw CocoaError(.fileReadCorruptFile, userInfo: [NSLocalizedDescriptionKey: "\(scene.file) has no \(name) for the \(kind) boats"])
            }
            kinds[kind] = name
        }
        guard shapes[scene.sails.port] != nil, shapes[scene.sails.starboard] != nil else {
            throw CocoaError(.fileReadCorruptFile, userInfo: [NSLocalizedDescriptionKey: "\(scene.file) has no sails"])
        }
        self.shapes = shapes
        self.kinds = kinds
        self.sails = scene.sails
        self.light = light
        root.name = "bay-boats"
    }

    /// Show the boats as the drive has them now; any boat not among them is hidden.
    func update(_ boats: [BoatInSight]) {
        var seen = Set<Int>()
        for boat in boats {
            guard let shown = drawn[boat.lane] ?? make(boat) else { continue }
            seen.insert(boat.lane)
            shown.hull.transform = Transform(matrix: boat.matrix())
            shown.hull.isEnabled = true
            // (boats.js: `meshes.sailsPort.setMatrixAt(i, st.tack > 0 ? m : ZERO)`, the starboard sails the other)
            shown.port?.isEnabled = boat.tack > 0
            shown.starboard?.isEnabled = boat.tack <= 0
        }
        for (lane, shown) in drawn where !seen.contains(lane) { shown.hull.isEnabled = false }
        shownNow = seen.count
    }

    private func make(_ boat: BoatInSight) -> Drawn? {
        guard let name = kinds[boat.kind], let shape = shapes[name] else { return nil }
        let hull = shape.clone(recursive: true)
        hull.name = "boat-\(boat.lane)"
        var port: Entity? = nil, starboard: Entity? = nil
        if boat.kind == .sail, let p = shapes[sails.port], let s = shapes[sails.starboard] {
            let left = p.clone(recursive: true), right = s.clone(recursive: true)
            hull.addChild(left)
            hull.addChild(right)
            port = left
            starboard = right
        }
        light(hull)
        root.addChild(hull)
        let made = Drawn(hull: hull, port: port, starboard: starboard)
        drawn[boat.lane] = made
        return made
    }
}
