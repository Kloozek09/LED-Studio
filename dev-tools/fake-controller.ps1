# Fake Twinkly controller: makes this PC look like a Twinkly device so the phone app sends effects here,
# so the server and LED Studio can be tried out without touching the real lights. What it is sent, and its log,
# go into dev-tools\dev-data\pretend-controller\ (which is not kept in git).
#
# SAFETY: this script only LISTENS. It never opens a connection to anything. The only things it sends are
# replies to whoever contacted it, and it drops anything that comes from the real controllers' addresses
# (read from led-studio\layout.json, when there is one), so it has no interaction with the real lights at all.
param(
  [int]$Leds = 600,               # how many LEDs to pretend to have (600 = a standard Strings 600; 0 = the whole tree)
  [string]$Name = 'PC Capture',
  [int]$HttpPort = 80
)

$ErrorActionPreference = 'Stop'
$inv = [Globalization.CultureInfo]::InvariantCulture
$root = Join-Path (Split-Path $PSScriptRoot -Parent) 'led-studio'      # the server folder, for its layout.json
$capDir = Join-Path $PSScriptRoot 'dev-data\pretend-controller'
New-Item -ItemType Directory -Force $capDir | Out-Null
$logFile = Join-Path $capDir 'fake-controller.log'

$layoutPath = Join-Path $root 'layout.json'
if (Test-Path $layoutPath) {
  $layout = Get-Content $layoutPath -Raw | ConvertFrom-Json
} else {
  # No lights have been set up in this copy: pretend to be a string wound round a cone.
  $count = 600
  if ($Leds -gt 0) { $count = $Leds }
  $made = New-Object 'System.Collections.Generic.List[double]'
  for ($i = 0; $i -lt $count; $i++) {
    $up = 1 - [Math]::Sqrt(1 - 0.995 * $i / [Math]::Max(1, $count - 1))
    $out = 0.04 + 0.92 * (1 - $up)
    $made.Add($out * [Math]::Cos(94.2 * $up)); $made.Add($up); $made.Add($out * [Math]::Sin(94.2 * $up))
  }
  $layout = [pscustomobject]@{ ledCount = $count; coords = $made.ToArray(); devices = @() }
}
$realControllers = @($layout.devices | ForEach-Object { $_.ip })
if ($Leds -le 0 -or $Leds -gt $layout.ledCount) { $Leds = $layout.ledCount }

$myIp = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1).IPv4Address.IPAddress
if (-not $myIp) { throw 'Could not find this PC''s network address.' }

# A made-up identity, clearly not one of the real devices.
# The app masks the first MAC byte with 0xFD before checking the login reply, so that bit must be clear here.
$macBytes = [byte[]](0x00, 0x54, 0x57, 0x50, 0x43, 0x01)
$mac = ($macBytes | ForEach-Object { $_.ToString('x2') }) -join ':'
$deviceUuid = '7C0FFEE0-5043-4341-5054-555245000001'
$layoutUuid = '7C0FFEE0-5043-4341-5054-4C41594F5554'

function Write-Log([string]$text) {
  $line = '{0}  {1}' -f (Get-Date -Format 'HH:mm:ss.fff'), $text
  Write-Host $line
  Add-Content -Path $logFile -Value $line -Encoding UTF8
}

# ---------- state ----------
$st = @{
  mode = 'movie'; name = $Name; brightness = 100; saturation = 100
  movies = New-Object System.Collections.ArrayList
  current = -1; newMeta = $null; pendingData = $null
  frameDelay = 83; framesNumber = 0
  started = Get-Date
  tokens = @{}; store = @{}
  group = [ordered]@{ mode = 'none'; compat_mode = 0 }
  drv = [ordered]@{ t0h = 4000; t0l = 4000; t1h = 4000; t1l = 6500; tendh = 2000; tendl = 11500 }
}
# What the app has stored on this "device" survives restarts, as it would on a real controller.
$stateFile = Join-Path $capDir 'fake-state.json'
if (Test-Path $stateFile) {
  try {
    $saved = Get-Content $stateFile -Raw | ConvertFrom-Json
    if ($saved.name) { $st.name = [string]$saved.name }
    if ($saved.store) { foreach ($p in $saved.store.PSObject.Properties) { $st.store[$p.Name] = [ordered]@{ value = $p.Value.value; format = [string]$p.Value.format } } }
    foreach ($mv in @($saved.movies)) {
      if ($mv) { [void]$st.movies.Add([ordered]@{ id = $st.movies.Count; name = [string]$mv.name; unique_id = [string]$mv.unique_id; descriptor_type = [string]$mv.descriptor_type; leds_per_frame = [int]$mv.leds_per_frame; frames_number = [int]$mv.frames_number; fps = [double]$mv.fps }) }
    }
    if ($st.movies.Count) { $st.current = 0 }
    if ($saved.group) { $g = [ordered]@{}; foreach ($p in $saved.group.PSObject.Properties) { $g[$p.Name] = $p.Value }; $st.group = $g }
  } catch { }
}
function Save-State {
  [IO.File]::WriteAllText($stateFile, ([ordered]@{ name = $st.name; store = $st.store; group = $st.group; movies = @($st.movies) } | ConvertTo-Json -Depth 6))
}
$script:headerDumps = 40   # set to 0 to log the headers of the next 40 requests
$rt = @{ frames = New-Object System.Collections.ArrayList; first = $null; last = $null; buf = $null; got = 0 }

# The layout the app reads back: the tree's own coordinates.
$sb = New-Object Text.StringBuilder
for ($i = 0; $i -lt $Leds; $i++) {
  if ($i) { [void]$sb.Append(',') }
  [void]$sb.Append(('{{"x":{0},"y":{1},"z":{2}}}' -f $layout.coords[3 * $i].ToString('0.######', $inv), $layout.coords[3 * $i + 1].ToString('0.######', $inv), $layout.coords[3 * $i + 2].ToString('0.######', $inv)))
}
$layoutJson = '{"source":"3d","synthesized":false,"uuid":"' + $layoutUuid + '","coordinates":[' + $sb.ToString() + '],"code":1000}'

# ---------- helpers ----------
function Get-ChallengeResponse([byte[]]$challenge) {
  # Same scheme real devices use: RC4 with a key derived from the MAC, then SHA-1.
  $shared = [Text.Encoding]::ASCII.GetBytes('evenmoresecret!!')
  $key = New-Object byte[] $shared.Length
  $masked = [byte[]]$macBytes.Clone(); $masked[0] = $masked[0] -band 0xFD
  for ($i = 0; $i -lt $shared.Length; $i++) { $key[$i] = $shared[$i] -bxor $masked[$i % 6] }
  $S = [byte[]](0..255); $j = 0
  for ($i = 0; $i -lt 256; $i++) { $j = ($j + $S[$i] + $key[$i % $key.Length]) % 256; $t = $S[$i]; $S[$i] = $S[$j]; $S[$j] = $t }
  $out = New-Object byte[] $challenge.Length; $i = 0; $j = 0
  for ($n = 0; $n -lt $challenge.Length; $n++) {
    $i = ($i + 1) % 256; $j = ($j + $S[$i]) % 256; $t = $S[$i]; $S[$i] = $S[$j]; $S[$j] = $t
    $out[$n] = $challenge[$n] -bxor $S[($S[$i] + $S[$j]) % 256]
  }
  $sha = [Security.Cryptography.SHA1]::Create()
  return (($sha.ComputeHash($out) | ForEach-Object { $_.ToString('x2') }) -join '')
}

function Save-Capture([string]$name, [byte[]]$data, [int]$ledCount, [int]$bytesPerLed, [double]$fps, [string]$source, [string]$uid) {
  if (-not $data -or $ledCount -le 0) { return }
  $frames = [math]::Floor($data.Length / ($ledCount * $bytesPerLed))
  if ($frames -lt 1) { Write-Log "  (ignored $($data.Length) bytes: not a whole frame for $ledCount LEDs)"; return }
  $safe = ($name -replace '[^A-Za-z0-9 _\-]', '').Trim()
  if (-not $safe) { $safe = 'effect' }
  $base = '{0}-{1}' -f (Get-Date -Format 'yyyyMMdd-HHmmss'), $safe
  $n = 1; $final = $base
  while (Test-Path (Join-Path $capDir "$final.json")) { $n++; $final = "$base-$n" }
  [IO.File]::WriteAllBytes((Join-Path $capDir "$final.bin"), $data)
  $meta = [ordered]@{ name = $name; fps = [math]::Round($fps, 3); leds = $ledCount; frames = $frames; bytesPerLed = $bytesPerLed; source = $source; uniqueId = $uid; captured = (Get-Date -Format 's') }
  [IO.File]::WriteAllText((Join-Path $capDir "$final.json"), ($meta | ConvertTo-Json -Compress))
  Write-Log "  *** CAPTURED '$name': $frames frames, $ledCount LEDs, $([math]::Round($fps, 2)) fps -> captures\$final.bin"
}

function Get-ModeObject {
  $o = [ordered]@{ mode = $st.mode; detect_mode = 0; shop_mode = 0 }
  if ($st.mode -eq 'movie' -and $st.current -ge 0 -and $st.current -lt $st.movies.Count) {
    $m = $st.movies[$st.current]; $o.id = $m.id; $o.unique_id = $m.unique_id; $o.name = $m.name
  }
  return $o
}

function Read-JsonBody([byte[]]$body) {
  if (-not $body -or -not $body.Length) { return $null }
  try { return ([Text.Encoding]::UTF8.GetString($body) | ConvertFrom-Json) } catch { return $null }
}

# Returns a hashtable (sent as JSON with code 1000) or a ready JSON string.
function Invoke-Api([string]$method, [string]$path, [byte[]]$body) {
  $json = $null
  switch -Regex ("$method $path") {
    '^GET gestalt$' {
      return [ordered]@{ product_name = 'Twinkly'; hardware_version = '308'; bytes_per_led = 3; hw_id = '504300'; flash_size = 64; led_type = 19
        product_code = 'TWS600STP'; fw_family = 'M'; device_name = $st.name; uptime = [string][int]((Get-Date) - $st.started).TotalMilliseconds
        mac = $mac; uuid = $deviceUuid; max_supported_led = $Leds; number_of_led = $Leds; led_profile = 'RGB'; frame_rate = 12.0
        measured_frame_rate = 12.0; movie_capacity = 2245; max_movies = 55; wire_type = 2; compatibility_mode = 'enabled'; copyright = 'LEDWORKS 2021' }
    }
    '^POST login$' {
      $json = Read-JsonBody $body
      $challenge = New-Object byte[] 0
      try { $challenge = [Convert]::FromBase64String([string]$json.challenge) } catch { }
      $token = New-Object byte[] 8; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($token)
      return [ordered]@{ authentication_token = [Convert]::ToBase64String($token); authentication_token_expires_in = 14400; 'challenge-response' = (Get-ChallengeResponse $challenge) }
    }
    '^GET v2/device/config$' {
      $half = [math]::Floor($Leds / 2)
      return [ordered]@{ led_drv = 'p9866j'; led_type = 19; led_id = 0; bytes_per_led = 3; led_profile = 'RGB'; max_brightness = 255; drv_params = $st.drv
        ports = @([ordered]@{ port_id = 0; mirrors = @(1); strings = @([ordered]@{ start = 0; len = $half }) }, [ordered]@{ port_id = 1; strings = @([ordered]@{ start = $half; len = $Leds - $half }) })
        layout = [ordered]@{ uuid = $layoutUuid } }
    }
    '^GET led/driver_params$' { return $st.drv }
    '^GET application/group$' { return [ordered]@{ group = $st.group } }
    '^POST application/group$' {
      $json = Read-JsonBody $body
      if ($json.group) { $g = [ordered]@{}; foreach ($p in $json.group.PSObject.Properties) { $g[$p.Name] = $p.Value }; $st.group = $g }
      return @{}
    }
    '^POST v2/store/' {
      $json = Read-JsonBody $body
      $st.store[($path -replace '^v2/store/', '')] = [ordered]@{ value = $json.value; format = [string]$json.format }
      return @{}
    }
    '^GET v2/store/' {
      $entry = $st.store[($path -replace '^v2/store/', '')]
      if ($entry) { return $entry }
      return '@404'     # real controllers answer 404 for a key that was never stored
    }
    '^GET fw/version$' { return [ordered]@{ version = '2.11.0' } }
    '^GET device_name$' { return [ordered]@{ name = $st.name } }
    '^POST device_name$' { $json = Read-JsonBody $body; if ($json.name) { $st.name = [string]$json.name }; return [ordered]@{ name = $st.name } }
    '^GET led/mode$' { return (Get-ModeObject) }
    '^POST led/mode$' {
      $json = Read-JsonBody $body
      if ($json.mode) { $st.mode = [string]$json.mode }
      return @{}
    }
    '^GET led/layout/full$' { return $layoutJson }
    '^POST led/layout/full$' {
      $json = Read-JsonBody $body
      $count = @($json.coordinates).Count
      [IO.File]::WriteAllBytes((Join-Path $capDir ('layout-from-app-{0}.json' -f (Get-Date -Format 'yyyyMMdd-HHmmss'))), $body)
      Write-Log "  (the app sent a layout with $count points; saved, not applied)"
      return [ordered]@{ parsed_coordinates = $count }
    }
    '^GET led/config$' {
      $half = [math]::Floor($Leds / 2)
      return [ordered]@{ strings = @([ordered]@{ first_led_id = 0; length = $half }, [ordered]@{ first_led_id = $half; length = $Leds - $half }) }
    }
    '^GET led/movie/config$' {
      return [ordered]@{ frame_delay = $st.frameDelay; leds_number = $Leds; loop_type = 0; frames_number = $st.framesNumber; sync = [ordered]@{ mode = 'none'; compat_mode = 0 } }
    }
    '^POST led/movie/full$' {
      $st.pendingData = $body
      $frames = [math]::Floor($body.Length / ($Leds * 3))
      $st.framesNumber = $frames
      return [ordered]@{ frames_number = $frames }
    }
    '^POST led/movie/config$' {
      $json = Read-JsonBody $body
      if ($json.frame_delay) { $st.frameDelay = [int]$json.frame_delay }
      if ($st.pendingData) {
        $ledCount = $Leds; if ($json.leds_number) { $ledCount = [int]$json.leds_number }
        Save-Capture 'Movie' $st.pendingData $ledCount 3 (1000.0 / [math]::Max(1, $st.frameDelay)) 'movie' ''
        $st.pendingData = $null
      }
      return @{}
    }
    '^GET movies$' {
      return [ordered]@{ movies = @($st.movies); available_frames = 2245; max_capacity = 2245; max = 55 }
    }
    '^POST movies/new$' {
      $json = Read-JsonBody $body
      $id = $st.movies.Count
      $entry = [ordered]@{ id = $id; name = [string]$json.name; unique_id = [string]$json.unique_id; descriptor_type = [string]$json.descriptor_type
        leds_per_frame = [int]$json.leds_per_frame; frames_number = [int]$json.frames_number; fps = [double]$json.fps }
      [void]$st.movies.Add($entry)
      $st.newMeta = $entry
      return [ordered]@{ id = $id }
    }
    '^POST movies/full$' {
      $m = $st.newMeta
      if ($m) {
        $bpl = 3; if ($m.descriptor_type -match 'rgbw') { $bpl = 4 }
        $ledCount = $m.leds_per_frame; if ($ledCount -le 0) { $ledCount = $Leds }
        $fps = $m.fps; if ($fps -le 0) { $fps = 12 }
        Save-Capture $m.name $body $ledCount $bpl $fps 'movie' $m.unique_id
        $st.newMeta = $null
        return [ordered]@{ frames_number = [math]::Floor($body.Length / ($ledCount * $bpl)) }
      }
      $st.pendingData = $body
      return [ordered]@{ frames_number = [math]::Floor($body.Length / ($Leds * 3)) }
    }
    '^GET movies/current$' {
      if ($st.current -ge 0 -and $st.current -lt $st.movies.Count) { $m = $st.movies[$st.current]; return [ordered]@{ id = $m.id; unique_id = $m.unique_id; name = $m.name } }
      return @{}
    }
    '^POST movies/current$' { $json = Read-JsonBody $body; if ($null -ne $json.id) { $st.current = [int]$json.id }; return @{} }
    '^DELETE movies/.+' {
      # one stored effect, named by its unique id (this is how the app removes a saved effect)
      $uid = $path -replace '^movies/', ''
      $keep = @($st.movies | Where-Object { $_.unique_id -ne $uid })
      $st.movies.Clear(); $n = 0
      foreach ($k in $keep) { $k.id = $n; $n++; [void]$st.movies.Add($k) }
      $st.current = -1
      return @{}
    }
    '^DELETE movies$' { $st.movies.Clear(); $st.current = -1; return @{} }
    '^POST led/rt/frame$' { Add-RtFrame $body; return @{} }
    '^GET led/out/brightness$' { return [ordered]@{ value = $st.brightness; mode = 'enabled' } }
    '^POST led/out/brightness$' { $json = Read-JsonBody $body; if ($null -ne $json.value -and $json.type -ne 'R') { $st.brightness = [int]$json.value }; return @{} }
    '^GET led/out/saturation$' { return [ordered]@{ value = $st.saturation; mode = 'enabled' } }
    '^GET led/color$' { return [ordered]@{ hue = 0; saturation = 0; value = 255; red = 255; green = 255; blue = 255 } }
    '^GET led/effects$' { return [ordered]@{ effects_number = 5; unique_ids = @(1..5 | ForEach-Object { '00000000-0000-0000-0000-00000000000' + $_ }) } }
    '^GET led/effects/current$' { return [ordered]@{ preset_id = 0; unique_id = '00000000-0000-0000-0000-000000000001' } }
    '^GET timer$' { return [ordered]@{ time_now = [int](Get-Date).TimeOfDay.TotalSeconds; time_on = -1; time_off = -1; tz = '' } }
    '^GET playlist$' { return [ordered]@{ unique_id = '00000000-0000-0000-0000-000000000000'; name = ''; fade_mode = 'dip'; fade_out_ms = 500; fade_in_ms = 500; entries = @() } }
    '^GET network/status$' {
      return [ordered]@{ mode = 1; station = [ordered]@{ ssid = 'PC'; ip = $myIp; gw = '192.168.0.1'; mask = '255.255.255.0'; rssi = -40 }; ap = [ordered]@{ ssid = 'Twinkly_504301'; channel = 1; ip = '192.168.4.1'; enc = 0 } }
    }
    '^GET mqtt/config$' { return [ordered]@{ broker_host = ''; broker_port = 0; client_id = ''; user = ''; keep_alive_interval = 0; encryption_key_set = $false } }
    '^GET summary$' {
      return [ordered]@{ led_mode = (Get-ModeObject); timer = [ordered]@{ time_now = [int](Get-Date).TimeOfDay.TotalSeconds; time_on = -1; time_off = -1; tz = '' }
        music = [ordered]@{ enabled = 0; active = 0; mode = 'auto'; auto_mode = 'effectsets'; current_driverset = 0; mood_index = 0 }
        filters = @([ordered]@{ filter = 'brightness'; config = [ordered]@{ value = $st.brightness; mode = 'enabled' } }, [ordered]@{ filter = 'hue'; config = [ordered]@{ value = 0; mode = 'disabled' } }, [ordered]@{ filter = 'saturation'; config = [ordered]@{ value = 0; mode = 'disabled' } })
        group = $st.group
        color = [ordered]@{ hue = 0; saturation = 0; value = 255; red = 255; green = 255; blue = 255 }
        layout = [ordered]@{ uuid = $layoutUuid } }
    }
    default { return @{} }   # anything else: say OK, and the log shows what was asked
  }
}

# ---------- realtime ("live") frames ----------
function Add-RtFrame([byte[]]$frame) {
  if ($frame.Length -lt $Leds * 3) { return }
  if ($rt.frames.Count -ge 2000) { Complete-Rt }
  $now = Get-Date
  if (-not $rt.first) { $rt.first = $now }
  $rt.last = $now
  [void]$rt.frames.Add($frame)
}
function Complete-Rt {
  $count = $rt.frames.Count
  if ($count -ge 5) {
    $secs = ($rt.last - $rt.first).TotalSeconds
    $fps = 12.0; if ($secs -gt 0) { $fps = ($count - 1) / $secs }
    $all = New-Object byte[] ($count * $Leds * 3)
    for ($i = 0; $i -lt $count; $i++) { [Array]::Copy($rt.frames[$i], 0, $all, $i * $Leds * 3, $Leds * 3) }
    Save-Capture 'Live preview' $all $Leds 3 $fps 'realtime' ''
  }
  $rt.frames.Clear(); $rt.first = $null; $rt.last = $null
}
function Read-RtPacket([byte[]]$p) {
  if ($p.Length -lt 10) { return }
  $need = $Leds * 3
  switch ($p[0]) {
    3 {  # fragmented: 0x03, 8-byte token, 2 spare bytes, fragment number, then up to 900 bytes
      $frag = $p[11]; $len = $p.Length - 12
      if ($frag -eq 0 -or -not $rt.buf) { $rt.buf = New-Object byte[] $need; $rt.got = 0 }
      $at = $frag * 900
      if ($at + $len -gt $need) { $len = $need - $at }
      if ($len -gt 0) { [Array]::Copy($p, 12, $rt.buf, $at, $len); $rt.got += $len }
      if ($rt.got -ge $need) { Add-RtFrame $rt.buf; $rt.buf = $null; $rt.got = 0 }
    }
    2 { $f = New-Object byte[] ($p.Length - 10); [Array]::Copy($p, 10, $f, 0, $f.Length); Add-RtFrame $f }
    1 { $f = New-Object byte[] ($p.Length - 10); [Array]::Copy($p, 10, $f, 0, $f.Length); Add-RtFrame $f }
  }
}

# ---------- HTTP ----------
function Find-HeaderEnd([byte[]]$buf, [int]$len) {
  for ($i = 3; $i -lt $len; $i++) { if ($buf[$i] -eq 10 -and $buf[$i - 1] -eq 13 -and $buf[$i - 2] -eq 10 -and $buf[$i - 3] -eq 13) { return $i + 1 } }
  return -1
}

function Invoke-Client($client) {
  $remote = $client.Client.RemoteEndPoint.Address.ToString()
  if ($realControllers -contains $remote) { $client.Close(); return }   # never talk to the real lights
  $client.ReceiveTimeout = 8000; $client.SendTimeout = 8000
  $stream = $client.GetStream()
  $ms = New-Object IO.MemoryStream
  $chunk = New-Object byte[] 65536
  $headEnd = -1
  while ($headEnd -lt 0) {
    $n = $stream.Read($chunk, 0, $chunk.Length)
    if ($n -le 0) { return }
    $ms.Write($chunk, 0, $n)
    $headEnd = Find-HeaderEnd $ms.GetBuffer() ([int]$ms.Length)
    if ($ms.Length -gt 1MB -and $headEnd -lt 0) { return }
  }
  $head = [Text.Encoding]::ASCII.GetString($ms.GetBuffer(), 0, $headEnd)
  $lines = $head -split "`r`n"
  $parts = $lines[0] -split ' '
  $method = $parts[0]; $target = $parts[1]
  $headers = @{}
  foreach ($l in $lines[1..($lines.Length - 1)]) { $c = $l.IndexOf(':'); if ($c -gt 0) { $headers[$l.Substring(0, $c).Trim().ToLower()] = $l.Substring($c + 1).Trim() } }
  if ($headers['expect'] -match '100-continue') { $b = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 100 Continue`r`n`r`n"); $stream.Write($b, 0, $b.Length) }

  $body = New-Object byte[] 0
  if ($headers['transfer-encoding'] -match 'chunked') {
    # read until the terminating zero-length chunk, then unwrap
    while ($true) {
      $all = $ms.GetBuffer(); $len = [int]$ms.Length
      if ($len -ge $headEnd + 5 -and $all[$len - 1] -eq 10 -and $all[$len - 2] -eq 13 -and $all[$len - 3] -eq 10 -and $all[$len - 4] -eq 13 -and $all[$len - 5] -eq 48) { break }
      $n = $stream.Read($chunk, 0, $chunk.Length); if ($n -le 0) { break }
      $ms.Write($chunk, 0, $n)
      if ($ms.Length -gt 64MB) { return }
    }
    $all = $ms.ToArray(); $out = New-Object IO.MemoryStream; $p = $headEnd
    while ($p -lt $all.Length) {
      $e = $p; while ($e -lt $all.Length - 1 -and -not ($all[$e] -eq 13 -and $all[$e + 1] -eq 10)) { $e++ }
      $size = [Convert]::ToInt32(([Text.Encoding]::ASCII.GetString($all, $p, $e - $p) -split ';')[0].Trim(), 16)
      if ($size -le 0) { break }
      $out.Write($all, $e + 2, $size); $p = $e + 2 + $size + 2
    }
    $body = $out.ToArray()
  }
  elseif ($headers['content-length']) {
    $want = [int]$headers['content-length']
    if ($want -gt 64MB) { return }
    while ($ms.Length - $headEnd -lt $want) {
      $n = $stream.Read($chunk, 0, $chunk.Length); if ($n -le 0) { break }
      $ms.Write($chunk, 0, $n)
    }
    $body = New-Object byte[] ([math]::Min($want, [int]($ms.Length - $headEnd)))
    [Array]::Copy($ms.GetBuffer(), $headEnd, $body, 0, $body.Length)
  }

  $path = ($target -split '\?')[0]
  $api = ($path -replace '^/xled/v1/', '') -replace '^/xled/v2/', 'v2/'
  $isJson = $headers['content-type'] -match 'json'
  $preview = ''
  if ($body.Length) {
    if ($isJson -or ($body.Length -lt 400 -and $body[0] -eq 123)) { $preview = ([Text.Encoding]::UTF8.GetString($body, 0, [math]::Min(400, $body.Length)) -replace '\s+', ' ') }
    else { $preview = "<$($body.Length) bytes>" }
  }
  Write-Log "$remote  $method $path  $preview"
  if ($script:headerDumps -lt 40 -and $api -ne 'gestalt') {
    $script:headerDumps++
    $extra = [int]$ms.Length - $headEnd - $body.Length
    Write-Log ("       headers: " + (($headers.Keys | Sort-Object | ForEach-Object { "$_=$($headers[$_])" }) -join ' | ') + " ; bytes after this request: $extra")
  }

  # Like a real controller: everything except gestalt and login needs a token that went through /verify.
  $token = $headers['x-auth-token']
  $status = '200 OK'; $ctype = 'application/json'; $result = $null
  if ($api -eq 'verify' -and $method -eq 'POST') {
    if ($token -and $st.tokens.ContainsKey($token)) { $st.tokens[$token] = $true; $result = @{} }
    else { $status = '401 Unauthorized' }
  }
  elseif ($api -ne 'gestalt' -and $api -ne 'login' -and -not ($token -and $st.tokens[$token])) { $status = '401 Unauthorized' }
  else {
    $result = Invoke-Api $method $api $body
    if ($api -eq 'login' -and $result.authentication_token) { $st.tokens[$result.authentication_token] = $false }
    if ($result -is [string] -and $result -eq '@404') { $status = '404 Not Found' }
  }
  if ($status -eq '200 OK' -and (($method -eq 'POST' -and $api -match '^(v2/store/|device_name$|application/group$|movies/new$)') -or ($method -eq 'DELETE' -and $api -match '^movies'))) { Save-State }
  if ($status -ne '200 OK') {
    $text = 'Invalid Token'; if ($status -like '404*') { $text = 'Not Found' }
    $ctype = 'text/html'
    Write-Log "    -> $status"
  }
  elseif ($result -is [string]) { $text = $result }
  else {
    $o = [ordered]@{}; foreach ($k in $result.Keys) { $o[$k] = $result[$k] }
    $o.code = 1000
    $text = $o | ConvertTo-Json -Compress -Depth 8
  }
  $payload = [Text.Encoding]::UTF8.GetBytes($text)
  $respHead = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 $status`r`nContent-Type: $ctype`r`nContent-Length: $($payload.Length)`r`nConnection: close`r`n`r`n")
  $stream.Write($respHead, 0, $respHead.Length)
  $stream.Write($payload, 0, $payload.Length)
  $stream.Flush()
}

# ---------- main loop ----------
$tcp = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Any, $HttpPort)
$tcp.Start()
function New-Udp([int]$port) {
  $u = New-Object Net.Sockets.UdpClient
  $u.Client.SetSocketOption([Net.Sockets.SocketOptionLevel]::Socket, [Net.Sockets.SocketOptionName]::ReuseAddress, $true)
  $u.Client.Bind((New-Object Net.IPEndPoint([Net.IPAddress]::Any, $port)))
  return $u
}
$disc = New-Udp 5555
$rtSock = New-Udp 7777

# Discovery reply: our address back to front, "OK", the device name, a zero byte.
$ipBytes = [Net.IPAddress]::Parse($myIp).GetAddressBytes(); [Array]::Reverse($ipBytes)

Write-Log "Fake controller '$Name' ($Leds LEDs) listening on $myIp : HTTP $HttpPort, discovery 5555, realtime 7777. Ctrl+C to stop."
Write-Log "Ignoring the real controllers: $($realControllers -join ', ')"

try {
  while ($true) {
    $busy = $false
    while ($tcp.Pending()) {
      $busy = $true
      $client = $tcp.AcceptTcpClient()
      try { Invoke-Client $client } catch { Write-Log "  request failed: $($_.Exception.Message)" } finally { $client.Close() }
    }
    while ($disc.Available -gt 0) {
      $busy = $true
      try {
        $ep = New-Object Net.IPEndPoint([Net.IPAddress]::Any, 0)
        $data = $disc.Receive([ref]$ep)
        $from = $ep.Address.ToString()
        if ($realControllers -contains $from -or $from -eq $myIp) { continue }
        $textIn = [Text.Encoding]::ASCII.GetString($data)
        $hex = (($data | Select-Object -First 48 | ForEach-Object { $_.ToString('x2') }) -join ' ')
        if ($textIn -match 'discover') {
          # Real devices answer with their hardware name (Twinkly_ + last MAC digits), not the friendly name.
          $reply = $ipBytes + [Text.Encoding]::ASCII.GetBytes('OKTwinkly_504301') + [byte]0
          [void]$disc.Send($reply, $reply.Length, $ep)
          Write-Log "$from  discovery ($($data.Length) bytes: $hex) from port $($ep.Port) -> answered"
        }
        else { Write-Log "$from  UDP 5555, $($data.Length) bytes, not answered: $hex" }
      } catch { }
    }
    while ($rtSock.Available -gt 0) {
      $busy = $true
      try {
        $ep = New-Object Net.IPEndPoint([Net.IPAddress]::Any, 0)
        $data = $rtSock.Receive([ref]$ep)
        if ($realControllers -contains $ep.Address.ToString()) { continue }
        Read-RtPacket $data
      } catch { }
    }
    if ($rt.last -and ((Get-Date) - $rt.last).TotalSeconds -gt 1.5) { Complete-Rt }
    if (-not $busy) { Start-Sleep -Milliseconds 5 }
  }
}
finally {
  Complete-Rt
  $tcp.Stop(); $disc.Close(); $rtSock.Close()
}
