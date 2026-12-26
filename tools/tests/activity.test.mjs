import assert from 'node:assert/strict'
import { activityFrom, normalizeRecords, progressFrom } from '../../plugin/src/normalize.js'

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
let seq = 0
function event(type, time, data) {
  seq += 1
  return { type, seq, time, data }
}
function call(name, callId, args, time, extra = {}) {
  return event('tool/call', time, { callId, name, arguments: typeof args === 'string' ? args : JSON.stringify(args), ...extra })
}
function result(callId, text, time, isError = false, extra = {}) {
  return event('tool/result', time, {
    callId,
    message: { toolCallId: callId, isError, content: [{ type: 'text', text }] },
    ...extra,
  })
}

await test('builds a semantic live tool timeline with duration, statuses and output preview', async () => {
  const records = [
    event('turn/start', 1000, { turn: 7 }),
    event('step/start', 1001, { turn: 7, step: 1 }),
    event('assistant/message', 1100, { turn: 7, step: 1, message: { id: 'a1', content: [{ type: 'reasoning', text: 'PRIVATE CHAIN' }, { type: 'tool-call', name: 'pwsh' }] } }),
    call('pwsh', 'c1', { description: '检查项目文件', command: 'Get-ChildItem\nWrite-Output hi' }, 1101, { turn: 7, step: 1 }),
    result('c1', '\u001b[31mfile A\u001b[0m\nfile B\nsk-1234567890123456789012345', 3101, false, { turn: 7, step: 1 }),
    call('read', 'c2', { file_path: 'C:\\work\\demo\\README.md' }, 3200, { turn: 7, step: 2 }),
  ]
  const normalized = normalizeRecords(records)
  assert.ok(!JSON.stringify(normalized).includes('PRIVATE CHAIN'))
  const progress = progressFrom({ running: true }, normalized)
  assert.equal(progress.running, true)
  assert.equal(progress.phase, 'tool')
  assert.equal(progress.turn, 7)
  assert.equal(progress.step, 2)
  assert.equal(progress.totalToolCalls, 2)
  assert.equal(progress.entries.length, 2)
  const done = progress.entries[0]
  assert.equal(done.name, 'pwsh')
  assert.equal(done.title, '检查项目文件')
  assert.equal(done.detail, 'Get-ChildItem · 共 2 行')
  assert.equal(done.status, 'done')
  assert.equal(done.durationMs, 2000)
  assert.equal(done.output.preview, 'file A\nfile B\nsk-[已隐藏]')
  assert.equal(done.output.chars, 22)
  assert.equal(done.output.lines, 3)
  assert.equal(done.output.truncated, false)
  const running = progress.entries[1]
  assert.equal(running.status, 'running')
  assert.equal(running.title, '读取 README.md')
  assert.equal(running.detail, 'C:\\work\\demo\\README.md')
  assert.equal(progress.current.id, 'c2')
  assert.equal(progress.current.title, '读取 README.md')
  assert.equal(activityFrom({ running: true }, normalized).title, '读取 README.md')
  assert.equal(activityFrom({ running: false }, normalized), null)
})

await test('apply_patch is summarized by changed files and line stats, not by the patch body', async () => {
  const patch = [
    '*** Begin Patch',
    '*** Update File: C:\\work\\demo\\app.js',
    '@@',
    '-old line',
    '+new line one',
    '+new line two',
    '*** Add File: C:\\work\\demo\\notes.md',
    '+hello',
    '*** End Patch',
  ].join('\n')
  const records = [
    event('turn/start', 1000, { turn: 8 }),
    call('apply_patch', 'c1', { input: patch, justification: '需求' }, 1100, { turn: 8, step: 1 }),
  ]
  const normalized = normalizeRecords(records)
  const entry = progressFrom({ running: true }, normalized).entries[0]
  assert.equal(entry.title, '修改 2 个文件')
  assert.match(entry.detail, /^app\.js、notes\.md/)
  assert.match(entry.detail, /\+3 −1 行/)
  assert.ok(!JSON.stringify(entry).includes('new line one'))

  const generic = normalizeRecords([
    call('custom_tool', 'c2', { description: '自定义操作', token: 'should-not-leak', query: 'abc' }, 1200, { turn: 9 }),
  ]).progress.entries[0]
  assert.equal(generic.title, '自定义操作')
  assert.match(generic.detail, /token: \[已隐藏\]/)
  assert.match(generic.detail, /query: abc/)
  assert.ok(!generic.detail.includes('should-not-leak'))
})

await test('failed tools are marked error and oversized text output is clipped with metadata', async () => {
  const big = 'x'.repeat(2400)
  const records = [
    event('turn/start', 1000, { turn: 9 }),
    call('grep', 'c1', { pattern: 'needle', path: 'C:\\work\\demo' }, 1100, { turn: 9, step: 1 }),
    event('tool/result', 1600, {
      turn: 9,
      step: 1,
      callId: 'c1',
      message: { isError: true, content: [{ type: 'text', text: big }, { type: 'image', data: 'AAAA' }] },
    }),
  ]
  const entry = progressFrom({ running: true }, normalizeRecords(records)).entries[0]
  assert.equal(entry.title, '搜索 “needle”')
  assert.equal(entry.status, 'error')
  assert.equal(entry.durationMs, 500)
  assert.equal(entry.output.chars, 2400)
  assert.equal(entry.output.truncated, true)
  assert.equal(entry.output.preview.length, 1201)
  assert.ok(!JSON.stringify(entry).includes('AAAA'))
  assert.equal(entry.output.lines, 1)
})

await test('only the newest turn is kept and a new turn resets the timeline', async () => {
  const records = [
    event('turn/start', 1000, { turn: 1 }),
    call('read', 'old', { file_path: 'old.txt' }, 1100, { turn: 1 }),
    result('old', 'old output', 1200, false, { turn: 1 }),
    event('turn/end', 1300, { turn: 1 }),
    event('turn/start', 5000, { turn: 2 }),
    event('step/start', 5001, { turn: 2, step: 1 }),
    call('glob', 'new', { pattern: '**/*.ts', path: 'C:\\work\\demo' }, 5100, { turn: 2, step: 1 }),
  ]
  const normalized = normalizeRecords(records)
  const progress = progressFrom({ running: true }, normalized)
  assert.equal(progress.turn, 2)
  assert.equal(progress.startedAt, 5000)
  assert.equal(progress.entries.length, 1)
  assert.equal(progress.entries[0].id, 'new')
  assert.equal(progress.entries[0].title, '查找 **/*.ts')
  assert.equal(progress.totalToolCalls, 1)
  assert.equal(progress.omittedEarlier, 0)
  assert.equal(progressFrom({ running: false }, normalizeRecords([event('turn/start', 7000, { turn: 3 })])), null)
})

await test('long turns keep the newest 40 tools and count omitted ones', async () => {
  const records = [event('turn/start', 1000, { turn: 5 })]
  for (let index = 0; index < 45; index += 1) {
    records.push(call('pwsh', `c${index}`, { description: `步骤 ${index}`, command: `echo ${index}` }, 1100 + index, { turn: 5, step: index + 1 }))
  }
  const progress = progressFrom({ running: true }, normalizeRecords(records))
  assert.equal(progress.entries.length, 40)
  assert.equal(progress.totalToolCalls, 45)
  assert.equal(progress.omittedEarlier, 5)
  assert.equal(progress.entries[0].id, 'c5')
  assert.equal(progress.entries[39].id, 'c44')
  assert.equal(progress.entries[39].title, '步骤 44')
  assert.equal(progress.phase, 'tool')
})

await test('agent activity falls back to thinking when a tool has finished', async () => {
  const records = [
    event('turn/start', 1000, { turn: 11 }),
    call('pwsh', 'c1', { command: 'echo done' }, 1100, { turn: 11, step: 1 }),
    result('c1', 'done', 1500, false, { turn: 11, step: 1 }),
  ]
  const normalized = normalizeRecords(records)
  const progress = progressFrom({ running: true }, normalized)
  assert.equal(progress.phase, 'thinking')
  assert.equal(progress.current, null)
  assert.deepEqual(activityFrom({ running: true }, normalized), { kind: 'thinking' })
  assert.equal(normalized.pendingCall, null)
})

console.log(`\n${passed} activity/progress checks passed`)
