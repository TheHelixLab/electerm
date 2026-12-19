const { _electron: electron, test, expect } = require('@playwright/test')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { isolatedAppOptions } = require('./common/isolated-app-options')

test('local editor keeps typing on the selected line after reopening and saving', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'electerm-edit-'))
  const project = path.join(root, 'project')
  fs.mkdirSync(project)
  const file = path.join(project, 'multi.txt')
  fs.writeFileSync(file, 'first\r\nsecond\r\nthird')
  let app
  try {
    app = await electron.launch(isolatedAppOptions(root))
    const page = await app.firstWindow()
    await page.waitForFunction(() => window.store?.configLoaded && window.et.wsOpened)
    await app.evaluate(({ ipcMain }, folder) => {
      ipcMain.removeHandler('show-open-dialog-sync')
      ipcMain.handle('show-open-dialog-sync', () => [folder])
    }, project)
    await page.evaluate(() => window.store.setConfig({ language: 'en_us' }))
    await page.locator('.sidebar-bar').getByRole('button', { name: 'Local terminal', exact: true }).click()
    const panel = page.locator('.local-workspace-view:visible')
    await panel.getByRole('button', { name: 'Open folder' }).click()
    const row = panel.getByRole('button', { name: 'multi.txt', exact: true })
    const input = panel.locator('.monaco-editor-host textarea.inputarea')
    await row.dblclick()
    await expect(input).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('End')
    await page.keyboard.type('123456789')
    await row.dblclick()
    await expect(input).toBeFocused()
    await page.keyboard.insertText('中文')
    const save = panel.getByRole('button', { name: 'Save', exact: true })
    await save.click()
    await expect.poll(() => fs.readFileSync(file, 'utf8')).toBe('first\r\nsecond123456789中文\r\nthird')
    await expect(input).toBeFocused()
    await panel.getByRole('tab', { name: /multi\.txt/ }).click()
    await expect(input).toBeFocused()
    await page.keyboard.type('!')
    await page.keyboard.press('ControlOrMeta+s')
    await expect.poll(() => fs.readFileSync(file, 'utf8')).toBe('first\r\nsecond123456789中文!\r\nthird')
  } finally {
    if (app) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(win => win.destroy())).catch(() => {})
      await app.close()
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('full workspace opens local shells and edits notes in multiple folders', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'electerm-workspace-'))
  const project = path.join(root, '中文 project')
  const second = path.join(root, 'second')
  fs.mkdirSync(project)
  fs.mkdirSync(second)
  let app
  try {
    app = await electron.launch(isolatedAppOptions(root))
    const page = await app.firstWindow()
    page.setDefaultTimeout(7000)
    await page.waitForFunction(() => window.store?.configLoaded && window.et.wsOpened)
    await app.evaluate(({ ipcMain }, paths) => {
      ipcMain.removeHandler('show-open-dialog-sync')
      ipcMain.handle('show-open-dialog-sync', () => [paths.shift()])
    }, [project, project, project, second])
    await page.evaluate(() => {
      window.store.setConfig({
        language: 'en_us',
        execWindows: 'System32\\cmd.exe',
        execWindowsArgs: ['/d']
      })
    })

    const panel = page.locator('.local-workspace-view:visible')
    const menu = name => page.getByRole('menuitem', { name, exact: true })
    const sidebar = page.locator('.sidebar-bar')
    const localEntry = sidebar.getByRole('button', { name: 'Local terminal', exact: true })
    await expect(page.locator('.main-footer').getByRole('button', { name: /Local terminal|Markdown notes/ })).toHaveCount(0)
    await page.evaluate(() => window.store.setOpenedSideBar('bookmarks'))
    const bookmarks = page.locator('.sidebar-list')
    await expect(bookmarks).toBeVisible()
    await localEntry.click()
    await expect(page.locator('.right-side-panel')).toBeHidden()
    await expect(bookmarks).toBeHidden()
    expect((await panel.boundingBox()).width).toBeGreaterThan((await page.evaluate(() => window.innerWidth)) * 0.8)
    if (process.platform === 'win32') {
      const selector = panel.getByRole('combobox', { name: 'Drive' })
      const drives = await page.evaluate(() => window.pre.runGlobalAsync('localWorkspaceRoots'))
      await expect(panel.locator('.local-tree-row').first()).toHaveAttribute('title', drives[0])
      if (drives.length > 1) {
        await selector.click()
        await page.getByText(drives[1].slice(0, 2), { exact: true }).filter({ visible: true }).last().click()
        await expect(panel.locator('.local-tree-row').first()).toHaveAttribute('title', drives[1])
      }
    }
    await panel.getByRole('button', { name: 'Open folder' }).click()
    const directory = panel.locator('.local-tree-row').and(page.getByTitle(/[\\/]中文 project$/)).filter({ visible: true })
    await directory.click({ button: 'right' })
    await menu('Open terminal here').click()
    const terminal = panel.locator('.local-terminal:visible')
    await expect(terminal.locator('.xterm-rows')).not.toHaveText('')
    const workspaceBounds = await panel.boundingBox()
    const terminalBounds = await terminal.locator('.local-terminal-host').boundingBox()
    expect(terminalBounds.height).toBeGreaterThan(workspaceBounds.height * 0.8)
    expect(workspaceBounds.y + workspaceBounds.height - terminalBounds.y - terminalBounds.height).toBeLessThan(24)
    await terminal.locator('.xterm-helper-textarea').focus()
    await page.keyboard.type('echo ok > cwd-proof.txt')
    await page.keyboard.press('Enter')
    await expect.poll(() => fs.existsSync(path.join(project, 'cwd-proof.txt'))).toBe(true)
    await directory.click({ button: 'right' })
    await menu('Open terminal here').click()
    await expect(panel.locator('.local-workspace-tabs > .ant-tabs').getByRole('tab')).toHaveCount(2)
    await localEntry.click()
    await expect(panel).toBeHidden()
    await expect(bookmarks).toBeVisible()
    await localEntry.click()
    await expect(panel.locator('.local-workspace-tabs > .ant-tabs').getByRole('tab')).toHaveCount(2)
    await panel.locator('.local-workspace-tabs .ant-tabs-tab-remove').last().click()
    await expect(panel.locator('.local-workspace-tabs > .ant-tabs').getByRole('tab')).toHaveCount(1)

    await directory.click({ button: 'right' })
    await menu('New file').click()
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('local.txt')
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await panel.getByRole('button', { name: 'local.txt', exact: true }).dblclick()
    // plain text files open in the monaco surface (no textarea anymore);
    // type through the monaco editable and read back via its model. The editor
    // must grab keyboard focus on open so typing works without an extra click.
    const monacoBox = panel.locator('.monaco-editor-host .MonacoEditor, .monaco-editor-host .view-lines').first()
    await expect(monacoBox).toBeVisible()
    await expect.poll(() => page.evaluate(() => {
      const host = document.querySelector('.monaco-editor-host')
      return !!host && host.contains(document.activeElement)
    })).toBe(true)
    await page.keyboard.type('local draft')
    await expect.poll(() => page.evaluate(() => {
      const text = document.querySelector('.monaco-editor-host .view-lines')?.textContent || ''
      // Monaco renders spaces as U+00A0 in view-lines; normalise before compare
      return text.replace(/\u00a0/g, ' ')
    })).toContain('local draft')
    await page.evaluate(() => window.store.exit())
    await expect(page.getByText('Quit and discard unsaved local files and notes?')).toBeVisible()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(panel.locator('.monaco-editor-host .view-lines')).toContainText('local draft')
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => fs.readFileSync(path.join(project, 'local.txt'), 'utf8')).toBe('local draft')

    await sidebar.getByRole('button', { name: 'Markdown notes', exact: true }).click()
    await panel.getByRole('button', { name: 'Add folder' }).click()
    await panel.getByRole('button', { name: 'Add folder' }).click()
    await expect(directory).toHaveCount(1)
    await panel.getByRole('button', { name: 'Add folder' }).click()
    await expect(panel.getByTitle(/[\\/]second$/)).toBeVisible()
    await directory.click({ button: 'right' })
    await menu('New Markdown file').click()
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('workspace-note')
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    // markdown notes open the milkdown WYSIWYG surface (prosemirror), not the
    // plain textarea; typing into it serializes back through the listener
    const prosemirror = panel.locator('.milkdown-editor-host .ProseMirror:visible')
    await expect(prosemirror).toBeVisible()
    await prosemirror.click()
    await prosemirror.pressSequentially('# Workspace note')
    await expect(prosemirror.locator('h1')).toHaveText('Workspace note')
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => fs.readFileSync(path.join(project, 'workspace-note.md'), 'utf8').trim()).toBe('# Workspace note')

    // right-click rename on a note: the tree entry, the tab label and the
    // save target all move together
    const noteRow = panel.locator('.local-tree-row[title]').filter({ hasText: 'workspace-note.md' }).first()
    await noteRow.click({ button: 'right' })
    await menu('Rename').click()
    const renameBox = page.getByRole('textbox', { name: 'Name', exact: true })
    await expect(renameBox).toHaveValue('workspace-note.md')
    await renameBox.fill('renamed-note.md')
    await page.getByRole('button', { name: 'OK', exact: true }).click()
    await expect(panel.locator('.local-tree-row[title]').filter({ hasText: 'renamed-note.md' }).first()).toBeVisible()
    await expect(panel.locator('.local-workspace-tabs').getByTitle(/[\\/]renamed-note\.md$/)).toBeVisible()
    await expect(fs.existsSync(path.join(project, 'workspace-note.md'))).toBe(false)
    // the editor keeps its content after the rename, and a save lands on disk
    // under the new path (the tab followed the rename without a reopen)
    await expect(prosemirror.locator('h1')).toHaveText('Workspace note')
    // the rename happened right after a save, so make a fresh edit to re-enable
    // the Save button before checking that the save targets the new path
    await prosemirror.click()
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await panel.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => fs.readFileSync(path.join(project, 'renamed-note.md'), 'utf8')).toContain('# Workspace note!')
    expect(fs.existsSync(path.join(project, 'renamed-note.md'))).toBe(true)

    await page.reload()
    await page.waitForFunction(() => window.store?.configLoaded && window.et.wsOpened)
    await sidebar.getByRole('button', { name: 'Markdown notes', exact: true }).click()
    const secondRoot = panel.getByTitle(/[\\/]second$/)
    await expect(secondRoot).toBeVisible()
    await secondRoot.click({ button: 'right' })
    await menu('Remove from workspace').click()
    await expect(secondRoot).toHaveCount(0)
    expect(fs.existsSync(second)).toBe(true)
  } finally {
    if (app) {
      await app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows().forEach(window => window.destroy())
      }).catch(() => {})
      await app.close()
    }
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  }
})
