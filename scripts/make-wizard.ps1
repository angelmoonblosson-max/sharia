# Genera las imágenes del asistente de instalación de SharIA.
# Se ejecuta solo si faltan assets\wizard.png o assets\wizard-small.png.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'assets'
New-Item -ItemType Directory -Path $outDir -Force | Out-Null

$version = '1.0.0'
try { $version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version } catch { }

Add-Type -AssemblyName System.Drawing

function New-BlackCanvas([int]$w, [int]$h) {
  $bmp = New-Object System.Drawing.Bitmap($w, $h)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
  $g.Clear([System.Drawing.Color]::FromArgb(5, 5, 5))
  return @($bmp, $g)
}

function Draw-Grid($g, [int]$w, [int]$h) {
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(16, 255, 255, 255), 1)
  for ($x = 40; $x -lt $w; $x += 40) { $g.DrawLine($pen, $x, 0, $x, $h) }
  for ($y = 40; $y -lt $h; $y += 40) { $g.DrawLine($pen, 0, $y, $w, $y) }
  $pen.Dispose()
}

function Draw-Mark($g, [float]$cx, [float]$cy, [float]$scale, [int]$alpha) {
  $color = [System.Drawing.Color]::FromArgb($alpha, 255, 255, 255)
  $pen = New-Object System.Drawing.Pen($color, (5 * $scale))
  $pen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $pen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $top = $cy - (10 * $scale)
  $bottom = $cy + (10 * $scale)
  $g.DrawLine($pen, $cx - (11 * $scale), $bottom, $cx - (4 * $scale), $top)
  $g.DrawLine($pen, $cx - (1 * $scale), $bottom, $cx + (6 * $scale), $top)
  $g.DrawLine($pen, $cx + (9 * $scale), $bottom, $cx + (16 * $scale), $top)
  $pen.Dispose()
}

# --- Imagen grande (164 x 314) -------------------------------------------
$w = 164; $h = 314
$canvas = New-BlackCanvas $w $h
$bmp = $canvas[0]; $g = $canvas[1]
Draw-Grid $g $w $h
Draw-Mark $g 82 78 1.7 235

$white = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
$gray = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(165, 255, 255, 255))
$dim = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(110, 255, 255, 255))

$fontTitle = New-Object System.Drawing.Font('Segoe UI', 19, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
$fontSmall = New-Object System.Drawing.Font('Segoe UI', 8, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
$fontTiny = New-Object System.Drawing.Font('Segoe UI', 7, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)

$g.DrawString('SharIA', $fontTitle, $white, 22, 150)
$g.DrawString('ASISTENTE LOCAL', $fontSmall, $gray, 23, 182)
$g.DrawString('Chat  ·  PC  ·  Imagen  ·  Vídeo', $fontTiny, $dim, 23, 206)
$g.DrawString('Windows 10 / 11', $fontTiny, $dim, 23, 262)
$g.DrawString("v$version", $fontTiny, $dim, 23, 276)

$line = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(70, 255, 255, 255), 1)
$g.DrawLine($line, 23, 240, 141, 240)
$line.Dispose()

$bmp.Save((Join-Path $outDir 'wizard.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$fontTitle.Dispose(); $fontSmall.Dispose(); $fontTiny.Dispose()
$white.Dispose(); $gray.Dispose(); $dim.Dispose()
$g.Dispose(); $bmp.Dispose()

# --- Imagen pequeña (55 x 55) --------------------------------------------
$canvas = New-BlackCanvas 55 55
$bmp = $canvas[0]; $g = $canvas[1]
Draw-Mark $g 27.5 27.5 1.05 240
$bmp.Save((Join-Path $outDir 'wizard-small.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()

Write-Output 'Imágenes del instalador creadas en assets\wizard.png y assets\wizard-small.png'
