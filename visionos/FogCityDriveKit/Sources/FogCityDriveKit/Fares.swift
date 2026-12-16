import Foundation

/// A taxi shift as the drive core started it (visionos/core/fare-session.mjs info): the numbers of
/// the frame's fare phase and rider (FarePhase and RiderState have them; FareTests checks them),
/// how the stop's mark is drawn, the wallet the shift took up and how many of the course's streets
/// the dispatch books rides over.
public struct ShiftInfo: Decodable, Equatable {
    public struct Wallet: Decodable, Equatable {
        /// Cents earned over every shift the device kept (below 0 in the hole).
        public var cents: Int
        /// Rides paid.
        public var rides: Int
    }
    public var phases: [String: Int]
    public var riders: [String: Int]
    public var mark: FareMarkStyle
    public var wallet: Wallet
    public var streets: Int
}

/// How the web game marks a fare's stop (waterfront/markers.js) and the chevrons along the streets
/// to it (waterfront/fare-arrows.mjs), as the drive core has them (FARE_MARK): the colours of a
/// pickup and a drop, a ring on the ground between `band` radii with a disc inside it, a column of
/// light of two nested cylinders, a turning octahedron beacon over the stop, and the chevrons' two
/// poses: lying over the street, or upright where the eye is near.
public struct FareMarkStyle: Decodable, Equatable {
    public struct Column: Decodable, Equatable {
        public var height: Double
        public var radii: [Double]
        /// Each cylinder's opacity at full strength (FareMark.Stop.column scales it).
        public var opacity: [Double]
    }
    public struct Beacon: Decodable, Equatable {
        public var radius: Double
        /// Its height over the ground, how far it bobs and how fast (rad/s), and how fast it turns (rad/s).
        public var lift: Double
        public var bob: Double
        public var bobRate: Double
        public var turn: Double
    }
    public struct ChevronPose: Decodable, Equatable {
        public var lift: Double
        public var pitch: Double
        public var scale: Double
    }
    public struct Chevrons: Decodable, Equatable {
        public var flat: ChevronPose
        public var upright: ChevronPose
    }
    /// "#rrggbb"
    public var pickup: String
    public var drop: String
    public var band: [Double]
    public var bandLift: Double
    public var discLift: Double
    public var column: Column
    public var beacon: Beacon
    public var chevron: Chevrons
}

/// The shift's dashboard lines as the web game words them (fare-session.mjs text: instruments.js
/// paint, main.js's trip meter, shift meter and buttons).
public struct FareText: Decodable, Equatable {
    /// The trip meter: "Fare offered" or "Fare remaining", the price now ("$18.53"), the time left
    /// ("0:42", or "Late"), what has been taken off ("Collision · −$2.99 total"), and whether the
    /// time is nearly out.
    public struct Meter: Decodable, Equatable {
        public var label: String
        public var price: String
        public var time: String
        public var loss: String?
        public var urgent: Bool
    }
    /// The shift meter: "$104.62", "Shift total" or "In the hole", "4 rides".
    public struct Shift: Decodable, Equatable {
        public var total: String
        public var label: String
        public var rides: String
        public var debt: Bool
    }
    /// "↑", "↱", "↰", "↶" or "●" (stop here), toward the fare's stop; nil with none.
    public var arrow: String?
    /// "PICKUP · 65 m", "DROPOFF · 1.2 km", "TURN IN 80 m", "HOLD THE BRAKE", "PASSENGER BOARDING".
    public var direction: String?
    /// The street of the next turn, by its full name.
    public var street: String?
    /// "Pick up the waiting rider", "Drop off on Bay Street", "Fare paid · $18.53 of $18.53", …
    public var note: String?
    public var meter: Meter?
    public var shift: Shift
    /// The fare button's words ("Find a fare", "Pick up rider", "Cancel fare", "Passenger exiting");
    /// nil while the assisted driver has the wheel and no ride (it asks for its own).
    public var button: String?
    /// "Wait for your rider", while the cab stands for them.
    public var prompt: String?

    /// The button does something: it asks for a ride or gives the one in hand up ("Passenger
    /// exiting" only says why it does nothing).
    public var buttonActs: Bool { button != nil && button != FareText.exiting }
    /// The game's words while the rider gets out (instruments.js), when the button does nothing.
    public static let exiting = "Passenger exiting"
    /// The game's line while its Ride Along driver has no ride (instruments.js). Steering takes the
    /// wheel back from it in the web game; the app's assisted driver keeps the wheel whatever the
    /// player does, so the app's dashboard leaves the line out (FareHUD).
    public static let ridingAlong = "Riding along · steer to take over"
}

/// A fare's stop and the chevrons to it as the game marks them after a tick (fare-session.mjs
/// marks: a MARK_STOP row, then a MARK_CHEVRON row for each chevron), in the game's metres.
public struct FareMark: Equatable {
    public struct Stop: Equatable {
        /// true: the rider's pickup (FareMarkStyle.pickup's colour); false: the drop.
        public var pickup: Bool
        /// On the ground at the stop.
        public var x: Double
        public var y: Double
        public var z: Double
        /// Opacities as markers.js sets them: the ring (pulsing), the disc, the beacon.
        public var band: Double
        public var disc: Double
        public var beacon: Double
        /// The beacon's height (bobbing) and its turn about the vertical (rad).
        public var beaconY: Double
        public var beaconTurn: Double
        /// The column of light's share of its full opacity (it fades in from 12 m off, whole from
        /// 40 m) and its width's scale (1 near, up to 5 far, so it reads from blocks away).
        public var column: Double
        public var columnWidth: Double
    }
    public struct Chevron: Equatable {
        public var x: Double
        public var y: Double
        public var z: Double
        /// Compass bearing (the renderer turns it by -heading), its pitch and roll (YXZ), and its scale.
        public var heading: Double
        public var pitch: Double
        public var roll: Double
        public var scale: Double
    }
    public var stop: Stop
    public var chevrons: [Chevron]

    /// The fields of a stop's row and of a chevron's (MARK_STOP, MARK_CHEVRON; FareTests checks them).
    public static let stopFields = ["kind", "x", "y", "z", "band", "disc", "beacon", "beaconY", "beaconTurn", "column", "columnWidth", "chevrons"]
    public static let chevronFields = ["x", "y", "z", "heading", "pitch", "roll", "scale"]

    /// The marks from the core's packed numbers; nil with no stop to make for (or numbers that do
    /// not make up whole rows).
    public static func parse(_ v: [Double]) -> FareMark? {
        let head = stopFields.count, width = chevronFields.count
        guard v.count >= head else { return nil }
        let n = Int(v[head - 1].rounded())
        guard n >= 0, v.count == head + n * width else { return nil }
        let stop = Stop(pickup: v[0].rounded() == 1, x: v[1], y: v[2], z: v[3], band: v[4], disc: v[5], beacon: v[6],
                        beaconY: v[7], beaconTurn: v[8], column: v[9], columnWidth: v[10])
        let chevrons = (0..<n).map { i -> Chevron in
            let o = head + i * width
            return Chevron(x: v[o], y: v[o + 1], z: v[o + 2], heading: v[o + 3], pitch: v[o + 4], roll: v[o + 5], scale: v[o + 6])
        }
        return FareMark(stop: stop, chevrons: chevrons)
    }
}

/// The shift's part of the dashboard: the game's words, and what VoiceOver hears of them.
public struct FareHUD: Equatable {
    public var arrow: String?
    public var direction: String?
    public var street: String?
    public var note: String?
    public var meter: FareText.Meter?
    public var shift: FareText.Shift
    public var button: String?
    public var buttonActs = false
    public var prompt: String?

    public init(_ text: FareText) {
        arrow = text.arrow; direction = text.direction; street = text.street
        note = text.note == FareText.ridingAlong ? nil : text.note
        meter = text.meter; shift = text.shift; button = text.button; buttonActs = text.buttonActs; prompt = text.prompt
    }

    /// How a shift ended, for the end card: the wallet's words and this shift's own rides and money.
    public struct Summary: Equatable {
        /// "Shift total" or "In the hole", and "$104.62" (the wallet over every shift kept).
        public var label: String
        public var total: String
        /// This shift's rides paid and their cents.
        public var rides: Int
        public var cents: Int

        public init(label: String, total: String, rides: Int, cents: Int) {
            self.label = label; self.total = total; self.rides = rides; self.cents = cents
        }

        /// "4 rides this shift, $104.62" (cents in dollars as the game writes them).
        public var line: String {
            let ridesText = rides == 1 ? "1 ride" : "\(rides) rides"
            return "\(ridesText) this shift, \(FareHUD.dollars(cents))"
        }
    }

    /// Cents as the game writes dollars (taximeter.mjs dollars: "$18.53"; below 0 with the minus
    /// the trip meter puts before them, "−$2.99").
    public static func dollars(_ cents: Int) -> String {
        let whole = abs(cents)
        return (cents < 0 ? "−$" : "$") + "\(whole / 100)." + String(format: "%02d", whole % 100)
    }
}
