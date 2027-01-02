import Foundation

/// The gigs' one line on the driving HUD (waterfront/gigs/tracker.js, core/gigs-session.mjs): three open goals that pay cash, a
/// small one, a medium one and a large one ("Bank a ×2 chain" $50, "Finish 2 fares" $120, "Win a medal in a challenge" $400),
/// counted from the drive's own events and paid into the wallet when done; then a new gig takes the slot. One line shows at a time
/// in the left column, for 3.5 s of the screen: as a gig comes ("New gig", a glow and the title rising), at its first step, half
/// way and at the end ("Gig done", the count "+$120" in mint with a ✓). A small "GIG" label in the gig's size tone (blue, gold,
/// violet), the title, the count ("1/2", "$3/$5", "×1.5/×2"), and a thin bar of the share done under it, unless the gig has one step.
/// Read when the frame's gigsVersion moves (DriveCore.gigsLine()).
public struct GigsLine: Decodable, Equatable {
    /// The gig's size: "S", "M" or "L" (templates.mjs SIZES).
    public var size: String
    /// templates.mjs SIZE_NAME: "Small", "Medium", "Large".
    public var name: String
    /// Why the line came (tracker.js word(): "New gig", "Gig", "Gig done"; the game shows it on phones in the label's place).
    public var word: String
    /// templates.mjs titleOf(): "Finish 2 fares".
    public var title: String
    /// templates.mjs progressText(), or "+$120" once done.
    public var count: String
    /// The gig is done and paid (tracker.js `.done`: the line's tone turns mint, a ✓ before the title).
    public var done: Bool
    /// One step to do (tracker.js `.single`: no bar).
    public var single: Bool
    /// The bar's share done, 0 to 1 (templates.mjs share(); 1 once done).
    public var scale: Double
    /// The line's tone (tracker.js `--t`: SIZE_TONE by size, TONES.mint once done): the label, the left edge, the bar, the glow.
    public var tone: String
    /// How many times each light has played so far (tracker.js play(r.glow), play(r.pop) on the count, play(r.rise) on the title).
    public var glows: Int
    public var pops: Int
    public var rises: Int
    /// How many times a line has come up on the screen: a new line each time (the app draws it afresh).
    public var up: Int
    /// The lights' counts as the frame that brought the line up began: a light past these was played as it came, so it shows as
    /// the line appears ("New gig" glows and its title rises; a paid line glows and its count pops); a line that waited its turn
    /// comes up still, its lights long over, as the page's do.
    public var came: Lights

    /// Counts of the three lights.
    public struct Lights: Decodable, Equatable {
        public var glows: Int
        public var pops: Int
        public var rises: Int

        public init(glows: Int, pops: Int, rises: Int) { self.glows = glows; self.pops = pops; self.rises = rises }
    }

    public init(size: String, name: String, word: String, title: String, count: String, done: Bool, single: Bool, scale: Double,
                tone: String, glows: Int, pops: Int, rises: Int, up: Int, came: Lights) {
        self.size = size; self.name = name; self.word = word; self.title = title; self.count = count; self.done = done
        self.single = single; self.scale = scale; self.tone = tone; self.glows = glows; self.pops = pops; self.rises = rises
        self.up = up; self.came = came
    }

    /// The small label before the title (tracker.js `el('em', { class: 'gt-name', text: 'Gig' })`, uppercase in its CSS).
    public static let label = "GIG"

    /// What VoiceOver says when the line comes or changes: why it came, the size, the title and the count ("New gig, Medium:
    /// Finish 2 fares, 0/2"; "Gig done, Medium: Finish 2 fares, +$120"). The game's button is labelled "Gigs" only; the headset
    /// reads the line since the player can not look down at a list while driving.
    public var spoken: String { ["\(word), \(name): \(title)", count].filter { !$0.isEmpty }.joined(separator: ", ") }

    /// tracker.js CSS: the button's ground rgba(15,26,29,.8), its text #f8f1df, the count's #d9e0dc, the bar's track
    /// rgba(255,255,255,.14); the label 10.5 px bold with .13em letter spacing, the title 13 px semibold (two lines at most).
    public enum Colors {
        public static let ground = "#0f1a1d", groundOpacity = 0.8, text = "#f8f1df", count = "#d9e0dc", trackOpacity = 0.14
    }

    /// tracker.js's lights: `GLOW = [{ opacity: 0.55 }, { opacity: 0 }]` over 0.9 s ease-out; `POP = scale(1.3) -> 1` on the
    /// count over 0.38 s, cubic-bezier(.2,.9,.3,1.5); `RISE = translateY(7px), opacity 0 -> none` on the title over 0.32 s
    /// ease-out; the bar's `transition: transform .35s ease-out`. With Reduce Motion the pop, the rise and the bar's slide are
    /// not played (`still`, `prefers-reduced-motion`); the glow is.
    public enum Timing {
        public static let glow = 0.9, glowFrom = 0.55
        public static let pop = 0.38, popScale = 1.3
        public static let popEasing = (0.2, 0.9, 0.3, 1.5)
        public static let rise = 0.32, riseFrom = 7.0
        public static let bar = 0.35
    }
}

/// The gigs' line as the core gives it (drive-core.mjs gigsText): the version that moves each time the line's words, count or
/// lights change, and the line (nil while none is up).
public struct GigsLineText: Decodable, Equatable {
    public var version: Int
    public var line: GigsLine?
}
