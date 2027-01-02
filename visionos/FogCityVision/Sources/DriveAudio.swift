import AVFoundation
import FogCityDriveKit

/// The cab's sound: the taxi's own sound as the web game plays it (waterfront/car-sound.mjs and
/// drive-sound.mjs, run by the drive core on a stand-in audio graph each frame: the sound bank's
/// motor and asphalt loops, a race's NOS pressure and a wet road's spray, at the levels and rates the
/// game sets, through the drive's fade and the car's bus, which steps back under the radio; played
/// here by the kit's CarLoopMixer as Web Audio plays them), or, without the bank's loops, the soft
/// electric drive's synth hum and tyre bed the game falls back on (its levels computed by the
/// game's code in the drive core each tick), Bay FM's music and its host as the game's radio plays them (waterfront/radio.js: the
/// music straight to the mix at its own level; the host's lines, already through the game's
/// car-radio tone, started, stopped, faded and ducked under as the game's own radio host asks, in
/// the drive core), the race's start chimes (the game's own notes, rendered by its code in the
/// drive core), and the end of a race's cheer (finish/look.mjs TRIUMPH, PODIUM or HOME, rendered by the
/// game's own cue player: brass calls over a crowd), in the car as the game plays it.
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
    /// The end of a race's cues by id (the scene's audio.finish), and their player.
    private let finishPlayer = AVAudioPlayerNode()
    private var finishCues: [String: AVAudioPCMBuffer] = [:]
    /// The loops' cues by clip (the scene's audio.loop, LoopCues.Cue.clip) and the players they take turns on: the
    /// game's schedule lets at most three sound at once (loop-sounds/schedule.mjs RULES.cap), so four never cut one.
    private var loopCues: [String: AVAudioPCMBuffer] = [:]
    private var loopPlayers: [AVAudioPlayerNode] = []
    private var loopTurn = 0
    private var hum: AVAudioSourceNode?
    /// The bank's loops as the game's car sound plays them (nil without all four clips: the synth plays).
    private var loops: CarLoopMixer?
    private var loopNode: AVAudioSourceNode?
    /// The NOS's own sounds as the game's nos-sound.mjs makes them (nil without all six: no NOS sound).
    private var nos: NosMixer?
    private var nosNode: AVAudioSourceNode?
    /// A Bay FM song: its file, and its trim (radio.js `trim.gain.value = broadcasts[index][2] ?? 1`:
    /// the level that brings the song on air to the others').
    struct Song {
        var url: URL
        var level: Double
    }
    private let tracks: [Song]
    /// The next song to queue (an index into `tracks`, counted on past its end).
    private var track = 0
    /// The trim of the song queued now.
    private var songTrim: Double = 1
    private var musicOn = false
    private var voicePlaying = false
    /// Bay FM as the game's radio host runs it: its clock (the radio's, which stands still while the
    /// drive is paused), the music's gain and the host's (Web Audio params as the host sets them),
    /// the line on air (the host's source number) and when it is to stop.
    private var radioClock: Double = 0
    private var radioPaused = false
    private var musicLevel = BayFm.Level(0.55)
    /// radio.js `step`, the music's step back: its dip under the NOS's bang ('step' calls).
    private var stepLevel = BayFm.Level(1)
    private var voiceLevel = BayFm.Level(1)
    private var lineSource: Int?
    private var lineStopAt: Double?
    /// The music's place: seconds the player has played when the current song began, and the song's length.
    private var songBegan: Double = 0
    private var songLength: Double = 0
    private var songsQueued: Double = 0
    private var songQueued = false
    /// The song queued now, and a count that a song's end compares to know it is still the one queued.
    private var song: AVAudioFile?
    private var queued = 0
    /// The music was turned off once: turned back on, it waits for the host's radio to say where the
    /// station is now (bay-fm/live.mjs: Bay FM plays on while it is off), for at most `joinWait` frames.
    private var musicWasOff = false
    private var awaitingJoin = 0
    private static let joinWait = 45
    private(set) var started = false

    /// `first`: the song Bay FM starts on (DriveCore.firstSong, as the game's radio picks it).
    /// `carLoops`: the sound bank's loops in CarVoice.clips order (the scene's audio.bank files).
    /// `nosSounds`: the NOS's sounds in NosVoice.sounds order (the scene's audio.nos files, stereo).
    /// `finishCues`: the end of a race's cues by id (the scene's audio.finish files, mono float).
    /// `loopCues`: the loops' cues by clip (the scene's audio.loop files, mono float).
    init(chord: [(ratio: Double, level: Double)], tracks: [Song], first: Int = 0, carLoops: [URL?] = [], nosSounds: [URL?] = [], finishCues: [String: URL] = [:], loopCues: [String: URL] = [:]) {
        self.tracks = tracks
        self.track = max(0, first)
        params.initialize(repeating: 0, count: 6)
        params[5] = 1
        let format = engine.outputNode.inputFormat(forBus: 0)
        let rate = format.sampleRate > 0 ? format.sampleRate : 48_000
        let mono = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 1)!
        // The car's loops from the bank (drive-sound.mjs mutes its synth once the bank has decoded:
        // with all four here the hum is not made; without them it plays, as the game's does offline)
        var clips: [[Float]] = []
        var clipRate: Double = 48_000
        for url in carLoops {
            guard let url, let file = try? AVAudioFile(forReading: url),
                  let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
                  (try? file.read(into: buffer)) != nil, let channel = buffer.floatChannelData?[0] else { clips.append([]); continue }
            clipRate = file.processingFormat.sampleRate
            clips.append(Array(UnsafeBufferPointer(start: channel, count: Int(buffer.frameLength))))
        }
        let mixer = CarLoopMixer(clips: clips, clipRate: clipRate, sampleRate: rate)
        if clips.count == CarVoice.clips.count, mixer.hasClips {
            loops = mixer
            let node = AVAudioSourceNode(format: mono) { _, _, frameCount, bufferList -> OSStatus in
                let buffers = UnsafeMutableAudioBufferListPointer(bufferList)
                guard let first = buffers.first?.mData?.assumingMemoryBound(to: Float.self) else { return noErr }
                mixer.render(frames: Int(frameCount), into: first)
                for buffer in buffers.dropFirst() {
                    buffer.mData?.assumingMemoryBound(to: Float.self).update(from: first, count: Int(frameCount))
                }
                return noErr
            }
            loopNode = node
            engine.attach(node)
            engine.connect(node, to: engine.mainMixerNode, format: mono)
        } else {
            let state = HumState(chord: chord.isEmpty ? [(1, 1)] : chord, sampleRate: rate, params: params)
            let node = AVAudioSourceNode(format: mono) { _, _, frameCount, bufferList -> OSStatus in
                state.render(frameCount: Int(frameCount), into: UnsafeMutableAudioBufferListPointer(bufferList))
                return noErr
            }
            hum = node
            engine.attach(node)
            engine.connect(node, to: engine.mainMixerNode, format: mono)
        }
        // The NOS's sounds (nos-sound.mjs connects them to the game's bus, beside the car's own): stereo,
        // as the jet's and the purge's noises are panned
        var nosClips: [[[Float]]] = []
        var nosRate: Double = 48_000
        for url in nosSounds {
            guard let url, let file = try? AVAudioFile(forReading: url),
                  let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
                  (try? file.read(into: buffer)) != nil, let data = buffer.floatChannelData else { nosClips.append([[], []]); continue }
            nosRate = file.processingFormat.sampleRate
            let n = Int(buffer.frameLength), channels = Int(buffer.format.channelCount)
            let left = Array(UnsafeBufferPointer(start: data[0], count: n))
            let right = channels > 1 ? Array(UnsafeBufferPointer(start: data[1], count: n)) : left
            nosClips.append([left, right])
        }
        let nosMixer = NosMixer(sounds: nosClips, clipRate: nosRate, sampleRate: rate)
        if nosClips.count == NosVoice.sounds.count, nosMixer.hasSounds, let stereo = AVAudioFormat(standardFormatWithSampleRate: rate, channels: 2) {
            nos = nosMixer
            let node = AVAudioSourceNode(format: stereo) { _, _, frameCount, bufferList -> OSStatus in
                let buffers = UnsafeMutableAudioBufferListPointer(bufferList)
                let n = Int(frameCount)
                guard let left = buffers.first?.mData?.assumingMemoryBound(to: Float.self) else { return noErr }
                let right = buffers.count > 1 ? buffers[1].mData?.assumingMemoryBound(to: Float.self) ?? left : left
                left.initialize(repeating: 0, count: n)
                if right != left { right.initialize(repeating: 0, count: n) }
                nosMixer.render(frames: n, left: left, right: right)
                return noErr
            }
            nosNode = node
            engine.attach(node)
            engine.connect(node, to: engine.mainMixerNode, format: stereo)
        }
        // (radio.js: the music straight to the mix, `gain.gain.value = .55`; the car-radio tone the owner
        // asked for is the host's, radio-tone.mjs, and is in the host's recordings already)
        engine.attach(music)
        engine.attach(voice)
        engine.connect(music, to: engine.mainMixerNode, format: nil)
        engine.connect(voice, to: engine.mainMixerNode, format: nil)
        engine.attach(chime)
        engine.connect(chime, to: engine.mainMixerNode, format: mono)
        chimeFormat = mono
        // The end of a race's cheer (finish/index.js `createSound(ctx, { car: () => null })`: in the car, no
        // point, so no carry), as rendered into the game's bus at 1 like the other sounds here
        var cueFormat: AVAudioFormat?
        for (id, url) in finishCues {
            guard let file = try? AVAudioFile(forReading: url),
                  let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
                  (try? file.read(into: buffer)) != nil else { continue }
            // (one format for the player: the three are rendered alike)
            if cueFormat == nil { cueFormat = file.processingFormat }
            guard file.processingFormat == cueFormat else { continue }
            self.finishCues[id] = buffer
        }
        if let cueFormat {
            engine.attach(finishPlayer)
            engine.connect(finishPlayer, to: engine.mainMixerNode, format: cueFormat)
        }
        // The loops' cues (loop-sounds/index.js: `voices.play(scoreOf(e.id, e.p), e.at)` on the game's bus), rendered
        // into the bus at 1 with each cue's own level like the finish's, played in the car at the level of the others
        var loopFormat: AVAudioFormat?
        for (clip, url) in loopCues {
            guard let file = try? AVAudioFile(forReading: url),
                  let buffer = AVAudioPCMBuffer(pcmFormat: file.processingFormat, frameCapacity: AVAudioFrameCount(file.length)),
                  (try? file.read(into: buffer)) != nil else { continue }
            if loopFormat == nil { loopFormat = file.processingFormat }
            guard file.processingFormat == loopFormat else { continue }
            self.loopCues[clip] = buffer
        }
        if let loopFormat {
            for _ in 0..<4 {
                let player = AVAudioPlayerNode()
                engine.attach(player)
                engine.connect(player, to: engine.mainMixerNode, format: loopFormat)
                loopPlayers.append(player)
            }
        }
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

    /// The end of a race's cue (a 'finish-show' event's `score`): one at a time, a new one over the last.
    func playFinish(_ id: String) {
        guard started, let buffer = finishCues[id] else { return }
        finishPlayer.scheduleBuffer(buffer, at: nil, options: .interrupts, completionHandler: nil)
        finishPlayer.play()
    }

    /// A loop cue (DriveLoop.Output.loopCues): its clip `delay` seconds from now on the engine's clock, as the game's
    /// schedule sets a cue ahead on its audio clock, on the next of the players in turn.
    func playLoop(_ cue: LoopCues.Cue) {
        guard started, let buffer = loopCues[cue.clip], !loopPlayers.isEmpty else { return }
        let player = loopPlayers[loopTurn % loopPlayers.count]
        loopTurn += 1
        if !player.isPlaying { player.play() }
        let when = cue.delay > 0.001 ? AVAudioTime(hostTime: mach_absolute_time() + AVAudioTime.hostTime(forSeconds: cue.delay)) : nil
        player.scheduleBuffer(buffer, at: when, options: [], completionHandler: nil)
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
        queued += 1
        songQueued = false
        music.stop()
        voice.stop()
        chime.stop()
        if !finishCues.isEmpty { finishPlayer.stop() }
        for player in loopPlayers { player.stop() }
        engine.stop()
        started = false
    }

    /// Held (paused, or a race held in its count): the hum fades out.
    func setPaused(_ paused: Bool) {
        params[5] = paused ? 0 : 1
    }

    /// Whether the bank's loops play the car (else the drive's synth does).
    var playsLoops: Bool { loops != nil }

    /// The frame's car sound (DriveLoop.Output.carVoice): the loops' levels, rates and takes, the
    /// drive's fade and the car bus, as the game's car-sound.mjs set them this frame.
    func update(voice: CarVoice?, nos nosVoice: NosVoice? = nil) {
        if let nos, let nosVoice { nos.set(nosVoice) }
        guard let loops, let voice else { return }
        loops.set(voice)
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
            if !songQueued { scheduleNext() }
            if musicWasOff { awaitingJoin = Self.joinWait } else if !radioPaused { music.play() }
        } else {
            music.pause()
            musicWasOff = true
            awaitingJoin = 0
        }
    }

    private func scheduleNext() {
        guard !tracks.isEmpty else { return }
        let next = tracks[track % tracks.count]
        guard let file = try? AVAudioFile(forReading: next.url) else { return }
        track += 1
        queue(file, from: 0, trim: next.level)
    }

    /// Queues `file` (its trim `trim`) from `seconds` in, after what is queued; when it has played, the next song.
    private func queue(_ file: AVAudioFile, from seconds: Double, trim: Double) {
        let rate = file.processingFormat.sampleRate
        let length = Double(file.length) / rate
        let start = AVAudioFramePosition(max(0, min(seconds, length)) * rate)
        guard file.length - start > 0 else { return scheduleNext() }
        let begin = Double(start) / rate
        song = file
        songTrim = trim
        songBegan = songsQueued - begin
        songLength = length
        songsQueued += length - begin
        songQueued = true
        let mine = queued
        music.scheduleSegment(file, startingFrame: start, frameCount: AVAudioFrameCount(file.length - start), at: nil, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            Task { @MainActor in
                guard let self, self.queued == mine else { return }
                self.songQueued = false
                guard self.musicOn else { return }
                self.scheduleNext()
            }
        }
    }

    /// The station's song where the host's radio says it is now: `seconds` into the song queued, or
    /// the next song (`seconds` nil). The music plays from there.
    private func join(at seconds: Double?) {
        awaitingJoin = 0
        guard started, musicOn, !tracks.isEmpty else { return }
        queued += 1
        music.stop()
        songsQueued = 0
        songQueued = false
        if let seconds, let song { queue(song, from: seconds, trim: songTrim) } else { scheduleNext() }
        if !radioPaused { music.play() }
    }

    /// Bay FM as the app has it, for the game's radio host: the choices, and the music's player (is
    /// it playing, its place in the song and the song's length, as radio-host.mjs reads its player).
    func radio(voice: Bool, voices: Bool = true, music on: Bool, host: String) -> BayFm.Radio {
        var radio = BayFm.Radio()
        radio.voice = voice
        radio.voices = voices
        radio.music = on
        radio.host = host
        if started, musicOn, !radioPaused, music.isPlaying, let now = music.lastRenderTime, let played = music.playerTime(forNodeTime: now), played.sampleRate > 0 {
            radio.playing = true
            radio.at = max(0, Double(played.sampleTime) / played.sampleRate - songBegan)
            radio.length = songLength
        }
        return radio
    }

    /// One frame of Bay FM's host (DriveLoop.Output.radio): its calls played as its Web Audio graph
    /// would play them, on the radio's clock (which runs while `running`: the drive not paused; the
    /// music and the line hold while it stands). `file` names a line's recording.
    func playRadio(_ frame: BayFm.Frame?, running: Bool, dt: Double, file: (BayFm.Call.Clip) -> URL?) {
        if running { radioClock += dt }
        if let frame {
            radioClock = frame.clock
            for call in frame.calls {
                switch (call.node, call.call) {
                case ("music", "join"): join(at: call.value ?? 0)
                case ("music", "next"): join(at: nil)
                case ("music", _): musicLevel.apply(call)
                case ("step", _): stepLevel.apply(call)
                case ("voice", _): voiceLevel.apply(call)
                case ("source", "start"): startLine(call, url: call.clip.flatMap(file))
                case ("source", "stop"): if call.source == lineSource { lineStopAt = min(lineStopAt ?? .infinity, call.at) }
                default: break
                }
            }
        }
        if let stop = lineStopAt, radioClock >= stop {
            voice.stop()
            voicePlaying = false
            lineSource = nil
            lineStopAt = nil
        }
        musicLevel.settle(upTo: radioClock)
        stepLevel.settle(upTo: radioClock)
        voiceLevel.settle(upTo: radioClock)
        // (radio.js: the host's music gain, its step (`gain.connect(step).connect(trim)`), then the song's trim)
        let musicGain: Double = max(0, musicLevel.value(at: radioClock)) * max(0, stepLevel.value(at: radioClock)) * songTrim
        music.volume = Float(musicGain)
        voice.volume = Float(max(0, voiceLevel.value(at: radioClock)))
        if running == radioPaused {
            radioPaused = !running
            if radioPaused { music.pause(); voice.pause() } else {
                if musicOn, awaitingJoin == 0 { music.play() }
                if voicePlaying { voice.play() }
            }
        }
        // (no word from the host's radio on where to join: play on from where the song stopped)
        if awaitingJoin > 0 {
            awaitingJoin -= 1
            if awaitingJoin == 0, musicOn, !radioPaused { music.play() }
        }
    }

    /// A line's recording from when the host started it (`call.at` on the radio's clock).
    private func startLine(_ call: BayFm.Call, url: URL?) {
        voice.stop()
        voicePlaying = false
        lineSource = nil
        lineStopAt = nil
        guard started, let url, let file = try? AVAudioFile(forReading: url) else { return }
        lineSource = call.source
        voicePlaying = true
        voice.scheduleFile(file, at: nil, completionCallbackType: .dataPlayedBack) { [weak self] _ in
            Task { @MainActor in
                guard let self, self.lineSource == call.source else { return }
                self.voicePlaying = false
            }
        }
        let delay = max(0, call.at - radioClock)
        if radioPaused { return }
        if delay > 0.001 {
            voice.play(at: AVAudioTime(hostTime: mach_absolute_time() + AVAudioTime.hostTime(forSeconds: delay)))
        } else {
            voice.play()
        }
    }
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
