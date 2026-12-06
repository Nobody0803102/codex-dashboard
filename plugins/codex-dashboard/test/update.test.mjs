import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createUpdateFollower } from '../runtime/update.mjs'

test('refreshes once per Codex and Dashboard version, including after restart', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'codex-dashboard-update-'))
  try {
    const path = join(folder, 'update.json')
    const calls = []
    const refresh = version => { calls.push(version); return 'refreshed' }
    let follower = createUpdateFollower(path, refresh)
    assert.equal(await follower.check(null, '0.1.3'), null)
    assert.equal(await follower.check('26.1103.7773.0', '0.1.3'), 'refreshed')
    assert.equal(await follower.check('26.1103.7773.0', '0.1.3'), 'refreshed')
    follower = createUpdateFollower(path, refresh)
    assert.equal(await follower.check('26.1103.7773.0', '0.1.3'), 'refreshed')
    assert.equal(await follower.check('26.1104.1000.0', '0.1.3'), 'refreshed')
    assert.equal(await follower.check('26.1104.1000.0', '0.1.4'), 'refreshed')
    assert.deepEqual(calls, ['0.1.3', '0.1.3', '0.1.4'])
    assert.equal(follower.status.codexVersion, '26.1104.1000.0')
    assert.equal(follower.status.pluginVersion, '0.1.4')
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('backs off after a failed refresh and retries without overlapping calls', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'codex-dashboard-update-'))
  try {
    let clock = 0
    let attempts = 0
    const refresh = async () => {
      attempts++
      if (attempts === 1) throw new Error('temporarily unavailable')
      return 'refreshed'
    }
    const follower = createUpdateFollower(join(folder, 'update.json'), refresh, () => clock)
    await Promise.all([follower.check('26.1104.1000.0', '0.1.3'), follower.check('26.1104.1000.0', '0.1.3')])
    assert.equal(attempts, 1)
    assert.equal(follower.status.result, 'retrying')
    await follower.check('26.1104.1000.0', '0.1.3')
    assert.equal(attempts, 1)
    clock = 60_001
    assert.equal(await follower.check('26.1104.1000.0', '0.1.3'), 'refreshed')
    assert.equal(attempts, 2)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('adds verified compatibility to the matching update without reinstalling', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'codex-dashboard-compatibility-'))
  try {
    const path = join(folder, 'update.json')
    let refreshes = 0
    const refresh = () => { refreshes++; return 'refreshed' }
    let follower = createUpdateFollower(path, refresh, () => 100)
    await follower.check('26.1104.1000.0', '0.1.4')
    await follower.check('26.1104.1000.0', '0.1.4', 'toolbar')
    assert.deepEqual(follower.status.adaptation, { placement: 'toolbar', verifiedAt: 100 })
    assert.equal(refreshes, 1)

    follower = createUpdateFollower(path, refresh, () => 200)
    assert.equal(follower.status.adaptation.placement, 'toolbar')
    await follower.check('26.1105.1000.0', '0.1.4')
    assert.equal(follower.status.adaptation, undefined)
    assert.equal(refreshes, 2)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
