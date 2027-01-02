import Foundation

/// The game's free-roam flow card (waterfront/flow/view.js, core/flow-session.mjs createFlowCard): nothing while no
/// chain is alive; with one, the multiplier, the pot, the clock as a bar and the last move by name; when it ends,
/// "Banked $8.40" or "Chain lost" (or "Watch out for people") for a moment. The words are the game's, as its card's
/// text nodes hold them. Read when the frame's flowVersion moves (DriveCore.flowCard()).
public struct FlowCard: Decodable, Equatable {
    /// The card's state (view.js `node.dataset.state`): what it shows.
    public enum State: String, Decodable, Equatable {
        case hidden = "", live, bank, bust, off
    }
    /// A count that moves whenever anything here moves.
    public var version: Int
    /// The card is up (view.js `!node.hidden`).
    public var shown: Bool
    public var state: State
    /// "×3" (the multiplier, .fl-mult), and whether it is ×1 (its `x1` class: grey, not gold)
    public var multiplier: String
    public var x1: Bool
    /// "1,350" (the pot, .fl-pts), with "pts" beside it
    public var points: String
    /// The last move by name and what it added: "Threaded the gap", "+500" (.fl-move)
    public var move: String
    public var gain: String
    /// The clock, 0 to 1 in the game's 40 steps (.fl-bar's scaleX); `held` while a move in progress holds it
    /// (its mint colour, not gold).
    public var bar: Double
    public var held: Bool
    /// The move's name was never shown before (a phone shows it only then).
    public var first: Bool
    /// The end's words: "Best chain: $57", "9 moves · ×4"; "Chain lost", "50 pts gone"; "Watch out for people", "Chain lost"
    public var title: String
    public var sub: String
    /// How many times the multiplier has popped (view.js toggles its `pa`/`pb` class: a 0.34 s pop from 1.32 times
    /// its size) and a move has slid in (`ma`/`mb`: 0.24 s from 8 px to the right): a change starts the animation.
    public var pops: Int
    public var moves: Int

    public init(version: Int, shown: Bool, state: State, multiplier: String, x1: Bool, points: String, move: String, gain: String,
                bar: Double, held: Bool, first: Bool, title: String, sub: String, pops: Int, moves: Int) {
        self.version = version; self.shown = shown; self.state = state; self.multiplier = multiplier; self.x1 = x1
        self.points = points; self.move = move; self.gain = gain; self.bar = bar; self.held = held; self.first = first
        self.title = title; self.sub = sub; self.pops = pops; self.moves = moves
    }

    /// The card's colours (view.js CSS), as hex: its ground rgba(15,26,29,.88), its text, the multiplier's gold
    /// (grey at ×1), the move's mint and its points, the quiet words, the bar's track, gold fill and mint when held,
    /// and the end's title (mint when banked, coral when lost or off).
    public enum Colors {
        public static let ground = "#0f1a1d", groundOpacity = 0.88
        public static let text = "#f8f1df", gold = "#f7c774", grey = "#8b9a9a", mint = "#96f3d1", moveGain = "#d9e0dc"
        public static let quiet = "#a9b6b3", coral = "#ff8a6b", trackOpacity = 0.14
    }

    /// The end's title colour (view.js `[data-state=bank] .fl-msg b` mint, bust and off coral).
    public var titleColor: String { state == .bank ? Colors.mint : Colors.coral }
}
