import Foundation
import simd

/// Where the land round the bay is drawn for the eye, as the web game's landforms vertex shader
/// draws it (waterfront/art/landforms.js VERTEX, its `uLandFit` set by atmosphere.js update from the
/// camera's far): each vertex lowered by the Earth's curvature with refraction, then, past a knee,
/// pulled toward the eye along its own view ray so that all the land stands inside the far plane. It
/// stays at the same place in the picture; only how far off it is changes. The water's disc reaches
/// a share of the far plane, the land a smaller share of it, the knee a share of that (the scene's
/// `farLand.fit`, export-scene.mjs far-land.mjs LAND_FIT). The app's far plane is where its sky's
/// dome stands: the water reaches `skyShare` of the dome's radius.
public struct FarLandFit: Equatable {
    /// The far plane the game's fit is worked from, metres.
    public var far: Float
    /// The water's disc round the eye.
    public var waterRadius: Float
    /// Land nearer than this stays where it is.
    public var knee: Float
    /// No land is drawn farther than this.
    public var maxR: Float
    /// The Earth's radius with refraction (landforms.js EARTH_EFFECTIVE_RADIUS).
    public var earthRadius: Float

    public init(skyRadius: Float, fit: SceneManifest.FarLand.Fit) {
        let far = skyRadius * Float(fit.skyShare) / Float(fit.water)
        let maxR = far * Float(fit.land)
        self.far = far
        waterRadius = far * Float(fit.water)
        self.maxR = maxR
        knee = maxR * Float(fit.knee)
        earthRadius = Float(fit.earthRadius)
    }

    /// Where the game draws the vertex at `p` (game frame, metres) for an eye at `eye`.
    @inline(__always)
    public func place(_ p: SIMD3<Float>, eye: SIMD3<Float>) -> SIMD3<Float> {
        var rel = p - eye
        let dh = (rel.x * rel.x + rel.z * rel.z).squareRoot()
        rel.y -= dh * dh / (2 * earthRadius)
        let a = maxR - knee
        let dc = dh > knee ? knee + a * (1 - Foundation.exp(-(dh - knee) / a)) : dh
        return eye + rel * (dc / Swift.max(dh, 1e-3))
    }

    /// Places every point for the eye into `out` (as long as `points`); returns the placed points' bounds.
    @discardableResult
    public func place(_ points: [SIMD3<Float>], eye: SIMD3<Float>, into out: UnsafeMutableBufferPointer<SIMD3<Float>>) -> (min: SIMD3<Float>, max: SIMD3<Float>) {
        var lo = SIMD3<Float>(repeating: .greatestFiniteMagnitude), hi = -lo
        points.withUnsafeBufferPointer { src in
            for i in 0..<Swift.min(src.count, out.count) {
                let q = place(src[i], eye: eye)
                out[i] = q
                lo = simd_min(lo, q)
                hi = simd_max(hi, q)
            }
        }
        return (lo, hi)
    }

    /// How far the eye may move before land placed for its old place is off by `tolerance` radians
    /// where it is seen from the new: a vertex `d` metres off moves across the view by the eye's step
    /// times (1 / placed distance - 1 / true distance), plus the curvature's change, 1 / earthRadius.
    /// `farthest` is the mass's farthest vertex from the course.
    public func refreshDistance(farthest: Float, tolerance: Float = 1.5e-4) -> Float {
        let a = maxR - knee, d = Swift.max(farthest, 1)
        let dc = d > knee ? knee + a * (1 - Foundation.exp(-(d - knee) / a)) : d
        let rate = 1 / dc - 1 / d + 1 / earthRadius
        return Swift.min(500, Swift.max(0.5, tolerance / rate))
    }

    /// The two of the pictures' eyes along the course either side of the cab, and how far it is from
    /// the first toward the second (0 at the first, 1 at the second): the nearest leg between two
    /// neighbouring eyes, the cab's place projected on it. One eye: that one alone.
    public static func stationBlend(x: Double, z: Double, stations: [[Double]]) -> (from: Int, to: Int, t: Float) {
        guard stations.count > 1 else { return (0, 0, 0) }
        var best = (from: 0, to: 1, t: Float(0)), bestD = Double.infinity
        for i in 0..<(stations.count - 1) {
            let ax = stations[i][0], az = stations[i][2], bx = stations[i + 1][0], bz = stations[i + 1][2]
            let dx = bx - ax, dz = bz - az, len2 = Swift.max(dx * dx + dz * dz, 1e-9)
            let t = Swift.min(1, Swift.max(0, ((x - ax) * dx + (z - az) * dz) / len2))
            let px = ax + dx * t, pz = az + dz * t
            let d = (x - px) * (x - px) + (z - pz) * (z - pz)
            if d < bestD { bestD = d; best = (i, i + 1, Float(t)) }
        }
        return best
    }
}
