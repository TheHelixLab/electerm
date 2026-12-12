/**
 * customizable icons for the far-left sidebar.
 *
 * `text` is a locale key passed to window.translate. The "about",
 * "hide sidebar" and "file transfer" icons are intentionally excluded —
 * they are always visible / conditionally rendered and not part of the
 * customizable set.
 *
 * order of `leftSidebarIconOptions` is the default order shown in the sidebar.
 */
export const workspaceSidebarIcons = [
  { id: 'localTerminal', text: 'Local terminal', zh: '本地终端' },
  { id: 'markdownNotes', text: 'Markdown notes', zh: 'Markdown 笔记' },
  { id: 'ezpm2gui', text: 'ezpm2gui', feature: 'ezpm2gui' },
  { id: 'localhost', text: 'localhost', feature: 'localhost' }
]

export function leftSidebarIconLabel ({ text, zh, feature }) {
  if (feature) return text
  if (!zh) return window.translate(text)
  return window.store.config.language === 'zh_cn' ? zh : text
}

export function isSidebarIconAvailable ({ feature, zh }) {
  if (feature) return Boolean(window.store?.workspaceFeatures?.[feature])
  return !window.et.isWebApp || !zh
}

export const leftSidebarIconOptions = [
  { id: 'newBookmark', text: 'newBookmark' },
  { id: 'quickConnect', text: 'quickConnect' },
  { id: 'bookmarks', text: 'bookmarks' },
  { id: 'terminalThemes', text: 'terminalThemes' },
  { id: 'setting', text: 'setting' },
  { id: 'settingSync', text: 'settingSync' },
  { id: 'widgets', text: 'widgets' },
  ...workspaceSidebarIcons
]

// default ordered list of icon ids — mirrors the order above
export const defaultLeftSideBarIcons = leftSidebarIconOptions.map(o => o.id)

// valid ids, for sanitizing persisted/synced config
export const leftSidebarIconIds = new Set(leftSidebarIconOptions.map(o => o.id))

/**
 * returns a clean, ordered list of icon ids from a possibly-untrusted value:
 * unknown ids dropped, missing default ids left to the user's choice.
 */
export function normalizeLeftSideBarIcons (value) {
  if (!Array.isArray(value) || !value.length) {
    return leftSidebarIconOptions.filter(option => !option.feature || isSidebarIconAvailable(option)).map(option => option.id)
  }
  return value.filter(id => leftSidebarIconIds.has(id))
}
