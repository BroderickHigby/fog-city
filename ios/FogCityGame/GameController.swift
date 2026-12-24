import UIKit
import WebKit

/// Hosts the game page. The page is the same one the website serves: it already has touch sticks,
/// a portrait and a landscape layout and safe-area padding. This controller adds what only an app
/// can do: the whole screen, no accidental page gestures, one plain screen with "Try Again" when the
/// device runs out of memory, and a display that stays awake during a drive.
@MainActor
final class GameController: UIViewController, WKNavigationDelegate, WKUIDelegate,
  WKScriptMessageHandler
{
  /// A device with less memory than this starts on the game's lighter picture (`?quality=low`).
  /// 7 GiB puts iPhones and iPads sold with 6 GB or less on the lighter picture.
  static func startsLight(memory: UInt64) -> Bool { memory < 7 << 30 }

  /// The launch record, and the one of the launch before it: for a look from a connected Mac.
  private static let eventsKey = "fogCityLaunchEvents"
  private static let previousKey = "fogCityPreviousLaunch"
  private static let lightKey = "fogCityLightPicture"

  /// `--smoke-test`: the automated check (GameCheck.swift).
  private let smoke = CommandLine.arguments.contains("--smoke-test")
  /// `--store-shots`: the App Store screenshots (StoreShots.swift), in landscape, then the app ends.
  private let storeShots = CommandLine.arguments.contains("--store-shots")
  /// An automated run: nothing saved, no launch record kept, no restart on the lighter picture.
  private var qa: Bool { smoke || storeShots }
  private var web: WKWebView!
  private var bundled = false
  private var lightPicture = false
  private var canOpenGame = false
  private var recovery: UIView?
  private let opening = UIStackView()
  private let preparing = UIActivityIndicatorView(style: .medium)
  private var check: GameCheck?
  private var shots: StoreShotRunner?
  private var events: [String] = []
  private var pageErrors: [String] = []
  private var revision = "live website"
  private var stops = 0
  /// A stop of the WebKit process before this time happened while the app was in the background.
  private var awayUntil = Date.distantPast
  /// The game stopped while the app was away: open it again when the player is back.
  private var reloadWhenActive = false
  private var lastPadInput = 0.0
  /// `--game-query "firstVertex=0&raceCars=8"`: more options of the game page, for a measurement that a Mac starts on
  /// a connected iPhone or iPad (`devicectl device process launch`). A player cannot pass arguments.
  private let testOptions: [URLQueryItem] = {
    let arguments = CommandLine.arguments
    guard let at = arguments.firstIndex(of: "--game-query"), at + 1 < arguments.count else { return [] }
    return URLComponents(string: "?" + arguments[at + 1])?.queryItems ?? []
  }()
  private var activityTimer: Timer?
  /// The lines of the small phone game about itself, one a second (PageBridge.trace): Documents/trace.jsonl, and
  /// trace-before.jsonl from the launch before. For a look from a connected Mac. Nothing leaves the device.
  private var traceFile: FileHandle?
  private let clock = ISO8601DateFormatter()

  override var prefersStatusBarHidden: Bool { true }
  /// Keep both landscape directions on iPhone and for store screenshots. iPad can multitask.
  override var supportedInterfaceOrientations: UIInterfaceOrientationMask {
    if storeShots || UIDevice.current.userInterfaceIdiom == .phone { return .landscape }
    return super.supportedInterfaceOrientations
  }
  /// The home indicator stays, dimmed: iOS defers the edge gestures below only while it shows.
  /// (The screenshot run lets it hide: nobody touches the screen then.)
  override var prefersHomeIndicatorAutoHidden: Bool { storeShots }
  /// The sticks are near the screen edges: the first swipe from an edge only wakes the indicator,
  /// the second one leaves the game.
  override var preferredScreenEdgesDeferringSystemGestures: UIRectEdge { .all }

  private var appVersion: String {
    let info = Bundle.main.infoDictionary ?? [:]
    return (info["CFBundleShortVersionString"] as? String ?? "?") + " ("
      + (info["CFBundleVersion"] as? String ?? "?") + ")"
  }

  // WebKit can take several seconds to produce its very first frame. Keep
  // this underneath the transparent web view so the page's own progress
  // bar replaces it as soon as the page paints (PageBridge.painted): that
  // can be some seconds before or after didFinish.
  private func prepareOpeningView() {
    let title = UILabel()
    title.font = UIFont(name: "Georgia", size: 36) ?? .preferredFont(forTextStyle: .largeTitle)
    title.text = "FogCity"
    title.textColor = .white
    preparing.color = UIColor(red: 1, green: 0.78, blue: 0.42, alpha: 1)
    opening.axis = .vertical
    opening.spacing = 14
    opening.alignment = .center
    opening.isUserInteractionEnabled = false
    opening.addArrangedSubview(title)
    opening.addArrangedSubview(preparing)
    opening.translatesAutoresizingMaskIntoConstraints = false
    view.addSubview(opening)
    let safe = view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      opening.centerXAnchor.constraint(equalTo: safe.centerXAnchor),
      opening.centerYAnchor.constraint(equalTo: safe.centerYAnchor),
      opening.widthAnchor.constraint(lessThanOrEqualTo: safe.widthAnchor, constant: -32),
    ])
    preparing.startAnimating()
  }

  private func finishOpening() {
    preparing.stopAnimating()
    opening.isHidden = true
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    // The color of the launch screen and of the page's own theme (#172326): no flash between them.
    let backdrop = UIColor(named: "LaunchBackground") ?? .black
    view.backgroundColor = backdrop
    prepareOpeningView()
    if !qa, let last = UserDefaults.standard.string(forKey: Self.eventsKey) {
      UserDefaults.standard.set(last, forKey: Self.previousKey)
    }
    lightPicture = chooseLightPicture()
    if !qa { openTrace() }

    let settings = WKWebViewConfiguration()
    settings.websiteDataStore = qa ? .nonPersistent() : .default()
    settings.allowsInlineMediaPlayback = true
    settings.mediaTypesRequiringUserActionForPlayback = .all
    // (An automated run in a simulator with no window: WebKit can stop handing the page its frames.
    // The frame keeper hands them over after 1.5 s without one, and the receipts count both kinds.)
    if qa { settings.preferences.inactiveSchedulingPolicy = .none }
    for source in [PageBridge.script(shell: "ios"), PageBridge.touchScript]
      + (qa ? [StoreShot.frameKeeper] : [])
    {
      settings.userContentController.addUserScript(
        WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }
    settings.userContentController.add(WeakMessageHandler(self), name: PageBridge.channel)
    if let root = Bundle.main.url(forResource: "Game", withExtension: nil),
      FileManager.default.fileExists(atPath: root.appendingPathComponent("index.html").path)
    {
      settings.setURLSchemeHandler(BundledSite(root: root), forURLScheme: "fogcity-game")
      bundled = true
      revision = "bundled"
      if let data = try? Data(contentsOf: root.appendingPathComponent("release.json")),
        let version = try? JSONDecoder().decode([String: String].self, from: data),
        let stamped = version["revision"]
      {
        revision = stamped
      }
    }
    let device = UIDevice.current
    record(
      "Started \(device.systemName) \(device.systemVersion) · app \(appVersion) · game \(revision)"
        + (lightPicture ? " · lighter picture" : ""))

    web = WKWebView(frame: view.bounds, configuration: settings)
    web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    web.navigationDelegate = self
    web.uiDelegate = self
    web.allowsBackForwardNavigationGestures = false
    web.allowsLinkPreview = false
    web.isOpaque = false
    web.backgroundColor = .clear
    web.underPageBackgroundColor = .clear
    web.scrollView.backgroundColor = .clear
    // The page pads itself for the notch and the home indicator (viewport-fit=cover).
    web.scrollView.contentInsetAdjustmentBehavior = .never
    web.scrollView.bounces = false
    #if DEBUG
      web.isInspectable = true
    #endif
    view.addSubview(web)

    let center = NotificationCenter.default
    center.addObserver(
      self, selector: #selector(becameActive), name: UIApplication.didBecomeActiveNotification,
      object: nil)
    center.addObserver(
      self, selector: #selector(resignedActive), name: UIApplication.willResignActiveNotification,
      object: nil)
    center.addObserver(
      self, selector: #selector(enteredBackground),
      name: UIApplication.didEnterBackgroundNotification, object: nil)

    start()

    if smoke {
      let runner = GameCheck(web: web) { [weak self] in
        [
          "pageErrors": self?.pageErrors ?? [], "appVersion": self?.appVersion ?? "",
          "revision": self?.revision ?? "", "lightPicture": self?.lightPicture ?? false,
          "stops": self?.stops ?? 0,
        ]
      }
      check = runner
      runner.start()
    } else if !storeShots {
      activityTimer = Timer.scheduledTimer(withTimeInterval: 15, repeats: true) { [weak self] _ in
        MainActor.assumeIsolated { self?.checkActivity() }
      }
    }
  }

  /// Open the game. The bundled game first gets its network rules.
  private func start() {
    guard bundled, !canOpenGame else {
      canOpenGame = true
      openGame()
      return
    }
    // The bundled game reaches only the two Fog City game servers (multiplayer and leaderboard).
    // An automated run (the check, the App Store screenshots) reaches no server at all.
    let (ruleName, ruleList) =
      qa
      ? ("FogCityOfflineNetwork", offlineContentRules)
      : ("FogCityGameNetwork", onlineContentRules)
    WKContentRuleListStore.default().compileContentRuleList(
      forIdentifier: ruleName, encodedContentRuleList: ruleList
    ) { [weak self] rules, _ in
      guard let self else { return }
      guard let rules else {
        self.showRecovery("The bundled game could not start its network rules")
        return
      }
      self.web.configuration.userContentController.add(rules)
      self.canOpenGame = true
      self.openGame()
    }
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    if storeShots, let scene = view.window?.windowScene {
      setNeedsUpdateOfSupportedInterfaceOrientations()
      scene.requestGeometryUpdate(.iOS(interfaceOrientations: .landscape)) { error in
        print("FogCityShots: could not turn to landscape: " + error.localizedDescription)
      }
    }
  }

  // MARK: The address and the picture

  private func chooseLightPicture() -> Bool {
    // (QA: either picture on any device)
    if CommandLine.arguments.contains("--light-picture") { return true }
    if CommandLine.arguments.contains("--full-picture") { return false }
    // This build of the app ran out of memory on this device before.
    if UserDefaults.standard.string(forKey: Self.lightKey) == appVersion { return true }
    return Self.startsLight(memory: ProcessInfo.processInfo.physicalMemory)
  }

  @objc private func openGame() {
    guard canOpenGame else { return }
    recovery?.removeFromSuperview()
    recovery = nil
    opening.isHidden = false
    preparing.startAnimating()
    if storeShots {
      // The screenshot run opens each scene itself, then ends the app as the check does.
      guard shots == nil,
        let documents = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
      else { return }
      record("Taking the App Store screenshots of the " + (bundled ? "bundled game" : "online game"))
      shots = StoreShotRunner(
        web: web, base: bundled ? bundledGameSite : gameSite,
        folder: documents.appendingPathComponent("store-shots", isDirectory: true)
      ) { _ in exit(0) }
      shots?.start()
      return
    }
    record("Opening " + (bundled ? "bundled game" : "online game"))
    let address = gameAddress(bundled: bundled, lightPicture: lightPicture, qa: smoke)
    web.load(
      URLRequest(url: testOptions.isEmpty ? address : address.appending(queryItems: testOptions)))
  }

  // MARK: The launch record

  private func record(_ event: String) {
    events.append(clock.string(from: Date()) + "  " + event)
    events = Array(events.suffix(24))
    if !qa { UserDefaults.standard.set(events.joined(separator: "\n"), forKey: Self.eventsKey) }
  }

  private func openTrace() {
    let files = FileManager.default
    guard let folder = files.urls(for: .documentDirectory, in: .userDomainMask).first else { return }
    let now = folder.appendingPathComponent("trace.jsonl")
    let before = folder.appendingPathComponent("trace-before.jsonl")
    if files.fileExists(atPath: now.path) {
      try? files.removeItem(at: before)
      try? files.moveItem(at: now, to: before)
    }
    files.createFile(atPath: now.path, contents: nil)
    traceFile = try? FileHandle(forWritingTo: now)
  }

  /// Messages of the game page (PageBridge): its first picture is on the screen, or an uncaught error.
  /// The first few errors go into the launch record, once each.
  func userContentController(
    _ userContentController: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    guard message.webView === web, message.frameInfo.isMainFrame else { return }
    if PageBridge.painted(message.body) {
      finishOpening()
      return
    }
    if let line = PageBridge.trace(from: message.body) {
      traceFile?.write(Data((clock.string(from: Date()) + " " + line + "\n").utf8))
      return
    }
    guard let line = PageBridge.line(from: message.body), pageErrors.count < 8,
      !pageErrors.contains(line)
    else { return }
    pageErrors.append(line)
    record(line)
    check?.note(line)
  }

  // MARK: Active, away, awake

  @objc private func becameActive() {
    awayUntil = Date().addingTimeInterval(3)
    if !qa { web.setAllMediaPlaybackSuspended(false, completionHandler: nil) }
    if reloadWhenActive {
      reloadWhenActive = false
      openGame()
    }
  }

  @objc private func resignedActive() {
    stayAwake(false)
    web.setAllMediaPlaybackSuspended(true, completionHandler: nil)
  }

  @objc private func enteredBackground() { awayUntil = .distantFuture }

  /// Hold the display awake only while the player drives with a controller or watches a Ride along.
  /// Touches keep it awake by themselves.
  private func checkActivity() {
    guard UIApplication.shared.applicationState == .active, let url = web.url, isGameSite(url)
    else {
      stayAwake(false)
      return
    }
    web.evaluateJavaScript(PageBridge.activity) { [weak self] value, _ in
      guard let self else { return }
      let now = PageBridge.Activity(value)
      let padMoved = now.pad != self.lastPadInput
      self.lastPadInput = now.pad
      self.stayAwake(!now.hidden && (now.mode == "tour" || padMoved))
    }
  }

  private func stayAwake(_ on: Bool) {
    if UIApplication.shared.isIdleTimerDisabled != on {
      UIApplication.shared.isIdleTimerDisabled = on
    }
  }

  // MARK: Pages and links

  private var entryScheme: String { bundled ? "fogcity-game" : "https" }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async
    -> WKNavigationActionPolicy
  {
    guard canOpenGame, let url = action.request.url else { return .cancel }
    if action.targetFrame?.isMainFrame == false { return .allow }
    // A link of the game that asks for a new window (credits, sources) gets a sheet: see createWebViewWith.
    if isGameSite(url), url.scheme == entryScheme { return .allow }
    if action.navigationType == .linkActivated, opensOutside(url) {
      UIApplication.shared.open(url, options: [:], completionHandler: nil)
    }
    return .cancel
  }

  func webView(
    _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
    for action: WKNavigationAction, windowFeatures: WKWindowFeatures
  ) -> WKWebView? {
    guard let url = action.request.url else { return nil }
    guard isGameSite(url), url.scheme == entryScheme else {
      if opensOutside(url) {
        UIApplication.shared.open(url, options: [:], completionHandler: nil)
      }
      return nil
    }
    // The game keeps running under the sheet.
    let page = PageController(configuration: configuration)
    page.web.navigationDelegate = self
    page.web.uiDelegate = self
    let sheet = UINavigationController(rootViewController: page)
    sheet.modalPresentationStyle = .pageSheet
    var top: UIViewController = self
    while let next = top.presentedViewController { top = next }
    top.present(sheet, animated: true)
    return page.web
  }

  func webViewDidClose(_ webView: WKWebView) {
    if webView !== web { presentedViewController?.dismiss(animated: true) }
  }

  // MARK: Page dialogs

  // WebKit draws no dialog for a page: without these methods confirm() answers no, and alert() and
  // prompt() do nothing. The game asks confirm() before it clears the album or deletes the player's
  // leaderboard data.

  func webView(
    _ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo
  ) async {
    await ask(message, fallback: ()) { dialog, reply in
      dialog.addAction(UIAlertAction(title: "OK", style: .default) { _ in reply.give(()) })
    }
  }

  func webView(
    _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
    initiatedByFrame frame: WKFrameInfo
  ) async -> Bool {
    await ask(message, fallback: false) { dialog, reply in
      dialog.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in reply.give(false) })
      dialog.addAction(UIAlertAction(title: "OK", style: .default) { _ in reply.give(true) })
    }
  }

  func webView(
    _ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String,
    defaultText: String?, initiatedByFrame frame: WKFrameInfo
  ) async -> String? {
    await ask(prompt, fallback: nil as String?) { dialog, reply in
      dialog.addTextField { $0.text = defaultText }
      let field = dialog.textFields?.first
      dialog.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in reply.give(nil) })
      dialog.addAction(
        UIAlertAction(title: "OK", style: .default) { _ in reply.give(field?.text ?? "") })
    }
  }

  /// Shows a page dialog and waits for the player. `buttons` adds the buttons, and each button
  /// gives its answer to the reply. The answer is `fallback` at once in an automated run (the
  /// check, the App Store screenshots), so a check never waits, and also when the game cannot show
  /// a dialog now: another view is on screen, or the game is not in a window. A dialog that closes
  /// with no answer gives `fallback` too.
  private func ask<Answer: Sendable>(
    _ message: String, fallback: Answer,
    buttons: (UIAlertController, DialogReply<Answer>) -> Void
  ) async -> Answer {
    guard !qa, view.window != nil, presentedViewController == nil else { return fallback }
    return await withCheckedContinuation { (continuation: CheckedContinuation<Answer, Never>) in
      let reply = DialogReply(fallback: fallback) { continuation.resume(returning: $0) }
      // After this block only UIKit holds the dialog. When the dialog closes, UIKit releases it,
      // its buttons and the reply.
      let dialog = UIAlertController(title: nil, message: message, preferredStyle: .alert)
      buttons(dialog, reply)
      present(dialog, animated: true)
      // (UIKit did not show it: answer now.)
      if presentedViewController !== dialog { reply.give(fallback) }
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard webView === web else { return }
    record("Document loaded")
    // A hardware keyboard (an iPad keyboard, or a Mac running the app) reaches the page only through the
    // first responder: without this, W does nothing until the player first touches the screen.
    // No text field has focus, so no on-screen keyboard appears.
    _ = webView.becomeFirstResponder()
  }

  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    if webView === web { navigationFailed(error) }
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    if webView === web { navigationFailed(error) }
  }

  private func navigationFailed(_ error: Error) {
    let detail = error as NSError
    guard !(detail.domain == NSURLErrorDomain && detail.code == NSURLErrorCancelled) else { return }
    record("Navigation failed: \(detail.domain) \(detail.code)")
    showRecovery(bundled ? "The bundled game did not open" : "fogcity.fun did not open")
  }

  // MARK: When WebKit stops

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
    guard webView === web else {
      presentedViewController?.dismiss(animated: true)
      return
    }
    check?.note("WebKit content process terminated")
    if Date() < awayUntil {
      // iOS took the memory back while the app was away. Start the city again once the player is back.
      record("WebKit content process ended in the background")
      if UIApplication.shared.applicationState == .active { openGame() } else { reloadWhenActive = true }
      return
    }
    // One sentence and one button, at once: a game that starts again by itself and stops again looks broken.
    stops += 1
    record("WebKit content process terminated")
    if !lightPicture, !qa {
      // Most often the device had no memory left. "Try Again" uses the lighter picture, and so does this build from now on.
      lightPicture = true
      UserDefaults.standard.set(appVersion, forKey: Self.lightKey)
      record("Changed to the lighter picture")
    }
    showRecovery("The game stopped (\(stops))")
  }

  /// One sentence and one button. The reason goes into the launch record only.
  private func showRecovery(_ reason: String) {
    guard recovery == nil else { return }
    record("Could not load: " + reason)
    finishOpening()
    let pane = UIView(frame: view.bounds)
    pane.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    pane.backgroundColor = UIColor(named: "LaunchBackground") ?? .black
    let line = UILabel()
    line.text = "It looks like the game couldn’t load."
    line.font = .preferredFont(forTextStyle: .title2)
    line.textColor = .white
    line.textAlignment = .center
    line.numberOfLines = 0
    let again = UIButton(
      configuration: .filled(),
      primaryAction: UIAction(title: "Try Again") { [weak self] _ in self?.start() })
    again.accessibilityIdentifier = "try-again"
    let stack = UIStackView(arrangedSubviews: [line, again])
    stack.axis = .vertical
    stack.alignment = .center
    stack.spacing = 20
    stack.translatesAutoresizingMaskIntoConstraints = false
    pane.addSubview(stack)
    NSLayoutConstraint.activate([
      stack.centerXAnchor.constraint(equalTo: pane.centerXAnchor),
      stack.centerYAnchor.constraint(equalTo: pane.centerYAnchor),
      stack.widthAnchor.constraint(
        lessThanOrEqualTo: pane.safeAreaLayoutGuide.widthAnchor, multiplier: 0.85),
    ])
    view.addSubview(pane)
    recovery = pane
  }
}

/// A sheet for one of the game's own pages (credits, sources), with a Done button.
@MainActor
final class PageController: UIViewController {
  let web: WKWebView
  private var titleWatch: NSKeyValueObservation?

  init(configuration: WKWebViewConfiguration) {
    web = WKWebView(frame: .zero, configuration: configuration)
    super.init(nibName: nil, bundle: nil)
  }

  required init?(coder: NSCoder) { return nil }

  override func loadView() { view = web }

  override func viewDidLoad() {
    super.viewDidLoad()
    title = "Fog City"
    navigationItem.rightBarButtonItem = UIBarButtonItem(
      systemItem: .done,
      primaryAction: UIAction { [weak self] _ in self?.dismiss(animated: true) })
    titleWatch = web.observe(\.title, options: [.new]) { [weak self] web, _ in
      MainActor.assumeIsolated {
        if let title = web.title, !title.isEmpty { self?.title = title }
      }
    }
  }
}

/// WKUserContentController keeps its message handlers alive. This one holds the controller weakly,
/// so a closed window does not keep its game running.
@MainActor
private final class WeakMessageHandler: NSObject, WKScriptMessageHandler {
  weak var target: (any WKScriptMessageHandler)?
  init(_ target: any WKScriptMessageHandler) { self.target = target }
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage
  ) {
    target?.userContentController(controller, didReceive: message)
  }
}

/// The answer to one dialog of a game page. WebKit waits for exactly one answer: the first `give`
/// passes it on and a later one does nothing. A dialog that closes with no answer gives `fallback`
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
