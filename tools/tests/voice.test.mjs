import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

let passed = 0
async function test(name, fn) {
  try {
    await fn()
    passed += 1
    console.log(`PASS ${name}`)
  } catch (error) {
    console.error(`FAIL ${name}`)
    throw error
  }
}

await test('composer has a hidden voice button and a live status footer', async () => {
  const html = read('plugin/public/index.html')
  assert.match(html, /<button id="voiceBtn" class="attach-btn voice-btn" type="button" aria-label="语音输入" title="语音输入" hidden>/)
  assert.match(html, /<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"\/>/)
  assert.match(html, /<p id="composerFoot" class="composer-foot">/)
  const css = read('plugin/public/styles.css')
  assert.match(css, /\.voice-btn\.is-listening/)
  assert.match(css, /@keyframes voicePulse/)
})

await test('web layer uses the native bridge when present and Web Speech only in a browser', async () => {
  const app = read('plugin/public/app.js')
  assert.match(app, /function canUseVoiceInput\(\) \{\s+if \(window\.DSHPocket\) return typeof window\.DSHPocket\.startVoiceInput === 'function'\s+return Boolean\(speechRecognitionCtor\(\)\)/)
  assert.match(app, /window\.DSHPocket\.startVoiceInput\(\)/)
  assert.match(app, /window\.SpeechRecognition \|\| window\.webkitSpeechRecognition/)
  assert.match(app, /recognition\.interimResults = true/)
  assert.match(app, /function insertVoiceTranscript\(text, base\)/)
  assert.match(app, /state\.chat\.drafts\[state\.chat\.id\] = input\.value/)
  assert.match(app, /elements\.voiceBtn\.addEventListener\('click', toggleVoiceInput\)/)
  assert.match(app, /showToast\('语音已转成文字，可编辑后发送。'\)/)
  assert.ok(app.includes('没有麦克风权限，请在浏览器设置中允许后重试。'))
  assert.match(app, /voiceBusy: false, voiceRecognition: null/)
})

await test('Android voice input uses the system RecognizerIntent and returns the first result', async () => {
  const java = read('android/app/src/main/java/cn/dsh/pocket/MainActivity.java')
  assert.match(java, /import android\.speech\.RecognizerIntent;/)
  assert.match(java, /import java\.util\.ArrayList;/)
  assert.match(java, /VOICE_INPUT_REQUEST_CODE = 4303/)
  assert.match(java, /RecognizerIntent\.ACTION_RECOGNIZE_SPEECH/)
  assert.match(java, /RecognizerIntent\.LANGUAGE_MODEL_FREE_FORM/)
  assert.match(java, /RecognizerIntent\.EXTRA_LANGUAGE_MODEL, RecognizerIntent\.LANGUAGE_MODEL_FREE_FORM/)
  assert.match(java, /RecognizerIntent\.EXTRA_RESULTS/)
  assert.match(java, /getStringArrayListExtra\(RecognizerIntent\.EXTRA_RESULTS\)/)
  assert.match(java, /Build\.VERSION\.SDK_INT >= 33/)
  assert.match(java, /RecognizerIntent\.EXTRA_ENABLE_FORMATTING, RecognizerIntent\.FORMATTING_OPTIMIZE_QUALITY/)
  assert.match(java, /public String startVoiceInput\(\)/)
  assert.match(java, /startActivityForResult\(intent, VOICE_INPUT_REQUEST_CODE\)/)
  assert.match(java, /latch\.await\(180, TimeUnit\.SECONDS\)/)
  assert.ok(!/android\.permission\.RECORD_AUDIO/.test(read('android/app/src/main/AndroidManifest.xml')))
})

await test('iOS declares microphone and speech usage strings', async () => {
  const plist = read('ios/DSHPocket/Info.plist')
  assert.match(plist, /<key>NSMicrophoneUsageDescription<\/key>\s*<string>[^<]*麦克风[^<]*<\/string>/)
  assert.match(plist, /<key>NSSpeechRecognitionUsageDescription<\/key>\s*<string>[^<]*语音识别[^<]*<\/string>/)
})

await test('iOS native sheet uses Speech + AVAudioEngine and reports partial/final text back to the web layer', async () => {
  const swift = read('ios/DSHPocket/VoiceInputViewController.swift')
  assert.match(swift, /import AVFoundation\nimport Speech\nimport UIKit/)
  assert.match(swift, /SFSpeechRecognizer\.requestAuthorization/)
  assert.match(swift, /requestRecordPermission/)
  assert.match(swift, /SFSpeechAudioBufferRecognitionRequest\(\)/)
  assert.match(swift, /shouldReportPartialResults = true/)
  assert.match(swift, /if #available\(iOS 16\.0, \*\) \{\s+request\.addsPunctuation = true\s+\}/)
  assert.match(swift, /installTap\(onBus: 0/)
  assert.match(swift, /result\.bestTranscription\.formattedString/)
  assert.match(swift, /result\.isFinal/)
  assert.match(swift, /var onResult: \(\(String\?\) -> Void\)\?/)
  assert.match(swift, /if !finished \{\s+finished = true\s+stopAudio\(\)/)
  const view = read('ios/DSHPocket/PocketViewController.swift')
  assert.match(view, /startVoiceInput: function \(\) \{\s+return invoke\('startVoiceInput', \{\}\)/)
  assert.match(view, /case "startVoiceInput":/)
  assert.match(view, /let voice = VoiceInputViewController\(\)/)
  assert.match(view, /voice\.onResult = \{ \[weak self\] value in/)
})

await test('raw Chinese transcripts get conservative commas and a sentence ending only when no punctuation exists', async () => {
  const app = read('plugin/public/app.js')
  const start = app.indexOf('  function autoPunctuateVoiceText(raw) {')
  assert.ok(start >= 0)
  const open = app.indexOf('{', start)
  let depth = 0
  let end = -1
  for (let index = open; index < app.length; index += 1) {
    if (app[index] === '{') depth += 1
    else if (app[index] === '}') {
      depth -= 1
      if (depth === 0) { end = index + 1; break }
    }
  }
  assert.ok(end > open)
  const autoPunctuate = new Function('return (' + app.slice(start, end).trim() + ')')()
  assert.equal(autoPunctuate('我想去北京但是明天要下雨'), '我想去北京，但是明天要下雨。')
  assert.equal(autoPunctuate('因为下雨所以我不去了'), '因为下雨，所以我不去了。')
  assert.equal(autoPunctuate('今天天气怎么样'), '今天天气怎么样？')
  assert.equal(autoPunctuate('我已经有逗号，不要再处理。'), '我已经有逗号，不要再处理。')
  assert.equal(autoPunctuate('打开 https://example.com/path'), '打开 https://example.com/path')
  assert.equal(autoPunctuate('hello world'), 'hello world')
  assert.equal(autoPunctuate('另外明天上午九点有一个会议'), '另外明天上午九点有一个会议。')
  assert.match(app, /var value = autoPunctuateVoiceText\(String\(text == null \? '' : text\)\)/)
})

console.log(`\n${passed} voice input checks passed`)
