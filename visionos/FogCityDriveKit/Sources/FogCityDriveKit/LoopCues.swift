import Foundation

/// The loops' sounds of a display frame (DriveCore.loopCues, core/loop-sounds.mjs): the web game's
/// waterfront/loop-sounds, whose schedule says when each of the flow chain's cues plays (a wooden tick for
/// each move, a step higher with each multiplier; the lift when the multiplier rises; a lost chain's fall;
/// the bank's keys and sparkle), and the controller's pulse at a bank while the player drives with it.
/// Each cue is a clip of the scene's audio.loop, the game's score as its own cue player renders it
/// (tools/capture-loop-sounds.mjs), named `<id>-<p>`, to play `delay` seconds after the frame; each pulse
/// is played `at` seconds after it, as the game's pad.js plays `dual-rumble`.
public struct LoopCues: Equatable {
    public struct Cue: Equatable {
        public var id: String
        public var p: Int
        /// Seconds after the frame the cue starts (the schedule sets a cue up to 0.3 s ahead).
        public var delay: Double
        /// The clip in the scene's audio.loop.
        public var clip: String { "\(id)-\(p)" }
    }

    public struct Pulse: Equatable {
        /// Seconds after the frame.
        public var at: Double
        public var pulse: RumblePulse
    }

    /// The cues by number, as the core packs them (core/loop-sounds.mjs LOOP_CUES: score.mjs CUE_IDS).
    public static let ids = ["tick", "lift", "loss", "bank", "gig", "rank", "district", "find", "set", "ping"]
    /// Numbers a row (core/bridge.mjs LOOP_ROW).
    public static let row = 5

    public var cues: [Cue] = []
    public var pulses: [Pulse] = []

    public init() {}

    /// The bridge's rows: a cue [0, its number in `ids`, p, delay, 0], a pulse [1, at, ms, strong, weak].
    public init(packed: [Double]) {
        var k = 0
        while k + LoopCues.row <= packed.count {
            let kind: Double = packed[k]
            if kind == 0 {
                let n: Int = Int(packed[k + 1])
                if n >= 0, n < LoopCues.ids.count {
                    cues.append(Cue(id: LoopCues.ids[n], p: Int(packed[k + 2]), delay: max(0, packed[k + 3])))
                }
            } else if kind == 1 {
                let pulse = RumblePulse(duration: packed[k + 2], strong: packed[k + 3], weak: packed[k + 4])
                if pulse.duration > 0 { pulses.append(Pulse(at: max(0, packed[k + 1]), pulse: pulse)) }
            }
            k += LoopCues.row
        }
    }

    public var isEmpty: Bool { cues.isEmpty && pulses.isEmpty }

    /// Another frame's after these (the threaded runner's ticks, joined for the display frame that shows them).
    public mutating func append(_ more: LoopCues) {
        cues += more.cues
        pulses += more.pulses
    }
}

extension RumblePulse {
    /// A pulse of `duration` ms at the two motors' strengths (0...1), as pad.mjs PULSES has them.
    public init(duration: Double, strong: Double, weak: Double) {
        self.duration = max(0, duration)
        self.strong = min(max(strong, 0), 1)
        self.weak = min(max(weak, 0), 1)
    }
}
