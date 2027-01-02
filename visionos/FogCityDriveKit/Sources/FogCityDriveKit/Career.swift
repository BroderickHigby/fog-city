import Foundation

/// The game's rank chip (waterfront/career/chip.js, core/career-session.mjs createCareerChip): one small item on the
/// driving HUD, a star, the rank's number and a thin bar to the next rank; "+120" beside it for a moment after XP is
/// earned (gains that follow each other add up while it shows), and a gold glow, the star turning, at a new rank. Read
/// when the frame's careerVersion moves (DriveCore.careerChip()).
public struct CareerChip: Decodable, Equatable {
    /// A count that moves whenever anything the chip draws moves.
    public var version: Int
    /// The rank (1 to 30) and its title (ranks.mjs: "Day-One Rookie", "Meter Runner" ...; the chip shows only the number:
    /// the title is on the rank-up note and in the chip's spoken words).
    public var rank: Int
    public var title: String
    /// The way to the next rank, 0 to 1 in the chip's 200 steps (chip.js `Math.round(s.progress * 200) / 200`).
    public var progress: Double
    /// The gain showing now ("+120", chip.js `'+' + count(pending)`) and how many XP it is, or 0 and "" while none shows; and
    /// how long it still shows (ms), from the moment it was read.
    public var gain: Double
    public var gainText: String
    public var gainLeft: Double
    /// How many gains have shown and how many new ranks have glowed: a change starts its animation.
    public var gains: Int
    public var celebrations: Int
    /// What the chip says (its aria-label): "Career: rank 2, Meter Runner, 173 XP to the next rank."
    public var aria: String

    public init(version: Int, rank: Int, title: String, progress: Double, gain: Double, gainText: String, gainLeft: Double,
                gains: Int, celebrations: Int, aria: String) {
        self.version = version; self.rank = rank; self.title = title; self.progress = progress; self.gain = gain
        self.gainText = gainText; self.gainLeft = gainLeft; self.gains = gains; self.celebrations = celebrations; self.aria = aria
    }

    /// The chip's colours (chip.js CSS), as hex: the star and the bar's fill gold, the number, the quiet text, the bar's
    /// track (#adc6b9 at 0x38), the gain's pill (ground #142721 at 0xf2, a gold line at 0x66) and the glow's gold.
    public enum Colors {
        public static let gold = "#f7c774", number = "#ebead7", text = "#c3d1c2", track = "#adc6b9", trackOpacity = 0x38 / 255.0
        public static let gainGround = "#142721", gainGroundOpacity = 0xf2 / 255.0, gainLineOpacity = 0x66 / 255.0
        public static let glowOpacity = 0x99 / 255.0
    }

    /// chip.js's animations, in seconds: the gain (in over its first tenth from 5 px lower, held, out over its last fifth;
    /// no rise with Reduce Motion), the glow (2.4 s: up at 0.12, 0.85 at 0.55, gone), the star's turn (1.1 s, twice its
    /// size and 288° round; not with Reduce Motion), the number coming up (0.42 s from 6 px lower) and the bar's move (0.6 s).
    public enum Timing {
        public static let gain = 1.9, glow = 2.4, star = 1.1, number = 0.42, bar = 0.6
    }

    /// chip.js's star and bar curve, `cubic-bezier(.2,.8,.2,1)`.
    public static let swing = CubicBezier(0.2, 0.8, 0.2, 1)

    /// A Web Animations keyframe list at eased progress `p` (the timing's easing is the whole run's; the values go
    /// straight between their offsets): `stops` as (offset, value), the first at 0 and the last at 1.
    public static func keyframes(_ p: Double, _ stops: [(Double, Double)]) -> Double {
        guard let first = stops.first, let last = stops.last else { return 0 }
        if p <= first.0 { return first.1 }
        var i = 1
        while i < stops.count {
            let (a, b) = (stops[i - 1], stops[i])
            if p <= b.0 { return b.0 > a.0 ? a.1 + (b.1 - a.1) * (p - a.0) / (b.0 - a.0) : b.1 }
            i += 1
        }
        return last.1
    }

    /// The gain's pill `elapsed` s after it was earned (chip.js gain: `[{ opacity: 0, transform: rise }, { opacity: 1,
    /// transform: 'none', offset: 0.1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }]` over 1900 ms, ease-out, `rise`
    /// translateY(5px) or none with Reduce Motion): its opacity and how far below its place it is (the game's px). Gone
    /// before and after.
    public static func gainLook(elapsed: Double, still: Bool) -> (opacity: Double, drop: Double) {
        guard elapsed >= 0, elapsed < Timing.gain else { return (0, 0) }
        let p = CubicBezier.easeOut.y(atX: elapsed / Timing.gain)
        let opacity = keyframes(p, [(0, 0), (0.1, 1), (0.8, 1), (1, 0)])
        return (opacity, still ? 0 : keyframes(p, [(0, 5), (0.1, 0), (1, 0)]))
    }

    /// The glow `elapsed` s after a new rank (chip.js celebrate: `[{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity:
    /// 0.85, offset: 0.55 }, { opacity: 0 }]` over 2400 ms, ease-out; with Reduce Motion too).
    public static func glowLook(elapsed: Double) -> Double {
        guard elapsed >= 0, elapsed < Timing.glow else { return 0 }
        return keyframes(CubicBezier.easeOut.y(atX: elapsed / Timing.glow), [(0, 0), (0.12, 1), (0.55, 0.85), (1, 0)])
    }

    /// The star's turn `elapsed` s after a new rank (`[{ transform: 'scale(1) rotate(0)' }, { transform: 'scale(2.1)
    /// rotate(144deg)', offset: 0.35 }, { transform: 'scale(1) rotate(288deg)' }]` over 1100 ms, the swing curve): its scale
    /// and turn in degrees. Not with Reduce Motion.
    public static func starLook(elapsed: Double, still: Bool) -> (scale: Double, degrees: Double) {
        guard !still, elapsed >= 0, elapsed < Timing.star else { return (1, 0) }
        let p = swing.y(atX: elapsed / Timing.star)
        return (keyframes(p, [(0, 1), (0.35, 2.1), (1, 1)]), keyframes(p, [(0, 0), (0.35, 144), (1, 288)]))
    }

    /// The rank's number coming up `elapsed` s after a new rank (`[{ transform: 'translateY(6px)', opacity: 0 }, { transform:
    /// 'none', opacity: 1 }]` over 420 ms, ease-out): how far below its place and its opacity. Not with Reduce Motion.
    public static func numberLook(elapsed: Double, still: Bool) -> (drop: Double, opacity: Double) {
        guard !still, elapsed >= 0, elapsed < Timing.number else { return (0, 1) }
        let p = CubicBezier.easeOut.y(atX: elapsed / Timing.number)
        return (6 * (1 - p), p)
    }
}

/// The note the game's HUD shows (waterfront/hud-notes, core/loop-notes.mjs): one short card at a time on the left, the
/// kind's label over its title and a line, a round glyph in its tone; "Rank 2 · +$100" with a gold "2" at a new rank,
/// "Back pay: 1,495 XP" for the driving before the career. It comes in from the left and fades out as the next one or none
/// follows (hud-notes/index.js CSS). Read when the frame's noteVersion moves (DriveCore.hudNote()).
public struct HudNote: Decodable, Equatable {
    /// Which note this is (the same number while it stays up).
    public var seq: Int
    /// What it is about (rank, gig, street, district, relic, flow, challenge, info) and the label over its title ("Career";
    /// "" for none, as a new rank's note).
    public var kind: String
    public var label: String
    public var title: String
    public var line: String
    /// The glyph in its circle ("2", "★"), "" for none, and its tone's colour, as hex (the card's line on the left, the
    /// glyph's circle and the label).
    public var glyph: String
    public var tone: String
    /// How many notes of the same key it stands for, and how long it stays up (ms).
    public var count: Int
    public var ms: Double

    public init(seq: Int, kind: String, label: String, title: String, line: String, glyph: String, tone: String, count: Int, ms: Double) {
        self.seq = seq; self.kind = kind; self.label = label; self.title = title; self.line = line; self.glyph = glyph
        self.tone = tone; self.count = count; self.ms = ms
    }

    /// What VoiceOver says when it comes up (the layer is a polite live region: its label, title and line, read in order).
    public var spoken: String { [label, title, line].filter { !$0.isEmpty }.joined(separator: ", ") }

    /// The card's colours (hud-notes/index.js CSS): its ground rgba(15,26,29,.9), its text, the line's, and the glyph's ink.
    public enum Colors {
        public static let ground = "#0f1a1d", groundOpacity = 0.9, text = "#f8f1df", line = "#d9e0dc", glyphInk = "#16272b"
    }

    /// Its animations, in seconds: in from 14 px to the left (0.28 s, not with Reduce Motion), out 10 px to the left (0.25 s).
    public enum Timing {
        public static let arrive = 0.28, leave = 0.25, arriveFrom = 14.0, leaveTo = 10.0
    }
}

/// The notes' state as the core gives it (drive-core.mjs noteText): the version that moves with each new card, and the card.
public struct HudNoteText: Decodable, Equatable {
    public var version: Int
    public var card: HudNote?
}
