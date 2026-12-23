import Foundation
import simd

/// The bay's boats' kinds, as the drive's rows name them (core/boats.mjs BOAT_KINDS).
public enum BoatKind: Int, Sendable, CaseIterable {
    case ferry = 0, ship = 1, sail = 2, motor = 3
}

/// One of the bay's boats as the drive posed it (core/boats.mjs BOAT_ROW): the game's lanes
/// (waterfront/bay-water/lanes.mjs) and its view's bob, pitch, heel and grow (boats.js), or the
/// catamaran at the Ferry Building's float (ferries/index.js).
public struct BoatInSight: Equatable, Sendable {
    public var kind: BoatKind
    /// Which boat: its lane's place in the game's LANES, or the float's catamaran after them.
    public var lane: Int
    public var position: SIMD3<Double>
    /// The turn as three.js's Euler in 'YXZ' order: x the pitch, y the negated compass heading, z the heel and roll.
    public var euler: SIMD3<Double>
    /// The view grows a far sloop or launch (up to 1.8 times) so it stays a few pixels long.
    public var scale: Double
    /// A sloop's tack: +1 its sails stand to port, -1 to starboard; 0 for other boats.
    public var tack: Int
    /// m/s, as the game's lanes give it (a pingpong lane's boat turns at its ends more slowly; 0 for
    /// the catamaran lying at its float): what the game's water draws its wake by.
    public var speed: Double

    public init(kind: BoatKind, lane: Int, position: SIMD3<Double>, euler: SIMD3<Double>, scale: Double, tack: Int, speed: Double = 0) {
        self.kind = kind
        self.lane = lane
        self.position = position
        self.euler = euler
        self.scale = scale
        self.tack = tack
        self.speed = speed
    }

    /// The turn as three.js composes an 'YXZ' Euler: about y, then x, then z (R = Ry Rx Rz).
    public func rotation() -> simd_quatd {
        simd_quatd(angle: euler.y, axis: [0, 1, 0]) * simd_quatd(angle: euler.x, axis: [1, 0, 0]) * simd_quatd(angle: euler.z, axis: [0, 0, 1])
    }

    /// The boat's model matrix in the game's frame (three's compose: translate, turn, scale).
    public func matrix() -> simd_float4x4 {
        let q = rotation()
        var m = simd_float4x4(simd_quatf(ix: Float(q.imag.x), iy: Float(q.imag.y), iz: Float(q.imag.z), r: Float(q.real)))
        m.columns.0 *= Float(scale)
        m.columns.1 *= Float(scale)
        m.columns.2 *= Float(scale)
        m.columns.3 = SIMD4<Float>(Float(position.x), Float(position.y), Float(position.z), 1)
        return m
    }
}

/// The drive's packed boat rows, read, and mixed between two ticks.
public enum BoatPoses {
    /// Numbers in a row (core/boats.mjs BOAT_ROW).
    public static let width = 11

    /// The rows of drive-core.mjs boatsPacked; a row of a kind this kit does not know, or with a number not finite, is passed over.
    public static func boats(packed: [Double]) -> [BoatInSight] {
        var out: [BoatInSight] = []
        out.reserveCapacity(packed.count / width)
        var i = 0
        while i + width <= packed.count {
            let r = packed[i..<(i + width)]
            i += width
            guard r.allSatisfy({ $0.isFinite }), let kind = BoatKind(rawValue: Int(r[r.startIndex])) else { continue }
            let b = r.startIndex
            out.append(BoatInSight(kind: kind, lane: Int(r[b + 1]), position: SIMD3(r[b + 2], r[b + 3], r[b + 4]),
                                   euler: SIMD3(r[b + 5], r[b + 6], r[b + 7]), scale: r[b + 8], tack: Int(r[b + 9]), speed: r[b + 10]))
        }
        return out
    }

    /// The boats between two ticks: each boat of `b` mixed from its pose in `a` by `alpha` (its
    /// heading the short way round); the tack and the speed, and a boat `a` lacks, as `b` has them.
    public static func between(_ a: [BoatInSight], _ b: [BoatInSight], _ alpha: Double) -> [BoatInSight] {
        guard alpha < 1 else { return b }
        var before: [Int: BoatInSight] = [:]
        for boat in a { before[boat.lane] = boat }
        return b.map { now in
            guard let was = before[now.lane], was.kind == now.kind else { return now }
            var mixed = now
            mixed.position = was.position + (now.position - was.position) * alpha
            var turn = now.euler.y - was.euler.y
            turn = atan2(sin(turn), cos(turn))
            mixed.euler = SIMD3(was.euler.x + (now.euler.x - was.euler.x) * alpha, was.euler.y + turn * alpha, was.euler.z + (now.euler.z - was.euler.z) * alpha)
            mixed.scale = was.scale + (now.scale - was.scale) * alpha
            return mixed
        }
    }
}

/// The wakes the game's water draws behind the bay's boats (waterfront/bay-water/shader.js
/// BAY_WAVES and BAY_FOAM, fed each boat's place, bow, length, speed, beam and strength by
/// bay-water/index.js wakesFrom). A wake is a shape in its boat's own frame, so the export bakes one
/// for each kind at each speed its lanes sail it (tools/bay-water.mjs) and the app carries it with
/// its boat.
public enum BoatWakes {
    /// Which of the scene's shapes a boat's wake is: its kind's at its speed. Nil for a boat with no
    /// wake: one lying still (the float's catamaran), or at a speed the scene has no shape for.
    public static func cell(for boat: BoatInSight, in cells: [SceneManifest.Bay.Wakes.Cell]) -> Int? {
        guard boat.speed > 0 else { return nil }
        return cells.firstIndex { $0.kind == boat.kind.rawValue && abs($0.speed - boat.speed) <= 1e-6 * max(1, $0.speed) }
    }

    /// Where a boat's wake lies: at the boat's place on the water, `y` up, turned to its heading
    /// (the shader reads the bow from the heading alone; the boat's pitch, heel and grow are not its wake's).
    public static func matrix(for boat: BoatInSight, y: Double) -> simd_float4x4 {
        let q = simd_quatf(angle: Float(boat.euler.y), axis: SIMD3<Float>(0, 1, 0))
        var m = simd_float4x4(q)
        m.columns.3 = SIMD4<Float>(Float(boat.position.x), Float(y), Float(boat.position.z), 1)
        return m
    }
}
