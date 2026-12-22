import Foundation
import simd

/// A bike drawn on the Marina trail as the web game's view draws its nearest riders
/// (waterfront/marina-trail/view.js createTrailLife `update`, run by the drive core:
/// visionos/core/trail-life.mjs, trailBikes): its place in the view's pool of bikes (which frame
/// paint, helmet and body it has: place % 3, % 2 and % 2), the rider on it, where its foot stands
/// on the paving, its heading (compass, radians; the game turns the bike by -heading about up),
/// its pedals' phase and its wheels' roll (radians).
public struct TrailBike: Equatable {
    public var place: Int
    public var rider: Int
    public var position: SIMD3<Double>
    public var heading: Double
    public var phase: Double
    public var roll: Double

    public init(place: Int, rider: Int, position: SIMD3<Double>, heading: Double, phase: Double, roll: Double) {
        self.place = place
        self.rider = rider
        self.position = position
        self.heading = heading
        self.phase = phase
        self.roll = roll
    }

    /// The numbers a bike takes in the packed list (core/trail-life.mjs TRAIL_ROW).
    public static let row = 8

    /// The bikes in a packed list (drive-core.mjs trailPacked): whole rows only.
    public static func bikes(packed values: [Double]) -> [TrailBike] {
        // (a plain loop with its types given: Xcode 26 gave up type-checking this as one stride/map expression)
        let whole: Int = values.count / row
        var out: [TrailBike] = []
        out.reserveCapacity(whole)
        for k in 0..<whole {
            let i: Int = k * row
            let place: Int = Int(values[i].rounded())
            let rider: Int = Int(values[i + 1].rounded())
            let position = SIMD3<Double>(values[i + 2], values[i + 3], values[i + 4])
            out.append(TrailBike(place: place, rider: rider, position: position, heading: values[i + 5], phase: values[i + 6], roll: values[i + 7]))
        }
        return out
    }
}

/// A cyclist's pedalling keys (the scene's trail-pedal.json, game-trail-life.mjs cyclistRig: the
/// game's Pedal clip, bikes.js loadCyclists): the keys' times; the top bone's place in the bike,
/// which is the body's root moved by the clip (`positions`) then the nodes down to it (`chain`,
/// which the clip does not move); each bone the clip turns with its turns (x, y, z, w a key); the
/// head bone and the helmet's point on it.
public struct TrailPedal: Decodable, Equatable {
    public struct Chain: Decodable, Equatable {
        public var t: [Double]
        public var r: [Double]
        public var s: [Double]
    }
    public struct Top: Decodable, Equatable {
        public var joint: Int
        public var chain: Chain
        public var positions: [Double]
    }
    public struct Turn: Decodable, Equatable {
        public var joint: Int
        public var values: [Double]
    }
    public struct Head: Decodable, Equatable {
        public var joint: Int
        public var point: [Double]
    }
    public var times: [Double]
    public var top: Top
    public var turns: [Turn]
    public var head: Head
}

/// The scene's pedalling file: a body's keys each, in the scene's trailLife.bodies order.
public struct TrailPedalFile: Decodable {
    public var format: String
    public var version: Int
    public var bodies: [TrailPedal]

    public init(contentsOf url: URL) throws {
        self = try JSONDecoder().decode(TrailPedalFile.self, from: Data(contentsOf: url))
    }
}

/// A bike's moving parts posed (bikes.js createBicycle `pose`), in the bike's frame: each wheel's
/// centre and its turn about x, the cranks' axle and turn, each pedal's place (left, right) and
/// the helmet's place (it is not turned).
public struct TrailBikeParts: Equatable {
    public var wheels: [(centre: SIMD3<Double>, turn: Double)]
    public var cranks: (axle: SIMD3<Double>, turn: Double)
    public var pedals: [SIMD3<Double>]
    public var helmet: SIMD3<Double>

    public static func == (a: TrailBikeParts, b: TrailBikeParts) -> Bool {
        let centres: Bool = a.wheels.map { $0.centre } == b.wheels.map { $0.centre }
        let turns: Bool = a.wheels.map { $0.turn } == b.wheels.map { $0.turn }
        let cranks: Bool = a.cranks.axle == b.cranks.axle && a.cranks.turn == b.cranks.turn
        return centres && turns && cranks && a.pedals == b.pedals && a.helmet == b.helmet
    }
}

/// A Marina trail cyclist posed as the game's view poses one (bikes.js createBicycle `pose(phase,
/// roll)`), from the scene's records (visionos/tools/cyclist-pose.mjs is the same in JavaScript,
/// held to the game's own bikes): the mixer's time is the phase's share of a turn; each turned
/// bone's turn three.js's QuaternionLinearInterpolant between the keys either side (slerpFlat),
/// the root's place its LinearInterpolant, the top bone's place the root's then the chain; the
/// helmet sits at its point on the head bone as posed now; the wheels turn by the roll, the cranks
/// by the phase, each pedal on its crank.
public enum CyclistPose {
    /// The Pedal clip's time for the pedals' phase (bikes.js: `(((phase / (2 * Math.PI)) % 1) + 1) % 1`).
    public static func time(phase: Double) -> Double {
        let share = (phase / (2 * Double.pi)).truncatingRemainder(dividingBy: 1)
        return (share + 1).truncatingRemainder(dividingBy: 1)
    }

    /// The keys either side of `time` and how far between them.
    public static func key(times: [Double], time: Double) -> (k: Int, alpha: Double) {
        var k = 0
        while k < times.count - 2 && time >= times[k + 1] { k += 1 }
        return (k, (time - times[k]) / (times[k + 1] - times[k]))
    }

    /// Each joint's own place at the pedals' `phase`, in the skin's joint order: the top's in the
    /// bike's frame (a RealityKit skeleton's root joint is in its model's), the others' in their
    /// parent's; the joints the clip does not move at their rest.
    public static func locals(pedal: TrailPedal, joints: [SkinFile.Joint], phase: Double) -> [BonePose] {
        let (k, alpha) = key(times: pedal.times, time: time(phase: phase))
        func three(_ a: [Double]) -> SIMD3<Double> { SIMD3<Double>(a[0], a[1], a[2]) }
        func four(_ a: [Double], _ o: Int) -> SIMD4<Double> { SIMD4<Double>(a[o], a[o + 1], a[o + 2], a[o + 3]) }
        var out: [BonePose] = joints.map { j in BonePose(position: three(j.rest.t), turn: four(j.rest.r, 0), scale: three(j.rest.s)) }
        // (three's LinearInterpolant: `values[offset0 + i] * weight0 + values[offset1 + i] * weight1`)
        let w1 = alpha, w0 = 1 - w1, p = pedal.top.positions, c = pedal.top.chain
        func mixed(_ i: Int) -> Double {
            let a: Double = p[k * 3 + i], b: Double = p[(k + 1) * 3 + i]
            return a * w0 + b * w1
        }
        let at = SIMD3<Double>(mixed(0), mixed(1), mixed(2))
        out[pedal.top.joint] = BonePose(position: at + three(c.t), turn: four(c.r, 0), scale: three(c.s))
        for turn in pedal.turns {
            let o = k * 4
            out[turn.joint].turn = NearClipFile.slerpFlat(four(turn.values, o), four(turn.values, o + 4), alpha)
        }
        return out
    }

    /// Each joint's place in the bike's frame.
    public static func places(joints: [SkinFile.Joint], locals: [BonePose]) -> [simd_double4x4] {
        var out: [simd_double4x4] = []
        out.reserveCapacity(locals.count)
        for (j, local) in locals.enumerated() {
            let parent = joints[j].parent
            out.append(parent < 0 ? local.matrix : out[parent] * local.matrix)
        }
        return out
    }

    /// The bike's moving parts at the pedals' `phase` and the wheels' `roll`, the rider's head at
    /// `head` (its place, places(...)[pedal.head.joint]) with the helmet's `point` on it.
    public static func parts(_ parts: SceneManifest.TrailLife.Parts, phase: Double, roll: Double, head: simd_double4x4, point: [Double]) -> TrailBikeParts {
        let p = parts.pedals
        let helmet: SIMD4<Double> = head * SIMD4<Double>(point[0], point[1], point[2], 1)
        // (bikes.js: each pedal `side * 0.163, crankY - side * crankRadius * sin(phase), 0.08 + side * crankRadius * cos(phase)`)
        func pedal(_ side: Double) -> SIMD3<Double> {
            let y: Double = p.crankY - side * p.crankRadius * sin(phase)
            let z: Double = p.pedalZ + side * p.crankRadius * cos(phase)
            return SIMD3<Double>(side * p.pedalSide, y, z)
        }
        let wheels: [(centre: SIMD3<Double>, turn: Double)] = parts.wheels.map { (centre: SIMD3<Double>($0[0], $0[1], $0[2]), turn: roll) }
        return TrailBikeParts(
            wheels: wheels,
            cranks: (axle: SIMD3<Double>(parts.cranks[0], parts.cranks[1], parts.cranks[2]), turn: phase),
            pedals: [pedal(-1), pedal(1)],
            helmet: SIMD3<Double>(helmet.x, helmet.y, helmet.z))
    }
}
