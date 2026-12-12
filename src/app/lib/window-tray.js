const { app, Menu, nativeImage, Tray } = require('electron')
const { readFileSync } = require('fs')
const { iconPath } = require('../common/runtime-constants')
const globalState = require('./glob-state')
const log = require('../common/log')

const closingWindows = new WeakSet()
const trays = new WeakMap()
const windowsWithTray = new Set()
let windowsTray

function loadTrayIcon () {
  if (process.platform !== 'win32') {
    return nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
  }
  const source = nativeImage.createFromBuffer(readFileSync(iconPath))
  const image = source.resize({ width: 16, height: 16 })
  image.addRepresentation({ buffer: source.resize({ width: 32, height: 32 }).toPNG(), scaleFactor: 2 })
  return image
}

function createTray (show, language) {
  let tray
  try {
    const image = loadTrayIcon()
    if (image.isEmpty()) return null
    tray = new Tray(image)
    const chinese = language === 'zh_cn'
    tray.setToolTip(app.getName())
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: chinese ? '显示窗口' : 'Show window', click: show },
      { label: chinese ? '退出' : 'Quit', click: () => app.quit() }
    ]))
    tray.on('click', show)
    return tray
  } catch (err) {
    tray?.destroy()
    log.error(err)
    return null
  }
}

exports.attachWindowsTray = (win, config) => {
  if (!windowsWithTray.has(win)) {
    windowsWithTray.add(win)
    win.once('closed', () => {
      windowsWithTray.delete(win)
      if (!windowsWithTray.size) {
        windowsTray?.destroy()
        windowsTray = undefined
      }
    })
  }
  if (!windowsTray) {
    windowsTray = createTray(() => {
      const current = globalState.get('win')
      const target = windowsWithTray.has(current) ? current : windowsWithTray.values().next().value
      exports.showWindow(target)
    }, config?.language)
  }
  return Boolean(windowsTray)
}

exports.closeWindowForExit = win => {
  closingWindows.add(win)
  try {
    win.close()
  } finally {
    closingWindows.delete(win)
  }
}

exports.showWindow = win => {
  if (!win || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  if (!win.isVisible()) win.show()
  win.focus()
}

exports.hideOnClose = (win, event) => {
  const config = globalState.get('config')
  if (!config?.closeToTray || globalState.get('quitting') || closingWindows.has(win)) {
    return false
  }
  if (process.platform === 'win32') {
    if (!exports.attachWindowsTray(win, config)) return false
  } else if (!trays.has(win)) {
    const tray = createTray(() => exports.showWindow(win), config.language)
    if (!tray) return false
    trays.set(win, tray)
    const destroyTray = () => {
      win.removeListener('show', destroyTray)
      win.removeListener('closed', destroyTray)
      trays.delete(win)
      tray.destroy()
    }
    win.once('show', destroyTray)
    win.once('closed', destroyTray)
  }
  event.preventDefault()
  win.hide()
  return true
}
