import UIKit

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var pocketController: PocketViewController?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        guard let windowScene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: windowScene)
        let controller = PocketViewController()
        pocketController = controller
        window.rootViewController = controller
        window.backgroundColor = UIColor(red: 244.0 / 255.0, green: 241.0 / 255.0, blue: 233.0 / 255.0, alpha: 1.0)
        window.tintColor = UIColor(red: 30.0 / 255.0, green: 122.0 / 255.0, blue: 104.0 / 255.0, alpha: 1.0)
        window.overrideUserInterfaceStyle = .light
        self.window = window
        window.makeKeyAndVisible()

        if let url = connectionOptions.urlContexts.first?.url {
            controller.handleDeepLink(url)
        }
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        if let url = URLContexts.first?.url {
            pocketController?.handleDeepLink(url)
        }
    }
}
