# Margin's now-playing helper: watches Windows' media session (the same one the volume flyout shows) and controls it.
# Prints one JSON object per line when something changes:
#   {"event":"media","has":true,"title":"..","artist":"..","album":"..","app":"..","playing":true,
#    "position":12.3,"duration":201.0,"at":1731780000000,"canNext":true,"canPrev":true,"canSeek":true,"art":"<base64 jpeg or empty>","track":"<id>"}
#   {"event":"media","has":false}
# Reads commands, one per line, on stdin:  toggle | play | pause | next | prev | seek <seconds>
# Only the title, artist and cover of what is playing are read. Nothing is stored or sent anywhere by this script.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = New-Object System.Text.UTF8Encoding($false)

function Emit([string]$line) { [Console]::Out.Write($line + "`n"); [Console]::Out.Flush() }
function Esc([string]$s) {
  if ($null -eq $s) { return '' }
  $sb = New-Object System.Text.StringBuilder
  foreach ($ch in $s.ToCharArray()) {
    $c = [int]$ch
    if ($ch -eq '"') { [void]$sb.Append('\"') }
    elseif ($ch -eq '\') { [void]$sb.Append('\\') }
    elseif ($c -lt 32) { [void]$sb.Append(' ') }
    else { [void]$sb.Append($ch) }
  }
  $sb.ToString()
}

try {
  Add-Type -AssemblyName System.Runtime.WindowsRuntime, System.Drawing
  $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
  $null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
} catch {
  Emit ('{"event":"unsupported","error":"' + (Esc $_.Exception.Message) + '"}')
  exit 0
}

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
function Await($op, [Type]$type, [int]$ms = 3000) {
  $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $t.Wait($ms)) { throw 'timed out' }
  $t.Result
}

$Manager = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
$Props = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties]
$Stream = [Windows.Storage.Streams.IRandomAccessStreamWithContentType]

$mgr = $null
function Session() {
  if ($null -eq $script:mgr) { $script:mgr = Await ($Manager::RequestAsync()) $Manager 5000 }
  $script:mgr.GetCurrentSession()
}

# The cover, shrunk to a small JPEG so it is cheap to pass around. Empty when the app gives none.
function Cover($props) {
  try {
    if ($null -eq $props.Thumbnail) { return '' }
    $ras = Await ($props.Thumbnail.OpenReadAsync()) $Stream 2500
    $in = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($ras)
    $ms = New-Object System.IO.MemoryStream
    $in.CopyTo($ms)
    $ms.Position = 0
    $img = [System.Drawing.Image]::FromStream($ms)
    $side = 96
    # Crop to a centered square: video thumbnails are wide, and the notch shows a round or square cover.
    $crop = [Math]::Min($img.Width, $img.Height)
    $src = New-Object System.Drawing.Rectangle ([int](($img.Width - $crop) / 2)), ([int](($img.Height - $crop) / 2)), $crop, $crop
    $bmp = New-Object System.Drawing.Bitmap $side, $side
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0, 0, $side, $side), $src, [System.Drawing.GraphicsUnit]::Pixel)
    $g.Dispose(); $img.Dispose()
    $out = New-Object System.IO.MemoryStream
    $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Jpeg)
    $bmp.Dispose()
    [Convert]::ToBase64String($out.ToArray())
  } catch { '' }
}

$inv = [System.Globalization.CultureInfo]::InvariantCulture
$lastKey = ''
$lastTrack = ''
$lastArt = ''
$artTries = 0

function Snapshot() {
  $s = Session
  if ($null -eq $s) {
    if ($script:lastKey -ne 'none') { $script:lastKey = 'none'; $script:lastTrack = ''; Emit '{"event":"media","has":false}' }
    return
  }
  $p = Await ($s.TryGetMediaPropertiesAsync()) $Props 2500
  $info = $s.GetPlaybackInfo()
  $tl = $s.GetTimelineProperties()
  $playing = ($info.PlaybackStatus.ToString() -eq 'Playing')
  $pos = [Math]::Max(0, $tl.Position.TotalSeconds)
  $dur = [Math]::Max(0, ($tl.EndTime - $tl.StartTime).TotalSeconds)
  # Where the position was measured: apps report it only now and then, so the notch counts on from this moment.
  $at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  try { if ($tl.LastUpdatedTime.Year -gt 2000) { $at = $tl.LastUpdatedTime.ToUnixTimeMilliseconds() } } catch { }
  $app = "$($s.SourceAppUserModelId)"
  $title = "$($p.Title)"; $artist = "$($p.Artist)"; $album = "$($p.AlbumTitle)"
  if (-not $title -and -not $artist) {
    if ($script:lastKey -ne 'none') { $script:lastKey = 'none'; $script:lastTrack = ''; Emit '{"event":"media","has":false}' }
    return
  }
  $track = "$app|$title|$artist|$album"
  if ($track -ne $script:lastTrack) { $script:lastTrack = $track; $script:lastArt = ''; $script:artTries = 0 }
  # Covers often arrive a moment after the title: try a few times per track.
  if (-not $script:lastArt -and $script:artTries -lt 4) { $script:artTries++; $script:lastArt = Cover $p }
  $c = $info.Controls
  $key = "$track|$playing|$([Math]::Round($tl.Position.TotalSeconds))|$([Math]::Round($dur))|$($script:lastArt.Length)|$($c.IsNextEnabled)|$($c.IsPreviousEnabled)"
  if ($key -eq $script:lastKey) { return }
  $script:lastKey = $key
  $line = '{"event":"media","has":true,"title":"' + (Esc $title) + '","artist":"' + (Esc $artist) + '","album":"' + (Esc $album) + '","app":"' + (Esc $app) + '"' +
    ',"playing":' + ($(if ($playing) { 'true' } else { 'false' })) +
    ',"position":' + $pos.ToString('0.###', $inv) + ',"duration":' + $dur.ToString('0.###', $inv) + ',"at":' + $at +
    ',"canNext":' + ($(if ($c.IsNextEnabled) { 'true' } else { 'false' })) +
    ',"canPrev":' + ($(if ($c.IsPreviousEnabled) { 'true' } else { 'false' })) +
    ',"canSeek":' + ($(if ($c.IsPlaybackPositionEnabled -and $dur -gt 0) { 'true' } else { 'false' })) +
    ',"track":"' + (Esc $track) + '","art":"' + $script:lastArt + '"}'
  Emit $line
}

function Run([string]$cmd) {
  $s = Session
  if ($null -eq $s) { return }
  $parts = $cmd.Trim().Split(' ')
  switch ($parts[0]) {
    'toggle' { $null = Await ($s.TryTogglePlayPauseAsync()) ([bool]) }
    'play' { $null = Await ($s.TryPlayAsync()) ([bool]) }
    'pause' { $null = Await ($s.TryPauseAsync()) ([bool]) }
    'next' { $null = Await ($s.TrySkipNextAsync()) ([bool]) }
    'prev' { $null = Await ($s.TrySkipPreviousAsync()) ([bool]) }
    'seek' {
      $sec = [double]::Parse($parts[1], $inv)
      $null = Await ($s.TryChangePlaybackPositionAsync([long]($sec * 10000000))) ([bool])
    }
  }
}

Emit '{"event":"ready"}'
# [Console]::In is a synchronized reader whose ReadLineAsync blocks until a line arrives, which froze this loop until
# Margin sent a command. A reader of its own over the raw stream reads in the background.
$stdin = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()), (New-Object System.Text.UTF8Encoding($false))
$pending = $stdin.ReadLineAsync()
$tick = 0
while ($true) {
  if ($pending.IsCompleted) {
    $cmd = $pending.Result
    if ($null -eq $cmd) { break }   # stdin closed: Margin quit
    try { Run $cmd } catch { }
    $pending = $stdin.ReadLineAsync()
    $tick = 0                        # show the result of the command right away
    Start-Sleep -Milliseconds 120
  }
  if ($tick % 4 -eq 0) {
    try { Snapshot } catch { $script:mgr = $null }
  }
  $tick++
  Start-Sleep -Milliseconds 250
}
