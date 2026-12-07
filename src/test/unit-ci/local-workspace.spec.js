const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const workspace = require('../../app/lib/local-workspace')

test('local workspace roots are accessible and Windows drives are ordered', async () => {
  const roots = await workspace.roots()
  if (process.platform !== 'win32') {
    assert.deepEqual(roots, [os.homedir()])
    return
  }
  assert.deepEqual(roots, [...new Set(roots)].sort())
  for (const root of roots) {
    assert.match(root, /^[A-Z]:\\$/)
    await (await fs.opendir(root)).close()
  }
})

test('local workspace creates files exclusively and protects externally changed notes', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'electerm-workspace-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const directory = await workspace.create(root, '中文 folder', true)
  const note = await workspace.create(directory, 'note.md', false)
  const original = await workspace.read(note)

  assert.deepEqual(await workspace.list(root), [{ name: '中文 folder', path: directory, directory: true }])
  await assert.rejects(workspace.create(directory, 'note.md', false), { code: 'EEXIST' })
  await assert.rejects(workspace.create(directory, '../outside.md', false), /Invalid name/)
  const version = await workspace.save(note, { ...original, text: '# 我的笔记' })
  assert.equal((await workspace.read(note)).text, '# 我的笔记')
  await fs.writeFile(note, 'External edit')
  await assert.rejects(workspace.save(note, { ...original, version, text: 'Draft' }), /changed on disk/)
  assert.equal(await fs.readFile(note, 'utf8'), 'External edit')
  assert.deepEqual(await fs.readdir(directory), ['note.md'])

  const binary = await workspace.create(directory, 'binary', false)
  await fs.writeFile(binary, Buffer.from([0, 255]))
  assert.equal(await workspace.read(binary), null)
})

test('local workspace rename moves entries and refuses collisions', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'electerm-workspace-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const directory = await workspace.create(root, 'docs', true)
  const note = await workspace.create(directory, 'note.md', false)
  const original = await workspace.read(note)

  // file: returns the new path plus the realpath target the renderer must
  // keep for save()'s location check, and the content travels with the file
  const renamed = await workspace.rename(note, 'renamed.md')
  assert.equal(renamed.path, path.join(directory, 'renamed.md'))
  assert.equal(renamed.target, await fs.realpath(renamed.path))
  assert.deepEqual(await workspace.save(renamed.path, { target: renamed.target, version: original.version, text: 'kept' }), await workspace.save(renamed.path, { target: renamed.target, version: (await workspace.read(renamed.path)).version, text: 'kept' }))
  assert.equal(await fs.readFile(renamed.path, 'utf8'), 'kept')
  // a tab that did not follow the rename would still hold the old target:
  // saving through the new path must refuse it
  await assert.rejects(workspace.save(renamed.path, { target: original.target, version: original.version, text: 'x' }), /location changed/)

  // folder rename keeps the children reachable under the new path
  const folder = await workspace.create(directory, 'old-folder', true)
  await workspace.create(folder, 'inner.md', false)
  const folderRenamed = await workspace.rename(folder, '文 档')
  const inner = path.join(folderRenamed.path, 'inner.md')
  assert.deepEqual(await fs.readdir(folderRenamed.path), ['inner.md'])
  assert.equal(await fs.readFile(inner, 'utf8'), '')

  // collisions never overwrite: a folder cannot take an existing file's name
  await workspace.create(directory, '文 档.md', false)
  await assert.rejects(workspace.rename(folderRenamed.path, '文 档.md'), /already exists/)
  // ...nor can a file take an existing folder's name
  const file = await workspace.create(directory, 'mover.md', false)
  await assert.rejects(workspace.rename(file, '文 档'), /already exists/)
  assert.deepEqual(await fs.readdir(directory), ['mover.md', 'renamed.md', '文 档', '文 档.md'])

  // invalid names are rejected before touching the filesystem
  for (const name of ['', '  ', '.', '..', 'a/b', 'a\\b', 'x\0y']) {
    await assert.rejects(workspace.rename(inner, name), /Invalid name/)
  }
  if (process.platform === 'win32') {
    await assert.rejects(workspace.rename(inner, 'aux'), /Invalid name/)
    await assert.rejects(workspace.rename(inner, 'bad>name'), /Invalid name/)
    await assert.rejects(workspace.rename(inner, 'trailing. '), /Invalid name/)
  }

  // case-only rename: on a case-insensitive filesystem (windows) it must go
  // through and keep the same inode; on posix it is just a normal rename
  const plain = await workspace.create(directory, 'case.md', false)
  const cased = await workspace.rename(plain, 'Case.md')
  assert.equal(cased.path, path.join(directory, 'Case.md'))
  await fs.access(cased.path)

  // renaming to the currently-held name (case-insensitive match) is a no-op
  // that keeps the save target valid
  const same = await workspace.rename(cased.path, 'Case.md')
  assert.equal(same.path, cased.path)

  // missing source errors out
  await assert.rejects(workspace.rename(path.join(directory, 'ghost.md'), 'x.md'), /ENOENT/)
})
