import Foundation

/// Where the game's fare run round a taxi shift is (the frame's `run`: visionos/core/fare-run.mjs
/// state; FareRunTests checks the numbers against the bundle). The web game's waterfront/sticky
/// starts one with the first fare offered: five fares or five minutes, each passenger with a mood,
/// a fare clock from the pick-up, tips for speed and style scaled by a combo. `over`: its card is up.
public enum FareRunState: Int, CaseIterable {
    case none, on, over
}

/// The fare run as the game's pages show it after the last tick (drive-core.mjs fareRunText): the
/// sticky loop's fare panel while the run is on, and what the lively layer (waterfront/lively-fares)
/// shows now, the run on or not: the passenger's line as a caption, the tip popping, the rating, the
/// next fare's tag. Every word is the game's.
public struct FareRunText: Decodable, Equatable {
    /// The fare panel (sticky/index.js hud), as the page last wrote it.
    public struct Panel: Decodable, Equatable {
        /// "Fare 2 of 5 · shift 3:12" ("… · shift last fare" once the five minutes are gone).
        public var fare: String
        /// The run's money so far, in whole dollars as the game writes it ("$153").
        public var total: String
        /// The fare clock ("0:42"), or a word: "Pick-up" on the way to the rider, "Find a fare".
        public var clock: String
        /// The clock is a word, not a time.
        public var word: Bool
        /// Under 12 seconds left on the fare clock (the game shows it red).
        public var urgent: Bool
        /// "×2", and the combo's multiplier (1 to 4: grey at 1, gold above).
        public var combo: String
        public var multiplier: Int
        /// The move just made ("Drift ×2", "Crash · combo lost"; `move` true) or what the tips are for.
        public var moves: String
        public var move: Bool
        /// The passenger's mood and line ("Founder on a call: “Yes, we're post-revenue. …”"); nil before one is aboard.
        public var mood: String?
    }
    /// The film caption: who speaks ("Tourist") and their line, in its quotation marks.
    public struct Caption: Decodable, Equatable {
        public var who: String
        public var text: String
    }
    /// The tip popping: "+$12.40", and under it "Tip · fare $40.12" (or "Fare paid" with no tip), with
    /// the notes that fly off it.
    public struct Tip: Decodable, Equatable {
        public var text: String
        public var small: String
        public var bills: Int
    }
    /// The rating: "★★★★☆" and its word ("Fast!", "Stylish!", "Smooth!", "Thanks!", "Bumpy!", "Late…").
    public struct Rating: Decodable, Equatable {
        public var stars: String
        public var word: String
        /// How many stars of five.
        public var count: Int { stars.filter { $0 == "★" }.count }
    }
    /// The next fare's tag ("Next fare").
    public struct Next: Decodable, Equatable {
        public var text: String
    }
    public var panel: Panel?
    public var caption: Caption?
    public var tip: Tip?
    public var rating: Rating?
    public var next: Next?
    /// The meter's flag-down flourish (its glow, 1.2 s from the rider's line).
    public var flourish: Bool

    /// Nothing of the run shows.
    public var isEmpty: Bool { panel == nil && caption == nil && tip == nil && rating == nil && next == nil && !flourish }

    /// What VoiceOver hears of a piece when it first shows (DriveLoop speaks each once).
    public static func speech(caption: Caption) -> String { "\(caption.who): \(caption.text)" }
    public static func speech(tip: Tip) -> String { "\(tip.text) · \(tip.small)" }
    public static func speech(rating: Rating) -> String { "\(rating.count) of 5 stars · \(rating.word)" }
}

/// The run's end card (sticky/index.js endShift), in the game's words: "2 fares · 6:40", "Shift
/// total $153", "New best!" or "Best $212", and each fare's pay ("$57 ×2  ·  $96"); with the cents,
/// the fares and the seconds it took, and whether it is the best the device has kept.
public struct FareRunCard: Decodable, Equatable {
    public var line: String
    public var title: String
    public var best: String
    public var fares: String
    public var cents: Int
    public var count: Int
    public var seconds: Double
    public var isBest: Bool

    public init(line: String, title: String, best: String, fares: String, cents: Int, count: Int, seconds: Double, isBest: Bool) {
        self.line = line; self.title = title; self.best = best; self.fares = fares
        self.cents = cents; self.count = count; self.seconds = seconds; self.isBest = isBest
    }
}
