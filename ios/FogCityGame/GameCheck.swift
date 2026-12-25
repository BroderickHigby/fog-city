import UIKit
import WebKit

/// The automated check (`--smoke-test`). It opens the real game, starts a drive, and writes a receipt
/// and a picture into the app's Documents folder. Then it ends the app. `ios/verify.sh` runs it in a
/// simulator and reads the receipt. It uses the game's own test hooks (`?perf`), as the Mac check does.
@MainActor
final class GameCheck {
  private let web: WKWebView
  private let facts: @MainActor () -> [String: Any]
  private let launch = Date()
  private var stage = "loading"
  private var history: [String] = []

  init(web: WKWebView, facts: @escaping @MainActor () -> [String: Any]) {
    self.web = web
    self.facts = facts
  }

  func note(_ value: String) {
    history.append(value)
    print("FogCityCheck: " + value)
  }

  func start() {
    // (a receipt or picture of an earlier run must not pass for this one)
    if let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first {
      for name in ["smoke.json", "driving.jpg", "failure.jpg"] {
        try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
      }
    }
    Task {
      do {
        let ready = try await waitFor(
          """
          (() => {
            const game = window.__waterfront?.info();
            const canvas = document.querySelector('#world canvas');
            const drive = document.getElementById('drive');
            return game && !drive?.disabled && canvas?.width > 0 && game.draws > 0
              ? { title: document.title, url: location.href, mode: game.mode, draws: game.draws,
                  triangles: game.triangles, canvasWidth: canvas.width, canvasHeight: canvas.height } : null
          })()
          """)
        let readySeconds = Date().timeIntervalSince(launch)
        stage = "starting"
        note("The WebGL menu is interactive: " + String(describing: ready))
        let started = try await web.evaluateJavaScript(
          """
          (() => {
            const mute = document.getElementById('mute');
            if (mute.getAttribute('aria-pressed') !== 'false') mute.click();
            document.getElementById('drive').click();
            // (counts for the receipt: frames drawn, keys the page got, and focus or visibility losses,
            // which make the game let go of held keys)
            const seen = window.__checkSeen = { frames: 0, keys: 0, blurs: 0, visibility: 0 };
            (function tick() { seen.frames++; requestAnimationFrame(tick); })();
            addEventListener('keydown', () => seen.keys++, true);
            addEventListener('blur', () => seen.blurs++);
            document.addEventListener('visibilitychange', () => seen.visibility++);
            return mute.getAttribute('aria-pressed') === 'false'
          })()
          """)
        guard started as? Bool == true else { throw failure("Game sound did not mute") }
        let initial = try await waitFor(
          """
          (() => { const g = window.__waterfront.info();
            return g.mode === 'driver' && g.car.grounded ? { x: g.car.x, z: g.car.z } : null })()
          """)
        guard let x = initial["x"] as? Double, let z = initial["z"] as? Double else {
          throw failure("No initial car position")
        }
        stage = "driving"
        note("Driver entered at " + String(describing: initial))
        // An app cannot press a hardware key on iPhone or iPad. The page gets the same key events a
        // keyboard would send, so the drive uses the game's own input and physics. A held key repeats:
        // each check below sends a repeat, as a keyboard does, so a key list that the game clears
        // (for example when the page loses focus) fills again.
        try await key("keydown")
        let driving = try await waitFor(
          """
          (() => {
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', code: 'KeyW', repeat: true, bubbles: true, cancelable: true }));
            const g = window.__waterfront.info();
            const d = Math.hypot(g.car.x - \(x), g.car.z - \(z));
            return d > 5 && g.car.grounded && g.mode === 'driver' ? {
              mode: g.mode, metres: d, speed: g.car.speed, grounded: g.car.grounded, draws: g.draws,
              triangles: g.triangles, landmarks: g.cityLoad?.landmarks, missing: g.cityLoad?.landmarksMissing,
              httpResources: performance.getEntriesByType('resource').filter(r => /^https?:/.test(r.name)).length,
              soundOff: document.getElementById('mute').getAttribute('aria-pressed') === 'false',
              shell: document.documentElement.dataset.fogCityShell || '', secureContext: isSecureContext,
              macLink: (a => a ? getComputedStyle(a).display : 'absent')(document.querySelector('.mac-link')),
              touch: matchMedia('(pointer: coarse)').matches, quality: new URLSearchParams(location.search).get('quality') || 'high',
              viewport: [innerWidth, innerHeight, devicePixelRatio],
              scalable: document.querySelector('meta[name="viewport"]')?.content || '',
              seen: window.__checkSeen || {}, frames: window.__fogCityShotFrames?.() ?? null,
              loadSteps: Object.fromEntries(window.__fcLoad?.info?.().detail?.marks ?? [])
            } : null;
          })()
          """, timeout: 60)
        try await key("keyup")
        var result: [String: Any] = [
          "pass": true, "menu": ready, "driving": driving, "menuSeconds": readySeconds,
          "elapsedSeconds": Date().timeIntervalSince(launch),
          "source": web.url?.scheme == "fogcity-game" ? "bundled" : "online",
          "device": UIDevice.current.model + " · " + UIDevice.current.systemName + " "
            + UIDevice.current.systemVersion,
        ]
        let config = WKSnapshotConfiguration()
        config.afterScreenUpdates = false
        if let image = try? await web.takeSnapshot(configuration: config),
          let jpeg = image.jpegData(compressionQuality: 0.8)
        {
          result["picture"] = write(jpeg, to: "driving.jpg")
        }
        finish(result)
      } catch {
        if stage == "driving" { try? await key("keyup") }
        let snapshot = try? await web.evaluateJavaScript(
          """
          (() => { const g = window.__waterfront?.info(); return { title: document.title,
            status: document.getElementById('load-status')?.textContent || '',
            button: document.getElementById('drive')?.textContent || '', hidden: document.hidden,
            ready: document.readyState, mode: g?.mode || '', x: g?.car.x || 0, z: g?.car.z || 0,
            speed: g?.car.speed || 0, grounded: g?.car.grounded || false, draws: g?.draws || 0,
            failure: window.__waterfrontFailure?.message || '',
            recovery: document.getElementById('game-recovery')?.open ? document.getElementById('recovery-message')?.textContent || 'open' : '',
            menuOpen: document.getElementById('options')?.hidden === false, onFoot: Boolean(g?.onFoot),
            inputs: g?.controls || {}, seen: window.__checkSeen || {}, frames: window.__fogCityShotFrames?.() ?? null,
            focus: document.hasFocus(), visibility: document.visibilityState,
            touch: matchMedia('(pointer: coarse)').matches, viewport: [innerWidth, innerHeight],
            active: document.activeElement?.id || document.activeElement?.tagName || '',
            graphics: Boolean(document.createElement('canvas').getContext('webgl2')) }; })()
          """)
        // (what the screen showed when the check gave up)
        var picture = ""
        let config = WKSnapshotConfiguration()
        config.afterScreenUpdates = false
        if let image = try? await web.takeSnapshot(configuration: config),
          let jpeg = image.jpegData(compressionQuality: 0.8)
        {
          picture = write(jpeg, to: "failure.jpg")
        }
        finish([
          "pass": false, "stage": stage, "error": error.localizedDescription,
          "snapshot": snapshot ?? [String: Any](), "history": history,
          "url": web.url?.absoluteString ?? "", "picture": picture,
        ])
      }
    }
  }

  private func key(_ type: String) async throws {
    _ = try await web.evaluateJavaScript(
      "window.dispatchEvent(new KeyboardEvent('\(type)', { key: 'w', code: 'KeyW', bubbles: true, cancelable: true })); true"
    )
  }

  private func waitFor(_ javascript: String, timeout: Double = 150) async throws -> [String: Any] {
    let deadline = Date().addingTimeInterval(timeout)
    while Date() < deadline {
      // (the frame keeper of an automated run: StoreShot.frameKeeper)
      _ = try? await web.evaluateJavaScript("window.__fogCityShotFrames?.(); true")
      if let url = web.url, isGameSite(url),
        let value = try? await web.evaluateJavaScript(javascript),
        let fields = value as? [String: Any]
      {
        return fields
      }
      try await Task.sleep(nanoseconds: 250_000_000)
    }
    throw failure("Timed out waiting for the game or a grounded drive")
  }

  private func failure(_ text: String) -> NSError {
    NSError(domain: "FogCityCheck", code: 1, userInfo: [NSLocalizedDescriptionKey: text])
  }

  /// Writes into Documents and gives back the file name, or "" when the write failed.
  private func write(_ data: Data, to name: String) -> String {
    guard let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first,
      (try? data.write(to: folder.appendingPathComponent(name), options: .atomic)) != nil
    else { return "" }
    return name
  }

  private func finish(_ result: [String: Any]) {
    var value = result.merging(facts()) { receipt, _ in receipt }
    // JSONSerialization raises an exception (try? does not catch it) for NaN or infinity.
    if !JSONSerialization.isValidJSONObject(value) {
      value = [
        "pass": false, "stage": stage, "error": "The receipt held a value JSON cannot write",
        "detail": String(describing: value),
      ]
    }
    let data = (try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])) ?? Data()
    let saved = write(data, to: "smoke.json")
    print("FogCityCheck: finished pass=\(value["pass"] as? Bool == true) receipt=\(saved)")
    exit(0)
  }
}
