import { randomBytes } from 'node:crypto'
import { chmodSync, mkdirSync, readFileSync, renameSync, unlinkSync, watch, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { attach, detach, dreamState, dreamTargets } from './dream.mjs'
import { SessionIndex, summarize } from './metrics.mjs'
import { dashboardUI } from './ui.mjs'
import { createUpdateFollower, dashboardVersion, refreshLocalPlugin } from './update.mjs'

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    'panel-only': { type: 'boolean' },
    'wait-for-codex': { type: 'boolean' },
    'follow-updates': { type: 'boolean' },
    port: { type: 'string', default: '46128' },
  },
})
const command = positionals[0] || 'serve'
const dataDir = process.env.CODEX_DASHBOARD_DATA ||
  join(process.env.LOCALAPPDATA || join(homedir(), '.local', 'state'), 'CodexUsageDashboard')
const stateFile = join(dataDir, 'dashboard.json')
const codexHome = process.env.CODEX_HOME || join(homedir(), '.codex')
const css = readFileSync(new URL('./dashboard.css', import.meta.url), 'utf8')
const localHost = '127.0.0.1'
const headers = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'",
}
const html = '<!doctype html><html><head><meta charset="utf-8">'
  + '<meta name="viewport" content="width=device-width,initial-scale=1">'
  + '<title>Codex Dashboard</title><style>html{color-scheme:light dark}body{margin:0;background:Canvas}</style>'
  + '</head><body><script src="ui.js" defer></script></body></html>'
const script = '(' + dashboardUI.toString() + ')(' + JSON.stringify(css) + ', false);'

function selectThread(sessions, probe) {
  return probe.candidates.find(id => sessions.has(id)) ?? null
}

async function serve() {
  const port = Number(values.port)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid port')
  const token = randomBytes(24).toString('hex')
  const prefix = '/' + token + '/'
  const index = new SessionIndex(codexHome)
  const autoStart = Boolean(values['wait-for-codex'])
  const loadedVersion = dashboardVersion()
  const updates = values['follow-updates']
    ? createUpdateFollower(join(dataDir, 'dashboard-update.json'), refreshLocalPlugin) : null
  let sessions = new Map()
  let integration = { mounted: false, theme: null, selected: null }
  let url
  let stop = false
  let scanError = false
  let scanAt = 0
  let logsChanged = true
  let waitingForCodex = autoStart
  let codexVersion = null
  let compatibility = { state: 'waiting-for-codex' }
  let timer
  let tickRunning
  let logTickQueued = false
  const watchers = new Map()
  const streams = new Set()
  const readLogs = () => !autoStart || !waitingForCodex || streams.size > 0

  function logChanged() {
    logsChanged = true
    if (stop || tickRunning || logTickQueued || !readLogs()) return
    clearTimeout(timer)
    logTickQueued = true
    timer = setTimeout(loop, 180)
  }

  function watchLogs() {
    for (const folder of ['sessions', 'archived_sessions']) {
      if (watchers.has(folder)) continue
      try {
        const watcher = watch(join(codexHome, folder), { recursive: true }, logChanged)
        watchers.set(folder, watcher)
        watcher.on('error', () => {
          watcher.close()
          watchers.delete(folder)
          logChanged()
        })
      } catch { /* The regular scan covers absent folders and unavailable file events. */ }
    }
  }

  function refreshSessions() {
    if (!logsChanged && Date.now() - scanAt < 4500) return
    logsChanged = false
    scanAt = Date.now()
    try {
      index.refresh()
      sessions = index.sessions()
      scanError = false
    } catch { scanError = true }
  }

  const stats = (id, includeThreads = true) => {
    const data = summarize(sessions, id)
    if (!includeThreads) delete data.threads
    return data
  }
  function panelStats(requested) {
    if (sessions.has(requested)) return stats(requested)
    const newest = [...sessions.values()].filter(session => !session.parent)
      .reduce((last, session) => !last || session.at > last.at ? session : last, null)?.id
    return stats(integration.selected ?? newest)
  }
  function publish() {
    const payloads = new Map()
    for (const stream of streams) {
      if (stream.res.destroyed || stream.res.writableNeedDrain) continue
      if (!payloads.has(stream.requested))
        payloads.set(stream.requested, JSON.stringify(panelStats(stream.requested)))
      const payload = payloads.get(stream.requested)
      const now = Date.now()
      if (payload !== stream.payload) {
        stream.res.write('data: ' + payload + '\n\n')
        stream.payload = payload
        stream.sentAt = now
      } else if (now - stream.sentAt >= 15_000) {
        stream.res.write(': keep-alive\n\n')
        stream.sentAt = now
      }
    }
  }
  const server = createServer((req, res) => {
    const send = (status, type, body = '') => {
      res.writeHead(status, { ...headers, 'Content-Type': type })
      res.end(body)
    }
    const json = data => send(200, 'application/json; charset=utf-8', JSON.stringify(data))
    if (req.headers.host !== new URL(url).host || !req.url.startsWith(prefix))
      return send(404, 'text/plain')
    const parsed = new URL(req.url, url)
    const page = parsed.pathname.slice(prefix.length)
    if (req.method === 'GET') {
      if (page === '') return send(200, 'text/html; charset=utf-8', html)
      if (page === 'ui.js') return send(200, 'text/javascript; charset=utf-8', script)
      if (page === 'status') return json({ running: true, sessions: sessions.size, scanError,
        mounted: integration.mounted, theme: integration.theme, selected: Boolean(integration.selected),
        panelOnly: Boolean(values['panel-only']), autoStart, waitingForCodex,
        codexVersion, pluginVersion: loadedVersion, followUpdates: Boolean(updates),
        update: updates?.status ?? null, compatibility, live: { watchedFolders: watchers.size, panels: streams.size } })
      if (page === 'data') {
        refreshSessions()
        return json(panelStats(parsed.searchParams.get('thread')))
      }
      if (page === 'events') {
        if (streams.size >= 16) return send(503, 'text/plain')
        const stream = { res, requested: parsed.searchParams.get('thread'), payload: null, sentAt: 0 }
        res.writeHead(200, { ...headers, 'Content-Type': 'text/event-stream; charset=utf-8' })
        streams.add(stream)
        res.on('close', () => streams.delete(stream))
        refreshSessions()
        publish()
        return
      }
    }
    if (req.method === 'POST' && page === 'stop' && !req.headers.origin) {
      send(202, 'text/plain')
      void shutdown()
      return
    }
    return send(404, 'text/plain')
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen({ host: localHost, port, exclusive: true }, resolve)
  })
  url = 'http://' + localHost + ':' + server.address().port + prefix
  const temp = stateFile + '.' + process.pid
  try {
    mkdirSync(dataDir, { recursive: true, mode: 0o700 })
    writeFileSync(temp, JSON.stringify({ url }), { mode: 0o600, flag: 'wx' })
    renameSync(temp, stateFile)
    if (process.platform !== 'win32') chmodSync(stateFile, 0o600)
  } catch (error) {
    server.close()
    try { unlinkSync(temp) } catch {}
    throw error
  }
  console.log(url)

  async function tick() {
    watchLogs()
    if (readLogs()) refreshSessions()
    publish()
    if (values['panel-only'] || stop) return
    const dream = dreamState()
    let targets
    try { targets = await dreamTargets(dream) } catch { targets = [] }
    codexVersion = targets.length && typeof dream?.codexVersion === 'string' ? dream.codexVersion : null
    waitingForCodex = autoStart && targets.length === 0
    if (autoStart && !waitingForCodex) refreshSessions()
    const attached = await Promise.allSettled(targets.map(target => attach(target, css,
      probe => selectThread(sessions, probe), id => stats(id, false), url)))
    const successes = attached.filter(result => result.status === 'fulfilled').map(result => result.value)
    integration = successes.find(result => result.mounted && result.selected)
      || successes.find(result => result.mounted) || { mounted: false, theme: null, selected: null }
    publish()
    const placement = integration.placement || successes.find(result => result.placement)?.placement
    compatibility = placement ? { state: 'verified', placement } : {
      state: !targets.length ? 'waiting-for-codex'
        : successes.length && !successes.some(result => result.composerFound) ? 'waiting-for-composer'
          : 'unverified',
    }
    if (updates && codexVersion) {
      const version = dashboardVersion()
      const check = updates.check(codexVersion, version, version === loadedVersion ? placement : null)
      if (version && version !== loadedVersion) {
        void Promise.resolve(check).then(result => {
          if (result !== 'refreshed' || stop) return
          process.exitCode = 75
          void shutdown()
        })
      }
    }
  }

  async function loop() {
    logTickQueued = false
    tickRunning = tick()
    try { await tickRunning } finally {
      tickRunning = null
      if (!stop) {
        logTickQueued = logsChanged && readLogs()
        timer = setTimeout(loop, logTickQueued ? 180 : 2500)
      }
    }
  }

  async function shutdown() {
    if (stop) return
    stop = true
    clearTimeout(timer)
    for (const watcher of watchers.values()) watcher.close()
    for (const stream of streams) stream.res.end()
    await tickRunning
    if (!values['panel-only']) {
      try { await Promise.allSettled((await dreamTargets()).map(detach)) }
      catch { /* The renderer lease removes the dashboard if the window is unreachable. */ }
    }
    try {
      if (JSON.parse(readFileSync(stateFile, 'utf8')).url === url) unlinkSync(stateFile)
    } catch {}
    server.close()
    server.closeAllConnections()
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  await loop()
}

async function client() {
  const saved = JSON.parse(readFileSync(stateFile, 'utf8')).url
  const url = new URL(saved)
  if (url.protocol !== 'http:' || url.hostname !== localHost || url.username || url.password
    || !url.port || !/^\/[a-f0-9]{48}\/$/.test(url.pathname) || url.hash || url.search)
    throw new Error('Invalid dashboard state')
  const request = (route, options = {}) => fetch(new URL(route, url), {
    ...options, redirect: 'error', signal: AbortSignal.timeout(4000),
  })
  if (command === 'stop') {
    const result = await request('stop', { method: 'POST' })
    if (!result.ok) throw new Error('Could not stop dashboard')
    return
  }
  const response = await request('status')
  if (!response.ok) throw new Error('Dashboard unavailable')
  if (command === 'url') console.log(url.href)
  else console.log(JSON.stringify(await response.json()))
}

try {
  if (command === 'serve') await serve()
  else if (['status', 'url', 'stop'].includes(command)) await client()
  else throw new Error('Use serve, status, url or stop')
} catch (error) {
  console.error(command === 'serve' ? error.message : 'Dashboard is not running or could not be reached.')
  process.exitCode = 1
}
