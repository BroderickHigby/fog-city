import Foundation
import simd

/// Where a drive is.
public enum DrivePhase: Equatable {
    case driving, paused, finished
}

/// What the player asked for since the last frame (panels, controller buttons, keys).
public enum DriveCommand: Equatable {
    case recenter, recover, restart, togglePause, resume
}

/// The numbers and lines the dashboard shows.
public struct DriveHUD: Equatable {
    public var speedMph = 0
    public var toFinish = ""
    public var warning: String?
    public var sight: String?
    public var sightLine: String?
    public var guide: String?
    public init() {}
}

/// A city-guide line to play now (Bay FM's host speaking about a place the cab drives through).
public struct GuideCue: Equatable {
    public var id: String
    public var place: String
    public var text: String
}

/// Everything a displayed frame needs from the drive, with no RealityKit in it: the app turns this
/// into entity transforms, overlays and sound, and the kit's tests run the same loop on a Mac.
///
/// The loop is the game's fixed 60 Hz tick under a display-rate clock, the player's controls, the
/// pause / finish / restart flow, recovery fades, the cockpit rig and the comfort vignette.
public final class DriveLoop {
    public struct Inputs {
        public var mode: ControlMode = .assisted
        public var pad: PadState?
        public var touch = TouchState()
        public var assist = AssistState()
        public var keys: DigitalKeys = []
        public var reduceMotion = false
        public var comfort = ComfortSettings()
        /// The head pose now, when tracked (recenter takes it; untracked keeps the seated default).
        public var head: simd_float4x4?
        /// A guide line is still playing: hold the next one.
        public var voiceBusy = false
        public init() {}
    }

    public struct Output {
        public var rig: RigOutput
        public var pose: DrivePose
        public var frame: DriveFrame
        /// Ticks run this frame (0 while paused or finished).
        public var ticks: Int
        public var events: [DriveEvent]
        public var vignette: Double
        /// Black fade over the view, 0...1 (recoveries and restarts).
        public var fade: Double
        public var phase: DrivePhase
        /// The phase changed this frame (show or hide the pause card).
        public var phaseChanged: Bool
        /// The drive was reset this frame (stand knocked props back up).
        public var restarted: Bool
        public var guide: GuideCue?
        /// A fresh dashboard, at 10 Hz.
        public var hud: DriveHUD?
    }

    public let core: DriveCore
    public let slice: SliceData
    public private(set) var rig: CockpitRig
    public private(set) var vignette = ComfortVignette()
    public private(set) var phase: DrivePhase = .driving
    public private(set) var time: Double = 0
    public private(set) var guidePlayed: Set<String> = []
    /// Finished drives start again by themselves (the unattended simulator run).
    public var autodrive = false
    public var recentered = false

    private let controls = DriveControls()
    private var clock = FixedStepClock()
    private var pose: DrivePose
    private var fade: Double = 1
    private var fadeHold: Double = 0.2
    private var hudClock: Double = 0
    private var lastGuide: Double = -100
    private var guideLine: String?
    private var finishedAt: Double?

    public init(core: DriveCore, slice: SliceData, eye: SIMD3<Double>) {
        self.core = core
        self.slice = slice
        rig = CockpitRig(eye: eye)
        pose = core.pose(alpha: 1, dt: 1.0 / 90)
    }

    public var calibration: RigCalibration {
        get { rig.calibration }
        set { rig.calibration = newValue }
    }

    public func update(dt rawDt: Double, inputs: Inputs, commands: [DriveCommand] = []) -> Output {
        let dt = min(max(rawDt, 0), 0.1)
        time += dt
        let before = phase
        var restarted = false
        if !recentered, let h = inputs.head { rig.calibration = RigCalibration.from(head: h); recentered = true }
        var all = commands
        if autodrive, phase == .finished, let at = finishedAt, time - at > 1 { all.append(.restart) }
        for command in all {
            switch command {
            case .recenter:
                rig.calibration = inputs.head.map(RigCalibration.from(head:)) ?? .seated
            case .recover:
                guard phase == .driving else { break }
                fade = max(fade, 0.6)
                core.recover()
            case .restart:
                core.reset()
                _ = core.takeEvents()
                clock.reset()
                rig.snap()
                vignette.reset()
                guidePlayed.removeAll()
                guideLine = nil
                lastGuide = -100
                finishedAt = nil
                fade = 1
                fadeHold = 0.15
                pose = core.pose(alpha: 1, dt: 1.0 / 90)
                phase = .driving
                restarted = true
            case .togglePause:
                if phase == .driving { phase = .paused } else if phase == .paused { phase = .driving; clock.reset() }
            case .resume:
                if phase == .paused { phase = .driving; clock.reset() }
            }
        }
        rig.settings = RigSettings(reduceMotion: inputs.reduceMotion)
        vignette.settings = inputs.comfort
        vignette.reduceMotion = inputs.reduceMotion

        var frame = core.frame
        var events: [DriveEvent] = []
        var ticks = 0
        if phase == .driving {
            let (steps, alpha) = clock.advance(by: dt)
            let input = controls.input(mode: inputs.mode, pad: inputs.pad, touch: inputs.touch, assist: inputs.assist, keys: inputs.keys)
            for _ in 0..<steps {
                frame = core.step(input)
                events += core.takeEvents()
            }
            ticks = steps
            pose = core.pose(alpha: alpha, dt: dt)
            if frame.finished && abs(frame.speed) < 0.5 { phase = .finished; finishedAt = time }
        }
        for event in events where event.type == "recover" {
            fade = max(fade, 1)
            fadeHold = 0.12
            rig.snap()
        }
        let out = rig.update(pose: pose, dt: dt)
        let strength = phase == .driving ? vignette.update(frame: frame, dt: dt) : 0
        if fadeHold > 0 { fadeHold -= dt } else { fade = max(0, fade - dt * 2.5) }

        var cue: GuideCue?
        if phase == .driving, !inputs.voiceBusy, time - lastGuide > 20,
           let place = slice.audio.guidePlaces.first(where: { !guidePlayed.contains($0.id) && hypot($0.x - frame[.x], $0.z - frame[.z]) < $0.radius }) {
            guidePlayed.insert(place.id)
            lastGuide = time
            guideLine = "\(place.place): \(place.text)"
            cue = GuideCue(id: place.id, place: place.place, text: place.text)
        }
        var hud: DriveHUD?
        hudClock += dt
        if hudClock > 0.1 || cue != nil || restarted {
            hudClock = 0
            hud = makeHUD(frame)
        }
        return Output(rig: out, pose: pose, frame: frame, ticks: ticks, events: events, vignette: strength, fade: fade,
                      phase: phase, phaseChanged: phase != before, restarted: restarted, guide: cue, hud: hud)
    }

    private func makeHUD(_ frame: DriveFrame) -> DriveHUD {
        var hud = DriveHUD()
        hud.speedMph = Int((abs(frame.speed) * 2.236_94).rounded())
        let left = max(0, slice.drive.finish - frame[.best])
        hud.toFinish = left > 0 ? String(format: "%@ %.1f mi", slice.drive.finishName, left / 1609.344) : slice.drive.finishName
        if frame.wrongWay { hud.warning = "Wrong way" } else if frame.offer == 1 { hud.warning = "Back to the road: putting you back" } else if frame.offer == 2 { hud.warning = "Stuck: putting you back" }
        if let sight = slice.drive.sights?.first(where: { frame.routeS > $0.s - 160 && frame.routeS < $0.s + 40 }) {
            hud.sight = sight.name
            hud.sightLine = sight.line
        }
        hud.guide = guideLine
        return hud
    }
}
