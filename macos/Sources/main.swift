import AppKit
import os
import WebKit

/// WebKit gives the page each key first and sends back the keys the page did not use. A key that then
/// falls off the end of the responder chain plays the system alert sound. The game leaves many keys
/// unused (Q, M, V, C, and every key while the start menu shows), so for a key that started in the
/// game view the window stays silent. Menu shortcuts and Escape (leave full screen) work as before:
/// they are handled before a key gets here.
final class GameWindow: NSWindow {
    weak var gameView: NSView?
    private(set) var unusedKeys = 0

    override func noResponder(for eventSelector: Selector) {
        if eventSelector == #selector(keyDown(with:)), let gameView,
           (firstResponder as? NSView)?.isDescendant(of: gameView) == true {
            unusedKeys += 1
            return
        }
        super.noResponder(for: eventSelector)
    }
}

/// A window for one of the game's own pages (credits, sources). The game keeps running behind it.
final class PageWindow: NSWindow {
    var titleWatch: NSKeyValueObservation?
    var onClose: (() -> Void)?

    override func close() {
        titleWatch = nil
        super.close()
        onClose?()
        onClose = nil
    }
}

/// The answer to one dialog of a game page. WebKit waits for exactly one answer: the first `give`
/// passes it on and a later one does nothing. A dialog that ends with no answer gives `fallback`
/// when it releases this box, so WebKit always gets its answer.
private final class DialogReply<Answer> {
    private var send: ((Answer) -> Void)?
    private let fallback: Answer

    init(fallback: Answer, send: @escaping (Answer) -> Void) {
        self.fallback = fallback
        self.send = send
    }

    func give(_ answer: Answer) {
        let pending = send
        send = nil
        pending?(answer)
    }

    deinit { send?(fallback) }
}

@MainActor
final class Player: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, NSMenuItemValidation {
    private let smoke = CommandLine.arguments.contains("--smoke-test")
    /// `--store-shots`: the App Store screenshots (StoreShots.swift), then quit.
    private let storeShots = CommandLine.arguments.contains("--store-shots")
    /// An automated run (the check or the screenshots): nothing saved, no sound, no launch record kept.
    private var qa: Bool { smoke || storeShots }
    private let compositorProbe = CommandLine.arguments.contains("--system-frames")
    /// QA only: run the smoke test in the key window, so that keys the page does not use reach the window.
    private let front = CommandLine.arguments.contains("--smoke-test") && CommandLine.arguments.contains("--front")
    private var window: NSWindow!
    private var web: WKWebView!
    private var entryURL = gameSite
    /// The game as the page gets it. Nil: the app carries no game, and opens the one on the website.
    private var site: BundledSite?
    #if DIRECT_DOWNLOAD
    /// Brings each newer game of the website (macos/Update). The App Store edition has none: the store updates the app.
    private var updates: GameUpdates?
    /// The game page gets this name of the app (`data-fog-city-shell`), and can tell the two editions apart.
    private let shell = "mac"
    private let testsUpdates = GameUpdates.isTested
    #else
    private let shell = "mac-store"
    private let testsUpdates = false
    #endif
    private var canOpenGame = false
    private var errorPane: NSView?
    /// The loading photo, over the web view until the page has drawn its own copy (PageBridge.painted).
    private var openingCover: NSView?
    private var smokeRunner: GameSmoke?
    private var shotRunner: StoreShotRunner?
    private var launchEvents: [String] = []
    /// The Mac's own log keeps the same lines, also those of earlier starts:
    /// log show --last 1d --predicate 'subsystem == "fun.fogcity.player"'
    private let log = Logger(subsystem: "fun.fogcity.player", category: "launch")
    /// When the player opened the app, or opened the game again in it: the start times count from here.
    private var opened = Player.processStart
    private var openings = 0
    private var pagePainted = false
    /// The steps of this start and their seconds, for the receipt of an automated run.
    private var startSteps: [[String: Any]] = []
    private var pageErrors: [String] = []
    private var previousLaunch = ""
    private let clock = ISO8601DateFormatter()
    private var pages: [PageWindow] = []
    private var pageCascade = NSPoint.zero
    private var awake: NSObjectProtocol?
    private var lastPadInput = 0.0
    private var activityTimer: Timer?
    /// macOS stopped the game while its window was hidden: open it again when the window shows.
    private var reloadWhenSeen = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        if !qa { previousLaunch = UserDefaults.standard.string(forKey: "fogCityLaunchEvents") ?? "" }
        // After a restart of the Mac every app opens again at the same moment. A whole city does not have to be one of them.
        if !qa { NSApp.disableRelaunchOnLogin() }
        let settings = WKWebViewConfiguration()
        settings.websiteDataStore = qa ? .nonPersistent() : .default()
        #if DIRECT_DOWNLOAD
        if testsUpdates { settings.websiteDataStore = GameUpdates.testData }
        #endif
        if smoke {
            settings.preferences.inactiveSchedulingPolicy = .none
            let probe = GameSmoke.frameProbe(allowBackgroundTicks: !compositorProbe && !front)
            settings.userContentController.addUserScript(WKUserScript(source: probe,
                                                        injectionTime: .atDocumentStart, forMainFrameOnly: true))
            if CommandLine.arguments.contains("--look") {
                let counts = GameSmoke.lookProbe(newShaders: CommandLine.arguments.contains("--new-shaders"))
                settings.userContentController.addUserScript(WKUserScript(source: counts, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            }
        }
        if storeShots {
            settings.preferences.inactiveSchedulingPolicy = .none
            settings.userContentController.addUserScript(WKUserScript(source: StoreShot.frameKeeper,
                                                        injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        settings.userContentController.addUserScript(WKUserScript(source: PageBridge.script(shell: shell),
                                                    injectionTime: .atDocumentStart, forMainFrameOnly: true))
        settings.userContentController.add(self, name: PageBridge.channel)
        if let root = Bundle.main.url(forResource: "Game", withExtension: nil),
           FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path) {
            let site = BundledSite(root: root)
            settings.setURLSchemeHandler(site, forURLScheme: "fogcity-game")
            entryURL = BundledSite.origin
            self.site = site
            #if DIRECT_DOWNLOAD
            // (an automated run plays the game that the app carries, except the check of the updates)
            if !qa || testsUpdates {
                updates = GameUpdates(site: site, game: root, host: .init(
                    record: { [weak self] line in self?.record(line) },
                    isSeen: { [weak self] in self?.testsUpdates == true || self?.gameIsSeen == true },
                    reopen: { [weak self] in self?.reloadGame() },
                    tell: { [weak self] notice in self?.show(notice) }))
            }
            if updates != nil {
                settings.userContentController.addUserScript(WKUserScript(source: GameUpdates.pageScript,
                                                            injectionTime: .atDocumentStart, forMainFrameOnly: true))
            }
            #endif
        }
        record("Started " + ProcessInfo.processInfo.operatingSystemVersionString + " · app " + appVersion + " · game " + siteRevision)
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
            // (App Store screenshots: 1440 x 900 points, 2880 x 1800 pixels on a Retina display)
            let size = storeShots ? NSSize(width: 1440, height: 900) : NSSize(width: 1152, height: 720)
            let game = GameWindow(contentRect: NSRect(origin: .zero, size: size),
                          styleMask: [.titled, .closable, .miniaturizable, .resizable],
                          backing: .buffered, defer: false)
            game.isReleasedWhenClosed = false
            game.delegate = self
            game.contentView = web
            game.gameView = web
            game.minSize = NSSize(width: 600, height: 420)
            game.collectionBehavior = [.fullScreenPrimary]
            game.center()
            window = game
        }
        window.title = smoke ? "Fog City — Automated QA" : storeShots ? "Fog City — App Store screenshots" : "Fog City"
        if !qa { window.setFrameAutosaveName("Fog City Game") }
        makeMenus()
        showOpeningCover()
        if storeShots {
            // In front, so that WebKit draws every frame, but the keyboard stays with the user's app.
            window.orderFrontRegardless()
        } else if smoke, !front {
            // Leave the user's active application and keyboard focus alone.
            // (`--look`: in front, so that WebKit draws every frame)
            if compositorProbe || CommandLine.arguments.contains("--look") { window.orderFrontRegardless() } else { window.orderBack(nil) }
        } else {
            window.makeKeyAndOrderFront(nil)
            NSApp.activate(ignoringOtherApps: true)
            // A player who left the game in full screen gets it back in full screen.
            if !smoke, UserDefaults.standard.bool(forKey: Self.fullScreenKey) { window.toggleFullScreen(nil) }
        }
        window.makeFirstResponder(web)
        reached("The window opens")
        if qa { web.setAllMediaPlaybackSuspended(true, completionHandler: nil) }
        if entryURL == BundledSite.origin {
            // The bundled game reaches only the two Fog City game servers (multiplayer and leaderboard).
            // An automated run (the check, the App Store screenshots) reaches no server at all.
            let (ruleName, ruleList) = qa ? ("FogCityOfflineNetwork", offlineContentRules) : ("FogCityGameNetwork", onlineContentRules)
            WKContentRuleListStore.default().compileContentRuleList(forIdentifier: ruleName, encodedContentRuleList: ruleList) { [weak self] rules, _ in
                guard let self, let rules else { self?.showError("The bundled game could not start its network rules. Quit and reopen Fog City.", retryable: false); return }
                self.web.configuration.userContentController.add(rules)
                self.canOpenGame = true
                self.reloadGame()
            }
        } else {
            canOpenGame = true
            reloadGame()
        }
        if smoke {
            smokeRunner = GameSmoke(web: web, window: window, pressUnusedKey: front) { [weak self] in
                let facts: [String: Any] = ["pageErrors": self?.pageErrors ?? [], "appVersion": self?.appVersion ?? "",
                                            "unusedKeys": (self?.window as? GameWindow)?.unusedKeys ?? 0, "start": self?.startSteps ?? []]
                #if DIRECT_DOWNLOAD
                await self?.updates?.settle()
                let update: [String: Any] = self?.updates?.facts ?? [:]
                return facts.merging(["update": update]) { own, _ in own }
                #else
                return facts
                #endif
            }
            Task {
                #if DIRECT_DOWNLOAD
                await updates?.reloadWhenNewer()
                #endif
                smokeRunner?.start()
            }
        } else if !storeShots {
            activityTimer = Timer.scheduledTimer(withTimeInterval: 15, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated { self?.checkActivity() }
            }
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    /// The game window is the app: closing it quits, also while a credits window is open.
    func windowWillClose(_ notification: Notification) {
        if notification.object as? NSWindow === window { NSApp.terminate(nil) }
    }
    private var quitting = false
    /// The game stores its last news (money, times, streets driven) when the page hears that it goes away, and WebKit puts what a
    /// page stores on the disk about half a second later. An app that ends at once loses both. So the window closes at once and
    /// the app ends one second later. A second Quit does not wait. (A timer of the run loop, not a task: the app waits for the
    /// answer in a loop of its own, and a task that called Quit would keep every other task waiting.)
    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        guard let web, web.url != nil, !quitting else { return .terminateNow }
        quitting = true
        web.evaluateJavaScript("dispatchEvent(new Event('pagehide'))", completionHandler: nil)
        web.setAllMediaPlaybackSuspended(true, completionHandler: nil)
        if !window.styleMask.contains(.fullScreen) { window.orderOut(nil) }
        let end = Timer(timeInterval: 1, repeats: false) { _ in
            MainActor.assumeIsolated { NSApp.reply(toApplicationShouldTerminate: true) }
        }
        RunLoop.main.add(end, forMode: .common)
        RunLoop.main.add(end, forMode: .modalPanel)
        return .terminateLater
    }
    private static let fullScreenKey = "fogCityFullScreen"
    func windowDidEnterFullScreen(_ notification: Notification) {
        if !qa { UserDefaults.standard.set(true, forKey: Self.fullScreenKey) }
    }
    func windowDidExitFullScreen(_ notification: Notification) {
        if !qa { UserDefaults.standard.set(false, forKey: Self.fullScreenKey) }
    }
    func applicationWillResignActive(_ notification: Notification) {
        web?.setAllMediaPlaybackSuspended(true, completionHandler: nil)
        stayAwake(false)
    }
    func applicationDidBecomeActive(_ notification: Notification) {
        if !qa { web?.setAllMediaPlaybackSuspended(false, completionHandler: nil) }
        reloadIfSeen()
    }
    func windowDidChangeOcclusionState(_ notification: Notification) {
        if notification.object as? NSWindow === window { reloadIfSeen() }
    }
    func windowDidDeminiaturize(_ notification: Notification) {
        if notification.object as? NSWindow === window { reloadIfSeen() }
    }

    /// Whether the player can see the game window now.
    private var gameIsSeen: Bool {
        guard let window else { return false }
        return !NSApp.isHidden && !window.isMiniaturized && window.occlusionState.contains(.visible)
    }

    private func reloadIfSeen() {
        guard reloadWhenSeen, gameIsSeen else { return }
        reloadWhenSeen = false
        record("Window shown again: restarting the game")
        reloadGame()
    }
    func applicationWillTerminate(_ notification: Notification) {
        stayAwake(false)
        web?.setAllMediaPlaybackSuspended(true, completionHandler: nil)
        web?.stopLoading()
    }

    private var appVersion: String {
        let info = Bundle.main.infoDictionary ?? [:]
        return (info["CFBundleShortVersionString"] as? String ?? "?") + " (" + (info["CFBundleVersion"] as? String ?? "?") + ")"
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
        app.addItem(withTitle: "About Fog City", action: #selector(showAbout), keyEquivalent: "").target = self
        #if DIRECT_DOWNLOAD
        if updates != nil { app.addItem(withTitle: "Check for Updates…", action: #selector(checkForUpdates), keyEquivalent: "").target = self }
        #endif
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
        // (Apple asks that the privacy policy can be reached from inside the app; the game menu links it too.)
        let help = submenu("Help")
        help.addItem(withTitle: "Fog City Support", action: #selector(openSupport), keyEquivalent: "").target = self
        help.addItem(withTitle: "Privacy Policy", action: #selector(openPrivacy), keyEquivalent: "").target = self
        NSApp.helpMenu = help
        NSApp.mainMenu = main
    }

    @objc private func openSupport() { _ = NSWorkspace.shared.open(supportPage) }
    @objc private func openPrivacy() { _ = NSWorkspace.shared.open(privacyPage) }

    /// The commit that the game was built from.
    private var siteRevision: String {
        guard let site else { return "live website" }
        let release = site.files.bytes("release.json").flatMap { try? JSONDecoder().decode([String: String].self, from: $0) }
        return release?["revision"] ?? "bundled"
    }

    /// The standard panel, with the build of the game that plays. A support request can name it.
    @objc private func showAbout() {
        var build = siteRevision.count == 40 ? String(siteRevision.prefix(7)) : siteRevision
        #if DIRECT_DOWNLOAD
        if let game = updates?.version { build += "\n" + Date(timeIntervalSince1970: Double(game.time)).formatted(date: .long, time: .shortened) }
        #endif
        let centered = NSMutableParagraphStyle()
        centered.alignment = .center
        let credits = NSAttributedString(string: "Game build " + build + "\nfogcity.fun", attributes: [
            .font: NSFont.systemFont(ofSize: NSFont.smallSystemFontSize),
            .foregroundColor: NSColor.secondaryLabelColor, .paragraphStyle: centered])
        NSApp.orderFrontStandardAboutPanel(options: [.credits: credits])
    }

    private func record(_ event: String) {
        launchEvents.append(clock.string(from: Date()) + "  " + event)
        launchEvents = Array(launchEvents.suffix(24))
        if !qa { UserDefaults.standard.set(launchEvents.joined(separator: "\n"), forKey: "fogCityLaunchEvents") }
        log.notice("\(event, privacy: .public)")
    }

    /// The player has waited so long for this step of the start.
    private func reached(_ step: String) {
        let seconds = Date().timeIntervalSince(opened)
        startSteps.append(["step": step, "seconds": seconds])
        record(String(format: "%.1f s  ", seconds) + step)
    }

    /// The moment this program began, before its first line ran: right after the press on the icon.
    private static var processStart: Date {
        var process = kinfo_proc(), size = MemoryLayout<kinfo_proc>.stride
        var name: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        guard sysctl(&name, UInt32(name.count), &process, &size, nil, 0) == 0 else { return Date() }
        let began = process.kp_proc.p_un.__p_starttime
        return Date(timeIntervalSince1970: Double(began.tv_sec) + Double(began.tv_usec) / 1_000_000)
    }

    /// The picture of the game that the page shows while it loads: the same file, in the same place, from the window's first
    /// moment. The build of the game names it (waterfront/build.mjs, opening-picture.json: "./assets/…"). The online game has no
    /// files in the app, so there the window is dark until the page draws.
    private func showOpeningCover() {
        guard !qa || testsUpdates, openingCover == nil, let game = site?.files, let list = game.bytes("opening-picture.json"),
              let name = (try? JSONDecoder().decode([String: String].self, from: list))?["wide"],
              let picture = game.bytes(name.hasPrefix("./") ? String(name.dropFirst(2)) : name).flatMap(NSImage.init(data:)) else { return }
        let cover = NSView(frame: web.bounds)
        cover.autoresizingMask = [.width, .height]
        cover.wantsLayer = true
        cover.layer?.contents = picture
        cover.layer?.contentsGravity = .resizeAspectFill
        cover.layer?.masksToBounds = true
        web.addSubview(cover)
        openingCover = cover
    }

    private func hideOpeningCover() {
        openingCover?.removeFromSuperview()
        openingCover = nil
    }

    /// Messages of the game page (PageBridge): its first picture is on the screen, the next step of the start, or an uncaught
    /// error. The first few errors go into the launch record, once each.
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.webView === web, message.frameInfo.isMainFrame else { return }
        if PageBridge.painted(message.body) {
            if !pagePainted { reached("The page shows its picture") }
            pagePainted = true
            hideOpeningCover()
            return
        }
        if let step = PageBridge.start(from: message.body) {
            reached(step)
            return
        }
        #if DIRECT_DOWNLOAD
        if updates?.heard(message.body) == true { return }
        #endif
        guard let line = PageBridge.line(from: message.body), pageErrors.count < 8, !pageErrors.contains(line) else { return }
        pageErrors.append(line)
        record(line)
        smokeRunner?.note(line)
    }

    @objc private func copyDiagnostics() {
        let clipboard = NSPasteboard.general
        let lines = ["Fog City for Mac " + appVersion + " · game " + siteRevision, "Current launch", launchEvents.joined(separator: "\n"),
                     "Previous launch", previousLaunch.isEmpty ? "No previous record" : previousLaunch]
        let report = lines.joined(separator: "\n")
        clipboard.clearContents()
        clipboard.setString(report, forType: .string)
        let generation = clipboard.changeCount
        let status = """
          (() => ({ page: document.readyState, display: document.visibilityState,
            loading: document.getElementById('load-status')?.textContent || '',
            playable: document.getElementById('drive')?.disabled === false,
            mode: window.__waterfrontStatus?.().mode || '',
            failure: window.__waterfrontFailure?.message || '',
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
        #if DIRECT_DOWNLOAD
        if menuItem.action == #selector(checkForUpdates), let updates {
            menuItem.title = updates.menuTitle
            return updates.canCheck
        }
        #endif
        return menuItem.action != #selector(reloadGame) || canOpenGame
    }

    #if DIRECT_DOWNLOAD
    @objc private func checkForUpdates() { updates?.check() }

    private func show(_ notice: GameUpdates.Notice) {
        let alert = Self.pageDialog(notice.line, buttons: notice.button.map { [$0, "Later"] } ?? ["OK"])
        alert.buttons.last?.keyEquivalent = notice.button == nil ? "\r" : "\u{1b}" // (Escape: Later)
        ask(alert, from: web) { yes in
            if yes { notice.act() }
        }
    }
    #endif

    @objc private func reloadGame() {
        guard canOpenGame else { return }
        errorPane?.removeFromSuperview()
        errorPane = nil
        let bundled = entryURL == BundledSite.origin
        if storeShots {
            // The screenshot run opens each scene itself and quits when it is done.
            guard shotRunner == nil else { return }
            record("Taking the App Store screenshots of the " + (bundled ? "bundled game" : "online game"))
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent("FogCityStoreShots", isDirectory: true)
            shotRunner = StoreShotRunner(web: web, base: bundled ? bundledGameSite : gameSite, folder: folder) { _ in
                NSApp.terminate(nil)
            }
            shotRunner?.start()
            return
        }
        openings += 1
        if openings > 1 {
            opened = Date()
            startSteps = []
        }
        pagePainted = false
        record("Opening " + (bundled ? "bundled game" : "online game"))
        showOpeningCover()
        let address = smoke ? gameAddress(bundled: bundled, qa: true).appending(queryItems: GameSmoke.pageOptions) : gameAddress(bundled: bundled)
        #if DIRECT_DOWNLOAD
        if let updates {
            web.setAllMediaPlaybackSuspended(true, completionHandler: nil) // (the game before, while it still runs behind the picture)
            updates.open(in: web) { [weak self] in
                guard let self else { return }
                if !self.qa, NSApp.isActive { self.web.setAllMediaPlaybackSuspended(false, completionHandler: nil) }
                self.web.load(URLRequest(url: address))
            }
            return
        }
        #endif
        web.load(URLRequest(url: address))
    }

    // MARK: Keeping the display awake

    /// Hold the display awake only while the game is in front and the player drives with a controller
    /// or watches a Ride along. Keyboard and pointer play keep it awake by themselves.
    private func checkActivity() {
        guard NSApp.isActive, window.isVisible, !window.isMiniaturized, let url = web.url, isGameSite(url) else { stayAwake(false); return }
        web.evaluateJavaScript(PageBridge.activity) { [weak self] value, _ in
            guard let self else { return }
            let now = PageBridge.Activity(value)
            let padMoved = now.pad != self.lastPadInput
            if self.lastPadInput == 0, now.pad > 0 { self.record("A game controller is in use.") }
            self.lastPadInput = now.pad
            self.stayAwake(NSApp.isActive && !now.hidden && (now.mode == "tour" || padMoved))
        }
    }

    private func stayAwake(_ on: Bool) {
        if on, awake == nil {
            awake = ProcessInfo.processInfo.beginActivity(options: .idleDisplaySleepDisabled, reason: "A Fog City drive with no keyboard input")
        } else if !on, let token = awake {
            ProcessInfo.processInfo.endActivity(token)
            awake = nil
        }
    }

    // MARK: Pages and links

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard canOpenGame, let url = action.request.url else { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == false {
            decisionHandler(.allow)
            return
        }
        if isGameSite(url) && url.scheme == entryURL.scheme {
            // A link of the game that asks for a new window (credits, sources) gets one: see createWebViewWith.
            // The game keeps running behind it.
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        if action.navigationType == .linkActivated && opensOutside(url) {
            NSWorkspace.shared.open(url)
        }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard let url = action.request.url else { return nil }
        guard isGameSite(url), url.scheme == entryURL.scheme else {
            if opensOutside(url) { NSWorkspace.shared.open(url) }
            return nil
        }
        let page = WKWebView(frame: NSRect(x: 0, y: 0, width: 760, height: 640), configuration: configuration)
        page.navigationDelegate = self
        page.uiDelegate = self
        let frame = PageWindow(contentRect: page.frame, styleMask: [.titled, .closable, .miniaturizable, .resizable],
                               backing: .buffered, defer: false)
        frame.isReleasedWhenClosed = false
        frame.contentView = page
        frame.title = "Fog City"
        frame.minSize = NSSize(width: 420, height: 320)
        frame.center()
        pageCascade = frame.cascadeTopLeft(from: pageCascade)
        frame.titleWatch = page.observe(\.title, options: [.new]) { [weak frame] page, _ in
            MainActor.assumeIsolated {
                if let title = page.title, !title.isEmpty { frame?.title = title }
            }
        }
        frame.onClose = { [weak self, weak frame] in
            MainActor.assumeIsolated { self?.pages.removeAll { $0 === frame } }
        }
        pages.append(frame)
        frame.makeKeyAndOrderFront(nil)
        return page
    }

    func webViewDidClose(_ webView: WKWebView) {
        if webView !== web { webView.window?.close() }
    }

    // MARK: Page dialogs

    // WebKit draws no dialog for a page: without these methods confirm() answers no, and alert() and
    // prompt() do nothing. The game asks confirm() before it clears the album or deletes the player's
    // leaderboard data.

    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let reply = DialogReply(fallback: ()) { _ in completionHandler() }
        ask(Self.pageDialog(message, buttons: ["OK"]), from: webView) { _ in reply.give(()) }
    }

    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let reply = DialogReply(fallback: false, send: completionHandler)
        ask(Self.pageDialog(message, buttons: ["OK", "Cancel"]), from: webView) { ok in reply.give(ok) }
    }

    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let reply = DialogReply(fallback: nil, send: completionHandler)
        let alert = Self.pageDialog(prompt, buttons: ["OK", "Cancel"])
        let field = NSTextField(string: defaultText ?? "")
        field.frame = NSRect(x: 0, y: 0, width: 280, height: 24)
        alert.accessoryView = field
        alert.window.initialFirstResponder = field
        ask(alert, from: webView) { ok in reply.give(ok ? field.stringValue : nil) }
    }

    /// A dialog with the page's text. The first button is the default (Return); "Cancel" also takes Escape.
    private static func pageDialog(_ message: String, buttons: [String]) -> NSAlert {
        let alert = NSAlert()
        alert.messageText = message
        for title in buttons { alert.addButton(withTitle: title) }
        return alert
    }

    /// Shows a page dialog and passes on the player's choice once: true for OK (the first button), false
    /// for Cancel. The dialog is a sheet on the page's window when that window is on screen, else a
    /// window of its own. An automated run (the check, the App Store screenshots) gets false at once and
    /// shows no dialog, so it never waits for a click.
    private func ask(_ alert: NSAlert, from webView: WKWebView, choice: @escaping (Bool) -> Void) {
        guard !qa else { choice(false); return }
        if let pageWindow = webView.window, pageWindow.isVisible, pageWindow.attachedSheet == nil {
            alert.beginSheetModal(for: pageWindow) { response in choice(response == .alertFirstButtonReturn) }
        } else {
            choice(alert.runModal() == .alertFirstButtonReturn)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard webView === web else { return }
        record("Document loaded")
        errorPane?.removeFromSuperview()
        errorPane = nil
        window.makeFirstResponder(web)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if webView === web { handleNavigationFailure(error) }
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if webView === web { handleNavigationFailure(error) }
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        guard webView === web else { webView.window?.close(); return }
        smokeRunner?.note("WebKit content process terminated")
        if !qa, !gameIsSeen {
            // WebKit allows a page that nobody sees much less memory (4 GB) than a page on screen, and
            // stops it above that. The city needs more, so a game left behind other windows can stop.
            // Start it again as soon as the player looks at it, instead of showing an error.
            record("WebKit content process stopped while the window was hidden")
            NSLog("Fog City WebKit content process stopped while hidden; restarting when the window shows.")
            reloadWhenSeen = true
            return
        }
        record("WebKit content process terminated")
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

    /// One sentence and one button. The reason goes into the launch record (Game > Copy Launch Diagnostics).
    private func showError(_ reason: String, retryable: Bool = true) {
        guard errorPane == nil else { return }
        record("Could not load: " + reason)
        #if DIRECT_DOWNLOAD
        // (a new game that never started on this Mac gives way to the one before it)
        if updates?.giveWay(reason) == true { return }
        #endif
        hideOpeningCover()
        let pane = NSVisualEffectView(frame: web.bounds)
        pane.autoresizingMask = [.width, .height]
        pane.material = .windowBackground
        let line = NSTextField(wrappingLabelWithString: retryable
            ? "It looks like the game couldn’t load." : "It looks like the game couldn’t load. Open Fog City again.")
        line.font = .boldSystemFont(ofSize: 22)
        line.alignment = .center
        let retry = NSButton(title: "Try Again", target: self, action: #selector(reloadGame))
        let stack = NSStackView(views: retryable ? [line, retry] : [line])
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
    let arguments = CommandLine.arguments
    // (an automated run leaves the Dock and the user's active app alone)
    let quiet = (arguments.contains("--smoke-test") && !arguments.contains("--front")) || arguments.contains("--store-shots")
    app.setActivationPolicy(quiet ? .accessory : .regular)
    app.delegate = player
    withExtendedLifetime(player) { app.run() }
}
