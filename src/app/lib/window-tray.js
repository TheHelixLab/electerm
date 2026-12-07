const { app, Menu, nativeImage, Tray } = require('electron')
const { iconPath } = require('../common/runtime-constants')
const globalState = require('./glob-state')
const log = require('../common/log')

const closingWindows = new WeakSet()
const trays = new WeakMap()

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
  if (!trays.has(win)) {
    let tray
    try {
      const image = nativeImage.createFromPath(iconPath)
      if (image.isEmpty()) return false
      tray = new Tray(image.resize({ width: 16, height: 16 }))
      const show = () => exports.showWindow(win)
      const chinese = config.language === 'zh_cn'
      tray.setToolTip(app.getName())
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: chinese ? '显示窗口' : 'Show window', click: show },
        { label: chinese ? '退出' : 'Quit', click: () => app.quit() }
      ]))
      tray.on('click', show)
      trays.set(win, tray)
      const destroyTray = () => {
        win.removeListener('show', destroyTray)
        win.removeListener('closed', destroyTray)
        trays.delete(win)
        tray.destroy()
      }
      win.once('show', destroyTray)
      win.once('closed', destroyTray)
    } catch (err) {
      tray?.destroy()
      log.error(err)
      return false
    }
  }
  event.preventDefault()
  win.hide()
  return true
}
