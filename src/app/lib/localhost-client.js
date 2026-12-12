const { spawn } = require('child_process')
const { createInterface } = require('readline')

class LocalhostClient {
  constructor (file, directory) {
    this.child = spawn(file, [directory], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    this.pending = new Map()
    this.nextId = 0
    this.diagnostics = ''
    this.child.stderr.setEncoding('utf8')
    this.child.stderr.on('data', text => {
      this.diagnostics = (this.diagnostics + text).slice(-4096)
    })
    createInterface({ input: this.child.stdout }).on('line', line => {
      try {
        const { id, value, error } = JSON.parse(line)
        const request = this.pending.get(id)
        if (request) request.finish(error ? new Error(error) : null, value)
      } catch (err) {
        this.fail(new Error('Invalid response from localhost', { cause: err }))
        this.child.stdin.end()
      }
    })
    this.child.stdin.on('error', () => {})
    this.closed = new Promise(resolve => {
      this.child.once('error', error => this.fail(error))
      this.child.once('close', () => {
        this.fail(new Error(this.diagnostics.trim() || 'localhost stopped'))
        resolve()
      })
    })
  }

  fail (error) {
    this.error = error
    for (const { finish } of this.pending.values()) finish(error)
  }

  call (request) {
    if (this.error || this.child.stdin.writableEnded) {
      return Promise.reject(this.error || new Error('localhost is shutting down'))
    }
    if (this.pending.size >= 32) return Promise.reject(new Error('localhost is busy'))
    const id = ++this.nextId
    return new Promise((resolve, reject) => {
      const finish = (error, value) => {
        clearTimeout(timer)
        this.pending.delete(id)
        if (error) reject(error)
        else resolve(value)
      }
      const timer = setTimeout(() => finish(new Error('localhost took too long to respond')), 120000)
      this.pending.set(id, { finish })
      this.child.stdin.write(JSON.stringify({ ...request, id }) + '\n', 'utf8', error => {
        if (error) finish(error)
      })
    })
  }

  async close () {
    this.child.stdin.end()
    const timeout = setTimeout(() => this.child.kill(), 12000)
    await this.closed
    clearTimeout(timeout)
  }
}

module.exports = LocalhostClient
