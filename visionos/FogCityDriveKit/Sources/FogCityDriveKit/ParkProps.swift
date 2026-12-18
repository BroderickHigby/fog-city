import Foundation
import simd

/// The park groups' props from the scene (export-scene.mjs exportParkProps: the web game's
/// waterfront/park-life/props.js Props, its shapes welded): each kind in the order a prop names it
/// (ParkLifeInfo.props), with its finish, its tints and its shape. A kind's shape carries its
/// vertex colours, which the prop's tint multiplies (three's instanced vertex colours); the chart
/// board carries its picture's uvs instead, and the bubbles and strings neither (their finishes
/// hold their colour).
public struct ParkPropShapes {
    /// The finishes, in the file's order from its `firstMaterial`.
    public enum Finish: Int, CaseIterable {
        /// props.js's `mat`: rough .7, metal .05, both sides drawn.
        case prop = 0
        /// Its `glow`: the headphones' rings and bars, drawn as they are, whatever the light.
        case glow
        /// The bubbles' film, see-through.
        case bubble
        /// The easel's chart board, its picture.
        case board
        /// The kite strings.
        case string
    }
    public struct Shape {
        public var name: String
        public var finish: Finish
        public var positions: [SIMD3<Float>]
        public var normals: [SIMD3<Float>]
        /// Each corner's colour (linear), which the prop's tint multiplies; nil for the board, bubbles and strings.
        public var colours: [SIMD3<Float>]?
        /// The board's picture's uvs.
        public var uvs: [SIMD2<Float>]?
        public var indices: [UInt32]
        /// The kind's tints (linear), in the order a prop's tint picks them.
        public var tints: [SIMD3<Float>]
    }
    public enum ShapeError: Error, Equatable {
        case missing(String)
        case finish(String)
        case uncoloured(String)
    }
    public let shapes: [Shape]

    public init(file: FCMeshFile, scene: SceneManifest.ParkLife.Props) throws {
        shapes = try scene.kinds.map { (name: String) throws -> Shape in
            guard let listed = scene.nodes[name], let node = file.header.nodes.first(where: { $0.name == listed.node }),
                  let part = node.parts.first else { throw ShapeError.missing(name) }
            guard let finish = Finish(rawValue: listed.material) else { throw ShapeError.finish(name) }
            let colours = file.colours(part)
            if (finish == .prop || finish == .glow) && colours == nil { throw ShapeError.uncoloured(name) }
            let tints = (scene.tints[name] ?? [[1, 1, 1]]).map { (c: [Double]) -> SIMD3<Float> in
                SIMD3(Float(c.count > 0 ? c[0] : 1), Float(c.count > 1 ? c[1] : 1), Float(c.count > 2 ? c[2] : 1))
            }
            return Shape(name: name, finish: finish, positions: file.positions(part), normals: file.normals(part),
                         colours: colours, uvs: finish == .board ? file.uvs(part) : nil, indices: file.indices(part),
                         tints: tints.isEmpty ? [SIMD3(1, 1, 1)] : tints)
        }
    }
}

/// The props' colours as one palette picture: a texel for each kind's vertex colour times each of
/// its tints, seen in sRGB (ParkGroupMesh.srgb8), and for each kind and tint the texel each corner
/// picks (uv, bottom-left origin). The board keeps its own picture's uvs; the bubbles and strings
/// pick the first texel (their finishes hold their colour, with no picture).
public struct ParkPropPalette {
    public let side: Int
    /// `side` by `side` texels, row by row from the top; texels no corner picks are black.
    public let palette: [SIMD3<UInt8>]
    /// uvs[kind][tint][corner].
    public let uvs: [[[SIMD2<Float>]]]

    public init(shapes: ParkPropShapes) {
        var slots: [SIMD3<UInt8>: Int] = [:], order: [SIMD3<UInt8>] = []
        var slotsOf: [[[Int]]] = []
        for shape in shapes.shapes {
            var kind: [[Int]] = []
            for tint in shape.tints {
                guard let colours = shape.colours else { kind.append([]); continue }
                kind.append(colours.map { c in
                    let texel = ParkGroupMesh.srgb8(c * tint)
                    if let slot = slots[texel] { return slot }
                    slots[texel] = order.count
                    order.append(texel)
                    return order.count - 1
                })
            }
            slotsOf.append(kind)
        }
        var side = 1
        while side * side < max(order.count, 1) { side *= 2 }
        self.side = side
        palette = order + [SIMD3<UInt8>](repeating: .zero, count: side * side - order.count)
        let texel = { (slot: Int) -> SIMD2<Float> in
            SIMD2(Float((Double(slot % side) + 0.5) / Double(side)), Float(1 - (Double(slot / side) + 0.5) / Double(side)))
        }
        uvs = zip(shapes.shapes, slotsOf).map { shape, kind in
            kind.map { slots in
                if let own = shape.uvs { return own }
                return slots.isEmpty ? [SIMD2<Float>](repeating: texel(0), count: shape.positions.count) : slots.map(texel)
            }
        }
    }
}

/// All the props of a frame as one mesh: each prop a copy of its kind's corners, placed by its
/// basis and place as the game's instance matrix places them, its normals turned as three's
/// instanced normals are (the normal over each column's squared length, then the columns), and
/// its triangles listed by finish (all the props' first, then the glow's, the bubbles', the
/// boards' and the strings'). The mesh's place is `origin`: corners are written from it.
public enum ParkPropMesh {
    public struct Drawn: Equatable {
        /// Corners written.
        public var vertices: Int
        /// Indices written for each finish, in ParkPropShapes.Finish order, one after another.
        public var indices: [Int]
        /// Props drawn (those the buffers had room for).
        public var props: Int
        /// The bounds of the corners written (nil with none).
        public var bounds: ParkGroupMesh.Bounds?
    }

    /// Writes the props in `poses` (DriveCore.parkPropPoses, `propSize` numbers each) into the
    /// buffers, those that fit in the order given; a prop of an unknown kind is left out.
    @discardableResult
    public static func pose(_ poses: UnsafeBufferPointer<Double>, propSize: Int, origin: SIMD3<Double>,
                            shapes: ParkPropShapes, palette: ParkPropPalette,
                            vertices: UnsafeMutableBufferPointer<ParkVertex>, uvs: UnsafeMutableBufferPointer<SIMD2<Float>>,
                            indices: UnsafeMutableBufferPointer<UInt32>) -> Drawn {
        let finishes = ParkPropShapes.Finish.allCases.count
        guard propSize >= 14 else { return Drawn(vertices: 0, indices: [Int](repeating: 0, count: finishes), props: 0, bounds: nil) }
        // (which props fit, and how many indices each finish takes)
        var kept: [(at: Int, kind: Int, tint: Int, first: Int)] = []
        var counts = [Int](repeating: 0, count: finishes)
        var corners = 0, total = 0
        let n = poses.count / propSize
        for i in 0..<n {
            let o = i * propSize
            let kind = Int(poses[o]), tint = Int(poses[o + 1])
            guard kind >= 0, kind < shapes.shapes.count else { continue }
            let shape = shapes.shapes[kind]
            guard corners + shape.positions.count <= min(vertices.count, uvs.count),
                  total + shape.indices.count <= indices.count else { continue }
            kept.append((at: o, kind: kind, tint: min(max(tint, 0), shape.tints.count - 1), first: corners))
            corners += shape.positions.count
            total += shape.indices.count
            counts[shape.finish.rawValue] += shape.indices.count
        }
        var next = [Int](repeating: 0, count: finishes)
        for f in 1..<finishes { next[f] = next[f - 1] + counts[f - 1] }
        var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = -low
        for prop in kept {
            let o = prop.at, shape = shapes.shapes[prop.kind]
            let X = SIMD3(Float(poses[o + 2]), Float(poses[o + 3]), Float(poses[o + 4]))
            let Y = SIMD3(Float(poses[o + 5]), Float(poses[o + 6]), Float(poses[o + 7]))
            let Z = SIMD3(Float(poses[o + 8]), Float(poses[o + 9]), Float(poses[o + 10]))
            let P = SIMD3(Float(poses[o + 11] - origin.x), Float(poses[o + 12] - origin.y), Float(poses[o + 13] - origin.z))
            let xx = simd_dot(X, X), yy = simd_dot(Y, Y), zz = simd_dot(Z, Z)
            let basis = simd_float3x3(X, Y, Z)
            let turn = simd_float3x3(xx > 0 ? X / xx : .zero, yy > 0 ? Y / yy : .zero, zz > 0 ? Z / zz : .zero)
            let texels = palette.uvs[prop.kind][prop.tint]
            for k in 0..<shape.positions.count {
                let p = basis * shape.positions[k] + P
                let nrm = turn * shape.normals[k]
                let length = simd_length(nrm)
                vertices[prop.first + k] = ParkVertex(position: p, normal: length > 0 ? nrm / length : SIMD3(0, 1, 0))
                uvs[prop.first + k] = k < texels.count ? texels[k] : .zero
                low = simd_min(low, p)
                high = simd_max(high, p)
            }
            let f = shape.finish.rawValue
            for (k, index) in shape.indices.enumerated() { indices[next[f] + k] = index + UInt32(prop.first) }
            next[f] += shape.indices.count
        }
        return Drawn(vertices: corners, indices: counts, props: kept.count,
                     bounds: kept.isEmpty ? nil : ParkGroupMesh.Bounds(low: low, high: high))
    }
}
