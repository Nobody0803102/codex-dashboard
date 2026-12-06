// This function is serialized into the Codex renderer. Keep its selectors and helpers self-contained.
export function findComposer(doc) {
  const empty = { placements: [], candidates: [], composerFound: false }
  const visible = node => Boolean(node?.getClientRects().length)
  const composerRoot = '[data-codex-composer-root], [data-testid="chat-composer"], [data-testid="message-composer"], [data-testid="composer"]'
  const toolbarSelector = '[role="toolbar"], [data-composer-toolbar], [data-ds-part="composer-toolbar"], [data-testid="composer-toolbar"]'
  const editors = [...doc.querySelectorAll('[contenteditable="true"], textarea')].filter(visible)
  const scopes = new Map()
  for (const editor of editors) {
    const legacy = editor.closest('[class*="ComposerLayoutFooter-"]')
    const scope = editor.closest(composerRoot) || editor.closest('[data-thread-find-composer]') ||
      editor.closest('form:has(button[data-testid="send-message"], button[data-testid="send-button"])') || legacy
    if (scope && !scopes.has(scope)) scopes.set(scope, { editor, legacy, scope })
  }
  if (!scopes.size) return empty
  const known = [...scopes.values()].filter(entry => entry.legacy)
  const detected = known.find(entry => entry.editor.closest('[data-thread-find-composer]')) ||
    (known.length === 1 ? known[0] : scopes.size === 1 ? scopes.values().next().value : null)
  if (!detected) return { ...empty, composerFound: true }

  const { editor, legacy, scope } = detected
  const placements = []
  function add(placement, node, measure) {
    if (node && visible(node) && !placements.some(item => item.node === node)) {
      placements.push({ placement, node, measure })
    }
  }

  if (legacy) {
    const right = [...legacy.children].find(node => node.classList.contains('col-start-3'))
    const model = [...(right?.querySelectorAll('button[aria-haspopup="menu"]') ?? [])].find(visible)
    const row = model?.parentElement?.classList.contains('flex') ? model.parentElement :
      right?.querySelector('div.flex.items-center.justify-end') ??
        [...legacy.children].find(node => node.classList.contains('col-start-1'))?.firstElementChild
    add('native', row, legacy)
  }

  for (const toolbar of scope.querySelectorAll(toolbarSelector)) {
    if (toolbar.contains(editor) || editor.contains(toolbar) || !toolbar.querySelector('button')) continue
    const style = doc.defaultView.getComputedStyle(toolbar)
    if (['flex', 'inline-flex'].includes(style.display) && style.flexDirection.startsWith('row'))
      add('toolbar', toolbar, scope)
  }

  // A separate row can be inserted next to a recognized composer in a vertical layout.
  let container = scope.parentElement
  let style = container && doc.defaultView.getComputedStyle(container)
  while (style?.display === 'contents' && container.parentElement) {
    container = container.parentElement
    style = doc.defaultView.getComputedStyle(container)
  }
  if (container && container !== doc.body && container !== doc.documentElement &&
    (style.display === 'block' || (style.display === 'flex' && style.flexDirection === 'column'))) {
    add('composer-row', scope, scope)
  }

  const uuid = /[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/i
  const candidates = [...new Set([...scope.querySelectorAll('[data-above-composer-conversation-id]')]
    .map(node => node.getAttribute('data-above-composer-conversation-id')?.match(uuid)?.[0])
    .filter(Boolean))]
  return { placements, candidates, composerFound: true }
}
