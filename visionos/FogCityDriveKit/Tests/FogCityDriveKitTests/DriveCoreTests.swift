import XCTest
@testable import FogCityDriveKit

/// The game's driving code under Apple's JavaScript engine drives as it does in the web game's
/// engine: the representative drive (visionos/tests/representative-drive.mjs) replayed through
/// the same bridge calls, against the frames Node recorded (visionos/tools/export-reference.mjs).
final class DriveCoreTests: XCTestCase {
    struct Reference: Decodable {
        struct Step: Decodable { var ticks: Int; var call: [Double] }
        struct Event: Decodable { var tick: Int; var type: String }
        var fields: [String]
        var poseFields: [String]
        var every: Int
        var ticks: Int
        var script: [Step]
        var frames: [[Double]]
        var poses: [[Double]]
        var events: [Event]
        var final: [Double]
    }

    func makeCore() throws -> DriveCore { try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice) }

    static func input(_ call: [Double]) -> DriveInput {
        let a = call[1], b = call[2], c = call[3], d = call[4], e = call[5]
        switch Int(call[0]) {
        case 0: return .pad(stickX: a, rt: b, lt: c, rb: d, rs: e > 0.5)
        case 1: return .digital(DigitalKeys(rawValue: Int(a)))
        case 2: return .assist(cruise: a, gas: b, brake: c, lane: d)
        default: return .raw(throttle: a, steer: b, handbrake: c, kickdown: d > 0.5)
        }
    }

    func testFieldListsMatchTheBundle() throws {
        let core = try makeCore()
        let names = core.scriptFieldNames()
        XCTAssertEqual(names.frame, FrameField.names, "FrameField must list FRAME_FIELDS of visionos/core/drive-core.mjs in order")
        XCTAssertEqual(names.pose, PoseField.names, "PoseField must list POSE_FIELDS of visionos/core/drive-core.mjs in order")
        XCTAssertEqual(core.info.slice, "embarcadero")
        XCTAssertEqual(core.info.dt, 1.0 / 60.0, accuracy: 1e-12)
        XCTAssertEqual(core.humChord.count, 4)
        XCTAssertEqual(core.frame.tick, 0)
    }

    func testTheReferenceDriveReplaysInJavaScriptCore() throws {
        let ref = try JSONDecoder().decode(Reference.self, from: Data(contentsOf: Paths.fixtures.appendingPathComponent("reference-drive.json")))
        XCTAssertEqual(ref.fields, FrameField.names)
        let core = try makeCore()
        var tick = 0, sample = 0
        var firstDivergence: Int?
        var worstPosition = 0.0, worstEarly = 0.0
        var events: [String] = []
        for step in ref.script {
            let input = DriveCoreTests.input(step.call)
            for _ in 0..<step.ticks {
                let frame = core.step(input)
                events += core.takeEvents().map { "\(tick):\($0.type)" }
                if tick % ref.every == 0 {
                    let want = ref.frames[sample]
                    let pose = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
                    let dx = abs(frame[.x] - want[FrameField.x.rawValue]) + abs(frame[.z] - want[FrameField.z.rawValue]) + abs(frame[.y] - want[FrameField.y.rawValue])
                    worstPosition = max(worstPosition, dx)
                    if tick < 600 { worstEarly = max(worstEarly, dx) }
                    let same = zip(frame.values, want).allSatisfy { abs($0 - $1) <= 1e-9 * max(1, abs($1)) }
                        && zip(pose.values, ref.poses[sample]).allSatisfy { abs($0 - $1) <= 1e-9 * max(1, abs($1)) }
                    if !same && firstDivergence == nil { firstDivergence = tick }
                    sample += 1
                }
                tick += 1
            }
        }
        let wantEvents = ref.events.map { "\($0.tick):\($0.type)" }
        print("JSC replay: \(tick) ticks; first divergence at tick \(firstDivergence.map(String.init) ?? "none"); worst position error \(worstPosition) m (first 10 s: \(worstEarly) m); events \(events) vs \(wantEvents)")
        XCTAssertEqual(tick, ref.ticks)
        XCTAssertLessThan(worstEarly, 1e-6, "the first ten seconds drive the same under JavaScriptCore")
        // The game's Math.sin/cos/atan2 may round in the last bit differently in JavaScriptCore and
        // V8, and a long drive with crashes amplifies a last-bit difference. The opening must match;
        // past the first divergence the drive must still be the same drive: it finishes on Marina Boulevard.
        XCTAssertEqual(core.frame.finished, ref.final[FrameField.finished.rawValue] > 0.5, "the drive reaches the finish under JavaScriptCore")
        if firstDivergence == nil {
            XCTAssertEqual(events, wantEvents)
            XCTAssertEqual(core.frame[.recoveries], ref.final[FrameField.recoveries.rawValue])
        } else {
            XCTAssertLessThan(worstPosition, 25, "a last-bit divergence stays a nudge, not a different route")
        }
    }

    func testATickFitsWellInsideAFrame() throws {
        let core = try makeCore()
        for _ in 0..<240 { core.step(.assist(cruise: 0, gas: 1, brake: 0, lane: 0)) }
        var times: [Double] = []
        for i in 0..<1200 {
            let t0 = DispatchTime.now().uptimeNanoseconds
            core.step(i % 3 == 0 ? .pad(stickX: 0.2, rt: 0.8, lt: 0, rb: 0, rs: false) : .assist(cruise: 0, gas: 1, brake: 0, lane: 0))
            _ = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
            _ = core.takeEvents()
            times.append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6)
        }
        times.sort()
        let median = times[times.count / 2], p99 = times[times.count * 99 / 100]
        let jit = ProcessInfo.processInfo.environment["JSC_useJIT"] ?? "default"
        print("JSC tick (JIT \(jit)): median \(String(format: "%.3f", median)) ms, p99 \(String(format: "%.3f", p99)) ms")
        XCTAssertLessThan(median, 4, "a 60 Hz tick must leave most of a 90 Hz frame for drawing")
    }

    func testResetAndRecover() throws {
        let core = try makeCore()
        let start = core.frame
        for _ in 0..<300 { core.step(.assist(cruise: 0, gas: 1, brake: 0, lane: 0)) }
        XCTAssertGreaterThan(core.frame.routeS, start.routeS + 20)
        core.recover()
        XCTAssertEqual(core.takeEvents().first?.type, "recover")
        core.reset()
        XCTAssertEqual(core.frame.tick, 0)
        XCTAssertEqual(core.frame[.x], start[.x], accuracy: 1e-9)
    }
}
