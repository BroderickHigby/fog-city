import XCTest
import simd
@testable import FogCityDriveKit

final class RigTests: XCTestCase {
    let eye = SIMD3<Double>(-0.37, 1.155, 0.855)

    func pose(x: Double = 120, y: Double = 3, z: Double = -40, heading: Double = 0.7, pitch: Double = 0, roll: Double = 0,
              springPitch: Double = 0, springRoll: Double = 0, springOffset: Double = 0, tumble: Bool = false) -> DrivePose {
        var p = DrivePose.standing(x: x, y: y, z: z, heading: heading)
        p.values[PoseField.pitch.rawValue] = pitch
        p.values[PoseField.roll.rawValue] = roll
        p.values[PoseField.springPitch.rawValue] = springPitch
        p.values[PoseField.springRoll.rawValue] = springRoll
        p.values[PoseField.springOffset.rawValue] = springOffset
        p.values[PoseField.tumble.rawValue] = tumble ? 1 : 0
        return p
    }

    func testTheHorizonStaysLevelWhateverTheCarDoes() {
        var rig = CockpitRig(eye: eye, calibration: RigCalibration(head: SIMD3(0.1, 1.15, -0.05), yaw: 0.4))
        for (pitch, roll) in [(0.0, 0.0), (0.2, -0.1), (-0.35, 0.5), (1.2, 2.8)] {
            let out = rig.update(pose: pose(pitch: pitch, roll: roll, springPitch: 0.05, springRoll: -0.04, springOffset: 0.03), dt: 1.0 / 90)
            let up = SIMD3<Float>(out.world.columns.1.x, out.world.columns.1.y, out.world.columns.1.z)
            XCTAssertEqual(up.y, 1, accuracy: 1e-6, "world up stays up")
            XCTAssertEqual(out.world.columns.0.y, 0, accuracy: 1e-6)
            XCTAssertEqual(out.world.columns.2.y, 0, accuracy: 1e-6)
        }
    }

    func testTheDriversEyeIsThePlayersHeadAndAheadIsWhereTheyFaced() {
        let calibration = RigCalibration(head: SIMD3(0.2, 1.1, 0.3), yaw: -0.6)
        var rig = CockpitRig(eye: eye, calibration: calibration)
        for heading in [0.0, 0.7, -2.4, 3.1] {
            rig.snap()
            let out = rig.update(pose: pose(heading: heading), dt: 1.0 / 90)
            let e = out.eyeInGame
            let atHead = out.world.transformPoint(SIMD3(Float(e.x), Float(e.y), Float(e.z)))
            XCTAssertLessThan(simd_distance(atHead, calibration.head), 2e-3)
            // the car's nose (compass heading: +x east at pi/2, -z north at 0) is the player's ahead
            let nose = SIMD3<Float>(Float(e.x + sin(heading) * 10), Float(e.y), Float(e.z - cos(heading) * 10))
            let ahead = simd_normalize(out.world.transformPoint(nose) - calibration.head)
            let facing = SIMD3<Float>(-sin(calibration.yaw), 0, -cos(calibration.yaw))
            XCTAssertGreaterThan(simd_dot(ahead, facing), 0.9999)
        }
    }

    func testRecenterTakesOnlyTheHeadsYaw() {
        // a head turned 30 degrees left and pitched 20 degrees down
        let yaw = Float.pi / 6, pitch = -Float.pi / 9
        let m = simd_float4x4(simd_quatf(angle: yaw, axis: [0, 1, 0]) * simd_quatf(angle: pitch, axis: [1, 0, 0]))
        var head = m
        head.columns.3 = SIMD4(0.05, 1.24, 0.1, 1)
        let c = RigCalibration.from(head: head)
        XCTAssertEqual(c.yaw, yaw, accuracy: 1e-5)
        XCTAssertEqual(c.head, SIMD3(0.05, 1.24, 0.1))
    }

    func testReduceMotionKeepsTheCabStillAroundThePlayer() {
        var calm = CockpitRig(eye: eye, settings: RigSettings(reduceMotion: true))
        let out = calm.update(pose: pose(pitch: 0.2, roll: -0.15, springPitch: 0.04, springRoll: 0.03, springOffset: 0.05), dt: 1.0 / 90)
        XCTAssertEqual(out.chassis.columns.1.y, 1, accuracy: 1e-6, "no pitch or roll on the cab")
        XCTAssertEqual(out.body, matrix_identity_float4x4)
        // a 0.3 m rise in the road: the calm rig follows it more slowly
        var lively = CockpitRig(eye: eye)
        _ = lively.update(pose: pose(y: 3), dt: 1.0 / 90)
        _ = calm.update(pose: pose(y: 3), dt: 1.0 / 90)
        let a = lively.update(pose: pose(y: 3.3), dt: 0.1).eyeInGame.y, b = calm.update(pose: pose(y: 3.3), dt: 0.1).eyeInGame.y
        XCTAssertGreaterThan(a, b)
        XCTAssertLessThan(b - (3 + eye.y), 0.3)
    }

    func testARollOverNeverTurnsTheCabAroundThePlayer() {
        var rig = CockpitRig(eye: eye)
        let out = rig.update(pose: pose(pitch: 0.3, roll: 2.5, springRoll: 1, tumble: true), dt: 1.0 / 90)
        XCTAssertEqual(out.chassis.columns.1.y, 1, accuracy: 1e-6)
    }
}

final class ClockTests: XCTestCase {
    func testNinetyHertzFramesRunSixtyTicksASecond() {
        var clock = FixedStepClock()
        var steps = 0
        for _ in 0..<90 {
            let r = clock.advance(by: 1.0 / 90)
            steps += r.steps
            XCTAssertGreaterThanOrEqual(r.alpha, 0)
            XCTAssertLessThan(r.alpha, 1)
        }
        XCTAssertTrue((59...60).contains(steps))
    }

    func testAStallDropsTimeInsteadOfSpiralling() {
        var clock = FixedStepClock(maxSteps: 6)
        let r = clock.advance(by: 2)
        XCTAssertLessThanOrEqual(r.steps, 6)
        XCTAssertLessThan(clock.accumulator, clock.dt)
    }
}

final class ControlsTests: XCTestCase {
    let controls = DriveControls()

    func testAControllerDrivesWithTheGamesMapping() {
        var pad = PadState()
        pad.stickX = 0.5; pad.rightTrigger = 0.8; pad.rightShoulder = 1
        XCTAssertEqual(controls.input(mode: .controller, pad: pad, touch: TouchState(), assist: AssistState()),
                       .pad(stickX: 0.5, rt: 0.8, lt: 0, rb: 1, rs: false))
        XCTAssertEqual(controls.input(mode: .controller, pad: PadState(), touch: TouchState(), assist: AssistState()),
                       .pad(stickX: 0, rt: 0, lt: 0, rb: 0, rs: false), "a controller at rest still owns the car")
    }

    func testGazeAndPinchHoldsPedalsAndSteering() {
        var touch = TouchState()
        touch.gas = true; touch.left = true
        XCTAssertEqual(controls.input(mode: .gazePinch, pad: nil, touch: touch, assist: AssistState()), .digital([.gas, .left]))
        touch = TouchState(); touch.brake = true
        XCTAssertEqual(controls.input(mode: .gazePinch, pad: nil, touch: touch, assist: AssistState()), .digital([.reverse]))
    }

    func testAssistedDrivingNeedsOnlyThePace() {
        var assist = AssistState()
        XCTAssertEqual(controls.input(mode: .assisted, pad: nil, touch: TouchState(), assist: assist), .assist(cruise: 0, gas: 0, brake: 0.6, lane: 0))
        assist.moving = true
        assist.shiftLane(1.5)
        XCTAssertEqual(controls.input(mode: .assisted, pad: nil, touch: TouchState(), assist: assist), .assist(cruise: AssistState.paces[1], gas: 0, brake: 0, lane: 1.5))
        assist.shiftLane(10)
        XCTAssertEqual(assist.lane, 3.5)
    }
}

final class ComfortTests: XCTestCase {
    func testTheVignetteFollowsTheCarNotTheHead() {
        var v = ComfortVignette()
        var frame = DriveFrame.zero
        frame.values[FrameField.speed.rawValue] = 12
        for _ in 0..<90 { _ = v.update(frame: frame, dt: 1.0 / 90) }
        XCTAssertLessThan(v.strength, 0.01, "a straight road stays clear")
        frame.values[FrameField.yawRate.rawValue] = 1.4
        for _ in 0..<45 { _ = v.update(frame: frame, dt: 1.0 / 90) }
        XCTAssertGreaterThan(v.strength, 0.3, "a hard turn closes in")
        var off = ComfortVignette(settings: ComfortSettings(vignette: .off))
        for _ in 0..<45 { _ = off.update(frame: frame, dt: 1.0 / 90) }
        XCTAssertEqual(off.strength, 0)
    }

    func testReduceMotionFollowsTheSystemUnlessOverridden() {
        XCTAssertTrue(ComfortSettings().reduceMotion(system: true))
        XCTAssertFalse(ComfortSettings(reduceMotionOverride: false).reduceMotion(system: true))
    }
}
