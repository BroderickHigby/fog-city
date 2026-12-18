import Foundation
import RealityKit
import UIKit
import simd
import FogCityDriveKit

/// The soft flare the web game draws round a car's lit lamps (waterfront/taxi-lighting/glow.js: one
/// additive point a lamp, `lampSize * spread` metres across, its light the lamp's colour times
/// `level * facing * gain * (1 - .55 fog)` times a round profile, drawn a little nearer the camera).
/// Here each flare is a square of the profile's picture, turned to the eye (BillboardComponent) and
/// `pullM` nearer it, in a see-through look that stands for the added light; the look is made a
/// step of light at a time (`step`) and shared by every flare of that colour and step.
@MainActor
final class LampFlareLooks {
    let glow: LampGlow
    private let picture: TextureResource
    private var quads: [Int: MeshResource] = [:]
    private var looks: [String: UnlitMaterial] = [:]
    /// A flare's light is shown to the nearest of these steps of opacity.
    static let step = 1.0 / 128

    /// `dir`: the scene's folder, which holds the profile's picture (one byte a texel).
    init(glow: LampGlow, dir: URL) throws {
        self.glow = glow
        let alpha = [UInt8](try Data(contentsOf: dir.appendingPathComponent(glow.picture.file)))
        guard alpha.count == glow.picture.width * glow.picture.height else { throw CocoaError(.coderInvalidValue) }
        picture = try Self.opacity(alpha, width: glow.picture.width, height: glow.picture.height)
    }

    /// The square a flare `diameter` metres across is drawn on (one a size, to the millimetre).
    func quad(diameter: Double) -> MeshResource {
        let key = Int((diameter * 1000).rounded())
        if let made = quads[key] { return made }
        let made = MeshResource.generatePlane(width: Float(key) / 1000, height: Float(key) / 1000)
        quads[key] = made
        return made
    }

    /// The see-through look of a flare of the light `rgb` at a step of opacity (made once).
    func look(_ rgb: SIMD3<Double>, step: Int) -> UnlitMaterial {
        let key = "\(rgb.x) \(rgb.y) \(rgb.z) \(step)"
        if let made = looks[key] { return made }
        let see = glow.seeThrough(rgb)
        var look = UnlitMaterial(color: Self.colour(linear: see.colour))
        look.blending = .transparent(opacity: .init(scale: Float(Double(step) * Self.step), texture: .init(picture)))
        look.faceCulling = .none
        look.writesDepth = false // (glow.js: no depth written, so one car's flares never cut another's)
        looks[key] = look
        return look
    }

    /// The step of opacity a flare of the light `rgb` shows at `alpha` (glow.js's light share at its
    /// middle over the profile's peak): 0 for none, at least 1 for any.
    func step(_ rgb: SIMD3<Double>, alpha: Double) -> Int {
        guard alpha > 0 else { return 0 }
        let scale = min(1, alpha * glow.seeThrough(rgb).scale)
        return max(1, Int((scale / Self.step).rounded()))
    }

    /// One byte of opacity a texel (top row first) as a picture read raw, every channel carrying it.
    private static func opacity(_ texels: [UInt8], width: Int, height: Int) throws -> TextureResource {
        var bytes = [UInt8](repeating: 0, count: width * height * 4)
        for (i, value) in texels.prefix(width * height).enumerated() { for c in 0..<4 { bytes[i * 4 + c] = value } }
        guard let provider = CGDataProvider(data: Data(bytes) as CFData),
              let image = CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4,
                                  space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.last.rawValue),
                                  provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else {
            throw CocoaError(.coderInvalidValue)
        }
        return try TextureResource(image: image, options: .init(semantic: .raw))
    }

    /// A linear colour (held to 0...1) as a UIColor (which is sRGB).
    private static func colour(linear c: SIMD3<Double>) -> UIColor {
        func encoded(_ v: Double) -> CGFloat {
            let x = min(1, max(0, v))
            return CGFloat(x <= 0.0031308 ? x * 12.92 : 1.055 * pow(x, 1 / 2.4) - 0.055)
        }
        return UIColor(red: encoded(c.x), green: encoded(c.y), blue: encoded(c.z), alpha: 1)
    }
}

/// The flares of one car: each a holder at its place in the car's frame, turned to the eye, with its
/// square `pullM` nearer the eye; hidden while its lamp gives no light.
struct LampFlareSet {
    struct Flare {
        let holder: Entity
        let quad: ModelEntity
        /// Where it stands and which way its lamp faces, in the frame of the entity it is under.
        let at: SIMD3<Double>
        let normal: SIMD3<Double>
        let light: SIMD3<Double>
        var step = 0
    }
    private(set) var flares: [Flare] = []
    var isEmpty: Bool { flares.isEmpty }

    /// `anchors`: each flare's place and lamp's facing in `parent`'s frame, its light and its lamp's size.
    @MainActor
    init(_ anchors: [(at: SIMD3<Double>, normal: SIMD3<Double>, light: SIMD3<Double>, size: Double, name: String)],
         on parent: Entity, looks: LampFlareLooks) {
        for a in anchors {
            let holder = Entity()
            holder.name = a.name
            holder.position = SIMD3<Float>(Float(a.at.x), Float(a.at.y), Float(a.at.z))
            holder.components.set(BillboardComponent())
            let quad = ModelEntity(mesh: looks.quad(diameter: looks.glow.diameter(size: a.size)), materials: [])
            quad.position = SIMD3(0, 0, Float(looks.glow.pullM))
            holder.addChild(quad)
            holder.isEnabled = false
            parent.addChild(holder)
            let n = simd_length(a.normal) > 0 ? simd_normalize(a.normal) : SIMD3(0, 0, 1)
            flares.append(Flare(holder: holder, quad: quad, at: a.at, normal: n, light: a.light))
        }
    }

    /// This frame's flares: `matrix` takes the parent's frame into the game's, `eye` is in the game's
    /// frame, `level(i)` is flare i's lamp level (glow.js's lampLevel). Each shows at the nearest step
    /// of its light; only those whose step moved are given a new look.
    @MainActor
    mutating func update(matrix m: simd_float4x4, eye: SIMD3<Double>, looks: LampFlareLooks, level: (Int) -> Double) {
        let turn = simd_double3x3(SIMD3<Double>(Double(m.columns.0.x), Double(m.columns.0.y), Double(m.columns.0.z)),
                                  SIMD3<Double>(Double(m.columns.1.x), Double(m.columns.1.y), Double(m.columns.1.z)),
                                  SIMD3<Double>(Double(m.columns.2.x), Double(m.columns.2.y), Double(m.columns.2.z)))
        let origin = SIMD3<Double>(Double(m.columns.3.x), Double(m.columns.3.y), Double(m.columns.3.z))
        for k in flares.indices {
            let f = flares[k]
            let p = origin + turn * f.at, toEye = eye - p
            let a = looks.glow.alpha(level: level(k), normal: turn * f.normal, toEye: toEye, distance: simd_length(toEye))
            let step = looks.step(f.light, alpha: a)
            guard step != f.step else { continue }
            if step == 0 {
                f.holder.isEnabled = false
            } else {
                f.quad.model?.materials = [looks.look(f.light, step: step)]
                f.holder.isEnabled = true
            }
            flares[k].step = step
        }
    }
}
