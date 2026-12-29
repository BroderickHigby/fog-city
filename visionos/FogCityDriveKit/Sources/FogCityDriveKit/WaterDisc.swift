import simd

/// The bay's flat disc as the web game makes it (waterfront/art/water.js waterDisc): its centre and
/// rings at these shares of its radius, `around` corners each, a fan inside the first ring and two
/// triangles between each ring's corners and the next's. (The game's own words: a plain fan had 14
/// km long slivers that met under the camera with so little depth precision there that the bay
/// covered a sidewalk 4 m above it; rings keep the triangles near the camera small.) Corner `i` of a
/// ring lies at angle `i / around` of a turn, at (r cos a, 0, -r sin a), so the triangles face up.
public enum WaterDisc {
    /// waterDisc's `rings = [.0012, .012, .11, 1]`
    public static let rings: [Float] = [0.0012, 0.012, 0.11, 1]

    /// The corners (x, z), the centre first, then each ring's in turn.
    public static func corners(radius: Float, around: Int = 128) -> [SIMD2<Float>] {
        var out: [SIMD2<Float>] = [.zero]
        out.reserveCapacity(1 + rings.count * around)
        for r in rings {
            for i in 0..<around {
                let a = Float(i) / Float(around) * 2 * .pi
                out.append(SIMD2<Float>(r * radius * cos(a), -r * radius * sin(a)))
            }
        }
        return out
    }

    /// The triangles, three corners each, as waterDisc indexes them.
    public static func indices(around: Int = 128) -> [UInt32] {
        var out: [UInt32] = []
        let n = UInt32(around)
        out.reserveCapacity(around * 3 + (rings.count - 1) * around * 6)
        for k in 0..<UInt32(rings.count) {
            for i in 0..<n {
                let a = 1 + k * n + i
                let b = 1 + k * n + (i + 1) % n
                if k == 0 {
                    out.append(contentsOf: [0, a, b])
                } else {
                    out.append(contentsOf: [a - n, a, b, a - n, b, b - n])
                }
            }
        }
        return out
    }
}
