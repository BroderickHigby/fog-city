import Foundation

/// What the app adds to a game page, on the Mac and on iPhone and iPad. It changes no rule of the game.
enum PageBridge {
    /// The message channel from the page to the app.
    static let channel = "fogCity"

    /// Runs before the game's own scripts.
    /// - Names the app for the page (`<html data-fog-city-shell>`), so the game can adapt to it later.
    /// - Hides the link to the Mac download: the player already has the app.
    /// - Keeps WebKit's page menu (Reload, Back) off the game view. Other pages keep it for Copy.
    /// - Passes uncaught page errors to the app's launch record. Nothing leaves the device.
    /// - Says when the page's first picture is on the screen (`painted` below), and when the menu answers, the game shows and
    ///   the player drives (`start` below), with what the page itself measured until then (waterfront/load-time/timings.js).
    /// - Supplies `crypto.randomUUID` where WebKit withholds it (a page that WebKit does not count as a
    ///   secure context). The taximeter gives each booking its id with it.
    static func script(shell: String) -> String {
        """
        (() => {
          const root = document.documentElement;
          root.dataset.fogCityShell = '\(shell)';
          if (globalThis.crypto && !crypto.randomUUID) {
            crypto.randomUUID = () => {
              const b = crypto.getRandomValues(new Uint8Array(16));
              b[6] = (b[6] & 15) | 64;
              b[8] = (b[8] & 63) | 128;
              const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
              return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
            };
          }
          const style = document.createElement('style');
          style.textContent = '.mac-link { display: none !important; }';
          root.append(style);
          addEventListener('contextmenu', (event) => { if (document.getElementById('world')) event.preventDefault(); });
          const tell = (kind, detail) => {
            try { webkit.messageHandlers.\(channel).postMessage({ kind, detail: String(detail ?? '').slice(0, 300) }); } catch {}
          };
          addEventListener('error', (event) => {
            const file = event.filename ? ' (' + event.filename.split('/').slice(-2).join('/') + ':' + event.lineno + ')' : '';
            const source = event.target?.src || event.target?.href;
            tell('error', event.message ? event.message + file : 'Could not load ' + (source || 'a file'));
          }, true);
          addEventListener('unhandledrejection', (event) => tell('rejection', event.reason?.message ?? event.reason));
          addEventListener('DOMContentLoaded', () => {
            const painted = () => tell('painted', 'first picture');
            // (the page's own loading picture, of the full game or of the small phone game: until it is decoded, the app's copy shows)
            const picture = document.querySelector('#loading-view[src], #cover[src]');
            const decoded = picture ? picture.decode().catch(() => {}) : Promise.resolve();
            decoded.then(() => requestAnimationFrame(() => requestAnimationFrame(painted)));
            setTimeout(painted, 2000); // (a page that gets no frames)
            const steps = { 'city-ready': 'The menu answers', 'city-shown': 'The game shows', playing: 'The player drives' };
            const seconds = (ms) => (ms / 1000).toFixed(1) + ' s';
            let pressed = 0; // (the last key or click: the drive follows it)
            const press = () => { pressed = performance.now(); };
            for (const kind of ['keydown', 'pointerdown', 'click']) addEventListener(kind, press, true);
            const look = () => {
              for (const [name, step] of Object.entries(steps)) {
                if (!document.body.classList.contains(name)) continue;
                delete steps[name];
                const now = performance.now(), load = window.__fcLoad?.info().now, parts = ['page ' + seconds(now)];
                if (name === 'playing' && pressed) parts.push(seconds(now - pressed) + ' after the press');
                if (load) parts.push(load.programs + ' shader programs', 'held up for ' + seconds(load.blockedMs), 'longest ' + seconds(load.longestBlockMs));
                if (name === 'city-shown') for (const [why, ms] of window.__fcCurtain?.info().log ?? []) parts.push(why + ' ' + seconds(ms));
                tell('start', step + ' (' + parts.join(', ') + ')');
              }
              if (Object.keys(steps).length) return;
              watch.disconnect();
              for (const kind of ['keydown', 'pointerdown', 'click']) removeEventListener(kind, press, true);
            };
            const watch = new MutationObserver(look);
            watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
            look();
          });
        })()
        """
    }

    /// For iPhone and iPad, on the game page only (credits pages keep the normal page behavior):
    /// no pinch zoom of the game view, no long-press menu on its pictures, no tap highlight.
    static let touchScript = """
        addEventListener('DOMContentLoaded', () => {
          if (!document.getElementById('world')) return;
          const style = document.createElement('style');
          style.textContent = 'html { -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }';
          document.head.append(style);
          const view = document.querySelector('meta[name="viewport"]');
          if (view && !/user-scalable/.test(view.content)) view.content += ',maximum-scale=1,user-scalable=no';
        });
        """

    /// A line for the launch record, or nil when the message did not come from the script above.
    static func line(from body: Any) -> String? {
        guard let fields = body as? [String: Any], let kind = fields["kind"] as? String,
              let detail = fields["detail"] as? String, !detail.isEmpty else { return nil }
        switch kind {
        case "error": return "Page error: " + detail
        case "rejection": return "Page promise failed: " + detail
        default: return nil
        }
    }

    /// One line about the small phone game (waterfront/phone-race/trace.js): frames, what is drawn, how much is loaded.
    /// The iPhone and iPad app writes these lines into a file, for a look from a connected Mac.
    static func trace(from body: Any) -> String? {
        guard let fields = body as? [String: Any], fields["kind"] as? String == "trace",
              let detail = fields["detail"] as? String else { return nil }
        return String(detail.prefix(600))
    }

    /// How strong a knock in the hand the small phone game asks for (waterfront/phone-race/buzz.mjs), 0 to 1, or nil.
    static func buzz(from body: Any) -> Double? {
        guard let fields = body as? [String: Any], fields["kind"] as? String == "buzz",
              let detail = fields["detail"] as? String, let strength = Double(detail), strength.isFinite else { return nil }
        return min(1, max(0, strength))
    }

    /// True for the message that the page's first picture is on the screen. An app that shows a view of its own
    /// until then takes it away now: the document can be complete some seconds before WebKit draws it.
    static func painted(_ body: Any) -> Bool {
        (body as? [String: Any])?["kind"] as? String == "painted"
    }

    /// A step of the game's start that the player notices, with the page's own numbers in brackets, or nil.
    static func start(from body: Any) -> String? {
        guard let fields = body as? [String: Any], fields["kind"] as? String == "start",
              let step = fields["detail"] as? String, !step.isEmpty else { return nil }
        return step
    }

    /// What the player is doing now. The app asks this every few seconds. A controller press and a
    /// Ride along give the system no key, pointer or touch event, so without this the display would
    /// dim and sleep in the middle of a drive.
    static let activity = """
        (() => {
          let pad = 0;
          for (const p of navigator.getGamepads?.() ?? []) if (p?.connected) pad = Math.max(pad, p.timestamp || 0);
          return { mode: window.__waterfrontStatus?.().mode ?? '', pad, hidden: document.hidden };
        })()
        """

    /// The answer to `activity`, in plain values.
    struct Activity {
        let mode: String
        let pad: Double
        let hidden: Bool
        init(_ value: Any?) {
            let fields = value as? [String: Any] ?? [:]
            mode = fields["mode"] as? String ?? ""
            pad = (fields["pad"] as? NSNumber)?.doubleValue ?? 0
            hidden = fields["hidden"] as? Bool ?? true
        }
    }
}
