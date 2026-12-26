import UIKit
import WebKit

/// Breaks the retain cycle between WKUserContentController and this controller.
private final class ScriptMessageProxy: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?

    init(_ target: WKScriptMessageHandler) {
        self.target = target
    }

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

final class PocketViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    private static let paper = UIColor.systemGroupedBackground
    private static let bridgeName = "dshPocket"

    private var webView: WKWebView!
    private var allowedRootURL: URL?
    private var pageReady = false
    private var pendingLink: String?

    override var preferredStatusBarStyle: UIStatusBarStyle {
        traitCollection.userInterfaceStyle == .dark ? .lightContent : .darkContent
    }

    override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
        super.traitCollectionDidChange(previousTraitCollection)
        setNeedsStatusBarAppearanceUpdate()
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Self.paper
        configureWebView()
        loadBundledShell()
    }

    // MARK: - WebView setup

    private func configureWebView() {
        let contentController = WKUserContentController()
        contentController.add(ScriptMessageProxy(self), name: Self.bridgeName)
        contentController.addUserScript(
            WKUserScript(
                source: bridgeScript(deviceName: deviceName()),
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
        )

        let configuration = WKWebViewConfiguration()
        configuration.userContentController = contentController
        configuration.websiteDataStore = .default()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
        configuration.allowsInlineMediaPlayback = true

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.isOpaque = false
        webView.backgroundColor = Self.paper
        webView.scrollView.backgroundColor = Self.paper
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.scrollView.bounces = false
        webView.allowsBackForwardNavigationGestures = false
        webView.allowsLinkPreview = false
        view.addSubview(webView)

        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: view.keyboardLayoutGuide.topAnchor),
        ])
        self.webView = webView
    }

    private func loadBundledShell() {
        let bundle = Bundle.main
        let indexURL = bundle.url(forResource: "index", withExtension: "html", subdirectory: "www")
            ?? bundle.url(forResource: "index", withExtension: "html")
        guard let indexURL = indexURL else {
            showMissingAssets()
            return
        }
        let root = indexURL.deletingLastPathComponent()
        allowedRootURL = root
        webView.loadFileURL(indexURL, allowingReadAccessTo: root)
    }

    private func showMissingAssets() {
        let html = """
        <!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width,initial-scale=1">
        <style>body{margin:0;padding:48px 28px;background:#f4f1e9;color:#17342d;font:16px/1.7 -apple-system,"PingFang SC",sans-serif}
        h1{font-size:26px;letter-spacing:-.03em}p{color:#4b625c}</style></head>
        <body><h1>DSH Pocket 界面资源缺失</h1>
        <p>这个安装包没有包含手机界面文件。请重新下载由 GitHub Actions 构建的无签名 IPA。</p></body></html>
        """
        pageReady = false
        webView.loadHTMLString(html, baseURL: nil)
    }

    private func deviceName() -> String {
        let device = UIDevice.current
        var name = device.name.trimmingCharacters(in: .whitespacesAndNewlines)
        if name.isEmpty || name == "iPhone" || name == "iPad" {
            name = device.localizedModel
        }
        name = name.replacingOccurrences(of: "[\\p{Cntrl}]", with: " ", options: .regularExpression)
        name = String(name.prefix(48)).trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? "iPhone" : name
    }

    private func bridgeScript(deviceName: String) -> String {
        let nameLiteral = jsonLiteral(deviceName)
        return """
        (function () {
          if (window.DSHPocket && window.DSHPocket.platform === 'ios') return;
          var callbacks = {};
          var sequence = 0;
          window.__dshPocketResolve = function (id, value) {
            var callback = callbacks[id];
            if (!callback) return;
            delete callbacks[id];
            try { callback(value); } catch (error) {}
          };
          function invoke(action, extra) {
            return new Promise(function (resolve) {
              var id = 'ios-' + (++sequence) + '-' + Date.now();
              callbacks[id] = resolve;
              var payload = extra || {};
              payload.action = action;
              payload.id = id;
              try {
                window.webkit.messageHandlers.dshPocket.postMessage(payload);
              } catch (error) {
                delete callbacks[id];
                resolve(action === 'readClipboard' ? '' : false);
              }
            });
          }
          window.DSHPocket = {
            platform: 'ios',
            getDeviceName: function () { return \(nameLiteral); },
            readClipboardText: function () {
              return invoke('readClipboard', {}).then(function (value) {
                return value == null ? '' : String(value);
              });
            },
            copyText: function (text) {
              return invoke('copyText', { text: String(text == null ? '' : text) });
            },
            scanPairCode: function () {
              return invoke('scanPairCode', {}).then(function (value) {
                return value ? String(value) : '';
              });
            },
            startVoiceInput: function () {
              return invoke('startVoiceInput', {}).then(function (value) {
                return value == null ? '' : String(value);
              });
            },
            shareFile: function (options) {
              options = options || {};
              return invoke('shareFile', {
                url: String(options.url == null ? '' : options.url),
                token: String(options.token == null ? '' : options.token),
                filename: String(options.filename == null ? '' : options.filename)
              });
            }
          };
        })();
        """
    }

    // MARK: - Native bridge

    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        guard message.name == Self.bridgeName,
              let body = message.body as? [String: Any],
              let action = body["action"] as? String,
              let requestId = body["id"] as? String,
              let webView = webView else { return }

        switch action {
        case "readClipboard":
            resolve(requestId, UIPasteboard.general.string ?? "", in: webView)
        case "copyText":
            let text = body["text"] as? String ?? ""
            UIPasteboard.general.string = text
            resolve(requestId, true, in: webView)
        case "scanPairCode":
            guard presentedViewController == nil else {
                resolve(requestId, "", in: webView)
                return
            }
            let scanner = QRScanViewController()
            scanner.modalPresentationStyle = .fullScreen
            scanner.onResult = { [weak self] value in
                guard let self = self else { return }
                self.resolve(requestId, value ?? "", in: webView)
            }
            present(scanner, animated: true)
        case "startVoiceInput":
            guard presentedViewController == nil else {
                resolve(requestId, "", in: webView)
                return
            }
            let voice = VoiceInputViewController()
            voice.modalPresentationStyle = .fullScreen
            voice.onResult = { [weak self] value in
                guard let self = self else { return }
                self.resolve(requestId, value ?? "", in: webView)
            }
            present(voice, animated: true)
        case "shareFile":
            let rawURL = body["url"] as? String ?? ""
            let token = body["token"] as? String ?? ""
            let filename = body["filename"] as? String ?? "file"
            guard let url = URL(string: rawURL),
                  let scheme = url.scheme?.lowercased(),
                  scheme == "http" || scheme == "https" else {
                resolve(requestId, false, in: webView)
                return
            }
            var request = URLRequest(url: url)
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
            request.cachePolicy = .reloadIgnoringLocalCacheData
            URLSession.shared.downloadTask(with: request) { [weak self] temporaryURL, response, error in
                DispatchQueue.main.async {
                    guard let self = self, let activeWebView = self.webView else { return }
                    guard error == nil,
                          let temporaryURL = temporaryURL,
                          let http = response as? HTTPURLResponse,
                          (200..<300).contains(http.statusCode) else {
                        self.resolve(requestId, false, in: activeWebView)
                        return
                    }
                    let safeName = (filename as NSString).lastPathComponent.trimmingCharacters(in: .whitespacesAndNewlines)
                    let destination = FileManager.default.temporaryDirectory.appendingPathComponent(safeName.isEmpty ? "DSH-Pocket-file" : safeName)
                    do {
                        try? FileManager.default.removeItem(at: destination)
                        try FileManager.default.moveItem(at: temporaryURL, to: destination)
                    } catch {
                        self.resolve(requestId, false, in: activeWebView)
                        return
                    }
                    let share = UIActivityViewController(activityItems: [destination], applicationActivities: nil)
                    if let popover = share.popoverPresentationController {
                        popover.sourceView = self.view
                        popover.sourceRect = CGRect(x: self.view.bounds.midX, y: self.view.bounds.midY, width: 1, height: 1)
                        popover.permittedArrowDirections = []
                    }
                    self.present(share, animated: true) {
                        self.resolve(requestId, true, in: activeWebView)
                    }
                }
            }.resume()
        default:
            resolve(requestId, NSNull(), in: webView)
        }
    }

    private func resolve(_ requestId: String, _ value: Any, in webView: WKWebView) {
        let js = "window.__dshPocketResolve && window.__dshPocketResolve(\(jsonLiteral(requestId)),\(jsonLiteral(value)))"
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    private func jsonLiteral(_ value: Any) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: [value], options: []),
              let array = String(data: data, encoding: .utf8),
              array.count >= 2 else {
            return "null"
        }
        return String(array.dropFirst().dropLast())
    }

    // MARK: - Deep links

    func handleDeepLink(_ url: URL) {
        guard url.scheme?.lowercased() == "dshpocket" else { return }
        deliver(url.absoluteString)
    }

    private func deliver(_ link: String) {
        guard let webView = webView, pageReady else {
            pendingLink = link
            return
        }
        pendingLink = nil
        let js = "window.__dshPocketDeliverPairLink && window.__dshPocketDeliverPairLink(\(jsonLiteral(link)))"
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    // MARK: - Navigation

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }

        if url.isFileURL {
            if let root = allowedRootURL {
                let rootPath = root.resolvingSymlinksInPath().standardizedFileURL.path
                let targetPath = url.resolvingSymlinksInPath().standardizedFileURL.path
                if targetPath == rootPath || targetPath.hasPrefix(rootPath + "/") {
                    decisionHandler(.allow)
                    return
                }
            }
            decisionHandler(.cancel)
            return
        }

        let scheme = url.scheme?.lowercased() ?? ""
        if scheme == "dshpocket" {
            handleDeepLink(url)
            decisionHandler(.cancel)
            return
        }
        if ["http", "https", "mailto", "tel"].contains(scheme) {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
            decisionHandler(.cancel)
            return
        }
        decisionHandler(.cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        guard let url = webView.url, url.isFileURL else { return }
        pageReady = true
        if let link = pendingLink {
            deliver(link)
        }
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        pageReady = false
        showMissingAssets()
    }

    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url,
           let scheme = url.scheme?.lowercased(),
           ["http", "https", "mailto", "tel"].contains(scheme) {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
        }
        return nil
    }

    // MARK: - JavaScript dialogs

    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "好", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "确定", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { field in
            field.text = defaultText
            field.autocapitalizationType = .none
            field.autocorrectionType = .no
        }
        alert.addAction(UIAlertAction(title: "取消", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "导入", style: .default) { _ in
            completionHandler(alert.textFields?.first?.text ?? "")
        })
        present(alert, animated: true)
    }
}
