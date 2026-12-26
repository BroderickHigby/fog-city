import AppKit
import CryptoKit
import WebKit

/// Keeps the game of the Mac app from the website the newest one.
///
/// Each opening first asks fogcity.fun for a newer game and brings it in, while the loading picture shows a bar. It never waits
/// long: 4 seconds for the answer, 8 seconds without a new byte. Then the newest game that is here opens, and the rest comes in
/// behind it. A new game that shows no first picture gives way to the one before it.
///
/// Only macos/package.sh compiles this folder (DIRECT_DOWNLOAD). The App Store edition has none of it: there the store brings
/// the updates, and Apple allows no other way (App Review Guidelines, 2.4.5).
@MainActor
final class GameUpdates {
    /// One line for the player, and the button that goes with it.
    struct Notice {
        let line: String
        var button: String?
        var act: @MainActor () -> Void = {}
    }

    /// What the app does for the updates.
    struct Host {
        let record: @MainActor (String) -> Void
        /// Whether the player can see the game window now.
        let isSeen: @MainActor () -> Bool
        /// Opens the game again, as Game > Reload Game does.
        let reopen: @MainActor () -> Void
        let tell: @MainActor (Notice) -> Void
    }

    private enum Limit {
        /// Seconds for the website's answer.
        static let answer = 4.0
        /// Seconds without a new byte.
        static let silence = 8.0
        /// Seconds of a download before the player gets the button "Play Now".
        static let button = 4.0
        /// Seconds for the first picture of a new game, while the window is seen.
        static let picture = 150.0
        /// Seconds until the app looks again: after an answer, and after none.
        static let again = 1800.0
        static let retry = 120.0
    }

    /// The version that the page plays, or that it plays when it opens.
    private(set) var version: GameVersion
    private let site: BundledSite
    private let store: GameStore
    private let updater: GameUpdater
    private let host: Host
    private let born = Date()

    /// The question or download that runs now, and what the last one led to.
    private var search: Task<Void, Never>?
    private var found: GameUpdater.Found?
    private var next: Timer?
    private var opening: Task<Void, Never>?
    private var hasOpened = false
    /// The player does not want to wait for the download.
    private var playNow = false
    /// The version that just failed made room for the one before it: that one opens without a new question.
    private var opensAtOnce = false
    /// The version that opens has never shown its first picture on this Mac.
    private var onTrial = false
    private var trial: Task<Void, Never>?
    private var isChecking = false
    private var pageStarted = false
    private var waited: Double?
    private var gaveWay: [String] = []
    private var waitingPicture: String?

    /// Nil when the app has no key or no list of its game: then it plays the game that it carries, and asks nothing.
    init?(site: BundledSite, game: URL, host: Host) {
        let info = Bundle.main.infoDictionary ?? [:]
        let keys = (info["FogCityUpdateKeys"] as? [String] ?? []).compactMap { text in
            Data(base64Encoded: text).flatMap { try? Curve25519.Signing.PublicKey(rawRepresentation: $0) }
        }
        guard !keys.isEmpty, let address = (info["FogCityUpdates"] as? String).flatMap(URL.init(string:)),
              address.scheme == "https" || address.host == "127.0.0.1",
              let list = Bundle.main.url(forResource: "game-files", withExtension: "json"),
              let store = GameStore(game: game, list: list, folder: Self.folder, keys: keys,
                                    appVersion: info["CFBundleShortVersionString"] as? String ?? "0") else { return nil }
        if Self.isTested {
            if Self.asks("--update-fresh") { store.empty() }
            if let place = Self.value("--update-damage") { store.damage(place) }
        }
        self.site = site
        self.store = store
        self.host = host
        updater = GameUpdater(site: address, store: store)
        version = store.newest()
        store.tidy(opening: version)
        site.files = version
        look()
    }

    private static var folder: URL {
        URL.applicationSupportDirectory.appendingPathComponent("Fog City", isDirectory: true)
            .appendingPathComponent(isTested ? "Update test" : "Game", isDirectory: true)
    }

    // MARK: Opening the game

    /// Opens the newest game: calls `load` once, when its files are in place.
    func open(in web: WKWebView, load: @escaping @MainActor () -> Void) {
        let start = hasOpened ? Date() : born, asks = !opensAtOnce
        opensAtOnce = false
        playNow = false
        trial?.cancel()
        opening?.cancel()
        if asks, hasOpened { look() }
        opening = Task {
            if !hasOpened, Self.isTested, Self.asks("--update-fresh") { await forget(WKWebsiteDataStore.allWebsiteDataTypes(), in: web) }
            if asks { await wait(since: start, over: web) }
            guard !Task.isCancelled else { return }
            let newest = store.newest()
            if hasOpened, newest.revision != version.revision {
                // (WebKit keeps files of the page before in its memory, by their address)
                await forget([WKWebsiteDataTypeMemoryCache, WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeFetchCache], in: web)
                guard !Task.isCancelled else { return }
            }
            version = newest
            site.files = newest
            hasOpened = true
            waited = waited ?? Date().timeIntervalSince(start)
            pageStarted = false
            onTrial = !newest.isCarried && !store.hasStarted(newest.revision)
            host.record("Game \(newest.revision.prefix(7)) " + (newest.isCarried ? "of the app" : "of the website"))
            load()
            if onTrial { watch() }
            if found == .needsNewerApp { offerNewerApp() }
        }
    }

    private func forget(_ kinds: Set<String>, in web: WKWebView) async {
        await web.configuration.websiteDataStore.removeData(ofTypes: kinds, modifiedSince: .distantPast)
    }

    /// Waits for the search, within the limits. The bar shows when a newer game comes in.
    private func wait(since start: Date, over web: WKWebView) async {
        var bar: UpdateBar?, begin: Date?
        while search != nil, !Task.isCancelled {
            let now = updater.progress.now
            if now.wanted == 0 {
                if -start.timeIntervalSinceNow > Limit.answer { break }
            } else {
                let age = -(begin ?? Date()).timeIntervalSinceNow
                begin = begin ?? Date()
                if playNow || -now.heard.timeIntervalSinceNow > Limit.silence { break }
                if bar == nil, age > 0.4 { bar = UpdateBar(over: web) { [weak self] in self?.playNow = true } }
                bar?.share = Double(now.come) / Double(now.wanted)
                bar?.offersPlay = age > Limit.button
                if age > Limit.button + 1, waitingPicture == nil, Self.isTested, Self.asks("--update-picture") { waitingPicture = Self.picture(of: web) }
            }
            try? await Task.sleep(nanoseconds: 50_000_000)
        }
        bar?.removeFromSuperview()
    }

    // MARK: Asking the website

    /// One search at a time. It goes on behind the game when an opening does not wait for its end.
    private func look() {
        guard search == nil else { return }
        next?.invalidate()
        updater.progress.expect(0)
        search = Task {
            let found = await updater.look()
            search = nil
            self.found = found
            host.record("Newest game: " + found.text)
            guard !Self.isTested else { return }
            var pause = Limit.again
            if case .noAnswer = found { pause = Limit.retry }
            next = Timer.scheduledTimer(withTimeInterval: pause, repeats: false) { [weak self] _ in
                MainActor.assumeIsolated { self?.look() }
            }
        }
    }

    /// Waits until no search runs any more.
    func settle() async {
        while search != nil { try? await Task.sleep(nanoseconds: 100_000_000) }
    }

    // MARK: A new version is on trial until its first picture

    /// Tells the app whether a game started (`heard`). Only for the game page, not for its credits pages.
    static let pageScript = """
        addEventListener('DOMContentLoaded', () => {
          if (!document.getElementById('world')) return;
          const recovery = document.getElementById('game-recovery');
          const look = () => {
            const detail = document.body.classList.contains('city-ready') ? 'started' : recovery?.open ? 'failed' : '';
            if (!detail) return;
            watch.disconnect();
            try { webkit.messageHandlers.\(PageBridge.channel).postMessage({ kind: 'game', detail }); } catch {}
          };
          const watch = new MutationObserver(look);
          watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
          if (recovery) watch.observe(recovery, { attributes: true, attributeFilter: ['open'] });
          look();
        });
        """

    /// Takes the messages of `pageScript`. False: the message is not one of them.
    func heard(_ body: Any) -> Bool {
        guard let fields = body as? [String: Any], fields["kind"] as? String == "game" else { return false }
        guard fields["detail"] as? String == "started" else {
            _ = giveWay("the page could not start it")
            return true
        }
        pageStarted = true
        if onTrial { store.mark(version, started: true) }
        onTrial = false
        trial?.cancel()
        return true
    }

    /// A game that never started on this Mac could not start now either: the version before it opens. False: this is a game that
    /// has started before, so the fault lies somewhere else.
    func giveWay(_ why: String) -> Bool {
        guard onTrial else { return false }
        onTrial = false
        trial?.cancel()
        store.mark(version, started: false)
        gaveWay.append(version.revision)
        host.record("Game \(version.revision.prefix(7)) did not start: " + why)
        opensAtOnce = true
        host.reopen()
        return true
    }

    private func watch() {
        let most = Self.isTested ? Self.value("--update-patience").flatMap(Double.init) ?? Limit.picture : Limit.picture
        trial = Task {
            var waited = 0.0
            while waited < most {
                try? await Task.sleep(nanoseconds: 250_000_000)
                if Task.isCancelled { return }
                if host.isSeen() { waited += 0.25 }
            }
            _ = giveWay("no picture after \(Int(most)) seconds")
        }
    }

    // MARK: The menu item

    var menuTitle: String { search != nil && updater.progress.now.wanted > 0 ? "Getting the Newest Version…" : "Check for Updates…" }
    var canCheck: Bool { !isChecking }

    /// Looks for a newer game now, and tells the player the result.
    func check() {
        guard !isChecking else { return }
        isChecking = true
        look()
        Task {
            await settle()
            isChecking = false
            host.tell(notice)
        }
    }

    private var notice: Notice {
        if store.newest().time > version.time { return Notice(line: "A newer game is ready.", button: "Open It Now", act: host.reopen) }
        switch found {
        case .newest?, .ready?, nil:
            return Notice(line: "You have the newest game.")
        case .needsNewerApp?:
            return Notice(line: "The newest game needs a newer Fog City app.", button: "Get It") {
                NSWorkspace.shared.open(gameSite.appendingPathComponent("mac", isDirectory: true))
            }
        case .triedToday?:
            return Notice(line: "The newest game did not start on this Mac. Fog City tries it again tomorrow.")
        case .noAnswer?:
            return Notice(line: "Fog City cannot reach fogcity.fun. Check your internet connection.")
        case .noRoom(let bytes)?:
            let size = ByteCountFormatter.string(fromByteCount: Int64(bytes) + 500_000_000, countStyle: .file)
            return Notice(line: "The newest game needs \(size) of free space on this Mac.")
        case .notSigned?, .failed?:
            return Notice(line: "The newest game did not come in. Fog City tries it again later.")
        }
    }

    /// Without being asked, the app says once a day at most that the newest game needs a newer app.
    private func offerNewerApp() {
        let key = "fogCityNewerAppOffered", now = Date().timeIntervalSince1970
        guard !Self.isTested, now - UserDefaults.standard.double(forKey: key) > 24 * 3600 else { return }
        UserDefaults.standard.set(now, forKey: key)
        host.tell(notice)
    }

    // MARK: The automated checks (macos/Tests/update-flow.mjs)

    /// `--smoke-test --update`: a run against a server of the check. Its versions and its page data lie beside the player's.
    static let isTested = GameUpdates.asks("--smoke-test") && GameUpdates.asks("--update")

    /// The page data of these runs. It lasts from one to the next, as the player's does.
    static var testData: WKWebsiteDataStore { WKWebsiteDataStore(forIdentifier: UUID(uuidString: "5B0D7C1E-6F0A-4B53-9C1D-2F6E0A9B7D31")!) }

    private static func asks(_ flag: String) -> Bool { CommandLine.arguments.contains(flag) }

    private static func value(_ flag: String) -> String? {
        let all = CommandLine.arguments
        return all.firstIndex(of: flag).flatMap { $0 + 1 < all.count ? all[$0 + 1] : nil }
    }

    /// `--update-reload`: waits for a newer game behind the one that plays, then opens it as Game > Reload Game does.
    func reloadWhenNewer() async {
        guard Self.asks("--update-reload") else { return }
        while !pageStarted || search != nil { try? await Task.sleep(nanoseconds: 100_000_000) }
        let before = version.revision
        host.reopen()
        while version.revision == before || !pageStarted { try? await Task.sleep(nanoseconds: 100_000_000) }
    }

    /// What the receipt of a run says about the updates.
    var facts: [String: Any] {
        let contents = store.contents
        var facts: [String: Any] = ["found": found?.text ?? "", "waited": waited ?? -1, "gaveWay": gaveWay,
                                    "versions": contents.versions, "stored": contents.bytes]
        if let waitingPicture { facts["picture"] = waitingPicture }
        return facts
    }

    /// `--update-picture`: what the player sees while a newer game comes in, as a small JPEG in base64.
    private static func picture(of view: NSView) -> String? {
        guard let layer = view.layer, let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(view.bounds.width), pixelsHigh: Int(view.bounds.height),
                  bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0),
              let context = NSGraphicsContext(bitmapImageRep: bitmap)?.cgContext else { return nil }
        context.translateBy(x: 0, y: view.bounds.height) // (the page counts from the top, the bitmap from the bottom)
        context.scaleBy(x: 1, y: -1)
        layer.render(in: context)
        return bitmap.representation(using: .jpeg, properties: [.compressionFactor: 0.6])?.base64EncodedString()
    }
}
