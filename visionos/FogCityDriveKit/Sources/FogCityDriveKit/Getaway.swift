import Foundation
import simd

/// The getaway after the opening race, as the web game runs it (sticky/index.js, race-end/, missions/): once the place has had the
/// screen the list after the race offers the getaway first, lit, and it starts by itself after ten seconds. A stranger jumps in, four
/// black cars of the board's security, borrowed from the street's traffic, hunt the cab with rams, spike strips and grabs at the bag
/// while it stands, and the loop's own card ends it. The drive core runs all of it (visionos/core/getaway.mjs over the game's
/// modules); these are what it hands the app to draw: the mission's box (GetawayView), the list (RaceEndList), the card (RunCard) and
/// the street's things (GetawayThings).
public struct GetawayView: Decodable, Equatable {
    /// missions/hud.js card: the mission's name, its goal, its colour and its icon.
    public struct Card: Decodable, Equatable {
        public var id: String
        public var name: String
        public var goal: String
        public var color: String
        public var icon: String
    }
    /// missions/hud.js over: how it ended, above what there is to see.
    public struct Over: Decodable, Equatable {
        public var won: Bool
        public var title: String
        public var stars: Int
        public var cents: Double
        public var lines: [String]
    }
    /// Somebody the mission has in the street: the stranger running up to the cab.
    public struct Person: Decodable, Equatable {
        public var id: Int
        public var x: Double
        public var y: Double?
        public var z: Double
        public var heading: Double?
        public var v: Double?
    }
    /// Who rides along: `in` 0 (not here yet), up to 1 (in the seat); between them on the way in through the passenger's door.
    public struct Rider: Decodable, Equatable {
        public var id: Int
        public var `in`: Double
    }
    public var id: String
    /// "card" (the start card: a standing car is held), "live", "over" or "result".
    public var phase: String
    /// Seconds from "Drive!" (negative under the card).
    public var t: Double
    public var card: Card?
    public var go: String?
    /// The goal in the box ("Lose 4 black cars!") and the live number beside the signs ("$500").
    public var goal: String
    public var live: String
    /// The bag's bar, 0...1 (nil: none), red while `hot`.
    public var bar: Double?
    public var hot: Bool
    /// One sign a hunter: "next" (not here yet), "on", "blind" (it does not see you) or "out" (lost).
    public var signs: [String]
    public var over: Over?
    public var people: [Person]
    public var rider: Rider?

    /// Is the start card up (missions/hud.js `#mission-card`: until "Drive!")?
    public var carding: Bool { phase == "card" }
}

/// The list after the opening race (race-end/view.js): the getaway, the next race, this race again, every other race, a heading
/// where its group begins; one row lit, starting by itself in `left` seconds (nil: it waits for a press).
public struct RaceEndList: Decodable, Equatable {
    public struct Row: Decodable, Equatable, Identifiable {
        public var id: String
        public var group: String?
        /// The group's heading above its first row ("Next", "Races", "In the city", "More races"), else nil.
        public var heading: String?
        public var label: String
        public var note: String
    }
    public var key: String
    public var lit: String?
    public var left: Double?
    public var rows: [Row]
}

/// The loop's card after the getaway (sticky/index.js showRunCard): one headline (the loop's clock, or "Caught"), "New best", three
/// stars with the next one to get, the rows (race, getaway, best) and the buttons ("retry" Try again, "again" Race again, "free" Keep
/// driving) in the game's words.
public struct RunCard: Decodable, Equatable {
    public struct Star: Decodable, Equatable {
        public var got: Bool
        public var text: String
    }
    public var title: String
    public var best: String
    public var stars: [Star]
    public var starCount: Int
    public var next: String?
    public var rows: [[String]]
    public var buttons: [String]
    public var words: [String: String]

    /// The words on a button.
    public func word(_ id: String) -> String { words[id] ?? id }
    /// The big button: the one the controller's A takes (sticky focuses Try again when caught, else Race again).
    public var main: String? { buttons.first }
}

/// A line of the getaway's middle of the picture (missions/hud.js say): it slams in, stands and goes.
public struct MissionFlash: Equatable {
    public var text: String
    public var color: String
    public var seconds: Double
    /// How it ended (the result's title): drawn higher up (hud.js `.flash.end{top:17%}`).
    public var end: Bool
    /// Seconds since it came, on the drive's clock.
    public var elapsed: Double = 0
    public var serial: Int = 0

    public init(text: String, color: String, seconds: Double, end: Bool) {
        self.text = text; self.color = color; self.seconds = seconds; self.end = end
    }

    public init?(_ event: DriveEvent) {
        guard event.type == "mission-flash", let text = event.text else { return nil }
        self.init(text: text, color: event.color ?? "#fff", seconds: max(0.1, event.seconds ?? 1.2), end: event.end ?? false)
    }

    /// missions/hud.js say's keyframes: scale 2.1 and clear, in to .94 by min(.4, .14/s), 1 by min(.5, .22/s), held to .82, out to 1.08.
    public func look() -> (opacity: Double, scale: Double) {
        // (`{ duration: seconds * 1000, easing: 'ease-out' }`: the options' easing bends the whole run, the keyframes between it go
        // straight, as Web Animations has it)
        let k = CubicBezier.easeOut.y(atX: min(max(elapsed / seconds, 0), 1))
        let a = min(0.4, 0.14 / seconds), b = min(0.5, 0.22 / seconds)
        let frames: [(at: Double, opacity: Double, scale: Double)] = [(0, 0, 2.1), (a, 1, 0.94), (b, 1, 1), (0.82, 1, 1), (1, 0, 1.08)]
        for i in 1..<frames.count where k <= frames[i].at {
            let from = frames[i - 1], to = frames[i]
            let u = to.at > from.at ? (k - from.at) / (to.at - from.at) : 1
            return (from.opacity + (to.opacity - from.opacity) * u, from.scale + (to.scale - from.scale) * u)
        }
        return (0, 1.08)
    }
    public var done: Bool { elapsed >= seconds }
}

/// The street's things of the getaway after a tick (DriveCore.getawayThings(): drive-core.mjs getawayThings): the shared boxes of
/// street-events/actors (the hunters' amber light bars, the spike strips, the bills that fly off the bag), the sparks' streaks, the
/// smoke's puffs, and the hunters' paint on the traffic cars they are.
public struct GetawayThings: Equatable {
    public struct Box: Equatable {
        /// Its place in its pool (the same thing keeps it from tick to tick).
        public var slot: Int
        public var at: SIMD3<Double>
        /// Its turn, x y z w.
        public var turn: simd_quatd
        public var size: SIMD3<Double>
        /// Linear red, green, blue.
        public var color: SIMD3<Double>
    }
    public struct Puff: Equatable {
        public var slot: Int
        public var at: SIMD3<Double>
        public var size: Double
        public var color: SIMD3<Double>
        /// How thick the smoke is (0...1), its seed, its turn and the ground under it.
        public var thick: Double
        public var seed: Double
        public var turn: Double
        public var floor: Double
    }
    public var boxes: [Box] = []
    public var streaks: [Box] = []
    public var puffs: [Puff] = []
    /// A hunter's paint by its car's place in the traffic (linear red, green, blue).
    public var paints: [Int: SIMD3<Double>] = [:]

    public static let boxWidth = 14, puffWidth = 12
    /// Further than this in one tick (m; a car at 60 m/s goes 1 m) a slot holds something else.
    static let reuse = 5.0

    public init() {}

    /// From the packed numbers: [boxes, streaks, puffs, ...boxes (14 each), ...streaks (14), ...puffs (12), painted, ...(index, r, g, b)].
    /// A list that ends early keeps what came whole.
    public init(packed n: [Double]) {
        guard n.count >= 3 else { return }
        let counts = (0..<3).map { max(0, Int(n[$0].isFinite ? n[$0] : 0)) }
        var at = 3
        func box() -> Box? {
            guard at + GetawayThings.boxWidth <= n.count else { return nil }
            let v = Array(n[at..<(at + GetawayThings.boxWidth)])
            at += GetawayThings.boxWidth
            let q = simd_quatd(ix: v[4], iy: v[5], iz: v[6], r: v[7])
            return Box(slot: Int(v[0]), at: SIMD3(v[1], v[2], v[3]), turn: simd_length(q.vector) > 0 ? simd_normalize(q) : simd_quatd(ix: 0, iy: 0, iz: 0, r: 1),
                       size: SIMD3(v[8], v[9], v[10]), color: SIMD3(v[11], v[12], v[13]))
        }
        for _ in 0..<counts[0] { guard let b = box() else { return }; boxes.append(b) }
        for _ in 0..<counts[1] { guard let b = box() else { return }; streaks.append(b) }
        for _ in 0..<counts[2] {
            guard at + GetawayThings.puffWidth <= n.count else { return }
            let v = Array(n[at..<(at + GetawayThings.puffWidth)])
            at += GetawayThings.puffWidth
            puffs.append(Puff(slot: Int(v[0]), at: SIMD3(v[1], v[2], v[3]), size: v[4], color: SIMD3(v[5], v[6], v[7]), thick: v[8], seed: v[9], turn: v[10], floor: v[11]))
        }
        guard at < n.count else { return }
        let painted = max(0, Int(n[at]))
        at += 1
        for _ in 0..<painted {
            guard at + 4 <= n.count else { return }
            paints[Int(n[at])] = SIMD3(n[at + 1], n[at + 2], n[at + 3])
            at += 4
        }
    }

    public var isEmpty: Bool { boxes.isEmpty && streaks.isEmpty && puffs.isEmpty && paints.isEmpty }

    /// Between two ticks' things, `t` of the way from `a` to `b`: each of `b`'s that `a` had in the same slot moved part of the way
    /// (a bar on its car, a bill in the air), the rest as `b` has them; the paint is `b`'s.
    public static func between(_ a: GetawayThings, _ b: GetawayThings, _ t: Double) -> GetawayThings {
        guard !a.isEmpty, !b.isEmpty else { return b }
        let k = min(max(t, 0), 1)
        func boxes(_ from: [Box], _ to: [Box]) -> [Box] {
            var was: [Int: Box] = [:]
            for box in from { was[box.slot] = box }
            var out: [Box] = []
            out.reserveCapacity(to.count)
            for box in to {
                var mid: Box = box
                // (a slot the pool handed to another thing in between: no way between the two)
                if let old = was[box.slot] {
                    let way: SIMD3<Double> = box.at - old.at
                    if simd_length(way) < GetawayThings.reuse {
                        mid.at = old.at + way * k
                        mid.turn = simd_slerp(old.turn, box.turn, k)
                        let grow: SIMD3<Double> = box.size - old.size
                        mid.size = old.size + grow * k
                    }
                }
                out.append(mid)
            }
            return out
        }
        var mid = b
        mid.boxes = boxes(a.boxes, b.boxes)
        mid.streaks = boxes(a.streaks, b.streaks)
        var puffs: [Int: Puff] = [:]
        for puff in a.puffs { puffs[puff.slot] = puff }
        var clouds: [Puff] = []
        for puff in b.puffs {
            var p: Puff = puff
            if let old = puffs[puff.slot] {
                let way: SIMD3<Double> = puff.at - old.at
                if simd_length(way) < GetawayThings.reuse {
                    p.at = old.at + way * k
                    p.size = old.size + (puff.size - old.size) * k
                    p.thick = old.thick + (puff.thick - old.thick) * k
                }
            }
            clouds.append(p)
        }
        mid.puffs = clouds
        return mid
    }
}

/// The getaway's sounds as the scene keeps them: the chase's cues (missions/chase/sounds.mjs HONK, SCREECH, BUMP, rendered from the
/// game's own street-events/sounds.mjs as the finish's are) and the passenger's recorded lines (waterfront/assets/voices/passenger,
/// named by voices/lines.mjs lineId of their words).
public enum GetawaySounds {
    /// A 'street-sound' event's cue as its file's name (chase-honk, chase-screech, chase-bump).
    public static func cue(_ event: DriveEvent) -> (id: String, level: Double, after: Double)? {
        guard event.type == "street-sound", let id = event.id, let level = event.level, level > 0 else { return nil }
        return (id, min(level, 4), max(0, event.after ?? 0))
    }
    /// A 'voice-line' event: the voice and its words (missions/index.js plays it at gain 0.85).
    public static func line(_ event: DriveEvent) -> (voice: String, text: String, after: Double)? {
        guard event.type == "voice-line", let voice = event.voice, let text = event.text else { return nil }
        return (voice, text, max(0, event.after ?? 0))
    }
    /// missions/index.js: `ctx.audio?.()?.voiceLine?.(voice, text, { gain: 0.85, after })`.
    public static let voiceGain = 0.85
}

/// What the app is asked to start after the list or the card (race-end 'again' and 'race' events): the opening race once more, or a
/// course of the drive's list.
public enum RaceEndGo: Equatable {
    case again
    case race(String)

    public init?(_ event: DriveEvent) {
        guard event.type == "race-end", let go = event.go else { return nil }
        if go == "again" { self = .again } else if go == "race", let id = event.id { self = .race(id) } else { return nil }
    }
}

/// The controller's new presses for what stands on the screen after a race (main.js menuPad's edge()): the D-pad, A, B, X and Y.
public struct ScreenPad: Equatable {
    public struct Press: Equatable {
        public var left = false, right = false, up = false, down = false, a = false, b = false, x = false, y = false
        public var any: Bool { left || right || up || down || a || b || x || y }
    }
    private var held = Press()
    public init() {}

    public mutating func edges(_ pad: PadState?) -> Press {
        let p = pad ?? PadState()
        let now = Press(left: p.dpadLeft, right: p.dpadRight, up: p.dpadUp, down: p.dpadDown, a: p.a, b: p.b, x: p.x, y: p.y)
        let press = Press(left: now.left && !held.left, right: now.right && !held.right, up: now.up && !held.up, down: now.down && !held.down,
                          a: now.a && !held.a, b: now.b && !held.b, x: now.x && !held.x, y: now.y && !held.y)
        held = now
        return press
    }

    /// pad-buttons.mjs cardTakes for the list after a race (BESIDE_THE_ROAD): its buttons are A, B and the D-pad; X and Y are the road's.
    public static func listTakes(_ press: Press) -> Bool { press.a || press.b || press.left || press.right || press.up || press.down }
}

/// The loop's card as a controller answers it (menu-clean/model.mjs cardPress and cardQuiet, for CHOICE_CARDS): the D-pad moves along
/// the buttons, A takes the one with the focus, B the last one (always the way back to the road, "Keep driving"); for CARD_QUIET_MS
/// after the card shows, and again after each press in that time, A and B take nothing (a press meant for the road).
public struct ChoiceCardPad: Equatable {
    /// menu-clean/model.mjs CARD_QUIET_MS (s).
    public static let quiet = 0.6
    public private(set) var at = 0
    private var since: Double?
    public init() {}

    /// A new card: the focus on its first button (sticky focuses `(retry || first || again)`, always the first), the quiet from its first frame.
    public mutating func reset() { at = 0; since = nil }

    /// This frame's presses on a card with `count` buttons, `now` the clock (s): the button to take, or nil.
    public mutating func press(_ e: ScreenPad.Press, count: Int, now: Double) -> Int? {
        // (cardQuiet: `if (since === null) return { since: now, takes: false }; const takes = now - since >= CARD_QUIET_MS;
        // return { since: pressed && !takes ? now : since, takes };`)
        // (menu-clean/index.js hands cardQuiet `e.a || e.b`: the D-pad moves the focus in the quiet too)
        let pressed = e.a || e.b
        var takes = false
        if let s = since {
            takes = now - s >= ChoiceCardPad.quiet
            if pressed && !takes { since = now }
        } else {
            since = now
        }
        guard count > 0 else { return nil }
        if e.up || e.down || e.left || e.right {
            // (stepIndex: round the buttons)
            at = ((at + (e.down || e.right ? 1 : -1)) % count + count) % count
            return nil
        }
        if takes && (e.a || e.b) { return e.a ? min(at, count - 1) : count - 1 }
        return nil
    }
}
