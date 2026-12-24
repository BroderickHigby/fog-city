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
    /// The shop's horns loaded so far, by id (street-audio.js setHorn: a buffer of its own, drawn by
    /// the game's horns.mjs in the drive core): a sustained horn loops while held, a tune plays once.
    private var shop: [String: (clip: AudioFileResource, loop: Bool)] = [:]
    /// The horn the taxi has (the garage's loadout): "stock", or a shop horn's id.
    private(set) var chosen = "stock"
    /// The horn sounding is a tune, which plays to its end once let go (street-audio.js `sounding.once`).
    private var once = false
    private var previewing: Task<Void, Never>?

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

    /// A shop horn's samples made a sound file once (HornWave) and loaded; nothing for the stock horn.
    func load(id: String, samples: [Double], rate: Int, loop: Bool) {
        guard id != "stock", shop[id] == nil, !samples.isEmpty, rate > 0 else { return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("fogcity-horn-\(id).wav")
        do {
            try HornWave.wav(samples: samples, rate: rate).write(to: url, options: .atomic)
            let configuration = AudioFileResource.Configuration(loadingStrategy: .preload, shouldLoop: loop, normalization: nil)
            let clip = try AudioFileResource.load(contentsOf: url, withName: "horn-\(id)", configuration: configuration)
            shop[id] = (clip, loop)
        } catch {
            shop[id] = nil
        }
    }

    /// Whether a horn can sound now: the stock one, or a shop horn once loaded.
    func has(_ id: String) -> Bool { id == "stock" || shop[id] != nil }

    /// The taxi's horn from the garage (apply-loadout.js: `audio.setHorn(...)`); the stock one until a shop horn is loaded.
    func choose(_ id: String) { chosen = shop[id] == nil ? "stock" : id }

    /// The horn pressed (street-audio.js: `level.gain.linearRampToValueAtTime(0.34, t + 0.015)`), the
    /// taxi's own or, for the garage's Play once, `id`'s.
    func press(_ id: String? = nil) {
        guard sounding == nil else { return }
        let custom = shop[id ?? chosen]
        guard let clip = custom?.clip ?? self.clip else { return }
        once = custom.map { !$0.loop } ?? false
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
        // (a tune plays to its end: `if (!held && sounding && sounding.once) { sounding = null; return; }`)
        if once { once = false; return }
        controller.fade(to: ContactSound.floorDecibels, duration: spec.release)
        let wait = UInt64(max(spec.stop, spec.release) * 1_000_000_000)
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: wait)
            controller.stop()
        }
    }

    /// The garage's Play once (garage-view.js playHorn): the horn set to `id`, pressed, let go 600 ms on.
    func preview(_ id: String) {
        previewing?.cancel()
        stop()
        press(id)
        previewing = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 600_000_000)
            guard !Task.isCancelled else { return }
            self?.release()
        }
    }

    func stop() {
        sounding?.stop()
        sounding = nil
        once = false
    }
}
