import Foundation
import simd

/// Where the game's playground is (the frame's `playground`: PLAYGROUND_PHASES in
/// visionos/core/playground.mjs; PlaygroundTests checks the numbers against the bundle): markers
/// out, a thing to do's card up, the 3, 2, 1, a run, its result card.
public enum PlaygroundPhase: Int, CaseIterable {
    case free, intro, count, run, result
}

/// A key of the playground's (waterfront/playground/index.js onKey: the keyboard's Y, X and K, and the
/// offer's and card's buttons): `start` plays an offer or retries from a result, `later` puts an offer
/// or a result away (drives on) or ends a run at once, `snap` takes a photo hunt's photo.
public enum PlaygroundKey: String, CaseIterable {
    case start = "y", later = "x", snap = "k"
}

/// The game's playground on this drive (DriveCore.playgroundInfo: core/playground.mjs, its things to
/// do that the drive can reach and run): each one's marker, and how view.js draws a marker.
public struct PlaygroundInfo: Decodable, Equatable {
    /// A thing to do's marker on the street: its id, kind ("trial", "trap", ...), name, the kind's
    /// label, colour and letter (challenges.mjs KINDS), where it stands, on the game's ground.
    public struct Marker: Decodable, Equatable {
        public var id: String
        public var kind: String
        public var name: String
        public var label: String
        public var colour: String
        public var glyph: String
        public var x: Double
        public var y: Double
        public var z: Double
    }
    /// view.js's numbers (PLAYGROUND_VIEW): the pieces' sizes, how a beam (light-beam.js), the badge
    /// and the target show with the eye's distance, the rings' pulse.
    public struct Look: Decodable, Equatable {
        public struct Pulse: Decodable, Equatable {
            public var base: Double
            public var swing: Double
            public var rate: Double
        }
        /// A beam's strength and width (light-beam.js updateBeam): `opacity * smoothstep(far, near,
        /// far)`, gone at `gone` or less; `clamp(far / perM, min, wide)` across. A marker's beam is
        /// `marker`'s, the run's target's `target`'s (its own colour); `power` is how its light fades up
        /// it (the shader's `(1 - up)^power`).
        public struct Beam: Decodable, Equatable {
            public struct Use: Decodable, Equatable {
                public var opacity: Double
                public var wide: Double
            }
            public struct TargetUse: Decodable, Equatable {
                public var colour: String
                public var opacity: Double
                public var wide: Double
            }
            public var radius: Double
            public var segments: Int
            public var near: Double
            public var far: Double
            public var perM: Double
            public var min: Double
            public var gone: Double
            public var power: Double
            public var marker: Use
            public var target: TargetUse
        }
        public struct Ring: Decodable, Equatable {
            public var inner: Double
            public var outer: Double
            public var segments: Int
            public var lift: Double
            public var opacity: Double
            public var pulse: Pulse
        }
        /// The badge: a sprite `up` m over the marker (plus `min(riseMax, d * risePerM)`), its foot at
        /// `centre` (of its width, of its height), `max(min, min(max, d * perM))` m high and `aspect` as
        /// wide; it shows only within `near` m on the ground or from more than `air` m over the marker.
        public struct Badge: Decodable, Equatable {
            public var up: Double
            public var centre: [Double]
            public var aspect: Double
            public var min: Double
            public var max: Double
            public var perM: Double
            public var risePerM: Double
            public var riseMax: Double
            public var air: Double
            public var near: Double
        }
        public struct Target: Decodable, Equatable {
            public var colour: String
            public var ringOpacity: Double
            public var lift: Double
            public var pulse: Pulse
        }
        public struct Zone: Decodable, Equatable {
            public var width: Double
            public var segments: Int
            public var lift: Double
            public var opacity: Double
        }
        /// The beam's height.
        public var columnH: Double
        public var beam: Beam
        public var ring: Ring
        public var badge: Badge
        public var target: Target
        public var zone: Zone
        /// A marker farther than this from the eye (on the ground) is not drawn.
        public var showM: Double
    }
    public var markers: [Marker]
    public var view: Look
}

/// What the playground shows after the last tick (DriveCore.playgroundText: core/playground.mjs
/// text, index.js's offer, result card, count, run box, hold line, toast and arrow). Every word is the
/// game's. A key's names are `[keyboard, controller]` (key-names.mjs withName: the device in use says
/// which shows; nil where the controller has none).
public struct PlaygroundText: Decodable, Equatable {
    /// A marker's offer (index.js #pg-offer, issue 489): one line at the edge, the kind's colour and
    /// letter, its label ("Speed trap"), the goal ("Gold: 110 mph": hidden while the cab rolls, `rolls`),
    /// the thing's name, and Play with its keys (Y, the controller's X).
    public struct Offer: Decodable, Equatable {
        public var kind: String
        public var colour: String
        public var glyph: String
        public var name: String
        public var goal: String
        public var challenge: String
        public var play: String
        public var keys: [String?]
        public var rolls: Bool
    }
    /// A run's result card: the thing's name as the kick; done: the score, the medal or "No medal this
    /// time", "NEW BEST", the detail and the best line; failed: why, its head as the title and the
    /// rest as the detail. Retry and Drive on, each with its keys. It goes by itself.
    public struct Card: Decodable, Equatable {
        public var kind: String
        public var kick: String
        public var buttons: [String]
        public var keys: [[String?]]
        public var score: String?
        public var medal: String?
        public var noMedal: String?
        public var newBest: Bool?
        public var detail: String?
        public var best: String?
        public var title: String?
    }
    /// The count: "3", "2", "1", "GO!", the task under it until GO ("Full speed past the camera!"),
    /// and a photo hunt's key for its photo (K).
    public struct Count: Decodable, Equatable {
        public var text: String
        public var task: String?
        public var keys: [String?]?
    }
    /// Where the run's target is: its place, its foot on the game's ground, and the game's word for it
    /// ("Camera", "Crest", "820 m to go").
    public struct Target: Decodable, Equatable {
        public var x: Double
        public var z: Double
        public var label: String
        public var y: Double
        public init(x: Double, y: Double, z: Double, label: String) {
            self.x = x
            self.y = y
            self.z = z
            self.label = label
        }
    }
    /// The run box (index.js hud): the kind, the clock ("0:39.5"; urgent under 10 s left, not in a
    /// trial), its lines, a kind's gauge, the bar's per cent, Stop with its keys, and the arrow to the
    /// target: its words ("Camera · 0.2 mi") and the target's bearing from the cab (rad, clockwise from north).
    public struct Run: Decodable, Equatable {
        public struct Arrow: Decodable, Equatable {
            public var x: Double
            public var z: Double
            public var label: String
            public var words: String
            public var bearing: Double
        }
        /// A kind's gauge under the lines: its label, its bar's per cent, hot past its warning, a tone.
        public struct Meter: Decodable, Equatable {
            public var label: String
            public var value: Int
            public var hot: Bool
            public var tone: String?
        }
        public var kind: String
        public var clock: String
        public var urgent: Bool
        public var lines: [String]
        public var meter: Meter?
        public var progress: Int
        public var stop: String
        public var keys: [String?]
        public var target: Arrow?
    }
    /// Hold to stop (loops/hold-stop.js): "Hold X to stop" and how full its bar is, while the
    /// controller's X is held in a run, and a moment after a press too short.
    public struct Hold: Decodable, Equatable {
        public var words: String
        public var part: Double
    }
    /// The drift zone's ring while a drift runs.
    public struct Zone: Decodable, Equatable {
        public var x: Double
        public var z: Double
        public var radius: Double
        public var colour: String
    }
    /// How the markers show (index.js's view.update): all hidden (a race, the guided drive), the one
    /// running (every marker hides then), the run's target, the beams and badges quiet (a fare is on), the zone.
    public struct Shown: Decodable, Equatable {
        public var hidden: Bool
        public var active: String?
        public var target: Target?
        public var quiet: Bool
        public var zone: Zone?
        public init(hidden: Bool = false, active: String? = nil, target: Target? = nil, quiet: Bool = false, zone: Zone? = nil) {
            self.hidden = hidden
            self.active = active
            self.target = target
            self.quiet = quiet
            self.zone = zone
        }
    }
    public var phase: Int
    public var id: String?
    public var offer: Offer?
    public var card: Card?
    public var count: Count?
    /// A passing line ("Got it: Coit Tower", "Airborne at 42 mph!").
    public var toast: String?
    public var run: Run?
    public var hold: Hold?
    public var view: Shown
    /// The cover of a change of place while it stands (index.js goTo over hop.js): the place's name, the
    /// line of what ended for it (or none), and hop.mjs's phase: "load" while the picture stands (the
    /// brakes held), "fade" while it goes.
    public struct Hop: Decodable, Equatable {
        public var name: String
        public var line: String?
        public var phase: String
        public init(name: String, line: String? = nil, phase: String) {
            self.name = name
            self.line = line
            self.phase = phase
        }
        /// The picture stands whole (before its fade).
        public var covers: Bool { phase != "fade" }
    }
    public var hop: Hop?

    public var stage: PlaygroundPhase { PlaygroundPhase(rawValue: phase) ?? .free }

    /// The name a key goes by on the device in use (key-names.mjs withName): the controller's
    /// button with a controller, else the keyboard's key.
    public static func keyName(_ keys: [String?]?, pad: Bool) -> String? {
        guard let keys, !keys.isEmpty else { return nil }
        if pad { return keys.count > 1 ? keys[1] : nil }
        return keys[0]
    }

    /// What VoiceOver hears of an offer: the kind, the thing's name, the goal, and Play.
    public static func speech(offer: Offer) -> String {
        [offer.name, offer.challenge, offer.goal, offer.play].joined(separator: " · ")
    }

    /// What VoiceOver hears of a result card: the thing's name, the score and medal (or "No medal
    /// this time"), "NEW BEST", the detail and the best line; or why the run ended.
    public static func speech(card: Card) -> String {
        var parts: [String?] = [card.kick]
        if let score = card.score {
            let best: String? = card.newBest == true ? "NEW BEST" : nil
            parts += [score, card.medal ?? card.noMedal, best, card.detail, card.best]
        } else {
            parts += [card.title, card.detail]
        }
        return parts.compactMap { $0 }.joined(separator: " · ")
    }
}

/// The playground's markers as view.js's update draws them each frame, from the eye: whether each
/// shows, its badge's size and height and whether it shows (near it, or from the air; not while a
/// fare is on), its beam's width and strength (light-beam.js updateBeam: none while a fare is on),
/// its ring's pulsing opacity; and the run's target, its beam and ring. Numbers from PLAYGROUND_VIEW
/// (PlaygroundInfo.Look); PlaygroundTests holds it to the game's own view frame by frame.
public struct PlaygroundMarks {
    /// A beam as updateBeam leaves it: its scale across and its light's strength (its opacity).
    public struct Beam: Equatable {
        public var width: Double
        public var strength: Double
    }
    public struct Marker: Equatable {
        public var shown: Bool
        /// The badge's width and height (m), its foot's height over the marker, and whether it shows.
        public var badge: SIMD2<Double>
        public var badgeUp: Double
        public var badgeShown: Bool
        /// The beam; nil where it does not show (too near, or quiet).
        public var beam: Beam?
        public var ring: Double
        public static let hidden = Marker(shown: false, badge: .zero, badgeUp: 0, badgeShown: false, beam: nil, ring: 0)
    }
    public struct Target: Equatable {
        /// Its foot, on the ground.
        public var at: SIMD3<Double>
        public var beam: Beam?
        public var ring: Double
    }
    public struct Drawn: Equatable {
        public var markers: [String: Marker]
        public var target: Target?
    }

    public let info: PlaygroundInfo
    /// view.js's clock: seconds of drawn frames.
    public private(set) var clock: Double = 0
    /// The markers whose badge has shown (view.js gives a badge its picture the first time it shows,
    /// one a frame: from the air many are first seen at once, and the others come in the next frames).
    public private(set) var pictured: Set<String> = []

    public init(_ info: PlaygroundInfo) { self.info = info }

    /// three's MathUtils.smoothstep.
    static func smoothstep(_ x: Double, _ lo: Double, _ hi: Double) -> Double {
        if x <= lo { return 0 }
        if x >= hi { return 1 }
        let t = (x - lo) / (hi - lo)
        return t * t * (3 - 2 * t)
    }

    /// light-beam.js updateBeam: a beam `far` m from the eye at `opacity`, no wider than `wide`.
    static func beam(_ look: PlaygroundInfo.Look.Beam, far: Double, opacity: Double, wide: Double) -> Beam? {
        let strength = opacity * smoothstep(far, look.near, look.far)
        let width = max(look.min, min(wide, far / look.perM))
        guard strength > look.gone else { return nil }
        return Beam(width: width, strength: strength)
    }

    /// One drawn frame of `dt` s, the eye at `eye` (world metres), the markers as `shown` says.
    public mutating func update(dt: Double, eye: SIMD3<Double>, shown: PlaygroundText.Shown) -> Drawn {
        clock += dt
        let v = info.view
        var markers: [String: Marker] = [:]
        var drew = false
        for m in info.markers {
            let d = hypot(m.x - eye.x, m.z - eye.z)
            let air = eye.y - m.y
            guard !shown.hidden, shown.active == nil, d < v.showM else {
                markers[m.id] = .hidden
                continue
            }
            let s = max(v.badge.min, min(v.badge.max, d * v.badge.perM))
            let rise = min(v.badge.riseMax, d * v.badge.risePerM)
            let light: Beam? = shown.quiet ? nil : PlaygroundMarks.beam(v.beam, far: hypot(d, air), opacity: v.beam.marker.opacity, wide: v.beam.marker.wide)
            var badgeShown = !shown.quiet && (air > v.badge.air || d < v.badge.near)
            // (view.js: `if (m.badge.visible && m.badge.material.map === NO_BADGE) { if (drew) m.badge.visible = false; else ... }`)
            if badgeShown && !pictured.contains(m.id) {
                if drew {
                    badgeShown = false
                } else {
                    pictured.insert(m.id)
                    drew = true
                }
            }
            let ring = v.ring.pulse.base + v.ring.pulse.swing * sin(clock * v.ring.pulse.rate + Double(m.id.utf16.count))
            markers[m.id] = Marker(shown: true, badge: SIMD2(s * v.badge.aspect, s), badgeUp: v.badge.up + rise,
                                   badgeShown: badgeShown, beam: light, ring: ring)
        }
        var target: Target?
        if let t = shown.target {
            let foot = SIMD3(t.x, t.y, t.z)
            let far = simd_distance(foot, eye)
            let light = PlaygroundMarks.beam(v.beam, far: far, opacity: v.beam.target.opacity, wide: v.beam.target.wide)
            target = Target(at: foot, beam: light, ring: v.target.pulse.base + v.target.pulse.swing * sin(clock * v.target.pulse.rate))
        }
        return Drawn(markers: markers, target: target)
    }
}

/// The controller's A, B and X as main.js's menuPad hands them to what stands on the screen first
/// (index.js padCard, through DriveCore.playgroundPad): a new press of any goes to the playground,
/// with whether the cab drives on (pad-buttons.mjs drivesOn: then A starts nothing); a press it takes
/// latches the buttons until A, B, X, Y and Start are all let go (menuPadLatched), so that press
/// neither boosts, drifts nor asks for a fare.
public struct PlaygroundPad: Equatable {
    public struct Press: Equatable {
        public var a = false, b = false, x = false
        public var any: Bool { a || b || x }
    }
    public private(set) var latched = false
    private var heldA = false, heldB = false, heldX = false
    public init() {}

    /// The new presses since the last frame (menuPad's edge()).
    public mutating func edges(_ pad: PadState?) -> Press {
        let p = pad ?? PadState()
        var press = Press()
        press.a = p.a && !heldA
        press.b = p.b && !heldB
        press.x = p.x && !heldX
        heldA = p.a
        heldB = p.b
        heldX = p.x
        return press
    }

    /// After the hand-off: whether the pad's buttons are the playground's this frame (main.js
    /// padInMenu), latched from a press it took until every one of them is let go.
    public mutating func settle(took: Bool, pad: PadState?) -> Bool {
        if took {
            latched = true
            return true
        }
        let p = pad ?? PadState()
        if latched, p.a || p.b || p.x || p.y || p.menu { return true }
        latched = false
        return false
    }

    /// pad-buttons.mjs drivesOn: the cab moves faster than 6.7 m/s, or the gas is down past .3.
    public static func drivesOn(speed: Double, lateral: Double, gas: Double) -> Bool {
        hypot(speed, lateral) > 6.7 || gas > 0.3
    }
}

/// The cover of a change of place as drawn (waterfront/playground/hop.js over hop.mjs), on the drawn
/// clock: whole while the picture stands (`PlaygroundText.Hop.covers`); from its fade, `#pg-hop.out`'s
/// `opacity: 0; transition: opacity <fade>s ease-in`; and the bar's stripe sliding to and fro
/// (`animation: pg-hop <seconds>s ease-in-out infinite alternate` to `translateX(<travel>)`), held at its
/// start under Reduce Motion. The name and line stay while it fades out.
public struct HopCover: Equatable {
    /// CSS's `ease-in` and `ease-in-out`.
    public static let easeIn = CubicBezier(0.42, 0, 1, 1)
    public static let easeInOut = CubicBezier(0.42, 0, 0.58, 1)
    public var fade: Double
    public var seconds: Double
    /// How far the stripe goes, in its own widths (1.78: to the bar's end for a stripe 36 % of it).
    public var travel: Double
    public private(set) var opacity: Double = 0
    public private(set) var name: String?
    public private(set) var line: String?
    /// The stripe's offset in its own widths (0...travel).
    public private(set) var stripe: Double = 0
    private var out: Double = 0
    private var clock: Double = 0
    /// Its fade has run out while the hop still says "fade": hop.mjs sums its steps' seconds, so the
    /// phase may last a tick past HOP.fade, and the page's picture, gone at the end of its transition,
    /// stays gone until the next hop.
    private var spent = false

    public init(fade: Double, seconds: Double, travel: Double) {
        self.fade = fade
        self.seconds = seconds
        self.travel = travel
    }

    /// Shown at all.
    public var on: Bool { opacity > 0 }

    public mutating func update(_ hop: PlaygroundText.Hop?, dt: Double, reduceMotion: Bool = false) {
        if let hop {
            if hop.covers {
                spent = false
                name = hop.name
                line = hop.line
                opacity = 1
                out = 0
            } else if !spent {
                name = hop.name
                line = hop.line
                out += dt
                opacity = 1 - HopCover.easeIn.y(atX: fade > 0 ? out / fade : 1)
                if opacity <= 0 { spent = true }
            }
        } else {
            spent = false
            if opacity > 0 {
                out += dt
                opacity = fade > 0 && out < fade ? 1 - HopCover.easeIn.y(atX: out / fade) : 0
            }
        }
        if opacity <= 0 {
            opacity = 0
            name = nil
            line = nil
            clock = 0
            out = 0
            stripe = 0
            return
        }
        clock += dt
        if reduceMotion || seconds <= 0 { stripe = 0; return }
        let turns = clock / seconds, whole = floor(turns), part = turns - whole
        let along = Int(whole) % 2 == 0 ? part : 1 - part
        stripe = travel * HopCover.easeInOut.y(atX: along)
    }
}
