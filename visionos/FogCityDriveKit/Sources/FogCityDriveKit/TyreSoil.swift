import Foundation
import simd

/// The turf, grass and earth the cab's tyres lift from soft ground, as the web game draws them
/// (waterfront/contact-effects/soil.mjs throws the bits; soil-view.js draws them as three instanced
/// meshes, a kind each: clippings, blades, earth; both run in the drive core, read by
/// visionos/core/tyre-marks.mjs).
///
/// The core reads the game's view after each tick it moves the soil (DriveCore.tyreSoil(), when the
/// frame's `soil` moves): every drawn bit's instance matrix as the view set it, and its colour as a
/// row of the view's own palette with that row's share against the turf colour the view fades a
/// resting bit to. `apply` keeps them here. `writeCorners` puts every bit of a kind into a
/// low-level mesh's corners as three's shader moves an instance's (the matrix on the shape's
/// corners; the normal over each column's squared length, then the columns); `writeUVs` picks its
/// colour from one palette picture (`paletteTexels`): a row of the picture a palette row, its two
/// columns that colour and the turf, the bit's uv between them at its share, so the picture's
/// filtering mixes the two colours as the view's `tint.lerp(turf, 1 - fade)` does. A two-sided
/// shape (the grass: the view's DoubleSide) is written twice, its back turned round with its
/// normals turned over, as three's two-sided lighting turns a back face's normal.
public struct TyreSoil {
    /// tyreSoilInfo(): the kinds, the packed layout (SOIL_HEAD, SOIL_ROW in tyre-marks.mjs), the
    /// pool's size, the view's three shapes and finishes, and its palette's rows and turf colour
    /// (linear, as three holds them).
    public struct Info: Decodable, Equatable {
        public var kinds: [String]
        public var head: [String]
        public var row: [String]
        public var width: Int
        public var capacity: Int
        public var shapes: [Shape]
        public var rows: [Row]
        public var turf: [Double]
        public var source: String

        /// A kind's shape as its geometry holds it (corners x, y, z; their normals; its triangles)
        /// and its material: colour, roughness, metalness, whether both faces are drawn, shadows.
        public struct Shape: Decodable, Equatable {
            public var positions: [Float]
            public var normals: [Float]
            public var indices: [Int]
            public var tint: [Double]
            public var roughness: Double
            public var metalness: Double
            public var doubleSided: Bool
            public var castShadow: Bool
            public var receiveShadow: Bool
        }

        /// A colour of the view's palette and the kind it colours.
        public struct Row: Decodable, Equatable {
            public var kind: String
            public var colour: [Double]
        }
    }

    /// A drawn bit: its instance matrix (three's: its three columns and the place), its colour's
    /// palette row and how much of that row's colour it shows (1: all of it; 0: the turf colour).
    public struct Bit: Equatable {
        public var x: SIMD3<Float>
        public var y: SIMD3<Float>
        public var z: SIMD3<Float>
        public var place: SIMD3<Float>
        public var row: Int
        public var share: Float
    }

    /// The head and row the core packs, in tyre-marks.mjs's order (TyreSoilTests checks them against the bundle).
    public static let head = ["clippings", "blades", "earth"]
    public static let row = ["m0", "m1", "m2", "m4", "m5", "m6", "m8", "m9", "m10", "m12", "m13", "m14", "row", "share"]
    /// The palette picture's texels a row high (its rows stay apart under filtering).
    public static let texelsARow = 4

    public let info: Info
    /// The drawn bits of each kind, in the view's order.
    public private(set) var bits: [[Bit]]

    public init(info: Info) {
        self.info = info
        bits = Array(repeating: [], count: info.shapes.count)
    }

    /// Every bit drawn now.
    public var count: Int {
        var n = 0
        for list in bits { n += list.count }
        return n
    }

    /// Takes a reading of the core (tyre-marks.mjs soilPacked): the bits the view draws now. False
    /// for a reading that is not the soil, which changes nothing.
    @discardableResult
    public mutating func apply(_ packed: [Double]) -> Bool {
        let h = TyreSoil.head.count, w = info.width, kinds = info.shapes.count
        guard w == TyreSoil.row.count, kinds == h, packed.count >= h else { return false }
        var total = 0
        for k in 0..<h {
            let n = packed[k]
            guard n.isFinite, n >= 0, n <= Double(info.capacity) else { return false }
            total += Int(n)
        }
        guard packed.count == h + total * w else { return false }
        var out: [[Bit]] = []
        var at = h
        for k in 0..<h {
            var list: [Bit] = []
            let n = Int(packed[k])
            list.reserveCapacity(n)
            for _ in 0..<n {
                let x = SIMD3<Float>(Float(packed[at]), Float(packed[at + 1]), Float(packed[at + 2]))
                let y = SIMD3<Float>(Float(packed[at + 3]), Float(packed[at + 4]), Float(packed[at + 5]))
                let z = SIMD3<Float>(Float(packed[at + 6]), Float(packed[at + 7]), Float(packed[at + 8]))
                let place = SIMD3<Float>(Float(packed[at + 9]), Float(packed[at + 10]), Float(packed[at + 11]))
                let row = packed[at + 12], share = packed[at + 13]
                guard row.isFinite, row >= 0, Int(row) < info.rows.count, share.isFinite else { return false }
                list.append(Bit(x: x, y: y, z: z, place: place, row: Int(row), share: Float(min(max(share, 0), 1))))
                at += w
            }
            out.append(list)
        }
        bits = out
        return true
    }

    /// Empties the soil (a new drive).
    public mutating func clear() {
        bits = Array(repeating: [], count: info.shapes.count)
    }

    /// The corners a bit of a kind is written with: its shape's, twice for a two-sided shape.
    public func cornersABit(kind k: Int) -> Int {
        guard k >= 0, k < info.shapes.count else { return 0 }
        let shape = info.shapes[k], n = shape.positions.count / 3
        return shape.doubleSided ? n * 2 : n
    }

    /// The triangle corners (indices) a bit of a kind is written with: its shape's, twice for a two-sided shape.
    public func indicesABit(kind k: Int) -> Int {
        guard k >= 0, k < info.shapes.count else { return 0 }
        let shape = info.shapes[k]
        return shape.doubleSided ? shape.indices.count * 2 : shape.indices.count
    }

    /// Where each kind's corners and indices begin in a mesh that holds the whole pool of every
    /// kind (the view's meshes are each sized to the pool), and the totals.
    public func layout() -> (vertices: [Int], indices: [Int], vertexCount: Int, indexCount: Int) {
        var vertices: [Int] = [], indices: [Int] = []
        var v = 0, i = 0
        for k in 0..<info.shapes.count {
            vertices.append(v)
            indices.append(i)
            v += cornersABit(kind: k) * info.capacity
            i += indicesABit(kind: k) * info.capacity
        }
        return (vertices, indices, v, i)
    }

    /// The triangles of the whole pool, as layout() places every kind's bits (written once: each
    /// tick draws the first bits of each kind). A back is the front's triangles turned round.
    public func poolIndices() -> [UInt32] {
        let places = layout()
        var out: [UInt32] = []
        out.reserveCapacity(places.indexCount)
        for k in 0..<info.shapes.count {
            let shape = info.shapes[k], corners = shape.positions.count / 3, step = cornersABit(kind: k)
            for b in 0..<info.capacity {
                let first = places.vertices[k] + b * step
                for index in shape.indices { out.append(UInt32(first + index)) }
                if shape.doubleSided {
                    let back = first + corners
                    var t = 0
                    while t + 2 < shape.indices.count {
                        out.append(UInt32(back + shape.indices[t]))
                        out.append(UInt32(back + shape.indices[t + 2]))
                        out.append(UInt32(back + shape.indices[t + 1]))
                        t += 3
                    }
                }
            }
        }
        return out
    }

    /// The palette picture: a row of `texelsARow` texels for each palette row, from the top, its
    /// left texel that row's colour and its right the turf's (RGBA, sRGB, opaque), two texels wide.
    public func paletteTexels() -> (bytes: [UInt8], width: Int, height: Int) {
        let width = 2, height = max(info.rows.count, 1) * TyreSoil.texelsARow
        var bytes = [UInt8](repeating: 255, count: width * height * 4)
        let turf = TyreSoil.srgbBytes(info.turf)
        for (r, row) in info.rows.enumerated() {
            let colour = TyreSoil.srgbBytes(row.colour)
            for y in 0..<TyreSoil.texelsARow {
                let line = (r * TyreSoil.texelsARow + y) * width
                for c in 0..<3 {
                    bytes[line * 4 + c] = colour[c]
                    bytes[(line + 1) * 4 + c] = turf[c]
                }
            }
        }
        return (bytes, width, height)
    }

    /// The uv of a bit's colour in the palette picture: its row's middle, and between the row's
    /// colour (the left texel's middle) and the turf (the right's) at its share.
    public func uv(row: Int, share: Float) -> SIMD2<Float> {
        let rows = Float(max(info.rows.count, 1)), high = Float(TyreSoil.texelsARow)
        let u = 0.25 + 0.5 * (1 - min(max(share, 0), 1))
        let v = 1 - (Float(row) * high + high / 2) / (rows * high)
        return SIMD2(u, v)
    }

    /// The colour (linear) the picture gives a bit: its row's colour toward the turf at its share,
    /// as the view's lerp has it (for the tests; the picture's bytes are the colours in sRGB).
    public func colour(row: Int, share: Float) -> SIMD3<Float> {
        guard row >= 0, row < info.rows.count, info.rows[row].colour.count == 3, info.turf.count == 3 else { return .zero }
        let e = info.rows[row].colour, t = info.turf
        let base = SIMD3<Float>(Float(e[0]), Float(e[1]), Float(e[2])), turf = SIMD3<Float>(Float(t[0]), Float(t[1]), Float(t[2]))
        return turf + (base - turf) * share
    }

    /// Writes the drawn bits of a kind into a mesh's corners laid out by layout(): each bit's
    /// corners (game metres) and normals, its back's after them for a two-sided shape. Returns how
    /// many bits were written and the corners' bounds (nil: none, or a buffer too short).
    public func writeCorners(kind k: Int, into vertices: UnsafeMutableBufferPointer<ParkVertex>) -> (bits: Int, low: SIMD3<Float>, high: SIMD3<Float>)? {
        guard k >= 0, k < info.shapes.count, k < bits.count, !bits[k].isEmpty else { return nil }
        let shape = info.shapes[k], corners = shape.positions.count / 3, step = cornersABit(kind: k)
        let first = layout().vertices[k], list = bits[k]
        guard corners > 0, shape.normals.count == shape.positions.count, first + list.count * step <= vertices.count else { return nil }
        var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = SIMD3<Float>(repeating: -.greatestFiniteMagnitude)
        for (b, bit) in list.enumerated() {
            let x = bit.x, y = bit.y, z = bit.z, place = bit.place
            // (three's instanced normal: over each column's squared length, then the columns)
            let lengths = SIMD3<Float>(max(simd_length_squared(x), 1e-12), max(simd_length_squared(y), 1e-12), max(simd_length_squared(z), 1e-12))
            let at = first + b * step
            for c in 0..<corners {
                let p = SIMD3<Float>(shape.positions[c * 3], shape.positions[c * 3 + 1], shape.positions[c * 3 + 2])
                let n = SIMD3<Float>(shape.normals[c * 3], shape.normals[c * 3 + 1], shape.normals[c * 3 + 2]) / lengths
                let px: SIMD3<Float> = x * p.x
                let py: SIMD3<Float> = y * p.y
                let pz: SIMD3<Float> = z * p.z
                let corner: SIMD3<Float> = place + px + py + pz
                let nx: SIMD3<Float> = x * n.x
                let ny: SIMD3<Float> = y * n.y
                let nz: SIMD3<Float> = z * n.z
                let turned: SIMD3<Float> = nx + ny + nz
                let length = simd_length(turned)
                let normal: SIMD3<Float> = length > 0 ? turned / length : SIMD3<Float>(0, 1, 0)
                vertices[at + c] = ParkVertex(position: corner, normal: normal)
                if shape.doubleSided { vertices[at + corners + c] = ParkVertex(position: corner, normal: -normal) }
                low = simd_min(low, corner)
                high = simd_max(high, corner)
            }
        }
        return (list.count, low, high)
    }

    /// Writes the uvs of a kind's drawn bits into a mesh laid out by layout(): every corner of a bit
    /// (and its back's) its colour's place in the palette picture. Returns how many bits were written.
    @discardableResult
    public func writeUVs(kind k: Int, into uvs: UnsafeMutableBufferPointer<SIMD2<Float>>) -> Int {
        guard k >= 0, k < info.shapes.count, k < bits.count, !bits[k].isEmpty else { return 0 }
        let step = cornersABit(kind: k), first = layout().vertices[k], list = bits[k]
        guard step > 0, first + list.count * step <= uvs.count else { return 0 }
        for (b, bit) in list.enumerated() {
            let uv = self.uv(row: bit.row, share: bit.share)
            let at = first + b * step
            for c in 0..<step { uvs[at + c] = uv }
        }
        return list.count
    }

    /// A colour (linear, as three holds it) as sRGB bytes.
    public static func srgbBytes(_ linear: [Double]) -> [UInt8] {
        var out: [UInt8] = []
        for k in 0..<3 {
            let v = k < linear.count ? min(max(linear[k], 0), 1) : 0
            let s = v <= 0.0031308 ? v * 12.92 : 1.055 * pow(v, 1 / 2.4) - 0.055
            out.append(UInt8((s * 255).rounded()))
        }
        return out
    }
}
