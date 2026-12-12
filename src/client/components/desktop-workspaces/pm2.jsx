import { useState } from 'react'
import { Button, Popconfirm, Space, Table, Tabs, Tag } from 'antd'
import { call, LogView, t, useWorkspaceData, WorkspaceError, WorkspaceHeader } from './shared'

function uptime (start) {
  if (!start) return '–'
  const seconds = Math.max(0, Math.floor((Date.now() - start) / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  return hours ? hours + 'h ' + minutes + 'm' : minutes + 'm ' + (seconds % 60) + 's'
}

export default function Pm2Workspace ({ visible }) {
  const [selected, setSelected] = useState()
  const [revision, setRevision] = useState(0)
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const result = useWorkspaceData(visible, 'ezpm2gui', 'snapshot', undefined, 2500, revision)
  const current = result.data?.find(item => item.id === selected)
  const logs = useWorkspaceData(visible && !!current, 'ezpm2gui', 'logs', selected, 2000, revision)
  const bulkDisabled = !!pending || !result.data?.length || !!result.error

  async function run (op, processId) {
    setPending(processId === undefined ? op : op + processId)
    setError('')
    try {
      await call('ezpm2gui', op, { processId })
      if (op === 'deleteAll') setSelected(undefined)
      setRevision(value => value + 1)
    } catch (err) {
      setError(err.message)
    } finally {
      setPending('')
    }
  }

  const commands = [
    ['start', t('Start', '启动')],
    ['stop', t('Stop', '停止')],
    ['restart', t('Restart', '重启')]
  ]
  const columns = [
    {
      title: t('Process', '进程'),
      dataIndex: 'name',
      render: (name, row) => (
        <Button type='link' onClick={() => setSelected(row.id)}>{name} · {row.id}</Button>
      )
    },
    { title: t('Status', '状态'), dataIndex: 'status', render: status => <Tag color={status === 'online' ? 'green' : undefined}>{status}</Tag> },
    { title: 'CPU', dataIndex: 'cpu', render: cpu => cpu + '%' },
    { title: t('Memory', '内存'), dataIndex: 'memory', render: bytes => (bytes / (1024 * 1024)).toFixed(1) + ' MiB' },
    { title: t('Uptime', '运行时长'), dataIndex: 'startedAt', render: uptime },
    {
      title: t('Actions', '操作'),
      key: 'actions',
      render: (_, row) => (
        <Space wrap>
          {commands.map(([op, label]) => (
            <Button
              key={op} size='small' disabled={!!pending || (op === 'start' && row.status === 'online')}
              loading={pending === op + row.id} onClick={() => run(op, row.id)}
            >{label}
            </Button>
          ))}
        </Space>
      )
    }
  ]
  return (
    <div className='desktop-workspace'>
      <WorkspaceHeader title='ezpm2gui'>
        {[
          ['startAll', t('Start all', '全部启动')],
          ['stopAll', t('Stop all', '全部停止')],
          ['restartAll', t('Restart all', '全部重启')]
        ].map(([op, label]) => (
          <Button key={op} disabled={bulkDisabled} loading={pending === op} onClick={() => run(op)}>{label}</Button>
        ))}
        <Popconfirm
          disabled={bulkDisabled}
          title={t('Delete all PM2 processes?', '删除全部 PM2 进程？')}
          description={t('PM2 will stop these processes and remove them from its process list.', 'PM2 会停止这些进程，并将它们从进程列表中移除。')}
          okText={t('Delete all', '全部删除')}
          okButtonProps={{ danger: true }}
          cancelText={t('Cancel', '取消')}
          onConfirm={() => run('deleteAll')}
        >
          <Button danger disabled={bulkDisabled} loading={pending === 'deleteAll'}>{t('Delete all', '全部删除')}</Button>
        </Popconfirm>
        <Button onClick={() => setRevision(value => value + 1)}>{t('Refresh', '刷新')}</Button>
      </WorkspaceHeader>
      <WorkspaceError message={error || result.error} />
      <Table
        size='small' rowKey='id' columns={columns} dataSource={result.data || []} pagination={{ pageSize: 12 }}
        loading={!result.data && !result.error} scroll={{ x: 'max-content' }}
        locale={{ emptyText: t('No PM2 processes', '暂无 PM2 进程') }}
        rowSelection={{ type: 'radio', selectedRowKeys: current ? [current.id] : [], onChange: ([id]) => setSelected(id) }}
      />
      {current && (
        <section aria-label={t('Process logs', '进程日志')}>
          <h3>{current.name} · {t('Logs', '日志')}</h3>
          <WorkspaceError message={logs.error} />
          <Tabs items={['stdout', 'stderr'].map(key => ({
            key, label: key, children: <LogView output={logs.data?.[key]} />
          }))}
          />
        </section>
      )}
    </div>
  )
}
