const base = process.env.DSH_POCKET_URL || 'http://127.0.0.1:47821'
const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }

async function json(url, options = {}) {
  const response = await fetch(url, options)
  const body = await response.json().catch(() => ({}))
  return { status: response.status, body }
}

const pair = await json(`${base}/api/admin/pair-code`, { method: 'POST', headers: adminHeaders, body: '{}' })
if (pair.status !== 200) throw new Error(`pair-code failed: ${pair.status} ${JSON.stringify(pair.body)}`)
const paired = await json(`${base}/api/pair`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ code: pair.body.code, deviceName: 'live-probe' }),
})
if (paired.status !== 200) throw new Error(`pair failed: ${paired.status} ${JSON.stringify(paired.body)}`)
const headers = { Authorization: `Bearer ${paired.body.token}` }
try {
  const me = await json(`${base}/api/me`, { headers })
  console.log('me', JSON.stringify(me.body))
  const list = await json(`${base}/api/sessions`, { headers })
  console.log('list status', list.status, 'total', list.body.total, 'visible', list.body.sessions?.length)
  for (const item of (list.body.sessions || []).slice(0, 12)) {
    console.log(JSON.stringify(item))
  }
  const first = list.body.sessions?.[0]
  if (first) {
    const detail = await json(`${base}/api/sessions/${encodeURIComponent(first.id)}?limit=140`, { headers })
    console.log('detail status', detail.status, 'keys', Object.keys(detail.body))
    console.log('detail session', JSON.stringify(detail.body.session))
    console.log('detail state', JSON.stringify(detail.body.state), 'hasMore', detail.body.hasMore, 'nextBefore', detail.body.nextBefore)
    console.log('message count', detail.body.messages?.length)
    for (const m of (detail.body.messages || []).slice(-12)) console.log(JSON.stringify({ ...m, text: m.text.slice(0, 100) }))
    if (detail.body.hasMore && detail.body.nextBefore != null) {
      const older = await json(`${base}/api/sessions/${encodeURIComponent(first.id)}?limit=140&before=${detail.body.nextBefore}`, { headers })
      console.log('older status', older.status, 'count', older.body.messages?.length, 'hasMore', older.body.hasMore, 'nextBefore', older.body.nextBefore)
      for (const m of (older.body.messages || []).slice(-6)) console.log('O ', JSON.stringify({ ...m, text: m.text.slice(0, 80) }))
    }
  }
  const devices = await json(`${base}/api/admin/devices`)
  const probe = devices.body.devices?.find((d) => d.name === 'live-probe')
  if (probe) await json(`${base}/api/admin/revoke`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ deviceId: probe.id }) })
} finally {
  const devices = await json(`${base}/api/admin/devices`)
  for (const device of devices.body.devices || []) {
    if (device.name === 'live-probe') await json(`${base}/api/admin/revoke`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ deviceId: device.id }) })
  }
}
