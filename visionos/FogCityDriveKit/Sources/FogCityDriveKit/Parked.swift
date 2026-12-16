import Foundation
import simd

/// The kerb-parked cars as the drive core has them (DriveCore.parked(): visionos/core/drive-core.mjs
/// parkedInfo). Where each stands, which of the game's car families it is and its paint are the
/// web game's own (waterfront/parked.mjs on the slice's streets and parking rules); the "parkedView"
/// and "parked" events count the cars by their place in `cars`.
public struct ParkedInfo: Decodable, Equatable {
    /// The numbers of the game's parked-car view (waterfront/parked-view.js, fleet-tiers.mjs), which
    /// the core applies: a car is drawn within `drawM` of the cab; which are drawn is worked out
    /// again every `stepM` the cab moves; the game lays a contact shade under a car within `shadeM`;
    /// the distance tiers change at `edges` m (0 near, 1 middle, 2 far), a car changing tier only
    /// `hysteresis` m past an edge.
    public struct View: Decodable, Equatable {
        public var drawM: Double
        public var stepM: Double
        public var shadeM: Double
        public var edges: [Double]
        public var hysteresis: [Double]
    }
    public struct Car: Decodable, Equatable {
        public var id: String
        /// The game's car family (SceneManifest.parked.models has its models).
        public var model: String
        /// Its paint, "#rrggbb" (the game's street colours, or the family's own).
        public var tint: String
        /// The chassis as the game draws the car at its kerb: game metres, a compass heading, and
        /// the road's lie under it as DrivePose's pitch and roll.
        public var x: Double
        public var y: Double
        public var z: Double
        public var heading: Double
        public var pitch: Double
        public var roll: Double
        /// Drawn within this of the cab, where it is not the view's `drawM`.
        public var drawM: Double?
        /// One of the game's show cars (the sports cars it parks near a start).
        public var show: Bool?

        /// The car at its kerb.
        public var home: DrivePose { DrivePose.standing(x: x, y: y, z: z, heading: heading, pitch: pitch, roll: roll) }
    }
    public var view: View
    public var cars: [Car]
}

/// Which parked cars are drawn, how finely, and where the shoved ones are: the drive core's
/// "parkedView" and "parked" events put together, frame by frame. No rule is here: which cars are
/// in view, each one's tier and every pose are the core's (the game's own code); this only keeps
/// the last word on each car, so that what draws them changes only what changed.
public struct ParkedView {
    /// What a frame's events changed.
    public struct Changes: Equatable {
        /// Cars to draw from now on, or to draw at another tier (0 near, 1 middle, 2 far), by their place in ParkedInfo.cars.
        public var show: [Int: Int] = [:]
        /// Cars no longer drawn.
        public var hide: [Int] = []
        /// Cars that stand elsewhere than before these events: `pose(of:)` says where.
        public var moved: [Int] = []
        public var isEmpty: Bool { show.isEmpty && hide.isEmpty && moved.isEmpty }
        public init() {}
    }

    /// Each car at its kerb.
    public let homes: [DrivePose]
    /// The cars drawn now, and each one's tier.
    public private(set) var tiers: [Int: Int] = [:]
    /// The cars a shove has moved from their kerbs, where they are now.
    public private(set) var shoved: [Int: DrivePose] = [:]

    public init(_ info: ParkedInfo) {
        homes = info.cars.map(\.home)
    }

    /// Where a car is now: where the last shove left it, else at its kerb.
    public func pose(of index: Int) -> DrivePose {
        shoved[index] ?? homes[index]
    }

    /// Take a frame's events, in their order. A "parkedView" shows cars, moves them between tiers
    /// and hides them; with `reset` (a new drive) nothing is drawn but what it shows, and every
    /// shoved car is back at its kerb. A "parked" says where a shoved car is. A car the list does
    /// not have is left out.
    public mutating func apply(_ events: [DriveEvent]) -> Changes {
        let before = tiers
        var touched: Set<Int> = []
        var any = false
        for event in events {
            switch event.type {
            case "parkedView":
                any = true
                if event.reset == true {
                    tiers.removeAll()
                    touched.formUnion(shoved.keys)
                    shoved.removeAll()
                }
                for i in event.hide ?? [] { tiers[i] = nil }
                let pairs = event.show ?? []
                var k = 0
                while k + 1 < pairs.count {
                    if homes.indices.contains(pairs[k]) { tiers[pairs[k]] = min(max(pairs[k + 1], 0), 2) }
                    k += 2
                }
            case "parked":
                guard let i = event.index, homes.indices.contains(i),
                      let x = event.x, let y = event.y, let z = event.z, let heading = event.heading else { continue }
                any = true
                shoved[i] = DrivePose.standing(x: x, y: y, z: z, heading: heading, pitch: event.pitch ?? 0, roll: event.roll ?? 0)
                touched.insert(i)
            default:
                break
            }
        }
        var changes = Changes()
        guard any else { return changes }
        for (i, tier) in tiers where before[i] != tier { changes.show[i] = tier }
        changes.hide = before.keys.filter { tiers[$0] == nil }.sorted()
        changes.moved = touched.sorted()
        return changes
    }
}

/// A parked car's paint. The web game draws every car of a family from one model and gives each
/// its colour on the parts that are paint (waterfront/parked-view.js: `own.setColor` on the paint
/// parts, which multiplies the paint material's own colour, both in linear light).
public enum ParkedPaint {
    /// The colour of a paint part on a car tinted `hex` ("#rrggbb"), as the sRGB-encoded red, green
    /// and blue (0...1) a UIColor takes. `base`: the part's own colour in the model, linear (the
    /// game's parked finish leaves it white).
    public static func tint(_ hex: String, over base: [Float] = [1, 1, 1]) -> SIMD3<Float> {
        let t = linearRGB(hex: hex)
        func part(_ i: Int) -> Float { srgbEncoded(t[i] * (i < base.count ? base[i] : 1)) }
        return SIMD3(part(0), part(1), part(2))
    }

    /// The same for a paint given in linear light (a kerb car's, as the game's street life records
    /// it: KerbInfo.Car.paint). A paint that is not three numbers leaves the part its own colour.
    public static func tint(linear: [Double], over base: [Float] = [1, 1, 1]) -> SIMD3<Float> {
        func part(_ i: Int) -> Float {
            let own = i < base.count ? base[i] : 1
            guard linear.count == 3, linear[i].isFinite else { return srgbEncoded(own) }
            return srgbEncoded(Float(Swift.min(Swift.max(linear[i], 0), 1)) * own)
        }
        return SIMD3(part(0), part(1), part(2))
    }
}
