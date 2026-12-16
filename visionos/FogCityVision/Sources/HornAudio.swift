import Foundation
import RealityKit
import FogCityDriveKit

/// The taxi's horn as the web game's street-audio.js sounds the stock one (SceneManifest.Audio.Horn,
/// the numbers drive-core.mjs HORN holds to the game's lines): its recording looped while the horn
/// is held, rising to the game's level in its attack, and once let go falling to nothing in its
/// release and stopped. Heard from the cab's nose, so it stays with the cab when the head turns.
/// What the street does about a honk is the game's code (DriveCommand.horn).
@MainActor
final class HornAudio {
    private let spec: SceneManifest.Audio.Horn
    private let emitter = Entity()
    private let clip: AudioFileResource?
    private var sounding: AudioPlaybackController?
    /// Presses so far (the unattended run's log says how many).
    private(set) var presses = 0

    /// `cab`: the cab's entity (the spec's place is in its frame). `gainDb`: the level of the street's
    /// sounds against the recordings as they are (0 or less), as for the contact clips.
    init(spec: SceneManifest.Audio.Horn, cab: Entity, dir: URL, gainDb: Double) {
        self.spec = spec
        let configuration = AudioFileResource.Configuration(loadingStrategy: .preload, shouldLoop: spec.loop, normalization: nil)
        clip = try? AudioFileResource.load(contentsOf: dir.appendingPathComponent(spec.file), withName: "horn", configuration: configuration)
        emitter.name = "horn-sound"
        if spec.at.count == 3 { emitter.position = SIMD3(Float(spec.at[0]), Float(spec.at[1]), Float(spec.at[2])) }
        emitter.components.set(SpatialAudioComponent(gain: min(0, gainDb)))
        cab.addChild(emitter)
    }

    var loaded: Bool { clip != nil }

    /// The horn pressed (street-audio.js: `level.gain.linearRampToValueAtTime(0.34, t + 0.015)`).
    func press() {
        guard let clip, sounding == nil else { return }
        let controller = emitter.prepareAudio(clip)
        controller.gain = ContactSound.floorDecibels
        controller.play()
        controller.fade(to: ContactSound.decibels(spec.gain), duration: spec.attack)
        sounding = controller
        presses += 1
    }

    /// Let go (street-audio.js: down to nothing at `t + 0.035`, `voice.stop(t + 0.045)`). A new press
    /// meanwhile sounds again at once, as the game's does.
    func release() {
        guard let controller = sounding else { return }
        sounding = nil
        controller.fade(to: ContactSound.floorDecibels, duration: spec.release)
        let wait = UInt64(max(spec.stop, spec.release) * 1_000_000_000)
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: wait)
            controller.stop()
        }
    }

    func stop() {
        sounding?.stop()
        sounding = nil
    }
}
