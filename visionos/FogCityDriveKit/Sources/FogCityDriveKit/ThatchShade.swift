import Foundation
import simd

extension SceneManifest {
    /// The coastal lawns' darker thatch among the grass blades near the cab (scene.json `thatch`,
    /// visionos/tools/thatch-scene.mjs exportThatch): the game's coastal shader darkens each site's turf
    /// near the cab (waterfront/landscape/coastal-shader.mjs amongBlades: x `shade` by turf x amongBlades,
    /// whole within `near` x `radius` of the cab, gone at `radius`). The app lays a see-through layer
    /// over the lawn there instead (ThatchShade): each site's lattice near the drive's streets (the
    /// game's 10 m one, its corners' heights as the city draws them and their normals, which of its
    /// triangles the city draws) and a finer grid of the turf the eye sees (thatch.bin), and the
    /// layer's materials, one a site (thatch.fcm: the site's mean turf colour so tinted that the layer
    /// at `opacity` x the weight darkens a lawn of that colour as the game does; its opacity read from
    /// the ramp picture by u).
    public struct Thatch: Decodable {
        public struct Bytes: Decodable {
            public var file: String
            public var bytes: Int
        }
        /// A block of the game's lattice: i0, j0 its first corner in 10 m steps from the city's origin,
        /// w x h corners; the byte offsets of its heights (float32, NaN where the site has no corner),
        /// normals (3 float32 a corner) and cells ((w - 1) x (h - 1) bytes: 1 the north-west triangle
        /// drawn, 2 the south-east one).
        public struct Lattice: Decodable {
            public var i0: Int
            public var j0: Int
            public var w: Int
            public var h: Int
            public var heights: Int
            public var normals: Int
            public var cells: Int
        }
        /// The grid of the turf seen: a lattice leg cut in `n`, i0, j0 its first point in those steps from
        /// the city's origin, w x h points; the byte offset of its weights (0..255 a point).
        public struct Grid: Decodable {
            public var n: Int
            public var i0: Int
            public var j0: Int
            public var w: Int
            public var h: Int
            public var weights: Int
        }
        public struct Site: Decodable {
            public var id: String
            /// Its material's place in thatch.fcm.
            public var material: Int
            /// The site's mean turf colour (linear) the layer's colour is made from.
            public var turfMean: [Double]
            public var lattice: Lattice
            public var grid: Grid
        }
        public var file: String
        public var data: Bytes
        public var shade: [Double]
        public var near: Double
        public var radius: Double
        public var opacity: Double
        /// How far the layer lies over the lawn (metres).
        public var lift: Double
        public var latticeM: Double
        /// The ramp picture's width (its texel i holds i).
        public var ramp: Int
        public var sites: [Site]
    }
}

/// The game's darker thatch among the blades near the cab, as a layer over the coastal lawns
/// (visionos/core/thatch-shade.mjs has the same sums): coplanar with the lawn's own triangles (each of
/// the game's lattice triangles cut into the grid's finer ones, on the same diagonal), `lift` over
/// them, its opacity at a corner the turf seen there x the game's amongBlades for the cab (read from
/// the ramp picture by the corner's u).
public struct ThatchShade {
    public struct Site {
        public var id: String
        public var material: Int
        public var lattice: SceneManifest.Thatch.Lattice
        public var grid: SceneManifest.Thatch.Grid
        public var heights: [Float]
        public var normals: [Float]
        public var cells: [UInt8]
        public var weights: [UInt8]
    }
    /// What the layer is near one place of the cab: corners about `origin` (normal, u for the ramp, v
    /// its middle), triangles, and the stretch of them each site's material takes.
    public struct Mesh {
        public struct Part: Equatable {
            public var material: Int
            public var indexOffset: Int
            public var indexCount: Int
            public var low: SIMD3<Float>
            public var high: SIMD3<Float>
        }
        public var vertices: [ParkVertex] = []
        public var uvs: [SIMD2<Float>] = []
        public var indices: [UInt32] = []
        public var parts: [Part] = []
    }
    public enum ThatchError: Error { case size(Int, Int), block(String) }

    public let scene: SceneManifest.Thatch
    public let sites: [Site]

    public init(scene: SceneManifest.Thatch, data: Data) throws {
        guard data.count == scene.data.bytes else { throw ThatchError.size(data.count, scene.data.bytes) }
        self.scene = scene
        var list: [Site] = []
        try data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            func floats(_ at: Int, _ count: Int, _ id: String) throws -> [Float] {
                guard at >= 0, at + count * 4 <= raw.count else { throw ThatchError.block(id) }
                return (0..<count).map { Float(bitPattern: raw.loadUnaligned(fromByteOffset: at + $0 * 4, as: UInt32.self).littleEndian) }
            }
            func bytes(_ at: Int, _ count: Int, _ id: String) throws -> [UInt8] {
                guard at >= 0, at + count <= raw.count else { throw ThatchError.block(id) }
                return Array(raw[at..<(at + count)])
            }
            for s in scene.sites {
                let l = s.lattice, g = s.grid
                guard l.w >= 2, l.h >= 2, g.w >= 1, g.h >= 1, g.n >= 1 else { throw ThatchError.block(s.id) }
                list.append(Site(id: s.id, material: s.material, lattice: l, grid: g,
                                 heights: try floats(l.heights, l.w * l.h, s.id), normals: try floats(l.normals, l.w * l.h * 3, s.id),
                                 cells: try bytes(l.cells, (l.w - 1) * (l.h - 1), s.id), weights: try bytes(g.weights, g.w * g.h, s.id)))
            }
        }
        sites = list
    }

    public init(sceneDir: URL, scene: SceneManifest.Thatch) throws {
        try self.init(scene: scene, data: try Data(contentsOf: sceneDir.appendingPathComponent(scene.data.file)))
    }

    private static func smoothstep(_ a: Double, _ b: Double, _ x: Double) -> Double {
        let t = min(max((x - a) / (b - a), 0), 1)
        return t * t * (3 - 2 * t)
    }

    /// coastal-shader.mjs amongBlades at `distance` metres from the cab.
    public func among(_ distance: Double) -> Double {
        1 - Self.smoothstep(scene.radius * scene.near, scene.radius, distance)
    }

    /// The u that reads `v` (0..1) from the ramp picture, filtered between its texels.
    public func rampU(_ v: Double) -> Float {
        let ramp = Double(max(2, scene.ramp))
        return Float((min(max(v, 0), 1) * (ramp - 1) + 0.5) / ramp)
    }

    /// The layer with the cab at (x, z), its corners about `origin` (game metres).
    public func mesh(x fx: Double, z fz: Double, origin: SIMD3<Double> = .zero) -> Mesh {
        var out = Mesh()
        let radius = scene.radius, lift = scene.lift
        for site in sites {
            let first = out.indices.count, firstVertex = out.vertices.count
            var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = -low
            let L = site.lattice, G = site.grid, n = G.n, step = scene.latticeM / Double(n)
            let gi0 = max(G.i0, Int((( fx - radius) / step).rounded(.up))), gi1 = min(G.i0 + G.w - 1, Int(((fx + radius) / step).rounded(.down)))
            let gj0 = max(G.j0, Int(((fz - radius) / step).rounded(.up))), gj1 = min(G.j0 + G.h - 1, Int(((fz + radius) / step).rounded(.down)))
            guard gi1 > gi0, gj1 > gj0 else { continue }
            let cols = gi1 - gi0 + 1, rows = gj1 - gj0 + 1
            var value = [Double](repeating: 0, count: cols * rows)
            var at = [Int32](repeating: -1, count: cols * rows)
            for gj in gj0...gj1 {
                for gi in gi0...gi1 {
                    let w = site.weights[(gj - G.j0) * G.w + gi - G.i0]
                    guard w > 0 else { continue }
                    let x = Double(gi) * step, z = Double(gj) * step
                    value[(gj - gj0) * cols + gi - gi0] = Double(w) / 255 * among(((x - fx) * (x - fx) + (z - fz) * (z - fz)).squareRoot())
                }
            }
            func latticeAt(_ li: Int, _ lj: Int) -> Int {
                li < L.i0 || lj < L.j0 || li >= L.i0 + L.w || lj >= L.j0 + L.h ? -1 : (lj - L.j0) * L.w + li - L.i0
            }
            func floorDiv(_ a: Int, _ b: Int) -> Int { a >= 0 ? a / b : -((-a + b - 1) / b) }
            func vertex(_ gi: Int, _ gj: Int) -> Int32 {
                let k = (gj - gj0) * cols + gi - gi0
                if at[k] != -1 { return at[k] }
                let ci = floorDiv(gi, n), cj = floorDiv(gj, n), a = gi - ci * n, b = gj - cj * n
                // (barycentric on the north-west triangle when a + b <= n, else the south-east; a corner with no weight is never read)
                let terms: [(Int, Int, Int)] = a + b <= n
                    ? [(ci, cj, n - a - b), (ci + 1, cj, a), (ci, cj + 1, b)]
                    : [(ci + 1, cj + 1, a + b - n), (ci, cj + 1, n - a), (ci + 1, cj, n - b)]
                var y = 0.0, normal = SIMD3<Double>.zero
                for (li, lj, t) in terms where t != 0 {
                    let v = latticeAt(li, lj)
                    guard v >= 0, !site.heights[v].isNaN else { at[k] = -2; return -2 }
                    let weight = Double(t), o = v * 3
                    y += Double(site.heights[v]) * weight
                    let nx = Double(site.normals[o]), ny = Double(site.normals[o + 1]), nz = Double(site.normals[o + 2])
                    normal += SIMD3<Double>(nx, ny, nz) * weight
                }
                let length = simd_length(normal)
                let unit = length > 0 ? normal / length : SIMD3(0, 1, 0)
                let p = SIMD3<Float>(Float(Double(gi) * step - origin.x), Float(y / Double(n) + lift - origin.y), Float(Double(gj) * step - origin.z))
                at[k] = Int32(out.vertices.count)
                out.vertices.append(ParkVertex(position: p, normal: SIMD3<Float>(Float(unit.x), Float(unit.y), Float(unit.z))))
                out.uvs.append(SIMD2(rampU(value[k]), 0.5))
                low = simd_min(low, p)
                high = simd_max(high, p)
                return at[k]
            }
            func cellBit(_ gi: Int, _ gj: Int, upper: Bool) -> Bool {
                let ci = floorDiv(gi, n), cj = floorDiv(gj, n)
                guard ci >= L.i0, cj >= L.j0, ci < L.i0 + L.w - 1, cj < L.j0 + L.h - 1 else { return false }
                return site.cells[(cj - L.j0) * (L.w - 1) + ci - L.i0] & (upper ? 1 : 2) != 0
            }
            func triangle(_ p: (Int, Int), _ q: (Int, Int), _ r: (Int, Int)) {
                let seen = [p, q, r].contains { value[($0.1 - gj0) * cols + $0.0 - gi0] > 0 }
                guard seen else { return }
                let a = vertex(p.0, p.1), b = vertex(q.0, q.1), c = vertex(r.0, r.1)
                guard a >= 0, b >= 0, c >= 0 else { return }
                out.indices.append(contentsOf: [UInt32(a), UInt32(b), UInt32(c)])
            }
            for gj in gj0..<gj1 {
                for gi in gi0..<gi1 {
                    // (the game's lattice diagonal: the north-west half then the south-east, each in the lattice triangle its corners' sums fall in)
                    let sum = (gi - floorDiv(gi, n) * n) + (gj - floorDiv(gj, n) * n)
                    if cellBit(gi, gj, upper: sum + 1 <= n) { triangle((gi, gj), (gi, gj + 1), (gi + 1, gj)) }
                    if cellBit(gi, gj, upper: sum + 2 <= n) { triangle((gi + 1, gj), (gi, gj + 1), (gi + 1, gj + 1)) }
                }
            }
            if out.indices.count > first {
                out.parts.append(Mesh.Part(material: site.material, indexOffset: first, indexCount: out.indices.count - first, low: low, high: high))
            } else {
                out.vertices.removeSubrange(firstVertex...)
                out.uvs.removeSubrange(firstVertex...)
            }
        }
        return out
    }
}
