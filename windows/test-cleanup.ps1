# Checks updates and file ownership without running the wizard, service, registry, or delayed executable removal.
$ErrorActionPreference = 'Stop'
$base = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$name = 'led-studio-fixture-' + [Guid]::NewGuid().ToString('N')
$temp = Join-Path $base $name
[void][IO.Directory]::CreateDirectory($temp)
try {
  Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
  $package = Join-Path $temp 'payload.zip'
  $program = @('server.py', 'engine.py', 'wiring.py', 'secure.py', 'mapview.js', 'runtime/Test.js', 'studio/js/test.js', 'studio/models/test.glb')
  $data = @('studio/my-effects/Preset.js', 'studio/my-effects/Edited.js', 'config.json', 'scenes/a/remote-state.json', 'library/ABCD1234.bin', 'secure/key.pem')
  $data += @('studio/my-effects/.deleted', 'scenes.json', 'server-settings.json', 'playlists.json', 'layout.json', 'scenes/a/layout.json', 'scene-builder.json')
  $data += @('previews/shape.mark', 'previews/ABCD1234.json.0123456789abcdef.old', 'library/ABCD1234.bin.0123456789abcdef.old')
  $data += @('config.json.0123456789abcdef.old', 'scenes/a/layout.json.0123456789abcdef.old', 'remote-state.json.0123456789abcdef.old')
  $data += @('studio/my-effects/Edited.js.0123456789abcdef.old', 'studio/my-effects/Edited.js.tmp', 'govee-was-off-test.json')
  $data += @('layout-backups/map-controller-legacy-0123456789abcdef.json', 'layout-backups/map-original-legacy-0123456789abcdef.json')
  $unrelated = @('keep.txt', 'runtime/extra.js', 'studio/js/extra.js', 'scenes/a/keep.txt', 'library/keep.bin', 'secure/other.pem', 'studio/my-effects/notes.txt')
  $unrelated += @('config.json.manual.old', 'studio/my-effects/notes.js.manual.old')
  $unrelated += @('layout-backups/map-original-legacy-manual.json')
  $zip = [IO.Compression.ZipFile]::Open($package, 'Create')
  try {
    foreach ($item in ($program + @('studio/my-effects/Preset.js', 'studio/my-effects/fixture.js', 'studio/my-effects/New.js'))) { [void]$zip.CreateEntry($item) }
  } finally { $zip.Dispose() }
  $dll = Join-Path $temp 'fixture.dll'
  $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
  if (!(Test-Path $csc)) { $csc = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe' }
  & $csc /nologo /target:library "/out:$dll" "/resource:$package,payload.zip" /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.ServiceProcess.dll (Join-Path $PSScriptRoot 'setup\Setup.cs')
  if ($LASTEXITCODE) { throw 'Could not compile the setup library.' }
  $core = [Reflection.Assembly]::Load([IO.File]::ReadAllBytes($dll)).GetType('Core')
  [string]$dir = Join-Path $temp 'pretend install'
  $methods = [Reflection.BindingFlags]'Static,NonPublic'
  $runs = $core.GetMethod('RunsCopy', $methods)
  $image = '"' + (Join-Path $dir 'LED Studio.exe') + '" --service'
  if (!$runs.Invoke($null, @($dir, $image, '--service'))) { throw 'The service for this installation was missed.' }
  foreach ($other in @('', $image.Replace('LED Studio.exe', 'Test.exe'), $image.Replace('LED Studio.exe', 'other\LED Studio.exe'), $image.Replace('--service', '--start-server'))) {
    if ($runs.Invoke($null, @($dir, $other, '--service'))) { throw 'Unrelated service matched.' }
  }
  $script = $core.GetMethod('AdminScript', $methods)
  $off = $script.Invoke($null, @($dir, 'python.exe', $false, $false, $true))
  $on = $script.Invoke($null, @($dir, 'python.exe', $true, $false, $false))
  if ($off -notmatch 'sc config .* start= disabled' -or $off -match 'sc delete|netsh|delayed-auto') { throw 'Unsafe startup opt-out.' }
  if ($on -notmatch 'start= delayed-auto' -or $on -match 'start= disabled') { throw 'Automatic startup cannot be re-enabled.' }
  $uninstall = $core.GetMethod('RemoveScript', $methods)
  if ($uninstall.Invoke($null, @($false)) -match 'sc (stop|delete)') { throw 'Uninstall would change another service.' }
  if ($uninstall.Invoke($null, @($true)) -notmatch 'sc delete') { throw 'Uninstall would leave the matching service.' }
  [void][IO.Directory]::CreateDirectory($dir)
  $check = $core.GetMethod('InstallFolder')
  if ($check.Invoke($null, @($dir)) -ne $dir) { throw 'Empty folder rejected.' }
  # Keep-data uninstall in BETA5 predates the marker. Verify the settings,
  # map and custom effect survive a reinstall without claiming a shared folder.
  [string]$legacy = Join-Path $temp 'retained data'
  [void][IO.Directory]::CreateDirectory((Join-Path $legacy 'studio/my-effects'))
  $saved = @{ 'config.json' = '{"controllers":[]}'; 'layout.json' = '{}'; 'studio/my-effects/Personal.js' = '// custom' }
  foreach ($file in $saved.Keys) { [IO.File]::WriteAllText((Join-Path $legacy $file), $saved[$file]) }
  if ($check.Invoke($null, @($legacy)) -ne $legacy) { throw 'BETA5 retained data rejected.' }
  foreach ($extra in @('other.txt', 'mapview.js', 'studio/other.txt', 'server.py')) {
    [string]$shared = Join-Path $temp ('shared-' + [IO.Path]::GetFileName($extra) + [Guid]::NewGuid().ToString('N'))
    Copy-Item -LiteralPath $legacy -Destination $shared -Recurse
    [IO.File]::WriteAllText((Join-Path $shared $extra), 'personal file')
    $blocked = $false
    try { [void]$check.Invoke($null, @($shared)) } catch { $blocked = $true }
    if (!$blocked) { throw "Accepted a shared folder containing $extra." }
  }
  [void]$core.GetMethod('CopyProgram', $methods).Invoke($null, @($legacy))
  foreach ($file in $saved.Keys) {
    if ([IO.File]::ReadAllText((Join-Path $legacy $file)) -ne $saved[$file]) { throw "Reinstall changed $file." }
  }
  foreach ($item in ($program + $data + $unrelated)) {
    $path = Join-Path $dir $item
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path))
    [IO.File]::WriteAllText($path, 'fixture')
  }
  $blocked = $false
  try { [void]$check.Invoke($null, @($dir)) } catch { $blocked = $true }
  if (!$blocked) { throw 'A new installation accepted a shared folder.' }
  [IO.File]::WriteAllText((Join-Path $dir '.led-studio-install'), 'LED Studio')
  if ($check.Invoke($null, @($dir)) -ne $dir) { throw 'Cannot reinstall after keeping data.' }

  # Stable and beta builds may share a base version. Test the same decision the wizard uses.
  $version = $core.GetField('Version').GetValue($null)
  $beta = $core.GetField('Beta').GetValue($null)
  $versions = @(
    @{ number = '1.0'; tag = 'BETA20'; action = 'Update' }
    @{ number = '999.0'; tag = ''; action = 'Go back' }
    @{ number = $version; tag = $beta; action = 'Reinstall' }
  )
  if ($beta) {
    $number = [int]$beta.Substring(4)
    $versions += @(
      @{ number = $version; tag = ''; action = 'Update' }
      @{ number = $version; tag = "BETA$($number - 1)"; action = 'Update' }
      @{ number = $version; tag = "BETA$($number + 10)"; action = 'Go back' }
    )
  }
  foreach ($case in $versions) {
    $server = 'VERSION = "' + $case.number + '"' + [Environment]::NewLine + 'BETA = "' + $case.tag + '"'
    [IO.File]::WriteAllText((Join-Path $dir 'server.py'), $server)
    $installed = $core.GetMethod('InstalledVersion').Invoke($null, @($dir))
    $action = $core.GetMethod('InstallAction').Invoke($null, @($installed))
    if ($installed -cne "$($case.number) $($case.tag)".Trim() -or $action -cne $case.action) {
      throw "Wrong update choice for $server (saw $installed and $action)."
    }
  }

  # The .deleted file contains 'fixture'. The update should skip that preset and the already edited one.
  $copy = $core.GetMethod('CopyProgram', [Reflection.BindingFlags]'Static, NonPublic')
  if ($copy.Invoke($null, @($dir)) -ne 1 -or !(Test-Path -LiteralPath (Join-Path $dir 'studio/my-effects/New.js'))) { throw 'Missing new preset.' }
  if (Test-Path -LiteralPath (Join-Path $dir 'studio/my-effects/fixture.js')) { throw 'An update restored a deleted preset.' }
  foreach ($item in $program) {
    if ([IO.File]::ReadAllText((Join-Path $dir $item)) -ne '') { throw "The update did not replace $item." }
  }
  foreach ($item in ($data + $unrelated)) {
    if ([IO.File]::ReadAllText((Join-Path $dir $item)) -ne 'fixture') { throw "Update changed $item." }
  }
  'Windows update fixture passed.'

  [void]$core.GetMethod('RemoveOwnFiles').Invoke($null, @($dir))
  foreach ($item in $program) {
    if (Test-Path -LiteralPath (Join-Path $dir $item)) { throw "Program file left behind in the fixture: $item" }
  }
  foreach ($item in ($data + $unrelated)) {
    if ([IO.File]::ReadAllText((Join-Path $dir $item)) -ne 'fixture') { throw "Lost fixture file: $item" }
  }
  [void]$core.GetMethod('RemoveData').Invoke($null, @($dir))
  foreach ($item in $data) {
    if (Test-Path -LiteralPath (Join-Path $dir $item)) { throw "Data left behind in the fixture: $item" }
  }
  foreach ($item in $unrelated) {
    if ([IO.File]::ReadAllText((Join-Path $dir $item)) -ne 'fixture') { throw "Lost unrelated file: $item" }
  }
  'Windows cleanup fixture passed.'
} finally {
  $actual = (Resolve-Path -LiteralPath $temp).ProviderPath
  if ($actual -ne [IO.Path]::GetFullPath((Join-Path $base $name))) { throw 'Unexpected test folder.' }
  Remove-Item -LiteralPath $actual -Recurse -Force
}
