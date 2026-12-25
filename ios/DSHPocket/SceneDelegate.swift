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
        window.backgroundColor = .systemGroupedBackground
        window.tintColor = UIColor { traits in
            traits.userInterfaceStyle == .dark
                ? UIColor(red: 73.0 / 255.0, green: 211.0 / 255.0, blue: 184.0 / 255.0, alpha: 1.0)
                : UIColor(red: 8.0 / 255.0, green: 122.0 / 255.0, blue: 101.0 / 255.0, alpha: 1.0)
        }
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
