const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { createHash, randomUUID } = require('node:crypto')

const digest = data => createHash('sha256').update(data).digest('hex')
const saves = new Set()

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
  const invalid = process.platform === 'win32'
    ? /[<>:"/\\|?*]|[. ]$|^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i
    : /\//
  if (typeof name !== 'string' || !name.trim() || name === '.' || name === '..' ||
      name.includes('\0') || invalid.test(name)) throw new Error('Invalid name')
  const fullPath = path.join(directory, name)
  if (folder) await fs.mkdir(fullPath)
  else await fs.writeFile(fullPath, '', { flag: 'wx' })
  return fullPath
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

module.exports = { roots, list, create, read, save, canonical: fs.realpath }
