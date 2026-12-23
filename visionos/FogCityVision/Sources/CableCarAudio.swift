import Foundation
import RealityKit
import FogCityDriveKit

/// The Powell–Hyde cable cars as the web game hears them (waterfront/cable-car/audio.js, run once a
/// frame from main.js with the camera as the listener): the gripman's bell, the wheels clattering
/// over each crossing and the hum of the cable in its slot. The clips are the game's own sounds,
/// rendered from its code heard on the source (SceneManifest.Audio.Cable); how loud each one is
/// follows the game's earshot from the eye (CableCarSounds), and RealityKit adds no fall-off of its
/// own. The game plays them without a direction; the headset hears the bell and the clatter from
/// the car and the hum from the nearest stretch of the line, so they stay put when the head turns.
@MainActor
final class CableCarAudio {
    private let spec: SceneManifest.Audio.Cable
    private let info: CableCarInfo
    private let bell: AudioFileResource?
    private var clacks: [AudioFileResource] = []
    private let hum: AudioFileResource?
    /// Emitters for the bell and the clatter, taken in turn (the game rings and clatters at most a
    /// few cars at once), and one for the hum.
    private var emitters: [Entity] = []
    private var nextEmitter = 0
    private let humEmitter = Entity()
    private var humming: AudioPlaybackController?
    private var humLevel = 0.0
    private var nextTake = 0
    /// Strikes and bursts still to come: when (the drive's clock, s) and what.
    private var pending: [(at: Double, play: CableCarSounds.Play)] = []
    private var clock = 0.0
    /// Bell strikes and wheel bursts heard so far (the unattended run's log says how many).
    private(set) var strikes = 0
    private(set) var bursts = 0

    /// `gainDb`: the level of the street's sounds against the game's (0 or less), as the contact sounds'.
    init(spec: SceneManifest.Audio.Cable, info: CableCarInfo, world: Entity, dir: URL, gainDb: Double) {
        self.spec = spec
        self.info = info
        let once = AudioFileResource.Configuration(loadingStrategy: .preload, shouldLoop: false, normalization: nil)
        let looped = AudioFileResource.Configuration(loadingStrategy: .preload, shouldLoop: true, normalization: nil)
        bell = try? AudioFileResource.load(contentsOf: dir.appendingPathComponent(spec.bell), withName: spec.bell, configuration: once)
        for file in spec.clacks {
            if let clip = try? AudioFileResource.load(contentsOf: dir.appendingPathComponent(file), withName: file, configuration: once) {
                clacks.append(clip)
            }
        }
        hum = try? AudioFileResource.load(contentsOf: dir.appendingPathComponent(spec.hum), withName: spec.hum, configuration: looped)
        // (the game's level only: RealityKit's own fall-off with distance is off)
        var spatial = SpatialAudioComponent(gain: min(0, gainDb))
        spatial.distanceAttenuation = .rolloff(factor: 0)
        for i in 0..<8 {
            let emitter = Entity()
            emitter.name = "cable-car-sound-\(i)"
            emitter.components.set(spatial)
            world.addChild(emitter)
            emitters.append(emitter)
        }
        humEmitter.name = "cable-hum"
        humEmitter.components.set(spatial)
        world.addChild(humEmitter)
    }

    /// The clips that loaded (the scene names six).
    var loaded: Int { (bell == nil ? 0 : 1) + clacks.count + (hum == nil ? 0 : 1) }

    /// A 'cable' event heard at the eye (the game's metres): its strikes or bursts, spaced as the
    /// game's frame() spaces them.
    func play(_ event: DriveEvent, eye: SIMD3<Double>) {
        for p in CableCarSounds.plays(event, listener: eye, play: spec.play, takes: clacks.count, nextTake: &nextTake) {
            pending.append((at: clock + p.delay, play: p))
        }
        sound()
    }

    /// Once a frame: the strikes and bursts now due, and the hum at the eye's distance from the line.
    func update(dt: Double, eye: SIMD3<Double>) {
        clock += max(0, dt)
        sound()
        let near = info.nearestTrack(x: eye.x, z: eye.z)
        humLevel = CableCarSounds.humStep(humLevel, target: CableCarSounds.humTarget(track: near.distance), dt: dt)
        guard let hum else { return }
        // (the slot runs down the middle of the street, at the street)
        humEmitter.position = SIMD3(Float(near.x), Float(eye.y) - 1.2, Float(near.z))
        if humLevel > 1e-4 {
            if humming == nil {
                let controller = humEmitter.prepareAudio(hum)
                controller.gain = ContactSound.decibels(humLevel)
                controller.play()
                humming = controller
            }
            humming?.gain = ContactSound.decibels(humLevel)
        } else if let controller = humming {
            controller.stop()
            humming = nil
        }
    }

    func stop() {
        humming?.stop()
        humming = nil
        pending.removeAll()
    }

    private func sound() {
        guard !pending.isEmpty else { return }
        var later: [(at: Double, play: CableCarSounds.Play)] = []
        for item in pending {
            if item.at > clock + 1e-6 {
                later.append(item)
                continue
            }
            let p = item.play
            let clip: AudioFileResource?
            switch p.kind {
            case .bell: clip = bell
            case .clack: clip = clacks.indices.contains(p.take) ? clacks[p.take] : nil
            case .hum: clip = nil
            }
            guard let clip else { continue }
            let emitter = emitters[nextEmitter]
            nextEmitter = (nextEmitter + 1) % emitters.count
            emitter.position = SIMD3(Float(p.x), Float(p.y) + 0.6, Float(p.z))
            let controller = emitter.prepareAudio(clip)
            controller.gain = ContactSound.decibels(p.gain)
            controller.play()
            if p.kind == .bell { strikes += 1 } else { bursts += 1 }
        }
        pending = later
    }
}
