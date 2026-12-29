import Foundation

/// Where the game's fare run round a taxi shift is (the frame's `run`: visionos/core/fare-run.mjs
/// state; FareRunTests checks the numbers against the bundle). The web game's waterfront/sticky
/// starts one with the first fare offered: five fares or five minutes, each passenger with a mood,
/// a fare clock from the pick-up, tips for speed and style scaled by a combo. `over`: its card is up.
public enum FareRunState: Int, CaseIterable {
    case none, on, over
}

/// The fare run as the game's pages show it after the last tick (drive-core.mjs fareRunText): the
/// sticky loop's ride box while a rider rides, and what the lively layer (waterfront/lively-fares)
/// shows now, the run on or not: the rider's line as a caption, the tip popping with the bump meter's
/// face, the rating, the next fare's tag; and the note at the top a shift ends with when its card
/// would not fit. Every word is the game's.
public struct FareRunText: Decodable, Equatable {
    /// The fare panel (sticky/index.js hud, ride-box.mjs), as the page last wrote it. With a rider in
    /// the car, the ride box: the money this ride pays now, the combo with the rides in a row, the
    /// fare clock and its bar; with none, only a move just made and its combo.
    public struct Panel: Decodable, Equatable {
        /// How the fare clock stands (ride-box.mjs rideLook): over half left, under half, the last
        /// seconds, or past it.
        public enum Level: String, Decodable, Equatable { case cool, warm, hot, late }
        /// A rider is in the car: the ride box shows.
        public var ride: Bool
        /// What this ride pays now, in whole dollars as the game writes it ("$33"), and its cents.
        public var cash: String?
        public var cents: Int?
        /// The fare clock ("0:54").
        public var clock: String?
        /// "×1.5": the combo times the rides in a row (hidden at ×1 in a ride box; nil with no rider and no combo).
        public var combo: String?
        public var times: Double
        public var level: Level?
        /// The bar's length: the clock left of the ride's whole clock, 0 to 1.
        public var share: Double?
        /// The money just jumped up or down by a dollar or more ("up", "down"): the game pops it.
        public var pop: String?
        /// The move just made ("Drift · ×2", "Crash · combo lost"), or "".
        public var move: String
        /// The kind of rider, for the first seconds of the ride ("Founder on a call").
        public var mood: String?

        /// The combo's colour class (ride-box.mjs `'combo x' + Math.min(4, Math.floor(m))`): 1 grey, 2 to 4 gold.
        public var comboClass: Int { min(4, max(1, Int(times.rounded(.down)))) }
        /// The ride box hides its combo at ×1 (`.combo[data-times="1"]{display:none}`).
        public var showsCombo: Bool { combo != nil && (!ride || times != 1) }
    }
    /// The film caption: who speaks ("Tourist") and their line, in its quotation marks.
    public struct Caption: Decodable, Equatable {
        public var who: String
        public var text: String
    }
    /// The tip popping: "+$12.40", and under it the bump meter's result ("No bumps · tip $10") or
    /// "Tip · fare $40.12" ("Fare paid" with no tip), with the notes that fly off it; `face`: the
    /// rider's face on the bump meter as they got out (bumps/faces.mjs), nil without one.
    public struct Tip: Decodable, Equatable {
        public var text: String
        public var small: String
        public var face: String?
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
    /// The note at the top a shift ends with when the player is not at the wheel of a standing cab
    /// (sticky/index.js showFinishNote): "Shift", "Shift total $41", "3 fares · New best!".
    public struct Note: Decodable, Equatable {
        public var kicker: String?
        public var title: String
        public var line: String
        public var cents: Int
        public var count: Int
        public var isBest: Bool
    }
    public var panel: Panel?
    public var caption: Caption?
    public var tip: Tip?
    public var rating: Rating?
    public var next: Next?
    /// The meter's flag-down flourish (its glow, 1.2 s from the rider's line).
    public var flourish: Bool
    public var note: Note?

    /// Nothing of the run shows.
    public var isEmpty: Bool { panel == nil && caption == nil && tip == nil && rating == nil && next == nil && !flourish && note == nil }

    /// What VoiceOver hears of a piece when it first shows (DriveLoop speaks each once).
    public static func speech(caption: Caption) -> String { "\(caption.who): \(caption.text)" }
    public static func speech(tip: Tip) -> String { "\(tip.text) · \(tip.small)" }
    public static func speech(rating: Rating) -> String { "\(rating.count) of 5 stars · \(rating.word)" }
    public static func speech(note: Note) -> String { "\(note.title) · \(note.line)" }
}

/// The run's end card (sticky/index.js endShift), in the game's words: "2 fares · 6:40", "Shift
/// total $153", "New best!" or "Best $212", and each fare's pay ("$57 ×2  ·  $96", nil for one
/// fare); with the cents, the fares and the seconds it took, and whether it is the best the device
/// has kept.
public struct FareRunCard: Decodable, Equatable {
    public var line: String
    public var title: String
    public var best: String
    public var fares: String?
    public var cents: Int
    public var count: Int
    public var seconds: Double
    public var isBest: Bool

    public init(line: String, title: String, best: String, fares: String?, cents: Int, count: Int, seconds: Double, isBest: Bool) {
        self.line = line; self.title = title; self.best = best; self.fares = fares
        self.cents = cents; self.count = count; self.seconds = seconds; self.isBest = isBest
    }
}
