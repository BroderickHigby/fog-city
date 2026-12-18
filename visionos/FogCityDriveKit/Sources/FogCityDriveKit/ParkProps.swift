import Foundation
import simd

/// Pieces the drive places each tick, each a copy of its kind's shape (export-scene.mjs: the park
/// groups' props, exportParkProps, the web game's waterfront/park-life/props.js Props welded; and
/// Marina Green's kites, exportKites, marina-boulevard/index.js createKites's): each kind in the
/// order a piece names it (ParkLifeInfo.props, the kites' KITE_KINDS), with the file's material it
/// is drawn in (counted from the scene's `firstMaterial`), its tints and its shape. A kind's shape
/// carries its vertex colours, which the piece's tint multiplies (three's instanced vertex
/// colours), and is drawn over the palette picture in its material's finish; a shape without
/// colours (the chart board with its picture's uvs, the bubbles, the strings and lines) is drawn in
/// its material as the file makes it.
public struct ParkPropShapes {
    /// The park's props' materials, in the file's order from its `firstMaterial`.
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
        /// The file's material it is drawn in, counted from the scene's `firstMaterial`.
        public var material: Int
        public var positions: [SIMD3<Float>]
        public var normals: [SIMD3<Float>]
        /// Each corner's colour (linear), which the piece's tint multiplies; nil for a shape drawn in its material's own colour.
        public var colours: [SIMD3<Float>]?
        /// A picture's uvs (the park's chart board).
        public var uvs: [SIMD2<Float>]?
        public var indices: [UInt32]
        /// The kind's tints (linear), in the order a piece's tint picks them.
        public var tints: [SIMD3<Float>]
        /// The park's finish of a prop's material (nil past the park's five).
        public var finish: Finish? { Finish(rawValue: material) }
    }
    public enum ShapeError: Error, Equatable {
        case missing(String)
        /// A material whose shapes are some coloured, some not.
        case mixed(String)
    }
    public let shapes: [Shape]
    /// The materials the shapes are drawn in (one past the largest), counted from `firstMaterial`.
    public let materials: Int
    /// Whether each material is drawn over the palette picture (its shapes carry colours).
    public let coloured: [Bool]

    public init(file: FCMeshFile, scene: SceneManifest.ParkLife.Props) throws {
        shapes = try scene.kinds.map { (name: String) throws -> Shape in
            guard let listed = scene.nodes[name], let node = file.header.nodes.first(where: { $0.name == listed.node }),
                  let part = node.parts.first, listed.material >= 0 else { throw ShapeError.missing(name) }
            let colours = file.colours(part)
            let tints = (scene.tints[name] ?? [[1, 1, 1]]).map { (c: [Double]) -> SIMD3<Float> in
                SIMD3(Float(c.count > 0 ? c[0] : 1), Float(c.count > 1 ? c[1] : 1), Float(c.count > 2 ? c[2] : 1))
            }
            return Shape(name: name, material: listed.material, positions: file.positions(part), normals: file.normals(part),
                         colours: colours, uvs: colours == nil ? file.uvs(part) : nil, indices: file.indices(part),
                         tints: tints.isEmpty ? [SIMD3(1, 1, 1)] : tints)
        }
        let count = (shapes.map(\.material).max() ?? -1) + 1
        var coloured = [Bool?](repeating: nil, count: count)
        for shape in shapes {
            let has = shape.colours != nil
            if let seen = coloured[shape.material], seen != has { throw ShapeError.mixed(shape.name) }
            coloured[shape.material] = has
        }
        materials = count
        self.coloured = coloured.map { $0 ?? false }
    }
}

/// The props' colours as one palette picture: a texel for each kind's vertex colour times each of
/// its tints, seen in sRGB (ParkGroupMesh.srgb8), and for each kind and tint the texel each corner
/// picks (uv, bottom-left origin). The board keeps its own picture's uvs; the bubbles and strings
/// pick the first texel (their materials hold their colour, with no picture).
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

/// All the pieces of a frame as one mesh: each piece a copy of its kind's corners, placed by its
/// basis and place as the game's instance matrix places them, its normals turned as three's
/// instanced normals are (the normal over each column's squared length, then the columns), and
/// its triangles listed by material (all those of the first material, then the second's...). The mesh's place is `origin`: corners are written from it.
public enum ParkPropMesh {
    public struct Drawn: Equatable {
        /// Corners written.
        public var vertices: Int
        /// Indices written for each material, in order, one after another.
        public var indices: [Int]
        /// Props drawn (those the buffers had room for).
        public var props: Int
        /// The bounds of the corners written (nil with none).
        public var bounds: ParkGroupMesh.Bounds?
    }

    /// Cords drawn at least a pixel wide, as the game's lines are (a LineSegments is a pixel wide at
    /// any distance; a cord a few centimetres thick is less than a pixel past some tens of metres and
    /// would shimmer away): the kind whose pieces are cords (each along its Y column), the eye in the
    /// world and a pixel's angle in radians. A cord's width across (its X and Z columns) is widened,
    /// never narrowed, to a pixel as seen from the eye at the cord's middle.
    public struct Cords: Equatable {
        public var kind: Int
        public var eye: SIMD3<Double>
        public var pixel: Double
        public init(kind: Int, eye: SIMD3<Double>, pixel: Double) {
            self.kind = kind
            self.eye = eye
            self.pixel = pixel
        }
    }

    /// Writes the props in `poses` (DriveCore.parkPropPoses, `propSize` numbers each) into the
    /// buffers, those that fit in the order given; a prop of an unknown kind is left out.
    @discardableResult
    public static func pose(_ poses: UnsafeBufferPointer<Double>, propSize: Int, origin: SIMD3<Double>,
                            shapes: ParkPropShapes, palette: ParkPropPalette,
                            vertices: UnsafeMutableBufferPointer<ParkVertex>, uvs: UnsafeMutableBufferPointer<SIMD2<Float>>,
                            indices: UnsafeMutableBufferPointer<UInt32>, cords: Cords? = nil) -> Drawn {
        let finishes = max(shapes.materials, 1)
        // (a cord's own radius: its corners' farthest from its axis)
        var cordRadius: Double = 0
        if let cords, cords.kind >= 0, cords.kind < shapes.shapes.count {
            for p in shapes.shapes[cords.kind].positions { cordRadius = max(cordRadius, Double(simd_length(SIMD2(p.x, p.z)))) }
        }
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
            counts[shape.material] += shape.indices.count
        }
        var next = [Int](repeating: 0, count: finishes)
        for f in 1..<finishes { next[f] = next[f - 1] + counts[f - 1] }
        var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = -low
        for prop in kept {
            let o = prop.at, shape = shapes.shapes[prop.kind]
            var X = SIMD3(Float(poses[o + 2]), Float(poses[o + 3]), Float(poses[o + 4]))
            let Y = SIMD3(Float(poses[o + 5]), Float(poses[o + 6]), Float(poses[o + 7]))
            var Z = SIMD3(Float(poses[o + 8]), Float(poses[o + 9]), Float(poses[o + 10]))
            let P = SIMD3(Float(poses[o + 11] - origin.x), Float(poses[o + 12] - origin.y), Float(poses[o + 13] - origin.z))
            if let cords, prop.kind == cords.kind, cordRadius > 0 {
                let middle = SIMD3(poses[o + 11] + poses[o + 5] / 2, poses[o + 12] + poses[o + 6] / 2, poses[o + 13] + poses[o + 7] / 2)
                let widen = Float(max(1, simd_length(middle - cords.eye) * cords.pixel / (2 * cordRadius)))
                X *= widen
                Z *= widen
            }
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
            let f = shape.material
            for (k, index) in shape.indices.enumerated() { indices[next[f] + k] = index + UInt32(prop.first) }
            next[f] += shape.indices.count
        }
        return Drawn(vertices: corners, indices: counts, props: kept.count,
                     bounds: kept.isEmpty ? nil : ParkGroupMesh.Bounds(low: low, high: high))
    }
}
