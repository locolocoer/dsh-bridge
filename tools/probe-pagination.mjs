const base = 'http://127.0.0.1:47821'
const adminHeaders = { 'Content-Type': 'application/json', 'X-DSHP-Admin': '1' }
async function json(pathname, options = {}) {
  const response = await fetch(base + pathname, options)
  const body = await response.json().catch(() => ({}))
  return { status: response.status, body }
}
const pair = await json('/api/admin/pair-code', { method: 'POST', headers: adminHeaders, body: '{}' })
const paired = await json('/api/pair', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: pair.body.code, deviceName: 'pagination-probe' }) })
const headers = { Authorization: `Bearer ${paired.body.token}` }
let found = false
try {
  const list = await json('/api/sessions', { headers })
  const candidates = (list.body.sessions || []).filter((item) => !item.running).slice(0, 20)
  for (const candidate of candidates) {
    const first = await json(`/api/sessions/${encodeURIComponent(candidate.id)}?limit=30`, { headers })
    if (first.status !== 200) { console.log('detail error', candidate.title, first.status); continue }
    console.log(`${first.body.hasMore ? 'PAGED' : 'short'} ${candidate.title.slice(0, 26)} | msgs ${first.body.messages?.length} | hasMore ${first.body.hasMore} | nextBefore ${first.body.nextBefore} | firstSeq ${first.body.messages?.[0]?.seq} | lastSeq ${first.body.messages?.at(-1)?.seq}`)
    if (first.body.hasMore && first.body.nextBefore != null && !found) {
      found = true
      const before = first.body.nextBefore
      const second = await json(`/api/sessions/${encodeURIComponent(candidate.id)}?limit=30&before=${before}`, { headers })
      console.log(`  older page: status ${second.status} | msgs ${second.body.messages?.length} | hasMore ${second.body.hasMore} | nextBefore ${second.body.nextBefore} | seq ${second.body.messages?.[0]?.seq}..${second.body.messages?.at(-1)?.seq}`)
      const overlap = (second.body.messages || []).filter((m) => (first.body.messages || []).some((x) => x.id === m.id)).length
      console.log('  overlap count:', overlap, '| progress:', second.body.messages?.at(-1)?.seq < before)
      for (const m of (second.body.messages || []).slice(-2)) console.log('   older:', m.role, m.seq, m.text.slice(0, 80).replace(/\n/g, ' '))
      break
    }
  }
  if (!found) console.log('No paged session found in first 20 candidates')
} finally {
  const devices = await json('/api/admin/devices')
  for (const d of devices.body.devices || []) if (d.name === 'pagination-probe') await json('/api/admin/revoke', { method: 'POST', headers: adminHeaders, body: JSON.stringify({ deviceId: d.id }) })
}
