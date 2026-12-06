import { execFile } from 'node:child_process'
import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const versionPattern = /^\d+(?:\.\d+){2,3}$/
const completed = new Set(['refreshed', 'disabled', 'uninstalled', 'source-older', 'different-source'])
const placements = new Set(['native', 'toolbar', 'composer-row'])

export function dashboardVersion() {
  try {
    const manifest = new URL('../.codex-plugin/plugin.json', import.meta.url)
    const { version } = JSON.parse(readFileSync(manifest, 'utf8'))
    return versionPattern.test(version) ? version : null
  } catch { return null }
}

export async function refreshLocalPlugin(version) {
  const executable = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const launcher = fileURLToPath(new URL('../manage.ps1', import.meta.url))
  const { stdout } = await exec(executable, [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', launcher,
    'Refresh', '-ExpectedVersion', version,
  ], { windowsHide: true, timeout: 30_000 })
  return stdout.trim()
}

export function createUpdateFollower(path, refresh, now = Date.now) {
  let applied = null
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'))
    if (versionPattern.test(data.codexVersion) && versionPattern.test(data.pluginVersion)
      && completed.has(data.result) && Number.isFinite(data.checkedAt)) {
      const { codexVersion, pluginVersion, result, checkedAt } = data
      applied = { codexVersion, pluginVersion, result, checkedAt }
      if (result === 'refreshed' && placements.has(data.adaptation?.placement)
        && Number.isFinite(data.adaptation.verifiedAt)) {
        const { placement, verifiedAt } = data.adaptation
        applied.adaptation = { placement, verifiedAt }
      }
    }
  } catch { /* First launch or an incomplete record. */ }
  let status = applied
  let active
  let retryAfter = 0

  function save(record) {
    const temp = path + '.' + process.pid
    try {
      writeFileSync(temp, JSON.stringify(record), { mode: 0o600 })
      renameSync(temp, path)
    } finally {
      try { unlinkSync(temp) } catch {}
    }
    applied = record
    status = record
  }

  function check(codexVersion, pluginVersion, placement) {
    if (!versionPattern.test(codexVersion) || !versionPattern.test(pluginVersion)) return null
    const matches = record => record?.codexVersion === codexVersion && record.pluginVersion === pluginVersion
    if (active) return matches(active) ? active.promise : null
    if (matches(applied)) {
      if (applied.result === 'refreshed' && placements.has(placement)
        && placement !== applied.adaptation?.placement) {
        try { save({ ...applied, adaptation: { placement, verifiedAt: now() } }) }
        catch { /* A later poll can retry recording the adaptation. */ }
      }
      return applied.result
    }
    if (matches(status) && now() < retryAfter) return null
    const versions = { codexVersion, pluginVersion }
    status = { ...versions, result: 'checking', checkedAt: now() }
    const promise = Promise.resolve().then(() => refresh(pluginVersion)).then(result => {
      if (!completed.has(result)) throw new Error('Unexpected plugin refresh result')
      const record = { ...versions, result, checkedAt: now() }
      if (result === 'refreshed' && placements.has(placement))
        record.adaptation = { placement, verifiedAt: record.checkedAt }
      save(record)
      return result
    }).catch(() => {
      const checkedAt = now()
      status = { ...versions, result: 'retrying', checkedAt }
      retryAfter = checkedAt + 60_000
      return null
    }).finally(() => { active = null })
    active = { ...versions, promise }
    return promise
  }
  return { check, get status() { return status } }
}
