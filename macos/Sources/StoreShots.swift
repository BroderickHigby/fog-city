import Foundation
import ImageIO
import UniformTypeIdentifiers
import WebKit
#if os(iOS)
import UIKit
#else
import AppKit
#endif

/// App Store screenshots (`--store-shots`). The Mac app and the iPhone and iPad app take the same five
/// scenes from the game inside the app. Each scene opens the game at its own address (a start, a
/// weather and the test hooks `?perf`), plays to its moment, holds the game still, waits until the
/// city round the camera has loaded, hides the test overlay and saves the screen as a PNG with no
/// transparency. The game draws at the screen's own resolution for these pictures
/// (`?pixelRatio=device`); players get the usual picture. `ios/store-shots.sh` and
/// `macos/store-shots.sh` run the scenes and check the sizes that App Store Connect accepts.
struct StoreShot {
    /// The file name. Its number is the order in App Store Connect.
    let name: String
    /// The scene's part of the game address.
    let query: [(String, String)]
    let steps: [Step]

    struct Step {
        /// Runs every half second until it gives something other than null or false.
        var run: String? = nil
        /// Runs before each check of `until`, for example a pedal held down.
        var hold: String? = nil
        /// The moment to wait for, checked four times a second.
        var until: String? = nil
        var timeout: Double = 120
        /// Seconds to wait after the step.
        var pause: Double = 0
    }

    /// Every scene: no online service, the test hooks, the High picture at the screen's resolution.
    static let common: [(String, String)] = [
        ("mp", "0"), ("board", "0"), ("analytics", "off"), ("perf", "1"), ("quality", "high"), ("pixelRatio", "device"),
    ]

    /// The page of this scene is loaded, its start menu takes input and the screen is wide. An iPad
    /// (a touch screen at least 744 points on its short side) may stay tall: iPadOS refuses the turn to
    /// landscape in its windowed mode, and App Store Connect accepts portrait iPad screenshots.
    static func ready(_ name: String) -> String {
        """
        (() => {
          if (new URLSearchParams(location.search).get('storeShot') !== '\(name)') return null;
          const game = window.__waterfront?.info(), canvas = document.querySelector('#world canvas');
          const drive = document.getElementById('drive');
          const iPad = navigator.maxTouchPoints > 1 && Math.min(innerWidth, innerHeight) >= 744;
          return game && drive && !drive.disabled && canvas?.width > 0 && game.draws > 0 && (innerWidth > innerHeight || iPad)
            ? { mode: game.mode } : null;
        })()
        """
    }

    /// The city round the camera is complete (the game's own test before a start: the near tiles, and
    /// no file, texture or shader still on its way), for two seconds in a row. The runner clears
    /// `__storeShotCalm` before each step.
    static let settled = """
        (() => {
          const now = performance.now();
          if (window.__airPerf?.info().ready?.cityReady !== true) { window.__storeShotCalm = 0; return null; }
          window.__storeShotCalm ||= now;
          return now - window.__storeShotCalm > 2000 ? true : null;
        })()
        """

    /// The game's sound off, as in the automated check: a screenshot run makes no noise.
    static let mute = """
        (() => {
          const mute = document.getElementById('mute');
          if (!mute) return null;
          if (mute.getAttribute('aria-pressed') !== 'false') mute.click();
          return mute.getAttribute('aria-pressed') === 'false' ? true : null;
        })()
        """

    /// "Take the wheel".
    static let takeWheel = """
        (() => { const drive = document.getElementById('drive'); if (!drive || drive.disabled) return null; drive.click(); return true; })()
        """

    /// The driver is in the cab, on the ground.
    static let driving = """
        (() => { const g = window.__waterfront.info(); return g.mode === 'driver' && g.car.grounded ? true : null; })()
        """

    /// "Start race" on the opening grid.
    static let startRace = """
        (() => { const race = document.getElementById('sticky-intro-race'); if (!race || race.disabled) return null; race.click(); return true; })()
        """

    /// The race clock runs.
    static let racing = """
        (() => window.__waterfront.info().race?.phase === 'racing' ? true : null)()
        """

    /// The cab is faster than this, in metres per second (15 m/s is 34 mph).
    static func faster(than speed: Double) -> String {
        """
        (() => { const g = window.__waterfront.info(); return g.mode === 'driver' && g.car.speed > \(speed) ? true : null; })()
        """
    }

    /// Gas: the right stick pushed up on a touch screen (its keyboard and assistive input, which the
    /// game reads like a thumb), the W key elsewhere. Sent again at each check: a moved cab lets go.
    static let gas = """
        (() => {
          const stick = document.getElementById('drive-stick');
          if (matchMedia('(pointer: coarse)').matches && stick?.getClientRects().length) {
            stick.value = '100';
            stick.dispatchEvent(new Event('input', { bubbles: true }));
          } else {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', repeat: true, bubbles: true, cancelable: true }));
          }
          return true;
        })()
        """

    /// Puts the cab on a street at x, z (metres from the Ferry Building clock tower, +x east, +z south),
    /// facing the compass bearing `heading` (radians clockwise from north), rolling at `speed` m/s.
    static func place(x: Double, z: Double, heading: Double, speed: Double) -> String {
        """
        (() => window.__waterfront.placeCar(\(x), \(z), \(heading), \(speed)) ? true : null)()
        """
    }

    /// Holds the game still (the frame-by-frame film clock of the test hooks): the cab stays where it
    /// is, at its speed, while the city round it finishes loading.
    static let holdStill = """
        (() => window.__waterfront.film({ clock: true }) ? true : null)()
        """

    /// Hides the race and radio caption box (Dax and Bay FM lines): only the race scene keeps it.
    static let hideCaption = """
        (() => {
          const style = document.createElement('style');
          style.textContent = '#race-caption { display: none !important; }';
          document.head.append(style);
          return true;
        })()
        """

    /// The test overlay (`?perf`) is not part of the game.
    static let hideTestOverlay = """
        (() => {
          const style = document.createElement('style');
          style.textContent = '#perf { display: none !important; }';
          document.head.append(style);
          return true;
        })()
        """

    /// What the receipt notes about each picture.
    static let facts = """
        (() => {
          const g = window.__waterfront?.info(), canvas = document.querySelector('#world canvas');
          const car = g?.car ?? {};
          return { mode: g?.mode ?? '', weather: g?.weather ?? '', speed: Math.round((car.speed ?? 0) * 10) / 10,
            at: [Math.round(car.x ?? 0), Math.round(car.z ?? 0)], racing: g?.race?.phase === 'racing',
            cityReady: window.__airPerf?.info().ready?.cityReady === true,
            viewport: [innerWidth, innerHeight, devicePixelRatio], canvas: canvas ? [canvas.width, canvas.height] : [],
            frames: window.__fogCityShotFrames?.() ?? null };
        })()
        """

    /// In a simulator or a Mac with its display asleep, WebKit can stop handing a page its frames. Then
    /// the shot runner hands them over itself, only after 1.5 s without a frame from WebKit, as the Mac
    /// check does for a hidden window. The receipt counts both kinds.
    static let frameKeeper = """
        (() => {
          const native = requestAnimationFrame.bind(window), cancel = cancelAnimationFrame.bind(window);
          const pending = new Map();
          let last = performance.now(), nativeFrames = 0, handedFrames = 0;
          window.requestAnimationFrame = callback => {
            const id = native(time => {
              if (!pending.delete(id)) return;
              last = performance.now();
              nativeFrames++;
              callback(time);
            });
            pending.set(id, callback);
            return id;
          };
          window.cancelAnimationFrame = id => { pending.delete(id); cancel(id); };
          window.__fogCityShotFrames = () => {
            if (performance.now() - last > 1500) {
              for (const [id, callback] of [...pending]) {
                if (!pending.delete(id)) continue;
                cancel(id);
                handedFrames++;
                callback(performance.now());
              }
            }
            return { nativeFrames, handedFrames };
          };
        })()
        """

    static let all: [StoreShot] = [
        // 1. The race against Dax from the Ferry Building: places, race clock and Dax's line on screen.
        StoreShot(name: "1-race", query: [("opening", "1"), ("weather", "clear")], steps: [
            Step(until: settled, timeout: 240),
            Step(run: startRace),
            Step(until: racing, timeout: 60),
            Step(hold: gas, until: faster(than: 15), timeout: 90),
            Step(run: holdStill),
            Step(until: settled, timeout: 120, pause: 1),
        ]),
        // 2. Marine Drive at dusk, toward Fort Point: the Golden Gate Bridge over the water on the right.
        StoreShot(name: "2-golden-gate", query: [("view", "crissy"), ("weather", "dusk")], steps: [
            Step(until: settled, timeout: 240),
            Step(run: takeWheel),
            Step(until: driving, timeout: 60),
            Step(run: place(x: -6879.0, z: -1465.1, heading: -1.1484, speed: 12), pause: 2),
            Step(hold: gas, until: faster(than: 10), timeout: 60),
            Step(run: holdStill),
            Step(until: settled, timeout: 120, pause: 1),
        ]),
        // 3. North Beach on a clear day: Greenwich Street, Coit Tower up the hill ahead.
        StoreShot(name: "3-north-beach", query: [("view", "north-beach"), ("weather", "clear")], steps: [
            Step(until: settled, timeout: 240),
            Step(run: takeWheel),
            Step(until: driving, timeout: 60),
            Step(run: place(x: -1599.4, z: -721.7, heading: 1.4137, speed: 11), pause: 2),
            Step(hold: gas, until: faster(than: 9), timeout: 60),
            Step(run: holdStill),
            Step(until: settled, timeout: 120, pause: 1),
        ]),
        // 4. Fisherman's Wharf at night, on the way to a fare.
        StoreShot(name: "4-night", query: [("view", "wharf"), ("weather", "night")], steps: [
            Step(until: settled, timeout: 240),
            Step(run: takeWheel),
            Step(until: driving, timeout: 60),
            Step(hold: gas, until: faster(than: 12), timeout: 60),
            Step(run: holdStill),
            Step(until: settled, timeout: 120, pause: 1),
        ]),
        // 5. The start menu at the Ferry Building, at dusk.
        StoreShot(name: "5-menu", query: [("view", "ferry"), ("weather", "dusk")], steps: [
            Step(until: settled, timeout: 240, pause: 2),
        ]),
    ]
}

/// Opens each scene in the game's web view and saves its picture and a receipt (`store-shots.json`).
@MainActor
final class StoreShotRunner {
    private let web: WKWebView
    private let base: URL
    private let folder: URL
    private let finished: (URL) -> Void
    /// `--store-shot=race` takes only the scenes whose name holds "race".
    private let only = CommandLine.arguments.first(where: { $0.hasPrefix("--store-shot=") })
        .map { String($0.dropFirst("--store-shot=".count)) }

    init(web: WKWebView, base: URL, folder: URL, finished: @escaping (URL) -> Void) {
        self.web = web
        self.base = base
        self.folder = folder
        self.finished = finished
    }

    func start() {
        Task {
            try? FileManager.default.removeItem(at: folder)
            try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var shots: [[String: Any]] = []
            for shot in StoreShot.all where only.map({ shot.name.contains($0) }) ?? true {
                shots.append(await take(shot))
            }
            var receipt: [String: Any] = ["shots": shots, "source": base.scheme == "fogcity-game" ? "bundled" : "online"]
            if !JSONSerialization.isValidJSONObject(receipt) { receipt = ["shots": String(describing: shots)] }
            if let data = try? JSONSerialization.data(withJSONObject: receipt, options: [.prettyPrinted, .sortedKeys]) {
                try? data.write(to: folder.appendingPathComponent("store-shots.json"), options: .atomic)
            }
            print("FogCityShots: finished " + folder.path)
            finished(folder)
        }
    }

    private func take(_ shot: StoreShot) async -> [String: Any] {
        let started = Date()
        func failed(_ reason: String) -> [String: Any] {
            print("FogCityShots: \(shot.name) failed: \(reason)")
            return ["name": shot.name, "pass": false, "error": reason, "seconds": Int(Date().timeIntervalSince(started))]
        }
        guard var parts = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return failed("No address") }
        parts.queryItems = (StoreShot.common + shot.query + [("storeShot", shot.name)]).map { URLQueryItem(name: $0.0, value: $0.1) }
        guard let address = parts.url else { return failed("No address") }
        print("FogCityShots: opening " + address.absoluteString)
        web.load(URLRequest(url: address))
        guard await wait(for: StoreShot.ready(shot.name), timeout: 300) else { return failed("The start menu did not open") }
        _ = await wait(for: StoreShot.mute, timeout: 10, every: 0.5)
        for (index, step) in shot.steps.enumerated() {
            _ = try? await web.evaluateJavaScript("window.__storeShotCalm = 0; true")
            if let run = step.run, !(await wait(for: run, timeout: 60, every: 0.5)) {
                return failed("Step \(index + 1) did not run")
            }
            if let until = step.until, !(await wait(for: until, timeout: step.timeout, hold: step.hold)) {
                return failed("Step \(index + 1) did not happen in \(Int(step.timeout)) s")
            }
            if step.pause > 0 { try? await Task.sleep(nanoseconds: UInt64(step.pause * 1_000_000_000)) }
        }
        _ = try? await web.evaluateJavaScript(StoreShot.hideTestOverlay)
        if shot.name != "1-race" { _ = try? await web.evaluateJavaScript(StoreShot.hideCaption) }
        try? await Task.sleep(nanoseconds: 1_500_000_000)
        let facts = (try? await web.evaluateJavaScript(StoreShot.facts)) as? [String: Any] ?? [:]
        guard let image = await snapshotPNG() else { return failed("WebKit gave no picture") }
        let file = folder.appendingPathComponent(shot.name + ".png")
        do { try image.png.write(to: file, options: .atomic) } catch { return failed("Could not save the picture: \(error.localizedDescription)") }
        // The game stays still for 4 s after this line: ios/store-shots.sh also takes the simulator's own
        // screenshot then, in case WebKit's picture lacks the 3D view.
        print("FogCityShots: saved \(file.lastPathComponent) \(image.width)x\(image.height)")
        try? await Task.sleep(nanoseconds: 4_000_000_000)
        var result: [String: Any] = ["name": shot.name, "pass": true, "file": file.lastPathComponent,
                                     "width": image.width, "height": image.height,
                                     "seconds": Int(Date().timeIntervalSince(started))]
        if JSONSerialization.isValidJSONObject(facts) { result["facts"] = facts }
        return result
    }

    /// Checks `javascript` until it gives something other than null or false.
    private func wait(for javascript: String, timeout: Double, hold: String? = nil, every: Double = 0.25) async -> Bool {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            _ = try? await web.evaluateJavaScript("window.__fogCityShotFrames?.(); true")
            if let hold { _ = try? await web.evaluateJavaScript(hold) }
            if let value = try? await web.evaluateJavaScript(javascript), Self.given(value) { return true }
            try? await Task.sleep(nanoseconds: UInt64(every * 1_000_000_000))
        }
        return false
    }

    private static func given(_ value: Any) -> Bool {
        if value is NSNull { return false }
        if let flag = value as? Bool { return flag }
        return true
    }

    /// The web view as an opaque PNG at the screen's pixel size (as the checks take their pictures).
    private func snapshotPNG() async -> (png: Data, width: Int, height: Int)? {
        let config = WKSnapshotConfiguration()
        config.afterScreenUpdates = false
        guard let image = try? await web.takeSnapshot(configuration: config) else { return nil }
        #if os(iOS)
        guard let source = image.cgImage else { return nil }
        #else
        guard let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
              let source = bitmap.cgImage else { return nil }
        #endif
        let width = source.width, height = source.height
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                      space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        context.setFillColor(CGColor(srgbRed: 0, green: 0, blue: 0, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        context.draw(source, in: CGRect(x: 0, y: 0, width: width, height: height))
        guard let flat = context.makeImage() else { return nil }
        let data = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(data as CFMutableData, UTType.png.identifier as CFString, 1, nil)
        else { return nil }
        CGImageDestinationAddImage(destination, flat, nil)
        guard CGImageDestinationFinalize(destination) else { return nil }
        return (data as Data, width, height)
    }
}
