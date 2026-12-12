import { useEffect, useState } from 'react'
import { Alert, Button, Checkbox, Descriptions, Empty, Form, Input, InputNumber, Modal, Select, Space, Spin, Table, Tabs, Tag } from 'antd'
import { call, LogView, t, useWorkspaceData, WorkspaceError, WorkspaceHeader } from './shared'

const workspace = 'localhost'
const color = { running: 'green', starting: 'blue', failed: 'red', stopping: 'orange' }

const commands = () => [
  ['start', t('Start', '启动')],
  ['stop', t('Stop', '停止')],
  ['restart', t('Restart', '重启')]
]

async function pickFolder () {
  const result = await window.api.openDialog({ properties: ['openDirectory'] })
  return result?.[0]
}

function required () {
  return [{ required: true, whitespace: true, message: t('Enter a value', '请填写此项') }]
}

function useFolderScan (path) {
  const [result, setResult] = useState({})
  useEffect(() => {
    if (!path) return
    let active = true
    const timer = setTimeout(async () => {
      try {
        const suggestions = await call(workspace, 'scanFolder', { path })
        if (active) {
          setResult({ path, rows: suggestions.map(suggestion => ({ ...suggestion, selected: suggestion.isRecommended })) })
        }
      } catch (error) {
        if (active) setResult({ path, error: error.message })
      }
    }, 250)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [path])
  return [result.path === path ? result : {}, setResult]
}

function WorkspaceEditor ({ editor, pending, error, onSave, onClose }) {
  const [form] = Form.useForm()
  const { kind, project, service, secret } = editor
  const projectEditor = kind === 'project'
  const editing = projectEditor ? !!project : !!service
  const path = Form.useWatch('path', form)
  const scanPath = projectEditor && !editing ? path?.trim() : undefined
  const [scan, setScan] = useFolderScan(scanPath)
  const scanning = !!scanPath && scan.path !== scanPath
  const missingCommand = scan.rows?.some(row => row.selected && !row.commandLine.trim())
  function updateSuggestion (key, change) {
    setScan(previous => ({
      ...previous,
      rows: previous.rows.map(item => item.key === key ? { ...item, ...change } : item)
    }))
  }
  const initialValues = projectEditor ? project : (service || { workingDirectory: '.', dependencies: [] })
  let title = projectEditor
    ? (editing ? t('Edit project', '编辑项目') : t('New project', '新建项目'))
    : (editing ? t('Edit service', '编辑服务') : t('New service', '新建服务'))
  if (secret) title = t('Set secret', '设置密钥') + ' · ' + secret.name

  return (
    <Modal
      open title={title} onCancel={onClose} onOk={() => form.submit()} confirmLoading={pending}
      okButtonProps={{ disabled: scanning || missingCommand }} width={620}
    >
      <WorkspaceError message={error} />
      <Form
        form={form} layout='vertical' initialValues={initialValues} className='desktop-workspace-form'
        onFinish={values => {
          if (!scanning && !missingCommand) onSave(values, scan.rows?.filter(row => row.selected))
        }}
      >
        {secret
          ? <Form.Item name='value' label={t('Secret value', '密钥值')} rules={required()}><Input.Password autoComplete='new-password' /></Form.Item>
          : (
            <>
              <Form.Item name='name' label={t('Name', '名称')} rules={required()}><Input autoFocus /></Form.Item>
              <Form.Item name='key' label={t('Key', '键名')} rules={editing ? required() : []}>
                <Input placeholder={editing ? undefined : t('Generated from name when empty', '留空时根据名称生成')} />
              </Form.Item>
              {projectEditor
                ? (
                  <Form.Item label={t('Project folder', '项目目录')} required>
                    <Space.Compact block>
                      <Form.Item name='path' noStyle rules={required()}><Input /></Form.Item>
                      <Button onClick={async () => {
                        const path = await pickFolder()
                        if (path) form.setFieldValue('path', path)
                      }}
                      >{t('Browse', '浏览')}
                      </Button>
                    </Space.Compact>
                  </Form.Item>
                  )
                : (
                  <>
                    <Form.Item name='commandLine' label={t('Command', '命令')} rules={required()}><Input.TextArea rows={2} /></Form.Item>
                    <Form.Item name='workingDirectory' label={t('Working directory relative to project', '相对于项目的工作目录')} rules={required()}><Input /></Form.Item>
                    <Form.Item name='port' label={t('TCP port', 'TCP 端口')}><InputNumber min={1} max={65535} precision={0} /></Form.Item>
                    <Form.Item name='dependencies' label={t('Start after', '依赖服务')}>
                      <Select
                        mode='multiple' options={project.services.filter(item => item.id !== service?.id).map(item => ({
                          value: item.id, label: item.name
                        }))}
                      />
                    </Form.Item>
                  </>
                  )}
            </>
            )}
      </Form>
      {scanning && <Spin description={t('Scanning for services…', '正在扫描服务…')} />}
      <WorkspaceError message={scan.error} />
      {scan.rows && (
        <section className='desktop-workspace-stack' aria-label={t('Detected services', '检测到的服务')}>
          <strong>{t('Detected services', '检测到的服务')}</strong>
          {!scan.rows.length && <span>{t('No startup commands detected', '未检测到启动命令')}</span>}
          {scan.rows.map(row => (
            <div key={row.key}>
              <Checkbox
                checked={row.selected}
                onChange={event => updateSuggestion(row.key, { selected: event.target.checked })}
              >{row.name}
              </Checkbox>
              <Input
                aria-label={t('Startup command', '启动命令') + ' · ' + row.name}
                value={row.commandLine} status={row.selected && !row.commandLine.trim() ? 'error' : undefined}
                onChange={event => updateSuggestion(row.key, { commandLine: event.target.value })}
              />
              <small>{row.foundIn}{row.detail ? ' · ' + row.detail : ''}</small>
            </div>
          ))}
        </section>
      )}
    </Modal>
  )
}

function ProjectSecrets ({ project, onSelect }) {
  const layers = [
    { name: project.name, id: project.id, layer: 'project', names: project.variables?.secretNames },
    ...project.services.map(service => ({ name: service.name, id: service.id, layer: 'service', names: service.secretNames })),
    ...project.profiles.map(profile => ({ name: profile.name, id: profile.id, layer: 'profile', names: profile.variables?.secretNames }))
  ]
  const secrets = layers.flatMap(layer => (layer.names || []).map(name => ({
    id: layer.id, layer: layer.layer, name, label: layer.name + ' · ' + name
  })))
  if (!secrets.length) return null
  return (
    <section>
      <h3>{t('Project secrets', '项目密钥')}</h3>
      <Space wrap>
        {secrets.map(secret => (
          <Button key={secret.id + secret.name} onClick={() => onSelect(secret)}>{secret.label}</Button>
        ))}
      </Space>
    </section>
  )
}

export default function LocalhostWorkspace ({ visible }) {
  const [editor, setEditor] = useState()
  const [preview, setPreview] = useState()
  const [removal, setRemoval] = useState()
  const [projectId, setProjectId] = useState()
  const [serviceId, setServiceId] = useState()
  const [activeTab, setActiveTab] = useState('services')
  const [revision, setRevision] = useState(0)
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const result = useWorkspaceData(visible, workspace, 'snapshot', undefined, 1800, revision)
  const project = result.data?.projects.find(item => item.id === projectId) || result.data?.projects[0]
  const selected = project?.services.find(item => item.id === serviceId)
  const listeners = useWorkspaceData(visible && activeTab === 'listeners', workspace, 'listeners', undefined, 2500, revision)
  const logs = useWorkspaceData(visible && activeTab === 'services' && !!selected, workspace, 'logs', selected?.id, 1200, revision)
  const statuses = new Map(result.data?.statuses.map(item => [item.serviceId, item]))

  async function perform (name, action) {
    setPending(name)
    setError('')
    try {
      await action()
      setRevision(value => value + 1)
    } catch (err) {
      setError(err.message)
    } finally {
      setPending('')
    }
  }

  function edit (value) {
    setError('')
    setEditor(value)
  }

  function control (op, args) {
    return perform(op, () => call(workspace, op, args))
  }

  function confirmRemoval (project, service) {
    setError('')
    setRemoval({ project, service })
  }

  function remove () {
    return perform('remove', async () => {
      const { project, service } = removal
      if (service) {
        await call(workspace, 'removeService', { serviceId: service.id })
        setServiceId(current => current === service.id ? undefined : current)
      } else {
        await call(workspace, 'removeProject', { projectId: project.id })
        setProjectId(undefined)
        setServiceId(undefined)
      }
      setRemoval(undefined)
    })
  }

  function save (values, services) {
    return perform('save', async () => {
      const { kind, project, service, secret } = editor
      if (secret) {
        const { id, layer, name } = secret
        await call(workspace, 'setSecret', { id, layer, name, value: values.value })
      } else if (kind === 'project') {
        const data = await call(workspace, project ? 'editProject' : 'addProject', {
          ...values, key: values.key || undefined, projectId: project?.id, services
        })
        setProjectId(data.id)
      } else {
        await call(workspace, service ? 'editService' : 'addService', {
          projectId: project.id, serviceId: service?.id, fields: { ...values, key: values.key || undefined }
        })
      }
      setEditor(undefined)
    })
  }

  function importProject () {
    return perform('preview', async () => {
      const result = await window.api.openDialog({
        properties: ['openFile'],
        filters: [{ name: 'localhost YAML', extensions: ['yaml', 'yml'] }]
      })
      const file = result?.[0]
      if (!file) return
      const folder = await pickFolder()
      if (!folder) return
      setPreview(await call(workspace, 'previewImport', { file, folder }))
    })
  }

  const serviceColumns = [
    {
      title: t('Service', '服务'),
      dataIndex: 'name',
      render: (name, row) => (
        <Button type='link' onClick={() => setServiceId(row.id)}>{name}</Button>
      )
    },
    {
      title: t('Command', '启动命令'),
      dataIndex: 'commandLine',
      render: command => (
        <code className='desktop-workspace-command' title={command || undefined}>{command || '–'}</code>
      )
    },
    {
      title: t('Status', '状态'),
      key: 'state',
      render: (_, row) => {
        const status = statuses.get(row.id)
        const state = status?.state || 'stopped'
        return <Tag color={color[state]} title={status?.failure}>{state}</Tag>
      }
    },
    { title: t('Port', '端口'), dataIndex: 'port', render: (port, row) => statuses.get(row.id)?.port || port || '–' },
    {
      title: t('Actions', '操作'),
      key: 'actions',
      render: (_, row) => (
        <Space wrap>
          {commands().map(([op, label]) => (
            <Button key={op} size='small' disabled={!!pending} onClick={() => control(op, { serviceId: row.id })}>{label}</Button>
          ))}
          <Button size='small' disabled={!!pending} onClick={() => edit({ kind: 'service', project, service: row })}>
            {t('Edit', '编辑')}
          </Button>
          <Button danger size='small' disabled={!!pending} onClick={() => confirmRemoval(project, row)}>
            {t('Delete service', '删除服务')}
          </Button>
        </Space>
      )
    }
  ]
  const services = project
    ? (
      <div className='desktop-workspace-stack'>
        <div className='desktop-workspace-header'>
          <Space wrap>
            <Select
              aria-label={t('Project', '项目')} value={project.id} className='desktop-workspace-projects'
              onChange={id => { setProjectId(id); setServiceId(undefined) }}
              options={result.data.projects.map(item => ({ value: item.id, label: item.name }))}
            />
            <Button disabled={!!pending} onClick={() => edit({ kind: 'project', project })}>{t('Edit project', '编辑项目')}</Button>
            <Button disabled={!!pending} onClick={() => edit({ kind: 'service', project })}>{t('New service', '新建服务')}</Button>
            <Button danger disabled={!!pending} onClick={() => confirmRemoval(project)}>{t('Delete project', '删除项目')}</Button>
          </Space>
          <Space wrap>
            <Button disabled={!!pending || !project.services.length} onClick={() => control('startAll', { projectId: project.id })}>
              {t('Start all', '全部启动')}
            </Button>
            <Button disabled={!!pending || !project.services.length} onClick={() => control('stopAll', { projectId: project.id })}>
              {t('Stop all', '全部停止')}
            </Button>
          </Space>
        </div>
        <Table
          size='small' rowKey='id' columns={serviceColumns} dataSource={project.services}
          scroll={{ x: 'max-content' }} pagination={{ pageSize: 12 }}
          rowSelection={{ type: 'radio', selectedRowKeys: selected ? [selected.id] : [], onChange: ([id]) => setServiceId(id) }}
        />
        <ProjectSecrets project={project} onSelect={secret => edit({ kind: 'secret', secret })} />
        {selected && (
          <section>
            <h3>{selected.name} · {t('Logs', '日志')}</h3>
            <WorkspaceError message={statuses.get(selected.id)?.failure} />
            <WorkspaceError message={logs.error} />
            <LogView output={logs.data?.map(line => '[' + line.channel + '] ' + line.text).join('\n')} />
          </section>
        )}
      </div>
      )
    : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={t('No local projects', '暂无本机项目')} />

  return (
    <div className='desktop-workspace'>
      <WorkspaceHeader title='localhost'>
        <Button type='primary' disabled={!!pending} onClick={() => edit({ kind: 'project' })}>{t('New project', '新建项目')}</Button>
        <Button disabled={!!pending} loading={pending === 'preview'} onClick={importProject}>{t('Import YAML', '导入 YAML')}</Button>
      </WorkspaceHeader>
      <WorkspaceError message={result.error || (!editor && !preview && !removal && error)} />
      <Tabs
        activeKey={activeTab} onChange={setActiveTab} items={[
          { key: 'services', label: t('Projects', '项目'), children: services },
          {
            key: 'listeners',
            label: t('Listening ports', '监听端口'),
            children: (
              <>
                <WorkspaceError message={listeners.error} />
                <Table
                  size='small' rowKey='pid' dataSource={listeners.data || []}
                  loading={!listeners.data && !listeners.error} pagination={{ pageSize: 15 }}
                  columns={[
                    { title: t('Port', '端口'), dataIndex: 'ports', render: ports => ports.join(', ') },
                    { title: t('Process', '进程'), dataIndex: 'name' },
                    { title: 'PID', dataIndex: 'pid' },
                    { title: t('Owner', '归属'), dataIndex: 'owner' }
                  ]}
                />
              </>
            )
          }
        ]}
      />
      {editor && <WorkspaceEditor
        editor={editor} pending={!!pending} error={error} onSave={save}
        onClose={() => { if (!pending) edit(undefined) }}
                 />}
      {removal && (
        <Modal
          open
          title={(removal.service ? t('Delete service', '删除服务') : t('Delete project', '删除项目')) + ' · ' + (removal.service || removal.project).name}
          okText={t('Delete', '删除')}
          okButtonProps={{ danger: true }}
          cancelText={t('Cancel', '取消')}
          confirmLoading={pending === 'remove'}
          onOk={remove}
          onCancel={() => {
            if (pending) return
            setRemoval(undefined)
            setError('')
          }}
        >
          <WorkspaceError message={error} />
          <p>
            {removal.service
              ? t('Stops this service, removes its logs and clears references to it in other services.', '将停止此服务、删除日志并清除其他服务对它的依赖。')
              : t('Stops all services in this project and removes its configuration and logs. Project files are kept.', '将停止项目内所有服务，并移除项目配置和日志。项目源文件会保留。')}
          </p>
        </Modal>
      )}
      {preview && (
        <Modal
          open title={t('Review project import', '预览导入项目')} width={700}
          okText={t('Import', '导入')} confirmLoading={pending === 'import'}
          onCancel={() => {
            if (pending) return
            setPreview(undefined)
            setError('')
            call(workspace, 'cancelImport').catch(() => {})
          }}
          onOk={() => perform('import', async () => {
            const saved = await call(workspace, 'confirmImport')
            setProjectId(saved.id)
            setServiceId(undefined)
            setActiveTab('services')
            setPreview(undefined)
          })}
        >
          <div className='desktop-workspace-stack'>
            <WorkspaceError message={error} />
            <Alert type='info' title={t('Review the commands before starting imported services. Secret values can be entered after import.', '启动导入的服务前请检查命令。导入后可录入密钥值。')} />
            <Descriptions
              column={1} items={[
                { key: 'name', label: t('Project', '项目'), children: preview.name },
                { key: 'key', label: t('Key', '键名'), children: preview.key },
                { key: 'folder', label: t('Folder', '目录'), children: preview.folder }
              ]}
            />
            {preview.services.map(service => (
              <div key={service.name}>
                <strong>{service.name}</strong>
                <LogView output={[service.before, service.command].filter(Boolean).join('\n')} />
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
