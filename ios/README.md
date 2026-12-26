# DSH Pocket for iOS

Native iOS shell for the shared DSH Pocket web UI. It is built as an **unsigned IPA** by GitHub Actions; no Apple Developer certificate or signing secret is required in CI.

## What is native

- Swift 5 + UIKit + `WKWebView`, iOS 15.0+, arm64, portrait iPhone.
- Loads the bundled `DSHPocket/www` resources (synced from `../plugin/public`).
- `dshpocket://pair` URL scheme and `SceneDelegate` cold/warm deep-link delivery.
- Local network access description and LAN HTTP allowance for the local DSH bridge.
- Asynchronous clipboard bridge, device-name bridge, native alert/confirm/prompt dialogs.
- Keyboard avoidance through `keyboardLayoutGuide`, safe-area layout, native warm cream chrome.

## Build locally on macOS

```sh
sh ios/sync-web.sh
brew install xcodegen
cd ios
xcodegen generate
xcodebuild \
  -project DSHPocket.xcodeproj \
  -scheme DSHPocket \
  -configuration Release \
  -sdk iphoneos \
  -destination 'generic/platform=iOS' \
  -derivedDataPath "$PWD/build/DerivedData" \
  CODE_SIGNING_ALLOWED=NO CODE_SIGNING_REQUIRED=NO CODE_SIGN_IDENTITY="" DEVELOPMENT_TEAM="" \
  clean build
mkdir -p build/Payload ../dist
cp -R build/DerivedData/Build/Products/Release-iphoneos/DSHPocket.app build/Payload/
(cd build && zip -qry -X ../dist/DSH-Pocket-iOS-1.2.11-unsigned.ipa Payload)
```

The GitHub Actions workflow at `../.github/workflows/ios-unsigned.yml` runs the same steps on `macos-15` and uploads the IPA as an artifact. Pushing a tag like `ios-v1.2.11` also attaches the IPA to a GitHub Release.

## Installing the unsigned IPA

An unsigned IPA cannot be installed as-is. Re-sign it with your own Apple ID or certificate using Sideloadly, AltStore, or Xcode, then install it on the iPhone. A free Apple ID build normally expires after about 7 days. TrollStore / permanently signed environments can use the IPA directly.

The app needs local-network permission on first launch. If the pairing QR does not open the app, enter the computer address and pairing code manually, or copy the pairing link and use **粘贴配对链接** inside the app.

## Bundle details

| Key | Value |
|---|---|
| Bundle identifier | `cn.dsh.pocket` |
| Display name | `DSH Pocket` |
| Version | `1.2.11` (build `2`) |
| Minimum iOS | `15.0` |
| Device family | iPhone (`1`) |
| Architectures | arm64 |
| URL scheme | `dshpocket` |
| Signing | none (unsigned IPA) |
