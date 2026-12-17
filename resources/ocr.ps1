# One-shot OCR of a screen region using Windows' built-in text recognition (Windows.Media.Ocr).
# Usage: powershell -File ocr.ps1 -X <px> -Y <px> -W <px> -H <px>     (physical pixels)
# Prints one JSON object: {"words":[{"t":"text","x":..,"y":..,"w":..,"h":..,"l":lineIndex}, ...]}
# With -Serve it stays running: one "x y w h" line in, one JSON line out. Starting up is most of the time a read takes.
param([int]$X = 0, [int]$Y = 0, [int]$W = 0, [int]$H = 0, [switch]$Serve)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
try {
  Add-Type -AssemblyName System.Drawing, System.Runtime.WindowsRuntime
  Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class Dpi { [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(System.IntPtr v); }'
  [Dpi]::SetProcessDpiAwarenessContext([IntPtr]::new(-4)) | Out-Null
  $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
  $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
  $null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]

  $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  } | Select-Object -First 1
  function Await($op, [Type]$type) {
    $t = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    $t.Wait() | Out-Null
    $t.Result
  }

  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
  if ($null -eq $engine) { '{"words":[],"error":"no OCR language installed"}'; exit 0 }

  function Read-Region([int]$X, [int]$Y, [int]$W, [int]$H) {
    # Capture the region and hand it to the OCR engine as a SoftwareBitmap (via an in-memory bitmap).
    $bmp = New-Object System.Drawing.Bitmap $W, $H
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($X, $Y, 0, 0, $bmp.Size)
    $g.Dispose()
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Bmp)
    $bmp.Dispose()
    $ras = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
    $out = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForWrite($ras)
    $ms.Position = 0; $ms.CopyTo($out); [void]$out.Flush()
    [void]$ras.Seek(0)
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $soft = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])

    $result = Await ($engine.RecognizeAsync($soft)) ([Windows.Media.Ocr.OcrResult])

    $sb = New-Object System.Text.StringBuilder
    [void]$sb.Append('{"words":[')
    $first = $true; $li = 0
    foreach ($line in $result.Lines) {
      foreach ($word in $line.Words) {
        $r = $word.BoundingRect
        $t = $word.Text.Replace('\', '\\').Replace('"', '\"')
        if (-not $first) { [void]$sb.Append(',') }
        $first = $false
        [void]$sb.Append(('{{"t":"{0}","x":{1},"y":{2},"w":{3},"h":{4},"l":{5}}}' -f $t, [int]($r.X + $X), [int]($r.Y + $Y), [int]$r.Width, [int]$r.Height, $li))
      }
      $li++
    }
    [void]$sb.Append(']}')
    $sb.ToString()
  }

  if ($Serve) {
    while ($null -ne ($line = [Console]::In.ReadLine())) {
      try {
        $p = $line.Trim().Split(' ')
        $out = Read-Region ([int]$p[0]) ([int]$p[1]) ([int]$p[2]) ([int]$p[3])
      } catch { $out = '{"words":[]}' }
      [Console]::Out.Write(($out -join '') + "`n"); [Console]::Out.Flush()
    }
  } else {
    [Console]::Out.Write((Read-Region $X $Y $W $H))
  }
} catch {
  [Console]::Out.Write('{"words":[],"error":"' + ($_.Exception.Message -replace '[\\"]', "'") + '"}')
}
