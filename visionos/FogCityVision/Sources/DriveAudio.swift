import AVFoundation
import FogCityDriveKit

/// The cab's sound: the taxi's soft electric drive hum and tyre bed as the web game plays it
/// (waterfront/drive-sound.mjs, its levels computed by the game's code in the drive core each
/// tick), Bay FM through a light car-radio filter, the city guide's line for each place, and the
/// race's start chimes (the game's own notes, rendered by its code in the drive core).
@MainActor
final class DriveAudio {
    /// Shared with the render thread: target hum Hz, tone gain, tyre gain, tyre cutoff, tone cutoff, master.
    private let params = UnsafeMutablePointer<Float>.allocate(capacity: 6)
    private let engine = AVAudioEngine()
    private let music = AVAudioPlayerNode()
    private let voice = AVAudioPlayerNode()
    private let chime = AVAudioPlayerNode()
    private var chimeFormat: AVAudioFormat?
    private var chimes: [Int: AVAudioPCMBuffer] = [:]
    private let radioFilter = AVAudioUnitEQ(numberOfBands: 2)
    private var hum: AVAudioSourceNode?
    private let tracks: [URL]
    private var track = 0
    private var musicOn = false
    private var voicePlaying = false
    private(set) var started = false

    init(chord: [(ratio: Double, level: Double)], tracks: [URL]) {
        self.tracks = tracks
        params.initialize(repeating: 0, count: 6)
        params[5] = 1
        let format = engine.outputNode.inputFormat(forBus: 0)
        let rate = format.sampleRate > 0 ? format.sampleRate : 48_000
        let mono = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1)!
        let state = HumState(chord: chord.isEmpty ? [(1, 1)] : chord, sampleRate: rate, params: params)
        let node = AVAudioSourceNode(format: mono) { _, _, frameCount, bufferList -> OSStatus in
            state.render(frameCount: Int(frameCount), into: UnsafeMutableAudioBufferListPointer(bufferList))
            return noErr
        }
        hum = node
        engine.attach(node)
        engine.connect(node, to: engine.mainMixerNode, format: mono)
        // light car-radio colour: no deep bass, soft top (the owner: a light effect, never heavy static)
        radioFilter.bands[0].filterType = .highPass
        radioFilter.bands[0].frequency = 160
        radioFilter.bands[0].bypass = false
        radioFilter.bands[1].filterType = .lowPass
        radioFilter.bands[1].frequency = 6_500
        radioFilter.bands[1].bypass = false
        engine.attach(music)
        engine.attach(radioFilter)
        engine.attach(voice)
        engine.connect(music, to: radioFilter, format: nil)
        engine.connect(radioFilter, to: engine.mainMixerNode, format: nil)
        engine.connect(voice, to: engine.mainMixerNode, format: nil)
        engine.attach(chime)
        engine.connect(chime, to: engine.mainMixerNode, format: mono)
        chimeFormat = mono
        music.volume = 0.55
        voice.volume = 1
    }

    /// The rate the chimes are rendered at.
    var sampleRate: Double { chimeFormat?.sampleRate ?? 48_000 }

    /// A start chime's samples (DriveCore.chime): the count's nth note (1...3) or, for 0, Go.
    func setChime(_ n: Int, samples: [Float]) {
        guard let format = chimeFormat, !samples.isEmpty,
              let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: AVAudioFrameCount(samples.count)),
              let channel = buffer.floatChannelData?[0] else { return }
        buffer.frameLength = AVAudioFrameCount(samples.count)
        for (i, v) in samples.enumerated() { channel[i] = v }
        chimes[n] = buffer
    }

    func playChime(_ n: Int) {
        guard started, let buffer = chimes[n] else { return }
        chime.scheduleBuffer(buffer, at: nil, options: .interrupts, completionHandler: nil)
        chime.play()
    }

    deinit { params.deallocate() }

    func start() {
        guard !started else { return }
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
            try AVAudioSession.sharedInstance().setActive(true)
            try engine.start()
            started = true
        } catch {
            started = false
        }
    }

    func stop() {
        music.stop()
        voice.stop()
        chime.stop()
        engine.stop()
        started = false
    }

    /// Paused: the hum fades out; music and voice hold.
    func setPaused(_ paused: Bool) {
        params[5] = paused ? 0 : 1
        if paused { music.pause(); voice.pause() } else {
            if musicOn { music.play() }
            if voicePlaying { voice.play() }
        }
    }

    func update(frame: DriveFrame) {
        params[0] = Float(frame[.humHz])
        params[1] = Float(frame[.humGain])
        params[2] = Float(frame[.tyreGain])
        params[3] = Float(frame[.tyreCutoff])
        params[4] = Float(frame[.toneCutoff])
    }

    func setMusic(_ on: Bool) {
        guard started, on != musicOn else { return }
        musicOn = on
        if on, !tracks.isEmpty {
            if !music.isPlaying { scheduleNext() }
            music.play()
        } else {
            music.pause()
        }
    }

    private func scheduleNext() {
        guard !tracks.isEmpty, let file = try? AVAudioFile(forReading: tracks[track % tracks.count]) else { return }
        track += 1
        music.scheduleFile(file, at: nil, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            Task { @MainActor in
                guard let self, self.musicOn else { return }
                self.scheduleNext()
            }
        }
    }

    /// The city guide's line (Bay FM's host) for a place; the music dips under it.
    func playGuide(_ url: URL) {
        guard started, !voicePlaying, let file = try? AVAudioFile(forReading: url) else { return }
        voicePlaying = true
        music.volume = 0.2
        voice.scheduleFile(file, at: nil, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            Task { @MainActor in
                self?.voicePlaying = false
                self?.music.volume = 0.55
            }
        }
        voice.play()
    }

    var isVoicePlaying: Bool { voicePlaying }
}

/// The hum's oscillators and the tyre bed, on the audio render thread.
private final class HumState {
    let chord: [(ratio: Double, level: Double)]
    let sampleRate: Double
    let params: UnsafeMutablePointer<Float>
    var phases: [Double]
    var hz: Double = 98, tone: Double = 0, tyre: Double = 0, tyreCut: Double = 200, toneCut: Double = 700, master: Double = 1
    var toneLow: Double = 0, tyreLow: Double = 0, brown: Double = 0
    var seed: UInt32 = 0x9e37_79b9

    init(chord: [(ratio: Double, level: Double)], sampleRate: Double, params: UnsafeMutablePointer<Float>) {
        self.chord = chord
        self.sampleRate = sampleRate
        self.params = params
        phases = Array(repeating: 0, count: chord.count)
    }

    func render(frameCount: Int, into buffers: UnsafeMutableAudioBufferListPointer) {
        // glide toward the tick's targets over about 40 ms, so 60 Hz steps never click
        let glide = 1 - exp(-1 / (0.04 * sampleRate))
        let targetHz = Double(params[0]) > 1 ? Double(params[0]) : hz
        let targets = (targetHz, Double(params[1]), Double(params[2]), max(40, Double(params[3])), max(80, Double(params[4])), Double(params[5]))
        let norm = chord.reduce(0) { $0 + $1.level }
        for i in 0..<frameCount {
            hz += (targets.0 - hz) * glide
            tone += (targets.1 - tone) * glide
            tyre += (targets.2 - tyre) * glide
            tyreCut += (targets.3 - tyreCut) * glide
            toneCut += (targets.4 - toneCut) * glide
            master += (targets.5 - master) * glide
            var s = 0.0
            for (k, c) in chord.enumerated() {
                phases[k] += 2 * .pi * hz * c.ratio / sampleRate
                if phases[k] > 2 * .pi { phases[k] -= 2 * .pi }
                s += sin(phases[k]) * c.level
            }
            let a = 1 - exp(-2 * .pi * toneCut / sampleRate)
            toneLow += (s / max(norm, 1e-6) - toneLow) * a
            seed = seed &* 1_664_525 &+ 1_013_904_223
            brown = 0.985 * brown + 0.015 * (Double(seed) / 2_147_483_648 - 1) * 8
            let b = 1 - exp(-2 * .pi * tyreCut / sampleRate)
            tyreLow += (brown - tyreLow) * b
            let out = Float((toneLow * tone + tyreLow * tyre * 0.7) * master)
            for buffer in buffers {
                buffer.mData?.assumingMemoryBound(to: Float.self)[i] = out
            }
        }
    }
}
