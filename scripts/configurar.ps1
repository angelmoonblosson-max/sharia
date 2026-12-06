# Configuración de SharIA: pide la clave de Gemini con una ventana fácil.
# No sube nada a Internet: solo escribe el archivo .env en esta carpeta.
param([switch]$Console)

$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch { }

$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $root '.env'
$example = Join-Path $root '.env.example'

function Read-EnvValue([string]$name) {
  if (-not (Test-Path $envPath)) { return '' }
  $pattern = '^\s*' + [regex]::Escape($name) + '\s*=\s*(.*)$'
  foreach ($line in [IO.File]::ReadAllLines($envPath)) {
    if ($line -match $pattern) {
      return $Matches[1].Trim().Trim('"', "'")
    }
  }
  return ''
}

function Set-EnvValues([hashtable]$values) {
  $lines = @()
  if (Test-Path $envPath) {
    $lines = [IO.File]::ReadAllText($envPath) -split "`r?`n"
  } elseif (Test-Path $example) {
    $lines = [IO.File]::ReadAllText($example) -split "`r?`n"
  }
  foreach ($name in $values.Keys) {
    $found = $false
    $pattern = '^\s*' + [regex]::Escape($name) + '\s*='
    for ($i = 0; $i -lt $lines.Count; $i++) {
      if ($lines[$i] -match $pattern) {
        $lines[$i] = $name + '=' + $values[$name]
        $found = $true
      }
    }
    if (-not $found) { $lines += ($name + '=' + $values[$name]) }
  }
  $text = (($lines -join "`r`n").TrimEnd() + "`r`n")
  [IO.File]::WriteAllText($envPath, $text, (New-Object System.Text.UTF8Encoding($false)))
}

function New-LocalKey {
  $bytes = New-Object byte[] 24
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  return 'sk-local-' + [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Test-Gemini([string]$key) {
  try {
    $response = Invoke-WebRequest -Uri 'https://generativelanguage.googleapis.com/v1beta/models' `
      -Headers @{ 'x-goog-api-key' = $key } -UseBasicParsing -TimeoutSec 20
    if ($response.StatusCode -ge 200 -and $response.StatusCode -lt 300) {
      return @{ Ok = $true; Network = $false; Message = 'La clave funciona.' }
    }
    return @{ Ok = $false; Network = $false; Message = 'Google no aceptó esa clave.' }
  } catch {
    $status = 0
    try { $status = [int]$_.Exception.Response.StatusCode } catch { }
    if ($status -eq 400 -or $status -eq 401 -or $status -eq 403) {
      return @{ Ok = $false; Network = $false; Message = 'Google rechazó la clave. Revisa que esté completa.' }
    }
    return @{ Ok = $false; Network = $true; Message = 'No pude comprobar la clave (sin Internet o Google no responde).' }
  }
}

function Save-Key([string]$key) {
  $values = @{ GEMINI_API_KEY = $key }
  $localKey = Read-EnvValue 'API_ACCESS_KEY'
  if (-not $localKey -or $localKey -match 'cambia') {
    $localKey = New-LocalKey
    $values['API_ACCESS_KEY'] = $localKey
  }
  if (-not (Read-EnvValue 'HOST')) { $values['HOST'] = '127.0.0.1' }
  if (-not (Read-EnvValue 'PORT')) { $values['PORT'] = '8787' }
  Set-EnvValues $values
  return $localKey
}

# Si se pide por consola o no hay Windows Forms, usar el modo de texto.
if ($Console -or -not $env:WINDIR) {
  Write-Host ''
  Write-Host '  SharIA - Configuracion de la clave de Gemini'
  Write-Host '  -------------------------------------------'
  Write-Host ''
  Write-Host 'Abre esta pagina y crea una clave gratis:'
  Write-Host '  https://aistudio.google.com/apikey'
  Write-Host ''
  $key = (Read-Host 'Pega tu clave de Gemini').Trim()
  if (-not $key) { Write-Host 'No has pegado ninguna clave. Cancelado.'; exit 1 }
  if ($key -notmatch '^[A-Za-z0-9._-]{10,}$') {
    Write-Host 'Esa clave no parece valida. Copiala completa, sin espacios.'
    exit 1
  }
  $localKey = Save-Key $key
  Write-Host ''
  Write-Host 'Listo. SharIA ya tiene su clave de Gemini.'
  Write-Host ''
  Write-Host ('Clave local de acceso: ' + $localKey)
  exit 0
}

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Windows.Forms.Application]::EnableVisualStyles()

$form = New-Object Windows.Forms.Form
$form.Text = 'SharIA - Configurar clave de Gemini'
$form.ClientSize = New-Object Drawing.Size(660, 620)
$form.StartPosition = 'CenterScreen'
$form.FormBorderStyle = 'FixedDialog'
$form.MaximizeBox = $false
$form.MinimizeBox = $false
$form.BackColor = [Drawing.Color]::White
$form.Font = New-Object Drawing.Font('Segoe UI', 10)
try { $form.Icon = [Drawing.Icon]::ExtractAssociatedIcon([Windows.Forms.Application]::ExecutablePath) } catch { }

$header = New-Object Windows.Forms.Panel
$header.Dock = 'Top'
$header.Height = 104
$header.BackColor = [Drawing.Color]::FromArgb(7, 7, 7)
$form.Controls.Add($header)

$mark = New-Object Windows.Forms.Label
$mark.Text = '///'
$mark.ForeColor = [Drawing.Color]::White
$mark.Font = New-Object Drawing.Font('Segoe UI', 22, [Drawing.FontStyle]::Bold)
$mark.SetBounds(24, 24, 70, 40)
$header.Controls.Add($mark)

$title = New-Object Windows.Forms.Label
$title.Text = 'Configura tu clave de Gemini'
$title.ForeColor = [Drawing.Color]::White
$title.Font = New-Object Drawing.Font('Segoe UI', 18, [Drawing.FontStyle]::Bold)
$title.SetBounds(96, 24, 530, 36)
$header.Controls.Add($title)

$subtitle = New-Object Windows.Forms.Label
$subtitle.Text = 'Es gratis y solo se guarda en este PC.'
$subtitle.ForeColor = [Drawing.Color]::FromArgb(170, 170, 170)
$subtitle.Font = New-Object Drawing.Font('Segoe UI', 10)
$subtitle.SetBounds(98, 62, 520, 24)
$header.Controls.Add($subtitle)

$body = New-Object Windows.Forms.Panel
$body.Dock = 'Fill'
$body.Padding = New-Object Windows.Forms.Padding(26, 22, 26, 18)
$form.Controls.Add($body)
$body.BringToFront()

$intro = New-Object Windows.Forms.Label
$intro.Text = 'SharIA necesita una clave gratuita de Google AI Studio. Son 3 pasos:'
$intro.AutoSize = $false
$intro.SetBounds(28, 22, 600, 24)
$intro.Font = New-Object Drawing.Font('Segoe UI', 10.5, [Drawing.FontStyle]::Bold)
$body.Controls.Add($intro)

$steps = New-Object Windows.Forms.Label
$steps.Text = "1. Pulsa «Abrir Google AI Studio».`r`n2. Inicia sesión y pulsa «Create API key».`r`n3. Copia la clave y pégala aquí abajo."
$steps.SetBounds(28, 54, 600, 76)
$steps.Font = New-Object Drawing.Font('Segoe UI', 10)
$steps.ForeColor = [Drawing.Color]::FromArgb(55, 55, 55)
$body.Controls.Add($steps)

$openLink = New-Object Windows.Forms.LinkLabel
$openLink.Text = 'Abrir Google AI Studio  →'
$openLink.SetBounds(28, 138, 260, 26)
$openLink.Font = New-Object Drawing.Font('Segoe UI', 11, [Drawing.FontStyle]::Bold)
$openLink.LinkColor = [Drawing.Color]::FromArgb(0, 0, 0)
$openLink.ActiveLinkColor = [Drawing.Color]::FromArgb(70, 70, 70)
$openLink.Add_LinkClicked({ Start-Process 'https://aistudio.google.com/apikey' })
$body.Controls.Add($openLink)

$keyLabel = New-Object Windows.Forms.Label
$keyLabel.Text = 'PEGA TU CLAVE AQUÍ'
$keyLabel.SetBounds(28, 182, 300, 20)
$keyLabel.Font = New-Object Drawing.Font('Segoe UI', 8.5, [Drawing.FontStyle]::Bold)
$keyLabel.ForeColor = [Drawing.Color]::FromArgb(95, 95, 95)
$body.Controls.Add($keyLabel)

$keyBox = New-Object Windows.Forms.TextBox
$keyBox.SetBounds(28, 204, 600, 30)
$keyBox.Font = New-Object Drawing.Font('Consolas', 10.5)
$keyBox.BorderStyle = 'FixedSingle'
$body.Controls.Add($keyBox)

$paste = New-Object Windows.Forms.Button
$paste.Text = 'Pegar'
$paste.SetBounds(28, 246, 100, 34)
$paste.FlatStyle = 'Flat'
$paste.BackColor = [Drawing.Color]::White
$paste.Add_Click({
  try {
    $text = [Windows.Forms.Clipboard]::GetText()
    if ($text) { $keyBox.Text = $text.Trim() }
  } catch { }
})
$body.Controls.Add($paste)

$save = New-Object Windows.Forms.Button
$save.Text = 'Guardar y probar'
$save.SetBounds(430, 246, 198, 34)
$save.FlatStyle = 'Flat'
$save.BackColor = [Drawing.Color]::FromArgb(7, 7, 7)
$save.ForeColor = [Drawing.Color]::White
$save.Font = New-Object Drawing.Font('Segoe UI', 10, [Drawing.FontStyle]::Bold)
$body.Controls.Add($save)

$status = New-Object Windows.Forms.Label
$status.SetBounds(28, 296, 600, 48)
$status.Font = New-Object Drawing.Font('Segoe UI', 9.5)
$status.ForeColor = [Drawing.Color]::FromArgb(90, 90, 90)
$body.Controls.Add($status)

$note = New-Object Windows.Forms.Label
$note.Text = 'Se guarda en el archivo .env de SharIA. Nunca se envía a GitHub ni se comparte.'
$note.SetBounds(28, 356, 600, 40)
$note.Font = New-Object Drawing.Font('Segoe UI', 9)
$note.ForeColor = [Drawing.Color]::FromArgb(120, 120, 120)
$body.Controls.Add($note)

$cancel = New-Object Windows.Forms.Button
$cancel.Text = 'Cancelar'
$cancel.SetBounds(528, 466, 100, 34)
$cancel.FlatStyle = 'Flat'
$cancel.BackColor = [Drawing.Color]::White
$cancel.Add_Click({ $form.Close() })
$body.Controls.Add($cancel)

$save.Add_Click({
  $key = $keyBox.Text.Trim()
  if (-not $key) {
    $status.Text = 'Pega primero tu clave de Gemini.'
    $status.ForeColor = [Drawing.Color]::FromArgb(160, 20, 20)
    $keyBox.Focus()
    return
  }
  if ($key -notmatch '^[A-Za-z0-9._-]{10,}$') {
    $status.Text = 'Esa clave no parece válida. Cópiala completa, sin espacios.'
    $status.ForeColor = [Drawing.Color]::FromArgb(160, 20, 20)
    return
  }

  $save.Enabled = $false
  $save.Text = 'Comprobando…'
  $status.ForeColor = [Drawing.Color]::FromArgb(90, 90, 90)
  $status.Text = 'Comprobando la clave con Google…'
  [Windows.Forms.Application]::DoEvents()

  $result = Test-Gemini $key
  if (-not $result.Ok) {
    $status.Text = $result.Message
    $status.ForeColor = [Drawing.Color]::FromArgb(160, 20, 20)
    if ($result.Network) {
      $answer = [Windows.Forms.MessageBox]::Show(
        $result.Message + "`n`n¿Quieres guardarla de todos modos?",
        'SharIA', 'YesNo', 'Question')
      if ($answer -ne 'Yes') {
        $save.Enabled = $true
        $save.Text = 'Guardar y probar'
        return
      }
    } else {
      $save.Enabled = $true
      $save.Text = 'Guardar y probar'
      return
    }
  }

  try {
    $localKey = Save-Key $key
    $status.Text = 'Listo. La clave quedó guardada en este PC.'
    $status.ForeColor = [Drawing.Color]::FromArgb(20, 110, 20)
    [Windows.Forms.MessageBox]::Show(
      "Listo. SharIA ya puede usar Gemini.`n`nTu clave local de acceso es:`n$localKey`n`nSolo la necesitas si abres SharIA en otro dispositivo sin el QR.",
      'SharIA', 'OK', 'Information') | Out-Null
    $form.Close()
  } catch {
    $status.Text = 'No pude guardar la clave: ' + $_.Exception.Message
    $status.ForeColor = [Drawing.Color]::FromArgb(160, 20, 20)
  } finally {
    $save.Enabled = $true
    $save.Text = 'Guardar y probar'
  }
})

$form.Add_Shown({ $keyBox.Focus() })
[Windows.Forms.Application]::Run($form) | Out-Null

if (-not (Read-EnvValue 'GEMINI_API_KEY')) { exit 1 }
exit 0
