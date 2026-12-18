import RealityKit
import UIKit
import simd

#if targetEnvironment(macCatalyst)
struct MarinaKeyboardInput {
  private var held = Set<UIKeyboardHIDUsage>()
  private static let driveKeys: Set<UIKeyboardHIDUsage> = [
    .keyboardW, .keyboardUpArrow, .keyboardS, .keyboardDownArrow,
    .keyboardA, .keyboardLeftArrow, .keyboardD, .keyboardRightArrow,
  ]

  mutating func apply(_ key: UIKeyboardHIDUsage, modifiers: UIKeyModifierFlags, down: Bool) -> Bool {
    guard Self.driveKeys.contains(key) else { return false }
    if down {
      guard modifiers.intersection([.command, .control, .alternate]).isEmpty else { return false }
      held.insert(key)
      return true
    }
    return held.remove(key) != nil
  }

  var throttle: Float {
    axis(positive: [.keyboardW, .keyboardUpArrow], negative: [.keyboardS, .keyboardDownArrow])
  }
  var steering: Float {
    axis(positive: [.keyboardD, .keyboardRightArrow], negative: [.keyboardA, .keyboardLeftArrow])
  }
  private func axis(positive: Set<UIKeyboardHIDUsage>, negative: Set<UIKeyboardHIDUsage>) -> Float {
    let forward: Float = held.isDisjoint(with: positive) ? 0 : 1
    let backward: Float = held.isDisjoint(with: negative) ? 0 : 1
    return forward - backward
  }
}
#endif

@MainActor
final class MarinaController: UIViewController {
  private let render = ARView(
    frame: .zero, cameraMode: .nonAR, automaticallyConfigureSession: false)
  private let world = AnchorEntity(world: .zero), camera = PerspectiveCamera(), marker = Entity()
  private let left = Thumbstick(.steering), right = Thumbstick(.drive)
  private let place = UILabel(), trip = UILabel(), speed = UILabel(), loading = UILabel()
  private let restart = UIButton(type: .system)
  #if targetEnvironment(macCatalyst)
    private let keyboardGuide = UILabel()
    private var keyboard = MarinaKeyboardInput()
    override var canBecomeFirstResponder: Bool { true }

    override func viewDidAppear(_ animated: Bool) {
      super.viewDidAppear(animated)
      becomeFirstResponder()
    }

    private func handleKeys(_ presses: Set<UIPress>, isDown: Bool) -> Set<UIPress> {
      let handled = presses.filter { press in
        guard let key = press.key else { return false }
        return keyboard.apply(key.keyCode, modifiers: key.modifierFlags, down: isDown)
      }
      drive?.throttle = keyboard.throttle
      drive?.steering = keyboard.steering
      return presses.subtracting(handled)
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
      let rest = handleKeys(presses, isDown: true)
      if !rest.isEmpty { super.pressesBegan(rest, with: event) }
    }
    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
      let rest = handleKeys(presses, isDown: false)
      if !rest.isEmpty { super.pressesEnded(rest, with: event) }
    }
    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
      let rest = handleKeys(presses, isDown: false)
      if !rest.isEmpty { super.pressesCancelled(rest, with: event) }
    }
  #endif
  private var taxi: Entity?
  private var drive: MarinaDrive?
  private var timer: CADisplayLink?
  private var previous: CFTimeInterval = 0
  private var accumulator: Double = 0
  private var cameraPosition: SIMD3<Float>?
  private var statusText = ""
  private let gold = UIColor(red: 0.98, green: 0.77, blue: 0.38, alpha: 1)
  override var prefersStatusBarHidden: Bool { true }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .black
    render.frame = view.bounds
    render.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    view.addSubview(render)
    render.environment.background = .color(.init(red: 0.57, green: 0.75, blue: 0.87, alpha: 1))
    render.renderOptions.insert(.disableMotionBlur)
    render.scene.addAnchor(world)
    camera.camera.fieldOfViewInDegrees = 63
    camera.camera.near = 0.12
    camera.camera.far = 14000
    world.addChild(camera)
    let sun = DirectionalLight()
    sun.light.intensity = 4700
    sun.light.color = UIColor(red: 1, green: 0.92, blue: 0.80, alpha: 1)
    sun.look(at: [0, 0, 0], from: [-60, 110, 45], relativeTo: world)
    var shadow = DirectionalLightComponent.Shadow()
    shadow.shadowProjection = .automatic(maximumDistance: 75)
    shadow.depthBias = 1.5
    sun.shadow = shadow
    world.addChild(sun)
    installHUD()
    left.onChange = { [weak self] value in self?.drive?.steering = value }
    right.onChange = { [weak self] value in self?.drive?.throttle = value }
    NotificationCenter.default.addObserver(
      self, selector: #selector(pause), name: UIApplication.willResignActiveNotification,
      object: nil)
    NotificationCenter.default.addObserver(
      self, selector: #selector(resume), name: UIApplication.didBecomeActiveNotification,
      object: nil)
    Task { await loadCity() }
  }

  private func url(_ name: String, _ ext: String) throws -> URL {
    guard let url = Bundle.main.url(forResource: name, withExtension: ext) else {
      throw CocoaError(.fileNoSuchFile)
    }
    return url
  }
  private func loadCity() async {
    do {
      let route = try JSONDecoder().decode(
        MarinaRoute.self, from: Data(contentsOf: url("Route", "json")))
      let area = try await Entity(contentsOf: url("Marina", "usdz"))
      let cab = try await Entity(contentsOf: url("Cab", "usdz"))
      let bridge = try await Entity(contentsOf: url("GoldenGate", "usdz"))
      if let skyImage = UIImage(contentsOfFile: try url("MarinaSky", "png").path)?.cgImage {
        let sky = try await EnvironmentResource(
          equirectangular: skyImage, withName: "Marina clear sky")
        render.environment.background = .skybox(sky)
      }
      world.addChild(area)
      world.addChild(cab)
      world.addChild(bridge)
      bridge.position = SIMD3(route.bridge[0], route.bridge[1], route.bridge[2])
      bridge.orientation = simd_quatf(angle: -route.bridge[3] * .pi / 180, axis: [0, 1, 0])
      taxi = cab
      drive = MarinaDrive(route)
      let halo = ModelEntity(
        mesh: .generateCylinder(height: 0.035, radius: 2.4),
        materials: [UnlitMaterial(color: gold.withAlphaComponent(0.65))])
      halo.position.y = 0.09
      let flag = ModelEntity(
        mesh: .generateBox(size: [0.9, 0.65, 0.08], cornerRadius: 0.06),
        materials: [UnlitMaterial(color: gold)])
      flag.position = [0, 2.7, 0]
      let post = ModelEntity(
        mesh: .generateCylinder(height: 2.6, radius: 0.035),
        materials: [SimpleMaterial(color: .white, roughness: 0.6, isMetallic: false)])
      post.position.y = 1.3
      marker.addChild(halo)
      marker.addChild(flag)
      marker.addChild(post)
      world.addChild(marker)
      loading.isHidden = true
      for v in [restart as UIView, place, trip, speed] { v.isHidden = false }
      #if targetEnvironment(macCatalyst)
        keyboardGuide.isHidden = false
        becomeFirstResponder()
      #else
        left.isHidden = false
        right.isHidden = false
      #endif
      updateFrame(delta: 0)
      resume()
    } catch {
      loading.text = "Fog City couldn’t open the Marina.\n\(error.localizedDescription)"
    }
  }

  private func badge(_ label: UILabel, font: UIFont) {
    label.font = font
    label.textAlignment = .center
    label.textColor = .white
    label.backgroundColor = UIColor(red: 0.035, green: 0.08, blue: 0.11, alpha: 0.85)
    label.layer.cornerRadius = 10
    label.clipsToBounds = true
  }
  private func installHUD() {
    badge(place, font: .systemFont(ofSize: 17, weight: .semibold))
    place.text = "Marina Boulevard"
    badge(trip, font: .monospacedDigitSystemFont(ofSize: 14, weight: .medium))
    trip.textColor = gold
    trip.accessibilityIdentifier = "fare-status"
    badge(speed, font: .monospacedDigitSystemFont(ofSize: 17, weight: .bold))
    speed.accessibilityIdentifier = "speedometer"
    loading.numberOfLines = 0
    loading.textAlignment = .center
    loading.textColor = .white
    loading.font = .systemFont(ofSize: 26, weight: .semibold)
    loading.text = "Loading Fog City…"
    loading.backgroundColor = view.backgroundColor
    var config = UIButton.Configuration.filled()
    config.baseBackgroundColor = UIColor(red: 0.035, green: 0.08, blue: 0.11, alpha: 0.85)
    config.baseForegroundColor = gold
    config.image = UIImage(systemName: "arrow.counterclockwise")
    config.cornerStyle = .capsule
    restart.configuration = config
    restart.accessibilityLabel = "Restart cab"
    #if DEBUG && !targetEnvironment(macCatalyst)
      // XCUI reports device orientation only. Read the game window's live
      // orientation through an existing accessible control during this test.
      if ProcessInfo.processInfo.arguments.contains("-test-scene-orientation") {
        restart.accessibilityValueBlock = { [weak self] in
          switch self?.view.window?.windowScene?.effectiveGeometry.interfaceOrientation {
          case .landscapeLeft: return "landscape-left"
          case .landscapeRight: return "landscape-right"
          default: return nil
          }
        }
      }
    #endif
    restart.addTarget(self, action: #selector(restartCab), for: .touchUpInside)
    let controls: [UIView] = [place, trip, speed, left, right, restart, loading]
    for v in controls {
      view.addSubview(v)
      v.translatesAutoresizingMaskIntoConstraints = false
      v.isHidden = v !== loading
    }
    let safe = view.safeAreaLayoutGuide
    #if targetEnvironment(macCatalyst)
      badge(keyboardGuide, font: .systemFont(ofSize: 13, weight: .medium))
      keyboardGuide.text = "W / ↑  Gas     S / ↓  Brake & reverse     A D / ← →  Steer"
      keyboardGuide.accessibilityIdentifier = "keyboard-guide"
      keyboardGuide.translatesAutoresizingMaskIntoConstraints = false
      keyboardGuide.isHidden = true
      view.addSubview(keyboardGuide)
      NSLayoutConstraint.activate([
        keyboardGuide.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 14),
        keyboardGuide.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -14),
        keyboardGuide.heightAnchor.constraint(equalToConstant: 32),
        keyboardGuide.widthAnchor.constraint(equalToConstant: 358),
      ])
    #endif
    #if targetEnvironment(macCatalyst)
      let speedPosition = speed.trailingAnchor.constraint(
        equalTo: safe.trailingAnchor, constant: -14)
    #else
      let speedPosition = speed.centerXAnchor.constraint(equalTo: safe.centerXAnchor)
    #endif
    let size = left.widthAnchor.constraint(equalTo: safe.widthAnchor, multiplier: 0.225)
    size.priority = .defaultHigh
    NSLayoutConstraint.activate([
      place.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 14),
      place.topAnchor.constraint(equalTo: safe.topAnchor, constant: 9),
      place.widthAnchor.constraint(equalToConstant: 158),
      place.heightAnchor.constraint(equalToConstant: 36),
      trip.leadingAnchor.constraint(equalTo: place.leadingAnchor),
      trip.topAnchor.constraint(equalTo: place.bottomAnchor, constant: 5),
      trip.widthAnchor.constraint(equalToConstant: 158),
      trip.heightAnchor.constraint(equalToConstant: 32),
      restart.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -14),
      restart.topAnchor.constraint(equalTo: place.topAnchor),
      restart.widthAnchor.constraint(equalToConstant: 46),
      restart.heightAnchor.constraint(equalToConstant: 46),
      left.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 16),
      left.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -12),
      left.heightAnchor.constraint(equalTo: left.widthAnchor),
      left.widthAnchor.constraint(greaterThanOrEqualToConstant: 76),
      left.widthAnchor.constraint(lessThanOrEqualToConstant: 112), size,
      right.widthAnchor.constraint(equalTo: left.widthAnchor),
      right.heightAnchor.constraint(equalTo: left.heightAnchor),
      right.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -16),
      right.bottomAnchor.constraint(equalTo: left.bottomAnchor),
      speedPosition,
      speed.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -15),
      speed.widthAnchor.constraint(equalToConstant: 105),
      speed.heightAnchor.constraint(equalToConstant: 36),
      loading.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      loading.centerYAnchor.constraint(equalTo: view.centerYAnchor),
      loading.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -40),
    ])
  }

  @objc private func restartCab() {
    drive?.resetCar()
    cameraPosition = nil
    #if targetEnvironment(macCatalyst)
      keyboard = MarinaKeyboardInput()
      becomeFirstResponder()
    #endif
    left.reset()
    right.reset()
    updateFrame(delta: 0)
  }
  @objc private func pause() {
    #if targetEnvironment(macCatalyst)
      keyboard = MarinaKeyboardInput()
    #endif
    left.reset()
    right.reset()
    timer?.invalidate()
    timer = nil
    previous = 0
    accumulator = 0
  }
  @objc private func resume() {
    guard drive != nil, timer == nil else { return }
    previous = 0
    let link = CADisplayLink(target: self, selector: #selector(frame(_:)))
    link.preferredFrameRateRange = .init(minimum: 30, maximum: 60, preferred: 60)
    link.add(to: .main, forMode: .common)
    timer = link
  }
  @objc private func frame(_ link: CADisplayLink) {
    let delta = previous == 0 ? 1.0 / 60 : min(0.1, max(0, link.timestamp - previous))
    previous = link.timestamp
    accumulator += delta
    while accumulator >= 1.0 / 120 {
      drive?.step(1.0 / 120)
      accumulator -= 1.0 / 120
    }
    updateFrame(delta: Float(delta))
  }
  private func updateFrame(delta: Float) {
    guard let d = drive, let taxi = taxi else { return }
    let ground = d.route.location(d.x).y
    let base = SIMD3<Float>(d.x, ground + 0.03, d.z)
    let forward = SIMD3<Float>(sin(d.heading), 0, -cos(d.heading))
    taxi.position = base
    taxi.orientation = simd_quatf(angle: -d.heading, axis: [0, 1, 0])
    let portrait = view.bounds.height > view.bounds.width
    let back: Float = portrait ? 7.5 : 8.8
    let up: Float = portrait ? 3.75 : 3.55
    let position = base - forward * back + SIMD3(0, up, 0)
    if let old = cameraPosition, delta > 0 {
      cameraPosition = old + (position - old) * (1 - expf(-9 * delta))
    } else {
      cameraPosition = position
    }
    camera.look(
      at: base + forward * 5.0 + SIMD3(0, 1.28, 0), from: cameraPosition ?? position,
      relativeTo: world)
    marker.position = [d.targetX, d.route.location(d.targetX).y + 0.03, d.targetZ]
    let destination =
      (d.passenger ? "Drop off" : "Pick up") + " · " + String(Int(d.distance.rounded())) + " m"
    if statusText != destination {
      trip.text = destination
      statusText = destination
    }
    let reading = "\(d.mph) MPH · \(d.gear)"
    if speed.text != reading {
      speed.text = reading
      speed.accessibilityValue = reading
    }
    let degrees = (Int((d.heading * 180 / .pi).rounded()) % 360 + 360) % 360
    let completed = "Heading \(degrees) degrees. Completed fares: \(d.rides)"
    if place.accessibilityValue != completed { place.accessibilityValue = completed }
  }
}
