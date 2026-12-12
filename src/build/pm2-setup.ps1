param(
  [ValidateSet('Resolve', 'Check', 'Install')]
  [string]$Mode = 'Resolve'
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$env:NO_COLOR = '1'

function Find-NodeAndNpm {
  # Looking up node.exe instead of the Electron runtime also handles version-manager shims.
  $nodeCommands = @(Get-Command node.exe -CommandType Application -All -ErrorAction SilentlyContinue)
  $npmCommands = @(Get-Command npm.cmd -CommandType Application -All -ErrorAction SilentlyContinue)
  $npmFolders = @($npmCommands | ForEach-Object { Split-Path -Parent $_.Source })

  foreach ($command in $nodeCommands) {
    $node = $command.Source
    try { $version = & $node --version 2>$null } catch { continue }
    if ($LASTEXITCODE -ne 0 -or "$version" -notmatch '^v\d+\.\d+\.\d+') { continue }
    $folders = $npmFolders + @(Split-Path -Parent $node)

    foreach ($folder in ($folders | Select-Object -Unique)) {
      $candidate = Join-Path $folder 'node_modules\npm\bin\npm-cli.js'
      if (-not (Test-Path -LiteralPath $candidate -PathType Leaf)) { continue }
      try { $version = & $node $candidate --version 2>$null } catch { continue }
      if ($LASTEXITCODE -eq 0 -and "$version" -match '^\d+\.\d+\.\d+') {
        return @{ node = $node; npm = $candidate }
      }
    }
  }
  return $null
}

function Find-GlobalRoot($runtime) {
  $paths = & $runtime.node $runtime.npm root -g
  if ($LASTEXITCODE -ne 0) { throw 'Could not resolve the npm global package directory.' }
  $root = $paths | Select-Object -Last 1
  if (-not $root -or -not [IO.Path]::IsPathRooted($root)) {
    throw 'npm returned an invalid global package directory.'
  }
  # Some npm versions redact token-like folder names in command output.
  if ($root.Contains('*')) {
    if ($env:NPM_CONFIG_PREFIX -and [IO.Path]::IsPathRooted($env:NPM_CONFIG_PREFIX)) {
      return (Join-Path $env:NPM_CONFIG_PREFIX 'node_modules')
    }
    throw 'npm hid part of its global directory. Set NPM_CONFIG_PREFIX to the full prefix and retry.'
  }
  return $root
}

function Test-GlobalPM2($root) {
  $package = Join-Path $root 'pm2'
  if (-not (Test-Path -LiteralPath (Join-Path $package 'bin\pm2') -PathType Leaf)) {
    return $false
  }
  try {
    $manifest = Get-Content -LiteralPath (Join-Path $package 'package.json') -Raw | ConvertFrom-Json
    return ($manifest.name -eq 'pm2' -and [bool]$manifest.version)
  } catch {
    return $false
  }
}

function Install-PM2($runtime) {
  $folder = Join-Path $env:LOCALAPPDATA 'electerm\setup-logs'
  New-Item -ItemType Directory -Path $folder -Force | Out-Null
  $log = Join-Path $folder ('pm2-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '-' + $PID + '.log')
  $npmErrorLog = $log + '.stderr'
  try {
    # Invoke npm's JS launcher with Node so paths are passed without cmd.exe expansion.
    $arguments = '"' + $runtime.npm + '" install pm2 -g'
    $npm = Start-Process -FilePath $runtime.node -ArgumentList $arguments -PassThru -WindowStyle Hidden `
      -RedirectStandardOutput $log -RedirectStandardError $npmErrorLog
    # Keep the process handle open so PowerShell 5 can read the exit code.
    $null = $npm.Handle
    if (-not $npm.WaitForExit(300000)) {
      & (Join-Path $env:SystemRoot 'System32\taskkill.exe') /PID $npm.Id /T /F *> $null
      Write-Output "PM2 installation timed out. Log: $log"
      return 11
    }
    $npm.WaitForExit()
    if ($npm.ExitCode -ne 0) {
      $reason = Get-Content -LiteralPath $npmErrorLog -Tail 15 | Where-Object { $_ -match 'npm (error|ERR!).*(code|EACCES|EPERM|network)' } | Select-Object -First 1
      Write-Output "npm exited with code $($npm.ExitCode). $reason Log: $log"
      return 12
    }
    # npm may create the configured global prefix on the first install.
    if (-not (Test-GlobalPM2 (Find-GlobalRoot $runtime))) {
      Write-Output "npm completed but global PM2 was not found. Log: $log"
      return 13
    }
    return 0
  } catch {
    Write-Output "$($_.Exception.Message) Log: $log"
    return 14
  } finally {
    if (Test-Path -LiteralPath $npmErrorLog -PathType Leaf) {
      if (Test-Path -LiteralPath $log -PathType Leaf) {
        $stderr = Get-Content -LiteralPath $npmErrorLog -Raw
        if ($stderr) { Add-Content -LiteralPath $log -Value $stderr }
      }
      Remove-Item -LiteralPath $npmErrorLog -ErrorAction SilentlyContinue
    }
  }
}

try {
  $runtime = Find-NodeAndNpm
  if ($null -eq $runtime) { exit 10 }
  $root = Find-GlobalRoot $runtime
  if ($Mode -eq 'Resolve') {
    @{ node = $runtime.node; root = $root } | ConvertTo-Json -Compress
    exit 0
  }
  $hasPM2 = Test-GlobalPM2 $root
  if ($Mode -eq 'Check') {
    # The installer treats 20 as a successful check with PM2 already present.
    if ($hasPM2) { exit 20 }
    exit 0
  }
  if ($hasPM2) {
    Write-Output 'Global PM2 is already installed. Skipping installation.'
    exit 0
  }
  $result = @(Install-PM2 $runtime)
  if ($result.Count -gt 1) {
    $result[0..($result.Count - 2)] | Write-Output
  }
  exit $result[-1]
} catch {
  Write-Output $_.Exception.Message
  exit 14
}
