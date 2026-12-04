# Genera assets/ia.ico con el mismo logo de la app (tres barras /// sobre negro).
# Sin dependencias: usa System.Drawing y escribe el .ico a mano con PNGs incrustados.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$assets = Join-Path $root 'assets'
New-Item -Path $assets -ItemType Directory -Force | Out-Null
$target = Join-Path $assets 'ia.ico'

function New-IconBitmap([int]$size, [switch]$Square) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.Clear([System.Drawing.Color]::Transparent)

  # Fondo negro: cuadrado completo para el celular (iOS/Android recortan
  # ellos mismos) o con esquinas redondeadas para el icono de Windows.
  $pad = if ($Square) { 0.0 } else { [double]$size * 0.045 }
  $side = [double]$size - 2 * $pad
  $radius = if ($Square) { 0.0 } else { [double]$size * 0.22 }
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  if ($Square) {
    $path.AddRectangle((New-Object System.Drawing.RectangleF -ArgumentList 0, 0, $size, $size))
  }
  else {
    $path.AddArc($pad, $pad, $radius, $radius, 180, 90)
    $path.AddArc($pad + $side - $radius, $pad, $radius, $radius, 270, 90)
    $path.AddArc($pad + $side - $radius, $pad + $side - $radius, $radius, $radius, 0, 90)
    $path.AddArc($pad, $pad + $side - $radius, $radius, $radius, 90, 90)
  }
  $path.CloseFigure()

  $bg = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 8, 8, 8))
  $g.FillPath($bg, $path)
  $bg.Dispose()

  # Borde gris muy fino (solo en tamanos grandes y con esquinas redondeadas)
  if ($size -ge 48 -and -not $Square) {
    $pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(255, 58, 58, 58)), ([single]([double]$size * 0.006))
    $g.DrawPath($pen, $path)
    $pen.Dispose()
  }
  $path.Dispose()

  # Tres barras inclinadas, igual que el logo de la interfaz
  $white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
  $barW = [double]$size * 0.105
  $barH = [double]$size * 0.52
  $gap = [double]$size * 0.155
  $startX = [double]$size * 0.20
  $top = ([double]$size - $barH) / 2
  $shear = 0.22
  $centerY = [double]$size / 2

  for ($i = 0; $i -lt 3; $i++) {
    $x = $startX + $i * $gap
    $points = New-Object 'System.Drawing.PointF[]' 4
    $points[0] = New-Object System.Drawing.PointF ([single]($x - ($top - $centerY) * $shear)), ([single]$top)
    $points[1] = New-Object System.Drawing.PointF ([single]($x + $barW - ($top - $centerY) * $shear)), ([single]$top)
    $points[2] = New-Object System.Drawing.PointF ([single]($x + $barW - ($top + $barH - $centerY) * $shear)), ([single]($top + $barH))
    $points[3] = New-Object System.Drawing.PointF ([single]($x - ($top + $barH - $centerY) * $shear)), ([single]($top + $barH))
    $g.FillPolygon($white, $points)
  }
  $white.Dispose()
  $g.Dispose()
  return $bmp
}

function Add-Png([System.Drawing.Bitmap]$bmp) {
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $bytes = $ms.ToArray()
  $ms.Dispose()
  $images.Add($bytes)
}

$sizes = @(16, 24, 32, 48, 64, 128, 256)
$images = New-Object 'System.Collections.Generic.List[byte[]]'
foreach ($s in $sizes) {
  $bmp = New-IconBitmap $s
  Add-Png $bmp
  $bmp.Dispose()
}

$fs = [System.IO.File]::Create($target)
$bw = New-Object System.IO.BinaryWriter($fs)
$bw.Write([uint16]0)                 # reservado
$bw.Write([uint16]1)                 # tipo: icono
$bw.Write([uint16]$sizes.Count)      # numero de imagenes

$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $s = $sizes[$i]
  $data = $images[$i]
  $dim = if ($s -ge 256) { 0 } else { $s }
  $bw.Write([byte]$dim)
  $bw.Write([byte]$dim)
  $bw.Write([byte]0)                 # colores de paleta
  $bw.Write([byte]0)                 # reservado
  $bw.Write([uint16]1)               # planos
  $bw.Write([uint16]32)              # bits por pixel
  $bw.Write([uint32]$data.Length)
  $bw.Write([uint32]$offset)
  $offset += $data.Length
}
foreach ($data in $images) { $bw.Write($data) }
$bw.Flush()
$bw.Close()
$fs.Close()

"icono creado: $target ($((Get-Item $target).Length) bytes)"

# Iconos para el celular (PWA / pantalla de inicio del iPhone).
$public = Join-Path $root 'public'
New-Item -Path $public -ItemType Directory -Force | Out-Null
foreach ($s in @(180, 192, 512)) {
  $bmp = New-IconBitmap $s -Square
  $out = Join-Path $public "icon-$s.png"
  $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  "icono movil: $out"
}
