import Foundation

/// The end of a race as the web game's finish/ shows it (waterfront/finish/index.js show, look.mjs
/// finishLook): the place large in the middle of the picture in its colour, its suffix raised, what it
/// paid under it, confetti from both lower corners and the crowd's cheer, for SHOW_S (3.2 s). While it
/// stands the race's own banner, the finish note and the race's caption wait (the game's
/// `body.finish-show` hides them: "one voice at a time"). First, second and third get more of all of
/// it. The drive core says when, with a 'finish-show' event; this is that event, and how the place and
/// its money line move as index.js animates them.
public struct FinishShow: Equatable {
    public var place: Int
    /// The place as a number ("1") and its suffix ("st"), which the game raises.
    public var number: String
    public var suffix: String
    /// The place's colour: gold for first, silver for second, bronze for third, white after.
    public var color: String
    /// The confetti's colours: piece k is colors[k % count].
    public var colors: [String]
    /// How many pieces of confetti fly (90 for first, 64, 56, then 34).
    public var pieces: Int
    /// "top" for first to third, else "home".
    public var rank: String
    /// The crowd's cue: "finish-triumph", "finish-podium" or "finish-home" (a file of the scene's audio.finish).
    public var score: String
    /// What it paid ("+$1,000"), or "" for nothing.
    public var pay: String
    /// How long the place stands (finish/look.mjs SHOW_S).
    public var seconds: Double
    /// Seconds since it came, on the drive's own clock (held while the drive is paused).
    public var elapsed: Double = 0
    /// Which show of the drive this is (index.js `shown`), so that a view can tell a new one from the last.
    public var serial: Int = 0

    /// From the core's 'finish-show' event; nil for any other event.
    public init?(_ event: DriveEvent) {
        guard event.type == "finish-show", let place = event.place, let number = event.number, let seconds = event.seconds, seconds > 0 else { return nil }
        self.place = place
        self.number = number
        self.suffix = event.suffix ?? ""
        self.color = event.color ?? "#ffffff"
        self.colors = event.colors ?? []
        self.pieces = max(0, event.pieces ?? 0)
        self.rank = event.rank ?? "home"
        self.score = event.score ?? ""
        self.pay = event.pay ?? ""
        self.seconds = seconds
    }

    /// Whether it still stands.
    public var standing: Bool { elapsed < seconds }

    /// The whole layer's opacity (index.js: `layer.animate([{ opacity: 1 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }],
    /// { duration: SHOW_S * 1000 })`, linear): whole until 0.88 of its time, then gone by its end.
    public var opacity: Double {
        let p = elapsed / seconds
        if p <= 0.88 { return 1 }
        return max(0, 1 - (p - 0.88) / 0.12)
    }

    /// The place's scale and opacity: index.js `place.animate([{ transform: 'scale(2.6)', opacity: 0 }, { transform:
    /// 'scale(.92)', opacity: 1, offset: 0.7 }, { transform: 'scale(1)', opacity: 1 }], { duration: 340, easing:
    /// 'ease-out' })`: it lands. Not with Reduce Motion (`if (!still?.matches)`): then it simply stands.
    public func placeLook(still: Bool) -> (scale: Double, opacity: Double) {
        guard !still, elapsed < 0.34 else { return (1, 1) }
        let p = CubicBezier.easeOut.y(atX: max(0, elapsed) / 0.34)
        if p < 0.7 {
            let k = p / 0.7
            return (2.6 + (0.92 - 2.6) * k, k)
        }
        let k = (p - 0.7) / 0.3
        return (0.92 + (1 - 0.92) * k, 1)
    }

    /// The money line's rise (points below its place, the game's px) and opacity: index.js `pay.animate([{ opacity: 0,
    /// transform: 'translateY(16px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 420, fill: 'both',
    /// easing: 'ease-out' })`. Not with Reduce Motion.
    public func payLook(still: Bool) -> (drop: Double, opacity: Double) {
        guard !still else { return (0, 1) }
        let p = CubicBezier.easeOut.y(atX: min(1, max(0, (elapsed - 0.42) / 0.26)))
        return (16 * (1 - p), p)
    }
}

/// A CSS cubic-bezier timing function: the curve from (0, 0) to (1, 1) through (x1, y1) and (x2, y2),
/// asked for its y at an x, as browsers solve it (WebKit's UnitBezier: Newton's method, then halving).
public struct CubicBezier: Equatable {
    public var x1: Double, y1: Double, x2: Double, y2: Double
    public init(_ x1: Double, _ y1: Double, _ x2: Double, _ y2: Double) {
        self.x1 = x1; self.y1 = y1; self.x2 = x2; self.y2 = y2
    }
    /// CSS's `ease-out`.
    public static let easeOut = CubicBezier(0, 0, 0.58, 1)

    private func sample(_ a: Double, _ b: Double, _ t: Double) -> Double {
        // (3(1-t)²t·a + 3(1-t)t²·b + t³)
        let u = 1 - t
        return 3 * u * u * t * a + 3 * u * t * t * b + t * t * t
    }
    private func slopeX(_ t: Double) -> Double {
        let u = 1 - t
        return 3 * u * u * x1 + 6 * u * t * (x2 - x1) + 3 * t * t * (1 - x2)
    }
    /// The curve's parameter where its x is `x` (0...1).
    public func t(atX x: Double) -> Double {
        var t = x
        for _ in 0..<8 {
            let err = sample(x1, x2, t) - x
            if abs(err) < 1e-7 { return t }
            let d = slopeX(t)
            if abs(d) < 1e-6 { break }
            t -= err / d
        }
        var lo = 0.0, hi = 1.0
        t = x
        for _ in 0..<60 {
            let v = sample(x1, x2, t)
            if abs(v - x) < 1e-7 { return t }
            if v < x { lo = t } else { hi = t }
            t = (lo + hi) / 2
        }
        return t
    }
    /// y at x (x clamped to 0...1).
    public func y(atX x: Double) -> Double {
        if x <= 0 { return 0 }
        if x >= 1 { return 1 }
        return sample(y1, y2, t(atX: x))
    }
}

/// One piece of the confetti as index.js's `confetti(look)` throws it, in the picture's own pixels (y down):
/// from just outside a lower corner, up over the place, then down out through the bottom.
public struct ConfettiPiece: Equatable {
    /// From the left corner (even pieces) or the right.
    public var left: Bool
    public var x0: Double, y0: Double
    /// The top of its flight, at 0.3 of its time.
    public var x1: Double, y1: Double
    /// How far it drifts sideways as it falls.
    public var drift: Double
    /// Its spin over the flight, degrees (± 400 to 1,100).
    public var turn: Double
    /// Its flight, seconds, and when it starts.
    public var duration: Double, delay: Double
    public var color: String
}

/// Where a piece is: its place (px, y down), its spin (degrees, clockwise as seen) and its flip about the
/// picture's (1, 0.4) axis (degrees: CSS `rotate3d(1,.4,0,a)`).
public struct ConfettiPose: Equatable {
    public var x: Double, y: Double, spin: Double, flip: Double
}

/// index.js confetti(look): `look.pieces` of `look.colors`, from both lower corners, up over the place and
/// down through the picture; each a keyframed flight (`cubic-bezier(.1,.7,.4,1)` up to its top at 0.3,
/// `cubic-bezier(.4,0,.8,.6)` down), its delay and length random, filling both ends.
public enum FinishConfetti {
    public static let rise = CubicBezier(0.1, 0.7, 0.4, 1)
    public static let fall = CubicBezier(0.4, 0, 0.8, 0.6)
    /// A piece's size in the game (`width: clamp(11px, 1.1vw, 20px); aspect-ratio: 2/3`), px of a picture `width` wide.
    public static func pieceWidth(_ width: Double) -> Double { min(20, max(11, width * 0.011)) }

    /// The pieces for a show over a picture `w` by `h` px, drawing as index.js draws Math.random(): y0, reach, y1,
    /// drift, the spin's sign and size, the flight's length and its delay, in that order.
    public static func pieces<R: RandomNumberGenerator>(for show: FinishShow, width w: Double, height h: Double, using random: inout R) -> [ConfettiPiece] {
        var out: [ConfettiPiece] = []
        out.reserveCapacity(show.pieces)
        for k in 0..<show.pieces {
            let left = k % 2 == 0
            let x0 = left ? -20 : w + 20
            let y0 = h * (0.62 + 0.2 * Double.random(in: 0..<1, using: &random))
            let reach = w * (0.12 + 0.62 * Double.random(in: 0..<1, using: &random))
            let x1 = left ? reach : w - reach
            let y1 = h * (0.02 + 0.4 * Double.random(in: 0..<1, using: &random))
            let drift = (Double.random(in: 0..<1, using: &random) - 0.5) * w * 0.12
            let sign: Double = Double.random(in: 0..<1, using: &random) < 0.5 ? -1 : 1
            let turn = sign * (400 + 700 * Double.random(in: 0..<1, using: &random))
            let color = show.colors.isEmpty ? show.color : show.colors[k % show.colors.count]
            let duration = (show.seconds - 0.35) * (0.75 + 0.25 * Double.random(in: 0..<1, using: &random))
            let delay = 0.22 * Double.random(in: 0..<1, using: &random)
            out.append(ConfettiPiece(left: left, x0: x0, y0: y0, x1: x1, y1: y1, drift: drift, turn: turn, duration: duration, delay: delay, color: color))
        }
        return out
    }

    /// Where the piece is `t` s after the show began, in a picture `h` px tall (it falls to 30 px past its bottom).
    public static func pose(_ p: ConfettiPiece, at t: Double, height h: Double) -> ConfettiPose {
        let progress = p.duration > 0 ? min(1, max(0, (t - p.delay) / p.duration)) : 1
        if progress < 0.3 {
            let k = rise.y(atX: progress / 0.3)
            return ConfettiPose(x: p.x0 + (p.x1 - p.x0) * k, y: p.y0 + (p.y1 - p.y0) * k, spin: p.turn * 0.4 * k, flip: p.turn * 0.5 * k)
        }
        let k = fall.y(atX: (progress - 0.3) / 0.7)
        let x = p.x1 + p.drift * k, y = p.y1 + (h + 30 - p.y1) * k
        return ConfettiPose(x: x, y: y, spin: p.turn * (0.4 + 0.6 * k), flip: p.turn * (0.5 + 1.1 * k))
    }
}

/// A small seeded generator (SplitMix64), so that a show's confetti can be thrown again the same.
public struct SeededRandom: RandomNumberGenerator {
    private var state: UInt64
    public init(seed: UInt64) { state = seed }
    public mutating func next() -> UInt64 {
        state &+= 0x9E37_79B9_7F4A_7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }
}
