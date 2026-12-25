import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8')
const html = read('plugin/public/index.html')
const app = read('plugin/public/app.js')
let passed = 0
function check(name, fn) {
  fn()
  passed += 1
  console.log(`PASS ${name}`)
}

check('pairing code input no longer opts into OTP autofill or forces keyboard case', () => {
  const input = /<input[^>]+id="pairCodeInput"[^>]*>/.exec(html)?.[0] || ''
  assert.ok(input)
  assert.match(input, /autocomplete="off"/)
  assert.doesNotMatch(input, /one-time-code/)
  assert.match(input, /autocapitalize="off"/)
  assert.match(input, /maxlength="20"/)
})
check('pairing code value is normalized only after composition/blur, never during input', () => {
  assert.doesNotMatch(app, /pairCodeInput\.addEventListener\(['"]input['"]/)
  assert.match(app, /pairCodeInput\.addEventListener\(['"]compositionstart['"]/)
  assert.match(app, /pairCodeInput\.addEventListener\(['"]compositionend['"]/)
  assert.match(app, /pairCodeInput\.addEventListener\(['"]blur['"], formatPairCodeField\)/)
  assert.match(app, /var formatted = formatCode\(elements\.pairCodeInput\.value\)/)
  assert.match(app, /elements\.pairCodeInput\.addEventListener\(['"]blur['"], formatPairCodeField\)/)
})
check('web layer wires native QR scanning into the existing pairing-link flow', () => {
  assert.match(html, /<button id="scanCodeBtn"[^>]*hidden/)
  assert.match(app, /typeof window\.DSHPocket\.scanPairCode === 'function'/)
  assert.match(app, /window\.DSHPocket\.scanPairCode\(\)/)
  assert.match(app, /applyPairLinkText\(text\)/)
  assert.match(app, /scanCodeBtn\.addEventListener\('click', startPairingScan\)/)
})
check('Android app requests camera, includes QR decoder and bridges scanPairCode', () => {
  const manifest = read('android/app/src/main/AndroidManifest.xml')
  assert.match(manifest, /android\.permission\.CAMERA/)
  assert.match(manifest, /android:name="\.QrScanActivity"[\s\S]*?android:exported="false"/)
  assert.match(read('android/app/src/main/java/cn/dsh/pocket/MainActivity.java'), /public String scanPairCode\(\)/)
  const scanner = read('android/app/src/main/java/cn/dsh/pocket/QrScanActivity.java')
  assert.match(scanner, /new MultiFormatReader\(\)/)
  assert.match(scanner, /PlanarYUVLuminanceSource/)
  assert.match(scanner, /Camera\.open\(/)
  const jar = fs.statSync(path.join(root, 'android/app/libs/zxing-core-3.5.3.jar'))
  assert.ok(jar.size > 500000)
  assert.match(read('android/app/build.gradle'), /implementation files\('libs\/zxing-core-3\.5\.3\.jar'\)/)
})
check('iOS app declares camera usage and bridges native QR scanner', () => {
  assert.match(read('ios/DSHPocket/Info.plist'), /NSCameraUsageDescription/)
  const scanner = read('ios/DSHPocket/QRScanViewController.swift')
  assert.match(scanner, /import AVFoundation/)
  assert.match(scanner, /AVCaptureMetadataOutputObjectsDelegate/)
  assert.match(scanner, /output\.metadataObjectTypes = \[\.qr\]/)
  const bridge = read('ios/DSHPocket/PocketViewController.swift')
  assert.match(bridge, /scanPairCode: function \(\)/)
  assert.match(bridge, /case "scanPairCode":/)
  assert.match(bridge, /present\(scanner, animated: true\)/)
})

console.log(`\n${passed} pairing/scanner checks passed`)
