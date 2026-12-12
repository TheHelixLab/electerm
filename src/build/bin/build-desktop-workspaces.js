const { execFileSync } = require('child_process')
const { copyFileSync, mkdirSync } = require('fs')
const { resolve } = require('path')
const { Arch } = require('builder-util')

const root = resolve(__dirname, '../../..')

function build (arch) {
  const target = {
    x64: 'x86_64-pc-windows-msvc',
    arm64: 'aarch64-pc-windows-msvc'
  }[arch]
  if (!target) throw new Error('Unsupported Windows architecture: ' + arch)

  const cargoRoot = resolve(root, 'src/native/localhost/upstream/core')
  const targetDir = resolve(root, 'work/desktop-workspaces/target')
  execFileSync('cargo', [
    'build', '--locked', '--release', '--target', target, '--target-dir', targetDir,
    '--manifest-path', resolve(cargoRoot, 'Cargo.toml'), '-p', 'electerm-localhost'
  ], { cwd: root, stdio: 'inherit' })
  const output = resolve(root, 'work/desktop-workspaces', arch)
  mkdirSync(output, { recursive: true })
  copyFileSync(resolve(targetDir, target, 'release/electerm-localhost.exe'), resolve(output, 'electerm-localhost.exe'))
  copyFileSync(resolve(root, 'src/build/pm2-setup.ps1'), resolve(output, 'pm2-setup.ps1'))
  copyFileSync(resolve(cargoRoot, '../LICENSE'), resolve(output, 'localhost-LICENSE.txt'))
  return output
}

module.exports = async function afterPack (context) {
  if (context.electronPlatformName !== 'win32' || process.env.ELECTERM_SKIP_LOCALHOST === '1') return
  const arch = Arch[context.arch]
  if (arch !== 'x64' && arch !== 'arm64') return

  const output = build(arch)
  const resources = resolve(context.appOutDir, 'resources')
  for (const name of ['electerm-localhost.exe', 'pm2-setup.ps1', 'localhost-LICENSE.txt']) {
    copyFileSync(resolve(output, name), resolve(resources, name))
  }
}

if (require.main === module) build(process.argv[2] || process.arch)
