import Foundation
import RealityKit
import FogCityDriveKit

/// The people's shoes on the pavement, as the web game hears them: its footsteps.mjs (run by the
/// drive core each tick) picks the four nearest walkers within 12 m of the cab and times each one's
/// steps, and a "footstep" event names the recording, the walker's pitch and how loud. The sounds
/// are the game's own player's (its recordings through the lowpass heard from the bonnet,
/// SceneManifest.Audio.Footsteps); the headset hears each step from the walker's feet, where the
/// game pans it on a screen, so a walker passing the cab is heard going by and stays where they are
/// when the head turns.
@MainActor
final class FootstepAudio {
    /// One emitter a walker heard (footsteps.mjs hears at most four at a time), in the game's world.
    private var emitters: [Entity] = []
    /// Which walker each emitter last carried, and when (to give a new walker the one heard longest ago).
    private var carrying: [Int?] = []
    private var lastUsed: [Int] = []
    private var uses = 0
    private var clips: [String: AudioFileResource] = [:]
    private let spec: SceneManifest.Audio.Footsteps
    /// Steps heard so far (the unattended run's log says how many).
    private(set) var played = 0

    /// `gainDb`: the level of all of it against the game's (0 or less), as the contact sounds'.
    init(spec: SceneManifest.Audio.Footsteps, world: Entity, dir: URL, gainDb: Double) {
        self.spec = spec
        let level = min(0, gainDb)
        for i in 0..<4 {
            let emitter = Entity()
            emitter.name = "footsteps-\(i)"
            emitter.components.set(SpatialAudioComponent(gain: level))
            world.addChild(emitter)
            emitters.append(emitter)
        }
        carrying = Array(repeating: nil, count: emitters.count)
        lastUsed = Array(repeating: 0, count: emitters.count)
        for entry in spec.clips {
            let configuration = AudioFileResource.Configuration(loadingStrategy: .preload, shouldLoop: false, normalization: nil)
            clips[entry.file] = try? AudioFileResource.load(contentsOf: dir.appendingPathComponent(entry.file), withName: entry.file, configuration: configuration)
        }
    }

    /// The clips that loaded (the scene names twenty-four).
    var loaded: Int { clips.count }

    /// A "footstep" event: its clip at the walker's feet (x, y, z in the game's metres), at its gain.
    func play(_ event: DriveEvent) {
        guard let name = event.clip, let rate = event.rate, let file = spec.file(clip: name, rate: rate), let clip = clips[file],
              let x = event.x, let y = event.y, let z = event.z else { return }
        let who = event.person ?? -1
        uses += 1
        let slot = carrying.firstIndex(of: who) ?? lastUsed.indices.min { lastUsed[$0] < lastUsed[$1] } ?? 0
        carrying[slot] = who
        lastUsed[slot] = uses
        let emitter = emitters[slot]
        // (a shoe meets the pavement a few centimetres above the walker's ground)
        emitter.position = SIMD3(Float(x), Float(y) + 0.05, Float(z))
        let controller = emitter.prepareAudio(clip)
        controller.gain = ContactSound.decibels(event.gain ?? 0)
        played += 1
        controller.play()
    }
}
