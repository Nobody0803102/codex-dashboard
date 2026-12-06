export function dashboardUI(css, inline, findComposer) {
  const catalog = {
    en: ['Codex Dashboard', 'Speed', 'Cache', 'Context', 'Usage', 'Quota', 'Estimated throughput',
      'Weighted session', 'Latest response', 'Model elapsed', 'Last turn tools', 'First token', 'Cached input',
      'Input', 'Output', 'Total', 'Selected thread', 'Delegated', 'Today', 'This week', 'This month',
      'No local reading yet', '5 hours', '7 days', 'Remaining', 'Resets', 'Snapshot', 'Refresh pending',
      'Context window', 'Account history · UTC+8', 'Open full dashboard', 'Model breakdown',
      'Current or most recent thread', 'Local thread', 'Language', 'Model timing includes request latency.',
      'Usage is based on locally observed logs.', 'Waiting for Codex Dashboard', 'Generating', 'Details',
      'Dashboard offline. Reopen it from the launcher.'],
    'zh-CN': ['Codex 用量仪表盘', '速度', '缓存', '上下文', '用量', '配额', '估算吞吐量',
      '会话加权速度', '最近一次响应', '模型耗时', '最近一轮工具耗时', '首 Token 延迟', '缓存输入',
      '输入', '输出', '总计', '当前会话', '子代理', '今天', '本周', '本月',
      '暂无本地数据', '5 小时', '7 天', '剩余', '重置', '采样', '等待新采样',
      '上下文窗口', '账户历史 · UTC+8', '打开完整面板', '按模型统计',
      '当前或最近会话', '本地会话', '语言', '模型耗时包含请求延迟。',
      '用量来自本地可见的会话日志。', '等待 Codex Dashboard', '生成中', '详情',
      '面板已离线，请通过启动脚本重新打开。'],
    'zh-TW': ['Codex 用量儀表板', '速度', '快取', '上下文', '用量', '配額', '估算吞吐量',
      '對話加權速度', '最近一次回應', '模型耗時', '最近一輪工具耗時', '首 Token 延遲', '快取輸入',
      '輸入', '輸出', '總計', '目前對話', '子代理', '今天', '本週', '本月',
      '暫無本機資料', '5 小時', '7 天', '剩餘', '重設', '採樣', '等待新採樣',
      '上下文視窗', '帳戶歷史 · UTC+8', '開啟完整面板', '依模型統計',
      '目前或最近對話', '本機對話', '語言', '模型耗時包含請求延遲。',
      '用量來自本機可見的對話記錄。', '等待 Codex Dashboard', '產生中', '詳細資料',
      '面板已離線，請透過啟動指令重新開啟。'],
  }
  let locale
  try { locale = localStorage.getItem('codex-dashboard-language') } catch {}
  locale = Object.hasOwn(catalog, locale) ? locale
    : /^zh-(TW|HK|Hant)/i.test(navigator.language) ? 'zh-TW'
      : /^zh/i.test(navigator.language) ? 'zh-CN' : 'en'
  const t = index => catalog[locale][index]
  const nf = (value, max = 0) => value == null ? '—' :
    new Intl.NumberFormat(locale, { maximumFractionDigits: max }).format(value)
  const percent = value => value == null ? '—' : nf(value, 1) + '%'
  const speed = value => value == null ? '—' : nf(value, 1) + ' tok/s'
  const time = value => value == null ? '—' : nf(value / 1000, 2) + ' s'
  const date = value => value == null ? '—' : new Intl.DateTimeFormat(locale, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(value)
  const el = (tag, className, label) => {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (label != null) node.textContent = label
    return node
  }
  const host = el('div')
  host.id = 'codex-dashboard-widget-v1'
  const shadow = host.attachShadow({ mode: 'open' })
  const style = el('style', null, css)
  const shell = el('section', inline ? 'inline' : 'standalone')
  const bar = el('div', 'bar')
  const panel = el('div', 'panel')
  panel.id = 'dashboard-details'
  panel.hidden = inline
  const topLayer = inline && typeof panel.showPopover === 'function'
  if (topLayer) panel.setAttribute('popover', 'manual')
  shell.append(bar, panel)
  shadow.append(style, shell)

  let snapshot
  let snapshotSignature
  let offline = false
  let pageURL
  let tab = 0
  let pinned = false
  let hideTimer
  let picked = ''
  let lease
  let mountMode = ''
  let mountRow
  let mountFooter
  let forceCompact = false
  let connectStream
  const resize = inline ? new ResizeObserver(() => {
    shell.classList.toggle('compact', forceCompact || (mountFooter?.clientWidth ?? 0) < 565)
    position()
  }) : null
  const icons = ['↗', '◈', '◉', '▤', '◷']
  const tabLabels = [1, 2, 3, 4, 5]
  const keys = ['speed', 'cache', 'context', 'usage', 'quota']
  const stripButtons = []
  const tabs = []
  const stripValues = []
  const heading = el('h2')
  const state = el('span', 'state')
  const link = el('a', 'link')
  link.target = '_blank'
  link.rel = 'noopener noreferrer'
  const title = el('div', 'heading')
  title.append(heading, state)
  if (inline) title.append(link)
  panel.append(title)
  const thread = el('select', 'select')
  if (!inline) {
    thread.onchange = () => { picked = thread.value; connectStream() }
    panel.append(thread)
  }

  const nav = el('div', 'tabs')
  nav.setAttribute('role', 'tablist')
  const body = el('div', 'content')
  body.id = 'dashboard-tab-content'
  body.setAttribute('role', 'tabpanel')
  panel.append(nav, body)
  const footer = el('div', 'foot')
  const languageLabel = el('span', 'language-label')
  languageLabel.id = 'dashboard-language-label'
  const languages = el('div', 'languages')
  languages.setAttribute('role', 'group')
  languages.setAttribute('aria-labelledby', languageLabel.id)
  const languageButtons = new Map()
  for (const [key, label] of [['en', 'English'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文']]) {
    const button = el('button', 'language-option', label)
    button.type = 'button'
    button.lang = key
    button.dataset.language = key
    button.onclick = () => {
      clearTimeout(hideTimer)
      if (inline) pinned = true
      locale = key
      try { localStorage.setItem('codex-dashboard-language', locale) } catch {}
      render()
    }
    languageButtons.set(key, button)
    languages.append(button)
  }
  footer.append(languageLabel, languages)
  panel.append(footer)

  function position() {
    if (!inline || panel.hidden || !host.isConnected) return
    const rect = bar.getBoundingClientRect()
    const h = panel.offsetHeight
    const width = panel.offsetWidth
    panel.style.left = Math.max(10, Math.min(rect.right - width, innerWidth - width - 10)) + 'px'
    panel.style.top = (rect.top >= h + 12 || innerHeight - rect.bottom < h + 12
      ? Math.max(10, rect.top - h - 8) : rect.bottom + 8) + 'px'
  }
  function activate(index, pin = false) {
    clearTimeout(hideTimer)
    tab = index
    if (inline) {
      pinned = pin || pinned
      panel.hidden = false
      if (topLayer && !panel.matches(':popover-open')) panel.showPopover()
    }
    render()
  }
  function close() {
    if (!inline) return
    pinned = false
    if (topLayer && panel.matches(':popover-open')) panel.hidePopover()
    panel.hidden = true
    stripButtons.forEach(b => b.setAttribute('aria-expanded', 'false'))
  }
  function delayHide() {
    clearTimeout(hideTimer)
    if (!pinned) hideTimer = setTimeout(close, 200)
  }
  for (let i = 0; i < keys.length; i++) {
    if (!inline || i < 4) {
      const button = el('button', 'metric')
      button.type = 'button'
      const icon = el('span', 'icon', icons[i])
      icon.setAttribute('aria-hidden', 'true')
      const value = el('span', 'value')
      button.append(icon, value)
      button.onclick = () => inline && pinned && tab === i ? close() : activate(i, true)
      if (inline) {
        button.setAttribute('aria-controls', panel.id)
        button.onpointerenter = event => { if (event.pointerType !== 'touch' && !pinned) activate(i) }
      }
      bar.append(button)
      stripButtons.push(button)
      stripValues.push(value)
    }
    const button = el('button', 'tab')
    button.type = 'button'
    button.id = 'dashboard-tab-' + keys[i]
    button.setAttribute('role', 'tab')
    button.setAttribute('aria-controls', body.id)
    button.onclick = () => activate(i, true)
    button.onkeydown = event => {
      const next = { ArrowLeft: (i + 4) % 5, ArrowRight: (i + 1) % 5, Home: 0, End: 4 }[event.key]
      if (next == null) return
      event.preventDefault()
      activate(next, true)
      tabs[next].focus()
    }
    tabs.push(button)
    nav.append(button)
  }
  if (inline) {
    shell.onpointerleave = delayHide
    bar.onpointerleave = delayHide
    panel.onpointerleave = delayHide
    panel.onpointerenter = () => clearTimeout(hideTimer)
    const outside = event => { if (!event.composedPath().includes(host)) close() }
    const escape = event => {
      if (event.key !== 'Escape' || panel.hidden) return
      const focused = shadow.activeElement
      close()
      if (focused && panel.contains(focused)) stripButtons[Math.min(tab, stripButtons.length - 1)].focus()
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', escape)
    window.addEventListener('resize', position)
    host.dispose = () => {
      clearTimeout(lease)
      clearTimeout(hideTimer)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', escape)
      window.removeEventListener('resize', position)
      resize.disconnect()
      if (globalThis.__codexDashboardV1 === host) delete globalThis.__codexDashboardV1
      host.remove()
    }
  }

  const line = (label, value) => {
    const row = el('div', 'line')
    row.append(el('span', null, label), el('strong', null, value))
    body.append(row)
  }
  const section = label => body.append(el('h3', null, label))
  const note = label => body.append(el('p', 'note', label))
  const meter = value => {
    const item = el('progress')
    item.max = 100
    item.value = Math.min(100, Math.max(0, value))
    item.setAttribute('aria-label', tab === 4 ? t(24) : t(tabLabels[tab]))
    body.append(item)
  }
  function render() {
    const s = snapshot
    const hasThread = Boolean(s?.selected)
    const u = s?.usage
    const mainQuota = (s?.quota ?? []).filter(q => q.id === 'codex')
    const fallbackQuota = mainQuota.length ? mainQuota : s?.quota ?? []
    const values = [speed(s?.speed.average), percent(s?.cache.percent), percent(s?.context?.percent),
      hasThread ? nf(u.total) : '—', fallbackQuota.length
        ? fallbackQuota.map(q => q.expired ? '—' : percent(q.remaining)).join(' / ') : '—']
    for (let i = 0; i < stripButtons.length; i++) {
      stripValues[i].textContent = values[i]
      stripButtons[i].setAttribute('aria-label', t(tabLabels[i]) + ' ' + values[i])
      if (inline) stripButtons[i].setAttribute('aria-expanded', String(!panel.hidden && i === tab))
    }
    if (inline && panel.hidden) return
    heading.textContent = t(0)
    state.textContent = offline ? t(40) : !s ? t(37) : s.running ? t(38) : s.model || ''
    link.textContent = t(30)
    if (pageURL) link.href = pageURL
    else link.removeAttribute('href')
    languageLabel.textContent = t(34)
    for (const [language, button] of languageButtons)
      button.setAttribute('aria-pressed', String(locale === language))
    for (let i = 0; i < tabs.length; i++) {
      tabs[i].textContent = t(tabLabels[i])
      tabs[i].tabIndex = i === tab ? 0 : -1
      tabs[i].setAttribute('aria-selected', String(i === tab))
    }
    body.setAttribute('aria-labelledby', tabs[tab].id)
    if (!inline && document.activeElement !== thread && shadow.activeElement !== thread) {
      thread.replaceChildren()
      const automatic = el('option', null, t(32))
      automatic.value = ''
      thread.append(automatic)
      for (const item of s?.threads ?? []) {
        const option = el('option', null, (item.model || t(33)) + ' · ' + date(item.at) + ' · ' + item.id.slice(-6))
        option.value = item.id
        thread.append(option)
      }
      thread.value = picked
      thread.setAttribute('aria-label', t(33))
    }
    const scroll = body.scrollTop
    body.replaceChildren()
    if (tab === 0) {
      section(t(6))
      line(t(7), speed(s?.speed.average))
      line(t(8), speed(s?.speed.latest))
      line(t(9), time(s?.speed.modelMs))
      line(t(10), time(s?.speed.tools))
      line(t(11), time(s?.speed.ttft))
      note(t(35))
    } else if (tab === 1) {
      line(t(2), values[1])
      if (s?.cache.percent != null) meter(s.cache.percent)
      line(t(12), hasThread ? nf(u.cached) : '—')
      line(t(13), hasThread ? nf(u.input) : '—')
      if (u?.agents) line(t(17), nf(u.delegated.cached) + ' / ' + nf(u.delegated.input))
    } else if (tab === 2) {
      line(t(3), values[2])
      if (s?.context) {
        meter(s.context.percent)
        line(t(28), nf(s.context.used) + ' / ' + nf(s.context.limit))
        line(t(26), date(s.context.at))
      }
      showQuotas(fallbackQuota)
    } else if (tab === 3) {
      line(t(15), hasThread ? nf(u.total) : '—')
      line(t(13), hasThread ? nf(u.input) : '—')
      line(t(14), hasThread ? nf(u.output) : '—')
      line(t(16), hasThread ? nf(u.local.total) : '—')
      if (u?.agents) line(t(17) + ' (' + nf(u.agents) + ')', nf(u.delegated.total))
      section(t(29))
      for (const [i, key] of ['day', 'week', 'month'].entries()) line(t(i + 18), nf(s?.history[key].total))
      if (u?.models.length) {
        section(t(31))
        for (const [name, counts] of u.models) line(name || '—', nf(counts.total))
      }
      note(t(36))
    } else showQuotas(s?.quota ?? [])
    body.scrollTop = scroll
    position()
  }

  function showQuotas(quotas) {
    section(t(5))
    if (!quotas.length) note(t(21))
    for (const q of quotas) {
      const duration = q.minutes === 300 ? t(22) : q.minutes === 10080 ? t(23)
        : q.minutes ? nf(q.minutes / 60, 1) + ' h' : t(5)
      line((q.id === 'codex' ? '' : q.name + ' · ') + duration,
        q.expired ? t(27) : percent(q.remaining))
      if (!q.expired) meter(q.remaining)
      note(t(25) + ' ' + date(q.reset) + ' · ' + t(26) + ' ' + date(q.at))
    }
  }

  function isInteractive() {
    if (!host.isConnected) return false
    return stripButtons.every(button => {
      const rect = button.getBoundingClientRect()
      if (!rect.width || !rect.height) return false
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      return document.elementFromPoint(x, y) === host && button.contains(shadow.elementFromPoint(x, y))
    })
  }

  host.verify = () => isInteractive() ? mountMode : null

  host.probe = () => {
    const { placements, candidates, composerFound } = findComposer(document)
    const theme = document.documentElement.dataset.dreamSkin ?? null
    host.toggleAttribute('data-codex-dashboard-theme', theme === 'active')
    host.dataset.codexDashboardAppearance = document.documentElement.dataset.theme ?? ''
    if (!host.isConnected || !placements.some(item => item.node === mountRow && item.placement === mountMode)) {
      host.remove()
      resize.disconnect()
      mountRow = null
      mountFooter = null
      mountMode = ''
      forceCompact = false
      close()
      for (const { placement, node, measure } of placements) {
        host.dataset.codexDashboardPlacement = placement
        shell.classList.toggle('compact', measure.clientWidth < 565)
        if (placement === 'composer-row') node.before(host)
        else node.prepend(host)
        if (!isInteractive()) {
          shell.classList.add('compact')
          if (!isInteractive()) { host.remove(); continue }
          forceCompact = measure.clientWidth >= 565
        }
        mountRow = node
        mountFooter = measure
        mountMode = placement
        resize.observe(measure)
        break
      }
    }
    return { candidates, mounted: host.isConnected && Boolean(mountMode), theme, composerFound }
  }
  host.update = (data, url) => {
    const signature = inline ? JSON.stringify(data) : null
    const changed = !inline || offline || signature !== snapshotSignature || pageURL !== url
    snapshot = data
    snapshotSignature = signature
    offline = false
    pageURL = url
    if (inline) {
      clearTimeout(lease)
      lease = setTimeout(() => host.dispose(), 25_000)
    }
    if (changed) render()
  }

  if (inline) {
    globalThis.__codexDashboardV1?.dispose()
    globalThis.__codexDashboardV1 = host
  } else {
    document.body.append(host)
    render()
    let connection
    connectStream = () => {
      connection?.close()
      const selection = picked
      const current = new EventSource('events' + (selection ? '?thread=' + encodeURIComponent(selection) : ''))
      connection = current
      current.onmessage = event => {
        if (current !== connection) return
        const data = JSON.parse(event.data)
        if (selection && data.selected !== selection) {
          picked = ''
          connectStream()
        }
        host.update(data, null)
      }
      current.onerror = () => {
        if (current !== connection || offline) return
        offline = true
        snapshot = undefined
        render()
      }
    }
    connectStream()
  }
  return host
}
