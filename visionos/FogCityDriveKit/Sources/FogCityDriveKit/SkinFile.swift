import Foundation
import simd

/// A seated body's skin, written by visionos/tools/fcskin.mjs: it goes with one node of an FCMesh
/// file (`node`), part for part and vertex for vertex (the same triangles, uvs and materials), with
/// the vertices where they are before skinning and the joints that move them: each joint's name,
/// parent (each after its parent), inverse bind and rest in its parent's frame (a joint with no
/// parent: in the frame the body is drawn in), and four joints and weights a vertex. `look`: the
/// joint the game's seated rider turns to look about (waterfront/occupants/seat-pose.mjs yawBone),
/// the axis it turns about in its parent's frame (the cab's up) and its turn with no look.
///
/// A vertex's skinned place is three.js's, and RealityKit's: the sum over its joints of weight x
/// (the joint's place in the drawing frame) x inverse bind x position.
public struct SkinFile {
    public struct Rest: Decodable {
        public var t: [Double]
        public var r: [Double]
        public var s: [Double]
    }
    public struct Joint: Decodable {
        public var name: String
        public var parent: Int
        /// Column-major 4x4.
        public var inverseBind: [Double]
        public var rest: Rest
    }
    public struct Part: Decodable {
        public var vertexCount: Int
        public var positions: Int
        public var normals: Int
        public var tangents: Int?
        public var joints: Int
        public var weights: Int
    }
    public struct Look: Decodable {
        public var joint: Int
        public var name: String
        public var axis: [Double]
        /// The joint's turn in its parent's frame with no look: x, y, z, w.
        public var rest: [Double]
    }
    public struct Header: Decodable {
        public var format: String
        public var version: Int
        public var kind: String?
        public var source: String?
        public var node: String
        public var joints: [Joint]
        public var parts: [Part]
        public var look: Look?
    }

    public enum ReadError: Error { case notSkin, truncated(String), badJoint(String), notTheNode(String) }

    public let header: Header
    let data: Data
    let body: Int

    public init(data: Data) throws {
        guard data.count >= 8, String(data: data.prefix(4), encoding: .ascii) == "FCS1" else { throw ReadError.notSkin }
        let length = Int(data.withUnsafeBytes { $0.loadUnaligned(fromByteOffset: 4, as: UInt32.self).littleEndian })
        guard data.count >= 8 + length else { throw ReadError.truncated("header") }
        header = try JSONDecoder().decode(Header.self, from: data.subdata(in: 8..<(8 + length)))
        self.data = data
        body = 8 + length
        for (i, j) in header.joints.enumerated() {
            guard j.parent < i, j.inverseBind.count == 16, j.rest.t.count == 3, j.rest.r.count == 4, j.rest.s.count == 3 else { throw ReadError.badJoint(j.name) }
        }
        if let look = header.look, !header.joints.indices.contains(look.joint) || look.axis.count != 3 || look.rest.count != 4 { throw ReadError.badJoint("look") }
        for (i, p) in header.parts.enumerated() {
            let n = p.vertexCount
            let end = max(p.positions + n * 12, p.normals + n * 12, (p.tangents ?? 0) + n * 12, p.joints + n * 4, p.weights + n * 16)
            guard body + end <= data.count else { throw ReadError.truncated("part \(i)") }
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

    private func vectors(_ offset: Int, _ n: Int) -> [SIMD3<Float>] {
        let f = array(offset, n * 3, Float.self)
        return (0..<n).map { SIMD3(f[$0 * 3], f[$0 * 3 + 1], f[$0 * 3 + 2]) }
    }

    /// Part `i`'s vertices before skinning.
    public func positions(_ i: Int) -> [SIMD3<Float>] { vectors(header.parts[i].positions, header.parts[i].vertexCount) }
    public func normals(_ i: Int) -> [SIMD3<Float>] { vectors(header.parts[i].normals, header.parts[i].vertexCount) }
    public func tangents(_ i: Int) -> [SIMD3<Float>]? { header.parts[i].tangents.map { vectors($0, header.parts[i].vertexCount) } }
    /// Part `i`'s four joints a vertex (indices into `header.joints`), vertex after vertex.
    public func joints(_ i: Int) -> [UInt8] { array(header.parts[i].joints, header.parts[i].vertexCount * 4, UInt8.self) }
    /// Part `i`'s four weights a vertex, vertex after vertex.
    public func weights(_ i: Int) -> [Float] { array(header.parts[i].weights, header.parts[i].vertexCount * 4, Float.self) }

    /// Each joint's inverse bind.
    public var inverseBinds: [simd_float4x4] {
        header.joints.map { j in simd_float4x4(columns: (0..<4).map { c in SIMD4<Float>((0..<4).map { Float(j.inverseBind[c * 4 + $0]) }) }.tuple) }
    }

    /// Each joint's rest in its parent's frame: translation, turn and scale.
    public var rests: [(translation: SIMD3<Float>, rotation: simd_quatf, scale: SIMD3<Float>)] {
        header.joints.map { j in
            (translation: SIMD3<Float>(j.rest.t.map { Float($0) }), rotation: simd_quatf(ix: Float(j.rest.r[0]), iy: Float(j.rest.r[1]), iz: Float(j.rest.r[2]), r: Float(j.rest.r[3])),
             scale: SIMD3<Float>(j.rest.s.map { Float($0) }))
        }
    }

    /// The look joint's turn in its parent's frame for a look of `angle` (rad), as seat-pose.mjs
    /// yawBone turns the head: about the cab's up by the angle, after its turn with no look.
    public static func turn(_ look: Look, angle: Double) -> simd_quatd {
        let rest = simd_quatd(ix: look.rest[0], iy: look.rest[1], iz: look.rest[2], r: look.rest[3])
        return simd_quatd(angle: angle, axis: simd_normalize(SIMD3(look.axis[0], look.axis[1], look.axis[2]))) * rest
    }

    /// Each joint's place in the drawing frame (double precision), the joints at rest but for
    /// `turns` (joint index to its turn in its parent's frame).
    public func places(turns: [Int: simd_quatd] = [:]) -> [simd_double4x4] {
        var out: [simd_double4x4] = []
        for (i, j) in header.joints.enumerated() {
            let r = turns[i] ?? simd_quatd(ix: j.rest.r[0], iy: j.rest.r[1], iz: j.rest.r[2], r: j.rest.r[3])
            var local = simd_double4x4(r)
            local.columns.0 *= j.rest.s[0]
            local.columns.1 *= j.rest.s[1]
            local.columns.2 *= j.rest.s[2]
            local.columns.3 = SIMD4(j.rest.t[0], j.rest.t[1], j.rest.t[2], 1)
            out.append(j.parent < 0 ? local : out[j.parent] * local)
        }
        return out
    }

    /// Part `i`'s vertices once skinned by `places` (places(turns:)): three.js's sum, on the CPU.
    public func skinned(_ i: Int, places: [simd_double4x4]) -> [SIMD3<Double>] {
        let skins = zip(places, header.joints).map { place, j in
            place * simd_double4x4(columns: (0..<4).map { c in SIMD4<Double>((0..<4).map { j.inverseBind[c * 4 + $0] }) }.tuple)
        }
        let p = positions(i), js = joints(i), ws = weights(i)
        return p.indices.map { v in
            let x = SIMD4<Double>(Double(p[v].x), Double(p[v].y), Double(p[v].z), 1)
            var sum = SIMD4<Double>(repeating: 0)
            for k in 0..<4 where ws[v * 4 + k] != 0 {
                sum += Double(ws[v * 4 + k]) * (skins[Int(js[v * 4 + k])] * x)
            }
            return SIMD3(sum.x, sum.y, sum.z)
        }
    }
}

private extension Array {
    /// The four columns of a 4x4 matrix as the tuple simd's initializer takes.
    var tuple: (Element, Element, Element, Element) { (self[0], self[1], self[2], self[3]) }
}
