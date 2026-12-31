import Foundation
import RealityKit
import UIKit
import simd
import FogCityDriveKit

/// What the getaway puts in the street besides its cars, as the web game's street-events actors draw it
/// (actors/index.js): its 1 m boxes in any size and colour, Lambert lit by the vertex colour (the hunters'
/// amber light bars, their spike strips, the bills that fly from a grab), its sparks (the same box and
/// material, casting no shadow), and smoke.js's soft clouds that face the camera, 2 m across at scale 1. Each
/// slot of the core's pools (GetawayThings, read after each tick) is a model of its own, made the first time
/// the slot is used, then sized, turned and coloured as the tick has it; a slot let go hides. This only draws.
///
/// What the app draws differently: a cloud's rolling noise, and its thinning toward the ground under it and
/// near the camera, are a soft round picture on a quad that faces the eye, as see-through as the cloud is
/// thick; colours are matched to the nearest of 32 levels a channel (one material each).
@MainActor
final class GetawayThingsView {
    let root = Entity()
    private let cube: MeshResource
    private let quad: MeshResource
    private var boxes: [ModelEntity] = []
    private var streaks: [ModelEntity] = []
    private var puffs: [ModelEntity] = []
    private var lit: [Int: RealityKit.Material] = [:]
    private var clouds: [Int: RealityKit.Material] = [:]
    private let cloud: TextureResource?
    private let light: (Entity) -> Void
    /// How many of each the last update showed.
    private(set) var shown = (boxes: 0, streaks: 0, puffs: 0)

    init(light: @escaping (Entity) -> Void) {
        root.name = "getaway-things"
        self.light = light
        cube = .generateBox(size: 1)
        quad = .generatePlane(width: 2, height: 2)
        cloud = GetawayThingsView.cloudPicture()
    }

    /// A drawn frame: the pools' things where the ticks have them.
    func update(_ things: GetawayThings) {
        shown.boxes = place(things.boxes, in: &boxes, name: "getaway-box")
        shown.streaks = place(things.streaks, in: &streaks, name: "getaway-spark")
        var used = Set<Int>()
        for puff in things.puffs where puff.slot >= 0 && puff.slot < GetawayThingsView.most {
            used.insert(puff.slot)
            let model = slot(puff.slot, in: &puffs, name: "getaway-smoke", mesh: quad, face: true)
            model.position = SIMD3(Float(puff.at.x), Float(puff.at.y), Float(puff.at.z))
            let s = Float(max(puff.size, 0.001))
            // (smoke.js: the cloud faces the eye, BillboardComponent; its turn about the line to the eye rolls its noise, not drawn here)
            model.scale = SIMD3(s, s, s)
            model.model?.materials = [cloudMaterial(puff.color, thick: puff.thick)]
            if !model.isEnabled { model.isEnabled = true }
        }
        hide(puffs, except: used)
        shown.puffs = used.count
    }

    /// A new drive: nothing in the street.
    func clear() {
        for model in boxes + streaks + puffs { model.isEnabled = false }
        shown = (0, 0, 0)
    }

    private static let most = 512

    private func place(_ list: [GetawayThings.Box], in models: inout [ModelEntity], name: String) -> Int {
        var used = Set<Int>()
        for box in list where box.slot >= 0 && box.slot < GetawayThingsView.most {
            used.insert(box.slot)
            let model = slot(box.slot, in: &models, name: name, mesh: cube, face: false)
            model.transform = Transform(scale: SIMD3(Float(box.size.x), Float(box.size.y), Float(box.size.z)),
                                        rotation: simd_quatf(ix: Float(box.turn.imag.x), iy: Float(box.turn.imag.y), iz: Float(box.turn.imag.z), r: Float(box.turn.real)),
                                        translation: SIMD3(Float(box.at.x), Float(box.at.y), Float(box.at.z)))
            model.model?.materials = [litMaterial(box.color)]
            if !model.isEnabled { model.isEnabled = true }
        }
        hide(models, except: used)
        return used.count
    }

    private func slot(_ i: Int, in models: inout [ModelEntity], name: String, mesh: MeshResource, face: Bool) -> ModelEntity {
        while models.count <= i {
            let model = ModelEntity(mesh: mesh, materials: [])
            model.name = "\(name)-\(models.count)"
            model.isEnabled = false
            if face { model.components.set(BillboardComponent()) } else { light(model) }
            root.addChild(model)
            models.append(model)
        }
        return models[i]
    }

    private func hide(_ models: [ModelEntity], except used: Set<Int>) {
        for (i, model) in models.enumerated() where model.isEnabled && !used.contains(i) { model.isEnabled = false }
    }

    /// A colour's key: 32 levels a channel of its linear light.
    private static func key(_ c: SIMD3<Double>) -> Int {
        func level(_ v: Double) -> Int { Int((min(max(v.isFinite ? v : 0, 0), 1) * 31).rounded()) }
        let r: Int = level(c.x), g: Int = level(c.y), b: Int = level(c.z)
        return (r << 10) | (g << 5) | b
    }

    private static func colour(_ key: Int) -> UIColor {
        let r: Double = Double((key >> 10) & 31) / 31
        let g: Double = Double((key >> 5) & 31) / 31
        let b: Double = Double(key & 31) / 31
        let c = ParkedPaint.tint(linear: [r, g, b])
        return UIColor(red: CGFloat(c.x), green: CGFloat(c.y), blue: CGFloat(c.z), alpha: 1)
    }

    /// actors/index.js `new T.MeshLambertMaterial({ vertexColors: true })` in the box's colour: matte, not metal.
    private func litMaterial(_ c: SIMD3<Double>) -> RealityKit.Material {
        let k = GetawayThingsView.key(c)
        if let made = lit[k] { return made }
        var m = PhysicallyBasedMaterial()
        m.baseColor = .init(tint: GetawayThingsView.colour(k))
        m.roughness = .init(floatLiteral: 1)
        m.metallic = .init(floatLiteral: 0)
        lit[k] = m
        return m
    }

    /// A cloud in its colour, as see-through as it is thick (eight steps).
    private func cloudMaterial(_ c: SIMD3<Double>, thick: Double) -> RealityKit.Material {
        let step = Int((min(max(thick.isFinite ? thick : 0, 0), 1) * 8).rounded())
        let k = GetawayThingsView.key(c) << 4 | step
        if let made = clouds[k] { return made }
        var m = PhysicallyBasedMaterial()
        m.baseColor = .init(tint: GetawayThingsView.colour(GetawayThingsView.key(c)))
        m.roughness = .init(floatLiteral: 1)
        m.metallic = .init(floatLiteral: 0)
        let opacity = Float(step) / 8
        if let cloud {
            m.blending = .transparent(opacity: .init(scale: opacity, texture: .init(cloud)))
        } else {
            m.blending = .transparent(opacity: .init(floatLiteral: opacity))
        }
        m.writesDepth = false
        clouds[k] = m
        return m
    }

    /// A soft round cloud's opacity, falling from the middle to nothing at the edge (smoke.js smokeBody, without its noise), in every
    /// channel (as the lamp flares' picture: the opacity a texture gives is read from it).
    private static func cloudPicture() -> TextureResource? {
        let n = 64
        var texels = [UInt8](repeating: 0, count: n * n * 4)
        for y in 0..<n {
            for x in 0..<n {
                let u = (Double(x) + 0.5) / Double(n) * 2 - 1, v = (Double(y) + 0.5) / Double(n) * 2 - 1
                let r = min(1, (u * u + v * v).squareRoot())
                let a = pow(1 - r * r, 1.6)
                let i = (y * n + x) * 4
                let level = UInt8((min(max(a, 0), 1) * 255).rounded())
                texels[i] = level; texels[i + 1] = level; texels[i + 2] = level; texels[i + 3] = level
            }
        }
        guard let provider = CGDataProvider(data: Data(texels) as CFData),
              let image = CGImage(width: n, height: n, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: n * 4, space: CGColorSpaceCreateDeviceRGB(),
                                  bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue), provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
        else { return nil }
        return try? TextureResource(image: image, options: .init(semantic: .raw))
    }
}
