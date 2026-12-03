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
    window.rootViewController = MarinaController()
    self.window = window
    window.makeKeyAndVisible()
  }
}
