# Run only in a disposable Windows CI user profile.
$ErrorActionPreference = 'Stop'
$installer = (Get-Item .\dist\Within-Reason-*-win-x64.exe).FullName
$root = Join-Path $env:RUNNER_TEMP 'wr-install'
$binary = Join-Path $root 'Within Reason Desktop.exe'
$uninstaller = Join-Path $root 'Uninstall Within Reason Desktop.exe'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Within Reason Desktop.lnk'
$expected = (Get-FileHash '.\dist\win-unpacked\resources\app.asar').Hash
$package = Get-Content -Raw package.json | ConvertFrom-Json
$version = $package.version -replace '-beta\.', '.'
if ($version.Split('.').Length -eq 3) { $version += '.0' }

function Assert-ProductMetadata([string] $file) {
  $v = (Get-Item -LiteralPath $file).VersionInfo
  if ($v.ProductName -cne $package.productName -or $v.ProductVersion -cne $version -or
      $v.FileVersion -cne $version -or $v.ProductVersionRaw.ToString() -ne $version -or
      $v.FileVersionRaw.ToString() -ne $version) {
    throw "Unexpected version information in $file for $version ($v)"
  }
}

function Assert-InstallerPlugins([string] $file) {
  $listing = & 7z l -slt $file
  if ($LASTEXITCODE -ne 0 -or !($listing -match 'Type = Nsis') -or ($listing -match 'WinShell\.dll')) {
    throw "Failed NSIS plug-in inspection for $file"
  }
}

Assert-ProductMetadata $installer
Assert-InstallerPlugins $installer
foreach ($options in @("/S /D=$root", "/S --updated")) {
  $proc = Start-Process -FilePath $installer -ArgumentList $options -Wait -PassThru
  if ($proc.ExitCode -ne 0) { throw 'Silent install failed' }
  foreach ($file in @($binary, $uninstaller, "$root\resources\launcher\within-reason-launcher.exe")) {
    Assert-ProductMetadata $file
  }
  Assert-InstallerPlugins $uninstaller
  if (Get-ChildItem $root -Recurse -Include elevate.exe,d3dcompiler_47.dll,WinShell.dll) { throw 'Unexpected bundled dependency' }
  if ((Get-FileHash "$root\resources\app.asar").Hash -ne $expected) { throw 'Unexpected installed build' }
  if (Get-Process -Name 'Within Reason Desktop' -ErrorAction SilentlyContinue) { throw 'Unexpected relaunch' }
  if (!(Test-Path $shortcut) -or (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut).TargetPath -ne $binary) {
    throw 'Start menu shortcut missing or points to a different application'
  }
  if ($options -like '*/D=*') {
    # Simulate an older app directory and require an actual replacement.
    Copy-Item "$env:SystemRoot\System32\d3dcompiler_47.dll" $root
    Remove-Item "$root\resources\app.asar"
  }
}
$proc = Start-Process -FilePath $uninstaller -ArgumentList "/S _?=$root" -Wait -PassThru
if ($proc.ExitCode -ne 0 -or (Test-Path $binary) -or (Test-Path $shortcut)) {
  throw 'Uninstall failed to remove Desktop and its shortcut'
}
