import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'

const minute = 60_000
const day = 24 * 60 * minute
const utc8 = 8 * 60 * minute
const maxLine = 8 * 1024 * 1024
const chunk = Buffer.alloc(256 * 1024)

const number = value => Number.isFinite(value) ? Math.max(0, value) : 0
const count = usage => {
  const input = number(usage?.input_tokens)
  const output = number(usage?.output_tokens)
  return { input, cached: Math.min(input, number(usage?.cached_input_tokens)),
    output, reasoning: number(usage?.reasoning_output_tokens),
    total: number(usage?.total_tokens) || input + output }
}
const empty = () => count()
const add = (sum, item) => {
  for (const key of Object.keys(sum)) sum[key] += item[key]
  return sum
}
const context = (info, at) => {
  const limit = number(info?.model_context_window)
  if (!limit || !info.last_token_usage) return null
  const usage = info.last_token_usage
  const used = count(usage).total + (info.last_usage_includes_reasoning === false
    ? number(usage.reasoning_output_tokens) : 0)
  return { used, limit, percent: used / limit * 100, at }
}

function apply(state, row) {
  const p = row.payload
  const at = Date.parse(row.timestamp)
  if (!p || !Number.isFinite(at)) return
  if (row.type === 'session_meta') {
    state.id = p.id
    state.account = p.creator_account_id || null
    state.parent = p.source?.subagent?.thread_spawn?.parent_thread_id || null
    state.at = Math.max(state.at, at)
  }
  if (row.type === 'turn_context') state.model = typeof p.model === 'string' ? p.model : null
  if (row.type === 'token_usage_record' && p.usage) {
    const usage = count(p.usage)
    const key = p.response_id ? 'r:' + p.response_id : 't:' + (p.turn_id || '') + ':' + at
    if (state.records.has(key)) return
    const elapsed = at - (state.ready ?? state.lastResponse ?? at)
    const seconds = elapsed > 0 && elapsed < 30 * minute && usage.output ? elapsed / 1000 : null
    state.records.set(key, { at, usage, model: state.model, seconds })
    state.ready = null
    state.lastResponse = at
    state.at = Math.max(state.at, at)
  }
  if (row.type !== 'event_msg') return
  switch (p.type) {
    case 'task_started':
      state.ready = at
      state.lastResponse = null
      state.toolIntervals = []
      state.running = true
      state.at = Math.max(state.at, at)
      break
    case 'item_completed': {
      const tool = ['CommandExecution', 'McpToolCall', 'DynamicToolCall', 'WebSearch', 'FileChange',
        'ImageView', 'CollabAgentToolCall', 'Extension'].includes(p.item?.type)
      if (tool && Number.isFinite(p.started_at_ms) && Number.isFinite(p.completed_at_ms)
        && p.completed_at_ms > p.started_at_ms) {
        state.toolIntervals.push([p.started_at_ms, p.completed_at_ms])
        state.ready = Math.max(state.ready ?? 0, p.completed_at_ms)
      }
      break
    }
    case 'task_complete':
    case 'turn_aborted':
      state.running = false
      state.completed = { at, wall: p.duration_ms ?? null, ttft: p.time_to_first_token_ms ?? null,
        tools: intervalDuration(state.toolIntervals) }
      state.at = Math.max(state.at, at)
      break
    case 'token_count': {
      if (p.rate_limits) {
        state.limits.set(p.rate_limits.limit_id || 'codex', { at, limits: p.rate_limits })
        state.at = Math.max(state.at, at)
      }
      if (!p.info?.last_token_usage) break
      const current = context(p.info, at)
      if (current) state.context = current
      const usage = count(p.info.last_token_usage)
      const total = count(p.info.total_token_usage)
      if (usage.total > 0 && total.total > 0) {
        const key = [total.input, total.cached, total.output, total.total].join(':')
        if (!state.legacy.has(key)) state.legacy.set(key, { at, usage, model: state.model, seconds: null })
        state.at = Math.max(state.at, at)
      }
      break
    }
  }
}

function intervalDuration(intervals) {
  let total = 0
  let end = 0
  for (const [start, finish] of intervals.sort((a, b) => a[0] - b[0])) {
    total += Math.max(0, finish - Math.max(end, start))
    end = Math.max(end, finish)
  }
  return total
}

function* logs(root) {
  let entries
  try { entries = readdirSync(root, { withFileTypes: true }) }
  catch (error) { if (error.code === 'ENOENT') return; throw error }
  for (const entry of entries) {
    const path = join(root, entry.name)
    if (entry.isDirectory()) yield* logs(path)
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) yield path
  }
}

function parseLine(state, line) {
  const head = line.slice(0, 260)
  if (!/"type"\s*:\s*"(session_meta|turn_context|event_msg|token_usage_record)"/.test(head)) return
  let row
  try { row = JSON.parse(line) } catch { return }
  apply(state, row)
}

function advance(path, state, size) {
  const fd = openSync(path, 'r')
  try {
    while (state.offset < size) {
      const bytes = readSync(fd, chunk, 0, Math.min(chunk.length, size - state.offset), state.offset)
      if (!bytes) break
      state.offset += bytes
      const lines = state.decoder.write(chunk.subarray(0, bytes)).split('\n')
      if (lines.length === 1) {
        if (!state.skip && state.tail.length + lines[0].length <= maxLine) state.tail += lines[0]
        else { state.skip = true; state.tail = '' }
        continue
      }
      if (!state.skip && state.tail.length + lines[0].length <= maxLine)
        parseLine(state, state.tail + lines[0])
      for (let i = 1; i < lines.length - 1; i++) parseLine(state, lines[i])
      state.tail = lines.at(-1)
      state.skip = false
    }
  } finally { closeSync(fd) }
}

export class SessionIndex {
  #files = new Map()

  constructor(root) { this.root = root }

  refresh() {
    const seen = new Set()
    for (const folder of ['sessions', 'archived_sessions']) {
      for (const path of logs(join(this.root, folder))) {
        try {
          const stat = statSync(path)
          seen.add(path)
          let state = this.#files.get(path)
          if (!state || state.ino !== stat.ino || state.offset > stat.size) {
            state = { offset: 0, at: 0, ino: stat.ino, tail: '', decoder: new StringDecoder('utf8'),
              records: new Map(), legacy: new Map(), limits: new Map(), toolIntervals: [] }
            this.#files.set(path, state)
          }
          if (state.offset < stat.size) advance(path, state, stat.size)
        } catch (error) { if (error.code !== 'ENOENT') throw error }
      }
    }
    for (const path of this.#files.keys()) if (!seen.has(path)) this.#files.delete(path)
  }

  sessions() {
    const result = new Map()
    for (const state of this.#files.values()) {
      if (!state.id) continue
      const existing = result.get(state.id)
      if (!existing) { result.set(state.id, state); continue }
      const freshest = state.at >= existing.at ? state : existing
      const older = freshest === state ? existing : state
      result.set(state.id, { ...freshest,
        records: new Map([...older.records, ...freshest.records]),
        legacy: new Map([...older.legacy, ...freshest.legacy]),
        limits: new Map([...older.limits, ...freshest.limits]),
      })
    }
    return result
  }
}

function* samples(session) {
  yield* session.records.values()
  if (!session.records.size) { yield* session.legacy.values(); return }
  let earliest = Infinity
  for (const item of session.records.values()) earliest = Math.min(earliest, item.at)
  // Legacy logging precedes response records. During modern logging the latter are authoritative.
  for (const item of session.legacy.values()) if (item.at < earliest) yield item
}

function quotaFor(sessions, account, now) {
  const snapshots = new Map()
  for (const session of sessions.values()) {
    if ((session.account ?? null) !== account) continue
    for (const [id, snapshot] of session.limits) {
      if ((snapshots.get(id)?.at ?? -1) < snapshot.at) snapshots.set(id, snapshot)
    }
  }
  return [...snapshots].sort(([a], [b]) => a === 'codex' ? -1 : b === 'codex' ? 1 : a.localeCompare(b))
    .flatMap(([id, { at, limits }]) => [limits.primary, limits.secondary].filter(window =>
      Number.isFinite(window?.used_percent)).map(window => {
      const reset = Number.isFinite(window.resets_at) ? window.resets_at * 1000 : null
      return { id, name: limits.limit_name || id, minutes: window.window_minutes ?? null,
        remaining: Math.max(0, Math.min(100, 100 - window.used_percent)), reset, at,
        expired: reset !== null && reset <= now }
    }))
}

export function summarize(sessions, selectedId, now = Date.now()) {
  const selected = sessions.get(selectedId)
  const recent = [...sessions.values()].filter(session => !session.parent)
    .sort((a, b) => b.at - a.at)
  const account = (selected ?? recent[0])?.account ?? null
  const related = new Set(selected ? [selected.id] : [])
  let grew
  do {
    grew = false
    for (const session of sessions.values()) {
      if ((session.account ?? null) === account && related.has(session.parent) && !related.has(session.id)) {
        related.add(session.id)
        grew = true
      }
    }
  } while (grew)

  const local = empty()
  const delegated = empty()
  const models = new Map()
  const d = new Date(now + utc8)
  const today = Math.floor((now + utc8) / day) * day - utc8
  const monday = today - ((d.getUTCDay() + 6) % 7) * day
  const month = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - utc8
  const history = { day: empty(), week: empty(), month: empty() }
  let timedTokens = 0
  let seconds = 0
  let last
  for (const session of sessions.values()) {
    if ((session.account ?? null) !== account) continue
    for (const item of samples(session)) {
      if (item.at >= today && item.at <= now) add(history.day, item.usage)
      if (item.at >= monday && item.at <= now) add(history.week, item.usage)
      if (item.at >= month && item.at <= now) add(history.month, item.usage)
      if (!related.has(session.id)) continue
      add(session === selected ? local : delegated, item.usage)
      const model = item.model ?? ''
      if (!models.has(model)) models.set(model, empty())
      add(models.get(model), item.usage)
      if (session === selected && item.seconds) {
        timedTokens += item.usage.output
        seconds += item.seconds
        if (!last || item.at >= last.at) last = item
      }
    }
  }
  const total = add(add(empty(), local), delegated)
  return {
    selected: selected?.id ?? null,
    model: selected?.model ?? null,
    running: selected?.running === true && now - selected.at < 30 * minute,
    usage: { ...total, local, delegated, agents: Math.max(0, related.size - 1),
      models: [...models].sort((a, b) => b[1].total - a[1].total) },
    speed: { average: seconds ? timedTokens / seconds : null,
      latest: last ? last.usage.output / last.seconds : null,
      modelMs: seconds ? Math.round(seconds * 1000) : null, ...selected?.completed },
    cache: { percent: total.input ? total.cached / total.input * 100 : null },
    context: selected?.context ?? null,
    quota: quotaFor(sessions, account, now),
    history,
    threads: recent.filter(session => (session.account ?? null) === account).slice(0, 40)
      .map(session => ({ id: session.id, model: session.model ?? null, at: session.at })),
  }
}
