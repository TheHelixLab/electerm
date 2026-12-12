# Terminal-Explorer 本地启动与 Windows 打包

本手册适用于 `terminal-explorer` 分支。命令在仓库根目录的 PowerShell 中执行，示例路径为 `F:\electerm`。

## 1. 准备环境

- **Node.js 和 npm**。仓库 Windows 构建工作流使用 Node.js 24.x。
- **Yarn Classic 1.x**。准备打包目录时会调用 `yarn autoclean`。
- **Rust stable 和 Cargo**。用于编译 localhost 辅助程序。
- **Visual Studio C++ Build Tools 和 Windows SDK**。用于链接 Rust 的 MSVC 目标及编译需要本地构建的 npm 模块。编译 npm 原生依赖时还需要 Python 3。

```powershell
Set-Location F:\electerm
git switch terminal-explorer
git status -sb
node --version
npm.cmd --version
yarn.cmd --version
cargo --version
rustup target add x86_64-pc-windows-msvc

# 当前 PowerShell 会话采用与 Windows 工作流相同的 npm 依赖解析设置
$env:npm_config_legacy_peer_deps = 'true'
npm.cmd install
```

如尚未安装 Yarn Classic，可用 `npm.cmd install -g yarn@1` 安装。之后仍在设置了 `npm_config_legacy_peer_deps` 的窗口执行需要安装依赖的步骤。

## 2. 本地启动

在第一个 PowerShell 窗口启动 Vite，并保持窗口运行。

```powershell
Set-Location F:\electerm
npm.cmd start
```

在第二个窗口编译 localhost 辅助程序，然后启动 Electron。

```powershell
Set-Location F:\electerm
node .\src\build\bin\build-desktop-workspaces.js x64
npm.cmd run app
```

Vite 默认监听 `127.0.0.1:5570`。localhost 开发入口读取 `work/desktop-workspaces/x64/electerm-localhost.exe`。修改 Rust 代码后，重新执行辅助程序构建，再重启 Electron。ezpm2gui 的显示条件依赖 Windows 安装选择，需要用 NSIS 安装包验证。

## 3. 构建 Windows x64 安装包

退出正在使用当前构建目录的 electerm，再执行以下命令。

```powershell
Set-Location F:\electerm
$env:npm_config_legacy_peer_deps = 'true'
$env:WORKFLOW_NAME = 'win-nsis'

npm.cmd run compile
npm.cmd run prepare-file

.\node_modules\.bin\electron-builder.cmd --win nsis --x64 --config .\src\build\electron-builder.json --config.directories.output=dist/windows-local-x64 --config.win.signExecutable=false --publish never
```

- `compile` 构建前端资源和 HTML，`prepare-file` 准备 `work/app` 中的应用文件与运行时依赖。复用已有 `work` 时可用上面分开的命令。若要改用 `npm.cmd run b` 做干净构建，先备份放在 `work` 里的资料，因为它会清空整个 `work`。
- 打包所用的配置是 [src/build/electron-builder.json](../build/electron-builder.json)。其中的 `afterPack` 会构建并复制 localhost 辅助程序和 PM2 脚本，`nsis.include` 会加入 ezpm2gui 安装选项，`win.icon` 指向 Terminal-Explorer 图标。
- 本地命令跳过签名和发布，仍会写入 Windows EXE 的图标资源。安装包位于 `dist/windows-local-x64/`，命名为 `electerm-<版本>-win-x64-installer.exe`。
- 构建 ARM64 时使用 `rustup target add aarch64-pc-windows-msvc`，把打包参数改为 `--arm64` 并另设输出目录。构建环境需要 ARM64 C++ 链接库及 ARM64 Electron 的原生依赖。仓库的 ARM64 工作流使用 Windows ARM64 运行器。

## 4. 验证安装包

先确认打包目录包含两个运行文件。

```powershell
Get-Item .\dist\windows-local-x64\win-unpacked\resources\electerm-localhost.exe
Get-Item .\dist\windows-local-x64\win-unpacked\resources\pm2-setup.ps1
```

运行本次生成的安装包，依次检查以下项目。

1. 安装向导出现「启用 ezpm2gui」选项，首次默认关闭。取消勾选可直接继续。勾选后需通过 Node.js 和 npm 检查，已有的全局 PM2 会直接复用，缺少时会执行 `npm install pm2 -g`。
2. 启动应用后，侧栏显示 localhost。勾选启用 ezpm2gui 后也应显示该入口。
3. localhost 新建项目时，选择含 `package.json` 的目录，确认能扫描出启动脚本。保存勾选项后，可验证项目和服务的删除操作。
4. 确认桌面快捷方式使用 Terminal-Explorer 图标，应用窗口打开时托盘也有图标。

## 常见问题

| 现象 | 检查项 |
| --- | --- |
| localhost 和 ezpm2gui 都没有入口，图标也是旧版 | 检查构建日志的 `loaded configuration`，应指向当前分支的配置。旧版 `work/electron-builder-*.json` 快照可能缺少构建钩子、安装选项和新图标。 |
| localhost 在本地开发中不显示 | 确认已为当前 Electron 架构构建 `work/desktop-workspaces/<架构>/electerm-localhost.exe`，然后重启 Electron。 |
| ezpm2gui 安装后不显示 | 确认安装时已勾选，并检查安装目录下的 `electerm-ezpm2gui.enabled`、`resources/pm2-setup.ps1` 及侧栏显隐设置。 |
| Rust 链接失败，提示找不到 `link.exe` 或 `msvcrt.lib` | 检查 Visual Studio C++ Build Tools 和 Windows SDK 是否安装了目标架构的组件。ARM64 Rust 目标还需要 ARM64 的 MSVC 链接库。 |
