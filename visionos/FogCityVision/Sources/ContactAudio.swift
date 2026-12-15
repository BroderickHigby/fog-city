import Foundation
import RealityKit
import FogCityDriveKit

/// What the cab strikes, heard from where it is struck: the web game's own recorded kerb and crash
/// clips (waterfront/contact-effects; the scene carries the files). The drive core says which clips
/// a strike plays, how loud, at what rate and how long after it (a "sound" event's layers, picked
/// by the game's code from the car's contacts); this class only starts them. The headset places
/// them: a tyre on a kerb is heard at that wheel, a wall at the bumper that met it, and it stays
/// there when the head turns and while the cab drives on. The floor sliding on a kerb is the game's
/// recorded loop under the cab (FrameField.scrapeGain, .scrapeRate).
@MainActor
final class ContactAudio {
    /// Emitters in the game's world, used in turn.
    private let emitters: [Entity]
    private var next = 0
    private var clips: [String: AudioFileResource] = [:]
    /// Under the cab's floor.
    private let under = Entity()
    private var scrape: AudioPlaybackController?
    private var scrapeLevel = ContactSound.floorDecibels
    private var scrapeQuiet = 0.0
    /// Clips started so far, by id (the unattended run's log says how many).
    private(set) var played: [String: Int] = [:]

    /// `files`: clip id -> file under `dir` (SceneManifest.audio.contact). `gainDb`: the level of all
    /// of it against the recordings as they are (0 or less).
    init(world: Entity, chassis: Entity, dir: URL, files: [String: String], gainDb: Double) {
        let level = min(0, gainDb)
        var made: [Entity] = []
        for i in 0..<8 {
            let emitter = Entity()
            emitter.name = "contact-sound-\(i)"
            emitter.components.set(SpatialAudioComponent(gain: level))
            world.addChild(emitter)
            made.append(emitter)
        }
        emitters = made
        under.name = "underbody-sound"
        under.position = SIMD3(0, 0.1, 0)
        under.components.set(SpatialAudioComponent(gain: level))
        chassis.addChild(under)
        for (clip, file) in files {
            // (the recordings at their own levels: the game's plans set each one's gain)
            let configuration = AudioFileResource.Configuration(loadingStrategy: .preload, shouldLoop: clip == ContactSound.scrapeClip, normalization: nil)
            clips[clip] = try? AudioFileResource.load(contentsOf: dir.appendingPathComponent(file), withName: clip, configuration: configuration)
        }
    }

    /// The clips that loaded (the scene names twelve).
    var loaded: Int { clips.count }

    /// A "sound" event: its clips, from where it happened. `carY`: the road under the car (FrameField.y).
    func play(_ event: DriveEvent, carY: Double) {
        guard let layers = event.layers, !layers.isEmpty, let at = ContactSound.place(of: event, carY: carY) else { return }
        let emitter = emitters[next % emitters.count]
        next += 1
        emitter.position = SIMD3(Float(at.x), Float(at.y), Float(at.z))
        for layer in layers {
            guard let clip = clips[layer.clip] else { continue }
            let controller = emitter.prepareAudio(clip)
            controller.gain = ContactSound.decibels(layer.gain)
            controller.speed = ContactSound.speed(layer.rate)
            played[layer.clip, default: 0] += 1
            if layer.delay > 0.001 {
                let wait = UInt64(layer.delay * 1_000_000_000)
                Task { @MainActor in
                    try? await Task.sleep(nanoseconds: wait)
                    controller.play()
                }
            } else {
                controller.play()
            }
        }
    }

    /// Each drawn frame: the floor's scrape under the cab; silent while the game is held.
    func update(frame: DriveFrame, running: Bool, dt: Double) {
        let gain = running ? frame[.scrapeGain] : 0
        if gain > 0, let clip = clips[ContactSound.scrapeClip] {
            let controller: AudioPlaybackController
            if let scrape {
                controller = scrape
            } else {
                controller = under.prepareAudio(clip)
                controller.gain = ContactSound.floorDecibels
                controller.play()
                scrape = controller
                scrapeLevel = ContactSound.floorDecibels
                played[ContactSound.scrapeClip, default: 0] += 1
            }
            let level = ContactSound.decibels(gain)
            if abs(level - scrapeLevel) > 0.5 {
                controller.fade(to: level, duration: 0.08)
                scrapeLevel = level
            }
            controller.speed = ContactSound.speed(frame[.scrapeRate])
            scrapeQuiet = 0
        } else if let controller = scrape {
            // (as the game's voice ends its loop: a short fade, then the stop)
            if scrapeQuiet == 0 {
                controller.fade(to: ContactSound.floorDecibels, duration: 0.15)
                scrapeLevel = ContactSound.floorDecibels
            }
            scrapeQuiet += max(dt, 0.001)
            if scrapeQuiet > 0.4 {
                controller.stop()
                scrape = nil
                scrapeQuiet = 0
            }
        }
    }

    func stop() {
        scrape?.stop()
        scrape = nil
        scrapeQuiet = 0
    }
}
