import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findComposer } from './composer.mjs'
import { dashboardUI } from './ui.mjs'

const mountKey = 'globalThis.__codexDashboardV1'

export function dreamState() {
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return null
  try {
    const state = readFileSync(join(process.env.LOCALAPPDATA, 'CodexDreamSkin', 'state.json'), 'utf8')
    const { port, codexVersion } = JSON.parse(state.replace(/^\uFEFF/, ''))
    if (Number.isInteger(port) && port >= 1 && port <= 65535) return { port, codexVersion }
  } catch {}
  return null
}

export async function dreamTargets(state = dreamState()) {
  if (!state) return []
  const { port } = state
  const response = await fetch('http://127.0.0.1:' + port + '/json/list', {
    redirect: 'error', signal: AbortSignal.timeout(1500),
  })
  const targets = await response.json()
  return targets.filter(target => {
    if (target.type !== 'page' || !/^[A-Za-z0-9._-]+$/.test(target.id)) return false
    try {
      const url = new URL(target.url)
      const socket = new URL(target.webSocketDebuggerUrl)
      const route = url.searchParams.get('initialRoute') ?? ''
      return url.protocol === 'app:' && url.host === '-' && url.pathname === '/index.html'
        && !route.startsWith('/avatar-overlay')
        && socket.href === 'ws://127.0.0.1:' + port + '/devtools/page/' + target.id
    } catch { return false }
  })
}

function evaluate(ws, id, expression) {
  return new Promise((resolve, reject) => {
    const finish = (error, value) => {
      clearTimeout(timer)
      ws.removeEventListener('message', message)
      ws.removeEventListener('close', closed)
      if (error) reject(error)
      else resolve(value)
    }
    const closed = () => finish(new Error('Codex window disconnected'))
    const message = event => {
      let reply
      try { reply = JSON.parse(event.data) } catch { return }
      if (reply.id !== id) return
      if (reply.error || reply.result?.exceptionDetails)
        finish(new Error('Codex renderer rejected the dashboard request'))
      else finish(null, reply.result?.result?.value)
    }
    const timer = setTimeout(() => finish(new Error('Codex window timed out')), 3000)
    ws.addEventListener('message', message)
    ws.addEventListener('close', closed, { once: true })
    try {
      ws.send(JSON.stringify({ id, method: 'Runtime.evaluate',
        params: { expression, returnByValue: true } }))
    } catch (error) { finish(error) }
  })
}

export async function withTarget(target, action) {
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Dream Skin connection timed out')), 2000)
      ws.addEventListener('open', () => { clearTimeout(timer); resolve() }, { once: true })
      ws.addEventListener('error', () => {
        clearTimeout(timer)
        reject(new Error('Dream Skin connection unavailable'))
      }, { once: true })
    })
    let id = 0
    return await action(expression => evaluate(ws, ++id, expression))
  } finally { ws.close() }
}

export async function attach(target, css, select, summarize, panelURL) {
  return withTarget(target, async run => {
    const probe = await run('(' + mountKey + ' ?? (' + dashboardUI.toString() + ')('
      + JSON.stringify(css) + ', true, ' + findComposer.toString() + ')).probe()')
    const selected = select(probe)
    const placement = await run('(' + mountKey + '?.update(' + JSON.stringify(summarize(selected)) + ','
      + JSON.stringify(panelURL) + '), ' + mountKey + '?.verify?.())')
    return { mounted: Boolean(probe.mounted), theme: probe.theme, selected,
      composerFound: Boolean(probe.composerFound), placement: placement ?? null }
  })
}

export async function detach(target) {
  return withTarget(target, run => run(mountKey + '?.dispose()'))
}
