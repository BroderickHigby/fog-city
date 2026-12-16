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
    public var view: View
    public var cars: [Car]
}

/// One traffic car in sight of the cab at a tick: its place in TrafficInfo.cars, its distance tier
/// (0 near, 1 middle, 2 far) and its chassis as the game draws it (traffic-view.js: placeVehicle on
/// the ground under it, no springs; `steer` and `speed` are the car's own, for its wheels).
public struct TrafficCar: Equatable {
    public var index: Int
    public var tier: Int
    public var pose: DrivePose

    public init(index: Int, tier: Int, pose: DrivePose) {
        self.index = index; self.tier = tier; self.pose = pose
    }
}

/// The traffic in sight as DriveCore.trafficPoses() tells it, and as it is drawn between two ticks.
/// No rule of the game is here: which cars are in sight, each one's tier and every pose are the
/// core's.
public enum TrafficPoses {
    /// The numbers before a car's pose in a row (TRAFFIC_HEAD in drive-core.mjs): its index and its tier.
    public static let head = 2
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
            let index = values[at], tier = values[at + 1]
            if index.isFinite, index >= 0, tier.isFinite {
                out.append(TrafficCar(index: Int(index.rounded()), tier: min(max(Int(tier.rounded()), 0), 2),
                                      pose: DrivePose(values: Array(values[(at + head)..<(at + width)]))))
            }
            at += width
        }
        return out
    }

    /// The traffic a share `t` (0...1) of the way from one tick's to the next: the later tick's cars
    /// and tiers, each car that was also in sight a tick before on its way from there (where it is,
    /// the way it points and its speed mixed, as the display mixes the race's cars), and a car that
    /// was not, or that jumped, where the later tick has it.
    public static func between(_ a: [TrafficCar], _ b: [TrafficCar], _ t: Double) -> [TrafficCar] {
        guard t < 1, !a.isEmpty, !b.isEmpty else { return b }
        var before: [Int: DrivePose] = [:]
        before.reserveCapacity(a.count)
        for car in a { before[car.index] = car.pose }
        return b.map { car in
            guard let was = before[car.index] else { return car }
            let dx = car.pose[.x] - was[.x], dz = car.pose[.z] - was[.z]
            guard dx * dx + dz * dz < jumpM * jumpM else { return car }
            var mixed = car
            mixed.pose = DrivePose.between(was, car.pose, t, mix: .rival)
            return mixed
        }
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
