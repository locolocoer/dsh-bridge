import AVFoundation
import Speech
import UIKit

/// Native speech-to-text sheet. The recognized text is returned to the web
/// layer as a string so the user can review and edit it before sending.
final class VoiceInputViewController: UIViewController {
    var onResult: ((String?) -> Void)?

    private let engine = AVAudioEngine()
    private var recognizer: SFSpeechRecognizer?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var transcript = ""
    private var finished = false
    private var hasTap = false

    private let titleLabel = UILabel()
    private let hintLabel = UILabel()
    private let transcriptView = UITextView()
    private let statusLabel = UILabel()
    private let cancelButton = UIButton(type: .system)
    private let doneButton = UIButton(type: .system)

    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        buildUI()
        statusLabel.text = "正在准备语音输入…"
        requestPermissions()
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        if !finished {
            finished = true
            stopAudio()
            let callback = onResult
            onResult = nil
            callback?(nil)
        }
    }

    private func buildUI() {
        titleLabel.translatesAutoresizingMaskIntoConstraints = false
        titleLabel.text = "语音输入"
        titleLabel.font = .systemFont(ofSize: 22, weight: .bold)
        titleLabel.textColor = .label
        titleLabel.textAlignment = .center
        view.addSubview(titleLabel)

        hintLabel.translatesAutoresizingMaskIntoConstraints = false
        hintLabel.text = "直接说话，识别完成后会填入输入框；你可以继续编辑再发送。"
        hintLabel.font = .systemFont(ofSize: 15, weight: .regular)
        hintLabel.textColor = .secondaryLabel
        hintLabel.numberOfLines = 0
        hintLabel.textAlignment = .center
        view.addSubview(hintLabel)

        transcriptView.translatesAutoresizingMaskIntoConstraints = false
        transcriptView.isEditable = false
        transcriptView.isSelectable = true
        transcriptView.backgroundColor = .secondarySystemBackground
        transcriptView.layer.cornerRadius = 18
        transcriptView.layer.masksToBounds = true
        transcriptView.textContainerInset = UIEdgeInsets(top: 18, left: 14, bottom: 18, right: 14)
        transcriptView.font = .systemFont(ofSize: 20, weight: .medium)
        transcriptView.textColor = .label
        transcriptView.text = "请开始说话…"
        view.addSubview(transcriptView)

        statusLabel.translatesAutoresizingMaskIntoConstraints = false
        statusLabel.font = .systemFont(ofSize: 14, weight: .medium)
        statusLabel.textColor = .secondaryLabel
        statusLabel.numberOfLines = 0
        statusLabel.textAlignment = .center
        view.addSubview(statusLabel)

        cancelButton.translatesAutoresizingMaskIntoConstraints = false
        cancelButton.setTitle("取消", for: .normal)
        cancelButton.titleLabel?.font = .systemFont(ofSize: 17, weight: .semibold)
        cancelButton.backgroundColor = .secondarySystemBackground
        cancelButton.setTitleColor(.label, for: .normal)
        cancelButton.layer.cornerRadius = 14
        cancelButton.addTarget(self, action: #selector(cancelTapped), for: .touchUpInside)
        view.addSubview(cancelButton)

        doneButton.translatesAutoresizingMaskIntoConstraints = false
        doneButton.setTitle("完成", for: .normal)
        doneButton.titleLabel?.font = .systemFont(ofSize: 17, weight: .semibold)
        doneButton.backgroundColor = .systemBlue
        doneButton.setTitleColor(.white, for: .normal)
        doneButton.layer.cornerRadius = 14
        doneButton.addTarget(self, action: #selector(doneTapped), for: .touchUpInside)
        view.addSubview(doneButton)

        NSLayoutConstraint.activate([
            titleLabel.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor, constant: 20),
            titleLabel.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
            titleLabel.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24),

            hintLabel.topAnchor.constraint(equalTo: titleLabel.bottomAnchor, constant: 12),
            hintLabel.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
            hintLabel.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24),

            transcriptView.topAnchor.constraint(equalTo: hintLabel.bottomAnchor, constant: 24),
            transcriptView.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20),
            transcriptView.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -20),
            transcriptView.heightAnchor.constraint(greaterThanOrEqualToConstant: 180),

            statusLabel.topAnchor.constraint(equalTo: transcriptView.bottomAnchor, constant: 16),
            statusLabel.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 24),
            statusLabel.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -24),

            cancelButton.topAnchor.constraint(greaterThanOrEqualTo: statusLabel.bottomAnchor, constant: 20),
            cancelButton.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20),
            cancelButton.heightAnchor.constraint(equalToConstant: 50),
            cancelButton.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor, constant: -16),

            doneButton.leadingAnchor.constraint(equalTo: cancelButton.trailingAnchor, constant: 12),
            doneButton.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -20),
            doneButton.widthAnchor.constraint(equalTo: cancelButton.widthAnchor),
            doneButton.heightAnchor.constraint(equalToConstant: 50),
            doneButton.centerYAnchor.constraint(equalTo: cancelButton.centerYAnchor),
        ])
    }

    private func requestPermissions() {
        SFSpeechRecognizer.requestAuthorization { [weak self] status in
            DispatchQueue.main.async {
                guard let self = self, !self.finished else { return }
                guard status == .authorized else {
                    self.showError("语音识别权限未开启。请到系统设置 > DSH Pocket 中允许“语音识别”后重试。")
                    return
                }
                self.requestMicrophone()
            }
        }
    }

    private func requestMicrophone() {
        AVAudioSession.sharedInstance().requestRecordPermission { [weak self] granted in
            DispatchQueue.main.async {
                guard let self = self, !self.finished else { return }
                guard granted else {
                    self.showError("麦克风权限未开启。请到系统设置 > DSH Pocket 中允许“麦克风”后重试。")
                    return
                }
                self.startRecognition()
            }
        }
    }

    private func startRecognition() {
        guard !finished else { return }
        let preferred = Locale.preferredLanguages.first ?? "zh-CN"
        let chosen = SFSpeechRecognizer(locale: Locale(identifier: preferred))
            ?? SFSpeechRecognizer(locale: Locale(identifier: "zh-CN"))
        guard let recognizer = chosen, recognizer.isAvailable else {
            showError("这台设备暂时无法使用语音识别（可能没有网络或支持语言不可用）。")
            return
        }
        self.recognizer = recognizer
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        request.taskHint = .dictation
        request.requiresOnDeviceRecognition = false
        if #available(iOS 16.0, *) {
            request.addsPunctuation = true
        }
        self.recognitionRequest = request
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.record, mode: .measurement, options: .duckOthers)
            try session.setActive(true, options: .notifyOthersOnDeactivation)
            let input = engine.inputNode
            let format = input.inputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else {
                showError("没有检测到可用的麦克风输入。")
                return
            }
            input.removeTap(onBus: 0)
            input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak request] buffer, _ in
                request?.append(buffer)
            }
            hasTap = true
            engine.prepare()
            try engine.start()
            statusLabel.text = "正在听… 说完后点“完成”，也可以继续等待自动结束"
            transcriptView.text = "正在听你说话…"
            recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
                DispatchQueue.main.async {
                    guard let self = self, !self.finished else { return }
                    if let result = result {
                        let best = result.bestTranscription.formattedString
                        if !best.isEmpty {
                            self.transcript = best
                            self.transcriptView.text = best
                        }
                        if result.isFinal {
                            self.finish(self.transcript.isEmpty ? nil : self.transcript)
                            return
                        }
                    }
                    if error != nil {
                        if self.transcript.isEmpty {
                            self.showError("没有听清，请再试一次。")
                            self.stopAudio()
                        } else {
                            self.finish(self.transcript)
                        }
                    }
                }
            }
        } catch {
            stopAudio()
            showError("无法启动语音识别，请检查麦克风是否被其它应用占用后重试。")
        }
    }

    private func showError(_ message: String) {
        statusLabel.text = message
        statusLabel.textColor = .systemRed
        doneButton.isEnabled = false
        doneButton.alpha = 0.4
        if transcript.isEmpty {
            transcriptView.text = "未能开始语音识别"
        }
    }

    private func stopAudio() {
        if engine.isRunning {
            engine.stop()
        }
        if hasTap {
            engine.inputNode.removeTap(onBus: 0)
            hasTap = false
        }
        recognitionRequest?.endAudio()
        recognitionRequest = nil
        recognitionTask?.cancel()
        recognitionTask = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    @objc private func cancelTapped() {
        finish(nil)
    }

    @objc private func doneTapped() {
        finish(transcript.isEmpty ? nil : transcript)
    }

    private func finish(_ value: String?) {
        guard !finished else { return }
        finished = true
        stopAudio()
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
