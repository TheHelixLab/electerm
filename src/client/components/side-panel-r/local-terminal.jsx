import { useEffect, useRef, useState } from 'react'
import { isWin } from '../../common/constants'
import { createTerm, resizeTerm } from '../terminal/terminal-apis'
import { openTerminalSocket } from '../terminal/terminal-transport'
import AttachAddon from '../terminal/attach-addon-custom'
import { loadTerminal, loadFitAddon, loadAttachAddon } from '../terminal/xterm-loader'

export default function LocalTerminal ({ id, directory, visible }) {
  const host = useRef(null)
  const fitVisible = useRef(null)
  const [status, setStatus] = useState('')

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
      fitVisible.current = null
    }
  }, [id, directory])

  useEffect(() => {
    if (visible) fitVisible.current?.(true)
  }, [visible])

  return (
    <div className='local-terminal'>
      {status && <div role='status'>{status}</div>}
      <div className='local-terminal-host term-wrap' ref={host} />
    </div>
  )
}
