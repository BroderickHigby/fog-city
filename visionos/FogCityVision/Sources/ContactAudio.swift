import Foundation
import RealityKit
import FogCityDriveKit

/// What the cab strikes, heard from where it is struck: the web game's own recorded kerb and crash
/// clips (waterfront/contact-effects; the scene carries the files). The drive core says which clips
/// a strike plays, how loud, at what rate and how long after it (a "sound" event's layers, picked
/// by the game's code from the car's contacts); this class only starts them. The headset places
/// them: a tyre on a kerb is heard at that wheel, a wall at the bumper that met it, and it stays
/// there when the head turns and while the cab drives on. The floor sliding on a kerb is the game's
/// recorded loop under the cab (FrameField.scrapeGain, .scrapeRate); the body sliding along a wall,
/// a car, a streetcar or a post is the game's synthesised grind, a loop rendered from its voice
/// (FrameField.grindClip, .grindGain, .grindRate), heard from the place on the body that slides.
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
    /// On the chassis where the body slides, the grind playing (its clip and controller), and those fading out.
    private let grindEmitter = Entity()
    private let grind: SceneManifest.Audio.Grind?
    private var grinding: (clip: String, controller: AudioPlaybackController)?
    private var grindLevel = ContactSound.floorDecibels
    private var grindsFading: [(controller: AudioPlaybackController, stopIn: Double)] = []
    /// Clips started so far, by id (the unattended run's log says how many).
    private(set) var played: [String: Int] = [:]
    /// The level of all of it (init's gainDb).
    private let level: Double
    /// On the cab's rear door, where its sounds are heard (fitDoor), and its clips by the door's event.
    private var doorEmitter: Entity?
    private var doorClips: [String: AudioFileResource] = [:]

    /// `files`: clip id -> file under `dir` (SceneManifest.audio.contact). `gainDb`: the level of all
    /// of it against the recordings as they are (0 or less).
    init(world: Entity, chassis: Entity, dir: URL, files: [String: String], grind: SceneManifest.Audio.Grind?, gainDb: Double) {
        let level = min(0, gainDb)
        self.level = level
        self.grind = grind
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
        grindEmitter.name = "grind-sound"
        grindEmitter.components.set(SpatialAudioComponent(gain: level))
        chassis.addChild(grindEmitter)
        let loops = Set([ContactSound.scrapeClip] + (grind?.clips ?? []))
        for (clip, file) in files {
            // (the recordings at their own levels: the game's plans set each one's gain)
            let configuration = AudioFileResource.Configuration(loadingStrategy: .preload, shouldLoop: loops.contains(clip), normalization: nil)
            clips[clip] = try? AudioFileResource.load(contentsOf: dir.appendingPathComponent(file), withName: clip, configuration: configuration)
        }
    }

    /// The clips that loaded (the scene's contact clips: recordings, rendered knocks, the splash and the grind's loops), and the door's (two).
    var loaded: Int { clips.count + doorClips.count }

    /// The cab's rear door: its sounds (SceneManifest.Cab.Door.sounds, a file under `dir` by the door's
    /// event) are heard from `at` in the door's own frame, so they swing with it and stay at the cab's
    /// side when the head turns.
    func fitDoor(_ door: Entity, at: SIMD3<Float>, dir: URL, files: [String: String]) {
        let emitter = Entity()
        emitter.name = "door-sound"
        emitter.position = at
        emitter.components.set(SpatialAudioComponent(gain: level))
        door.addChild(emitter)
        doorEmitter = emitter
        for (event, file) in files {
            let configuration = AudioFileResource.Configuration(loadingStrategy: .preload, shouldLoop: false, normalization: nil)
            doorClips[event] = try? AudioFileResource.load(contentsOf: dir.appendingPathComponent(file), withName: "door-\(event)", configuration: configuration)
        }
    }

    /// A "door" event (the rider's door unlatching or shutting): its clip as the game's street audio
    /// rendered it, its gain, rate and lowpass already in it, so it plays as it is.
    func door(_ event: DriveEvent) {
        guard let name = event.event, let emitter = doorEmitter, let clip = doorClips[name] else { return }
        let controller = emitter.prepareAudio(clip)
        controller.gain = 0
        played["door-\(name)", default: 0] += 1
        controller.play()
    }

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
        updateGrind(frame: frame, running: running, dt: dt)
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

    /// Each drawn frame: the grind, from where the body slides, as the game's voice follows a scrape
    /// (voices.js synthScrape): a new loop rises from silence, the level and rate follow the frame;
    /// another material or speed's loop takes over as the voice swaps one grind for another (the old
    /// one out at the `swap` time constant, stopped after 0.2 s), and when nothing slides the loop
    /// falls at the `fade` time constant and stops after `stop` s. Silent while the game is held.
    private func updateGrind(frame: DriveFrame, running: Bool, dt: Double) {
        for i in grindsFading.indices { grindsFading[i].stopIn -= max(dt, 0.001) }
        for done in grindsFading where done.stopIn <= 0 { done.controller.stop() }
        grindsFading.removeAll { $0.stopIn <= 0 }
        guard let grind else { return }
        if running, let name = grind.clip(frame[.grindClip]), let clip = clips[name], let place = frame.grindPlace() {
            grindEmitter.position = SIMD3(Float(place.x), Float(place.y), Float(place.z))
            if grinding?.clip != name {
                if let old = grinding {
                    old.controller.fade(to: ContactSound.floorDecibels, duration: 3 * grind.swap)
                    grindsFading.append((controller: old.controller, stopIn: 0.2))
                }
                let controller = grindEmitter.prepareAudio(clip)
                controller.gain = ContactSound.floorDecibels
                controller.play()
                grinding = (clip: name, controller: controller)
                grindLevel = ContactSound.floorDecibels
                played[name, default: 0] += 1
            }
            guard let controller = grinding?.controller else { return }
            let level = ContactSound.decibels(frame[.grindGain])
            if abs(level - grindLevel) > 0.5 {
                controller.fade(to: level, duration: 3 * grind.swap)
                grindLevel = level
            }
            controller.speed = ContactSound.speed(frame[.grindRate])
        } else if let old = grinding {
            old.controller.fade(to: ContactSound.floorDecibels, duration: 3 * grind.fade)
            grindsFading.append((controller: old.controller, stopIn: grind.stop))
            grinding = nil
            grindLevel = ContactSound.floorDecibels
        }
    }

    func stop() {
        scrape?.stop()
        scrape = nil
        scrapeQuiet = 0
        grinding?.controller.stop()
        grinding = nil
        for fading in grindsFading { fading.controller.stop() }
        grindsFading = []
    }
}
