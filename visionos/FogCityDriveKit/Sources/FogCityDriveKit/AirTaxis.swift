import Foundation
import simd

/// One of the game's electric air taxis in sight as the drive posed it (core/air-taxis.mjs
/// AIR_TAXI_ROW): the game's routes (waterfront/air-taxis/routes.js flightPose on the page's clock)
/// and its view's choices (index.js: within 2,300 m of the eye; model.js: the detailed body and
/// its propeller discs within 440 m, the lamps within 740 m, the livery by its place in its loop).
public struct AirTaxiInSight: Equatable, Sendable {
    /// Its loop, in the game's `lanes` order (Bay, Pacific, Cross-city, South).
    public var lane: Int
    /// Its place in its loop.
    public var index: Int
    public var position: SIMD3<Double>
    /// The turn as three.js's Euler in 'YXZ' order: x the climb, y the negated compass heading, z the bank.
    public var euler: SIMD3<Double>
    /// Near: the detailed body and the spinning propeller discs; else the far body.
    public var near: Bool
    /// The livery: 0 the teal accent, 1 the orange.
    public var livery: Int
    /// The navigation lamps are drawn.
    public var lit: Bool
    /// The propeller discs' turn (radians about each disc's axis); 0 unless near.
    public var spin: Double

    public init(lane: Int, index: Int, position: SIMD3<Double>, euler: SIMD3<Double>, near: Bool, livery: Int, lit: Bool, spin: Double) {
        self.lane = lane
        self.index = index
        self.position = position
        self.euler = euler
        self.near = near
        self.livery = livery
        self.lit = lit
        self.spin = spin
    }

    /// Which aircraft, as one number: its loop and its place in it.
    public var key: Int { lane * 64 + index }

    /// The turn as three.js composes an 'YXZ' Euler: about y, then x, then z (R = Ry Rx Rz).
    public func rotation() -> simd_quatd {
        simd_quatd(angle: euler.y, axis: [0, 1, 0]) * simd_quatd(angle: euler.x, axis: [1, 0, 0]) * simd_quatd(angle: euler.z, axis: [0, 0, 1])
    }

    /// The aircraft's model matrix in the game's frame (three's Object3D updateMatrix: its place and turn).
    public func matrix() -> simd_float4x4 {
        let q = rotation()
        var m = simd_float4x4(simd_quatf(ix: Float(q.imag.x), iy: Float(q.imag.y), iz: Float(q.imag.z), r: Float(q.real)))
        m.columns.3 = SIMD4<Float>(Float(position.x), Float(position.y), Float(position.z), 1)
        return m
    }

    /// A propeller disc's turn about its motor's axis (the model's z), as the game turns the discs'
    /// shared round picture: `map.rotation` turns the picture by +spin about its centre.
    public static func disc(spin: Double) -> simd_quatf {
        simd_quatf(angle: Float(spin.truncatingRemainder(dividingBy: 2 * Double.pi)), axis: [0, 0, 1])
    }
}

/// The drive's packed air taxi rows, read, and mixed between two ticks.
public enum AirTaxiPoses {
    /// Numbers in a row (core/air-taxis.mjs AIR_TAXI_ROW).
    public static let width = 12

    /// The rows of drive-core.mjs airTaxisPacked; a row with a number not finite is passed over.
    public static func taxis(packed: [Double]) -> [AirTaxiInSight] {
        var out: [AirTaxiInSight] = []
        out.reserveCapacity(packed.count / width)
        var i = 0
        while i + width <= packed.count {
            let r = packed[i..<(i + width)]
            i += width
            guard r.allSatisfy({ $0.isFinite }) else { continue }
            let b = r.startIndex
            out.append(AirTaxiInSight(lane: Int(r[b]), index: Int(r[b + 1]), position: SIMD3(r[b + 2], r[b + 3], r[b + 4]),
                                      euler: SIMD3(r[b + 5], r[b + 6], r[b + 7]), near: r[b + 8] != 0, livery: Int(r[b + 9]),
                                      lit: r[b + 10] != 0, spin: r[b + 11]))
        }
        return out
    }

    /// The aircraft between two ticks: each of `b` mixed from its pose in `a` by `alpha` (its heading
    /// the short way round; the discs' turn only while near in both); which body, livery and lamps
    /// as `b` has them, and one `a` lacks where `b` has it.
    public static func between(_ a: [AirTaxiInSight], _ b: [AirTaxiInSight], _ alpha: Double) -> [AirTaxiInSight] {
        guard alpha < 1 else { return b }
        var before: [Int: AirTaxiInSight] = [:]
        for taxi in a { before[taxi.key] = taxi }
        return b.map { now in
            guard let was = before[now.key] else { return now }
            var mixed = now
            mixed.position = was.position + (now.position - was.position) * alpha
            var turn = now.euler.y - was.euler.y
            turn = atan2(sin(turn), cos(turn))
            mixed.euler = SIMD3(was.euler.x + (now.euler.x - was.euler.x) * alpha, was.euler.y + turn * alpha, was.euler.z + (now.euler.z - was.euler.z) * alpha)
            if was.near, now.near { mixed.spin = was.spin + (now.spin - was.spin) * alpha }
            return mixed
        }
    }
}
