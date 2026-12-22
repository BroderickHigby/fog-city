import Foundation
import simd

extension SceneManifest {
    /// The grass blades near the cab on the coastal meadows and Pier 39's beds (export-scene.mjs
    /// exportGrass, from visionos/tools/capture-turf-tufts.mjs): the game's own tufts near the drive's
    /// streets (waterfront/landscape/turf.mjs chunkTufts in the game's page), its blade field's settings
    /// (blades.js BLADE_QUALITY at the look's level, REBUILD_M, KEEP_M), the clump's six blades
    /// (tuftGeometry) and the blades' colour picture and finish (grass.fcm).
    public struct Grass: Decodable {
        public struct Tufts: Decodable {
            public struct Units: Decodable {
                public var yaw: Double
                public var height: Double
                public var width: Double
                public var lean: Double
            }
            public var file: String
            public var count: Int
            public var bytes: Int
            public var units: Units
        }
        /// One of the game's turf rasters (a coastal site or a planted bed), in the order the game's
        /// field took them: its bounds [x0, z0, x1, z1] and its chunks' tufts [cx, cz, first, count].
        public struct Raster: Decodable {
            public var id: String
            public var bounds: [Double]
            public var chunks: [[Int]]
        }
        public struct Spec: Decodable {
            public var radius: Double
            public var near: Double
            public var power: Double
            public var capacity: Int
        }
        /// One of the clump's blades: its corners (x across, t up, 0), its blade attribute [ox, oz, yaw, h],
        /// its lean and its triangles (corner numbers within the blade, wound as the game winds them).
        public struct Blade: Decodable {
            public var corners: [[Float]]
            public var blade: [Float]
            public var lean: Float
            public var triangles: [Int]
        }
        public struct Picture: Decodable {
            public var leaves: Int
            public var variations: Int
            public var rows: Int
            public var width: Int
            public var height: Int
        }
        public var file: String
        public var source: String
        public var tufts: Tufts
        public var rasters: [Raster]
        public var spec: Spec
        /// The game's look level whose settings these are (BLADE_QUALITY.high: the app draws the game's high look).
        public var lookLevel: String
        public var rebuildM: Double
        public var keepM: Double
        public var chunkM: Double
        public var wet: Double
        public var blades: [Blade]
        public var picture: Picture
    }
}

/// The game's tufts near the drive's streets, as the scene holds them (grass-tufts.bin: x, y, z and
/// rank as the game's own floats, yaw, height, width and lean in whole steps, the photograph's colour
/// and the tuft's leaf in the colour picture), with each raster's chunks.
public struct GrassTufts {
    public struct Tuft: Equatable {
        public var x: Float
        public var y: Float
        public var z: Float
        public var yaw: Float
        public var height: Float
        public var width: Float
        public var rank: Float
        public var lean: Float
        public var leaf: UInt8
    }
    public struct Chunk: Equatable {
        public var raster: Int
        public var cx: Int
        public var cz: Int
        public var first: Int
        public var count: Int
    }
    public let scene: SceneManifest.Grass
    public let tufts: [Tuft]
    /// The chunks with tufts, by raster, cx and cz.
    public let chunks: [GrassChunkKey: Chunk]

    public enum GrassError: Error { case size(Int, Int), chunk(String) }

    public init(scene: SceneManifest.Grass, data: Data) throws {
        let stride = scene.tufts.bytes
        guard stride >= 28, data.count == scene.tufts.count * stride else { throw GrassError.size(data.count, scene.tufts.count * stride) }
        self.scene = scene
        let units = scene.tufts.units
        var list: [Tuft] = []
        list.reserveCapacity(scene.tufts.count)
        data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            for i in 0..<scene.tufts.count {
                let o = i * stride
                let x = Float(bitPattern: raw.loadUnaligned(fromByteOffset: o, as: UInt32.self).littleEndian)
                let y = Float(bitPattern: raw.loadUnaligned(fromByteOffset: o + 4, as: UInt32.self).littleEndian)
                let z = Float(bitPattern: raw.loadUnaligned(fromByteOffset: o + 8, as: UInt32.self).littleEndian)
                let rank = Float(bitPattern: raw.loadUnaligned(fromByteOffset: o + 12, as: UInt32.self).littleEndian)
                let yaw = Double(raw.loadUnaligned(fromByteOffset: o + 16, as: UInt16.self).littleEndian) * units.yaw
                let height = Double(raw.loadUnaligned(fromByteOffset: o + 18, as: UInt16.self).littleEndian) * units.height
                let width = Double(raw.loadUnaligned(fromByteOffset: o + 20, as: UInt16.self).littleEndian) * units.width
                let lean = Double(Int16(bitPattern: raw.loadUnaligned(fromByteOffset: o + 22, as: UInt16.self).littleEndian)) * units.lean
                list.append(Tuft(x: x, y: y, z: z, yaw: Float(yaw), height: Float(height), width: Float(width), rank: rank, lean: Float(lean),
                                 leaf: raw[o + 27]))
            }
        }
        tufts = list
        var byKey: [GrassChunkKey: Chunk] = [:]
        for (r, raster) in scene.rasters.enumerated() {
            for c in raster.chunks {
                guard c.count == 4, c[2] >= 0, c[3] >= 0, c[2] + c[3] <= list.count else { throw GrassError.chunk(raster.id) }
                byKey[GrassChunkKey(raster: r, cx: c[0], cz: c[1])] = Chunk(raster: r, cx: c[0], cz: c[1], first: c[2], count: c[3])
            }
        }
        chunks = byKey
    }

    public init(sceneDir: URL, scene: SceneManifest.Grass) throws {
        try self.init(scene: scene, data: try Data(contentsOf: sceneDir.appendingPathComponent(scene.tufts.file)))
    }
}

public struct GrassChunkKey: Hashable {
    public var raster: Int
    public var cx: Int
    public var cz: Int
}

/// The game's blade field (waterfront/landscape/blades.js createBladeField's update and assemble) on the
/// scene's tufts: which tufts it keeps with the cab at a place, in its order. As the game's: the chunks
/// within its radius and a metre of the cab, nearest first; a chunk's tufts whose rank is below what the
/// rule keeps at their distance less a metre (the cab moves before the next list), up to its capacity;
/// the list made again when a chunk comes into reach or the cab has gone a metre since. Every chunk is at
/// hand here (the game makes a few each frame within its 2.5 ms); off the streets only the tufts the
/// streets ever see are (the scene's), so a lawn driven onto has fewer than the game's.
/// (visionos/tests/drift-guard.spec-node.mjs holds blades.js's lines; Fixtures/reference-turf.json holds
/// this to the game's own field in its page.)
public struct GrassField {
    public struct Want: Equatable {
        public var key: GrassChunkKey
        public var d: Double
    }
    public let tufts: GrassTufts
    /// The tufts kept now, by their place in `tufts.tufts`, in the game's order.
    public private(set) var kept: [Int] = []
    /// Whether the field hides itself (the eye far above the ground: never from the cab).
    public private(set) var hidden = false
    /// How many times the list was made.
    public private(set) var assembled = 0
    private var built = (x: Double.infinity, z: Double.infinity)
    private var dirty = false
    private var cached: [GrassChunkKey: (cx: Int, cz: Int)] = [:]

    public init(tufts: GrassTufts) {
        self.tufts = tufts
        dirty = !tufts.scene.rasters.isEmpty
    }

    /// turf.mjs keepAt: the rank below which tufts stand at `distance` from the cab.
    public static func keepAt(_ distance: Double, near: Double, power: Double) -> Double {
        min(2, 1.25 * pow(near / max(distance, 0.01), power))
    }

    /// turf.mjs chunkDistance.
    public static func chunkDistance(_ cx: Int, _ cz: Int, _ x: Double, _ z: Double, size: Double) -> Double {
        let ax = Double(cx) * size, az = Double(cz) * size
        let dx = max(ax - x, 0, x - ax - size), dz = max(az - z, 0, z - az - size)
        return (dx * dx + dz * dz).squareRoot()
    }

    /// blades.js wanted: the chunks within the radius and a metre, nearest first (rasters in order, then cx, then cz, as the game's sort keeps them).
    public func wanted(x: Double, z: Double) -> [Want] {
        let scene = tufts.scene, size = scene.chunkM
        let r = scene.spec.radius + size, reach = scene.spec.radius + scene.rebuildM
        var out: [(want: Want, order: Int)] = []
        for (index, raster) in scene.rasters.enumerated() where raster.bounds.count == 4 {
            let b = raster.bounds
            let bx = max(b[0] - x, 0, x - b[2]), bz = max(b[1] - z, 0, z - b[3])
            guard (bx * bx + bz * bz).squareRoot() <= r else { continue }
            let cx0 = Int((max(b[0], x - r) / size).rounded(.down)), cx1 = Int((min(b[2], x + r) / size).rounded(.down))
            let cz0 = Int((max(b[1], z - r) / size).rounded(.down)), cz1 = Int((min(b[3], z + r) / size).rounded(.down))
            guard cx0 <= cx1, cz0 <= cz1 else { continue }
            for cx in cx0...cx1 {
                for cz in cz0...cz1 {
                    let d = Self.chunkDistance(cx, cz, x, z, size: size)
                    if d <= reach { out.append((Want(key: GrassChunkKey(raster: index, cx: cx, cz: cz), d: d), out.count)) }
                }
            }
        }
        out.sort { a, b in a.want.d != b.want.d ? a.want.d < b.want.d : a.order < b.order }
        return out.map { $0.want }
    }

    /// blades.js update with the cab at (x, z) (`eyeY` over `ground`: the field hides itself past its
    /// radius and 8 m up). Returns whether the list was made again.
    @discardableResult
    public mutating func update(x: Double, z: Double, eyeY: Double? = nil, ground: Double? = nil) -> Bool {
        let scene = tufts.scene
        guard !scene.rasters.isEmpty else { return false }
        if let eyeY, let ground, eyeY - ground > scene.spec.radius + 8 {
            hidden = true
            return false
        }
        hidden = false
        let list = wanted(x: x, z: z)
        for want in list where cached[want.key] == nil {
            cached[want.key] = (want.key.cx, want.key.cz)
            dirty = true
        }
        let keep = scene.spec.radius + scene.keepM
        cached = cached.filter { Self.chunkDistance($0.value.cx, $0.value.cz, x, z, size: scene.chunkM) <= keep }
        let moved = ((x - built.x) * (x - built.x) + (z - built.z) * (z - built.z)).squareRoot()
        guard dirty || moved > scene.rebuildM else { return false }
        dirty = false
        assemble(x: x, z: z, list: list)
        return true
    }

    /// blades.js assemble: each chunk's kept tufts in the list's order.
    private mutating func assemble(x: Double, z: Double, list: [Want]) {
        let scene = tufts.scene, spec = scene.spec, rebuild = scene.rebuildM
        let all = tufts.tufts
        var out: [Int] = []
        out.reserveCapacity(min(spec.capacity, kept.count + 256))
        for want in list {
            guard let chunk = tufts.chunks[want.key], chunk.count > 0 else { continue }
            let prefix = keptCount(chunk, below: Self.keepAt(max(0, want.d - rebuild), near: spec.near, power: spec.power))
            if Self.keepAt(want.d + scene.chunkM * 2.0.squareRoot() + rebuild, near: spec.near, power: spec.power) >= 1 {
                let count = min(prefix, spec.capacity - out.count)
                for i in 0..<max(0, count) { out.append(chunk.first + i) }
            } else {
                var i = 0
                while i < prefix && out.count < spec.capacity {
                    let t = all[chunk.first + i]
                    let dx = Double(t.x) - x, dz = Double(t.z) - z
                    let d = (dx * dx + dz * dz).squareRoot()
                    let gone = Double(t.rank) >= Self.keepAt(max(0, d - rebuild), near: spec.near, power: spec.power) || d > spec.radius + rebuild
                    if !gone { out.append(chunk.first + i) }
                    i += 1
                }
            }
            if out.count >= spec.capacity { break }
        }
        kept = out
        built = (x, z)
        assembled += 1
    }

    /// turf.mjs keptCount: how many of a chunk's rank-sorted tufts are below `keep`.
    private func keptCount(_ chunk: GrassTufts.Chunk, below keep: Double) -> Int {
        var lo = 0, hi = chunk.count
        while lo < hi {
            let mid = (lo + hi) >> 1
            if Double(tufts.tufts[chunk.first + mid].rank) < keep { lo = mid + 1 } else { hi = mid }
        }
        return lo
    }
}

/// The blades of the kept tufts as the game's vertex shader places them (blades.js VERTEX_BEGIN,
/// VERTEX_NORMAL; visionos/core/grass-blades.mjs tuftBlades has the same sums): each blade bent, sized
/// and faded for the cab and the eye at the moment the list is made, its normal the shader's, each
/// corner's place in the colour picture its tuft's leaf by the blade's variation, its height up the
/// picture's rows its t up the blade. RealityKit has no vertex shader, so they are made here when the
/// list is (the cab a metre on, or a chunk come into reach), the wind's sway at the clock's 0 (one frame
/// of the game's wind, still), and each blade wound toward the eye (the game draws both sides with one
/// normal; drawn once, toward the eye, it shows the side the eye sees with the game's normal).
public enum GrassBladeMesh {
    /// Corners and indices a tuft takes at most (six blades of seven corners and five triangles).
    public static func room(_ scene: SceneManifest.Grass) -> (vertices: Int, indices: Int) {
        (scene.blades.reduce(0) { $0 + $1.corners.count }, scene.blades.reduce(0) { $0 + $1.triangles.count })
    }

    private static func smoothstep(_ a: Double, _ b: Double, _ x: Double) -> Double {
        let t = min(max((x - a) / (b - a), 0), 1)
        return t * t * (3 - 2 * t)
    }

    /// Writes the blades of `kept` (from the field) into the buffers, about `origin` (metres, the game's
    /// frame), with the cab at `focus` (x, z, heading) and the eye at `eye`; `seconds` the wind's clock.
    /// Blades with no height (faded out, or lying flat) are left out. Returns the corners and indices
    /// written and their bounds about the origin.
    public static func build(tufts: GrassTufts, kept: [Int], origin: SIMD3<Double>, focus: (x: Double, z: Double, heading: Double),
                             eye: SIMD3<Double>, seconds: Double = 0,
                             vertices: UnsafeMutableBufferPointer<ParkVertex>, uvs: UnsafeMutableBufferPointer<SIMD2<Float>>,
                             indices: UnsafeMutableBufferPointer<UInt32>) -> (vertices: Int, indices: Int, low: SIMD3<Float>, high: SIMD3<Float>) {
        let scene = tufts.scene, spec = scene.spec, picture = scene.picture
        let columns = Double(max(1, picture.width)), rows = Double(max(1, picture.rows)), variations = picture.variations
        let ahead = SIMD2(sin(focus.heading), -cos(focus.heading)), across = SIMD2(-ahead.y, ahead.x)
        var nv = 0, ni = 0
        var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = -low
        for index in kept {
            let tuft = tufts.tufts[index]
            let root = SIMD3(Double(tuft.x), Double(tuft.y), Double(tuft.z))
            let height = Double(tuft.height), width = Double(tuft.width), rank = Double(tuft.rank), tuftLean = Double(tuft.lean)
            let carX = root.x - focus.x, carZ = root.z - focus.z, carY = max(0, eye.y - root.y - 3)
            let dCar = (carX * carX + carZ * carZ + carY * carY).squareRoot()
            let keepNow = min(2, 1.25 * pow(spec.near / max(dCar, 0.01), spec.power))
            let alive = (1 - smoothstep(keepNow * 0.8, keepNow, rank)) * (1 - smoothstep(spec.radius * 0.82, spec.radius, dCar))
            let rel = SIMD2(carX, carZ)
            let under = (1 - smoothstep(2.1, 2.6, abs(simd_dot(rel, ahead)))) * (1 - smoothstep(0.8, 1.1, abs(simd_dot(rel, across))))
            let toEye = eye - root
            let dCam = simd_length(toEye)
            let spread = min(max(0.85 + height * 2.2, 0.9), 1.5) * min(1, alive * 3)
            let yaw = Double(tuft.yaw), ct = cos(yaw), st = sin(yaw)
            let wave0 = root.x * 0.23 + root.z * 0.09 - seconds * 1.7, wave1 = root.x * 0.06 + root.z * 0.31 - seconds * 2.9
            let leafColumn = Int(tuft.leaf) * variations
            for blade in scene.blades {
                let bx = Double(blade.blade[0]), bz = Double(blade.blade[1]), byaw = Double(blade.blade[2]), bh = Double(blade.blade[3])
                let bladeH = height * bh * alive * (1 - 0.75 * under)
                guard bladeH >= 0.002, nv + blade.corners.count <= vertices.count, ni + blade.triangles.count <= indices.count else { continue }
                let bladeW = width * max(0.55, dCam / 9)
                let grassYaw = yaw + byaw, cy = cos(grassYaw), sy = sin(grassYaw)
                let n = simd_normalize(SIMD3(sin(grassYaw), 1.7, cos(grassYaw)))
                let normal = SIMD3<Float>(Float(n.x), Float(n.y), Float(n.z))
                let lean = Double(blade.lean) * (0.6 + height * 2) + tuftLean * 0.5 + under * 1.4
                let wave = sin(wave0) * 0.6 + sin(wave1 + byaw) * 0.4
                let sway = (0.35 + 0.65 * wave) * bladeH * 0.32
                let offsetX = (ct * bx + st * bz) * spread, offsetZ = (-st * bx + ct * bz) * spread
                let variation = (rank * 37 + byaw * 0.61) - (rank * 37 + byaw * 0.61).rounded(.down)
                let column = leafColumn + min(variations - 1, Int(variation * Double(variations)))
                let u = Float((Double(column) + 0.5) / columns)
                let first = nv
                for corner in blade.corners {
                    let px = Double(corner[0]), t = Double(corner[1])
                    let lx = px * bladeW, lz = lean * t * t * bladeH
                    let ly = t * bladeH / (1 + lean * lean * t * t).squareRoot()
                    let swayT = sway * t * t
                    let wx = root.x + offsetX + cy * lx + sy * lz + 0.93 * swayT - origin.x
                    let wy = root.y + ly - origin.y
                    let wz = root.z + offsetZ - sy * lx + cy * lz + 0.36 * swayT - origin.z
                    let p = SIMD3(Float(wx), Float(wy), Float(wz))
                    vertices[nv] = ParkVertex(position: p, normal: normal)
                    uvs[nv] = SIMD2(u, Float(1 - (0.5 + t * (rows - 1)) / rows))
                    low = simd_min(low, p)
                    high = simd_max(high, p)
                    nv += 1
                }
                // (the blade's front, as its triangles wind, faces its lean: +z of its own frame)
                let front = (toEye.x - offsetX) * sy + (toEye.z - offsetZ) * cy >= 0
                var k = 0
                while k + 2 < blade.triangles.count {
                    let a = UInt32(first + blade.triangles[k]), b = UInt32(first + blade.triangles[k + 1]), c = UInt32(first + blade.triangles[k + 2])
                    indices[ni] = a
                    indices[ni + 1] = front ? b : c
                    indices[ni + 2] = front ? c : b
                    ni += 3
                    k += 3
                }
            }
        }
        return (nv, ni, low, high)
    }
}
