import { useEffect, useRef, useState } from 'react'
import { Dropdown } from 'antd'
import { isWin } from '../../common/constants'
import { copy, readClipboardAsync } from '../../common/clipboard'
import { createTerm, resizeTerm } from '../terminal/terminal-apis'
import { openTerminalSocket } from '../terminal/terminal-transport'
import AttachAddon from '../terminal/attach-addon-custom'
import { loadTerminal, loadFitAddon, loadAttachAddon } from '../terminal/xterm-loader'

const e = window.translate

export default function LocalTerminal ({ id, directory, visible }) {
  const host = useRef(null)
  const fitVisible = useRef(null)
  const termRef = useRef(null)
  const [status, setStatus] = useState('')
  const [hasSelection, setHasSelection] = useState(false)

  useEffect(() => {
    const lifetime = new AbortController()
    let term
    let socket
    let addon
    let observer
    let resize
    const element = host.current
    const report = value => {
      if (!lifetime.signal.aborted) setStatus(value)
    }
    async function start () {
      const [Terminal, FitAddon] = await Promise.all([
        loadTerminal(), loadFitAddon(), loadAttachAddon()
      ])
      if (lifetime.signal.aborted) return
      const { config } = window.store
      const { foreground, background, cursor, selectionBackground } = window.store.getThemeConfig()
      term = new Terminal({
        fontFamily: config.fontFamily,
        fontSize: config.fontSize,
        cursorBlink: config.cursorBlink,
        theme: { foreground, background, cursor, selectionBackground }
      })
      termRef.current = term
      const fit = new FitAddon()
      term.loadAddon(fit)
      term.open(element)
      fitVisible.current = (focus = false) => {
        if (!element.clientWidth || !element.clientHeight) return
        fit.fit()
        if (focus) term.focus()
      }
      fitVisible.current(true)
      observer = new ResizeObserver(() => fitVisible.current?.())
      observer.observe(element)
      term.onSelectionChange(() => {
        const selected = term.hasSelection()
        setHasSelection(selected)
        // same "copy on select" setting the main terminals honour
        if (selected && config.copyWhenSelect && !window.store.onOperation) {
          copy(term.getSelection())
        }
      })
      // copy support like the main terminals: with a selection, ctrl+c /
      // ctrl+shift+c (meta+c on mac) copy it instead of reaching the shell;
      // with no selection bare ctrl+c still sends SIGINT to the running job
      term.attachCustomKeyEventHandler(event => {
        if (
          event.type === 'keydown' &&
          (event.ctrlKey || event.metaKey) &&
          !event.altKey &&
          (event.key === 'c' || event.key === 'C') &&
          term.hasSelection()
        ) {
          copy(term.getSelection())
          return false
        }
        return true
      })
      const session = await createTerm({
        execWindows: config.execWindows,
        execWindowsArgs: config.execWindowsArgs,
        execMac: config.execMac,
        execMacArgs: config.execMacArgs,
        execLinux: config.execLinux,
        execLinuxArgs: config.execLinuxArgs,
        uid: id,
        tabId: id,
        type: 'local',
        termType: 'local',
        term: config.terminalType,
        cols: term.cols,
        rows: term.rows,
        startDirectoryLocal: directory,
        requireStartDirectoryLocal: true,
        saveTerminalLogToFile: false
      }, lifetime.signal)
      if (lifetime.signal.aborted) return
      socket = openTerminalSocket(session, window.et)
      addon = new AttachAddon(term, socket, isWin)
      socket.addEventListener('close', () => report(window.translate('disconnected')))
      socket.addEventListener('error', () => report('Terminal connection failed'))
      socket.addEventListener('open', () => {
        const syncSize = () => resizeTerm(session.pid, term.cols, term.rows).catch(error => report(error.message))
        resize = term.onResize(syncSize)
        syncSize()
      })
      await addon.activate()
    }
    start().catch(error => report(error.message))
    return () => {
      lifetime.abort()
      observer?.disconnect()
      resize?.dispose()
      addon?.dispose()
      socket?.close()
      term?.dispose()
      termRef.current = null
      fitVisible.current = null
    }
  }, [id, directory])

  useEffect(() => {
    if (visible) fitVisible.current?.(true)
  }, [visible])

  // right-click menu: the discoverable way to copy output the shortcuts can
  // miss — same item set the main terminal menu offers around the clipboard
  const menuItems = [
    { key: 'copy', label: e('copy'), disabled: !hasSelection },
    { key: 'paste', label: e('paste') },
    { key: 'selectAll', label: e('selectall') },
    { type: 'divider' },
    { key: 'clear', label: e('clear') }
  ]
  const onMenuClick = ({ key }) => {
    const term = termRef.current
    if (!term) return
    if (key === 'copy') {
      if (term.hasSelection()) copy(term.getSelection())
    } else if (key === 'paste') {
      readClipboardAsync().then(text => {
        term.paste(text || '')
        term.focus()
      })
    } else if (key === 'selectAll') {
      term.selectAll()
    } else if (key === 'clear') {
      term.clear()
      term.focus()
    }
  }

  return (
    <Dropdown
      menu={{ items: menuItems, onClick: onMenuClick }}
      trigger={['contextMenu']}
    >
      <div className='local-terminal'>
        {status && <div role='status'>{status}</div>}
        <div className='local-terminal-host term-wrap' ref={host} />
      </div>
    </Dropdown>
  )
}
