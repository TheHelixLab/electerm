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
