# Builds the two downloads people install from, into the dist folder:
#   LED-Studio-Windows-Setup.zip  for Windows  (the setup program, LED-Studio-Windows-Setup.exe, with the server packed inside it)
#   LED-Studio-Ubuntu.tar.gz      for Ubuntu   (the led-studio folder: the server, its pages and install.sh)
# Each holds only what an installation needs: no test tools, no notes, and nothing for the other system.
#   powershell -ExecutionPolicy Bypass -File dev-tools\make_downloads.ps1
# The Ubuntu one is taken from the last commit, so commit first. The version is the number in led-studio\server.py
# (VERSION) and windows\setup\Setup.cs (Version); change both for a new one. To publish:
#   gh release create v<version> dist\LED-Studio-Windows-Setup.zip dist\LED-Studio-Ubuntu.tar.gz --title "LED Studio <version>" --notes "..."
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$dist = Join-Path $root 'dist'

$uncommitted = git -C $root status --porcelain -- led-studio
if ($uncommitted) { throw "Commit the changes in led-studio first, so that both downloads carry the same version:`n$($uncommitted -join "`n")" }

New-Item -ItemType Directory -Force $dist | Out-Null
& (Join-Path $root 'windows\build.ps1')

# The Windows download is the setup program inside a zip: browsers are far readier to warn about, or block, a
# program that few people have downloaded yet than a zip. Only the zip is left in dist.
$exe = Join-Path $dist 'LED-Studio-Windows-Setup.exe'
$zip = Join-Path $dist 'LED-Studio-Windows-Setup.zip'
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -LiteralPath $exe -DestinationPath $zip -CompressionLevel Optimal
Remove-Item $exe -Force
"Built: $zip ($([math]::Round((Get-Item $zip).Length / 1KB)) KB, LED-Studio-Windows-Setup.exe inside)"

$tar = Join-Path $dist 'LED-Studio-Ubuntu.tar.gz'
if (Test-Path $tar) { Remove-Item $tar -Force }
git -C $root -c core.autocrlf=false archive --format=tar.gz --prefix=led-studio/ -o $tar 'HEAD:led-studio'
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $tar)) { throw 'The Ubuntu download could not be made.' }
$files = (git -C $root ls-tree -r --name-only 'HEAD:led-studio' | Measure-Object).Count
"Built: $tar ($([math]::Round((Get-Item $tar).Length / 1KB)) KB, $files files inside)"
