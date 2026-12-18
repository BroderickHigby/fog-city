import Foundation
import simd

/// The groups of people doing things together on Marina Green and in Golden Gate Park as
/// DriveCore.parkLife() tells them (drive-core.mjs parkLifeInfo: the web game's park life,
/// waterfront/park-life/index.js, run by the drive core: visionos/core/park-life.mjs). A group is
/// drawn as the game draws it, part by part from a few shared shapes (ParkFigureShapes), each part
/// in its own colour times the shape's vertex colours; this says which parts each member has, in
/// drawing order, and the drive's poses (DriveCore.parkLifePoses) say where each part is.
public struct ParkLifeInfo: Decodable, Equatable {
    public struct Group: Decodable, Equatable {
        public var id: Int
        public var activity: String
        public var venue: String?
        /// Where the group's parts are measured from (metres, the game's frame).
        public var origin: [Double]
        /// Each member's parts in drawing order: [shape (ParkLifeInfo.shapes), r, g, b] (the part's
        /// colour, linear, as the game's instance colour holds it).
        public var members: [[[Double]]]
        /// How many parts the group's members have, all told.
        public var partCount: Int { members.reduce(0) { $0 + $1.count } }
    }
    /// The figure shapes, in the order a part names them.
    public var shapes: [String]
    /// Those drawn in the hair finish.
    public var hair: [String]
    /// The numbers a part takes in the poses.
    public var part: Int
    /// The prop kinds, in the order a prop names them (ParkPropShapes), and the numbers a prop
    /// takes in DriveCore.parkPropPoses (nil from a core without the props).
    public var props: [String]? = nil
    public var prop: Int? = nil
    /// Moves whenever a group comes or goes or its parts change (DriveCore.parkLifeVersion).
    public var version: Int
    public var groups: [Group]
}

/// The park's figure shapes from the scene (export-scene.mjs exportParkLife: the web game's
/// figures.js geometry, welded), in the order a part names them.
public struct ParkFigureShapes {
    public struct Shape {
        public var name: String
        /// 0 the figure finish, 1 the hair's.
        public var material: Int
        public var positions: [SIMD3<Float>]
        public var normals: [SIMD3<Float>]
        /// Each corner's colour (linear), which the part's colour multiplies.
        public var colours: [SIMD3<Float>]
        public var indices: [UInt32]
    }
    public enum ShapeError: Error, Equatable {
        case missing(String)
        case uncoloured(String)
    }
    public let shapes: [Shape]

    public init(file: FCMeshFile, scene: SceneManifest.ParkLife) throws {
        shapes = try scene.shapes.map { (name: String) throws -> Shape in
            guard let listed = scene.nodes[name], let node = file.header.nodes.first(where: { $0.name == listed.node }),
                  let part = node.parts.first else { throw ShapeError.missing(name) }
            guard let colours = file.colours(part) else { throw ShapeError.uncoloured(name) }
            return Shape(name: name, material: listed.material, positions: file.positions(part), normals: file.normals(part),
                         colours: colours, indices: file.indices(part))
        }
    }
}

/// A corner of a park group's mesh as a pose leaves it: where it is from the group's origin and
/// its normal (stride 32: each a float3 in 16 bytes, as RealityKit's low-level mesh reads them).
public struct ParkVertex: Equatable {
    public var position: SIMD3<Float>
    public var normal: SIMD3<Float>
    public init(position: SIMD3<Float>, normal: SIMD3<Float>) {
        self.position = position
        self.normal = normal
    }
}

/// One live group as one mesh: every part of every member, each a copy of its shape's corners,
/// with two lists of triangles (the figure finish, the hair's) and a palette picture of the
/// group's colours (each corner's: the part's colour times the shape's vertex colour, as three's
/// instanced vertex colours multiply, seen in sRGB); a corner's uv picks its texel. A pose moves
/// each part's corners by its basis and place as the game's instance matrix moves them, and turns
/// its normals as the game's shader does (three's defaultnormal_vertex for instancing: the normal
/// over each column's squared length, then the columns: the inverse transpose of a basis whose
/// columns are square to each other). A basis turned inside out (the game's limbs, whose columns
/// are left-handed) turns its triangles round with it, so the game's inside of a limb is drawn
/// where the game draws it.
public struct ParkGroupMesh {
    public struct Part {
        public var shape: Int
        /// The part's first corner in the mesh, and how many it has.
        public var first: Int
        public var count: Int
    }
    public let id: Int
    /// The group's origin (metres, the game's frame).
    public let origin: SIMD3<Double>
    public let parts: [Part]
    public let vertexCount: Int
    /// Each corner's texel in the palette picture (uv, bottom-left origin).
    public let uvs: [SIMD2<Float>]
    /// The triangles in the figure finish, then those in the hair finish (corners of the mesh).
    public let indices: [[UInt32]]
    /// The palette picture: `side` by `side` texels, row by row from the top, sRGB; texels no
    /// corner picks are black.
    public let side: Int
    public let palette: [SIMD3<UInt8>]
    /// The group's members' parts as the drive listed them (to tell when they change).
    public let members: [[[Double]]]

    public init(group: ParkLifeInfo.Group, shapes: ParkFigureShapes) {
        id = group.id
        origin = SIMD3(group.origin.count > 0 ? group.origin[0] : 0, group.origin.count > 1 ? group.origin[1] : 0, group.origin.count > 2 ? group.origin[2] : 0)
        members = group.members
        var parts: [Part] = [], indices: [[UInt32]] = [[], []]
        var slots: [SIMD3<UInt8>: Int] = [:], order: [SIMD3<UInt8>] = [], slotOf: [Int] = []
        var first = 0
        for member in group.members {
            for row in member {
                let k = row.isEmpty ? -1 : Int(row[0])
                guard k >= 0, k < shapes.shapes.count else {
                    parts.append(Part(shape: -1, first: first, count: 0))
                    continue
                }
                let shape = shapes.shapes[k]
                let colour = SIMD3(Float(row.count > 1 ? row[1] : 1), Float(row.count > 2 ? row[2] : 1), Float(row.count > 3 ? row[3] : 1))
                for c in shape.colours {
                    let texel = ParkGroupMesh.srgb8(c * colour)
                    if let slot = slots[texel] { slotOf.append(slot) } else {
                        slots[texel] = order.count
                        slotOf.append(order.count)
                        order.append(texel)
                    }
                }
                let list = shape.material == 1 ? 1 : 0
                indices[list].append(contentsOf: shape.indices.map { $0 + UInt32(first) })
                parts.append(Part(shape: k, first: first, count: shape.positions.count))
                first += shape.positions.count
            }
        }
        var side = 1
        while side * side < order.count { side *= 2 }
        self.side = side
        palette = order + [SIMD3<UInt8>](repeating: .zero, count: side * side - order.count)
        uvs = slotOf.map { slot in
            SIMD2(Float((Double(slot % side) + 0.5) / Double(side)), Float(1 - (Double(slot / side) + 0.5) / Double(side)))
        }
        self.parts = parts
        self.indices = indices
        vertexCount = first
    }

    /// A linear colour as the 8-bit sRGB a picture holds it (each channel clamped to 0...1; three's
    /// convertLinearToSRGB).
    public static func srgb8(_ linear: SIMD3<Float>) -> SIMD3<UInt8> {
        func channel(_ c: Float) -> UInt8 {
            let v = Double(min(max(c, 0), 1))
            let s = v < 0.0031308 ? v * 12.92 : 1.055 * pow(v, 0.41666) - 0.055
            return UInt8(max(0, min(255, (s * 255).rounded())))
        }
        return SIMD3(channel(linear.x), channel(linear.y), channel(linear.z))
    }

    /// Whether the drive's group still has the parts this mesh was made for.
    public func fits(_ group: ParkLifeInfo.Group) -> Bool { group.id == id && group.members == members && group.origin == [origin.x, origin.y, origin.z] }

    /// The bounds of the corners a pose drew.
    public struct Bounds: Equatable {
        public var low: SIMD3<Float>
        public var high: SIMD3<Float>
    }

    /// Writes the group's corners as the poses leave them: `poses` the drive's (DriveCore.parkLifePoses),
    /// this group's first part at `from`, `partSize` numbers a part (ParkLifeInfo.part); a part all
    /// zeros (its member not drawn this tick) has its corners all at the origin, its triangles of no
    /// size. Returns the bounds of the corners drawn: nil with none drawn, or when the poses are too
    /// short for the group or `out` for its corners (nothing is written then).
    @discardableResult
    public func pose(_ poses: UnsafeBufferPointer<Double>, from: Int, partSize: Int, shapes: ParkFigureShapes,
                     into out: UnsafeMutableBufferPointer<ParkVertex>) -> Bounds? {
        guard out.count >= vertexCount, partSize >= 12, from >= 0, from + parts.count * partSize <= poses.count else { return nil }
        var low = SIMD3<Float>(repeating: .greatestFiniteMagnitude), high = -low, any = false
        for (i, part) in parts.enumerated() where part.count > 0 {
            let o = from + i * partSize
            let X = SIMD3(Float(poses[o]), Float(poses[o + 1]), Float(poses[o + 2]))
            let Y = SIMD3(Float(poses[o + 3]), Float(poses[o + 4]), Float(poses[o + 5]))
            let Z = SIMD3(Float(poses[o + 6]), Float(poses[o + 7]), Float(poses[o + 8]))
            let P = SIMD3(Float(poses[o + 9]), Float(poses[o + 10]), Float(poses[o + 11]))
            let xx = simd_dot(X, X), yy = simd_dot(Y, Y), zz = simd_dot(Z, Z)
            if xx == 0 || yy == 0 || zz == 0 {
                for v in part.first..<(part.first + part.count) { out[v] = ParkVertex(position: .zero, normal: SIMD3(0, 1, 0)) }
                continue
            }
            let shape = shapes.shapes[part.shape]
            let basis = simd_float3x3(X, Y, Z)
            let turn = simd_float3x3(X / xx, Y / yy, Z / zz)
            shape.positions.withUnsafeBufferPointer { positions in
                shape.normals.withUnsafeBufferPointer { normals in
                    for k in 0..<min(part.count, positions.count, normals.count) {
                        let p = basis * positions[k] + P
                        let n = turn * normals[k]
                        let length = simd_length(n)
                        out[part.first + k] = ParkVertex(position: p, normal: length > 0 ? n / length : SIMD3(0, 1, 0))
                        low = simd_min(low, p)
                        high = simd_max(high, p)
                    }
                }
            }
            any = true
        }
        return any ? Bounds(low: low, high: high) : nil
    }

    /// Where each group's parts begin in the poses (ParkLifeInfo order), by group id.
    public static func offsets(_ info: ParkLifeInfo) -> [Int: Int] {
        var out: [Int: Int] = [:], at = 0
        for group in info.groups {
            out[group.id] = at
            at += group.partCount * info.part
        }
        return out
    }
}
