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

    init(web: WKWebView, window: NSWindow, nativeFrames: Bool) {
        self.web = web
        self.window = window
        self.nativeFrames = nativeFrames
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
    private func note(_ value: String) {
        history.append(value)
        FileHandle.standardError.write(Data((value + "\n").utf8))
    }

    func webContentProcessDidTerminate() {
        // The page can no longer answer the polling loop or provide a snapshot.
        Self.finish(["pass": false, "stage": stage, "error": "WebKit content process terminated",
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
                try postW(.keyDown)
                let driving = try await waitFor("""
                    (() => {
                      const g=window.__waterfront.info();
                      const d=Math.hypot(g.car.x-\(x), g.car.z-\(z));
                      return d > \(minimumMetres) && g.car.grounded && g.mode === 'driver' ? {
                        mode:g.mode, metres:d, speed:g.car.speed, grounded:g.car.grounded, draws:g.draws,
                        triangles:g.triangles, keys:window.__macSmokeKeys, presentation:window.__macPresentationProbe(), landmarks:g.cityLoad?.landmarks, missing:g.cityLoad?.landmarksMissing,
                        httpResources:performance.getEntriesByType('resource').filter(r => /^https?:/.test(r.name)).length,
                        soundOff:document.getElementById('mute').getAttribute('aria-pressed') === 'false'
                      } : null;
                    })()
                    """, timeout: demo ? 105 : 50)
                try postW(.keyUp)
                let bundled = web.url?.scheme == "fogcity-game"
                var result: [String: Any] = ["pass": true, "menu": ready, "driving": driving,
                        "menuSeconds": readySeconds,
                        "source": bundled ? "bundled" : "online",
                        "minimumSystemVersion": Bundle.main.object(forInfoDictionaryKey: "LSMinimumSystemVersion") ?? "",
                        "runtime": ProcessInfo.processInfo.operatingSystemVersionString]
                if CommandLine.arguments.contains("--capture-drive") {
                    if bundled {
                        // At first motion the registry may still report zero landmarks. The
                        // authored Ferry preview is already valid, as in the web release probe.
                        stage = "populated waterfront"
                        result["street"] = try await waitFor("""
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
                    let config = WKSnapshotConfiguration()
                    config.snapshotWidth = 800
                    config.afterScreenUpdates = false
                    if let image = try? await web.takeSnapshot(configuration: config),
                       let tiff = image.tiffRepresentation, let bitmap = NSBitmapImageRep(data: tiff),
                       let jpeg = bitmap.representation(using: .jpeg, properties: [.compressionFactor: 0.78]) {
                        result["screenshotJPEG"] = jpeg.base64EncodedString()
                    } else if bundled {
                        throw failure("The bundled game did not produce a driving image")
                    }
                }
                if nativeFrames {
                    let presentation = try await web.evaluateJavaScript("window.__macPresentationProbe()") as? [String: Any]
                    guard Self.hasDisplay, presentation?["visibility"] as? String == "visible" else {
                        throw failure(Self.displayError)
                    }
                }
                result["elapsedSeconds"] = Date().timeIntervalSince(launch)
                Self.finish(result)
            } catch {
                if stage == "driving" { try? postW(.keyUp) }
                let snapshot = try? await web.evaluateJavaScript("""
                    (() => { const g=window.__waterfront?.info(); return { title:document.title,
                      status:document.getElementById('load-status')?.textContent || '',
                      button:document.getElementById('drive')?.textContent || '', hidden:document.hidden,
                      focus:document.activeElement?.id || '', ready:document.readyState, mode:g?.mode || '',
                      keys:window.__macSmokeKeys || [], x:g?.car.x || 0, z:g?.car.z || 0,
                      speed:g?.car.speed || 0, grounded:g?.car.grounded || false, inputs:g?.controls || {},
                      draws:g?.draws || 0, street:window.__macStreet || {}, presentation:window.__macPresentationProbe?.() || {} }; })()
                    """)
                Self.finish(["pass": false, "stage": stage, "error": error.localizedDescription,
                        "snapshot": snapshot ?? [:], "history": history, "url": web.url?.absoluteString ?? ""])
            }
        }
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

    private func postW(_ type: NSEvent.EventType) throws {
        guard let event = NSEvent.keyEvent(with: type, location: .zero, modifierFlags: [],
                                           timestamp: ProcessInfo.processInfo.systemUptime,
                                           windowNumber: window.windowNumber, context: nil,
                                           characters: "w", charactersIgnoringModifiers: "w",
                                           isARepeat: false, keyCode: 13) else { throw failure("Couldn't create keyboard input") }
        window.sendEvent(event)
    }

    private func failure(_ text: String) -> NSError {
        NSError(domain: "FogCitySmoke", code: 1, userInfo: [NSLocalizedDescriptionKey: text])
    }

    static func finish(_ value: [String: Any]) {
        if let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]) {
            FileHandle.standardOutput.write(data)
            FileHandle.standardOutput.write(Data([10]))
        }
        NSApp.terminate(nil)
    }
}
