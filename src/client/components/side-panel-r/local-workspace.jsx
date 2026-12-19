import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Button, Dropdown, Input, Modal, Select, Tabs, Typography, message } from 'antd'
import { DownOutlined, FileOutlined, FolderOutlined, RightOutlined } from '@ant-design/icons'
import { nanoid } from 'nanoid'
import { isWin } from '../../common/constants'
import { getItemJSON, setItemJSON } from '../../common/safe-local-storage'
import { wheelToPixels } from '../../common/wheel-to-pixels'
import SimpleEditor, { isMarkdownFile } from '../text-editor/simple-editor'
import LocalTerminal from './local-terminal'
import './local-workspace.styl'

const notesKey = 'local-markdown-workspace-roots'
const dirtyPanels = new Set()
const call = (action, ...args) => window.pre.runGlobalAsync('localWorkspace' + action, ...args)
const pathKey = path => isWin ? path.toLowerCase() : path
const basename = path => path.split(isWin ? /[\\/]/ : '/').filter(Boolean).at(-1) || path
const driveOf = path => /^[a-z]:/i.exec(path)?.[0].toUpperCase()

export const workspaceLabel = (en, zh) => window.store.config.language === 'zh_cn' ? zh : en
const t = workspaceLabel

function FileTreeItem ({ entry, root, notes, version, actions, selected }) {
  const [expanded, setExpanded] = useState(root)
  const [children, setChildren] = useState([])
  const [status, setStatus] = useState('')

  useEffect(() => {
    if (!expanded || !entry.directory) return
    let current = true
    setStatus(t('Loading…', '正在读取…'))
    call('List', entry.path).then(list => {
      if (!current) return
      setChildren(list.filter(item => !notes || item.directory || isMarkdownFile(item.path)))
      setStatus('')
    }, error => {
      if (!current) return
      setChildren([])
      setStatus(error.message)
    })
    return () => { current = false }
  }, [entry.path, entry.directory, expanded, notes, version])

  // keyboard parity: a folder row can open its context menu from the keyboard,
  // a file row gets the same via the shared opener below
  const openMenuByKeyboard = event => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      const { left, bottom } = event.currentTarget.getBoundingClientRect()
      event.currentTarget.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: left, clientY: bottom }))
    }
  }

  if (!entry.directory) {
    // files carry their own context menu; creating entries
    // stays a folder action because create() works on the parent directory
    const fileMenu = [
      { key: 'reveal', label: t('Show in file explorer', '在文件资源管理器中显示') },
      { key: 'rename', label: t('Rename', '重命名') }
    ]
    return (
      <Dropdown menu={{ items: fileMenu, onClick: ({ key }) => actions.context(key, entry) }} trigger={['contextMenu']}>
        <button
          type='button'
          className='local-tree-row'
          title={entry.path}
          onDoubleClick={() => actions.open(entry.path)}
          onKeyDown={event => {
            if (event.key === 'Enter') actions.open(entry.path)
            openMenuByKeyboard(event)
          }}
        >
          <FileOutlined aria-hidden /> <span>{entry.name}</span>
        </button>
      </Dropdown>
    )
  }
  const menu = [
    !notes && { key: 'terminal', label: t('Open terminal here', '在此打开终端') },
    { key: 'folder', label: t('New folder', '新建文件夹') },
    { key: 'file', label: notes ? t('New Markdown file', '新建 Markdown 文件') : t('New file', '新建文件') },
    { key: 'reveal', label: t('Show in file explorer', '在文件资源管理器中显示') },
    { key: 'rename', label: t('Rename', '重命名') },
    notes && root && { key: 'remove', label: t('Remove from workspace', '从工作区移除') }
  ].filter(Boolean)
  return (
    <div>
      <Dropdown menu={{ items: menu, onClick: ({ key }) => actions.context(key, entry) }} trigger={['contextMenu']}>
        <button
          type='button'
          className={'local-tree-row' + (selected === entry.path ? ' local-tree-selected' : '')}
          title={entry.path}
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
          onKeyDown={event => {
            openMenuByKeyboard(event)
          }}
        >
          {expanded ? <DownOutlined aria-hidden /> : <RightOutlined aria-hidden />} <FolderOutlined aria-hidden /> <span>{entry.name}</span>
        </button>
      </Dropdown>
      {expanded && (
        <div className='local-tree-children'>
          {status && <div role='status'>{status}</div>}
          {children.map(child => (
            <FileTreeItem key={child.path} {...{ entry: child, notes, version, actions, selected }} />
          ))}
        </div>
      )}
    </div>
  )
}

export default function LocalWorkspace ({ notes, visible }) {
  const [drives, setDrives] = useState([])
  const [directory, setDirectory] = useState('')
  const [roots, setRoots] = useState(() => {
    const saved = notes ? getItemJSON(notesKey, []) : []
    return Array.isArray(saved) ? saved.filter(path => typeof path === 'string' && path) : []
  })
  const [selected, setSelected] = useState('')
  const [version, setVersion] = useState(0)
  const [tabs, setTabs] = useState([])
  const [active, setActive] = useState('')
  const [creation, setCreation] = useState(null)
  // context-menu rename: { path, name (edited), initial (original name) }
  const [renaming, setRenaming] = useState(null)
  const renameInputRef = useRef(null)
  const tabsAreaRef = useRef(null)
  // the initial name without re-render churn: the focus effect reads it by ref
  const renamingRef = useRef({ initial: '' })

  // when the rename modal opens, focus the input and preselect the base name
  // (extension excluded, like editors do), so typing replaces just the name;
  // keyed on the path so typing in the field never re-runs this
  const renamingPath = renaming?.path
  useEffect(() => {
    if (!renamingPath) return
    const input = renameInputRef.current
    if (!input) return
    input.focus()
    const element = input.nativeElement || input.resizableTextArea?.textArea || input
    if (typeof element.setSelectionRange === 'function') {
      const initial = renamingRef.current.initial
      const dot = initial.lastIndexOf('.')
      const base = dot > 0 ? initial.slice(0, dot) : initial
      element.setSelectionRange(0, base.length)
    }
  }, [renamingPath])
  const [busy, setBusy] = useState(false)
  const [listing, setListing] = useState(!notes)
  const [error, setError] = useState('')

  // antd's Tabs nav swaps its overflowing tabs for a dropdown; it has no
  // wheel handling. The nav is made natively scrollable in CSS, so give the
  // wheel to that strip only. Wheels over editors/terminals still scroll them.
  useEffect(() => {
    const area = tabsAreaRef.current
    if (!area) return
    const onWheel = event => {
      const wrap = event.target.closest?.('.ant-tabs-nav-wrap')
      if (!wrap || !area.contains(wrap)) return
      const max = wrap.scrollWidth - wrap.clientWidth
      if (max <= 0) return
      const pixels = wheelToPixels(event, { viewport: wrap.clientWidth, step: 120 })
      if (!pixels) return
      event.preventDefault()
      wrap.scrollLeft = Math.max(0, Math.min(max, wrap.scrollLeft + pixels))
    }
    area.addEventListener('wheel', onWheel, { passive: false })
    return () => area.removeEventListener('wheel', onWheel)
  }, [])

  const opening = useRef(new Set())
  const saving = useRef(new Set())
  const rootElements = useRef(new Map())
  const dirty = tabs.some(tab => tab.kind === 'file' && tab.text !== tab.savedText)

  useLayoutEffect(() => {
    if (dirty) dirtyPanels.add(notes)
    else dirtyPanels.delete(notes)
    window.pre.runSync('setLocalWorkspaceDirty', dirtyPanels.size > 0)
    return () => { dirtyPanels.delete(notes) }
  }, [dirty, notes])

  useEffect(() => {
    if (notes) setItemJSON(notesKey, roots)
  }, [notes, roots])

  async function refresh () {
    setVersion(value => value + 1)
    if (notes) return
    setListing(true)
    setError('')
    try {
      const available = await call('Roots')
      setDrives(available)
      setDirectory(current => {
        if (current && (!isWin || !driveOf(current) || available.some(drive => driveOf(drive) === driveOf(current)))) return current
        return available[0] || ''
      })
    } catch (error) {
      setError(error.message)
    } finally {
      setListing(false)
    }
  }

  useEffect(() => {
    if (!notes) refresh()
  }, [notes])

  async function chooseFolder () {
    try {
      const paths = await window.api.openDialog({ properties: ['openDirectory'] })
      if (!paths?.[0]) return
      const path = await call('Canonical', paths[0])
      if (notes) {
        const existing = roots.find(root => pathKey(root) === pathKey(path))
        if (!existing) setRoots(items => items.some(root => pathKey(root) === pathKey(path)) ? items : [...items, path])
        setSelected(existing || path)
        rootElements.current.get(existing || path)?.scrollIntoView({ block: 'nearest' })
      } else {
        setDirectory(path)
        if (isWin) await refresh()
      }
    } catch (error) {
      message.error(error.message)
    }
  }

  async function open (path) {
    const id = pathKey(path)
    if (tabs.some(tab => tab.id === id)) {
      setActive(id)
      return
    }
    if (opening.current.has(id)) return
    opening.current.add(id)
    try {
      const file = await call('Read', path)
      if (!file) {
        if (notes) throw new Error(t('This note is not UTF-8 text.', '此笔记不是 UTF-8 文本。'))
        await call('Open', path)
        return
      }
      setTabs(items => [...items, { ...file, id, path, kind: 'file', savedText: file.text }])
      setActive(id)
    } catch (error) {
      message.error(error.message)
    } finally {
      opening.current.delete(id)
    }
  }

  function contextAction (key, entry) {
    if (key === 'terminal') {
      const id = nanoid()
      setTabs(items => [...items, { kind: 'terminal', id, path: entry.path }])
      setActive(id)
    } else if (key === 'reveal') {
      // open the system file manager at the entry's location; errors are
      // surface-level only, nothing in the panel state changes on failure
      call('Reveal', entry.path).catch(error => message.error(error.message))
    } else if (key === 'remove') {
      setRoots(items => items.filter(root => root !== entry.path))
    } else if (key === 'rename') {
      // prefill with the entry's own name (extension included) and preselect
      // the base name, so typing replaces the whole name in one go
      renamingRef.current = { initial: entry.name }
      setRenaming({ path: entry.path, name: entry.name })
    } else {
      setCreation({ path: entry.path, folder: key === 'folder', name: '' })
    }
  }

  async function submitRename () {
    if (!renaming || busy) return
    const { path, name } = renaming
    const filename = name.trim()
    if (!filename || filename === basename(path)) {
      // nothing to do (unchanged name): close quietly
      setRenaming(null)
      return
    }
    setBusy(true)
    try {
      const { path: newPath, target } = await call('Rename', path, filename)
      setVersion(value => value + 1)
      setRenaming(null)
      // keep an open tab consistent: the tab id is the path key, and save()
      // on the backend compares the realpath recorded at read time, so both
      // the id and the recorded target have to move with the rename or the
      // next save would fail with "file location changed on disk"
      const oldId = pathKey(path)
      const newId = pathKey(newPath)
      setTabs(items => items.map(tab => tab.id === oldId ? { ...tab, id: newId, path: newPath, target } : tab))
      setActive(current => current === oldId ? newId : current)
      setSelected(current => pathKey(current) === oldId ? newPath : current)
    } catch (error) {
      message.error(error.message)
    } finally {
      setBusy(false)
    }
  }

  async function submitCreation () {
    if (!creation || busy) return
    const { path, folder, name } = creation
    const filename = notes && !folder && !isMarkdownFile(name) ? name + '.md' : name
    if (!name.trim()) return
    setBusy(true)
    try {
      const created = await call('Create', path, filename, folder)
      setVersion(value => value + 1)
      setCreation(null)
      if (notes && !folder) await open(created)
    } catch (error) {
      message.error(error.message)
    } finally {
      setBusy(false)
    }
  }

  function update (id, changes) {
    setTabs(items => items.map(tab => tab.id === id ? { ...tab, ...changes } : tab))
  }

  async function save (tab) {
    if (saving.current.has(tab.id)) return
    saving.current.add(tab.id)
    update(tab.id, { saving: true })
    try {
      const version = await call('Save', tab.path, { target: tab.target, version: tab.version, text: tab.text })
      update(tab.id, { version, savedText: tab.text })
      message.success(t('Saved', '已保存'))
    } catch (error) {
      message.error(error.message)
    } finally {
      saving.current.delete(tab.id)
      update(tab.id, { saving: false })
    }
  }

  // compact save button rendered inside SimpleEditor's toolbar (next to the
  // outline/copy icons): "lights up" as primary only when the tab is dirty
  function renderSaveButton (tab) {
    const isDirty = tab.text !== tab.savedText
    return (
      <Button
        size='small'
        type={isDirty ? 'primary' : 'default'}
        loading={tab.saving}
        disabled={!isDirty}
        onClick={() => save(tab)}
      >
        {t('Save', '保存')}
      </Button>
    )
  }

  function close (id) {
    const tab = tabs.find(item => item.id === id)
    if (!tab || saving.current.has(id)) return
    const remove = () => {
      const index = tabs.findIndex(item => item.id === id)
      setTabs(items => items.filter(item => item.id !== id))
      setActive(current => current === id ? (tabs[index + 1] || tabs[index - 1])?.id || '' : current)
    }
    if (tab.kind === 'file' && tab.text !== tab.savedText) {
      Modal.confirm({ title: t('Discard unsaved changes?', '放弃未保存的修改？'), content: tab.path, onOk: remove })
    } else remove()
  }

  const treeRoots = notes ? roots : [directory].filter(Boolean)
  const actions = { open, context: contextAction }
  return (
    <div className='local-workspace'>
      <div className='local-workspace-tree'>
        <div className='local-workspace-toolbar'>
          {isWin && !notes && (
            <Select
              size='small'
              aria-label={t('Drive', '盘符')}
              value={drives.find(drive => driveOf(drive) === driveOf(directory))}
              placeholder={t('Drive', '盘符')}
              options={drives.map(value => ({ value, label: driveOf(value) }))}
              onChange={setDirectory}
              loading={listing}
            />
          )}
          <Button size='small' onClick={chooseFolder}>{notes ? t('Add folder', '添加文件夹') : t('Open folder', '打开文件夹')}</Button>
          <Button size='small' disabled={listing} onClick={refresh}>{t('Refresh', '刷新')}</Button>
        </div>
        <div className='local-workspace-files'>
          {error && <Typography.Text type='danger'>{error}</Typography.Text>}
          {!treeRoots.length && !listing && !error && (
            <Typography.Text type='secondary'>
              {notes ? t('Add a folder to get started.', '添加文件夹以开始。') : t('No accessible drives.', '没有可访问的盘符。')}
            </Typography.Text>
          )}
          {treeRoots.map(path => (
            <div
              key={path}
              ref={element => {
                if (element) rootElements.current.set(path, element)
                else rootElements.current.delete(path)
              }}
            >
              <FileTreeItem root entry={{ name: path, path, directory: true }} {...{ notes, version, actions, selected }} />
            </div>
          ))}
        </div>
      </div>
      <div className='local-workspace-tabs' ref={tabsAreaRef}>
        {tabs.length
          ? (
            <Tabs
              size='small'
              type='editable-card'
              hideAdd
              activeKey={active}
              onChange={setActive}
              onEdit={(id, action) => { if (action === 'remove') close(id) }}
              items={tabs.map(tab => ({
                key: tab.id,
                forceRender: tab.kind === 'terminal',
                closable: !tab.saving,
                label: <span title={tab.path}>{basename(tab.path)}{tab.kind === 'file' && tab.text !== tab.savedText ? ' •' : ''}</span>,
                children: tab.kind === 'terminal'
                  ? <LocalTerminal id={tab.id} directory={tab.path} visible={visible && active === tab.id} />
                  : (
                    <div
                      className='local-file-editor'
                      onKeyDown={event => {
                        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
                          event.preventDefault()
                          event.stopPropagation()
                          if (tab.text !== tab.savedText) save(tab)
                        }
                      }}
                    >
                      <SimpleEditor
                        path={tab.path}
                        value={tab.text}
                        // milkdown emits the markdown string directly, the plain
                        // textarea emits a DOM event: accept both shapes
                        onChange={event => update(tab.id, { text: event?.target?.value ?? event })}
                        // give the editing surface keyboard focus only while its
                        // tab and the workspace panel are visible; antd Tabs keeps
                        // inactive panes mounted, so without this the editor sits
                        // unfocused (typing does nothing) until the user clicks it
                        focus={visible && active === tab.id}
                        toolbarExtra={renderSaveButton(tab)}
                        // local plain-text files get the monaco (vs code)
                        // editing surface; markdown files keep milkdown
                        monaco={!isMarkdownFile(tab.path)}
                      />
                    </div>
                    )
              }))}
            />
            )
          : <Typography.Text type='secondary'>{notes ? t('Open or create a note.', '打开或新建笔记。') : t('Open a file or start a terminal from a folder.', '打开文件，或从文件夹启动终端。')}</Typography.Text>}
      </div>
      <Modal
        open={visible && !!creation}
        title={creation?.folder ? t('New folder', '新建文件夹') : t('New file', '新建文件')}
        confirmLoading={busy}
        okButtonProps={{ disabled: !creation?.name.trim() }}
        onOk={submitCreation}
        onCancel={() => { if (!busy) setCreation(null) }}
      >
        <Input
          aria-label={t('Name', '名称')}
          value={creation?.name || ''}
          onChange={event => setCreation(current => ({ ...current, name: event.target.value }))}
          onPressEnter={submitCreation}
        />
      </Modal>
      <Modal
        open={visible && !!renaming}
        title={t('Rename', '重命名')}
        confirmLoading={busy}
        okButtonProps={{ disabled: !renaming?.name.trim() }}
        onOk={submitRename}
        onCancel={() => { if (!busy) setRenaming(null) }}
      >
        <Input
          ref={renameInputRef}
          aria-label={t('Name', '名称')}
          value={renaming?.name || ''}
          onChange={event => setRenaming(current => ({ ...current, name: event.target.value }))}
          onPressEnter={submitRename}
        />
      </Modal>
    </div>
  )
}
