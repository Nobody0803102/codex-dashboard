import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

test('automatic service waits for a Codex window and still serves the browser panel', { timeout: 10_000 }, async () => {
  const folder = mkdtempSync(join(tmpdir(), 'codex-dashboard-startup-'))
  const entry = fileURLToPath(new URL('../runtime/server.mjs', import.meta.url))
  const child = spawn(process.execPath, [entry, 'serve', '--wait-for-codex', '--port', '0'], {
    env: { ...process.env, LOCALAPPDATA: folder, CODEX_DASHBOARD_DATA: folder },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const finished = once(child, 'exit')
  let url
  try {
    const [output] = await Promise.race([
      once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) }),
      finished.then(([code]) => { throw new Error('Automatic service exited with code ' + code) }),
    ])
    url = output.toString().trim()
    const status = await (await fetch(url + 'status')).json()
    assert.equal(status.running, true)
    assert.equal(status.waitingForCodex, true)
    assert.equal(status.mounted, false)
    assert.equal(status.sessions, 0)
    const response = await fetch(url + 'data')
    assert.equal(response.ok, true)
    assert.ok(Array.isArray((await response.json()).threads))
  } finally {
    if (url) await fetch(url + 'stop', { method: 'POST', signal: AbortSignal.timeout(2000) })
      .catch(() => child.kill())
    else child.kill()
    await finished
    rmSync(folder, { recursive: true, force: true })
  }
})
