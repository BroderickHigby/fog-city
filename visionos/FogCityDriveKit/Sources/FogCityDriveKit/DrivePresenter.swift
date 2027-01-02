import Foundation
import simd

/// What a drawn frame adds to the game's ticks, with none of the game's code in it: the cockpit rig
/// around the seated player, the comfort vignette, and the black fade over put-backs and restarts.
/// It runs where the frames are drawn, also when the game ticks on a thread of its own (DriveRunner).
public struct DrivePresenter {
    public private(set) var rig: CockpitRig
    public private(set) var vignette = ComfortVignette()
    /// Black over the view, 0...1 (it opens on black).
    public private(set) var fade: Double = 1
    private var fadeHold: Double = 0.2
    /// The seat was centred on a tracked head pose (the first one centres it by itself).
    public var recentered = false
    /// A change of place's cover stood in the last frame (playground/hop.js): its own picture hides the car
    /// put there, and the challenge's start puts it there once more as the picture goes, so neither is a black fade.
    private var hopSeen = false

    public init(eye: SIMD3<Double>) {
        rig = CockpitRig(eye: eye)
    }

    public var calibration: RigCalibration {
        get { rig.calibration }
        set { rig.calibration = newValue }
    }

    /// The frame to draw for what the game said: `step.pose` and `step.rivals` placed around the
    /// player. `recenter`: the player asked for the seat to be centred on where their head is now.
    public mutating func present(_ step: DriveLoop.Step, dt: Double, inputs: DriveLoop.Inputs, recenter: Bool = false) -> DriveLoop.Output {
        if !recentered, let h = inputs.head { rig.calibration = RigCalibration.from(head: h); recentered = true }
        if recenter { rig.calibration = inputs.head.map(RigCalibration.from(head:)) ?? .seated }
        if step.askedRecover { fade = max(fade, 0.6) }
        if step.restarted {
            rig.snap()
            vignette.reset()
            fade = 1
            fadeHold = 0.15
        }
        rig.settings = RigSettings(reduceMotion: inputs.reduceMotion)
        vignette.settings = inputs.comfort
        vignette.reduceMotion = inputs.reduceMotion
        // (the game put the car back: full black while it is moved; under the cover of a change of place its picture)
        // (a frame without a hud keeps what the last one said; the loop reads one each frame while the cover stands)
        let hopNow = step.hud.map { $0.playground?.hop != nil } ?? hopSeen
        if step.events.contains(where: { $0.type == "recover" }) {
            if !(hopNow || hopSeen) {
                fade = max(fade, 1)
                fadeHold = 0.12
            }
            rig.snap()
        }
        hopSeen = hopNow
        let out = rig.update(pose: step.pose, dt: dt)
        let strength = step.phase == .driving ? vignette.update(frame: step.frame, dt: dt) : 0
        if fadeHold > 0 { fadeHold -= dt } else { fade = max(0, fade - dt * 2.5) }
        return DriveLoop.Output(rig: out, pose: step.pose, frame: step.frame, ticks: step.ticks, events: step.events, vignette: strength, fade: fade,
                                phase: step.phase, phaseChanged: step.phaseChanged, restarted: step.restarted, radio: step.radio, hud: step.hud,
                                rivals: step.rivals, hold: step.hold, spoken: step.spoken, traffic: step.traffic, people: step.people, animals: step.animals, boats: step.boats, airTaxis: step.airTaxis, publicArt: step.publicArt,
                                fareMark: step.fareMark, rivalLamps: step.rivalLamps, streetcars: step.streetcars, streetcarRiders: step.streetcarRiders, ghost: step.ghost,
                                fans: step.fans, fansRead: step.fansRead, fanBodies: step.fanBodies, near: step.near, boarding: step.boarding, marks: step.marks, soil: step.soil, raceFx: step.raceFx,
                                parkLife: step.parkLife, parkPoses: step.parkPoses, crowdBodies: step.crowdBodies, crowdHidden: step.crowdHidden, parkRead: step.parkRead, parkProps: step.parkProps, parkBodyProps: step.parkBodyProps, parkBodyFigures: step.parkBodyFigures, kites: step.kites, trailBikes: step.trailBikes, trailKites: step.trailKites,
                                cableCars: step.cableCars, cableCrew: step.cableCrew, map: step.map, mapSheet: step.mapSheet, carVoice: step.carVoice, nosVoice: step.nosVoice, wharfCars: step.wharfCars, getaway: step.getaway, loopCues: step.loopCues)
    }
}
