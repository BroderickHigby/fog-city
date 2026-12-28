import AppKit
import WebKit

/// Optional release verification using the game's existing perf API and actual WebKit input.
@MainActor
final class GameSmoke {
    private let web: WKWebView
    private let window: NSWindow
    private let nativeFrames: Bool
    private var hiddenSince: TimeInterval?
    static let displayError = "The Mac cannot present verification frames. Unlock the Mac, keep the display on and retry."
    static var hasDisplay: Bool { CGDisplayIsActive(CGMainDisplayID()) != 0 }

    /// With `--front` the QA window is the key window. Then a key the page does not use comes back
    /// to the window, as it does for a player, and the receipt counts it (`unusedKeys`).
    private let pressUnusedKey: Bool
    /// What the app adds to the receipt. The run ends when it has answered.
    private let facts: @MainActor () async -> [String: Any]
    init(web: WKWebView, window: NSWindow, nativeFrames: Bool, pressUnusedKey: Bool = false, facts: @escaping @MainActor () async -> [String: Any] = { [:] }) {
        self.nativeFrames = nativeFrames
        self.web = web; self.window = window; self.pressUnusedKey = pressUnusedKey; self.facts = facts
    }

    // WebKit may suppress rAF in a fully occluded window, even with its CPU scheduling enabled.
    // Keep the game's existing frame callback and simulation intact. Only the QA driver supplies
    // presentation ticks when this private, non-key window has actually stopped receiving them.
    static func frameProbe(allowBackgroundTicks: Bool) -> String {
        """
        (() => {
          const native = requestAnimationFrame.bind(window);
          const cancel = cancelAnimationFrame.bind(window);
          const pending = new Map();
          let lastNative = performance.now(), nativeCount = 0, backgroundCount = 0;
          window.requestAnimationFrame = callback => {
            const id = native(time => {
              if (!pending.delete(id)) return;
              lastNative = performance.now();
              nativeCount++;
              callback(time);
            });
            pending.set(id, callback);
            return id;
          };
          window.cancelAnimationFrame = id => { pending.delete(id); cancel(id); };
          window.__macPresentationProbe = () => {
            if (\(allowBackgroundTicks) && document.hidden && performance.now() - lastNative > 3000) {
              const frame = [...pending];
              for (const [id, callback] of frame) {
                if (!pending.delete(id)) continue;
                cancel(id);
                backgroundCount++;
                callback(performance.now());
              }
            }
            return { nativeCount, backgroundCount, visibility: document.visibilityState, focused: document.hasFocus() };
          };
        })()
        """
    }
    private let launch = Date()
    private var stage = "loading"
    private var history: [String] = []
    func note(_ value: String) {
        history.append(value)
        FileHandle.standardError.write(Data((value + "\n").utf8))
    }

    func webContentProcessDidTerminate() {
        // The page can no longer answer the polling loop or provide a snapshot.
        Self.emit(["pass": false, "stage": stage, "error": "WebKit content process terminated",
                "history": history, "url": web.url?.absoluteString ?? ""])
    }

    func start() {
        Task {
            do {
                let ready = try await waitFor("""
                    (() => {
                      const game = window.__waterfront?.info();
                      const canvas = document.querySelector('#world canvas');
                      const drive = document.getElementById('drive');
                      return game && !drive?.disabled && canvas?.width > 0 && game.draws > 0
                        ? { title: document.title, url: location.href, mode: game.mode, draws: game.draws,
                            presentation:window.__macPresentationProbe(), triangles: game.triangles, canvasWidth: canvas.width, canvasHeight: canvas.height } : null
                    })()
                    """)
                let readySeconds = Date().timeIntervalSince(launch)
                stage = "starting"
                note("The WebGL menu is interactive: "+String(describing: ready))
                let started = try await web.evaluateJavaScript("""
                    (() => {
                      const mute = document.getElementById('mute');
                      if (mute.getAttribute('aria-pressed') !== 'false') mute.click();
                      document.getElementById('drive').click();
                      document.getElementById('world').focus();
                      window.__macSmokeKeys = [];
                      addEventListener('keydown', e => window.__macSmokeKeys.push([e.key, e.isTrusted]), true);
                      return mute.getAttribute('aria-pressed') === 'false'
                    })()
                    """)
                guard started as? Bool == true else { throw failure("Game sound did not mute") }
                let initial = try await waitFor("""
                    (() => { const g=window.__waterfront.info();
                      return g.mode === 'driver' && g.car.grounded ? {x:g.car.x,z:g.car.z} : null })()
                    """)
                guard let x = initial["x"] as? Double, let z = initial["z"] as? Double else { throw failure("No initial car position") }
                stage = "driving"
                note("Driver entered at "+String(describing: initial))
                // A populated spawn can hide an empty stretch farther along the street.
                let demo = CommandLine.arguments.contains("--cinematic")
                let minimumMetres = demo ? 100 : 5
                try post("w", 13, .keyDown)
                let driving = try await waitFor("""
                    (() => {
                      const g=window.__waterfront.info();
                      const d=Math.hypot(g.car.x - \(x), g.car.z - \(z));
                      return d > \(minimumMetres) && g.car.grounded && g.mode === 'driver' ? {
                        mode:g.mode, metres:d, speed:g.car.speed, grounded:g.car.grounded, draws:g.draws,
                        triangles:g.triangles, keys:window.__macSmokeKeys, presentation:window.__macPresentationProbe(), landmarks:g.cityLoad?.landmarks, missing:g.cityLoad?.landmarksMissing,
                        httpResources:performance.getEntriesByType('resource').filter(r => /^https?:/.test(r.name)).length,
                        soundOff:document.getElementById('mute').getAttribute('aria-pressed') === 'false',
                        shell:document.documentElement.dataset.fogCityShell || '', secureContext:isSecureContext,
                        macLink:(a => a ? getComputedStyle(a).display : 'absent')(document.querySelector('.mac-link'))
                      } : null;
                    })()
                    """, timeout: demo ? 105 : 50)
                try post("w", 13, .keyUp)
                let bundled = web.url?.scheme == "fogcity-game"
                var street: [String: Any]?
                var shot: String?
                if CommandLine.arguments.contains("--capture-drive") {
                    if bundled {
                        // At first motion the registry may still report zero landmarks. The
                        // authored Ferry preview is already valid, as in the web release probe.
                        stage = "populated waterfront"
                        street = try await waitFor("""
                            (() => {
                              const city = window.__waterfront, g = city.info(), load = g.cityLoad;
                              const cars = city.vehiclesNear(g.car.x, g.car.z, 180);
                              // Measure from the taxi after key-up, not the camera or the spawn.
                              // At 100 m this smaller radius excludes actors left at the start.
                              const near = p => Math.hypot(p.x - g.car.x, p.z - g.car.z) < 85;
                              const vehicles = [...cars.traffic, ...cars.parked, ...cars.kerb];
                              const look = window.__look?.info();
                              const street = window.__macStreet = {
                                revision: document.querySelector('meta[name="fogcity-revision"]')?.content ?? '',
                                metres: Math.hypot(g.car.x - \(x), g.car.z - \(z)),
                                quality: look?.level ?? 'unknown', cinematic: Boolean(look?.cinema),
                                vehicle: g.vehicle, tiles: load.drawn.length, ferry: load.ferryStage,
                                missing: load.landmarksMissing, pedestrians: g.pedestrians?.visible ?? 0,
                                vehicles: vehicles.length,
                                nearbyPedestrians: g.pedestrians?.closest?.filter(near).length ?? 0,
                                nearbyVehicles: vehicles.filter(near).length,
                                httpResources: performance.getEntriesByType('resource').filter(r => /^https?:/.test(r.name)).length
                              };
                              return g.mode === 'driver' && g.car.grounded && street.vehicle === 'taxi'
                                && street.tiles > 0 && ['preview','detail'].includes(street.ferry)
                                && street.pedestrians > 0 && street.vehicles > 0
                                && street.nearbyPedestrians > 0 && street.nearbyVehicles > 0
                                && (!\(demo) || street.metres >= \(minimumMetres))
                                && street.missing.length === 0 ? street : null;
                            })()
                            """, timeout: 60)
                    }
                    stage = "driving image"
                    shot = await picture()
                    if bundled && shot == nil { throw failure("The bundled game did not produce a driving image") }
                }
                if pressUnusedKey {
                    // Q (look back) is a key the game reads but does not claim, so WebKit sends it back.
                    try post("q", 12, .keyDown)
                    try post("q", 12, .keyUp)
                    try await Task.sleep(nanoseconds: 700_000_000)
                }
                let look: [String: Any] = try await CommandLine.arguments.contains("--look") ? oneMinute() : [:]
                var gun: [String: Any] = [:]
                #if DIRECT_DOWNLOAD
                // The app from the website has the website's guns: 3 takes out the ray gun, and it fires.
                // (The small stand-in game of macos/Tests has none.)
                if (try? await web.evaluateJavaScript("Boolean(window.__waterfront.guns)")) as? Bool == true {
                    stage = "ray gun"
                    try post("3", 20, .keyDown)
                    try post("3", 20, .keyUp)
                    gun = try await waitFor("""
                        (() => {
                          const guns = window.__waterfront.guns, now = guns.info();
                          if (!now?.gun) return null;
                          if (!now.shots) { guns.fire(); return null; }
                          return { id: now.gun, shots: now.shots };
                        })()
                        """, timeout: 20)
                    note("The gun fires: "+String(describing: gun))
                }
                #endif
                var result: [String: Any] = ["pass": true, "menu": ready, "driving": driving,
                        "menuSeconds": readySeconds, "elapsedSeconds": Date().timeIntervalSince(launch),
                        "gun": gun, "look": look,
                        "source": bundled ? "bundled" : "online",
                        "minimumSystemVersion": Bundle.main.object(forInfoDictionaryKey: "LSMinimumSystemVersion") ?? "",
                        "runtime": ProcessInfo.processInfo.operatingSystemVersionString]
                result["street"] = street
                result["screenshotJPEG"] = shot
                if nativeFrames {
                    let presentation = try await web.evaluateJavaScript("window.__macPresentationProbe()") as? [String: Any]
                    guard Self.hasDisplay, presentation?["visibility"] as? String == "visible" else {
                        throw failure(Self.displayError)
                    }
                }

                await finish(result)
            } catch {
                if stage == "driving" { try? post("w", 13, .keyUp) }
                let snapshot = try? await web.evaluateJavaScript("""
                    (() => { const g=window.__waterfront?.info(); return { title:document.title,
                      status:document.getElementById('load-status')?.textContent || '',
                      button:document.getElementById('drive')?.textContent || '', hidden:document.hidden,
                      focus:document.activeElement?.id || '', ready:document.readyState, mode:g?.mode || '',
                      keys:window.__macSmokeKeys || [], x:g?.car.x || 0, z:g?.car.z || 0,
                      speed:g?.car.speed || 0, grounded:g?.car.grounded || false, inputs:g?.controls || {},
                      draws:g?.draws || 0, street:window.__macStreet || {}, presentation:window.__macPresentationProbe?.() || {} }; })()
                    """)
                await finish(["pass": false, "stage": stage, "error": error.localizedDescription,
                        "snapshot": snapshot ?? [:], "history": history, "url": web.url?.absoluteString ?? ""])
            }
        }
    }

    /// What the player sees now, as base64 of a JPEG.
    private func picture() async -> String? {
        let config = WKSnapshotConfiguration()
        config.snapshotWidth = 800
        config.afterScreenUpdates = false
        guard let image = try? await web.takeSnapshot(configuration: config), let tiff = image.tiffRepresentation,
              let bitmap = NSBitmapImageRep(data: tiff),
              let jpeg = bitmap.representation(using: .jpeg, properties: [.compressionFactor: 0.78]) else { return nil }
        return jpeg.base64EncodedString()
    }

    /// `--look`: one minute of a ride along in a window that everybody can see: pictures after 5, 15, 30 and 60 seconds (is the
    /// city complete?) and the time of every frame. Then the player's hands are on the wheel again.
    private func oneMinute() async throws -> [String: Any] {
        stage = "one minute of play"
        _ = try await web.evaluateJavaScript("""
            (() => {
              const times = window.__macFrameTimes = [];
              let last = 0;
              const step = now => { if (last) times.push(now - last); last = now; requestAnimationFrame(step); };
              requestAnimationFrame(step);
              document.getElementById('ride').click();
              return true;
            })()
            """)
        let began = Date()
        var pictures: [[String: Any]] = []
        for second in [5.0, 15.0, 30.0, 60.0] {
            let wait = second - Date().timeIntervalSince(began)
            if wait > 0 { try await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000)) }
            if let jpeg = await picture() { pictures.append(["second": Int(second), "jpeg": jpeg]) }
        }
        let frames = try await web.evaluateJavaScript("""
            (() => {
              const all = [...window.__macFrameTimes].sort((a, b) => a - b), at = share => all[Math.min(all.length - 1, Math.floor(all.length * share))] || 0;
              const game = window.__waterfront.info();
              document.getElementById('ride').click();
              return { frames: all.length, seconds: all.reduce((sum, ms) => sum + ms, 0) / 1000, middle: at(.5), slowest5of100: at(.95), slowest1of100: at(.99),
                longest: at(1), over50: all.filter(ms => ms > 50).length, visibility: document.visibilityState, mode: game.mode, draws: game.draws };
            })()
            """)
        return ["pictures": pictures, "frames": (frames as? [String: Any]) ?? [:]]
    }

    private func waitFor(_ javascript: String, timeout: Double = 150) async throws -> [String: Any] {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            if nativeFrames && !Self.hasDisplay { throw failure(Self.displayError) }
            let sample = try? await web.evaluateJavaScript("window.__macPresentationProbe?.()") as? [String: Any]
            if nativeFrames, sample?["visibility"] as? String == "hidden" {
                // Give a newly ordered panel time to become visible. Never send input
                // or take a screenshot while WebKit is withholding native frames.
                let now = ProcessInfo.processInfo.systemUptime
                if let start = hiddenSince {
                    if now - start >= 3 { throw failure(Self.displayError) }
                } else {
                    hiddenSince = now
                }
                try await Task.sleep(nanoseconds: 250_000_000)
                continue
            }
            hiddenSince = nil
            if let url = web.url, isGameSite(url),
               let value = try? await web.evaluateJavaScript(javascript),
               let fields = value as? [String: Any] { return fields }
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        throw failure("Timed out during " + stage)
    }

    private func post(_ key: String, _ keyCode: UInt16, _ type: NSEvent.EventType) throws {
        guard let event = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [],
                                           timestamp: ProcessInfo.processInfo.systemUptime,
                                           windowNumber: window.windowNumber, context: nil,
                                           characters: key, charactersIgnoringModifiers: key,
                                           isARepeat: false, keyCode: keyCode) else { throw failure("Couldn't create keyboard input") }
        window.sendEvent(event)
    }

    private func failure(_ text: String) -> NSError {
        NSError(domain: "FogCitySmoke", code: 1, userInfo: [NSLocalizedDescriptionKey: text])
    }

    private func finish(_ result: [String: Any]) async {
        var value = result.merging(await facts()) { receipt, _ in receipt }
        // JSONSerialization raises an exception (try? does not catch it) for NaN or infinity.
        if !JSONSerialization.isValidJSONObject(value) {
            value = ["pass": false, "stage": stage, "error": "The receipt held a value JSON cannot write",
                     "detail": String(describing: value)]
        }
        Self.emit(value)
    }

    static func emit(_ value: [String: Any]) {
        if let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]) {
            FileHandle.standardOutput.write(data)
            FileHandle.standardOutput.write(Data([10]))
        }
        NSApp.terminate(nil)
    }
}
