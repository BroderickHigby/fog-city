import Foundation
import simd

/// A mesh pack written by visionos/tools/fcmesh.mjs: materials, embedded images and nodes of parts
/// (float32 positions, normals, optional uvs and tangents, uint32 indices). UV origin bottom-left.
public struct FCMeshFile {
    public struct Material: Decodable {
        public var name: String
        public var base: [Float]
        public var baseTex: Int?
        /// The colour picture's own mip levels from 1 on, each half the one before (the far asphalt's
        /// darkening, city-air's ROAD_AIR, carried in the road's picture: road-air.mjs): used in place
        /// of the levels RealityKit would average itself.
        public var baseMips: [Int]?
        public var metallic: Float?
        public var roughness: Float?
        /// glTF packed metal-rough: roughness in green, metal in blue.
        public var mrTex: Int?
        /// A separate roughness image (grey).
        public var roughnessTex: Int?
        public var normalTex: Int?
        public var normalScale: Float?
        public var occlusionTex: Int?
        public var emissive: [Float]?
        public var emissiveTex: Int?
        public var alpha: String?
        /// How see-through it is where it blends ("blend"), a grey picture (red read): times `base`'s alpha.
        public var opacityTex: Int?
        /// The opacity picture's own mip levels from 1 on, each half the one before (the worn road
        /// paint's far fade, road-paint.js paintFar, carried in the pictures): used in place of the
        /// levels RealityKit would average itself.
        public var opacityMips: [Int]?
        public var cutoff: Float?
        public var doubleSided: Bool?
        public var clearcoat: Float?
        public var clearcoatRoughness: Float?
        /// The share of a dielectric's specular reflection (RealityKit's `specular`): 0 where the game
        /// turns it off (the grass blades: "Grass is a diffuse surface").
        public var specular: Float?
        public var wrap: String?
        /// "nearest": the image is a colour palette (each triangle samples one texel), read unfiltered without mips.
        /// "linear": read filtered between its texels but without mips (the grass blades' colours: a column a
        /// blade, filtered up its rows only, never averaged with the columns beside it).
        public var filter: String?
        public var water: Bool?
        /// The sampler's anisotropy where the file sets one: the boats' wakes, which the game works out
        /// for each pixel and which lie seen edge-on hundreds of metres off (else the importer's own).
        public var anisotropy: Int?
        /// Drawn as it is, whatever the light (three's MeshBasicMaterial): `base` times the picture.
        public var unlit: Bool?
        /// false where the game draws the surface without writing its depth (three's depthWrite):
        /// the cab's glass and rear lens cover, a parked car's glass. A see-through surface that
        /// writes depth hides what is drawn after it behind it, whatever RealityKit's order.
        public var depthWrite: Bool?
    }
    public struct Image: Decodable { public var offset: Int; public var length: Int; public var mime: String; public var name: String? }
    public struct Part: Decodable {
        public var material: Int
        public var vertexCount: Int
        public var indexCount: Int
        public var positions: Int
        public var normals: Int
        public var uvs: Int?
        public var tangents: Int?
        /// Three linear floats a vertex, where a pack gives each corner a colour that no material
        /// draws: the app picks a material for each triangle from them (the near trees).
        public var colors: Int?
        public var indices: Int
        public var min: [Float]
        public var max: [Float]
    }
    public struct Node: Decodable {
        /// A street prop the taxi can knock over that is drawn inside this node's mesh (the
        /// scenery's chunks: visionos/tools/capture-scenery.mjs): where its foot stands, in the
        /// node's own frame, and which of the node's triangles are its own, as stretches
        /// `[part, first index, how many indices]` of the parts' indices.
        public struct Held: Decodable {
            public var id: String
            public var foot: [Float]
            public var ranges: [[Int]]
        }
        /// What a node carries besides its mesh. Other packs keep other things here (a cab's seat,
        /// a block's buildings), read from their manifests; anything that is not a list of held
        /// props reads as none.
        public struct Extras: Decodable {
            public var props: [Held]?
            enum CodingKeys: String, CodingKey { case props }
            public init(props: [Held]? = nil) { self.props = props }
            public init(from decoder: Decoder) throws {
                let values = try? decoder.container(keyedBy: CodingKeys.self)
                props = try? values?.decodeIfPresent([Held].self, forKey: .props)
            }
        }
        public var name: String
        public var parent: Int
        public var matrix: [Float]
        public var parts: [Part]
        public var extras: Extras?
    }
    public struct Header: Decodable {
        public var format: String
        public var version: Int
        public var uvOrigin: String
        public var kind: String?
        public var materials: [Material]
        public var images: [Image]
        public var nodes: [Node]
    }

    public enum ReadError: Error { case notFCMesh, truncated(String) }

    public let header: Header
    public let data: Data
    let body: Int

    public init(data: Data) throws {
        guard data.count >= 8, String(data: data.prefix(4), encoding: .ascii) == "FCM1" else { throw ReadError.notFCMesh }
        let length = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: 4, as: UInt32.self).littleEndian })
        guard data.count >= 8 + length else { throw ReadError.truncated("header") }
        header = try JSONDecoder().decode(Header.self, from: data.subdata(in: 8..<(8 + length)))
        self.data = data
        body = 8 + length
        for node in header.nodes {
            for p in node.parts {
                let end = max(p.positions + p.vertexCount * 12, p.normals + p.vertexCount * 12, (p.uvs ?? 0) + p.vertexCount * 8, (p.tangents ?? 0) + p.vertexCount * 12, (p.colors ?? 0) + p.vertexCount * 12, p.indices + p.indexCount * 4)
                guard body + end <= data.count else { throw ReadError.truncated(node.name) }
            }
        }
    }

    public init(contentsOf url: URL) throws {
        try self.init(data: Data(contentsOf: url, options: .mappedIfSafe))
    }

    private func array<T>(_ offset: Int, _ count: Int, _ type: T.Type) -> [T] {
        data.withUnsafeBytes { raw in
            let base = raw.baseAddress!.advanced(by: body + offset)
            return Array(UnsafeBufferPointer(start: base.assumingMemoryBound(to: T.self), count: count))
        }
    }

    public func positions(_ p: Part) -> [SIMD3<Float>] {
        let f = array(p.positions, p.vertexCount * 3, Float.self)
        return (0..<p.vertexCount).map { SIMD3(f[$0 * 3], f[$0 * 3 + 1], f[$0 * 3 + 2]) }
    }
    public func normals(_ p: Part) -> [SIMD3<Float>] {
        let f = array(p.normals, p.vertexCount * 3, Float.self)
        return (0..<p.vertexCount).map { SIMD3(f[$0 * 3], f[$0 * 3 + 1], f[$0 * 3 + 2]) }
    }
    public func uvs(_ p: Part) -> [SIMD2<Float>]? {
        guard let o = p.uvs else { return nil }
        let f = array(o, p.vertexCount * 2, Float.self)
        return (0..<p.vertexCount).map { SIMD2(f[$0 * 2], f[$0 * 2 + 1]) }
    }
    public func tangents(_ p: Part) -> [SIMD3<Float>]? {
        guard let o = p.tangents else { return nil }
        let f = array(o, p.vertexCount * 3, Float.self)
        return (0..<p.vertexCount).map { SIMD3(f[$0 * 3], f[$0 * 3 + 1], f[$0 * 3 + 2]) }
    }
    public func colours(_ p: Part) -> [SIMD3<Float>]? {
        guard let o = p.colors else { return nil }
        let f = array(o, p.vertexCount * 3, Float.self)
        return (0..<p.vertexCount).map { SIMD3(f[$0 * 3], f[$0 * 3 + 1], f[$0 * 3 + 2]) }
    }
    public func indices(_ p: Part) -> [UInt32] { array(p.indices, p.indexCount, UInt32.self) }
    public func imageData(_ i: Int) -> Data {
        let im = header.images[i]
        return data.subdata(in: (body + im.offset)..<(body + im.offset + im.length))
    }

    public var vertexCount: Int { header.nodes.reduce(0) { $0 + $1.parts.reduce(0) { $0 + $1.vertexCount } } }
    public var triangleCount: Int { header.nodes.reduce(0) { $0 + $1.parts.reduce(0) { $0 + $1.indexCount / 3 } } }

    /// Some of one part's triangles as a small mesh of their own: only the corners they use,
    /// measured from a point of the node (a held prop's foot).
    public struct Piece {
        /// Which of the node's parts these triangles came out of (its material is theirs).
        public var part: Int
        public var positions: [SIMD3<Float>] = []
        public var normals: [SIMD3<Float>] = []
        public var uvs: [SIMD2<Float>]?
        public var tangents: [SIMD3<Float>]?
        public var indices: [UInt32] = []
    }

    /// `indices` without the stretches `[first, how many]` given, in the order they had. A mesh
    /// part must keep a triangle (its place in the node's list of materials is its part's), so
    /// when nothing is left one triangle of no size stays.
    public static func kept(_ indices: [UInt32], without stretches: [[Int]]) -> [UInt32] {
        var out: [UInt32] = []
        out.reserveCapacity(indices.count)
        var at = 0
        for s in stretches.filter({ $0.count == 2 && $0[1] > 0 }).sorted(by: { $0[0] < $1[0] }) {
            let first = min(max(s[0], at), indices.count), end = min(max(s[0] + s[1], at), indices.count)
            if first > at { out.append(contentsOf: indices[at..<first]) }
            at = max(at, end)
        }
        if at < indices.count { out.append(contentsOf: indices[at...]) }
        return out.isEmpty ? [0, 0, 0] : out
    }

    /// A part's indices without the triangles of the props lifted out of it.
    public func indices(_ p: Part, without stretches: [[Int]]) -> [UInt32] {
        FCMeshFile.kept(indices(p), without: stretches)
    }

    /// The triangles of a prop held in `node`'s mesh, part by part in the parts' order, each a
    /// small mesh about the prop's foot. Read straight from the file: a chunk's parts are large,
    /// a prop's share of them is a few hundred corners.
    public func pieces(of prop: Node.Held, in node: Node) -> [Piece] {
        let foot = prop.footPoint
        return data.withUnsafeBytes { raw in
            func float(_ at: Int) -> Float { raw.loadUnaligned(fromByteOffset: body + at, as: Float.self) }
            var out: [Piece] = []
            for part in prop.parts where part >= 0 && part < node.parts.count {
                let p = node.parts[part]
                guard p.vertexCount > 0 else { continue }
                var piece = Piece(part: part, uvs: p.uvs == nil ? nil : [], tangents: p.tangents == nil ? nil : [])
                var known: [UInt32: UInt32] = [:]
                for s in prop.stretches(inPart: part) {
                    // (whole triangles, inside the part)
                    let first = max(0, s[0]), end = min(p.indexCount, s[0] + s[1])
                    guard first < end else { continue }
                    for i in first..<(first + (end - first) / 3 * 3) {
                        let v = min(raw.loadUnaligned(fromByteOffset: body + p.indices + i * 4, as: UInt32.self), UInt32(p.vertexCount - 1))
                        if let n = known[v] { piece.indices.append(n); continue }
                        let n = UInt32(piece.positions.count), k = Int(v)
                        known[v] = n
                        piece.positions.append(SIMD3(float(p.positions + k * 12), float(p.positions + k * 12 + 4), float(p.positions + k * 12 + 8)) - foot)
                        piece.normals.append(SIMD3(float(p.normals + k * 12), float(p.normals + k * 12 + 4), float(p.normals + k * 12 + 8)))
                        if let o = p.uvs { piece.uvs?.append(SIMD2(float(o + k * 8), float(o + k * 8 + 4))) }
                        if let o = p.tangents { piece.tangents?.append(SIMD3(float(o + k * 12), float(o + k * 12 + 4), float(o + k * 12 + 8))) }
                        piece.indices.append(n)
                    }
                }
                if !piece.indices.isEmpty { out.append(piece) }
            }
            return out
        }
    }
}

public extension FCMeshFile.Node {
    /// The props drawn inside this node's mesh that can be lifted out of it.
    var held: [Held] { extras?.props ?? [] }
}

public extension FCMeshFile.Node.Held {
    var footPoint: SIMD3<Float> { foot.count == 3 ? SIMD3(foot[0], foot[1], foot[2]) : SIMD3(0, 0, 0) }
    /// The parts that hold some of this prop, in their order.
    var parts: [Int] { Array(Set(ranges.filter { $0.count == 3 }.map { $0[0] })).sorted() }
    /// This prop's stretches `[first index, how many indices]` of one part's indices.
    func stretches(inPart part: Int) -> [[Int]] { ranges.filter { $0.count == 3 && $0[0] == part }.map { [$0[1], $0[2]] } }
    var triangles: Int { ranges.reduce(0) { $0 + ($1.count == 3 ? $1[2] / 3 : 0) } }
}

public extension FCMeshFile.Node {
    var transform: simd_float4x4 {
        guard matrix.count == 16 else { return matrix_identity_float4x4 }
        return simd_float4x4(columns: (SIMD4(matrix[0], matrix[1], matrix[2], matrix[3]), SIMD4(matrix[4], matrix[5], matrix[6], matrix[7]),
                                       SIMD4(matrix[8], matrix[9], matrix[10], matrix[11]), SIMD4(matrix[12], matrix[13], matrix[14], matrix[15])))
    }
}

public func matrix(_ m: [Float]) -> simd_float4x4 {
    FCMeshFile.Node(name: "", parent: -1, matrix: m, parts: []).transform
}
