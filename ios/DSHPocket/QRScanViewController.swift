import AVFoundation
import UIKit

/// Full-screen QR scanner used only for the pairing QR shown by the desktop
/// pairing centre. It returns the raw decoded text to the web layer, which
/// validates it with the same parser as pasted pairing links.
final class QRScanViewController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
    var onResult: ((String?) -> Void)?

    private let session = AVCaptureSession()
    private let sessionQueue = DispatchQueue(label: "cn.dsh.pocket.qr-session")
    private var previewLayer: AVCaptureVideoPreviewLayer?
    private var configured = false
    private var finished = false
    private let titleLabel = UILabel()
    private let hintLabel = UILabel()
    private let frameView = UIView()
    private let cancelButton = UIButton(type: .system)

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        buildOverlay()
        requestCamera()
    }

    override func viewDidLayoutSubviews() {
        super.viewDidLayoutSubviews()
        previewLayer?.frame = view.bounds
    }

    private func buildOverlay() {
        titleLabel.translatesAutoresizingMaskIntoConstraints = false
        titleLabel.text = "扫描配对码"
        titleLabel.textColor = .white
        titleLabel.font = .systemFont(ofSize: 22, weight: .bold)
        titleLabel.textAlignment = .center
        view.addSubview(titleLabel)

        cancelButton.translatesAutoresizingMaskIntoConstraints = false
        cancelButton.setTitle("取消", for: .normal)
        cancelButton.setTitleColor(.white, for: .normal)
        cancelButton.titleLabel?.font = .systemFont(ofSize: 16, weight: .semibold)
        cancelButton.backgroundColor = UIColor(white: 0, alpha: 0.45)
        cancelButton.layer.cornerRadius = 22
        cancelButton.contentEdgeInsets = UIEdgeInsets(top: 0, left: 16, bottom: 0, right: 16)
        cancelButton.addTarget(self, action: #selector(cancelTapped), for: .touchUpInside)
        view.addSubview(cancelButton)

        frameView.translatesAutoresizingMaskIntoConstraints = false
        frameView.isUserInteractionEnabled = false
        frameView.backgroundColor = .clear
        frameView.layer.borderWidth = 2
        frameView.layer.borderColor = UIColor.white.withAlphaComponent(0.92).cgColor
        frameView.layer.cornerRadius = 22
        view.addSubview(frameView)

        hintLabel.translatesAutoresizingMaskIntoConstraints = false
        hintLabel.text = "对准电脑配对中心上的二维码\n识别后会自动填写地址和配对码"
        hintLabel.textColor = UIColor.white.withAlphaComponent(0.9)
        hintLabel.font = .systemFont(ofSize: 15, weight: .medium)
        hintLabel.numberOfLines = 0
        hintLabel.textAlignment = .center
        view.addSubview(hintLabel)

        NSLayoutConstraint.activate([
            titleLabel.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 12),
            titleLabel.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 72),
            titleLabel.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -72),

            cancelButton.centerYAnchor.constraint(equalTo: titleLabel.centerYAnchor),
            cancelButton.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -16),
            cancelButton.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
            cancelButton.widthAnchor.constraint(greaterThanOrEqualToConstant: 64),

            frameView.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            frameView.centerYAnchor.constraint(equalTo: view.centerYAnchor, constant: -36),
            frameView.widthAnchor.constraint(equalToConstant: 260),
            frameView.heightAnchor.constraint(equalToConstant: 260),

            hintLabel.topAnchor.constraint(equalTo: frameView.bottomAnchor, constant: 22),
            hintLabel.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
            hintLabel.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24),
        ])
    }

    @objc private func cancelTapped() {
        finish(nil)
    }

    private func requestCamera() {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized:
            configureSession()
        case .notDetermined:
            AVCaptureDevice.requestAccess(for: .video) { [weak self] granted in
                DispatchQueue.main.async {
                    guard let self = self else { return }
                    if granted { self.configureSession() }
                    else { self.showCameraUnavailable("需要相机权限才能扫码，请到系统设置中允许 DSH Pocket 使用相机。") }
                }
            }
        default:
            showCameraUnavailable("相机权限已关闭，请到系统设置中允许 DSH Pocket 使用相机。")
        }
    }

    private func configureSession() {
        guard !configured, !finished else { return }
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back)
                ?? AVCaptureDevice.default(for: .video) else {
            showCameraUnavailable("这台设备没有可用的后置相机。")
            return
        }
        do {
            let input = try AVCaptureDeviceInput(device: device)
            let output = AVCaptureMetadataOutput()
            session.beginConfiguration()
            session.sessionPreset = .high
            guard session.canAddInput(input), session.canAddOutput(output) else {
                session.commitConfiguration()
                showCameraUnavailable("相机暂时无法启动，请稍后重试。")
                return
            }
            session.addInput(input)
            session.addOutput(output)
            output.setMetadataObjectsDelegate(self, queue: .main)
            guard output.availableMetadataObjectTypes.contains(.qr) else {
                session.commitConfiguration()
                showCameraUnavailable("这台设备不支持二维码扫描。")
                return
            }
            output.metadataObjectTypes = [.qr]
            session.commitConfiguration()

            let preview = AVCaptureVideoPreviewLayer(session: session)
            preview.videoGravity = .resizeAspectFill
            preview.frame = view.bounds
            view.layer.insertSublayer(preview, at: 0)
            previewLayer = preview
            configured = true
            sessionQueue.async { [weak self] in
                guard let self = self, !self.finished else { return }
                self.session.startRunning()
            }
        } catch {
            showCameraUnavailable("无法打开相机，请检查相机是否被其它应用占用。")
        }
    }

    private func showCameraUnavailable(_ message: String) {
        guard !finished else { return }
        hintLabel.text = message
        hintLabel.numberOfLines = 0
        frameView.isHidden = true
    }

    func metadataOutput(
        _ output: AVCaptureMetadataOutput,
        didOutput metadataObjects: [AVMetadataObject],
        from connection: AVCaptureConnection
    ) {
        guard !finished else { return }
        for object in metadataObjects {
            guard let code = object as? AVMetadataMachineReadableCodeObject,
                  code.type == .qr,
                  let value = code.stringValue,
                  !value.isEmpty else { continue }
            finish(value)
            return
        }
    }

    private func finish(_ value: String?) {
        guard !finished else { return }
        finished = true
        if session.isRunning {
            sessionQueue.async { [weak self] in self?.session.stopRunning() }
        }
        let completion = { [weak self] in
            guard let self = self else { return }
            let callback = self.onResult
            self.onResult = nil
            callback?(value)
        }
        if presentingViewController != nil {
            dismiss(animated: true, completion: completion)
        } else {
            completion()
        }
    }
}
