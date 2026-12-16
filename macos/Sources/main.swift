import AppKit
import WebKit

let gameSite = URL(string: "https://fogcity.fun/")!

func isGameSite(_ url: URL) -> Bool {
    if url.scheme == "fogcity-game" {
        return url.host == "local" && url.port == nil && url.user == nil && url.password == nil
    }
    return url.scheme == "https" && url.host?.lowercased() == "fogcity.fun"
        && (url.port == nil || url.port == 443) && url.user == nil && url.password == nil
}

@MainActor
final class Player: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, NSMenuItemValidation {
    private let smoke = CommandLine.arguments.contains("--smoke-test")
    private let compositorProbe = CommandLine.arguments.contains("--system-frames")
    private var window: NSWindow!
    private var web: WKWebView!
    private var entryURL = gameSite
    private var canOpenGame = false
    private var errorPane: NSView?
    private var smokeRunner: GameSmoke?
    private var launchEvents: [String] = []
    private var previousLaunch = ""
    private var siteRevision = "live website"
    private let clock = ISO8601DateFormatter()

    func applicationDidFinishLaunching(_ notification: Notification) {
        // The native frame check cannot run with a sleeping display. Stop before
        // starting WebKit and loading the city. Normal launches and local QA are unaffected.
        if smoke && compositorProbe && !GameSmoke.hasDisplay {
            GameSmoke.finish(["pass": false, "stage": "display", "error": GameSmoke.displayError])
            return
        }
        if !smoke { previousLaunch = UserDefaults.standard.string(forKey: "fogCityLaunchEvents") ?? "" }
        let settings = WKWebViewConfiguration()
        settings.websiteDataStore = smoke ? .nonPersistent() : .default()
        if smoke {
            settings.preferences.inactiveSchedulingPolicy = .none
            let probe = GameSmoke.frameProbe(allowBackgroundTicks: !compositorProbe)
            settings.userContentController.addUserScript(WKUserScript(source: probe,
                                                        injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        if let root = Bundle.main.url(forResource: "Game", withExtension: nil),
           FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path) {
            settings.setURLSchemeHandler(BundledSite(root: root), forURLScheme: "fogcity-game")
            entryURL = BundledSite.origin
            if let data = try? Data(contentsOf: root.appendingPathComponent("release.json")),
               let version = try? JSONDecoder().decode([String: String].self, from: data) {
                siteRevision = version["revision"] ?? "bundled"
            }
        }
        record("Started " + ProcessInfo.processInfo.operatingSystemVersionString + " · " + siteRevision)
        settings.mediaTypesRequiringUserActionForPlayback = .all
        web = WKWebView(frame: .zero, configuration: settings)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = false
        web.underPageBackgroundColor = .black
        if smoke, compositorProbe {
            // A tiny non-key witness in the OS-reserved menu bar. Its clipped child still renders
            // the normal game viewport. No application content or pointer target is covered.
            guard let screen = NSScreen.screens.first, screen.frame.maxY - screen.visibleFrame.maxY >= 12 else {
                FileHandle.standardError.write(Data("No reserved menu-bar area for compositor verification.\n".utf8))
                NSApp.terminate(nil)
                return
            }
            let space = NSRect(x: screen.frame.minX + 1, y: screen.frame.maxY - 10, width: 8, height: 8)
            let panel = NSPanel(contentRect: space, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
            panel.ignoresMouseEvents = true
            panel.hidesOnDeactivate = false
            panel.level = .statusBar
            let clip = NSView(frame: NSRect(origin: .zero, size: space.size))
            clip.wantsLayer = true
            clip.layer?.masksToBounds = true
            web.frame = NSRect(x: 0, y: 0, width: 1152, height: 720)
            clip.addSubview(web)
            panel.contentView = clip
            panel.setFrame(space, display: false)
            window = panel
        } else {
            window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1152, height: 720),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
            window.contentView = web
            window.minSize = NSSize(width: 600, height: 420)
            window.collectionBehavior = [.fullScreenPrimary]
            window.center()
        }
        window.title = smoke ? "Fog City — Automated QA" : "Fog City"
        if !smoke { window.setFrameAutosaveName("Fog City Game") }
        makeMenus()
        if smoke {
            // Leave the user's active application and keyboard focus alone.
            if compositorProbe { window.orderFrontRegardless() } else { window.orderBack(nil) }
        } else {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
        }
        window.makeFirstResponder(web)
        if smoke { web.setAllMediaPlaybackSuspended(true, completionHandler: nil) }
        if entryURL == BundledSite.origin {
            // Block network resources in the full local edition, including during its offline smoke check.
            let rules = #"[{"trigger":{"url-filter":"^https?://"},"action":{"type":"block"}}]"#
            WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "FogCityOfflineHTTP", encodedContentRuleList: rules) { [weak self] rules, _ in
                guard let self, let rules else { self?.showError("The offline game could not start its local content policy. Quit and reopen Fog City.", retryable: false); return }
                self.web.configuration.userContentController.add(rules)
                self.canOpenGame = true
                self.reloadGame()
            }
        } else {
            canOpenGame = true
            reloadGame()
        }
        if smoke {
            smokeRunner = GameSmoke(web: web, window: window, nativeFrames: compositorProbe)
            smokeRunner?.start()
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillResignActive(_ notification: Notification) {
        web?.setAllMediaPlaybackSuspended(true, completionHandler: nil)
    }
    func applicationDidBecomeActive(_ notification: Notification) {
        if !smoke { web?.setAllMediaPlaybackSuspended(false, completionHandler: nil) }
    }
    func applicationWillTerminate(_ notification: Notification) {
        web?.setAllMediaPlaybackSuspended(true, completionHandler: nil)
        web?.stopLoading()
    }

    private func makeMenus() {
        let main = NSMenu()
        func submenu(_ name: String) -> NSMenu {
            let item = main.addItem(withTitle: name, action: nil, keyEquivalent: "")
            let menu = NSMenu(title: name)
            item.submenu = menu
            return menu
        }
        let app = submenu("Fog City")
        app.addItem(withTitle: "About Fog City", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "Hide Fog City", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Quit Fog City", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let game = submenu("Game")
        game.addItem(withTitle: "Reload Game", action: #selector(reloadGame), keyEquivalent: "r").target = self
        game.addItem(withTitle: "Toggle Game Sound", action: #selector(toggleSound), keyEquivalent: "").target = self
        game.addItem(withTitle: "Copy Launch Diagnostics", action: #selector(copyDiagnostics), keyEquivalent: "").target = self
        let edit = submenu("Edit")
        for (name, action, key) in [("Cut","cut:","x"),("Copy","copy:","c"),("Paste","paste:","v"),("Select All","selectAll:","a")] {
            edit.addItem(withTitle: name, action: Selector(action), keyEquivalent: key)
        }
        let view = submenu("View")
        let full = view.addItem(withTitle: "Toggle Full Screen", action: #selector(NSWindow.toggleFullScreen(_:)), keyEquivalent: "f")
        full.keyEquivalentModifierMask = [.command, .control]
        let windows = submenu("Window")
        windows.addItem(withTitle: "Minimize", action: #selector(NSWindow.miniaturize(_:)), keyEquivalent: "m")
        windows.addItem(withTitle: "Close Window", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        NSApp.windowsMenu = windows
        NSApp.mainMenu = main
    }

    private func record(_ event: String) {
        launchEvents.append(clock.string(from: Date()) + "  " + event)
        launchEvents = Array(launchEvents.suffix(16))
        if !smoke { UserDefaults.standard.set(launchEvents.joined(separator: "\n"), forKey: "fogCityLaunchEvents") }
    }

    @objc private func copyDiagnostics() {
        let clipboard = NSPasteboard.general
        let lines = ["Fog City for Mac · " + siteRevision, "Current launch", launchEvents.joined(separator: "\n"),
                     "Previous launch", previousLaunch.isEmpty ? "No previous record" : previousLaunch]
        let report = lines.joined(separator: "\n")
        clipboard.clearContents()
        clipboard.setString(report, forType: .string)
        let generation = clipboard.changeCount
        let status = """
          (() => ({ page: document.readyState, display: document.visibilityState,
            loading: document.getElementById('load-status')?.textContent || '',
            playable: document.getElementById('drive')?.disabled === false,
            renderer: document.querySelector('#world canvas')?.width || 0 }))()
          """
        web.evaluateJavaScript(status) { result, _ in
            guard clipboard.changeCount == generation, let result,
                  let data = try? JSONSerialization.data(withJSONObject: result, options: [.sortedKeys]),
                  let page = String(data: data, encoding: .utf8) else { return }
            clipboard.clearContents()
            clipboard.setString(report + "\nCurrent page " + page, forType: .string)
        }
    }

    @objc private func toggleSound() {
        guard let url = web.url, isGameSite(url) else { return }
        web.evaluateJavaScript("document.getElementById('mute')?.click()")
    }

    func validateMenuItem(_ menuItem: NSMenuItem) -> Bool {
        menuItem.action != #selector(reloadGame) || canOpenGame
    }

    @objc private func reloadGame() {
        guard canOpenGame else { return }
        errorPane?.removeFromSuperview()
        errorPane = nil
        var items = smoke ? [URLQueryItem(name: "perf", value: "1"), URLQueryItem(name: "view", value: "ferry")] : []
        if CommandLine.arguments.contains("--cinematic") {
            items.append(URLQueryItem(name: "quality", value: "cinema"))
        }
        let url = items.isEmpty ? entryURL : entryURL.appending(queryItems: items)
        record("Opening " + (entryURL == BundledSite.origin ? "bundled game" : "online game"))
        web.load(URLRequest(url: url))
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard canOpenGame, let url = action.request.url else { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == false {
            decisionHandler(.allow)
            return
        }
        if isGameSite(url) && url.scheme == entryURL.scheme {
            if action.targetFrame != nil {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
                if action.navigationType == .linkActivated { webView.load(action.request) }
            }
            return
        }
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated && ["https","http"].contains(url.scheme) {
            NSWorkspace.shared.open(url)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        record("Document loaded")
        errorPane?.removeFromSuperview()
        errorPane = nil
        window.makeFirstResponder(web)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        handleNavigationFailure(error)
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        handleNavigationFailure(error)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        record("WebKit content process terminated")
        if let smokeRunner {
            smokeRunner.webContentProcessDidTerminate()
            return
        }
        NSLog("Fog City WebKit content process terminated; awaiting manual retry.")
        showError("The game’s WebKit process stopped. Choose Try Again to restart the city.")
    }

    private func handleNavigationFailure(_ error: Error) {
        let detail = error as NSError
        guard !(detail.domain == NSURLErrorDomain && detail.code == NSURLErrorCancelled) else { return }
        let source = entryURL == BundledSite.origin ? "The bundled game could not open." : "The online game could not connect."
        record("Navigation failed: \(detail.domain) \(detail.code)")
        showError("\(source) \(detail.localizedDescription) (\(detail.domain) \(detail.code))")
    }

    private func showError(_ message: String, retryable: Bool = true) {
        guard errorPane == nil else { return }
        let pane = NSVisualEffectView(frame: web.bounds)
        pane.autoresizingMask = [.width, .height]
        pane.material = .windowBackground
        let title = NSTextField(labelWithString: "Fog City couldn’t load")
        title.font = .boldSystemFont(ofSize: 22)
        let detail = NSTextField(wrappingLabelWithString: message)
        let retry = NSButton(title: "Try Again", target: self, action: #selector(reloadGame))
        let copy = NSButton(title: "Copy Diagnostics", target: self, action: #selector(copyDiagnostics))
        let buttons = NSStackView(views: retryable ? [retry, copy] : [copy])
        let stack = NSStackView(views: [title, detail, buttons])
        stack.orientation = .vertical
        stack.spacing = 12
        stack.translatesAutoresizingMaskIntoConstraints = false
        pane.addSubview(stack)
        NSLayoutConstraint.activate([stack.centerXAnchor.constraint(equalTo: pane.centerXAnchor), stack.centerYAnchor.constraint(equalTo: pane.centerYAnchor), stack.widthAnchor.constraint(lessThanOrEqualTo: pane.widthAnchor, multiplier: 0.8)])
        web.addSubview(pane)
        errorPane = pane
        if retryable { window.makeFirstResponder(retry) }
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let player = Player()
    app.setActivationPolicy(CommandLine.arguments.contains("--smoke-test") ? .accessory : .regular)
    app.delegate = player
    withExtendedLifetime(player) { app.run() }
}
