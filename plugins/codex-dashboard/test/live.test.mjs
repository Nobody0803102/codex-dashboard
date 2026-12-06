import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('the full panel receives new usage without polling', { timeout: 10_000 }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'codex-dashboard-live-'))
  const sessions = join(folder, 'sessions')
  mkdirSync(sessions)
  const log = join(sessions, 'rollout.jsonl')
  const row = (type, payload) => JSON.stringify({ type, timestamp: new Date().toISOString(), payload }) + '\n'
  writeFileSync(log, row('session_meta', { id: 'live-session' }))
  const entry = fileURLToPath(new URL('../runtime/server.mjs', import.meta.url))
  const child = spawn(process.execPath, [entry, 'serve', '--panel-only', '--port', '0'], {
    env: { ...process.env, CODEX_HOME: folder, CODEX_DASHBOARD_DATA: folder },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const finished = once(child, 'exit')
  const stream = new AbortController()
  let url
  try {
    const [output] = await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(4000) }),
      finished.then(([code]) => { throw new Error('Service exited with code ' + code) }),
    ])
    url = output.toString().trim()
    const response = await fetch(url + 'events?thread=live-session', { signal: stream.signal })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /^text\/event-stream/)
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    async function next() {
      while (true) {
        const boundary = buffer.indexOf('\n\n')
        if (boundary !== -1) {
          const frame = buffer.slice(0, boundary)
          buffer = buffer.slice(boundary + 2)
          if (frame.startsWith('data: ')) return JSON.parse(frame.slice(6))
          continue
        }
        const { value, done } = await reader.read()
        assert.equal(done, false)
        buffer += decoder.decode(value, { stream: true })
      }
    }
    const initial = await next()
    assert.equal(initial.selected, 'live-session')
    assert.equal(initial.usage.output, 0)
    const start = performance.now()
    appendFileSync(log, row('event_msg', { type: 'task_started' })
      + row('token_usage_record', {
        response_id: 'first',
        usage: { input_tokens: 20, cached_input_tokens: 10, output_tokens: 6 },
      }))
    let snapshot
    let timeout
    try {
      await Promise.race([
        (async () => { do { snapshot = await next() } while (snapshot.usage.output !== 6) })(),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Usage did not stream within 1.8 seconds')), 1800) }),
      ])
    } finally { clearTimeout(timeout) }
    assert.equal(snapshot.running, true)
    assert.equal(snapshot.cache.percent, 50)
    assert.ok(performance.now() - start < 1800)
  } finally {
    stream.abort()
    if (url) await fetch(url + 'stop', { method: 'POST', signal: AbortSignal.timeout(2000) })
      .catch(() => child.kill())
    else child.kill()
    await finished
    rmSync(folder, { recursive: true, force: true })
  }
})
