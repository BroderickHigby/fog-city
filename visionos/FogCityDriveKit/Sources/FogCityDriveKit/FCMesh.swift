import Foundation
import simd

/// A mesh pack written by visionos/tools/fcmesh.mjs: materials, embedded images and nodes of parts
/// (float32 positions, normals, optional uvs and tangents, uint32 indices). UV origin bottom-left.
public struct FCMeshFile {
    public struct Material: Decodable {
        public var name: String
        public var base: [Float]
        public var baseTex: Int?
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
        public var cutoff: Float?
        public var doubleSided: Bool?
        public var clearcoat: Float?
        public var clearcoatRoughness: Float?
        public var wrap: String?
        /// "nearest": the image is a colour palette (each triangle samples one texel), read unfiltered without mips.
        public var filter: String?
        public var water: Bool?
        /// Drawn as it is, whatever the light (three's MeshBasicMaterial): `base` times the picture.
        public var unlit: Bool?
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
        public var indices: Int
        public var min: [Float]
        public var max: [Float]
    }
    public struct Node: Decodable {
        public var name: String
        public var parent: Int
        public var matrix: [Float]
        public var parts: [Part]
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
                let end = max(p.positions + p.vertexCount * 12, p.normals + p.vertexCount * 12, (p.uvs ?? 0) + p.vertexCount * 8, (p.tangents ?? 0) + p.vertexCount * 12, p.indices + p.indexCount * 4)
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
    public func indices(_ p: Part) -> [UInt32] { array(p.indices, p.indexCount, UInt32.self) }
    public func imageData(_ i: Int) -> Data {
        let im = header.images[i]
        return data.subdata(in: (body + im.offset)..<(body + im.offset + im.length))
    }

    public var vertexCount: Int { header.nodes.reduce(0) { $0 + $1.parts.reduce(0) { $0 + $1.vertexCount } } }
    public var triangleCount: Int { header.nodes.reduce(0) { $0 + $1.parts.reduce(0) { $0 + $1.indexCount / 3 } } }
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
