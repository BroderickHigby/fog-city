#if os(macOS)
import XCTest
import WebKit
import JavaScriptCore
@testable import FogCityDriveKit

/// The headset's app runs the game's code in an app JavaScript context, and an app's JavaScriptCore
/// has no JIT there (the interpreter only: about 20 ms a tick among traffic and people on GitHub's
/// Intel Mac with the JIT off, against a 16.7 ms tick). A WKWebView's JavaScript runs in WebKit's
/// own process, which keeps its JIT. Here, on this Mac: the same drive among traffic and people
/// through a hidden web view, each tick one call that steps the game and hands back what the app
/// reads of it every tick (the frame, the cab's pose, the traffic and the people in sight, the
/// events), packed into one string, its round trip included; and the game's own share of it timed
/// inside the page. The web view's game must be this process's game tick for tick (the same
/// engine), which the test holds. The timing is informational: it is the evidence for driving the
/// game through a web view on the headset (README, hardware item 2), whose own numbers still need
/// the headset.
final class WebEngineTimingTests: XCTestCase {
    /// Waits for a web view's page to finish loading.
    final class Loaded: NSObject, WKNavigationDelegate {
        var done: XCTestExpectation?
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { done?.fulfill() }
    }

    /// What one tick hands back from the page: the frame, the pose, the traffic, the people, each
    /// as numbers in one Float64Array (a header of their counts first), as base64; the events'
    /// JSON; and how long the page's own work took (ms).
    static let page = """
    window.__fogTick = function (mode, a, b, c, d, e) {
      const t0 = performance.now(), core = window.__fogBridge;
      const parts = [core.tick(mode, a, b, c, d, e), core.pose(0.5, 1 / 90), core.trafficPoses(), core.peoplePoses()];
      const events = core.events();
      let n = 1 + parts.length;
      for (const p of parts) n += p.length;
      const out = new Float64Array(n);
      out[0] = parts.length;
      let k = 1;
      for (const p of parts) out[k++] = p.length;
      for (const p of parts) { out.set(p, k); k += p.length; }
      const bytes = new Uint8Array(out.buffer);
      let text = '';
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return [btoa(text), events, performance.now() - t0];
    };
    """

    func testATickAmongPeopleInAHiddenWebViewTiming() throws {
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 16, height: 16), configuration: WKWebViewConfiguration())
        let loaded = Loaded()
        loaded.done = XCTestExpectation(description: "the page")
        web.navigationDelegate = loaded
        web.loadHTMLString("<!DOCTYPE html><title>Fog City core</title>", baseURL: nil)
        guard XCTWaiter().wait(for: [loaded.done!], timeout: 60) == .completed else { throw XCTSkip("no web view page within 60 s on this Mac") }
        /// A script in the page's global scope, waited for (never past `timeout`).
        func evaluate(_ script: String, timeout: TimeInterval = 180) throws -> Any? {
            let done = XCTestExpectation(description: "a script")
            var result: Result<Any?, Error> = .success(nil)
            web.evaluateJavaScript(script) { value, error in result = error.map { .failure($0) } ?? .success(value); done.fulfill() }
            guard XCTWaiter().wait(for: [done], timeout: timeout) == .completed else { throw XCTSkip("the web view did not answer within \(timeout) s") }
            return try result.get()
        }
        /// A function body in the page, with arguments, waited for.
        func call(_ body: String, _ arguments: [String: Any] = [:], timeout: TimeInterval = 180) throws -> Any? {
            let done = XCTestExpectation(description: "a call")
            var result: Result<Any, Error> = .success(NSNull())
            web.callAsyncJavaScript(body, arguments: arguments, in: nil, in: .page) { value in result = value; done.fulfill() }
            guard XCTWaiter().wait(for: [done], timeout: timeout) == .completed else { throw XCTSkip("the web view did not answer within \(timeout) s") }
            return try result.get()
        }

        let began = DispatchTime.now().uptimeNanoseconds
        _ = try evaluate(String(contentsOf: Paths.bundle, encoding: .utf8) + "\n;0")
        _ = try evaluate(Self.page + "\n;0")
        let slice = try String(contentsOf: Paths.slice, encoding: .utf8), people = try String(contentsOf: Paths.people, encoding: .utf8)
        let handed = try call("window.__fogBridge = FogCityDriveCore.createBridge(slice, { traffic: true }); return window.__fogBridge.populate(people);", ["slice": slice, "people": people]) as? NSNumber
        let made = Double(DispatchTime.now().uptimeNanoseconds - began) / 1e6
        XCTAssertEqual(handed?.intValue, 1656, "the people on the pavements in the page")

        // The same drive in this process (PeopleTests' cruise from the Ferry Building), beside it.
        let core = try DriveCore(bundleURL: Paths.bundle, sliceURL: Paths.slice, traffic: true)
        try core.populate(people: String(contentsOf: Paths.people, encoding: .utf8))
        let cruise = DriveInput.assist(cruise: 13.41, gas: 0, brake: 0, lane: 0)
        let warm = 240, ticks = 1200
        _ = try call("for (let i = 0; i < \(warm); i++) { window.__fogBridge.tick(2, 13.41, 0, 0, 0, 0); window.__fogBridge.events(); } return 0;")
        for _ in 0..<warm { core.step(cruise); _ = core.takeEvents() }

        var calls: [Double] = [], inside: [Double] = [], last: [Double] = [], bytes = 0, differ = 0
        for tick in 0..<ticks {
            let t0 = DispatchTime.now().uptimeNanoseconds
            guard let answer = try call("return window.__fogTick(2, 13.41, 0, 0, 0, 0);") as? [Any], answer.count == 3,
                  let text = answer[0] as? String, let data = Data(base64Encoded: text), let ms = answer[2] as? NSNumber else {
                return XCTFail("tick \(tick): the page's answer")
            }
            let numbers: [Double] = data.withUnsafeBytes { raw in (0..<(raw.count / 8)).map { raw.loadUnaligned(fromByteOffset: $0 * 8, as: Double.self) } }
            calls.append(Double(DispatchTime.now().uptimeNanoseconds - t0) / 1e6)
            inside.append(ms.doubleValue)
            bytes += data.count
            // (the frame: the first part)
            let count = Int(numbers[0]), frameLength = Int(numbers[1])
            last = Array(numbers[(1 + count)..<(1 + count + frameLength)])
            // (this process's game, the same tick)
            core.step(cruise)
            _ = core.pose(alpha: 0.5, dt: 1.0 / 90.0)
            _ = core.trafficPoses()
            _ = core.peoplePoses()
            _ = core.takeEvents()
            let mine = DriveCore.invoke(core.bridge, "frame", [], DriveCore.doubles)
            if !zip(mine, last).allSatisfy({ $0 == $1 || ($0.isNaN && $1.isNaN) }) || mine.count != last.count { differ += 1 }
        }
        func spread(_ times: [Double]) -> (median: Double, p99: Double) {
            let sorted = times.sorted()
            return (sorted[sorted.count / 2], sorted[sorted.count * 99 / 100])
        }
        func ms(_ value: Double) -> String { String(format: "%.3f", value) }
        let round = spread(calls), game = spread(inside)
        let jit = ProcessInfo.processInfo.environment["JSC_useJIT"] ?? "default"
        print("JSC tick among traffic and people in a hidden web view (WebKit's own process and JIT; this process's JIT \(jit)): a tick's call median \(ms(round.median)) ms, p99 \(ms(round.p99)) ms, of it the game in the page median \(ms(game.median)) ms, p99 \(ms(game.p99)) ms; \(bytes / ticks) bytes a tick handed back; the page made in \(ms(made)) ms; \(differ) of \(ticks) ticks' frames differ from this process's")
        XCTAssertEqual(differ, 0, "the page's game is this process's game, tick for tick")
        XCTAssertEqual(core.people, 1656)
    }
}
#endif
