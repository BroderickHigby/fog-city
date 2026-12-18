import Foundation
import simd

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
/// light of two nested cylinders, a turning octahedron beacon over the stop, the chevrons' two
/// poses (lying over the street, or upright where the eye is near), and the stand-in rider the game
/// shows at a pickup on empty pavements.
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
    /// The stand-in rider: how far out from the stop toward the kerb it stands, its lift onto the
    /// pavement, and its halo's lift over its origin.
    public struct StandIn: Decodable, Equatable {
        public var out: Double
        public var lift: Double
        public var haloLift: Double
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
    public var rider: StandIn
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
    /// The park ride's arrow (sticky/index.js hud): "Marina Blvd pickup · 120 m" or "Golden Gate
    /// Park · 3.4 km", the stop's bearing by the ride's streets (rad, + to the right of the cab's
    /// heading) and its distance; the arrow itself hidden within 8 m. nil on any other fare.
    public struct ParkArrow: Decodable, Equatable {
        public var words: String
        public var bearing: Double
        public var metres: Double
        public var hidden: Bool
    }
    public var park: ParkArrow?

    /// The button does something: it asks for a ride or gives the one in hand up ("Passenger
    /// exiting" only says why it does nothing).
    public var buttonActs: Bool { button != nil && button != FareText.exiting }
    /// The game's words while the rider gets out (instruments.js), when the button does nothing.
    public static let exiting = "Passenger exiting"
    /// The game's words for the button that gives the ride in hand up (instruments.js).
    public static let cancel = "Cancel fare"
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
        /// The stand-in rider shows (a pickup on empty pavements), where it stands, and its turn
        /// about the vertical as three.js sets it (rad: `rotation.y`).
        public var standIn: Bool
        public var riderX: Double
        public var riderY: Double
        public var riderZ: Double
        public var riderTurn: Double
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
    public static let stopFields = ["kind", "x", "y", "z", "band", "disc", "beacon", "beaconY", "beaconTurn", "column", "columnWidth",
                                    "rider", "riderX", "riderY", "riderZ", "riderTurn", "chevrons"]
    public static let chevronFields = ["x", "y", "z", "heading", "pitch", "roll", "scale"]

    /// The marks from the core's packed numbers; nil with no stop to make for (or numbers that do
    /// not make up whole rows).
    public static func parse(_ v: [Double]) -> FareMark? {
        let head = stopFields.count, width = chevronFields.count
        guard v.count >= head else { return nil }
        let n = Int(v[head - 1].rounded())
        guard n >= 0, v.count == head + n * width else { return nil }
        let stop = Stop(pickup: v[0].rounded() == 1, x: v[1], y: v[2], z: v[3], band: v[4], disc: v[5], beacon: v[6],
                        beaconY: v[7], beaconTurn: v[8], column: v[9], columnWidth: v[10],
                        standIn: v[11].rounded() == 1, riderX: v[12], riderY: v[13], riderZ: v[14], riderTurn: v[15])
        let chevrons = (0..<n).map { i -> Chevron in
            let o = head + i * width
            return Chevron(x: v[o], y: v[o + 1], z: v[o + 2], heading: v[o + 3], pitch: v[o + 4], roll: v[o + 5], scale: v[o + 6])
        }
        return FareMark(stop: stop, chevrons: chevrons)
    }
}

/// A fare's mark posed as the web game's markers.js poses it after a tick (its show(): each
/// piece's place, turn and scale in the drive's metres, and how strongly it shows), for the pieces
/// of the scene's fare-marks.fcm (SceneManifest.Fare: each piece's shape with its own first turn
/// already in it). A piece markers.js hides is left out. FareTests holds every matrix and opacity to
/// where markers.js itself, run in Node beside the same drive, puts each piece.
public struct FareMarkPose {
    public struct Placed {
        public var matrix: simd_float4x4
        public var opacity: Double
    }
    /// "pickup" or "drop": which of the file's pieces to draw (each `<piece>-<kind>`).
    public var kind: String
    /// By the file's piece names (band, disc, column-wide, column-narrow, beacon, halo), those that show.
    public var pieces: [String: Placed]
    /// The stand-in rider (the file's `rider`), while it shows.
    public var standIn: simd_float4x4?
    /// One for each chevron, nearest the stop last (the file's `chevron-<kind>`).
    public var chevrons: [simd_float4x4]

    public static let pieceNames = ["band", "disc", "column-wide", "column-narrow", "beacon", "halo"]

    public init(_ mark: FareMark, style: FareMarkStyle) {
        let s = mark.stop
        kind = s.pickup ? "pickup" : "drop"
        func at(_ x: Double, _ y: Double, _ z: Double) -> simd_float4x4 { translation(x, y, z) }
        func scaled(_ x: Double, _ y: Double, _ z: Double) -> simd_float4x4 { simd_float4x4(diagonal: SIMD4<Float>(Float(x), Float(y), Float(z), 1)) }
        var p: [String: Placed] = [:]
        // (markers.js: `ring.position.set(x, y + 0.224, z)`, `disc.position.set(x, y + 0.22, z)`, their opacity the paint's and the fill's)
        p["band"] = Placed(matrix: at(s.x, s.y + style.bandLift, s.z), opacity: s.band)
        p["disc"] = Placed(matrix: at(s.x, s.y + style.discLift, s.z), opacity: s.disc)
        // (`column.visible = far > 0.01`, `column.scale.set(w, 1, w)`, each shell at its own opacity times `far`)
        let column = at(s.x, s.y, s.z) * scaled(s.columnWidth, 1, s.columnWidth)
        for (i, name) in ["column-wide", "column-narrow"].enumerated() {
            if s.column > 0.01 { p[name] = Placed(matrix: column, opacity: style.column.opacity[i] * s.column) }
        }
        // (`beacon.visible = approach > 0.01` with its opacity `0.8 * approach`; it bobs and turns)
        if s.beacon > 0.8 * 0.01 { p["beacon"] = Placed(matrix: at(s.x, s.beaconY, s.z) * rotationY(s.beaconTurn), opacity: s.beacon) }
        // (the stand-in rider and its halo, in the band's paint)
        if s.standIn { p["halo"] = Placed(matrix: at(s.riderX, s.riderY + style.rider.haloLift, s.riderZ), opacity: s.band) }
        pieces = p
        standIn = s.standIn ? at(s.riderX, s.riderY, s.riderZ) * rotationY(s.riderTurn) : nil
        // (fare-arrows.mjs: `pose.rotation.set(pitch, -heading, roll, 'YXZ')`, `pose.scale.setScalar(scale)`)
        chevrons = mark.chevrons.map { c in
            at(c.x, c.y, c.z) * rotationY(-c.heading) * rotationX(c.pitch) * rotationZ(c.roll) * scaled(c.scale, c.scale, c.scale)
        }
    }
}

/// The rider the web game seats beside the driver (waterfront/occupants: shown only while the
/// passenger is 'boarded', in the body their id wears): which of the scene's seated bodies
/// (SceneManifest.Rider.bodies) shows after a tick, or nil.
public enum SeatedRider {
    public static func body(_ frame: DriveFrame, byLook: [Int]) -> Int? {
        guard frame.riderState == .boarded, let look = frame.riderLook, byLook.indices.contains(look), byLook[look] >= 0 else { return nil }
        return byLook[look]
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
    /// The park ride's arrow, its words and bearing (FareText.park); nil on any other fare.
    public var park: FareText.ParkArrow?
    /// The button gives the ride in hand up (the others ask for one).
    public var cancels: Bool { button == FareText.cancel }

    public init(_ text: FareText) {
        arrow = text.arrow; direction = text.direction; street = text.street
        note = text.note == FareText.ridingAlong ? nil : text.note
        meter = text.meter; shift = text.shift; button = text.button; buttonActs = text.buttonActs; prompt = text.prompt
        park = text.park
    }

    /// How a shift ended, for the end card: the wallet's words and this shift's own rides and money.
    public struct Summary: Equatable {
        /// "Shift total" or "In the hole", and "$104.62" (the wallet over every shift kept).
        public var label: String
        public var total: String
        /// This shift's rides paid and their cents.
        public var rides: Int
        public var cents: Int
        /// The game's fare run's end card (its five fares or five minutes, or as far as it went when
        /// the drive ended first); nil when no fare was offered.
        public var run: FareRunCard?

        public init(label: String, total: String, rides: Int, cents: Int, run: FareRunCard? = nil) {
            self.label = label; self.total = total; self.rides = rides; self.cents = cents; self.run = run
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
