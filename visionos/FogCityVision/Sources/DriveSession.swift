import Foundation
import RealityKit
import UIKit
import simd
import FogCityDriveKit

/// One drive: loads the slice's scene and, each displayed frame, runs the kit's DriveLoop (the
/// game's driving code at its fixed 60 Hz with the player's controls, pause, finish, recoveries,
/// the cockpit rig, comfort and Bay FM's guide cues) and applies what it says: the world placed
/// around the seated player (the world turns about the vertical and slides; the horizon stays
/// level), the cab and its wheels, the props the car knocks over, the overlays and the sound.
@MainActor
final class DriveSession {
    let model: AppModel
    /// The immersive space's own frame (ARKit's world origin, on the floor where the space opened).
    let root = Entity()
    /// The game's coordinates (metres, +x east, +y up, +z south), placed by the rig every frame.
    let world = Entity()
    let skyAnchor = Entity()
    private let chassis = Entity()
    private let body = Entity()
    private var bay: Entity?
    private var steeringWheel: (entity: Entity, rest: Transform, radPerSteer: Float)?
    private var wheels: [(entity: Entity, rest: Transform, radius: Float, steer: Bool, spin: Float)] = []
    private var props: [String: Entity] = [:]
    private var falls: [(entity: Entity, axis: SIMD3<Float>, t: Float, rest: simd_quatf)] = []
    private var vignetteEntity: Entity?
    private var fadeEntity: Entity?
    private var pauseCard: Entity?
    private var loadingCard: Entity?

    private var loop: DriveLoop?
    private var manifest: SceneManifest?
    private var sceneDir: URL?
    private let input = GameInput()
    let head = HeadTracking()
    private var audio: DriveAudio?
    /// The street scenery taken from the web game (Resources/Scenery), by chunk, and which to draw.
    private var sceneryChunks: [Entity] = []
    private var sceneryCulling: SceneryCulling?
    private var cullClock: Double = 1
    /// Unattended runs (the cloud simulator check) read a line every five seconds: progress and frame times.
    private var logClock: Double = 0
    private var frameTimes: [Double] = []
    private(set) var loaded = false

    init(model: AppModel) {
        self.model = model
        root.name = "space"
        world.name = "game-world"
        root.addChild(skyAnchor)
        root.addChild(world)
        chassis.name = "chassis"
        body.name = "body"
        chassis.addChild(body)
        world.addChild(chassis)
    }

    func load() async {
        model.phase = .loading
        model.status = "Loading the waterfront…"
        do {
            guard let resources = Bundle.main.resourceURL,
                  let coreURL = Bundle.main.url(forResource: "DriveCore", withExtension: "js"),
                  let sliceURL = Bundle.main.url(forResource: "embarcadero.slice", withExtension: "json") else {
                throw DriveCoreError.missing("the app's drive resources")
            }
            let dir = resources.appendingPathComponent("Scene/embarcadero")
            sceneDir = dir
            let manifest = try SceneManifest.load(dir.appendingPathComponent("scene.json"))
            self.manifest = manifest
            let slice = try SliceData.load(sliceURL)
            let core = try DriveCore(bundleURL: coreURL, sliceURL: sliceURL)
            await Task.yield()
            let builder = FCMeshBuilder()
            let city = try builder.entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(manifest.city.file)), name: "city")
            world.addChild(city)
            await Task.yield()
            // Trees, palms, signals, lamps, furniture and facades as the web game draws them (optional:
            // capture-scenery.mjs writes it; without it the drive still runs, plainer)
            let sceneryDir = resources.appendingPathComponent("Scenery/embarcadero")
            if let scenery = try? SceneryManifest.load(sceneryDir.appendingPathComponent("scenery.json")),
               FileManager.default.fileExists(atPath: sceneryDir.appendingPathComponent(scenery.file).path) {
                let entity = try builder.entity(for: FCMeshFile(contentsOf: sceneryDir.appendingPathComponent(scenery.file)), name: "scenery")
                world.addChild(entity)
                let chunks = entity.children.compactMap { e in scenery.chunkCentre(e.name).map { (e, $0) } }
                sceneryChunks = chunks.map(\.0)
                sceneryCulling = SceneryCulling(manifest: scenery, centres: chunks.map(\.1))
                await Task.yield()
            } else {
                say("no scenery pack in the app: drawing the drive without the street scenery")
            }
            for landmark in manifest.landmarks {
                let entity = try builder.entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(landmark.file)), name: landmark.id)
                let place = Entity()
                place.name = "landmark:\(landmark.id)"
                place.transform = Transform(matrix: matrix(landmark.matrix))
                place.addChild(entity)
                world.addChild(place)
                await Task.yield()
            }
            let cab = try builder.entity(for: FCMeshFile(contentsOf: dir.appendingPathComponent(manifest.cab.file)), name: "cab")
            body.addChild(cab)
            cab.forEachModel { $0.components.set(GroundingShadowComponent(castsShadow: true)) }
            if let wheel = cab.findEntity(named: "steering_wheel"), let spec = manifest.cab.steeringWheel {
                steeringWheel = (wheel, wheel.transform, Float(spec.radPerSteer))
            }
            for w in manifest.cab.wheels {
                if let e = cab.findEntity(named: w.node) { wheels.append((e, e.transform, Float(w.radius), w.steer, 0)) }
            }
            let built = try SceneAssembly.props(manifest.props)
            props = built.byID
            world.addChild(built.root)
            let bay = SceneAssembly.water(colour: manifest.atmosphere.water.deep)
            bay.position.y = -0.05
            world.addChild(bay)
            self.bay = bay
            world.addChild(SceneAssembly.sun(manifest: manifest))
            let skyURL = Bundle.main.url(forResource: (manifest.atmosphere.sky.image as NSString).lastPathComponent.replacingOccurrences(of: ".png", with: ""), withExtension: "png")
            if let skyURL, let image = SceneAssembly.cgImage(skyURL) {
                skyAnchor.addChild(try SceneAssembly.skyDome(image: image))
                await applyImageBasedLight(image)
            }
            let headAnchor = AnchorEntity(.head)
            let ring = try SceneAssembly.vignette()
            let fade = SceneAssembly.fade()
            headAnchor.addChild(ring)
            headAnchor.addChild(fade)
            root.addChild(headAnchor)
            vignetteEntity = ring
            fadeEntity = fade
            let loop = DriveLoop(core: core, slice: slice, eye: manifest.eye)
            loop.autodrive = model.autodrive
            self.loop = loop
            let tracks = manifest.audio.radio.map { dir.appendingPathComponent($0.file) }
            let sound = DriveAudio(chord: core.humChord, tracks: tracks)
            sound.start()
            sound.setMusic(model.bayFmOn)
            audio = sound
            loaded = true
            model.phase = .driving
            model.status = ""
            loadingCard?.isEnabled = false
            say("loaded \(builder.stats.meshes) meshes, \(builder.stats.triangles) triangles, \(builder.stats.textures) textures, \(props.count) props")
        } catch {
            model.status = "Could not load the drive: \(error)"
            say("load failed: \(error)")
        }
    }

    private func applyImageBasedLight(_ image: CGImage) async {
        guard let environment = try? await EnvironmentResource(equirectangular: image) else { return }
        let light = Entity()
        light.name = "sky-light"
        light.components.set(ImageBasedLightComponent(source: .single(environment), intensityExponent: 0.4))
        skyAnchor.addChild(light)
        for receiver in [world, body] {
            receiver.components.set(ImageBasedLightReceiverComponent(imageBasedLight: light))
            receiver.forEachModel { $0.components.set(ImageBasedLightReceiverComponent(imageBasedLight: light)) }
        }
    }

    func attach(controlPanel: Entity?, hud: Entity?, pause: Entity?, loading: Entity?) {
        let eye = manifest.map { SIMD3<Float>($0.eye) } ?? SIMD3<Float>(-0.37, 1.155, 0.855)
        func face(_ e: Entity, at p: SIMD3<Float>) {
            e.position = p
            let dir = simd_normalize(eye - p)
            e.orientation = simd_quatf(from: SIMD3(0, 0, 1), to: dir)
        }
        if let controlPanel {
            body.addChild(controlPanel)
            face(controlPanel, at: SIMD3(0.42, 0.93, -0.2))
        }
        if let hud {
            body.addChild(hud)
            face(hud, at: SIMD3(-0.22, 1.07, -0.42))
        }
        if let pause {
            root.addChild(pause)
            pause.isEnabled = false
            pauseCard = pause
        }
        if let loading {
            root.addChild(loading)
            loading.position = SIMD3(0, 1.2, -1.2)
            loading.isEnabled = !loaded
            loadingCard = loading
        }
    }

    func stop() {
        audio?.stop()
        head.stop()
        loaded = false
    }

    // MARK: the frame

    func update(dt rawDt: Double) {
        guard loaded, let loop, let manifest else { return }
        let dt = min(max(rawDt, 0), 0.1)
        let pad = input.pad()
        model.controllerConnected = pad != nil
        var inputs = DriveLoop.Inputs()
        inputs.mode = model.controlMode
        inputs.pad = pad
        inputs.touch = model.touch
        inputs.assist = model.assist
        inputs.keys = input.keys()
        inputs.reduceMotion = model.reduceMotion
        inputs.comfort = model.comfort
        inputs.head = head.head()
        inputs.voiceBusy = audio?.isVoicePlaying ?? false
        let out = loop.update(dt: rawDt, inputs: inputs, commands: model.takeCommands() + input.pressed(pad: pad))

        if out.restarted {
            for (_, e) in props { e.orientation = simd_quatf(angle: 0, axis: [0, 1, 0]) }
            falls.removeAll()
            model.assist.moving = model.autodrive
        }
        for event in out.events where event.type == "topple" { topple(event) }
        if out.phaseChanged {
            switch out.phase {
            case .driving: model.phase = .driving
            case .paused: model.phase = .paused; model.touch = TouchState()
            case .finished: model.phase = .finished; model.assist.moving = false
            }
            showPauseCard(out.phase != .driving)
        }
        let running = out.phase == .driving

        world.transform = Transform(matrix: out.rig.world)
        chassis.transform = Transform(matrix: out.rig.chassis)
        body.transform = Transform(matrix: out.rig.body)
        let e = out.rig.eyeInGame
        // the sky turns with the world but never comes closer
        skyAnchor.transform = Transform(matrix: out.rig.world * translationMatrix(SIMD3(Float(e.x), Float(e.y), Float(e.z))))
        bay?.position = SIMD3(Float(e.x), -0.05, Float(e.z))
        poseCab(out.pose, dt: running ? dt : 0)
        cullClock += dt
        if cullClock > 0.25, let culling = sceneryCulling {
            cullClock = 0
            for (i, on) in culling.visible(x: out.frame[.x], z: out.frame[.z]).enumerated() where sceneryChunks[i].isEnabled != on {
                sceneryChunks[i].isEnabled = on
            }
        }
        animateFalls(dt: dt)
        vignetteEntity?.components.set(OpacityComponent(opacity: Float(out.vignette)))
        fadeEntity?.components.set(OpacityComponent(opacity: Float(out.fade)))
        fadeEntity?.isEnabled = out.fade > 0.001
        if let audio {
            audio.update(frame: out.frame)
            audio.setPaused(!running)
            audio.setMusic(model.bayFmOn)
            // Bay FM's city guide: the host's line for a place the cab drives through (waterfront/radio.js
            // plays it with or without the music)
            if let cue = out.guide, model.bayFmVoice, let dir = sceneDir,
               let file = manifest.audio.guide[model.bayFmHost]?[cue.id] ?? manifest.audio.guide["a"]?[cue.id] {
                audio.playGuide(dir.appendingPathComponent(file))
            }
        }
        if let hud = out.hud, hud != model.hud { model.hud = hud }

        frameTimes.append(rawDt)
        logClock += dt
        if logClock >= 5 {
            logClock = 0
            let times = frameTimes.sorted()
            frameTimes.removeAll(keepingCapacity: true)
            let ms = { (q: Double) in String(format: "%.1f", times[min(times.count - 1, Int(Double(times.count) * q))] * 1000) }
            let f = out.frame
            say("t \(String(format: "%.0f", loop.time)) s, \(model.phase), route \(String(format: "%.0f", f.routeS)) m, \(String(format: "%.1f", f.speed)) m/s, recoveries \(Int(f[.recoveries])); \(times.count) frames, dt median \(ms(0.5)) ms, p95 \(ms(0.95)) ms, worst \(ms(1)) ms")
        }
    }

    private func showPauseCard(_ show: Bool) {
        guard let card = pauseCard else { return }
        card.isEnabled = show
        guard show else { return }
        // in front of the player, at head height, facing them
        guard let c = loop?.calibration else { return }
        let ahead = SIMD3<Float>(-sin(c.yaw), 0, -cos(c.yaw))
        var position = c.head + ahead * 1.1
        if let h = head.head() {
            let forward = -SIMD3<Float>(h.columns.2.x, 0, h.columns.2.z)
            let flat = simd_length(forward) > 1e-3 ? simd_normalize(forward) : ahead
            position = SIMD3(h.columns.3.x, h.columns.3.y, h.columns.3.z) + flat * 1.1
            card.orientation = simd_quatf(from: SIMD3(0, 0, 1), to: -flat)
        } else {
            card.orientation = simd_quatf(from: SIMD3(0, 0, 1), to: -ahead)
        }
        position.y -= 0.12
        card.position = position
    }

    /// A prop the car knocked: it falls away from the car, turning about the horizontal axis across the push.
    private func topple(_ event: DriveEvent) {
        guard let id = event.id, let e = props[id] else { return }
        let n = SIMD3<Float>(Float(event.nx ?? 1), 0, Float(event.nz ?? 0))
        let dir = simd_length(n) > 1e-3 ? simd_normalize(n) : SIMD3(1, 0, 0)
        falls.append((e, simd_normalize(simd_cross(SIMD3(0, 1, 0), dir)), 0, e.orientation))
    }

    private func animateFalls(dt: Double) {
        guard !falls.isEmpty else { return }
        for i in falls.indices where falls[i].t < 1 {
            falls[i].t = min(1, falls[i].t + Float(dt) / 0.9)
            let eased = falls[i].t * falls[i].t
            falls[i].entity.orientation = simd_quatf(angle: eased * 1.45, axis: falls[i].axis) * falls[i].rest
        }
    }

    private func poseCab(_ pose: DrivePose, dt: Double) {
        let steer = Float(pose[.steer])
        if let s = steeringWheel {
            var t = s.rest
            t.rotation = s.rest.rotation * simd_quatf(angle: s.radPerSteer * steer, axis: SIMD3(0, 0, 1))
            s.entity.transform = t
        }
        let maxTurn = Float(manifest?.cab.steeringWheel?.maxTurnRad ?? 0.45)
        for i in wheels.indices {
            wheels[i].spin += Float(pose[.speed] * dt) / max(wheels[i].radius, 0.1)
            var t = wheels[i].rest
            let yaw = wheels[i].steer ? simd_quatf(angle: -steer * maxTurn, axis: SIMD3(0, 1, 0)) : simd_quatf(angle: 0, axis: SIMD3(0, 1, 0))
            t.rotation = yaw * wheels[i].rest.rotation * simd_quatf(angle: -wheels[i].spin, axis: SIMD3(1, 0, 0))
            wheels[i].entity.transform = t
        }
    }
}

func translationMatrix(_ p: SIMD3<Float>) -> simd_float4x4 {
    var m = matrix_identity_float4x4
    m.columns.3 = SIMD4(p, 1)
    return m
}

extension Entity {
    /// Every model entity at or under this one.
    func forEachModel(_ body: (ModelEntity) -> Void) {
        if let model = self as? ModelEntity { body(model) }
        for child in children { child.forEachModel(body) }
    }
}

/// One line to stderr (unbuffered, so `simctl launch --stderr` sees it at once) and the unified log.
func say(_ line: String) {
    FileHandle.standardError.write(Data("FogCityVision: \(line)\n".utf8))
}
