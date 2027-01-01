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

/// How the web game marks a fare's stop (waterfront/markers.js), as the drive core has it
/// (FARE_MARK): the colours of a pickup and a drop, a ring on the ground between `band` radii over
/// a pool of light, a low curtain of light rising round the band, one soft beam that reads from
/// blocks away, a turning octahedron beacon over the stop, and the stand-in rider the game shows at
/// a pickup on empty pavements. The pool's, the curtain's and the beam's light are the game's
/// shaders, whose pictures the scene's pieces carry (export-scene.mjs exportFareMarks).
public struct FareMarkStyle: Decodable, Equatable {
    /// The pool of light: the disc's radius, and its shader's numbers. Its picture holds `pool +
    /// band` over `peak`, so the disc shows at `opacity * gain * peak` (never past 1).
    public struct Pool: Decodable, Equatable {
        public var radius: Double
        public var edge: Double
        public var gain: Double
        public var peak: Double
    }
    /// The curtain: its open cylinder's radius, height and lift off the ground, and its shimmer.
    public struct Curtain: Decodable, Equatable {
        public var radius: Double
        public var height: Double
        public var lift: Double
        public var waves: Double
        public var rate: Double
    }
    /// The beam: its height, its width's half (the game's column's radius), and its opacity at full
    /// strength (FareMark.Stop.column scales it).
    public struct Beam: Decodable, Equatable {
        public var height: Double
        public var radius: Double
        public var strength: Double
    }
    public struct Beacon: Decodable, Equatable {
        public var radius: Double
        /// Its height over the ground, how far it bobs and how fast (rad/s), and how fast it turns (rad/s).
        public var lift: Double
        public var bob: Double
        public var bobRate: Double
        public var turn: Double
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
    public var pool: Pool
    public var curtain: Curtain
    public var beam: Beam
    public var beacon: Beacon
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
    /// "↑", "↗", "→", … (the map card's sign toward the stop, goal-arrow.mjs mapArrow) or "●"
    /// (stop here); nil with none.
    public var arrow: String?
    /// "Next: The Embarcadero" (the street ahead), "Pickup · 240 ft", "Drop-off · 0.4 mi", "Hold
    /// the brake", "Passenger boarding" (instruments.js: no turn by turn since the one arrow).
    public var direction: String?
    /// The street the cab is on, large (instruments.js: street-map.js streets' `here`), or the
    /// place it is at.
    public var street: String?
    /// "Stop beside the rider", "Pull over to let your passenger out", "Green in 5 s", "No rider
    /// here", the receipt's line while the fare was not paid in full, …
    public var note: String?
    public var meter: Meter?
    public var shift: Shift
    /// The fare button's words ("Find a fare", "Pick up rider", "Let rider out", "Cancel pickup",
    /// "Passenger exiting"); nil while the assisted driver has the wheel and no ride (it asks for its own).
    public var button: String?
    /// "Wait for your rider", while the cab stands for them.
    public var prompt: String?
    /// The arrow to the goal (sticky/index.js hud, goal-arrow.mjs: one constant arrow in a straight
    /// line, no road shown): "Drop-off · 0.4 mi", or on the park ride "Marina Blvd pickup · 400 ft"
    /// and "Fort Point · Golden Gate Bridge · 1.2 mi"; the goal's bearing (rad, + to the right of
    /// the cab's heading) and its distance; the arrow itself hidden within 8 m. nil on a pickup of
    /// any other fare and while the assisted driver has the wheel.
    public struct GoalArrow: Decodable, Equatable {
        public var words: String
        public var bearing: Double
        public var metres: Double
        public var hidden: Bool
    }
    public var goal: GoalArrow?
    /// The calm ride's card (sticky/pickup-card.mjs pickupCard, issue 911), from the opening race's
    /// line to Fort Point: who waits and where ("Your passenger", "Passenger at Crissy Field"), how
    /// far and where they go ("420 m · to Fort Point · the Presidio"), and the stop control in the
    /// words of the hands on the wheel ("LT to stop in the green circle", "Pinch Brake to stop in
    /// the green circle"; the gold circle near the drop). `pickup`: the leg, on the way to the rider
    /// (the game hides the trip meter then). nil on any other fare and while the assisted driver has
    /// the wheel.
    public struct PickupCard: Decodable, Equatable {
        public var kicker: String
        public var title: String
        public var line: String
        public var how: String
        public var pickup: Bool
    }
    public var card: PickupCard?

    /// The button does something: it asks for a ride or gives the one in hand up ("Passenger
    /// exiting" only says why it does nothing).
    public var buttonActs: Bool { button != nil && button != FareText.exiting }
    /// The game's words while the rider gets out (instruments.js), when the button does nothing.
    public static let exiting = "Passenger exiting"
    /// The game's words for the button that gives the ride in hand up while the assisted driver
    /// has the wheel (instruments.js).
    public static let cancel = "Cancel fare"
    /// The game's words for it with the player's own hands on the wheel: the rider aboard, or on
    /// the way to them (main.js letRiderOut; instruments.js).
    public static let letOut = "Let rider out"
    public static let cancelPickup = "Cancel pickup"
    /// The game's line while its Ride Along driver has no ride (instruments.js). Steering takes the
    /// wheel back from it in the web game; the app's assisted driver keeps the wheel whatever the
    /// player does, so the app's dashboard leaves the line out (FareHUD).
    public static let ridingAlong = "Riding along · steer to take over"
}

/// A fare's stop as the game marks it after a tick (fare-session.mjs marks: a MARK_STOP row), in
/// the game's metres.
public struct FareMark: Equatable {
    public struct Stop: Equatable {
        /// true: the rider's pickup (FareMarkStyle.pickup's colour); false: the drop.
        public var pickup: Bool
        /// On the ground at the stop.
        public var x: Double
        public var y: Double
        public var z: Double
        /// Opacities as markers.js sets them: the ring (pulsing), the pool's and the curtain's
        /// shaders' `opacity`, the beacon.
        public var band: Double
        public var disc: Double
        public var curtain: Double
        /// The curtain's turn about the vertical (three.js `rotation.y`) that puts its shimmer where
        /// the game's shader has it now.
        public var curtainTurn: Double
        public var beacon: Double
        /// The beacon's height (bobbing) and its turn about the vertical (rad).
        public var beaconY: Double
        public var beaconTurn: Double
        /// The beam's share of its full opacity (it fades in from 12 m off, whole from 40 m) and
        /// its width's scale (1 near, up to 5 far, so it reads from blocks away).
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
    public var stop: Stop

    /// The fields of a stop's row (MARK_STOP; FareTests checks them).
    public static let stopFields = ["kind", "x", "y", "z", "band", "disc", "curtain", "curtainTurn", "beacon", "beaconY", "beaconTurn", "column", "columnWidth",
                                    "rider", "riderX", "riderY", "riderZ", "riderTurn"]

    /// The mark from the core's packed numbers; nil with no stop to make for (or numbers that do
    /// not make up the row).
    public static func parse(_ v: [Double]) -> FareMark? {
        guard v.count == stopFields.count else { return nil }
        let stop = Stop(pickup: v[0].rounded() == 1, x: v[1], y: v[2], z: v[3], band: v[4], disc: v[5], curtain: v[6], curtainTurn: v[7],
                        beacon: v[8], beaconY: v[9], beaconTurn: v[10], column: v[11], columnWidth: v[12],
                        standIn: v[13].rounded() == 1, riderX: v[14], riderY: v[15], riderZ: v[16], riderTurn: v[17])
        return FareMark(stop: stop)
    }
}

/// A fare's mark posed as the web game's markers.js poses it after a tick (its show(): each
/// piece's place, turn and scale in the drive's metres, and how strongly it shows), for the pieces
/// of the scene's fare-marks.fcm (SceneManifest.Fare: each piece's shape with its own first turn
/// already in it). A piece markers.js hides is left out. FareTests holds every matrix and opacity to
/// where markers.js itself, run in Node beside the same drive, puts each piece. The opacities are
/// what each piece's picture is drawn at: the pool's picture holds its shader's light over its
/// peak, so the disc's opacity is the shader's `opacity * gain` times that peak.
public struct FareMarkPose {
    public struct Placed {
        public var matrix: simd_float4x4
        public var opacity: Double
    }
    /// "pickup" or "drop": which of the file's pieces to draw (each `<piece>-<kind>`).
    public var kind: String
    /// By the file's piece names (band, disc, curtain, beam, beacon, halo), those that show.
    public var pieces: [String: Placed]
    /// The stand-in rider (the file's `rider`), while it shows.
    public var standIn: simd_float4x4?

    public static let pieceNames = ["band", "disc", "curtain", "beam", "beacon", "halo"]

    /// `eye`: where the eye is in the game's metres, which the beam turns to about its foot (nil:
    /// unturned, facing +z, as markers.js places its column).
    public init(_ mark: FareMark, style: FareMarkStyle, eye: SIMD3<Double>? = nil) {
        let s = mark.stop
        kind = s.pickup ? "pickup" : "drop"
        func at(_ x: Double, _ y: Double, _ z: Double) -> simd_float4x4 { translation(x, y, z) }
        func scaled(_ x: Double, _ y: Double, _ z: Double) -> simd_float4x4 { simd_float4x4(diagonal: SIMD4<Float>(Float(x), Float(y), Float(z), 1)) }
        var p: [String: Placed] = [:]
        // (markers.js: `ring.position.set(x, y + 0.224, z)`, `disc.position.set(x, y + 0.22, z)`, the band's opacity the paint's)
        p["band"] = Placed(matrix: at(s.x, s.y + style.bandLift, s.z), opacity: s.band)
        p["disc"] = Placed(matrix: at(s.x, s.y + style.discLift, s.z), opacity: min(1, s.disc * style.pool.gain * style.pool.peak))
        // (`curtain.position.set(x, y + 0.2, z)`, turned as its shimmer is)
        p["curtain"] = Placed(matrix: at(s.x, s.y + style.curtain.lift, s.z) * rotationY(s.curtainTurn), opacity: s.curtain)
        // (`column.visible = far > 0.01`, `column.scale.set(w, 1, w)`, its opacity `0.95 * far`; the strip turned to the eye)
        if s.column > 0.01 {
            var yaw = 0.0
            if let eye {
                let dx = eye.x - s.x, dz = eye.z - s.z
                if dx * dx + dz * dz > 1e-12 { yaw = atan2(dx, dz) }
            }
            p["beam"] = Placed(matrix: at(s.x, s.y, s.z) * rotationY(yaw) * scaled(s.columnWidth, 1, s.columnWidth), opacity: style.beam.strength * s.column)
        }
        // (`beacon.visible = approach > 0.01` with its opacity `0.8 * approach`; it bobs and turns)
        if s.beacon > 0.8 * 0.01 { p["beacon"] = Placed(matrix: at(s.x, s.beaconY, s.z) * rotationY(s.beaconTurn), opacity: s.beacon) }
        // (the stand-in rider and its halo, in the band's paint)
        if s.standIn { p["halo"] = Placed(matrix: at(s.riderX, s.riderY + style.rider.haloLift, s.riderZ), opacity: s.band) }
        pieces = p
        standIn = s.standIn ? at(s.riderX, s.riderY, s.riderZ) * rotationY(s.riderTurn) : nil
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
    /// The arrow to the goal, its words and bearing (FareText.goal).
    public var goal: FareText.GoalArrow?
    /// The calm ride's card (FareText.card). While it shows the arrow keeps its turn and drops its
    /// words (the card says where: `body.calm-ride #sticky-arrow span{display:none}`), and on the way
    /// to the rider the trip meter is not shown (`body.calm-pickup #trip-meter{display:none}`).
    public var card: FareText.PickupCard?
    /// The trip meter as shown: none on the way to the calm ride's rider.
    public var shownMeter: FareText.Meter? { card?.pickup == true ? nil : meter }
    /// The button gives the ride in hand up (the others ask for one).
    public var cancels: Bool { button == FareText.cancel || button == FareText.letOut || button == FareText.cancelPickup }

    public init(_ text: FareText) {
        arrow = text.arrow; direction = text.direction; street = text.street
        note = text.note == FareText.ridingAlong ? nil : text.note
        meter = text.meter; shift = text.shift; button = text.button; buttonActs = text.buttonActs; prompt = text.prompt
        goal = text.goal
        card = text.card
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
