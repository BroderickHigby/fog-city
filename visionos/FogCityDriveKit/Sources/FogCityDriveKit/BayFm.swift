import Foundation

/// Bay FM's host as the web game runs it (visionos/core/bay-fm.mjs): the game's own radio host
/// (waterfront/radio-host.mjs), city guide (bay-fm/city-guide.mjs) and voice budget
/// (voice-budget.mjs) decide when a line starts, on a stand-in audio graph that plays nothing and
/// remembers each thing the host asks of it. Those asks come here as `Call`s for the app to play on
/// its own engine: the music's level and the voice's (Web Audio AudioParams, `Level`), and a line's
/// recording started and stopped.
public enum BayFm {
    /// Bits of the bridge's bayFm flags (bridge.mjs BAY_FM_FLAGS).
    public struct Flags: OptionSet, Equatable {
        public let rawValue: Int
        public init(rawValue: Int) { self.rawValue = rawValue }
        /// The radio's clock runs (not while the drive is paused: the audio holds then, as a suspended context's).
        public static let running = Flags(rawValue: 1)
        /// The host's voice is chosen on (the game's bayFmVoice).
        public static let voice = Flags(rawValue: 2)
        /// Bay FM's music is chosen on (bayFmOn).
        public static let music = Flags(rawValue: 4)
        public static let muted = Flags(rawValue: 8)
        /// The app is away (the game's document.hidden).
        public static let hidden = Flags(rawValue: 16)
        /// The music is playing now.
        public static let playing = Flags(rawValue: 32)
        /// The game's voices switch is turned off (voices/switch.mjs, kept under "fogcity.voices.v1").
        public static let voicesOff = Flags(rawValue: 64)
    }

    /// What the app tells the host each frame: the choices, and the music's player as it stands.
    public struct Radio: Equatable {
        public var voice = true
        /// The game's one switch for every spoken line (voices/switch.mjs voicesOn): on unless turned off.
        public var voices = true
        public var music = false
        public var muted = false
        public var hidden = false
        public var playing = false
        /// The music's place in its song and the song's length, seconds.
        public var at: Double = 0
        public var length: Double = 0
        /// The chosen host's id (the game's bayFmHost).
        public var host = "a"
        public init() {}

        public func flags(running: Bool) -> Flags {
            var f: Flags = []
            if running { f.insert(.running) }
            if voice { f.insert(.voice) }
            if music { f.insert(.music) }
            if muted { f.insert(.muted) }
            if hidden { f.insert(.hidden) }
            if playing { f.insert(.playing) }
            if !voices { f.insert(.voicesOff) }
            return f
        }
    }

    /// One thing the host asked of the audio graph. `node`: "music" (the music's gain), "voice" (the
    /// host's gain) or "source" (a line's recording). For a gain, `call` is "value" (set now), "target"
    /// (setTargetAtTime: `value` approached from `at` with the time constant `tau`), "set"
    /// (setValueAtTime) or "cancel" (cancelScheduledValues from `at`); for a source "start" (`clip`
    /// from `at`, `seconds` long), "stop" (at `at`) or "ended" (it played out or stopped at `at`).
    /// Times are on the radio's clock.
    public struct Call: Decodable, Equatable {
        public struct Clip: Decodable, Equatable, Hashable {
            public var host: String
            public var id: String
        }
        public var node: String
        public var call: String
        public var at: Double
        public var value: Double?
        public var tau: Double?
        public var source: Int?
        public var clip: Clip?
        public var seconds: Double?
    }

    /// The line on air (radio-host.mjs onLine): the place's line or a general one, its spoken length,
    /// and whether it is a recording or a caption only.
    public struct Line: Decodable, Equatable {
        public var id: String
        public var kind: String
        public var place: String?
        public var text: String
        public var seconds: Double
        public var voiced: Bool
        public var source: String
        public var host: String
    }

    /// The caption the game shows while a line is on air (menu-starts/grid.js: "BAY FM · <PLACE>", then the line).
    public struct Caption: Decodable, Equatable {
        public var title: String
        public var text: String
    }

    /// What one frame of the host brought: the radio's clock then, its calls, the line on air.
    public struct Frame: Decodable, Equatable {
        public var clock: Double
        public var calls: [Call]
        public var line: Line?
        public var caption: Caption?

        /// This frame and a later one as one: the calls of both in order, the later one's clock and line.
        public func followed(by later: Frame) -> Frame {
            Frame(clock: later.clock, calls: calls + later.calls, line: later.line, caption: later.caption)
        }
    }

    /// An AudioParam as Web Audio runs it, for the calls the host makes of one: a value set now or at
    /// a time, a target approached exponentially from a time (v = target + (v0 - target) e^(-(t - t0) / tau)),
    /// and what is scheduled from a time on taken back.
    public struct Level: Equatable {
        struct Event: Equatable {
            var target: Bool
            var value: Double
            var at: Double
            var tau: Double
        }
        /// The value at `time`, approaching `toward` (with `tau`) from then, before any event left.
        private var value: Double
        private var time: Double = -.infinity
        private var toward: (value: Double, tau: Double)?
        private var events: [Event] = []

        public init(_ value: Double) { self.value = value }

        public static func == (a: Level, b: Level) -> Bool {
            a.value == b.value && a.time == b.time && a.toward?.value == b.toward?.value && a.toward?.tau == b.toward?.tau && a.events == b.events
        }

        /// Takes one of the host's calls for this gain.
        public mutating func apply(_ call: Call) {
            switch call.call {
            case "value", "set":
                insert(Event(target: false, value: call.value ?? value, at: call.at, tau: 0))
            case "target":
                insert(Event(target: true, value: call.value ?? value, at: call.at, tau: max(call.tau ?? 0, 1e-6)))
            case "cancel":
                events.removeAll { $0.at >= call.at }
            default:
                break
            }
        }

        /// (events in time order; one at the same time as another goes after it, as Web Audio orders them)
        private mutating func insert(_ event: Event) {
            let index = events.firstIndex { $0.at > event.at } ?? events.count
            events.insert(event, at: index)
        }

        /// The state carried to `t` from (value, time, toward).
        private static func carried(_ value: Double, from time: Double, toward: (value: Double, tau: Double)?, to t: Double) -> Double {
            guard let toward, t > time, time.isFinite else { return value }
            return toward.value + (value - toward.value) * exp(-(t - time) / toward.tau)
        }

        /// The value at `t`.
        public func value(at t: Double) -> Double {
            var v = value, from = time, aim = toward
            for e in events where e.at <= t {
                v = Level.carried(v, from: from, toward: aim, to: e.at)
                from = e.at
                if e.target { aim = (e.value, e.tau) } else { v = e.value; aim = nil }
            }
            return Level.carried(v, from: from, toward: aim, to: t)
        }

        /// Folds the events up to `t` into the state, so that the list stays short (the value at any
        /// time from `t` on is unchanged).
        public mutating func settle(upTo t: Double) {
            while let e = events.first, e.at <= t {
                value = Level.carried(value, from: time, toward: toward, to: e.at)
                time = e.at
                if e.target { toward = (e.value, e.tau) } else { value = e.value; toward = nil }
                events.removeFirst()
            }
        }
    }
}
