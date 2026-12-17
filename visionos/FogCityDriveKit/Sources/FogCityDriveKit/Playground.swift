import Foundation
import simd

/// Where the game's playground is (the frame's `playground`: PLAYGROUND_PHASES in
/// visionos/core/playground.mjs; PlaygroundTests checks the numbers against the bundle): markers
/// out, a thing to do's card up, the 3, 2, 1, a run, its result card.
public enum PlaygroundPhase: Int, CaseIterable {
    case free, intro, count, run, result
}

/// A key of the playground's (waterfront/playground/index.js: the keyboard's Y, X and K, and the
/// card's buttons): `start` starts from a card or retries, `later` puts a card away, drives on or
/// stops a run, `snap` takes a photo hunt's photo.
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
    /// view.js's numbers (PLAYGROUND_VIEW): the pieces' sizes and opacities, how the badge, the
    /// column and the target scale with the eye's distance, the rings' pulse.
    public struct Look: Decodable, Equatable {
        public struct Piece: Decodable, Equatable {
            public var radius: Double
            public var segments: Int
            public var opacity: Double
        }
        public struct Pulse: Decodable, Equatable {
            public var base: Double
            public var swing: Double
            public var rate: Double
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
        /// `centre` (of its width, of its height), `max(min, min(max, d * perM))` m high and `aspect` as wide.
        public struct Badge: Decodable, Equatable {
            public var up: Double
            public var centre: [Double]
            public var aspect: Double
            public var min: Double
            public var max: Double
            public var perM: Double
            public var risePerM: Double
            public var riseMax: Double
        }
        /// A column's width: `max(min, min(max, d / perM + air / perAir))` (the target's has no `perAir`).
        public struct Width: Decodable, Equatable {
            public var min: Double
            public var max: Double
            public var perM: Double
            public var perAir: Double?
        }
        public struct Target: Decodable, Equatable {
            public var colour: String
            public var core: String
            public var opacity: Double
            public var coreOpacity: Double
            public var ringOpacity: Double
            public var lift: Double
            public var width: Width
            public var pulse: Pulse
        }
        public struct Zone: Decodable, Equatable {
            public var width: Double
            public var segments: Int
            public var lift: Double
            public var opacity: Double
        }
        public var columnH: Double
        public var column: Piece
        public var core: Piece
        public var ring: Ring
        public var badge: Badge
        public var width: Width
        public var target: Target
        public var zone: Zone
        /// A marker farther than this from the eye (on the ground) is not drawn.
        public var showM: Double
    }
    public var markers: [Marker]
    public var view: Look
}

/// What the playground shows after the last tick (DriveCore.playgroundText: core/playground.mjs
/// text, index.js's card, count, run box, toast and arrow). Every word is the game's.
public struct PlaygroundText: Decodable, Equatable {
    /// The card: a thing to do's (intro: its kind as the kick, its name, line, district, goal, the
    /// best kept and its medal, Start and Not now) or a run's result (the kind and name as the kick,
    /// the score, the medal or "No medal this time", "NEW BEST", the detail, the best line, Retry and
    /// Drive on; a run that failed: "No score" and why).
    public struct Card: Decodable, Equatable {
        public var kind: String
        public var kick: String
        public var title: String?
        public var line: String?
        public var district: String?
        public var goal: String?
        public var best: String?
        public var medal: String?
        public var tried: Bool?
        public var buttons: [String]
        public var score: String?
        public var noMedal: String?
        public var newBest: Bool?
        public var detail: String?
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
    /// The run box (index.js hud): the kind, the thing's name, the clock ("0:39.5"; urgent under 10 s
    /// left, not in a trial), its lines, the bar's per cent, Stop, and the arrow to the target: its
    /// words ("Camera · 355 m") and the target's bearing from the cab (rad, clockwise from north).
    public struct Run: Decodable, Equatable {
        public struct Arrow: Decodable, Equatable {
            public var x: Double
            public var z: Double
            public var label: String
            public var words: String
            public var bearing: Double
        }
        public var kind: String
        public var label: String
        public var name: String
        public var clock: String
        public var urgent: Bool
        public var lines: [String]
        public var progress: Int
        public var stop: String
        public var target: Arrow?
    }
    /// The drift zone's ring while a drift runs.
    public struct Zone: Decodable, Equatable {
        public var x: Double
        public var z: Double
        public var radius: Double
        public var colour: String
    }
    /// How the markers show (index.js's view.update): all hidden (a race, the guided drive), the one
    /// running (every marker hides then), the run's target, the columns quiet (a fare is on), the zone.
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
    public var card: Card?
    /// "3", "2", "1", "GO!" while the count shows.
    public var count: String?
    /// A passing line ("Got it: Coit Tower", "Airborne at 42 mph!").
    public var toast: String?
    public var run: Run?
    public var view: Shown

    public var stage: PlaygroundPhase { PlaygroundPhase(rawValue: phase) ?? .free }
    /// The card is a result's (Retry, Drive on), not a thing to do's (Start, Not now).
    public var isResult: Bool { stage == .result }

    /// What VoiceOver hears of a card when it shows: an intro's kind, name, goal and best; a result's
    /// score and medal, or why there is none, and its best line.
    public static func speech(card: Card) -> String {
        var parts: [String?] = [card.kick]
        if let score = card.score {
            let best: String? = card.newBest == true ? "NEW BEST" : nil
            parts += [score, card.medal ?? card.noMedal, best, card.detail, card.best]
        } else if card.goal == nil {
            // (a run without a score: "No score" and why)
            parts += [card.title, card.detail]
        } else {
            parts += [card.title, card.goal, card.best]
        }
        return parts.compactMap { $0 }.joined(separator: " · ")
    }
}

/// The playground's markers as view.js's update draws them each frame, from the eye: whether each
/// shows, its badge's size and height, its columns' width and whether they show (not while a fare
/// is on), its ring's pulsing opacity; and the run's gold target. Numbers from PLAYGROUND_VIEW
/// (PlaygroundInfo.Look); PlaygroundTests holds it to the game's own view frame by frame.
public struct PlaygroundMarks {
    public struct Marker: Equatable {
        public var shown: Bool
        /// The badge's width and height (m) and its foot's height over the marker.
        public var badge: SIMD2<Double>
        public var badgeUp: Double
        /// The column's and its core's scale across (their height is their own).
        public var width: Double
        /// The columns show (they go while a fare is on: its own column is the light to follow).
        public var columns: Bool
        public var ring: Double
        public static let hidden = Marker(shown: false, badge: .zero, badgeUp: 0, width: 1, columns: false, ring: 0)
    }
    public struct Target: Equatable {
        /// Its foot, on the ground.
        public var at: SIMD3<Double>
        public var width: Double
        public var ring: Double
    }
    public struct Drawn: Equatable {
        public var markers: [String: Marker]
        public var target: Target?
    }

    public let info: PlaygroundInfo
    /// view.js's clock: seconds of drawn frames.
    public private(set) var clock: Double = 0

    public init(_ info: PlaygroundInfo) { self.info = info }

    /// One drawn frame of `dt` s, the eye at `eye` (world metres), the markers as `shown` says.
    public mutating func update(dt: Double, eye: SIMD3<Double>, shown: PlaygroundText.Shown) -> Drawn {
        clock += dt
        let v = info.view
        var markers: [String: Marker] = [:]
        for m in info.markers {
            let d = hypot(m.x - eye.x, m.z - eye.z), air = eye.y - m.y
            guard !shown.hidden, shown.active == nil, d < v.showM else {
                markers[m.id] = .hidden
                continue
            }
            let s = max(v.badge.min, min(v.badge.max, d * v.badge.perM))
            let w = max(v.width.min, min(v.width.max, d / v.width.perM + air / (v.width.perAir ?? .infinity)))
            let ring = v.ring.pulse.base + v.ring.pulse.swing * sin(clock * v.ring.pulse.rate + Double(m.id.utf16.count))
            markers[m.id] = Marker(shown: true, badge: SIMD2(s * v.badge.aspect, s), badgeUp: v.badge.up + min(v.badge.riseMax, d * v.badge.risePerM),
                                   width: w, columns: !shown.quiet, ring: ring)
        }
        var target: Target?
        if let t = shown.target {
            let d = hypot(t.x - eye.x, t.z - eye.z), tw = v.target.width
            target = Target(at: SIMD3(t.x, t.y, t.z), width: max(tw.min, min(tw.max, d / tw.perM)),
                            ring: v.target.pulse.base + v.target.pulse.swing * sin(clock * v.target.pulse.rate))
        }
        return Drawn(markers: markers, target: target)
    }
}
