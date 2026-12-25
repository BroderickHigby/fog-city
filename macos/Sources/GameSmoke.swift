import AppKit
import WebKit

/// Optional release verification using the game's existing perf API and actual WebKit input.
@MainActor
final class GameSmoke {
    private let web: WKWebView
    private let window: NSWindow
    /// With `--front` the QA window is the key window. Then a key the page does not use comes back
    /// to the window, as it does for a player, and the receipt counts it (`unusedKeys`).
    private let pressUnusedKey: Bool
    /// What the app adds to the receipt. The run ends when it has answered.
    private let facts: @MainActor () async -> [String: Any]
    init(web: WKWebView, window: NSWindow, pressUnusedKey: Bool = false, facts: @escaping @MainActor () async -> [String: Any] = { [:] }) {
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
    /// `--page-options=a=1&b=2`: test options of the game's page.
    static var pageOptions: [URLQueryItem] {
        guard let all = CommandLine.arguments.first(where: { $0.hasPrefix("--page-options=") }) else { return [] }
        var parts = URLComponents()
        parts.query = String(all.dropFirst("--page-options=".count))
        return parts.queryItems ?? []
    }
    /// `--look`: one minute more in a window in front. `--race`: that minute is a race with all its cars. `--film`: what the page shows
    /// from the launch on, a small picture every half second (this costs time: not in the run whose seconds count).
    static var looks: Bool { CommandLine.arguments.contains("--look") }
    private static var races: Bool { CommandLine.arguments.contains("--race") }
    private static var films: Bool { CommandLine.arguments.contains("--film") }
    /// The address of a check: the game's QA address and the options of `--page-options`. A look begins as a player's visit does:
    /// the loading picture stays until the view is whole, and the car stands on the grid at the Ferry Building.
    static func address(_ base: URL) -> URL {
        guard var parts = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return base }
        var items = parts.queryItems ?? []
        if looks {
            items.removeAll { $0.name == "view" }
            items.append(URLQueryItem(name: "readyHold", value: "player"))
            if !races { items.append(URLQueryItem(name: "opening", value: "1")) }
        }
        parts.queryItems = items + pageOptions
        return parts.url ?? base
    }
    /// `--menu-wait=10`: so many seconds in the menu before the drive, like a player who reads it.
    private static var menuWait: Double {
        CommandLine.arguments.first(where: { $0.hasPrefix("--menu-wait=") }).flatMap { Double($0.dropFirst("--menu-wait=".count)) } ?? 0
    }

    /// `--look`: counts the shader programs that a draw uses for the first time and the pictures that go to the graphics chip, so
    /// that a slow frame has a reason. newShaders (`--new-shaders`): macOS keeps the finished shaders of every app, and a second run
    /// finds them all. Here each shader gets a tiny number of this run at its end, so that the run is like a player's first one.
    static func lookProbe(newShaders: Bool) -> String {
        """
        (() => {
          const gl = WebGL2RenderingContext.prototype, met = new WeakSet(), kinds = new WeakMap();
          const seen = window.__macLook = { firsts: 0, pictures: 0, changed: 0 };
          window.__fcSteps = []; // (a game built with FC_STEPS=1 writes the end of each step of its start here: waterfront/load-time/step-marks.mjs)
          const wrap = (name, before) => { const native = gl[name]; gl[name] = function (...given) { before(given); return native.apply(this, given); }; };
          // Each program by the name of its material, and when it was used first: [ms, name].
          const names = new WeakMap(), used = seen.used = [];
          wrap('shaderSource', ([shader, text]) => { const name = /#define SHADER_NAME ([^\\n]*)/.exec(text)?.[1]; if (name) names.set(shader, name); });
          wrap('attachShader', ([program, shader]) => { if (names.has(shader)) names.set(program, names.get(shader)); });
          wrap('useProgram', ([program]) => { if (program && !met.has(program)) { met.add(program); seen.firsts++; used.push([performance.now(), names.get(program) ?? '?']); } });
          for (const name of ['texImage2D', 'texSubImage2D', 'compressedTexImage2D', 'compressedTexSubImage2D', 'texSubImage3D', 'compressedTexSubImage3D']) wrap(name, () => { seen.pictures++; });
          // From the page's first moment: when the menu answers, the loading picture goes and the player drives, and each frame of the
          // 30 seconds after the picture has gone: [ms after it, its length, programs drawn for the first time, pictures sent].
          const opening = window.__macOpening = { marks: {}, frames: [] };
          let last = 0, firsts = 0, pictures = 0;
          const step = now => {
            const has = document.body?.classList, marks = opening.marks;
            for (const name of ['city-ready', 'city-shown', 'playing']) if (marks[name] === undefined && has?.contains(name)) marks[name] = Math.round(now);
            const shown = marks['city-shown'];
            if (last && shown !== undefined) opening.frames.push([Math.round(now - shown), Math.round(now - last), seen.firsts - firsts, seen.pictures - pictures]);
            last = now; firsts = seen.firsts; pictures = seen.pictures;
            if (shown === undefined || now - shown < 30000) requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
          // How much of each tenth of a second the page was busy (ms), until three seconds after the picture has gone: by how much a timer came late.
          const busy = opening.busy = [];
          let beat = performance.now();
          const tick = () => {
            const now = performance.now(), shown = opening.marks['city-shown'];
            for (let from = Math.min(now, beat + 6), to; from < now; from = to) {
              const slot = Math.floor(from / 100);
              to = Math.min(now, (slot + 1) * 100);
              busy[slot] = (busy[slot] ?? 0) + to - from;
            }
            beat = now;
            if (shown === undefined || now - shown < 3000) setTimeout(tick, 4);
          };
          setTimeout(tick, 4);
          // Where the time of a frame goes, for each five seconds after the loading picture has gone (ms). A game built with FC_STEPS=1 names
          // the parts of its frame and the work that it spreads over frames (waterfront/load-time/step-marks.mjs). Parts lie inside each
          // other: a picture sent in a draw counts in "gl pictures", in "render" and in "frame".
          const clock = performance.now.bind(performance), table = window.__macParts = [];
          let row = null, stamp = -1, shownAt;
          const put = (name, ms) => { if (row) row[name] = (row[name] ?? 0) + ms; };
          const timed = (it, name, part) => {
            const native = it[name];
            if (typeof native !== 'function') return;
            it[name] = function (...given) { const from = clock(); try { return native.apply(this, given); } finally { put(part(), clock() - from); } };
          };
          for (const [part, names] of Object.entries({
            pictures: 'texImage2D texSubImage2D texStorage2D texImage3D texSubImage3D texStorage3D compressedTexImage2D compressedTexSubImage2D compressedTexSubImage3D generateMipmap',
            shapes: 'bufferData bufferSubData',
            programs: 'shaderSource compileShader linkProgram',
            questions: 'getProgramParameter getShaderParameter getUniformLocation getActiveUniform getActiveAttrib getAttribLocation getProgramInfoLog getShaderInfoLog getError getParameter getSyncParameter clientWaitSync readPixels getBufferSubData getQueryParameter checkFramebufferStatus finish',
            draws: 'drawElements drawArrays drawElementsInstanced drawArraysInstanced drawRangeElements',
          })) for (const name of names.split(' ')) timed(gl, name, () => 'gl ' + part);
          window.__fcPart = (name, from) => { const at = clock(); put(name, at - from); return at; };
          const phase = window.__fcAirPhase ??= { settling: false, scale: 1, place: 0 };
          let own = () => {};
          const spend = (ms, name = '?') => { put('work ' + name, ms); own(ms); };
          Object.defineProperty(phase, 'spend', { configurable: true, enumerable: true, get: () => spend, set: it => { own = it; } });
          let drawing = 0, wrapped = false;
          const meet = ({ renderer }) => {
            wrapped = true;
            const render = renderer.render;
            renderer.render = function (...given) {
              const from = clock(); drawing++;
              try { return render.apply(this, given); } finally { drawing--; put(drawing ? 'render inside' : 'render', clock() - from); }
            };
            timed(renderer.shadowMap, 'render', () => 'render shadows');
          };
          const ask = window.requestAnimationFrame;
          window.requestAnimationFrame = callback => ask(time => {
            const from = clock();
            if (time !== stamp) {
              stamp = time;
              if (shownAt === undefined && document.body?.classList.contains('city-shown')) shownAt = from;
              if (shownAt !== undefined) { const i = Math.floor((from - shownAt) / 5000); row = i < 16 ? table[i] ??= {} : null; put('frames', 1); }
              const it = phase.purse?.(); // (what the frame has left for loading: air-perf/ready.js createPurse)
              if (it) { put('room', it.room); put('own', it.own); put('room intervals', it.pictures); put('room trust', it.trust); }
              if (!wrapped && window.__fcFrameTest) meet(window.__fcFrameTest);
            }
            try { callback(time); } finally { put('frame', clock() - from); }
          });
          // (the page's thread in all: by how much a timer comes late)
          let pulse = clock();
          const late = () => { const at = clock(); if (at > pulse + 6) put('busy', at - pulse - 5); pulse = at; if (shownAt === undefined || at - shownAt < 80000) setTimeout(late, 4); };
          setTimeout(late, 4);
          window.__macPartsText = (most = 45) => table.map((it, i) => {
            const { frames = 0, busy = 0, ...rest } = it, each = ms => (ms / Math.max(1, frames)).toFixed(1);
            return `${i * 5} s: ${frames} frames, busy ${Math.round(busy)} ms. Each frame, ms: ` + Object.entries(rest).sort((a, b) => b[1] - a[1]).slice(0, most).filter(([, ms]) => ms / Math.max(1, frames) >= .05).map(([name, ms]) => name + ' ' + each(ms)).join('; ');
          });
          if (!\(newShaders)) return;
          const number = (1 + Math.random()).toFixed(7) + 'e-9', create = gl.createShader;
          gl.createShader = function (kind) { const shader = create.call(this, kind); if (shader) kinds.set(shader, kind); return shader; };
          wrap('shaderSource', given => {
            const [shader, text] = given, end = text.lastIndexOf('}');
            const color = kinds.get(shader) === 35633 ? 'gl_Position' : /\\bout\\s+(?:lowp\\s+|mediump\\s+|highp\\s+)?vec4\\s+(\\w+)\\s*;/.exec(text)?.[1];
            if (!color || end < 0) return;
            given[1] = text.slice(0, end) + color + '.x += ' + number + ';\\n' + text.slice(end);
            seen.changed++;
          });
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

    func start() {
        Task {
            do {
                let film = Self.films ? Task { await self.film() } : nil
                if Self.looks {
                    let shown = try await waitFor("document.body?.classList.contains('city-shown') ? { ms: Math.round(performance.now()) } : null", pause: 0.05)
                    note("The loading picture has gone: "+String(describing: shown))
                    try await Task.sleep(nanoseconds: 700_000_000) // (it fades)
                    first = await picture(width: 1200)
                }
                if let film { try await Task.sleep(nanoseconds: 8_000_000_000); film.cancel(); await film.value }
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
                if Self.menuWait > 0 { try await Task.sleep(nanoseconds: UInt64(Self.menuWait * 1_000_000_000)) }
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
                try post("w", 13, .keyDown)
                let driving = try await waitFor("""
                    (() => {
                      const g=window.__waterfront.info();
                      const d=Math.hypot(g.car.x-(\(x)), g.car.z-(\(z)));
                      return d > 5 && g.car.grounded && g.mode === 'driver' ? {
                        mode:g.mode, metres:d, speed:g.car.speed, grounded:g.car.grounded, draws:g.draws,
                        triangles:g.triangles, keys:window.__macSmokeKeys, presentation:window.__macPresentationProbe(), landmarks:g.cityLoad?.landmarks, missing:g.cityLoad?.landmarksMissing,
                        httpResources:performance.getEntriesByType('resource').filter(r => /^https?:/.test(r.name)).length,
                        soundOff:document.getElementById('mute').getAttribute('aria-pressed') === 'false',
                        shell:document.documentElement.dataset.fogCityShell || '', secureContext:isSecureContext,
                        macLink:(a => a ? getComputedStyle(a).display : 'absent')(document.querySelector('.mac-link'))
                      } : null;
                    })()
                    """, timeout: 50)
                try post("w", 13, .keyUp)
                if pressUnusedKey {
                    // Q (look back) is a key the game reads but does not claim, so WebKit sends it back.
                    try post("q", 12, .keyDown)
                    try post("q", 12, .keyUp)
                    try await Task.sleep(nanoseconds: 700_000_000)
                }
                let look: [String: Any] = try await Self.looks ? oneMinute() : [:]
                var gun: [String: Any] = [:]
                #if DIRECT_DOWNLOAD
                // The app from the website has the website's guns: 3 takes out the ray gun, and it fires.
                // (The small stand-in game of macos/Tests has none, and in a race they stay in the car.)
                if !Self.races, (try? await web.evaluateJavaScript("Boolean(window.__waterfront.guns)")) as? Bool == true {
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
                        "source": web.url?.scheme == "fogcity-game" ? "bundled" : "online",
                        "minimumSystemVersion": Bundle.main.object(forInfoDictionaryKey: "LSMinimumSystemVersion") ?? "",
                        "runtime": ProcessInfo.processInfo.operatingSystemVersionString]
                if CommandLine.arguments.contains("--capture-drive"), let shot = await picture() { result["screenshotJPEG"] = shot }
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
                      draws:g?.draws || 0, presentation:window.__macPresentationProbe?.() || {} }; })()
                    """)
                await finish(["pass": false, "stage": stage, "error": error.localizedDescription,
                        "snapshot": snapshot ?? [:], "history": history, "url": web.url?.absoluteString ?? ""])
            }
        }
    }

    /// The first thing the player sees when the loading picture has gone, and the pictures of `--film`.
    private var first: String?
    private var filmed: [[String: Any]] = []
    private func film() async {
        while !Task.isCancelled && filmed.count < 160 {
            let second = Date().timeIntervalSince(launch)
            if let jpeg = await picture(width: 480) { filmed.append(["second": second, "jpeg": jpeg]) }
            try? await Task.sleep(nanoseconds: 400_000_000)
        }
    }

    /// What the player sees now, as base64 of a JPEG.
    private func picture(width: Int = 800) async -> String? {
        let config = WKSnapshotConfiguration()
        config.snapshotWidth = NSNumber(value: width)
        config.afterScreenUpdates = false
        guard let image = try? await web.takeSnapshot(configuration: config), let tiff = image.tiffRepresentation,
              let bitmap = NSBitmapImageRep(data: tiff),
              let jpeg = bitmap.representation(using: .jpeg, properties: [.compressionFactor: 0.78]) else { return nil }
        return jpeg.base64EncodedString()
    }

    /// `--race`: the first race with all its cars, driven by the game's own test driver (as in scripts/qa/waterfront/frame-test.mjs).
    private func raceBegins() async throws {
        stage = "race"
        _ = try await web.evaluateJavaScript("window.__waterfront.raceTest({ autopilot: { race: true, seed: 'field:2' } }); true")
        _ = try await waitFor("""
            (() => {
              const start = document.getElementById('race-start');
              if (!start || start.hidden || start.disabled) return null;
              start.click();
              const row = [...document.querySelectorAll('#race-courses button')].find(it => it.textContent.includes('Ferry Building to Marina Boulevard'));
              row?.click();
              return row ? { picked: true } : null;
            })()
            """)
        _ = try await waitFor("window.__waterfront.info().race?.phase === 'racing' ? { racing: true } : null")
    }

    /// `--look`: one minute of a ride along (or of a race) in a window that everybody can see: pictures after 5, 15, 30 and 60 seconds
    /// (is the city complete?) and the time of every frame. Then the player's hands are on the wheel again.
    private func oneMinute() async throws -> [String: Any] {
        if Self.races { try await raceBegins() }
        stage = "one minute of play"
        _ = try await web.evaluateJavaScript("""
            (() => {
              const times = window.__macFrameTimes = [], seen = window.__macLook;
              let last = 0, firsts = seen.firsts, pictures = seen.pictures;
              seen.menu = firsts; seen.began = performance.now();
              const step = now => {
                if (last) times.push([now - last, seen.firsts - firsts, seen.pictures - pictures]);
                last = now; firsts = seen.firsts; pictures = seen.pictures;
                requestAnimationFrame(step);
              };
              requestAnimationFrame(step);
              if (!\(Self.races)) document.getElementById('ride').click();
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
              const times = window.__macFrameTimes, all = times.map(it => it[0]).sort((a, b) => a - b), at = share => all[Math.min(all.length - 1, Math.floor(all.length * share))] || 0;
              const game = window.__waterfront.info(), middle = at(.5), slots = [];
              // Every five seconds: frames, the longest one, those over 50 ms, programs drawn for the first time, pictures sent.
              // Then the time above the usual frame, by what the frame had: new programs, only new pictures, neither.
              let clock = 0;
              const lost = { programs: 0, pictures: 0, neither: 0 }, stops = [];
              for (const [ms, programs, pictures] of times) {
                if (ms > 200) stops.push(`${(clock / 1000).toFixed(1)}s ${Math.round(ms)}ms`);
                const slot = slots[Math.floor(clock / 5000)] ??= [0, 0, 0, 0, 0];
                clock += ms; slot[0]++; slot[1] = Math.max(slot[1], Math.round(ms)); slot[2] += ms > 50 ? 1 : 0; slot[3] += programs; slot[4] += pictures;
                lost[programs ? 'programs' : pictures ? 'pictures' : 'neither'] += Math.max(0, ms - middle);
              }
              const firsts = times.reduce((sum, it) => sum + it[1], 0), seen = window.__macLook, air = window.__airPerf?.info?.() ?? {};
              if (!\(Self.races)) document.getElementById('ride').click();
              const race = game.race, rivals = race?.rivals?.length ?? race?.field?.length ?? 0;
              return { race: \(Self.races) ? JSON.stringify({ phase: race?.phase, place: race?.place, rivals }) : '', level: String(air.level ?? ''), pixelRatio: air.pixelRatio ?? 0, frames: all.length, seconds: clock / 1000, middle, slowest5of100: at(.95), slowest1of100: at(.99),
                longest: at(1), over50: all.filter(ms => ms > 50).length, visibility: document.visibilityState, mode: game.mode, draws: game.draws,
                everyFiveSeconds: slots.map(slot => (slot ?? []).join(' ')), programsBefore: seen.menu, programsInDrive: firsts, newShaders: seen.changed,
                stops: stops.join(', '), firstUses: seen.used.slice(seen.menu).map(([at, name]) => `${((at - seen.began) / 1000).toFixed(1)} ${name}`).join('; ').slice(0, 9000),
                lostSeconds: Object.fromEntries(Object.entries(lost).map(([why, ms]) => [why, Math.round(ms / 100) / 10])), gate: JSON.stringify(air.shaderGate ?? {}).slice(0, 700) };
            })()
            """)
        return ["pictures": pictures, "frames": (frames as? [String: Any]) ?? [:], "opening": try await opening()]
    }

    /// How the page opened, by its own clock: the marks, what the loading picture waited for, and the 30 seconds after it has gone.
    private func opening() async throws -> [String: Any] {
        let value = try await web.evaluateJavaScript("""
            (() => {
              const { marks, frames } = window.__macOpening, load = window.__fcLoad?.info?.() ?? {}, text = (it, most) => JSON.stringify(it ?? null).slice(0, most);
              const over = ms => frames.filter(it => it[1] > ms).length;
              const parts = (window.__fcSteps ?? []).map(([name, at], i, all) => [Math.round(at - (i ? all[i - 1][1] : at)), name]);
              return { marks, frames: frames.length, longSteps: parts.filter(it => it[0] >= 5).sort((a, b) => b[0] - a[0]).slice(0, 90).map(it => it.join(' ').slice(0, 70)), over50: over(50), over100: over(100), over250: over(250),
                parts: window.__macPartsText(), longest: [...frames].sort((a, b) => b[1] - a[1]).slice(0, 10).map(it => it.join(' ')),
                busy: Array.from(window.__macOpening.busy, ms => Math.min(9, Math.floor((ms ?? 0) / 10))).join('').replace(/(.{10})/g, '$1 '),
                waits: text(window.__fcCurtain?.info?.().log, 2000), playable: text(load.playable, 900), shown: text(load.shown, 1500), steps: text(load.detail?.marks, 2500), stalls: text(load.detail?.stalls, 2500) };
            })()
            """)
        var result = (value as? [String: Any]) ?? [:]
        result["first"] = first
        result["film"] = filmed.isEmpty ? nil : filmed
        return result
    }

    private func waitFor(_ javascript: String, timeout: Double = 150, pause: Double = 0.25) async throws -> [String: Any] {
        let deadline = Date().addingTimeInterval(timeout)
        while Date() < deadline {
            _ = try? await web.evaluateJavaScript("window.__macPresentationProbe?.()")
            if let url = web.url, isGameSite(url),
               let value = try? await web.evaluateJavaScript(javascript),
               let fields = value as? [String: Any] { return fields }
            try await Task.sleep(nanoseconds: UInt64(pause * 1_000_000_000))
        }
        throw failure("Timed out waiting for the live game or a grounded drive")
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
        if let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]) {
            FileHandle.standardOutput.write(data)
            FileHandle.standardOutput.write(Data([10]))
        }
        NSApp.terminate(nil)
    }
}
