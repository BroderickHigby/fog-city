import Foundation

/// A rider's request on the driving HUD (waterfront/fare-requests/card.js, core/request-session.mjs): while a rider who asked
/// for something is aboard, a dark card in the left column with the kind's line down its left edge, its glyph, the request
/// and how it goes ("Scenic way · Ferry Building" 420 m ↗, "Don't spill" steady, "I'm late" 26 s) over what the rider wants
/// ("Pass the Ferry Building", "No bumps, no hard landings"). Met, its colour turns mint and it pops (1.05 to none in
/// 0.32 s); missed, its value turns coral and the rest fades. Read when the frame's requestVersion moves
/// (DriveCore.requestCard()).
public struct RequestCard: Decodable, Equatable {
    /// rules.mjs cardText(): the request's title, its live value and the rider's goal; `state` open, met or missed.
    public var title: String
    public var value: String
    public var goal: String
    public var state: String
    /// The kind's tone (a name of loops/ui.js TONES: violet, coral, gold, blue, mint, pink) and glyph ("◎", "»", "☕︎").
    public var tone: String
    public var glyph: String
    /// How many times it has popped (a request met while the card showed).
    public var pops: Int

    public init(title: String, value: String, goal: String, state: String, tone: String, glyph: String, pops: Int) {
        self.title = title; self.value = value; self.goal = goal; self.state = state; self.tone = tone; self.glyph = glyph; self.pops = pops
    }

    public var met: Bool { state == "met" }
    public var missed: Bool { state == "missed" }

    /// card.js's `--t`: the kind's tone (`node.style.setProperty('--t', TONES[tone] ?? TONES.gold)`), mint once met
    /// (`#request-card.met{--t:mint}`). The line down the left, the glyph and the value are in it.
    public var accent: String { met ? Tones.mint : Tones.hex(tone) }
    /// The value's colour: coral when missed (`#request-card.missed .rq-value{color:coral}`), else the accent.
    public var valueColor: String { missed ? Tones.coral : accent }
    /// The title's and the goal's opacity (`#request-card.missed .rq-title,#request-card.missed .rq-goal{opacity:.7}`).
    public var fade: Double { missed ? 0.7 : 1 }

    /// What VoiceOver says of it (the card is a polite live region, role status; the glyph is aria-hidden): the title, the
    /// value and the goal, in order.
    public var spoken: String { [title, value, goal].filter { !$0.isEmpty }.joined(separator: ", ") }

    /// loops/ui.js TONES.
    public enum Tones {
        public static let gold = "#f7c774", mint = "#96f3d1", violet = "#b99bff", blue = "#62b8ff", coral = "#ff8a6b", pink = "#ff5fb4"
        public static func hex(_ name: String) -> String {
            switch name {
            case "mint": return mint
            case "violet": return violet
            case "blue": return blue
            case "coral": return coral
            case "pink": return pink
            default: return gold
            }
        }
    }

    /// card.js CSS: the card's ground rgba(15,26,29,.78), its text #f8f1df, the goal's #a9b8b4.
    public enum Colors {
        public static let ground = "#0f1a1d", groundOpacity = 0.78, text = "#f8f1df", goal = "#a9b8b4"
    }

    /// card.js's pop when a request is met: `node.animate?.(POP, { duration: 320, easing: 'ease-out' })`, POP scale 1.05 to
    /// none (not with Reduce Motion).
    public enum Timing {
        public static let pop = 0.32, popScale = 1.05
    }
}

/// The request card's state as the core gives it (drive-core.mjs requestText): the version that moves whenever anything the
/// card shows moves, and the card (nil while it is hidden).
public struct RequestCardText: Decodable, Equatable {
    public var version: Int
    public var card: RequestCard?
}
