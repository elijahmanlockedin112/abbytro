# Draws the Momentum icon (a night road running to the horizon) as icon.png and icon.ico. ASCII only.
param([string]$OutDir = $PSScriptRoot)
Add-Type -AssemblyName System.Drawing

function New-Icon([int]$s) {
  $bmp = New-Object System.Drawing.Bitmap $s, $s, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.Clear([System.Drawing.Color]::Transparent)

  # rounded square, everything is clipped to it
  $r = $s * 0.22
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc(0, 0, 2 * $r, 2 * $r, 180, 90)
  $path.AddArc($s - 2 * $r, 0, 2 * $r, 2 * $r, 270, 90)
  $path.AddArc($s - 2 * $r, $s - 2 * $r, 2 * $r, 2 * $r, 0, 90)
  $path.AddArc(0, $s - 2 * $r, 2 * $r, 2 * $r, 90, 90)
  $path.CloseFigure()
  $g.SetClip($path)

  $hy = $s * 0.5   # horizon
  $sky = New-Object System.Drawing.Drawing2D.LinearGradientBrush ([System.Drawing.PointF]::new(0, 0)), ([System.Drawing.PointF]::new(0, $hy)), ([System.Drawing.Color]::FromArgb(255, 4, 7, 14)), ([System.Drawing.Color]::FromArgb(255, 34, 41, 58))
  $g.FillRectangle($sky, 0, 0, $s, $hy + 1)
  $ground = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 8, 11, 16))
  $g.FillRectangle($ground, 0, $hy, $s, $s - $hy)

  # warm glow at the horizon
  $glowPath = New-Object System.Drawing.Drawing2D.GraphicsPath
  $glowPath.AddEllipse($s * 0.1, $hy - $s * 0.14, $s * 0.8, $s * 0.28)
  $glow = New-Object System.Drawing.Drawing2D.PathGradientBrush $glowPath
  $glow.CenterColor = [System.Drawing.Color]::FromArgb(210, 255, 176, 96)
  $glow.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 255, 140, 80))
  $g.FillPath($glow, $glowPath)

  # the road
  $vx = $s * 0.5
  $road = New-Object System.Drawing.Drawing2D.GraphicsPath
  $road.AddPolygon(@(
    [System.Drawing.PointF]::new($vx - $s * 0.015, $hy),
    [System.Drawing.PointF]::new($vx + $s * 0.015, $hy),
    [System.Drawing.PointF]::new($s * 0.98, $s),
    [System.Drawing.PointF]::new($s * 0.02, $s)))
  $roadBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush ([System.Drawing.PointF]::new(0, $hy)), ([System.Drawing.PointF]::new(0, $s)), ([System.Drawing.Color]::FromArgb(255, 44, 52, 66)), ([System.Drawing.Color]::FromArgb(255, 14, 17, 23))
  $g.FillPath($roadBrush, $road)

  # edge lines
  $edge = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(200, 226, 230, 238))
  foreach ($side in @(-1, 1)) {
    $w = $s * 0.012
    $g.FillPolygon($edge, @(
      [System.Drawing.PointF]::new($vx + $side * $s * 0.012, $hy),
      [System.Drawing.PointF]::new($vx + $side * ($s * 0.012 + $w * 0.4), $hy),
      [System.Drawing.PointF]::new($vx + $side * $s * 0.40 + $side * $w * 2.2, $s),
      [System.Drawing.PointF]::new($vx + $side * $s * 0.40, $s)))
  }

  # centre dashes, bigger as they come closer
  $dash = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(235, 232, 236, 242))
  foreach ($d in @(@(0.56, 0.60), @(0.65, 0.72), @(0.77, 0.90))) {
    $y0 = $s * $d[0]; $y1 = $s * $d[1]
    $k0 = ($y0 - $hy) / ($s - $hy); $k1 = ($y1 - $hy) / ($s - $hy)
    $w0 = $s * (0.004 + 0.022 * $k0); $w1 = $s * (0.004 + 0.022 * $k1)
    $g.FillPolygon($dash, @(
      [System.Drawing.PointF]::new($vx - $w0, $y0), [System.Drawing.PointF]::new($vx + $w0, $y0),
      [System.Drawing.PointF]::new($vx + $w1, $y1), [System.Drawing.PointF]::new($vx - $w1, $y1)))
  }

  # a few stars
  $star = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(190, 220, 228, 245))
  foreach ($p in @(@(0.18, 0.14), @(0.34, 0.07), @(0.62, 0.11), @(0.80, 0.19), @(0.72, 0.30), @(0.26, 0.28))) {
    $z = [Math]::Max(1, $s * 0.012)
    $g.FillEllipse($star, $s * $p[0], $s * $p[1], $z, $z)
  }
  $g.Dispose()
  return $bmp
}

function Get-PngBytes($bmp) {
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  return , $ms.ToArray()
}

$sizes = @(256, 64, 48, 32, 16)
$pngs = @()
foreach ($sz in $sizes) { $b = New-Icon $sz; $pngs += , ([byte[]](Get-PngBytes $b)); if ($sz -eq 256) { $b.Save((Join-Path $OutDir 'icon.png'), [System.Drawing.Imaging.ImageFormat]::Png) }; $b.Dispose() }

# .ico with PNG frames (supported since Windows Vista)
$ms = New-Object System.IO.MemoryStream
$bw = New-Object System.IO.BinaryWriter $ms
$bw.Write([UInt16]0); $bw.Write([UInt16]1); $bw.Write([UInt16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $sz = $sizes[$i]
  $wb = if ($sz -ge 256) { 0 } else { $sz }
  $bw.Write([Byte]$wb); $bw.Write([Byte]$wb); $bw.Write([Byte]0); $bw.Write([Byte]0)
  $bw.Write([UInt16]1); $bw.Write([UInt16]32)
  $bw.Write([UInt32]$pngs[$i].Length); $bw.Write([UInt32]$offset)
  $offset += $pngs[$i].Length
}
foreach ($p in $pngs) { $bw.Write([byte[]]$p) }
$bw.Flush()
[System.IO.File]::WriteAllBytes((Join-Path $OutDir 'icon.ico'), $ms.ToArray())
Write-Output ("icon written to " + $OutDir)
