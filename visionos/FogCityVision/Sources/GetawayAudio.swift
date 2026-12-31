import Foundation
import RealityKit
import FogCityDriveKit

/// The getaway's sounds as the web game makes them. The chase's cues (missions/chase/sounds.mjs HONK, SCREECH,
/// BUMP) go through street-events/sound.js at the hunter's place, carried down with distance and never panned:
/// the core's 'street-sound' event gives the level as sound.js plays the cue (`score.level * near * gain`), and
/// the clip (capture-chase-sounds.mjs, the game's cue player at the cue's own level) plays at that level over
/// its own, in the cab. The passenger's lines (missions/lines.mjs, the game's recordings through
/// voices/clips.js at gain 0.85) come from the seat beside the driver, one at a time: a new line stops the one
/// on air (voices/player.mjs).
@MainActor
final class GetawayAudio {
    private let cues = Entity()
    private let seat = Entity()
    private var clips: [String: AudioFileResource] = [:]
    private var levels: [String: Double] = [:]
    private var lines: [String: [String: AudioFileResource]] = [:]
    private var onAir: AudioPlaybackController?
    /// Cues and lines played so far (the unattended run's log says how many).
    private(set) var played = 0
    private(set) var said = 0

    /// `chassis`: the cab's body; `gainDb`: the level of all of it against the game's (0 or less), as the contact sounds'.
    init(audio: SceneManifest.Audio, chassis: Entity, dir: URL, gainDb: Double) {
        let level = min(0, gainDb)
        cues.name = "getaway-cues"
        cues.components.set(ChannelAudioComponent(gain: level))
        chassis.addChild(cues)
        // (the curbside seat beside the driver, where the stranger who hops in sits)
        seat.name = "getaway-passenger"
        seat.position = SIMD3(0.42, 1.05, -0.15)
        seat.components.set(SpatialAudioComponent(gain: level))
        chassis.addChild(seat)
        let once = AudioFileResource.Configuration(loadingStrategy: .preload, shouldLoop: false, normalization: nil)
        for (id, file) in audio.chase ?? [:] where id != "source" {
            clips[id] = try? AudioFileResource.load(contentsOf: dir.appendingPathComponent(file), withName: "getaway-" + id, configuration: once)
        }
        levels = audio.chaseLevel ?? [:]
        for (voice, files) in audio.voices ?? [:] {
            var loaded: [String: AudioFileResource] = [:]
            for (id, file) in files {
                loaded[id] = try? AudioFileResource.load(contentsOf: dir.appendingPathComponent(file), withName: voice + "-" + id, configuration: once)
            }
            lines[voice] = loaded
        }
    }

    /// The cues and lines that loaded.
    var loaded: (cues: Int, lines: Int) { (clips.count, lines.values.reduce(0) { $0 + $1.count }) }

    /// A frame's events: 'street-sound' (a chase cue) and 'voice-line' (a line said out loud).
    func take(_ events: [DriveEvent]) {
        for event in events {
            if let cue = GetawaySounds.cue(event) { play(cue: cue.id, level: cue.level, after: cue.after) }
            if let line = GetawaySounds.line(event), let id = event.id { say(voice: line.voice, id: id, after: line.after) }
        }
    }

    private func play(cue id: String, level: Double, after: Double) {
        guard let clip = clips[id], let own = levels[id], own > 0 else { return }
        let controller = cues.prepareAudio(clip)
        controller.gain = ContactSound.decibels(level / own)
        played += 1
        later(after) { controller.play() }
    }

    private func say(voice: String, id: String, after: Double) {
        guard let clip = lines[voice]?[id] else { return }
        let controller = seat.prepareAudio(clip)
        controller.gain = ContactSound.decibels(GetawaySounds.voiceGain)
        said += 1
        later(after) { [weak self] in
            self?.onAir?.stop()
            self?.onAir = controller
            controller.play()
        }
    }

    private func later(_ seconds: Double, _ run: @escaping @MainActor () -> Void) {
        guard seconds > 0.001 else { run(); return }
        let wait = UInt64(seconds * 1_000_000_000)
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: wait)
            run()
        }
    }
}
