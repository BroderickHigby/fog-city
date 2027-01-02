import Foundation
import simd

/// Fields of a packed frame, in the order of FRAME_FIELDS in visionos/core/drive-core.mjs.
/// DriveCoreTests checks this list against the bundle, so a change there fails here first.
public enum FrameField: Int, CaseIterable {
    case tick, x, y, z, heading, pitch, roll, speed, lateral, yawRate, steer
    case grounded, hits, impactSpeed, bodyOffset, bodyPitch, bodyRoll
    case wheel0, wheel1, wheel2, wheel3
    case routeS, routeD, routeDist, best, finished, wrongWay, offer, rejoinIn, recoveries
    case toppled, hitSpeed, kerb, soft, tumble, throttle, steerInput
    case torque, humHz, humGain, tyreGain, tyreCutoff, toneCutoff
    // the opening race (visionos/core/race-session.mjs frame): zeros and -1 in a free drive
    case racePhase, goIn, chimes, raceClock, place, fieldSize, gapAhead, gapBehind
    case boost, pips, boostFiring, drifting, slip, gate, cellsReady, rewardCents, raceGrace
    // the race's waypoints: the next arrow gate ahead (-1: none) and whether the arrows show
    case nextArrow, arrowsOn
    // the floor sliding on a kerb: the web game's recorded underbody loop's gain (0: silent) and playback rate
    case scrapeGain, scrapeRate
    // among traffic, the assisted cab standing at a line (WAITS in drive-core.mjs: 1 a red light,
    // 2 a stop sign, 3 the cars ahead, 4 people crossing; 0 not waiting) and, at a light, the whole
    // seconds to its green
    case waiting, greenIn
    // a taxi shift (visionos/core/fare-session.mjs frame; zeros, and -1 for fareMetres, outside one):
    // the fare's phase (FarePhase), its whole seconds left (to the pickup's deadline, then the
    // drop's), its price now and its quote (cents), the way to its stop (m; -1 with none to make
    // for) and the stop's bearing from the cab's nose (rad, + right), what its rider is doing
    // (RiderState), the cab's door (0 shut ... 1 open; the open cab has none that moves), the
    // wallet (cents and rides paid) and someone hailing (1 in sight, 2 near enough to pull over for)
    case farePhase, fareLeft, farePrice, fareQuote, fareMetres, fareBearing, rider, door, shiftCents, shiftRides, hail
    // the fare's rider's place in DriveCore.peopleInfo().looks (-1: none, or people without figures)
    case riderLook
    // the cab gone into the bay (the web game's water-crash.mjs, as main.js step runs it): its phase
    // (WaterPhase), whether the cab is hidden (1; the game hides it in the burst and flashes it
    // after) and the crash's seconds
    case water, cabHidden, waterAge
    // the grind of the cab sliding along a wall, a car, a streetcar or a post (drive-core.mjs GRIND,
    // the game's synthesised scrape): the loop (1 + its place in SceneManifest.Audio.Grind.clips; 0
    // silent), its gain and playback rate against the loop as rendered, and where on the body it
    // slides (metres ahead of the cab's centre and to its right)
    case grindClip, grindGain, grindRate, grindAhead, grindRight
    // the ghost race (race-session.mjs, the web game's waterfront/ghost; zeros with no ghost to race):
    // whether its car shows, where (its run's place a tick after this one), its heading, its pitch
    // (nose up on a climb), and how far its car is lifted as the fleet's cars are drawn (its tag is not)
    case ghostOn, ghostX, ghostY, ghostZ, ghostHeading, ghostPitch, ghostLift
    // the tyres' marks (visionos/core/tyre-marks.mjs, the game's tire-trails.js): moves on each tick
    // they change, so DriveCore.tyreMarks() is read only then
    case marks
    // the reset prompt (waterfront/reset-hint, as main.js steps it): why it shows (ResetHint.Reason,
    // 0: none), the seconds before the car is put back by itself (-1: none), whether it carries the tip
    case resetHint, resetCountdown, resetTip
    // the game's fare run in a taxi shift (visionos/core/fare-run.mjs: waterfront/sticky's five fares
    // or five minutes): FareRunState (0 none begun, 1 on, 2 over: its card is up)
    case run
    // the game's playground (visionos/core/playground.mjs, playground/index.js): where it is
    // (PlaygroundPhase), and a count that moves on each tick and key, so DriveCore.playgroundText()
    // is read only when it moves
    case playground, playgroundVersion
    // the soil the tyres lift from soft ground (visionos/core/tyre-marks.mjs, the game's soil-view.js):
    // moves on each tick it shows and once as it goes, so DriveCore.tyreSoil() is read only then
    case soil
    // the game's garage and shop (visionos/core/progress-session.mjs, progress/index.js): 1 while it is
    // open, and a count that moves whenever what it shows moves, so DriveCore.garageText() is read only then
    case garage, garageVersion
    // the game's free-roam flow card (visionos/core/flow-session.mjs, flow/view.js): its state (FlowCard.State in the
    // order 0 hidden, 1 live, 2 banked, 3 lost, 4 watch out), and a count that moves whenever the card moves, so
    // DriveCore.flowCard() is read only then
    case flow, flowVersion
    // the game's career (visionos/core/career-session.mjs, career/index.js and chip.js): the rank, and a count that moves
    // whenever the rank chip moves (the rank, the bar, a gain, a glow), so DriveCore.careerChip() is read only then; and the
    // game's short notes (visionos/core/loop-notes.mjs, hud-notes/): a count that moves each time another note comes up or
    // the card goes, so DriveCore.hudNote() is read only then
    case rank, careerVersion, noteVersion
    // the riders' requests (visionos/core/request-session.mjs, fare-requests/card.js): a count that moves whenever the
    // request card moves (it comes up, its value or state changes, it goes), so DriveCore.requestCard() is read only then
    case requestVersion
    // the big tipper (visionos/core/bigtip-session.mjs, big-tipper/card.js): a count that moves each time its card's step changes
    // ("Big tipper!", the amount, gone), so DriveCore.bigTipCard() is read only then; and which one thing of the HUD's left column
    // shows now (visionos/core/loops-hud.mjs, loops/hud.js and front.mjs: LoopsFront 0 none, 1 the note, 2 the rider's request,
    // 3 the big tipper's card, 4 the gigs' line)
    case bigtipVersion, loopsFront
    // the gigs' one line in the left column (visionos/core/gigs-session.mjs, gigs/tracker.js): moves when its words, count or
    // lights change, so DriveCore.gigsTracker() is read only then
    case gigsVersion

    public static var names: [String] { allCases.map { "\($0)" } }
}

/// Where the race is (RACE_PHASES in visionos/core/race-session.mjs; DriveCoreTests checks the numbers
/// against the bundle). `over`: the result has gone by and the car is the street's again.
public enum RacePhase: Int, CaseIterable {
    case none, countdown, racing, banner, result, over
}

/// What the assisted cab stands waiting for among traffic (WAITS in visionos/core/drive-core.mjs;
/// TrafficTests checks the numbers against the bundle): a red light, a stop sign, the cars ahead,
/// or people crossing the street in its way (the game's name for that wait is `crosswalk`; its
/// dashboard says nothing for it, and nor does this one).
public enum DriveWait: Int, CaseIterable {
    case signal = 1, stop, traffic, crosswalk
}

/// Where a taxi fare is (FARE_PHASES in visionos/core/fare-session.mjs; FareTests checks the numbers
/// against the bundle): none in hand, on the way to the rider, the rider aboard on the way to the
/// drop, set down (paid once the rider is out), or run out before the pickup.
public enum FarePhase: Int, CaseIterable {
    case none, pickup, drop, complete, expired
}

/// What a fare's rider is doing (RIDER_STATES in visionos/core/fare-session.mjs: the web game's
/// promenade passenger, waterfront/promenade/crowd.mjs; FareTests checks the numbers against the bundle).
public enum RiderState: Int, CaseIterable {
    case none, waiting, hailing, approaching, boarding, boarded, exiting, alighting, walkingOff, leaving, gone

    /// The game's own name for the state ("walking-off").
    public var name: String { self == .walkingOff ? "walking-off" : "\(self)" }
    /// The cab stands for its rider: they are coming to it, getting in, or getting out.
    public var holdsCab: Bool { self == .approaching || self == .boarding || self == .exiting }
}

/// The cab driven into the bay, as the web game has it (waterfront/water-crash.mjs; the numbers are
/// the frame's `water`): driving, the burst (the cab gone into the water: 1.05 s in which nothing
/// moves and the game counts no tick), and put back ashore, the cab flashing three times.
public enum WaterPhase: Int, CaseIterable {
    case none, burst, ashore
}

/// Fields of a packed render pose, in the order of POSE_FIELDS in visionos/core/drive-core.mjs.
public enum PoseField: Int, CaseIterable {
    case x, y, z, heading, pitch, roll, springOffset, springPitch, springRoll
    case steer, speed, grounded, wheel0, wheel1, wheel2, wheel3, tumble

    public static var names: [String] { allCases.map { "\($0)" } }
}

/// One sim tick's state (metres, m/s, radians; headings are compass bearings, clockwise from north = -z).
public struct DriveFrame: Equatable {
    public var values: [Double]
    public init(values: [Double]) {
        self.values = values.count >= FrameField.allCases.count ? values : values + Array(repeating: 0, count: FrameField.allCases.count - values.count)
    }
    public static let zero = DriveFrame(values: Array(repeating: 0, count: FrameField.allCases.count))
    public subscript(_ field: FrameField) -> Double { values[field.rawValue] }

    public var tick: Int { Int(self[.tick]) }
    public var speed: Double { self[.speed] }
    public var routeS: Double { self[.routeS] }
    public var finished: Bool { self[.finished] > 0.5 }
    public var wrongWay: Bool { self[.wrongWay] > 0.5 }
    public var kerb: Bool { self[.kerb] > 0.5 }
    public var tumble: Bool { self[.tumble] > 0.5 }
    /// 0 none, 1 off the course, 2 stuck (the race's help offer).
    public var offer: Int { Int(self[.offer]) }
    /// What the assisted cab stands for among traffic, or nil when it is not waiting.
    public var waiting: DriveWait? { DriveWait(rawValue: Int(self[.waiting].rounded())) }
    /// At a red light: the whole seconds until it turns green (0 when not at one).
    public var greenIn: Int { waiting == .signal ? max(0, Int(self[.greenIn].rounded())) : 0 }

    /// A taxi shift's fare as the tick left it (FarePhase.none outside a shift or between rides).
    public var farePhase: FarePhase { FarePhase(rawValue: Int(self[.farePhase].rounded())) ?? FarePhase.none }
    /// A ride in hand: on the way to its rider, or with them aboard.
    public var fareInHand: Bool { farePhase == .pickup || farePhase == .drop }
    /// What the fare's rider is doing (RiderState.none with no rider).
    public var riderState: RiderState { RiderState(rawValue: Int(self[.rider].rounded())) ?? RiderState.none }
    /// The fare's rider's place in DriveCore.peopleInfo().looks (nil with no rider, or people without figures).
    public var riderLook: Int? {
        let look = Int(self[.riderLook].rounded())
        return riderState == .none || look < 0 ? nil : look
    }
    /// The cab gone into the bay (WaterPhase.none while it drives).
    public var waterPhase: WaterPhase { WaterPhase(rawValue: Int(self[.water].rounded())) ?? WaterPhase.none }
    /// The game does not draw the cab: in the burst, and off in each of the three flashes after.
    public var cabHidden: Bool { self[.cabHidden] > 0.5 }
    /// Seconds since the cab met the water (0 while it drives).
    public var waterAge: Double { self[.waterAge] }
    /// Where the grind slides, in the cab's own frame (x right, y up, z back: the chassis entity's),
    /// at `height` over the road; nil while nothing grinds.
    public func grindPlace(height: Double = 0.5) -> SIMD3<Double>? {
        guard self[.grindClip] >= 1 else { return nil }
        return SIMD3(self[.grindRight], height, -self[.grindAhead])
    }
    /// The game's fare run round the shift: none begun, on (its panel shows), or over (its card is up).
    public var fareRun: FareRunState { FareRunState(rawValue: Int(self[.run].rounded())) ?? FareRunState.none }
    /// The game's playground: markers out, a card up, the 3, 2, 1, a run, its result.
    public var playground: PlaygroundPhase { PlaygroundPhase(rawValue: Int(self[.playground].rounded())) ?? .free }
    /// The wallet: cents earned (below 0 in the hole) and rides paid, over every shift the device kept.
    public var shiftCents: Int { Int(self[.shiftCents].rounded()) }
    public var shiftRides: Int { Int(self[.shiftRides].rounded()) }

    /// The ghost car of the player's best run, while it shows (in this frame: a tick ahead of the race's clock).
    public var ghost: GhostPose? {
        guard self[.ghostOn] > 0.5 else { return nil }
        return GhostPose(x: self[.ghostX], y: self[.ghostY], z: self[.ghostZ], heading: self[.ghostHeading], pitch: self[.ghostPitch], lift: self[.ghostLift])
    }

    public var racePhase: RacePhase { RacePhase(rawValue: Int(self[.racePhase])) ?? RacePhase.none }
    /// A race is on this drive (from its count to the end of its result).
    public var inRace: Bool { racePhase != RacePhase.none }
    /// The player's place (1 is first) of `fieldSize` cars; 0 in a free drive.
    public var place: Int { Int(self[.place]) }
    public var fieldSize: Int { Int(self[.fieldSize]) }
    /// Whole NOS bursts ready to fire.
    public var pips: Int { Int(self[.pips]) }
    public var boostFiring: Bool { self[.boostFiring] > 0.5 }
    public var drifting: Bool { self[.drifting] > 0.5 }
    public var slipstream: Bool { self[.slip] > 0.5 }
    /// The arrow gates and turn boards show (from the count to the line).
    public var arrowsOn: Bool { self[.arrowsOn] > 0.5 }
    /// The next arrow gate ahead (its index in RaceInfo.arrows.gates), or -1 when there is none.
    public var nextArrow: Int { Int(self[.nextArrow].rounded()) }
    /// A NOS cell is there to take (cell `index` of RaceInfo.cells; a taken cell comes back after a few seconds).
    public func cellReady(_ index: Int) -> Bool {
        guard index >= 0, index < 52 else { return false }
        return (UInt64(min(max(0, self[.cellsReady]), 4_503_599_627_370_495)) >> UInt64(index)) & 1 == 1
    }
}

/// The cab as the web game draws it between two ticks: the chassis at (x, y, z) turned YXZ by
/// (pitch, -heading, -roll), the sprung body raised by springOffset and turned by (springPitch, 0, springRoll).
public struct DrivePose: Equatable {
    public var values: [Double]
    public init(values: [Double]) {
        self.values = values.count >= PoseField.allCases.count ? values : values + Array(repeating: 0, count: PoseField.allCases.count - values.count)
    }
    public subscript(_ field: PoseField) -> Double { values[field.rawValue] }
    /// A car standing still at a place: on its wheels, its springs at rest (`pitch` and `roll`: the road's lie under it).
    public static func standing(x: Double, y: Double, z: Double, heading: Double, pitch: Double = 0, roll: Double = 0) -> DrivePose {
        var v = Array(repeating: 0.0, count: PoseField.allCases.count)
        v[PoseField.x.rawValue] = x; v[PoseField.y.rawValue] = y; v[PoseField.z.rawValue] = z
        v[PoseField.heading.rawValue] = heading; v[PoseField.grounded.rawValue] = 1
        v[PoseField.pitch.rawValue] = pitch; v[PoseField.roll.rawValue] = roll
        return DrivePose(values: v)
    }

    /// Which car's pose is mixed between two ticks: the web game mixes the cab's whole pose, and of a
    /// rival's only where it is, the way it points and its speed.
    public enum Mix {
        case cab, rival
    }

    /// The pose a share `t` (0...1) of the way from one tick's to the next, as the web game draws
    /// between its ticks. The cab (waterfront/driving-pose.mjs drivingPose): a straight mix, the
    /// heading and the sprung body's angles turning the short way round, and on the ground and
    /// rolled over the later tick's. A rival (waterfront/race/rival-driver.mjs daxPoseAt): x, y, z,
    /// the heading and the speed mixed, the rest the later tick's. The display draws with it when
    /// the game ticks on a thread of its own (DriveRunner).
    public static func between(_ a: DrivePose, _ b: DrivePose, _ t: Double, mix: Mix = .cab) -> DrivePose {
        if t >= 1 { return b }
        let t = max(t, 0)
        var v = b.values
        for field in PoseField.allCases {
            let i = field.rawValue
            switch field {
            case .grounded, .tumble:
                break
            case .heading:
                let turn = b.values[i] - a.values[i]
                v[i] = a.values[i] + atan2(sin(turn), cos(turn)) * t
            case .x, .y, .z, .speed:
                v[i] = a.values[i] + (b.values[i] - a.values[i]) * t
            case .springPitch, .springRoll:
                guard mix == .cab else { break }
                let turn = b.values[i] - a.values[i]
                v[i] = a.values[i] + atan2(sin(turn), cos(turn)) * t
            default:
                guard mix == .cab else { break }
                v[i] = a.values[i] + (b.values[i] - a.values[i]) * t
            }
        }
        return DrivePose(values: v)
    }
}

/// One recorded clip of a "sound" event (the web game's kerb-sounds.mjs and crash-sounds.mjs plans):
/// the clip's id (SceneManifest.audio.contact has its file), the gain the listener hears it at
/// (0...1, before any master level), its playback rate, and the seconds it starts after the event.
public struct SoundLayer: Decodable, Equatable {
    public var clip: String
    public var gain: Double
    public var rate: Double
    public var delay: Double

    public init(clip: String, gain: Double, rate: Double, delay: Double) {
        self.clip = clip; self.gain = gain; self.rate = rate; self.delay = delay
    }
}

/// How the app plays a "sound" event's clips: the numbers a playback controller takes, and where the
/// sound is. No rule of the game is here: the clips, gains, rates and delays are the drive core's.
public enum ContactSound {
    /// The recorded loop the floor plays while it slides on a kerb (FrameField.scrapeGain, .scrapeRate).
    public static let scrapeClip = "underbody-scrape"
    /// Quieter than this is silence.
    public static let floorDecibels = -80.0

    /// A gain (1: the recording as it is) in decibels, never under `floorDecibels` nor over 0.
    public static func decibels(_ gain: Double) -> Double {
        guard gain.isFinite, gain > 0 else { return floorDecibels }
        return min(0, max(floorDecibels, 20 * log10(gain)))
    }

    /// A playback rate a controller takes (0.25...4; 1 when the number is unusable).
    public static func speed(_ rate: Double) -> Double {
        guard rate.isFinite, rate > 0 else { return 1 }
        return min(4, max(0.25, rate))
    }

    /// Where a "sound" event is heard, in the game's metres: the point the core names, at the height
    /// of what struck there above the road under the car (`carY`): a tyre at the kerb's edge, the body
    /// landing on its springs, else a bumper or a panel. Nil for an event without a place.
    public static func place(of event: DriveEvent, carY: Double) -> SIMD3<Double>? {
        guard let x = event.x, let z = event.z, x.isFinite, z.isFinite else { return nil }
        let up: Double
        switch event.kind ?? "" {
        case "curb": up = 0.15
        case "landing": up = 0.3
        default: up = 0.5
        }
        return SIMD3(x, carY + up, z)
    }
}

/// Something that happened during a tick (visionos/core/drive-core.mjs and race-session.mjs events).
/// The drive: hit, land, topple (a prop or a lamp post going over), knock (a bin, bench or rack sent
/// sliding: where it is now), recover, and sound (what the cab struck, for the ear: kind wall, post,
/// vehicle, streetcar, cone, curb (sub climb or drop), landing or splash, its level and gain 0...1,
/// its pan inside the cab, whether it is behind the driver, where it is, and the recorded clips to
/// start: the sound bank's own for a cone, a splash and a hard landing), parkedView (which kerb-parked cars are drawn now,
/// and how finely) and parked (a parked car the cab shoved: where it is now; ParkedView reads both),
/// kerbView (the neighbourhood's kerb cars stand at their kerbs again, with or without those on the
/// race's course) and kerb (one of them the cab shoved: where it is now; KerbView reads both),
/// kerbWhole (which of them are drawn whole now; KerbWholeView reads it), curbView (the chunks of
/// the side streets' kerbs put up and taken down, by code; SideCurbView reads it), water (the cab
/// driven into the bay: where it met the water; a "sound" of kind splash comes with it, and a
/// "recover" with `water` once the burst is over).
/// The race: count (n of 3, its label and chime pitch), go,
/// launch (kind bonus or wheelspin), boost, boost-empty, drift (level, kick), cell (cell, kind, units),
/// near-miss, slipstream, rival-boost, rival-hit (key, speed, spun), lead (leader), caption (who, text, seconds),
/// finish (place, of, seconds, cents, how, first, banner, title, clock), race-result, race-end.
public struct DriveEvent: Decodable, Equatable {
    public var type: String
    public var speed: Double?
    public var x: Double?
    public var z: Double?
    public var heading: Double?
    public var s: Double?
    public var id: String?
    public var kind: String?
    public var nx: Double?
    public var nz: Double?
    public var wall: Bool?
    public var n: Int?
    public var of: Int?
    public var label: String?
    public var hz: Double?
    public var who: String?
    public var text: String?
    public var seconds: Double?
    public var place: Int?
    public var cents: Double?
    public var how: String?
    public var first: String?
    public var banner: String?
    public var title: String?
    public var clock: String?
    public var cell: Int?
    public var units: Double?
    public var level: Double?
    public var kick: Double?
    public var key: String?
    /// A "garage" event (core/progress-session.mjs): what happened (open, close, horn, bought, chose,
    /// story, fares, race); a horn's or a bought thing's id is in `id`.
    public var what: String?
    public var spun: Bool?
    public var leader: String?
    /// The line the game shows beside the NOS meter for this event ("NOS +25", "Near miss +5", "Launch +25").
    public var note: String?
    /// A "sound" event: a kerb strike's "climb" or "drop".
    public var sub: String?
    /// A "sound" event: how loud the listener hears it (the level after distance and repeats), 0...1.
    public var gain: Double?
    /// A "sound" event: its pan inside the cab, -1 (left) ... 1 (right).
    public var pan: Double?
    public var behind: Bool?
    /// A "sound" event: the recorded clips to start.
    public var layers: [SoundLayer]?
    /// A "recover" event: the cab put back ashore after it went into the bay (a "water" event is
    /// the cab meeting the water: x, y, z where, and its heading).
    public var water: Bool?
    /// A "knock" event (a bin, bench or rack the cab sent sliding; one a tick while it moves, the
    /// last with `rest`): where its base is drawn in the game's metres (x, y, z: waterfront/knockables/
    /// pose.js knockedMatrix, the base about the body's centre of mass), its turn `q` (x, y, z, w) past
    /// the turn its drawing already stands at, and whether it has come to rest. A "cone" event's `tilt`
    /// is how far it has tipped, radians, about the level axis (nx, nz). A "spill" event is a piece
    /// of the trash a struck litter bin spilled (SpillPieces): its number in `index`, its `kind`, and
    /// x, y, z, q and rest as a "knock" event's; or, with `hide`, the numbers of pieces cleared away.
    public var y: Double?
    public var tilt: Double?
    public var q: [Double]?
    public var rest: Bool?
    /// A "parked" event (a kerb-parked car the cab shoved; one a tick while it moves, the last with
    /// `rest`): the car's place in DriveCore.parked().cars, and with x, y, z and heading how its
    /// chassis lies, as DrivePose's pitch and roll.
    public var index: Int?
    public var pitch: Double?
    public var roll: Double?
    /// A "parkedView" event (the parked cars drawn changed): `show` is pairs of a car's place in
    /// DriveCore.parked().cars and its distance tier (0 near, 1 middle, 2 far), for cars that come
    /// into view or change tier; `hide` the cars that leave it. With `reset` (a new drive) every
    /// car not in `show` is hidden, and every car stands at its kerb again.
    public var reset: Bool?
    public var show: [Int]?
    public var hide: [Int]?
    /// A "kerbView" event (a new drive, or the opening race at its grid): whether the neighbourhood's
    /// kerb cars on the race's course stand (true) or are kept off its street (false). Every kerb
    /// car is at its kerb again. A "kerb" event is one of those cars shoved by the cab (one a tick
    /// while it moves, then one with `rest`): `id` names it as DriveCore.kerbCars() does, and x, y,
    /// z, heading, pitch and roll are how its chassis lies, as a "parked" event's. A "kerbWhole"
    /// event (the kerb cars nearest the cab, which the game draws from its fleet's own models):
    /// `show` and `hide` are cars by their place in DriveCore.kerbCars().cars; with `reset` no car
    /// is whole but those in `show`.
    public var course: Bool?
    /// A "fare" event (a taxi shift, visionos/core/fare-session.mjs): `phase` booked (with the ride's
    /// stops, quote, deadline and length; `manual` when the player asked for it, `hailed` when its
    /// rider hailed from the pavement), aboard (with the seconds `left` to the drop), arrived (whether
    /// the time ran out on the way: `depleted`), paid (the receipt: `amount` of `quote` cents, the
    /// `metres` ridden, the `seconds` it took and how many it ran `overdue`, the `damageCents` and the
    /// last `fault` charged, and the wallet after it: `shiftCents`, `rides`) or cancelled; `trip` names
    /// the ride. A "door" event is the cab's door (`event` unlatch or shut). A "store" event is a
    /// record for the device to keep (`key`, `text`).
    public var phase: String?
    public var trip: String?
    public var manual: Bool?
    public var hailed: Bool?
    public var pickup: FareStop?
    public var drop: FareStop?
    public var quoteCents: Double?
    public var allowance: Double?
    public var metres: Double?
    public var left: Double?
    public var depleted: Bool?
    public var amount: Double?
    public var quote: Double?
    public var overdue: Double?
    public var damageCents: Double?
    public var fault: String?
    public var shiftCents: Double?
    public var rides: Int?
    public var event: String?
    /// A "footstep" event (a walker's shoe, as the game's footsteps.mjs plays it): the recording
    /// (SceneManifest.Audio.Footsteps), the rate it plays at (the walker's pitch), the lowpass it is
    /// heard through (Hz; the scene's clips have it), and the walker's id; with x, y, z their feet
    /// and gain how loud, 0...1.
    public var clip: String?
    public var rate: Double?
    public var cutoff: Double?
    public var person: Int?
    /// A "rumble" event (a controller's pulse as the game's gamepad-feedback.mjs asks it, while a
    /// controller drives): milliseconds, and the strengths of the heavy and the light motor, 0...1.
    public var duration: Double?
    public var strongMagnitude: Double?
    public var weakMagnitude: Double?
    /// A "run" event (the game's fare run round a shift, visionos/core/fare-run.mjs, and its lively
    /// show): its `cue`. begin (the first rider asked for started the run), ask (a rider asked for:
    /// `found` whether one was booked), offer (the next rider offered just ahead after a pay, `found`),
    /// move (a combo move, `move`: drift, near, jump, crash, scare or stop), pay (sticky/fare-run.mjs
    /// payFor for `trip`: the meter's `fare`, the `multiplier`, the `extra` the tips, the combo and
    /// the rides in a row add to the wallet, the `total`, whether it was `late`, the rider's `mood`
    /// and parting `line`), stop (the rider let out: the shift ends with no card), card (the run
    /// over with the cab standing: its `line`, `title`, `best` and `fares` words, the `cents` and
    /// `count` of fares it took, its `seconds`, `isBest`), note (over while driving: the note at
    /// the top, `title` and `line`) and card-gone. The
    /// show's cues: hail, run, hop-in, caption (`who`, `text`, `seconds`), flourish, hop-out, tip
    /// (`cents` of tip, the pay's `total`), sound (`id` "cash": the game plays nothing for it),
    /// rating (`stars`, `word`, `text`), parting (`who`, `text`), next and end.
    public var cue: String?
    public var found: Bool?
    public var move: String?
    public var fare: Double?
    public var multiplier: Int?
    public var extra: Double?
    public var total: Double?
    public var late: Bool?
    public var mood: String?
    public var line: String?
    public var best: String?
    public var fares: String?
    public var count: Int?
    public var isBest: Bool?
    public var stars: Int?
    public var word: String?
    /// "park": the opening run's note (drive-core.mjs noteFinish and showFinish, as the game's
    /// sticky shows it: after a finish at its line, once the place has had the screen; at once for
    /// a race left before it): the kicker `name` over it ("" after the line, the course's name over
    /// "Race unfinished"), `title` ("You earned $1,000"), `line` ("1st of 4 · 1:54.7"),
    /// `instruction` ("Brake · Marina Blvd pickup" when `booked`: the ride to Fort Point, asked
    /// for with the loop fare), for `seconds`. "leave": the core left the opening run at its end
    /// (sticky/index.js leaveRace). A "fare" event's `park`: the ride booked is the Fort Point ride.
    public var instruction: String?
    public var booked: Bool?
    public var park: Bool?
    public var name: String?
    /// A stake race's "finish" (a pick from the course list): `won` (the player crossed before Dax),
    /// `stakeCents` (+ or - the $1,000 on Dax) and `purseCents` (the purse by place). A "forfeit"
    /// event: `lost` stake races left after Go (on the next launch, or now), `cents` their stakes.
    public var won: Bool?
    public var stakeCents: Double?
    public var purseCents: Double?
    public var lost: Int?
    /// A "bump" event (core/bump-meter.mjs answer: the player's cab bumped a car with a rider
    /// aboard): the ride's `bumps` so far, whether the rider is `wild` about it, the tip's `change`
    /// (cents) and what is left of it (`tip`), the number that flies up from the box (`fly`, `up`),
    /// the rider's `face`, the game's voice `rider` and their `shout` (the words, not recorded yet),
    /// and the short answer's `score` that stands for them (bumps/sounds.mjs), played `after` s later
    /// at `gain`.
    public var bumps: Int?
    public var wild: Bool?
    public var change: Double?
    public var tip: Double?
    public var fly: String?
    public var up: Bool?
    public var face: String?
    public var rider: String?
    public var shout: String?
    public var score: String?
    public var after: Double?
    /// A "finish-show" event (the end of a race as finish/index.js shows it): the place as a number and its
    /// suffix, its colour, the confetti's colours and how many pieces fly, "top" or "home", and what it
    /// paid ("+$1,000" or ""); `place`, `score` (the crowd's cue) and `seconds` as above. See FinishShow.
    public var number: String?
    public var suffix: String?
    public var color: String?
    public var colors: [String]?
    public var pieces: Int?
    public var rank: String?
    public var pay: String?
    /// The getaway after the opening race (core/getaway.mjs, see Getaway.swift). "race-end": the list after the race opened (`go`
    /// "list", its `key`), or a row of it or the run card asks the app to start something (`go` "again": the opening race once more;
    /// "race": the course `id`). "mission-card": the start card (`id`, `name`, `goal`, `color`, `icon`); "mission-go" ("Drive!", its
    /// `word`); "mission-flash" (`text` in the middle for `seconds` in `color`, `end` for how it ended); "mission-over" (`won`,
    /// `title`, `stars`, `cents`, `lines`); "mission-pay" (`cents`, `text`); "mission-clear" (`why`). "run-card": the loop's card is up
    /// (DriveCore.runCard()), or with `clear` gone. "street-sound": a chase cue `id` at `level`, `after` s; "voice-line": the `voice`
    /// says `text` (a recorded line), `after` s.
    public var go: String?
    public var voice: String?
    public var goal: String?
    public var icon: String?
    public var why: String?
    public var lines: [String]?
    public var clear: Bool?
    public var end: Bool?

    public init(type: String) { self.type = type }

    enum CodingKeys: String, CodingKey {
        case type, speed, x, z, heading, s, id, kind, nx, nz, wall, n, of, label, hz, who, text, seconds, place, cents, how, first, banner, title, clock, cell, units, level, kick, key, spun, leader, note
        case sub, gain, pan, behind, layers
        case y, tilt, q, rest
        case index, pitch, roll, reset, show, hide
        case course
        case phase, trip, manual, hailed, pickup, drop, quoteCents, allowance, metres, left, depleted
        case amount, quote, overdue, damageCents, fault, shiftCents, rides, event
        case clip, rate, cutoff, person
        case water
        case duration, strongMagnitude, weakMagnitude
        case cue, found, move, fare, multiplier, extra, total, late, mood, line, best, fares, count, isBest, stars, word
        case instruction, booked, park, name
        case won, stakeCents, purseCents, lost
        case what
        case bumps, wild, change, tip, fly, up, face, rider, shout, score, after
        case number, suffix, color, colors, pieces, rank, pay
        case go, voice, goal, icon, why, lines, clear, end
    }

    /// Lenient: a field of another type than expected reads as absent, so one odd event never loses a tick's events.
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        type = try c.decode(String.self, forKey: .type)
        func number(_ k: CodingKeys) -> Double? { try? c.decodeIfPresent(Double.self, forKey: k) }
        func whole(_ k: CodingKeys) -> Int? { number(k).flatMap { $0.isFinite ? Int($0.rounded()) : nil } }
        func string(_ k: CodingKeys) -> String? { try? c.decodeIfPresent(String.self, forKey: k) }
        func flag(_ k: CodingKeys) -> Bool? { try? c.decodeIfPresent(Bool.self, forKey: k) }
        speed = number(.speed); x = number(.x); z = number(.z); heading = number(.heading); s = number(.s)
        id = string(.id); kind = string(.kind); nx = number(.nx); nz = number(.nz); wall = flag(.wall)
        n = whole(.n); of = whole(.of); label = string(.label); hz = number(.hz)
        who = string(.who); text = string(.text); seconds = number(.seconds)
        place = whole(.place); cents = number(.cents); how = string(.how); first = string(.first)
        banner = string(.banner); title = string(.title); clock = string(.clock)
        cell = whole(.cell); units = number(.units); level = number(.level); kick = number(.kick)
        key = string(.key); spun = flag(.spun); leader = string(.leader); note = string(.note)
        sub = string(.sub); gain = number(.gain); pan = number(.pan); behind = flag(.behind)
        layers = try? c.decodeIfPresent([SoundLayer].self, forKey: .layers)
        y = number(.y); tilt = number(.tilt); rest = flag(.rest)
        q = (try? c.decodeIfPresent([Double].self, forKey: .q)).flatMap { $0.count == 4 && $0.allSatisfy(\.isFinite) ? $0 : nil }
        index = whole(.index); pitch = number(.pitch); roll = number(.roll); reset = flag(.reset)
        show = try? c.decodeIfPresent([Int].self, forKey: .show)
        hide = try? c.decodeIfPresent([Int].self, forKey: .hide)
        course = flag(.course)
        phase = string(.phase); trip = string(.trip); manual = flag(.manual); hailed = flag(.hailed)
        pickup = try? c.decodeIfPresent(FareStop.self, forKey: .pickup)
        drop = try? c.decodeIfPresent(FareStop.self, forKey: .drop)
        quoteCents = number(.quoteCents); allowance = number(.allowance); metres = number(.metres)
        left = number(.left); depleted = flag(.depleted)
        amount = number(.amount); quote = number(.quote); overdue = number(.overdue); damageCents = number(.damageCents)
        fault = string(.fault); shiftCents = number(.shiftCents); rides = whole(.rides); event = string(.event)
        clip = string(.clip); rate = number(.rate); cutoff = number(.cutoff); person = whole(.person)
        water = flag(.water)
        duration = number(.duration); strongMagnitude = number(.strongMagnitude); weakMagnitude = number(.weakMagnitude)
        cue = string(.cue); found = flag(.found); move = string(.move); fare = number(.fare); multiplier = whole(.multiplier)
        extra = number(.extra); total = number(.total); late = flag(.late); mood = string(.mood); line = string(.line)
        best = string(.best); fares = string(.fares); count = whole(.count); isBest = flag(.isBest)
        stars = whole(.stars); word = string(.word)
        instruction = string(.instruction); booked = flag(.booked); park = flag(.park); name = string(.name)
        won = flag(.won); stakeCents = number(.stakeCents); purseCents = number(.purseCents); lost = whole(.lost)
        // (a "garage" event's what happened: open, close, horn, bought, chose, story, fares, race)
        what = string(.what)
        bumps = whole(.bumps); wild = flag(.wild); change = number(.change); tip = number(.tip)
        fly = string(.fly); up = flag(.up); face = string(.face); rider = string(.rider); shout = string(.shout)
        score = string(.score); after = number(.after)
        // (self.: `number` here is the decoder's helper above)
        self.number = string(.number); suffix = string(.suffix); color = string(.color); pieces = whole(.pieces)
        colors = try? c.decodeIfPresent([String].self, forKey: .colors)
        rank = string(.rank); pay = string(.pay)
        go = string(.go); voice = string(.voice); goal = string(.goal); icon = string(.icon); why = string(.why)
        lines = try? c.decodeIfPresent([String].self, forKey: .lines)
        clear = flag(.clear); end = flag(.end)
    }
}

/// A fare's stop as a "fare" event names it: where the cab stands for it, the way the street runs
/// there (compass bearing), which kerb (1 the right), how far along the ride's streets, and the
/// street's name.
public struct FareStop: Decodable, Equatable {
    public var x: Double
    public var z: Double
    public var heading: Double
    public var side: Double
    public var s: Double
    public var street: String
    /// The stop's own name where the ride gives it one (the park ride's: "Marina Boulevard",
    /// "Golden Gate Park · Martin Luther King Jr Drive", marina-fare.mjs), else nil.
    public var label: String?
}

/// A rival's lamps after a tick (DriveCore.rivalLamps(): drive-core.mjs rivalLampsPacked, its
/// RIVAL_LAMP_FIELDS), each 0 dark to 1 full, as the web game's cab lighting keeps them for a car it
/// draws as a cab (taxi-lighting/index.js update: conditions.mjs cabTargets of the car's speed and
/// the brake race/index.js hands its view, `phase !== 'racing' || lastBrake > .1`, through the
/// filament). Every rival has them; only a car whose model has lenses that light shows them.
public struct RivalLamp: Equatable {
    /// The stop lamps' target now (lit while the rival brakes or stands): an LED bank's level.
    public var stopNow: Double
    /// The stop lamps' filament, rising to and fading from the target.
    public var stop: Double
    /// The reversing lamps.
    public var reverse: Double
    /// Numbers a rival in a packed list.
    public static let width = 3

    public init(stopNow: Double, stop: Double, reverse: Double) {
        self.stopNow = stopNow; self.stop = stop; self.reverse = reverse
    }

    /// The rivals' lamps of a packed list (rows of `width` numbers; an unfinished last row is left
    /// out, and a number that is not one of 0...1 is kept to it, or dark).
    public static func lamps(packed values: [Double]) -> [RivalLamp] {
        func level(_ v: Double) -> Double { v.isFinite ? Swift.min(Swift.max(v, 0), 1) : 0 }
        return stride(from: 0, to: values.count - width + 1, by: width).map {
            RivalLamp(stopNow: level(values[$0]), stop: level(values[$0 + 1]), reverse: level(values[$0 + 2]))
        }
    }

    /// A lens's glow (its emissive intensity) as the game sets it: on the clear afternoon its full glow
    /// times its lamp's level (taxi-lighting/index.js apply(), stopTail with the tail lamps off); a car
    /// with LED stop banks lights its stop lamps by the target at once (index.js update:
    /// `hasLedBanks && k === 'brake' && dt > 0 ? target[k] : filament(...)`).
    public func glow(_ lens: SceneManifest.Race.Rival.Lamps.Lens, led: Bool) -> Double {
        let level: Double
        switch lens.lamp {
        case "brake": level = led ? stopNow : stop
        case "reverse": level = reverse
        default: level = 0
        }
        return lens.full.isFinite ? Swift.max(lens.full, 0) * level : 0
    }
}

/// The opening race as the core set it up (race-session.mjs info): the rivals in the order of
/// DriveCore.rivalPoses(), the NOS cells in the order of DriveFrame.cellReady(), and the count's timing.
public struct RaceInfo: Decodable, Equatable {
    public struct Rival: Decodable, Equatable {
        public var key: String
        public var id: String
        public var name: String
        public var style: String
        /// The game's car model id (waterfront car catalogue) and paint (#rrggbb).
        public var model: String
        public var paint: String
        public var slot: Int
    }
    public struct Cell: Decodable, Equatable {
        public var id: Int
        /// "boost" or "gold" (slice.race.cell.types has their units and colours).
        public var kind: String
        public var x: Double
        public var y: Double
        public var z: Double
        public var heading: Double
        public var s: Double
    }
    public struct Grid: Decodable, Equatable {
        public var x: Double
        public var z: Double
        public var heading: Double
        public var s: Double
    }
    public struct Timing: Decodable, Equatable {
        public var goTicks: Int
        public var chimeTicks: Int
        public var bannerTicks: Int
        public var resultTicks: Int
    }
    /// The NOS meter: `pips` bursts of `pip` units each; the HUD's rack holds `rack` of them (boost.mjs
    /// BOOST.rack: four since Dec 24, the bottles past them a number beside it).
    public struct Boost: Decodable, Equatable {
        public var pip: Double
        public var pips: Int
        public var max: Double
        public var rack: Int?
    }
    public var course: String
    public var name: String
    public var start: Double
    public var finish: Double
    public var gates: [Double]
    /// The opening run ($1,000 at the line: the Race button), or a pick from the course list: the
    /// stake on Dax (`stakeCents`) and the purse by place (`purse`, cents, 1st first). `status`: the
    /// game's line before the field is placed ("Fisherman's Wharf sprint · $1,000 on Dax").
    public var openingRun: Bool?
    public var stakeCents: Double?
    public var purse: [Double]?
    public var status: String?
    public var laps: Int?
    public var seed: Double
    public var playerSlot: Int
    public var grid: Grid
    public var rivals: [Rival]
    public var cells: [Cell]
    public var timing: Timing
    public var boost: Boost
    /// The course's waypoints as the web game places them (waterfront/race/waypoints-view.js
    /// createWaypoints, through the slice): arrow gates over the course and chevron boards at its
    /// turns. All float: nothing stands under them.
    public struct Arrows: Decodable, Equatable {
        /// A quad's centre, and the compass bearing its face looks along (back at the cars coming).
        public struct Place: Decodable, Equatable {
            public var s: Double
            public var x: Double
            public var y: Double
            public var z: Double
            public var heading: Double
            /// A board's arrows: +1 point right as the driver sees them, -1 left (the quad mirrored).
            public var side: Double?
        }
        public struct Size: Decodable, Equatable {
            public var w: Double
            public var h: Double
        }
        public var gates: [Place]
        public var boards: [Place]
        public var gate: Size
        public var board: Size
        /// A board the eye comes nearer than near[1] m shrinks away, gone at near[0] m.
        public var near: [Double]

        /// The game's rule for a board near the eye (waypoints-view.js update): whole from near[1] m, gone at near[0] m.
        public func boardScale(distance: Double) -> Double {
            guard near.count == 2, near[1] > near[0] else { return 1 }
            if distance >= near[1] { return 1 }
            if distance <= near[0] { return 0 }
            return (distance - near[0]) / (near[1] - near[0])
        }
    }
    public var arrows: Arrows?
}

/// The game's course list for the cab where it stands (race/field-game.js createCourseMenu: nearest
/// start first), in its words (drive-core.mjs courseList).
public struct CourseList: Decodable, Equatable {
    public struct Item: Decodable, Equatable, Identifiable {
        public var id: String
        public var name: String
        public var km: Double
        public var laps: Int
        /// Metres from the cab to its start.
        public var dist: Double
        /// "2.7 km · 1 lap · Pier 39 · Jefferson · Aquatic Park · Bay"
        public var line: String
        /// "Race here", "Go to the start · 2.2 km away", "2.2 km away" (the list's `where`)
        public var away: String

        enum CodingKeys: String, CodingKey {
            case id, name, km, laps, dist, line
            case away = "where"
        }
    }
    /// "Race · choose a course"
    public var title: String
    public var items: [Item]
}

/// A stake race's result card as the web game words it (race/index.js race-card; race-session.mjs card).
public struct RaceCard: Decodable, Equatable {
    /// "2nd OF 8"
    public var title: String
    /// "Fisherman's Wharf sprint. You beat Dax: he pays $1,000."
    public var text: String
    /// [label, text]: the time, the gap, the drift, the boost, the stake, the purse, the wallet, the
    /// field in the order it finished, the garage's lines.
    public var rows: [[String]]
    public var won: Bool
    /// "Next: Level 6 · Golden Gate": the next course up the ladder after a podium place (race/index.js race-next); nil without one.
    public var next: String? = nil
}

/// The race HUD's lines as the web game words them (race-session.mjs text).
public struct RaceText: Decodable, Equatable {
    public struct Row: Decodable, Equatable {
        public var name: String
        public var colour: String
        public var player: Bool
        public var done: Bool
        /// Seconds behind the leader ("+1.2"); empty for the leader.
        public var gap: String
    }
    /// "2nd of 4"
    public var place: String
    /// "▲ Dax 0.4 s · ▼ Priya Okonjo 1.2 s", or "Leading · …".
    public var gap: String
    /// "0:48.3 · 1.2 km": the race clock and the way to the line.
    public var clock: String
    public var rows: [Row]
    /// The NOS hint showing now, or nil ("Grab the NOS · …", "NOS ready · …": waterfront/race/nos-hint.mjs).
    public var hint: Hint?
    /// "Get ready", while the 3, 2, 1 count-in after a pause runs.
    public var ready: String?
    /// The next turn, from four seconds before it ("Left · 120 m"; "Brake · 60 m" when it is time to).
    public var turn: Turn?
    /// Off the course: the way back to it ("Back to the course · 30 m").
    public var back: Back?
    /// The ghost race (waterfront/ghost): its line under the race's status and its tag; nil with no ghost.
    public var ghost: Ghost?

    /// The web game's ghost race in words (ghost/index.js's line, ghost/view.js's tag).
    public struct Ghost: Decodable, Equatable {
        /// "Ghost: Your best 1:54.68" through the count and after the line, "Ghost +1.2 s" while
        /// racing; nil while it shows nothing.
        public var line: String?
        /// "ahead" or "behind" (the player against the ghost), nil with no gap to tell.
        public var tone: String?
        /// The ghost's tag: "Your best · 1:54.68".
        public var label: String
    }

    public struct Turn: Decodable, Equatable {
        public var text: String
        public var brake: Bool
        /// How far the line's arrow leans (rad, + right).
        public var angle: Double
    }
    public struct Back: Decodable, Equatable {
        public var text: String
        /// Where the course is from straight ahead of the car (rad, + right).
        public var bearing: Double
    }

    /// The hint as the game words it for each control: "Shift to use it", "tap Boost", "LB to use it".
    public struct Hint: Decodable, Equatable {
        public var keys: String
        public var touch: String
        public var pad: String
        public func line(for device: HintDevice) -> String {
            switch device {
            case .keys: return keys
            case .touch: return touch
            case .pad: return pad
            }
        }
    }
}

/// The control the NOS hint names. The web game picks it by the device (race/nos-hint-view.js
/// hintDevice: a gamepad in use, a touch screen, else the keyboard); here it is the control the
/// player last used: a keyboard, the panel's look-and-pinch buttons, or a controller.
public enum HintDevice: Equatable {
    case keys, touch, pad
}

/// The reset prompt as the web game words it (waterfront/reset-hint/reset-hint.mjs resetHintText,
/// through the core's resetHintWords): why it shows, its words for each control it can name, and
/// whether this one carries the one-line tip (the first three on a device do).
public struct ResetHintWords: Decodable, Equatable {
    /// "flip", "crash", "stuck" or "off".
    public var reason: String
    public var keys: Words
    public var touch: Words
    public var pad: Words
    public var tip: Bool

    /// The prompt's lines: what to press ("Press R to reset"), what is wrong and the seconds left
    /// ("Flipped · auto reset in 1.3 s"), and the tip.
    public struct Words: Decodable, Equatable {
        public var title: String
        public var detail: String
        public var tip: String
    }

    public func words(for device: HintDevice) -> Words {
        switch device {
        case .keys: return keys
        case .touch: return touch
        case .pad: return pad
        }
    }
}

/// The reset prompt on the dashboard, as reset-hint-view.js draws it: on a touch screen (here the
/// panel's look and pinch) a Reset button carries the action and the title is not shown.
public struct ResetPrompt: Equatable {
    public var title: String
    public var detail: String
    /// The tip line, on the first prompts a device shows; nil otherwise.
    public var tip: String?
    /// A Reset button to press (the touch screen's), in place of the title.
    public var button: Bool

    public init(_ words: ResetHintWords, device: HintDevice) {
        let w = words.words(for: device)
        title = w.title
        detail = w.detail
        tip = words.tip ? w.tip : nil
        button = device == .touch
    }
}

/// A race held by the web game's own pause rule (waterfront/race/pause.mjs, through the core).
public enum RaceHold: Equatable {
    /// The ticks run.
    case running
    /// Held: the pause menu is open, or the app was away.
    case held
    /// Held for the count-in after a pause in a race: 3, 2, 1, half a second each.
    case countIn(Int)

    /// No tick runs this frame.
    public var holdsSim: Bool { self != .running }
}

/// What the core says about itself and its slice (core.info()).
public struct DriveInfo: Decodable {
    public var coreVersion: Int
    public var simVersion: Int
    public var dt: Double
    public var slice: String
    public var sliceVersion: String
    public var name: String
    public var start: Double
    public var finish: Double
    public var finishName: String
    public var to: Double
    public var maxSpeed: Double
    /// How many kerb-parked cars the street has (DriveCore.parked() lists them); nil from a core without them.
    public var parked: Int?
    /// How many cars the game's moving traffic has (DriveCore.traffic() lists them); 0 or nil from a core that runs none.
    public var traffic: Int?
    /// How many of the F line's streetcars run in the median (DriveCore.streetcars() describes them); 0 or nil on a drive without the line.
    public var streetcars: Int?
    /// How many streetcars run the Fisherman's Wharf loop (DriveCore.wharfStreetcars() describes them); 0 or nil on a drive without them.
    public var wharfStreetcars: Int?
}

/// Where the ghost car stands (ghost/codec.mjs ghostPoseAt, as ghost/view.js update places it): the
/// game's frame, metres and radians; turned by -heading and pitched nose up on a climb. The car is
/// drawn `lift` m over the run's place, as the fleet's cars are (vehicle-ground.mjs fleetDrawLift);
/// its tag stands over the place itself.
public struct GhostPose: Equatable {
    public var x: Double
    public var y: Double
    public var z: Double
    public var heading: Double
    public var pitch: Double
    public var lift: Double

    public init(x: Double, y: Double, z: Double, heading: Double, pitch: Double, lift: Double = 0) {
        self.x = x; self.y = y; self.z = z; self.heading = heading; self.pitch = pitch; self.lift = lift
    }

    /// Two frames further apart than this are a jump (the run's own resets, or a new race): the later is drawn.
    public static let jumpM = 8.0

    /// Between the last two ticks' places (alpha 0...1). Each frame's place is a tick ahead of its
    /// race clock, so this is the game's own `(ticks + alpha) / HZ`. A ghost that comes or goes, or
    /// jumps, is drawn where the later tick has it.
    public static func between(_ a: GhostPose?, _ b: GhostPose?, _ alpha: Double) -> GhostPose? {
        guard let b else { return nil }
        guard let a, hypot(b.x - a.x, b.z - a.z) <= jumpM else { return b }
        let t = min(max(alpha, 0), 1)
        let turn = 2 * Double.pi
        // (codec.mjs: the heading blends the short way round)
        let dh = b.heading - a.heading
        let wrapped = dh - turn * (dh / turn).rounded()
        return GhostPose(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t,
                         heading: a.heading + wrapped * t, pitch: a.pitch + (b.pitch - a.pitch) * t, lift: a.lift + (b.lift - a.lift) * t)
    }

    /// The car's place in the game's frame (ghost/view.js: `rotation.set(pitch, -heading, 0, 'YXZ')`,
    /// turned about y, then pitched about its own x), as the player's car is placed (DrivePose.chassisMatrix).
    public var matrix: simd_float4x4 { translation(x, y + lift, z) * rotationY(-heading) * rotationX(pitch) }
}

/// The web game's shelf of ghost runs, as the race keeps it on this device (ghost/run.mjs
/// createGhostShelf, under its localStorage key, in DriveLoop.kept): read here only for the choice
/// of ghost, which the launcher shows. The race itself reads and writes the shelf in the game's code.
public enum GhostShelf {
    /// ghost/run.mjs GHOST_KEY.
    public static let key = "fogcity.ghost.v1"
    /// ghost/run.mjs GHOST_CHOICES, by id, and DEFAULT_GHOST_CHOICE.
    public static let choices = ["ahead", "leader", "best", "off"]
    public static let defaultChoice = "ahead"

    /// The shelf's choice as the game's `shelf.choice` reads it: the default unless the kept text is
    /// an object with a `runs` object and a choice the game knows.
    public static func choice(in kept: [String: String]) -> String {
        guard let text = kept[key], let data = text.data(using: .utf8),
              let shelf = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              shelf["runs"] is [String: Any],
              let choice = shelf["choice"] as? String, choices.contains(choice) else { return defaultChoice }
        return choice
    }

    /// The choice to hand a race (DriveLoop.ghostChoice) for the launcher's switch: off is the game's
    /// "No ghost"; on keeps the player's choice, or takes their best run when it was off. On this
    /// course every choice but off races the player's best (its record is not shared on a board).
    public static func choice(on: Bool, kept: [String: String]) -> String? {
        on ? (choice(in: kept) == "off" ? "best" : nil) : "off"
    }
}

/// The race HUD's NOS bottles as the game's hud-boost.js draws them: a rack of `rack` bottles, each
/// filled by its share of the meter, and the bottles held past the rack as a number beside it ("+3"),
/// the rack staying full until those are used.
public enum NOSRack {
    /// `held`: the meter in bottles (units / BOOST.pip). Returns each rack bottle's fill (0...1) and the
    /// number past the rack.
    public static func split(held: Double, rack: Int) -> (fills: [Double], more: Int) {
        guard rack > 0, held.isFinite else { return ([], 0) }
        let more = Swift.max(0, Int((held - 1e-6).rounded(.up)) - rack), shown = held - Double(more)
        let fills = (0..<rack).map { i in Swift.min(1, Swift.max(0, shown - Double(i))) }
        return (fills, more)
    }
}
