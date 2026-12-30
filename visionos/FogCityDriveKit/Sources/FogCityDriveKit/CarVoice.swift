import Foundation

/// The cab's own sound for one display frame (DriveCore.carVoice, core/car-voice.mjs): what the web
/// game's car-sound.mjs asks of the sound bank's loops (the taxi's motor and asphalt under
/// drive-sound.mjs SoftElectricDrive, a race's NOS 'pressure' and a wet road's 'spray'), each as a
/// Web Audio param's target and time constant, and of the gains they play through: the drive's
/// output (motor and asphalt) and the car's bus, which steps back under Bay FM's music and its host.
public struct CarVoice: Equatable {
    /// One loop: its level and playback rate targets with their time constants (s), and its take
    /// (sources started so far: a new one plays the loop again from its first frame, from level 0).
    public struct Loop: Equatable {
        public var level: Double
        public var levelTau: Double
        public var rate: Double
        public var rateTau: Double
        public var take: Int

        public init(level: Double = 0, levelTau: Double = 0, rate: Double = 1, rateTau: Double = 0, take: Int = 0) {
            self.level = level
            self.levelTau = levelTau
            self.rate = rate
            self.rateTau = rateTau
            self.take = take
        }
    }

    /// The loops, in the order the core packs them (core/car-voice.mjs CAR_LOOPS); the first two play
    /// through the drive's output, all of them through the bus.
    public static let clips = ["motor", "asphalt", "pressure", "spray"]
    /// How many of `clips`, from the first, play through the drive's output.
    public static let driven = 2
    /// Numbers a loop takes in the packed voice, and the chain's after the loops (core/bridge.mjs CAR_VOICE).
    public static let stride = 5
    public static let chainCount = 4
    public static var count: Int { clips.count * stride + chainCount }
    /// sound-bank.mjs rollingEffect: a loop it fades out (`setTargetAtTime(0, t, .025)`) it stops this long after (`src.stop(t + .15)`).
    public static let stopAfter = 0.15

    public var loops: [Loop]
    /// The drive's output gain target and its time constant (0 before the drive's first frame).
    public var drive: Double
    public var driveTau: Double
    /// The car's bus target and its time constant.
    public var bus: Double
    public var busTau: Double

    public init(loops: [Loop] = CarVoice.clips.map { _ in Loop() }, drive: Double = 0, driveTau: Double = 0, bus: Double = 1, busTau: Double = 0) {
        self.loops = loops
        self.drive = drive
        self.driveTau = driveTau
        self.bus = bus
        self.busTau = busTau
    }

    /// The voice from the bridge's numbers (core/bridge.mjs carVoice); nil for any other count.
    public init?(packed: [Double]) {
        guard packed.count == CarVoice.count else { return nil }
        var loops: [Loop] = []
        for i in 0..<CarVoice.clips.count {
            let at = i * CarVoice.stride
            loops.append(Loop(level: packed[at], levelTau: packed[at + 1], rate: packed[at + 2], rateTau: packed[at + 3], take: Int(packed[at + 4].rounded())))
        }
        let chain = CarVoice.clips.count * CarVoice.stride
        self.init(loops: loops, drive: packed[chain], driveTau: packed[chain + 1], bus: packed[chain + 2], busTau: packed[chain + 3])
    }

    /// Back to the numbers the bridge packs.
    public var packed: [Double] {
        var out: [Double] = []
        for loop in loops {
            out.append(loop.level)
            out.append(loop.levelTau)
            out.append(loop.rate)
            out.append(loop.rateTau)
            out.append(Double(loop.take))
        }
        out.append(drive)
        out.append(driveTau)
        out.append(bus)
        out.append(busTau)
        return out
    }
}

/// The game's car loops played as its Web Audio graph plays them, on an audio render thread: each
/// loop a looping buffer source (from its first frame at each new take, its rate set at once) into
/// a gain, every param following its target as setTargetAtTime does, sample by sample
/// (v += (target - v) * (1 - e^(-1 / (tau * rate))); a time constant of 0 sets it at once), a loop
/// faded to nothing stopped CarVoice.stopAfter on; motor and asphalt through the drive's output, all
/// through the car's bus. `clips` in CarVoice.clips order (an empty one stays silent), at `clipRate`.
/// `set` is called on the main thread once a frame, `render` on the audio thread.
public final class CarLoopMixer {
    public let sampleRate: Double
    private let clips: [[Float]]
    private let step: Double
    /// Shared with the render thread: each loop's five numbers, then the chain's four, then a master level.
    private let shared: UnsafeMutablePointer<Double>
    private let sharedCount: Int
    private var position: [Double]
    private var level: [Double]
    private var rate: [Double]
    private var take: [Int]
    private var playing: [Bool]
    private var stopIn: [Double]
    // (this render's targets and pulls: made once, so the render thread allocates nothing)
    private var levelTarget: [Double]
    private var levelPull: [Double]
    private var rateTarget: [Double]
    private var ratePull: [Double]
    private var drive: Double = 0
    private var bus: Double = 1
    private var master: Double = 1

    public init(clips: [[Float]], clipRate: Double, sampleRate: Double) {
        let n = CarVoice.clips.count
        self.clips = (0..<n).map { $0 < clips.count ? clips[$0] : [] }
        let outRate = sampleRate > 0 ? sampleRate : 48_000
        self.sampleRate = outRate
        step = (clipRate > 0 ? clipRate : 48_000) / outRate
        sharedCount = CarVoice.count + 1
        shared = UnsafeMutablePointer<Double>.allocate(capacity: sharedCount)
        shared.initialize(repeating: 0, count: sharedCount)
        let silent = CarVoice().packed
        for (i, v) in silent.enumerated() { shared[i] = v }
        shared[CarVoice.count] = 1
        position = Array(repeating: 0, count: n)
        level = Array(repeating: 0, count: n)
        rate = Array(repeating: 1, count: n)
        take = Array(repeating: 0, count: n)
        playing = Array(repeating: false, count: n)
        stopIn = Array(repeating: -1, count: n)
        levelTarget = Array(repeating: 0, count: n)
        levelPull = Array(repeating: 1, count: n)
        rateTarget = Array(repeating: 1, count: n)
        ratePull = Array(repeating: 1, count: n)
    }

    deinit { shared.deallocate() }

    /// Whether every loop has a clip (with none, the app keeps the drive's synth, as the game does until the bank decodes).
    public var hasClips: Bool { clips.allSatisfy { !$0.isEmpty } }

    /// The frame's voice (main thread), and a master level (1; 0 fades nothing: it cuts, for the app's own mute).
    public func set(_ voice: CarVoice, master: Double = 1) {
        let numbers = voice.packed
        for (i, v) in numbers.enumerated() where i < CarVoice.count { shared[i] = v.isFinite ? v : 0 }
        shared[CarVoice.count] = master.isFinite ? master : 1
    }

    /// One param's per-sample pull toward its target for a time constant (s): 1 sets it at once.
    @inline(__always)
    private func pull(_ tau: Double) -> Double {
        tau > 0 ? 1 - exp(-1 / (tau * sampleRate)) : 1
    }

    /// `frames` samples of the loops' mix written to `out` (render thread).
    public func render(frames: Int, into out: UnsafeMutablePointer<Float>) {
        let n = CarVoice.clips.count
        let chain = n * CarVoice.stride
        let driveTarget = shared[chain], drivePull = pull(shared[chain + 1])
        let busTarget = shared[chain + 2], busPull = pull(shared[chain + 3])
        master = shared[CarVoice.count]
        for i in 0..<n {
            let at = i * CarVoice.stride
            levelTarget[i] = shared[at]
            levelPull[i] = pull(shared[at + 1])
            rateTarget[i] = shared[at + 2]
            ratePull[i] = pull(shared[at + 3])
            let nowTake = Int(shared[at + 4].rounded())
            if nowTake != take[i] {
                // (a new buffer source: from its first frame, its gain from 0, its rate set at once)
                take[i] = nowTake
                position[i] = 0
                level[i] = 0
                rate[i] = rateTarget[i]
                playing[i] = levelTarget[i] > 0
                stopIn[i] = -1
            }
            if playing[i], levelTarget[i] <= 0 {
                // (faded out: stopped CarVoice.stopAfter on, at once if the core says it has stopped)
                if shared[at + 1] <= 0 {
                    playing[i] = false
                    level[i] = 0
                } else if stopIn[i] < 0 {
                    stopIn[i] = CarVoice.stopAfter
                }
            }
        }
        let tick = 1 / sampleRate
        for f in 0..<frames {
            drive += (driveTarget - drive) * drivePull
            bus += (busTarget - bus) * busPull
            var driven = 0.0, direct = 0.0
            for i in 0..<n where playing[i] {
                let clip = clips[i]
                level[i] += (levelTarget[i] - level[i]) * levelPull[i]
                rate[i] += (rateTarget[i] - rate[i]) * ratePull[i]
                if stopIn[i] >= 0 {
                    stopIn[i] -= tick
                    if stopIn[i] <= 0 {
                        playing[i] = false
                        level[i] = 0
                        stopIn[i] = -1
                        continue
                    }
                }
                guard !clip.isEmpty else { continue }
                let count = Double(clip.count)
                let p = position[i]
                let k = Int(p)
                let frac = p - Double(k)
                let a = Double(clip[k % clip.count]), b = Double(clip[(k + 1) % clip.count])
                let sample = (a + (b - a) * frac) * level[i]
                if i < CarVoice.driven { driven += sample } else { direct += sample }
                var next = p + rate[i] * step
                if next >= count { next = next.truncatingRemainder(dividingBy: count) }
                position[i] = next
            }
            out[f] = Float((driven * drive + direct) * bus * master)
        }
    }
}
