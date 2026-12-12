const { app } = require('electron')
const { existsSync } = require('fs')
const { open } = require('fs/promises')
const { dirname, join } = require('path')
const LocalhostClient = require('./localhost-client')
const pm2Workspace = require('./pm2-workspace')

const windowsDesktop = process.platform === 'win32' && ['x64', 'arm64'].includes(process.arch)
const developmentRoot = join(__dirname, '../../..')
const resources = app.isPackaged ? process.resourcesPath : join(developmentRoot, 'work', 'desktop-workspaces', process.arch)
const helper = join(resources, 'electerm-localhost.exe')
const pm2Script = join(resources, 'pm2-setup.ps1')
const marker = join(dirname(app.getPath('exe')), 'electerm-ezpm2gui.enabled')
const localhostOps = new Set([
  'snapshot', 'listeners', 'logs', 'scanFolder', 'addProject', 'editProject', 'addService', 'editService',
  'removeProject', 'removeService',
  'start', 'stop', 'restart', 'startAll', 'stopAll', 'previewImport', 'confirmImport', 'cancelImport', 'setSecret'
])

let client
let shuttingDown = false
let shutdownComplete = false

function features () {
  return {
    localhost: windowsDesktop && existsSync(helper),
    ezpm2gui: windowsDesktop && app.isPackaged && existsSync(marker) && existsSync(pm2Script)
  }
}

function sidebarConfig (config, availability) {
  const added = Array.isArray(config.desktopWorkspaceIconsAdded) ? config.desktopWorkspaceIconsAdded : []
  const newlyAvailable = Object.keys(availability).filter(key => availability[key] && !added.includes(key))
  if (!newlyAvailable.length) return {}
  const icons = config.leftSideBarIcons
  return {
    leftSideBarIcons: Array.isArray(icons) && icons.length ? [...new Set([...icons, ...newlyAvailable])] : [],
    desktopWorkspaceIconsAdded: [...added, ...newlyAvailable]
  }
}

async function localhost (request) {
  if (!localhostOps.has(request.op)) throw new Error('Unsupported localhost operation')
  if (shuttingDown) throw new Error('localhost is shutting down')
  if (request.op === 'previewImport') {
    const file = await open(request.file, 'r')
    try {
      const maxSize = 512 * 1024
      const buffer = Buffer.alloc(maxSize + 1)
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
      if (bytesRead > maxSize) throw new Error('The localhost project file exceeds 512 KiB')
      request = { op: request.op, folder: request.folder, yaml: buffer.subarray(0, bytesRead).toString('utf8') }
    } finally {
      await file.close()
    }
  }
  if (!client) {
    const active = new LocalhostClient(helper, join(app.getPath('userData'), 'localhost'))
    client = active
    active.closed.then(() => {
      if (client === active) client = null
    })
  }
  return client.call(request)
}

function installQuitHandler () {
  app.on('will-quit', event => {
    if (shutdownComplete || (!client && !shuttingDown)) return
    event.preventDefault()
    if (shuttingDown) return
    shuttingDown = true
    client.close().finally(() => {
      shutdownComplete = true
      app.quit()
    })
  })
}

async function handle (workspace, request) {
  if (!['localhost', 'ezpm2gui'].includes(workspace) || !features()[workspace]) {
    throw new Error('This desktop workspace is unavailable')
  }
  if (!request || typeof request !== 'object') throw new Error('Invalid desktop workspace request')
  if (workspace === 'localhost') return localhost(request)
  return pm2Workspace(pm2Script, request)
}

module.exports = { features, sidebarConfig, installQuitHandler, handle }
