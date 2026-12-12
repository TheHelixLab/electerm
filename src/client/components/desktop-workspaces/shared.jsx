import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Alert, Empty, Space, Typography } from 'antd'
import { workspaceLabel } from '../side-panel-r/local-workspace'
import './workspace.styl'

export { workspaceLabel as t }

export function call (workspace, op, args) {
  return window.api.desktopWorkspace(workspace, { ...args, op })
}

export function useWorkspaceData (visible, workspace, op, selection, interval, revision = 0) {
  const [result, setResult] = useState({})
  useEffect(() => {
    if (!visible) return
    let active = true
    let timer
    async function update () {
      try {
        const data = await call(workspace, op, selection === undefined
          ? undefined
          : {
              [workspace === 'localhost' ? 'serviceId' : 'processId']: selection
            })
        if (active) setResult({ selection, data })
      } catch (error) {
        if (active) {
          setResult(previous => ({
            selection,
            data: previous.selection === selection ? previous.data : undefined,
            error: error.message
          }))
        }
      } finally {
        if (active) timer = setTimeout(update, interval)
      }
    }
    update()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [visible, workspace, op, selection, interval, revision])
  return result.selection === selection ? result : {}
}

export function WorkspaceError ({ message }) {
  return message && <Alert type='error' showIcon title={message} />
}

export function LogView ({ output }) {
  const view = useRef()
  const follow = useRef(true)
  useLayoutEffect(() => {
    if (view.current && follow.current) view.current.scrollTop = view.current.scrollHeight
  }, [output])
  return output
    ? (
      <pre
        ref={view}
        className='desktop-workspace-log'
        tabIndex={0}
        onScroll={({ currentTarget: node }) => {
          follow.current = node.scrollHeight - node.scrollTop - node.clientHeight < 16
        }}
      >{output}
      </pre>
      )
    : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={workspaceLabel('No log output', '暂无日志')} />
}

export function WorkspaceHeader ({ title, children }) {
  return (
    <div className='desktop-workspace-header'>
      <Typography.Title level={3}>{title}</Typography.Title>
      <Space wrap>{children}</Space>
    </div>
  )
}
