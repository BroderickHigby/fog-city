import UIKit

/// Fog City for iPhone and iPad: the full game from fogcity.fun in one full-screen WebKit view.
@main
final class GameApp: UIResponder, UIApplicationDelegate {
  func application(
    _ application: UIApplication, configurationForConnecting session: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    let config = UISceneConfiguration(name: "Game", sessionRole: session.role)
    config.delegateClass = GameScene.self
    return config
  }
}

final class GameScene: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?
  func scene(
    _ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions
  ) {
    guard let scene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: scene)
    window.backgroundColor = UIColor(named: "LaunchBackground") ?? .black
    // Unit tests run inside this app. They need no game page, and tests use no network.
    let hostsTests = ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil
    window.rootViewController = hostsTests ? UIViewController() : GameController()
    self.window = window
    window.makeKeyAndVisible()
  }
}
