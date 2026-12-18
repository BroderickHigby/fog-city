import Foundation
import RealityKit
import simd
import UIKit
import FogCityDriveKit

/// The splash where the cab goes into the bay, as the web game draws it (waterfront/water-crash-view.js):
/// the game's two shapes (the scene's water-splash.fcm: the cloud's sphere and the ring of spray),
/// one copy for each part, each placed, sized, coloured and faded every tick as WaterSplash says
/// for the crash's age (the frame's waterAge), about the point the "water" event names. Unlit and
/// see-through, as the game's are; it draws them over one another without sorting its own depth,
/// RealityKit sorts them. This only draws.
@MainActor
final class WaterSplashView {
    let root = Entity()
    private var parts: [ModelEntity] = []
    /// Where the splash's frame stands (WaterSplash.origin of the last "water" event), in the game's metres.
    private var origin: SIMD3<Double>?
    private var drawnAge = -1.0

    init(scene: SceneManifest.WaterSplashShapes, dir: URL, builder: FCMeshBuilder) throws {
        root.name = "water-splash"
        root.isEnabled = false
        let tree = try builder.entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(scene.file)), name: "water-splash")
        guard let sphere = Self.mesh(tree.findEntity(named: scene.sphere)), let ring = Self.mesh(tree.findEntity(named: scene.ring)) else {
            throw CocoaError(.fileReadCorruptFile, userInfo: [NSLocalizedDescriptionKey: "\(scene.file) lacks the splash's sphere or ring"])
        }
        for name in WaterSplash.names {
            let part = ModelEntity(mesh: name == "ring" ? ring : sphere, materials: [UnlitMaterial(color: .white)])
            part.name = "water-splash-\(name)"
            root.addChild(part)
            parts.append(part)
        }
    }

    /// A node's mesh: its own model's, or the first of its descendants'.
    private static func mesh(_ node: Entity?) -> MeshResource? {
        guard let node else { return nil }
        if let model = node.components[ModelComponent.self] { return model.mesh }
        for child in node.children { if let found = mesh(child) { return found } }
        return nil
    }

    /// The cab met the water (a "water" event: x, y, z where).
    func begin(_ event: DriveEvent) {
        guard let x = event.x, let y = event.y, let z = event.z, x.isFinite, y.isFinite, z.isFinite else { return }
        origin = WaterSplash.origin(x: x, y: y, z: z)
        drawnAge = -1
    }

    /// A new drive: no splash.
    func reset() {
        origin = nil
        root.isEnabled = false
    }

    /// Each drawn frame: the splash as the game draws it for the tick's crash, or nothing.
    func update(_ frame: DriveFrame) {
        guard frame.waterPhase != .none, let origin, let look = WaterSplash.parts(age: frame.waterAge) else {
            if root.isEnabled { root.isEnabled = false }
            return
        }
        if frame.waterAge != drawnAge {
            drawnAge = frame.waterAge
            root.position = SIMD3<Float>(origin)
            for (entity, part) in zip(parts, look) {
                entity.position = SIMD3<Float>(part.position)
                entity.scale = SIMD3<Float>(part.scale)
                let opacity = Float(min(max(part.opacity, 0), 1))
                entity.isEnabled = opacity > 0.002
                guard entity.isEnabled else { continue }
                // (the colour is linear, as three's; a UIColor is sRGB)
                let c = SIMD3<Float>(part.color)
                var material = UnlitMaterial(color: UIColor(red: CGFloat(srgbEncoded(c.x)), green: CGFloat(srgbEncoded(c.y)), blue: CGFloat(srgbEncoded(c.z)), alpha: 1))
                material.blending = .transparent(opacity: .init(floatLiteral: opacity))
                material.writesDepth = false // (water-crash-view.js: the lobes write no depth, so they never hide each other)
                entity.model?.materials = [material]
            }
        }
        if !root.isEnabled { root.isEnabled = true }
    }
}
