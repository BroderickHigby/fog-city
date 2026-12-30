import Foundation

/// The NOS's own sound for one display frame (DriveCore.nosVoice, core/nos-voice.mjs): what the web
/// game's nos-sound.mjs has made so far, run by the core on a stand-in each frame on what race/index.js
/// nos() tells it: a fresh burst's bang, a queued burst's surge, a dry click for a press on an empty
/// meter, the purge as a burst ends, and the jet that burns while one does. Counts only go up, so a
/// new one is a sound to start now, however many frames the app skipped.
public struct NosVoice: Equatable {
    /// The sounds the app plays (scene.json audio.nos, rendered by the game's own code:
    /// tools/capture-nos-sound.mjs): the one-shots, then the jet's start and its loop.
    public static let sounds = ["bang", "surge", "click", "purge", "jet", "jet-loop"]
    /// How many of `sounds`, from the first, are one-shots (the bangs', surges', clicks' and purges' counts start them).
    public static let oneShots = 4
    /// Numbers the bridge packs (core/bridge.mjs NOS_VOICE).
    public static let count = 7
    /// nos-sound.mjs stopJet: the jet's level falls `setTargetAtTime(0, t, 0.05)` and its sources stop at `t + 0.35`.
    public static let fadeTau = 0.05
    public static let stopAfter = 0.35

    public var bangs: Int
    public var surges: Int
    public var clicks: Int
    public var purges: Int
    /// Jets started so far, whether one burns now (else it fades), and when the last began after its frame (s).
    public var jets: Int
    public var burning: Bool
    public var jetDelay: Double

    public init(bangs: Int = 0, surges: Int = 0, clicks: Int = 0, purges: Int = 0, jets: Int = 0, burning: Bool = false, jetDelay: Double = 0) {
        self.bangs = bangs
        self.surges = surges
        self.clicks = clicks
        self.purges = purges
        self.jets = jets
        self.burning = burning
        self.jetDelay = jetDelay
    }

    /// The voice from the bridge's numbers (core/bridge.mjs nosVoice); nil for any other count.
    public init?(packed: [Double]) {
        guard packed.count == NosVoice.count else { return nil }
        var whole: [Int] = []
        for i in 0..<5 { whole.append(Int(packed[i].rounded())) }
        self.init(bangs: whole[0], surges: whole[1], clicks: whole[2], purges: whole[3], jets: whole[4], burning: packed[5] > 0.5, jetDelay: packed[6])
    }

    /// Back to the numbers the bridge packs.
    public var packed: [Double] {
        [Double(bangs), Double(surges), Double(clicks), Double(purges), Double(jets), burning ? 1 : 0, jetDelay]
    }

    /// The one-shots' counts, in `sounds` order.
    public var shots: [Int] { [bangs, surges, clicks, purges] }
}

/// The game's NOS sounds played as its Web Audio graph plays them, on an audio render thread: each new
/// bang, surge, click or purge its sound from the first frame; a new jet its start after its delay and
/// then its loop, round and round, until the core says it no longer burns, when its level falls with
/// NosVoice.fadeTau (sample by sample, as setTargetAtTime does) and it stops NosVoice.stopAfter on. A
/// jet started while the last still fades plays beside it, as the game's new nodes do. `sounds` are
/// NosVoice.sounds' stereo clips ([left, right]; an empty one stays silent), at `clipRate`. The first
/// voice set is where it begins: what was made before it is not played. `set` is called on the main
/// thread once a frame, `render` on the audio thread.
public final class NosMixer {
    public let sampleRate: Double
    private let sounds: [[[Float]]]
    private let step: Double
    /// Shared with the render thread: the voice's numbers, a master level, and whether a voice was set yet.
    private let shared: UnsafeMutablePointer<Double>
    private static let sharedCount = NosVoice.count + 2
    private var seen: [Int] = Array(repeating: 0, count: NosVoice.oneShots)
    private var seenJets = 0
    private var primed = false
    // (the voices playing: preallocated, so the render thread allocates nothing)
    private static let shotSlots = 8, jetSlots = 2
    private var shotSound = Array(repeating: -1, count: NosMixer.shotSlots)
    private var shotAt = Array(repeating: 0.0, count: NosMixer.shotSlots)
    private var jetOn = Array(repeating: false, count: NosMixer.jetSlots)
    private var jetWait = Array(repeating: 0.0, count: NosMixer.jetSlots)
    private var jetAt = Array(repeating: 0.0, count: NosMixer.jetSlots)
    private var jetLooping = Array(repeating: false, count: NosMixer.jetSlots)
    private var jetLevel = Array(repeating: 1.0, count: NosMixer.jetSlots)
    private var jetFading = Array(repeating: false, count: NosMixer.jetSlots)
    private var jetStopIn = Array(repeating: 0.0, count: NosMixer.jetSlots)
    private var newest = -1

    public init(sounds: [[[Float]]], clipRate: Double, sampleRate: Double) {
        let n = NosVoice.sounds.count
        self.sounds = (0..<n).map { (i: Int) -> [[Float]] in
            guard i < sounds.count, sounds[i].count == 2, sounds[i][0].count == sounds[i][1].count else { return [[], []] }
            return sounds[i]
        }
        let outRate = sampleRate > 0 ? sampleRate : 48_000
        self.sampleRate = outRate
        step = (clipRate > 0 ? clipRate : 48_000) / outRate
        shared = UnsafeMutablePointer<Double>.allocate(capacity: NosMixer.sharedCount)
        shared.initialize(repeating: 0, count: NosMixer.sharedCount)
        shared[NosVoice.count] = 1
    }

    deinit { shared.deallocate() }

    /// Whether every sound has its clip.
    public var hasSounds: Bool { sounds.allSatisfy { !$0[0].isEmpty } }

    /// The frame's voice (main thread), and a master level (the app's own mute: 0 cuts).
    public func set(_ voice: NosVoice, master: Double = 1) {
        for (i, v) in voice.packed.enumerated() { shared[i] = v.isFinite ? v : 0 }
        shared[NosVoice.count] = master.isFinite ? master : 1
        shared[NosVoice.count + 1] = 1
    }

    /// How many voices play now (one-shots and jets), for the tests.
    public var playing: Int { shotSound.filter { $0 >= 0 }.count + jetOn.filter { $0 }.count }

    /// One clip's sample at a place (frames, fractional), linearly between its neighbours; 0 past its end.
    @inline(__always)
    private func sample(_ clip: [Float], _ p: Double) -> Double {
        let k = Int(p)
        guard k >= 0, k < clip.count else { return 0 }
        let a = Double(clip[k]), b = k + 1 < clip.count ? Double(clip[k + 1]) : 0
        return a + (b - a) * (p - Double(k))
    }

    /// The jet's sample: its start runs on into its loop, and the loop into itself (one stretch of the same jet).
    @inline(__always)
    private func jetSample(_ clip: [Float], _ loop: [Float], _ p: Double) -> Double {
        let k = Int(p)
        guard k >= 0, k < clip.count else { return 0 }
        let a = Double(clip[k]), b = k + 1 < clip.count ? Double(clip[k + 1]) : (loop.isEmpty ? 0 : Double(loop[0]))
        return a + (b - a) * (p - Double(k))
    }

    private func startShot(_ sound: Int) {
        var slot = 0
        for i in 0..<NosMixer.shotSlots where shotSound[i] < 0 { slot = i; break }
        if shotSound[slot] >= 0 {
            // (all taken: the one furthest on gives way)
            var far = 0.0
            for i in 0..<NosMixer.shotSlots where shotAt[i] > far { far = shotAt[i]; slot = i }
        }
        shotSound[slot] = sound
        shotAt[slot] = 0
    }

    /// `frames` samples of the NOS's sounds added to `left` and `right` (render thread).
    public func render(frames: Int, left: UnsafeMutablePointer<Float>, right: UnsafeMutablePointer<Float>) {
        if shared[NosVoice.count + 1] > 0 {
            let jets = Int(shared[4].rounded())
            if primed {
                for i in 0..<NosVoice.oneShots where Int(shared[i].rounded()) > seen[i] { startShot(i) }
                if jets > seenJets {
                    // (a new jet: in a slot of its own, the newest; one that still burns fades beside it)
                    var slot = 0
                    for j in 0..<NosMixer.jetSlots where !jetOn[j] { slot = j; break }
                    if jetOn[slot] { slot = newest == 0 ? 1 : 0 }
                    jetOn[slot] = true
                    jetWait[slot] = max(0, shared[6])
                    jetAt[slot] = 0
                    jetLooping[slot] = false
                    jetLevel[slot] = 1
                    jetFading[slot] = false
                    jetStopIn[slot] = NosVoice.stopAfter
                    newest = slot
                }
            }
            primed = true
            for i in 0..<NosVoice.oneShots { seen[i] = Int(shared[i].rounded()) }
            seenJets = jets
            if shared[5] <= 0.5 {
                for j in 0..<NosMixer.jetSlots where jetOn[j] { jetFading[j] = true }
            }
        }
        let master = shared[NosVoice.count]
        let tick = 1 / sampleRate
        let fall = exp(-1 / (NosVoice.fadeTau * sampleRate))
        let attack = sounds[4], loop = sounds[5]
        for f in 0..<frames {
            var l = 0.0, r = 0.0
            for i in 0..<NosMixer.shotSlots where shotSound[i] >= 0 {
                let clip = sounds[shotSound[i]]
                l += sample(clip[0], shotAt[i])
                r += sample(clip[1], shotAt[i])
                shotAt[i] += step
                if shotAt[i] >= Double(clip[0].count) { shotSound[i] = -1 }
            }
            for j in 0..<NosMixer.jetSlots where jetOn[j] {
                if jetWait[j] > 0 {
                    jetWait[j] -= tick
                    if jetFading[j] { jetOn[j] = false }
                    continue
                }
                if jetFading[j] {
                    jetLevel[j] *= fall
                    jetStopIn[j] -= tick
                    if jetStopIn[j] <= 0 { jetOn[j] = false; continue }
                }
                let clip = jetLooping[j] ? loop : attack
                guard !clip[0].isEmpty else { jetOn[j] = false; continue }
                l += jetSample(clip[0], loop[0], jetAt[j]) * jetLevel[j]
                r += jetSample(clip[1], loop[1], jetAt[j]) * jetLevel[j]
                jetAt[j] += step
                let length = Double(clip[0].count)
                if jetAt[j] >= length {
                    jetAt[j] -= length
                    if !jetLooping[j] { jetLooping[j] = !loop[0].isEmpty }
                    if loop[0].isEmpty { jetOn[j] = false }
                }
            }
            left[f] += Float(l * master)
            right[f] += Float(r * master)
        }
    }
}
