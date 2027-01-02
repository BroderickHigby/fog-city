import Foundation

/// The big tipper on the driving HUD (waterfront/big-tipper/card.js, core/bigtip-session.mjs): now and then a rider the player
/// drove tips big at the drop-off (about one paid fare in 20, surely by the 30th; twice the fare, $20 to $80). A dark card in the
/// left column with a round "$" badge says "Big tipper!" with the rider's line ("Your rider is digging deep…") for 1.6 s on the
/// screen, then the amount ("+$35 tip", "A big tipper: $35 on top of the fare") in mint for 4.2 s; each step comes in from 0.92
/// of its size (0.26 s, not with Reduce Motion). Its time runs only while it is on the screen. Read when the frame's
/// bigtipVersion moves (DriveCore.bigTipCard()).
public struct BigTipCard: Decodable, Equatable {
    /// rules.mjs revealStep(): "first" ("Big tipper!") or "then" (the amount).
    public var step: String
    /// rules.mjs revealWords(): the step's title and line.
    public var title: String
    public var line: String
    /// The amount shows (card.js `.paid`: the card's tone turns mint).
    public var paid: Bool
    /// How many steps have come in so far (card.js `node.animate?.(IN, ...)` at each).
    public var pops: Int

    public init(step: String, title: String, line: String, paid: Bool, pops: Int) {
        self.step = step; self.title = title; self.line = line; self.paid = paid; self.pops = pops
    }

    /// card.js's `--t`: gold (`#bigtip-card{--t:${TONES.gold}}`), mint for the amount (`#bigtip-card.paid{--t:${TONES.mint}}`).
    /// The badge's ground and the title are in it.
    public var accent: String { paid ? RequestCard.Tones.mint : RequestCard.Tones.gold }

    /// What VoiceOver says of it (the card is a polite live region, role status; the badge is aria-hidden): the title, then the line.
    public var spoken: String { [title, line].filter { !$0.isEmpty }.joined(separator: ", ") }

    /// card.js CSS: the card's ground rgba(15,26,29,.84), its text #f8f1df, the line's #d9e0dc, the badge's "$" #16272b.
    public enum Colors {
        public static let ground = "#0f1a1d", groundOpacity = 0.84, text = "#f8f1df", line = "#d9e0dc", badgeText = "#16272b"
    }

    /// card.js's entrance at each step: `const IN = [{ transform: 'scale(.92)', opacity: 0 }, { transform: 'none', opacity: 1 }];`
    /// over 0.26 s, easing cubic-bezier(.2,1.4,.4,1) (it overshoots a little).
    public enum Timing {
        public static let enter = 0.26, enterScale = 0.92
        public static let easing = (0.2, 1.4, 0.4, 1.0)
    }
}

/// The big tipper's card as the core gives it (drive-core.mjs bigTipText): the version that moves each time its step changes,
/// and the card (nil while it is hidden).
public struct BigTipCardText: Decodable, Equatable {
    public var version: Int
    public var card: BigTipCard?
}

/// Which one thing of the HUD's left column shows now (the frame's loopsFront; core/loops-hud.mjs front(), loops/hud.js and
/// front.mjs: one thing at a time, a note before every card but one the player's hands are on, the big tipper's; the gigs' line
/// last of them, and its paid line before a note).
public enum LoopsFront: Int {
    case none = 0, note = 1, request = 2, bigTip = 3, gigs = 4

    public init(frame value: Double) { self = LoopsFront(rawValue: Int(value)) ?? .none }
}
