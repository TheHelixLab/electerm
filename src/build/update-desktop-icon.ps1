param(
  [Parameter(Mandatory = $true)][string]$ShortcutPath,
  [Parameter(Mandatory = $true)][string]$AppPath,
  [Parameter(Mandatory = $true)][string]$IconPath
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $ShortcutPath -PathType Leaf)) { return }

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($ShortcutPath)
if ($shortcut.TargetPath -ine $AppPath) { return }

$iconLocation = "$IconPath,0"
if ($shortcut.IconLocation -ine $iconLocation) {
  $shortcut.IconLocation = $iconLocation
  $shortcut.Save()
}
