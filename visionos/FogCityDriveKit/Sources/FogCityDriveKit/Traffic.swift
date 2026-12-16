import Foundation
import simd

/// The street's moving traffic as the drive core has it (DriveCore.traffic():
/// visionos/core/drive-core.mjs trafficInfo). The cars are the web game's own
/// (waterfront/traffic.mjs on the slice's streets, signals and stop lines): which of the game's
/// car families each is, its paint, where it drives, how it keeps to the lights and gives way are
/// all the game's code. DriveCore.trafficPoses() names a car by its place in `cars`.
public struct TrafficInfo: Decodable, Equatable {
    /// The numbers of the game's traffic view (waterfront/traffic-view.js, fleet-tiers.mjs), which
    /// the core applies: a car is drawn within `drawM` of the cab; the distance tiers change at
    /// `edges` m (0 near, 1 middle, 2 far), a car changing tier only `hysteresis` m past an edge.
    public struct View: Decodable, Equatable {
        public var drawM: Double
        public var edges: [Double]
        public var hysteresis: [Double]
    }
    public struct Car: Decodable, Equatable {
        public var id: String
        /// The game's car family (SceneManifest.traffic.models has its models).
        public var model: String
        /// Its paint, "#rrggbb" (the game's street colours).
        public var paint: String
        /// The radius the game turns its wheels by (the family's, metres).
        public var wheelRadius: Double
    }
    /// The stop lamps (drive-core.mjs TRAFFIC_LAMPS and the game's taxi-lighting/conditions.mjs):
    /// the colour a lit lens glows in, "#rrggbb" (waterfront/traffic-view.js buildCar), and the
    /// glow at full brake (the game's FLEET_EMISSIVE.brake), which TrafficCar.lamp runs up to.
    public struct Lamps: Decodable, Equatable {
        public var tail: String
        public var full: Double
    }
    public var view: View
    public var lamps: Lamps?
    public var cars: [Car]
}

/// One traffic car in sight of the cab at a tick: its place in TrafficInfo.cars, its distance tier
/// (0 near, 1 middle, 2 far), its stop lamps' glow and its chassis as the game draws it
/// (traffic-view.js: placeVehicle on the ground under it, no springs; `steer` and `speed` are the
/// car's own, for its wheels).
public struct TrafficCar: Equatable {
    public var index: Int
    public var tier: Int
    /// The stop lamp lens's glow as the game sets it (its emissive intensity): 0 dark, up to
    /// TrafficInfo.lamps.full while the car brakes or stands, through the filament's rise and fall.
    public var lamp: Double
    public var pose: DrivePose

    public init(index: Int, tier: Int, lamp: Double = 0, pose: DrivePose) {
        self.index = index; self.tier = tier; self.lamp = lamp; self.pose = pose
    }
}

/// The traffic in sight as DriveCore.trafficPoses() tells it, and as it is drawn between two ticks.
/// No rule of the game is here: which cars are in sight, each one's tier and every pose are the
/// core's.
public enum TrafficPoses {
    /// The numbers before a car's pose in a row (TRAFFIC_HEAD in drive-core.mjs): its index, its
    /// tier and its stop lamps' glow.
    public static let head = 3
    /// A row's length: the head, then the pose in PoseField order.
    public static var width: Int { head + PoseField.allCases.count }
    /// A car further than this from where it was a tick ago was put there, not driven there (the
    /// game stands a car that left the player's surroundings on a street further on, and a race
    /// gives its course's cars back at its end): it is drawn where it is, not on the way there.
    public static let jumpM = 8.0

    /// The cars of a packed list (rows of `width` numbers; an unfinished last row is left out).
    public static func cars(packed values: [Double]) -> [TrafficCar] {
        let width = TrafficPoses.width
        guard values.count >= width else { return [] }
        var out: [TrafficCar] = []
        out.reserveCapacity(values.count / width)
        var at = 0
        while at + width <= values.count {
            let index = values[at], tier = values[at + 1], lamp = values[at + 2]
            if index.isFinite, index >= 0, tier.isFinite {
                out.append(TrafficCar(index: Int(index.rounded()), tier: min(max(Int(tier.rounded()), 0), 2),
                                      lamp: lamp.isFinite ? max(lamp, 0) : 0,
                                      pose: DrivePose(values: Array(values[(at + head)..<(at + width)]))))
            }
            at += width
        }
        return out
    }

    /// The traffic a share `t` (0...1) of the way from one tick's to the next: the later tick's cars
    /// and tiers, each car that was also in sight a tick before on its way from there (where it is,
    /// the way it points, its speed and its lamps' glow mixed, as the display mixes the race's
    /// cars), and a car that was not, or that jumped, where the later tick has it.
    public static func between(_ a: [TrafficCar], _ b: [TrafficCar], _ t: Double) -> [TrafficCar] {
        guard t < 1, !a.isEmpty, !b.isEmpty else { return b }
        var before: [Int: TrafficCar] = [:]
        before.reserveCapacity(a.count)
        for car in a { before[car.index] = car }
        let share = max(t, 0)
        return b.map { car in
            guard let was = before[car.index] else { return car }
            let dx = car.pose[.x] - was.pose[.x], dz = car.pose[.z] - was.pose[.z]
            guard dx * dx + dz * dz < jumpM * jumpM else { return car }
            var mixed = car
            mixed.pose = DrivePose.between(was.pose, car.pose, t, mix: .rival)
            mixed.lamp = was.lamp + (car.lamp - was.lamp) * share
            return mixed
        }
    }
}

/// A moving car's stop lamps as they are drawn. How bright they are at a tick is the drive core's
/// (the web game's taxi-lighting/conditions.mjs: lit while the car brakes or stands, through its
/// filament's rise and fall), as TrafficCar.lamp. The web game sets each lens's glow every drawn
/// frame; a RealityKit material is a value to assign to its part, so a lens is given a new glow
/// only when it has moved a step, and always at the two ends.
public enum TrafficLamps {
    /// A lens is drawn again once the glow is this share of full away from what it shows.
    public static let step = 0.15
    /// Within this share of dark or of full, the lens shows dark or full.
    public static let end = 0.02

    /// The glow a lens shows next, from the glow it shows and the lamp's glow now (0...`full`):
    /// what it shows already while the lamp is within a step of it, else the lamp's own, and dark
    /// or full exactly once the lamp is there.
    public static func shown(_ shown: Double, now: Double, full: Double) -> Double {
        guard full > 0, now.isFinite else { return 0 }
        if now <= end * full { return 0 }
        if now >= (1 - end) * full { return full }
        return abs(now - shown) >= step * full ? now : shown
    }
}

/// How far each traffic car's wheels have turned. The web game turns a car's wheels each drawn
/// frame by the way it went (traffic-view.js update: `rotation.x -= speed * dt / wheelRadius`) and
/// points the front pair by its steering (`rotation.y = -steer`), in every distance tier at once,
/// so a change of tier shows no jump in the wheels.
public struct TrafficWheels {
    /// Radians rolled so far, by the car's place in TrafficInfo.cars (the game's `-rotation.x`).
    public private(set) var rolled: [Double]
    private let radius: [Double]

    public init(_ info: TrafficInfo) {
        radius = info.cars.map { max($0.wheelRadius, 0.05) }
        rolled = Array(repeating: 0, count: info.cars.count)
    }

    /// A drawn frame of `dt` seconds for the cars in sight (a car the list does not have is left out).
    public mutating func turn(_ cars: [TrafficCar], dt: Double) {
        guard dt > 0 else { return }
        for car in cars where car.index >= 0 && car.index < rolled.count {
            let next = rolled[car.index] + car.pose[.speed] * dt / radius[car.index]
            // (kept within a turn's worth of whole turns, so the angle stays exact however long the drive)
            rolled[car.index] = next.truncatingRemainder(dividingBy: 2 * .pi * 64)
        }
    }

    /// A wheel's turn about its axle (radians, the game's `rotation.x`) for a car.
    public func roll(of index: Int) -> Double {
        index >= 0 && index < rolled.count ? -rolled[index] : 0
    }

    /// A front wheel's turn about the vertical for a car's steering (radians, the game's `rotation.y`).
    public static func yaw(steer: Double) -> Double { -steer }
}
