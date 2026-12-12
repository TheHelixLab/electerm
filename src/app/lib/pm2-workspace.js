const { execFile } = require('child_process')
const { access, open } = require('fs/promises')
const { join } = require('path')
const { promisify } = require('util')

const exec = promisify(execFile)
const execOptions = { windowsHide: true, timeout: 15000, maxBuffer: 16 * 1024 * 1024 }
let runtime
let snapshot

async function findRuntime (script) {
  try {
    if (runtime && runtime.expires > Date.now()) {
      await access(runtime.cli)
      return runtime
    }
    const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const { stdout } = await exec(powershell, [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Mode', 'Resolve'
    ], execOptions)
    const { node, root } = JSON.parse(stdout)
    const cli = join(root, 'pm2', 'bin', 'pm2')
    await access(cli)
    runtime = { node, cli, expires: Date.now() + 30000 }
    return runtime
  } catch {
    runtime = null
    throw new Error('Node.js, npm, or global PM2 is unavailable. Install Node.js with npm and rerun electerm Setup with ezpm2gui enabled.')
  }
}

async function run (script, args) {
  const { node, cli } = await findRuntime(script)
  const { stdout } = await exec(node, [cli, ...args, '--no-color'], {
    ...execOptions,
    env: { ...process.env, NO_COLOR: '1' }
  })
  return stdout
}

function list (script) {
  if (snapshot && snapshot.expires > Date.now()) return snapshot.promise
  const promise = run(script, ['jlist']).then(output => {
    // PM2 can write a startup banner before the one-line JSON payload.
    const line = output.split(/\r?\n/).findLast(line => /^\s*\[\s*(?:\{|\])/.test(line))
    if (!line) throw new Error('PM2 did not return a process list')
    return JSON.parse(line)
  })
  snapshot = { promise, expires: Date.now() + 2000 }
  return promise
}

async function tail (path) {
  if (!path) return ''
  const handle = await open(path, 'r').catch(error => {
    if (error.code !== 'ENOENT') throw error
    return null
  })
  if (!handle) return ''
  try {
    const { size } = await handle.stat()
    const buffer = Buffer.alloc(Math.min(size, 48 * 1024))
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, size - buffer.length)
    const lines = buffer.subarray(0, bytesRead).toString('utf8').split(/\r?\n/)
    if (size > buffer.length) lines.shift()
    return lines.slice(-150).join('\n')
  } finally {
    await handle.close()
  }
}

module.exports = async function pm2Workspace (script, { op, processId }) {
  const bulkCommands = { stopAll: 'stop', restartAll: 'restart', deleteAll: 'delete' }
  if (op === 'startAll' || Object.hasOwn(bulkCommands, op)) {
    try {
      if (op === 'startAll') {
        // PM2 restarts stopped IDs to bring them online. Keep running apps up.
        snapshot = null
        const processes = await list(script)
        const ids = processes
          .filter(process => ['stopped', 'errored'].includes(process.pm2_env?.status))
          .map(process => process.pm_id)
          .filter(id => Number.isSafeInteger(id) && id >= 0)
        if (ids.length) await run(script, ['restart', ...ids.map(String)])
      } else {
        await run(script, [bulkCommands[op], 'all'])
      }
    } finally {
      snapshot = null
    }
    return
  }
  if (!['snapshot', 'logs', 'start', 'stop', 'restart'].includes(op)) {
    throw new Error('Unsupported PM2 operation')
  }
  const processes = await list(script)
  if (op === 'snapshot') {
    return processes.map(({ pm_id: id, name, pid, monit, pm2_env: env }) => ({
      id,
      name,
      pid,
      cpu: monit?.cpu ?? 0,
      memory: monit?.memory ?? 0,
      status: env?.status,
      startedAt: pid > 0 ? env?.pm_uptime : null
    }))
  }
  if (!Number.isSafeInteger(processId) || processId < 0) throw new Error('Invalid PM2 process ID')
  const found = processes.find(process => process.pm_id === processId)
  if (!found) throw new Error('The PM2 process no longer exists')
  if (op === 'logs') {
    const [stdout, stderr] = await Promise.all([
      tail(found.pm2_env?.pm_out_log_path),
      tail(found.pm2_env?.pm_err_log_path)
    ])
    return { stdout, stderr }
  }
  if (op === 'start' && found.pm2_env?.status === 'online') return
  // Restart by numeric ID also brings an existing stopped process back online.
  snapshot = null
  try {
    await run(script, [op === 'start' ? 'restart' : op, String(processId)])
  } finally {
    snapshot = null
  }
}
