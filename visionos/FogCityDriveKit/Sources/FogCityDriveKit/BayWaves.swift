import Foundation
import simd

/// The bay's waves as the app moves them (tools/bay-water.mjs, the scene's `bay`): the game's
/// pattern of waves stands on the water and drifts with the look's low wind (atmosphere.js steps
/// its swell's phase by the wind's direction times 0.9 k a second), so the water at a place `p` at
/// a time `t` looks as the water at `p - drift t` looked at the start. The bay's pictures are read at
/// uv = (x, -z) / tile, so their offset at `t` is (-drift.x, +drift.z) t / tile, kept within one
/// tile (the pictures repeat). The far body's disc goes round with the eye on a whole number of
/// tiles, so its own uvs, (x, -z) / tile from its middle, are the world's.
public struct BayWaves: Equatable {
    public var tileM: Double
    /// Metres a second along x (east) and z (south).
    public var driftMps: SIMD2<Double>

    public init(tileM: Double, driftMps: SIMD2<Double>) {
        self.tileM = tileM
        self.driftMps = driftMps
    }

    public init(_ bay: SceneManifest.Bay) {
        let dx: Double = bay.driftMps.count > 0 ? bay.driftMps[0] : 0
        let dz: Double = bay.driftMps.count > 1 ? bay.driftMps[1] : 0
        self.init(tileM: bay.tileM, driftMps: SIMD2<Double>(dx, dz))
    }

    /// The pictures' uv offset `seconds` into the drive, within one tile.
    public func offset(seconds: Double) -> SIMD2<Float> {
        guard tileM > 0 else { return .zero }
        let u: Double = -driftMps.x * seconds / tileM
        let v: Double = driftMps.y * seconds / tileM
        let uw: Double = u - u.rounded(.down)
        let vw: Double = v - v.rounded(.down)
        return SIMD2<Float>(Float(uw), Float(vw))
    }

    /// Where the far body's disc stands (x, z) for an eye at (x, z): on the whole tile nearest it.
    public func discCentre(eyeX: Double, eyeZ: Double) -> SIMD2<Double> {
        guard tileM > 0 else { return SIMD2<Double>(eyeX, eyeZ) }
        let cx: Double = (eyeX / tileM).rounded() * tileM
        let cz: Double = (eyeZ / tileM).rounded() * tileM
        return SIMD2<Double>(cx, cz)
    }

    /// A disc's uv at its own (x, z) from its middle: the world's, when it stands on discCentre.
    public func uv(localX: Float, localZ: Float) -> SIMD2<Float> {
        let t = Float(tileM)
        return SIMD2<Float>(localX / t, -localZ / t)
    }
}
