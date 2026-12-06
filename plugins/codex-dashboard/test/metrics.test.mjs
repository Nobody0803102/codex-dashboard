import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, appendFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { SessionIndex, summarize } from '../runtime/metrics.mjs'

const time = '2026-11-09T16:01:00Z'
const usage = (input, cached, output) => ({
  input_tokens: input, cached_input_tokens: cached, output_tokens: output,
  total_tokens: input + output,
})
const row = (type, payload, timestamp = time) => JSON.stringify({ type, timestamp, payload }) + '\n'
const event = (type, payload = {}, timestamp) => row('event_msg', { type, ...payload }, timestamp)
const thread = (id, source = 'cli', creator_account_id = 'test-account') =>
  row('session_meta', { id, source, creator_account_id })
const response = (id, counts) =>
  row('token_usage_record', { response_id: id, usage: counts })
const tokens = (last, total = last) => event('token_count', {
  info: { last_token_usage: last, total_token_usage: total, model_context_window: 1000 },
  rate_limits: { limit_id: 'codex', primary: {
    used_percent: 20, window_minutes: 300, resets_at: Date.parse(time) / 1000 + 9000,
  } },
})

test('merges delegated usage, deduplicates responses and preserves local context', () => {
  const folder = mkdtempSync(join(tmpdir(), 'codex-dashboard-'))
  try {
    mkdirSync(join(folder, 'sessions'))
    mkdirSync(join(folder, 'archived_sessions'))
    const one = usage(100, 60, 20)
    const two = usage(90, 0, 10)
    const root = thread('root') + row('turn_context', { model: 'test' })
      + event('task_started', { turn_id: 'turn' }, '2026-11-09T16:00:59Z')
      + response('response-1', one) + tokens(one)
      + event('task_complete', { duration_ms: 2000, time_to_first_token_ms: 300 })
    writeFileSync(join(folder, 'sessions', 'root.jsonl'), root)
    writeFileSync(join(folder, 'archived_sessions', 'root.jsonl'), root)
    const childPath = join(folder, 'sessions', 'child.jsonl')
    const child = thread('child', { subagent: { thread_spawn: { parent_thread_id: 'root' } } })
      + response('response-2', two)
    writeFileSync(childPath, child.slice(0, -1))
    writeFileSync(join(folder, 'sessions', 'other.jsonl'),
      thread('other', 'cli', 'other-account') + tokens(two))
    const index = new SessionIndex(folder)
    index.refresh()
    assert.equal(summarize(index.sessions(), 'root', Date.parse(time)).usage.total, 120)
    appendFileSync(childPath, '\n')
    index.refresh()
    const stats = summarize(index.sessions(), 'root', Date.parse(time))
    assert.equal(stats.usage.total, 220)
    assert.equal(stats.usage.delegated.total, 100)
    assert.equal(stats.cache.percent, 60 / 190 * 100)
    assert.equal(stats.context.percent, 12)
    assert.equal(stats.history.day.total, 220)
    assert.equal(stats.quota[0].remaining, 80)
    assert.equal(stats.speed.latest, 20)
    assert.equal(stats.speed.ttft, 300)
    rmSync(childPath)
    index.refresh()
    assert.equal(summarize(index.sessions(), 'root', Date.parse(time)).usage.total, 120)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test('deduplicates legacy cumulative events, respects UTC+8 boundaries and expires quotas', () => {
  const folder = mkdtempSync(join(tmpdir(), 'codex-dashboard-'))
  try {
    mkdirSync(join(folder, 'sessions'))
    const first = usage(100, 20, 10)
    const last = usage(200, 40, 20)
    const sum = usage(300, 60, 30)
    writeFileSync(join(folder, 'sessions', 'legacy.jsonl'),
      thread('legacy') + tokens(first) + tokens(first) + tokens(last, sum))
    const index = new SessionIndex(folder)
    index.refresh()
    const stats = summarize(index.sessions(), 'legacy', Date.parse('2026-11-10T16:00:00Z'))
    assert.equal(stats.usage.total, 330)
    assert.equal(stats.history.day.total, 0)
    assert.equal(stats.history.week.total, 330)
    assert.equal(stats.quota[0].expired, true)
    assert.equal(stats.speed.latest, null)
    assert.equal(summarize(index.sessions(), null).context, null)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
