const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { createHash, randomUUID } = require('node:crypto')

const digest = data => createHash('sha256').update(data).digest('hex')
const saves = new Set()

// invalid file/folder names: windows has the long reserved list, posix only
// forbids the path separator (path.join below does the real separator work)
const invalidName = process.platform === 'win32'
  ? /[<>:"/\\|?*]|[. ]$|^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i
  : /\//

function validateName (name) {
  if (typeof name !== 'string' || !name.trim() || name === '.' || name === '..' ||
      name.includes('\0') || invalidName.test(name)) throw new Error('Invalid name')
}

async function roots () {
  if (process.platform !== 'win32') return [os.homedir()]
  const drives = Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', letter => letter + ':\\')
  const available = await Promise.all(drives.map(async drive => {
    try {
      const dir = await fs.opendir(drive)
      await dir.close()
      return drive
    } catch {
      return null
    }
  }))
  return available.filter(Boolean)
}

async function list (directory) {
  const contents = await fs.readdir(directory, { withFileTypes: true })
  const entries = await Promise.all(contents.map(async entry => {
    const fullPath = path.join(directory, entry.name)
    const stat = entry.isSymbolicLink() ? await fs.stat(fullPath).catch(() => null) : entry
    if (!stat || (!stat.isDirectory() && !stat.isFile())) return null
    return { name: entry.name, path: fullPath, directory: stat.isDirectory() }
  }))
  return entries.filter(Boolean).sort((a, b) =>
    Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name)
  )
}

async function create (directory, name, folder) {
  validateName(name)
  const fullPath = path.join(directory, name)
  if (folder) await fs.mkdir(fullPath)
  else await fs.writeFile(fullPath, '', { flag: 'wx' })
  return fullPath
}

// rename a file or folder within its own directory; the new name must not
// collide, so an existing target never gets silently overwritten
async function rename (oldPath, name) {
  validateName(name)
  const newPath = path.join(path.dirname(oldPath), name)
  const sameEntry = pathKeyOf(oldPath) === pathKeyOf(newPath)
  if (oldPath === newPath) return { path: oldPath, target: await fs.realpath(oldPath) }
  // check-then-act, but the final rename is the authority: entries created in
  // between surface as an fs error instead of a silent overwrite. A case-only
  // rename on a case-insensitive filesystem resolves to the old entry itself,
  // so the collision check is skipped there and fs.rename does the real work.
  await fs.lstat(oldPath)
  if (!sameEntry) {
    // any existing entry blocks the rename — files, folders, either kind
    const occupied = await fs.lstat(newPath).then(() => true, error => {
      if (error.code === 'ENOENT') return false
      throw error
    })
    if (occupied) throw new Error('An entry with this name already exists')
  }
  // windows keeps a directory busy while it (or anything under it) is the
  // process cwd; surface that as a clear error instead of EPERM
  if (process.platform === 'win32' && (await fs.stat(oldPath)).isDirectory()) {
    const oldReal = await fs.realpath(oldPath).catch(() => '')
    const cwdReal = await fs.realpath(process.cwd()).catch(() => '')
    if (oldReal && cwdReal && (cwdReal === oldReal || cwdReal.startsWith(oldReal + path.sep))) {
      throw new Error('The folder is in use by the app')
    }
  }
  await fs.rename(oldPath, newPath)
  return { path: newPath, target: await fs.realpath(newPath) }
}

// the renderer keys tabs by path, case-insensitively on windows
function pathKeyOf (p) {
  return process.platform === 'win32' ? p.toLowerCase() : p
}

async function read (file) {
  const target = await fs.realpath(file)
  if (!(await fs.stat(target)).isFile()) throw new Error('Expected a regular file')
  const data = await fs.readFile(target)
  try {
    if (data.includes(0)) return null
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
    return { text, version: digest(data), target }
  } catch {
    return null
  }
}

async function save (file, { target, version, text }) {
  const currentTarget = await fs.realpath(file)
  if (currentTarget !== target) throw new Error('The file location changed on disk')
  if (saves.has(target)) throw new Error('A save for this file is in progress')
  saves.add(target)
  const temp = path.join(path.dirname(target), '.electerm-' + randomUUID())
  try {
    const stat = await fs.stat(target)
    if (!stat.isFile()) throw new Error('Expected a regular file')
    await fs.writeFile(temp, text, { flag: 'wx', mode: stat.mode })
    if (await fs.realpath(file) !== target || digest(await fs.readFile(target)) !== version) {
      throw new Error('The file changed on disk')
    }
    await fs.rename(temp, target)
    return digest(Buffer.from(text))
  } finally {
    await fs.rm(temp, { force: true }).catch(() => {})
    saves.delete(target)
  }
}

module.exports = { roots, list, create, rename, read, save, canonical: fs.realpath }
