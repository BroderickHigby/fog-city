import UIKit

@main
final class FogCityApp: UIResponder, UIApplicationDelegate {
  func application(
    _ application: UIApplication, configurationForConnecting session: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    let config = UISceneConfiguration(name: "Marina", sessionRole: session.role)
    config.delegateClass = MarinaScene.self
    return config
  }
}

final class MarinaScene: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  func scene(
    _ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions
  ) {
    guard let scene = scene as? UIWindowScene else { return }
    #if targetEnvironment(macCatalyst)
      scene.title = "Fog City Marina"
      scene.sizeRestrictions?.minimumSize = CGSize(width: 720, height: 460)
    #endif
    let window = UIWindow(windowScene: scene)
    #if targetEnvironment(macCatalyst)
      window.rootViewController = MarinaController()
    #else
      window.rootViewController = GameViewportController()
    #endif
    self.window = window
    window.makeKeyAndVisible()
  }
}

#if !targetEnvironment(macCatalyst)
  /// A tall iPad window can be narrower than a landscape-only scene. Keep the
  /// camera, HUD and both touch targets together in one centered game view.
  private final class GameViewportController: UIViewController {
    private let game = MarinaController()

    override var childForStatusBarHidden: UIViewController? { game }

    override func viewDidLoad() {
      super.viewDidLoad()
      view.backgroundColor = .black
      addChild(game)
      game.view.accessibilityIdentifier = "marina-playfield"
      view.addSubview(game.view)
      game.didMove(toParent: self)
    }

    override func viewDidLayoutSubviews() {
      super.viewDidLayoutSubviews()
      let bounds = view.bounds
      let height = min(bounds.height, bounds.width * 0.75)
      game.view.frame = CGRect(
        x: bounds.minX, y: bounds.midY - height / 2, width: bounds.width, height: height)
    }
  }
#endif
