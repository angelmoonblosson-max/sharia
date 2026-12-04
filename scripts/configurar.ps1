# Configuracion inicial de SharIA: pide la clave de Gemini y crea el .env.
# No sube nada a Internet: solo escribe el archivo .env en esta carpeta.
$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $root '.env'
$example = Join-Path $root '.env.example'

Write-Host ''
Write-Host '  SharIA - Configuracion inicial'
Write-Host '  ------------------------------'
Write-Host ''

if (Test-Path $envPath) {
  Write-Host 'Ya existe un archivo .env en esta carpeta.'
  $overwrite = Read-Host 'Quieres reemplazarlo? (s/n)'
  if ($overwrite -notmatch '^[sS]') {
    Write-Host 'No se ha cambiado nada.'
    exit 0
  }
}

Write-Host 'Necesitas una clave de Google AI Studio (Gemini).'
Write-Host 'Abre esta pagina y crea una: https://aistudio.google.com/apikey'
Write-Host ''
$gemini = (Read-Host 'Pega tu GEMINI_API_KEY').Trim()
if (-not $gemini) {
  Write-Host 'No has pegado ninguna clave. Cancelado.'
  exit 1
}
if ($gemini -notmatch '^[A-Za-z0-9._-]{10,}$') {
  Write-Host 'Esa clave no parece valida. Copiala completa, sin espacios.'
  exit 1
}

# Clave local aleatoria para proteger la API de este equipo.
$bytes = New-Object byte[] 24
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$localKey = 'sk-local-' + [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')

if (-not (Test-Path $example)) {
  throw 'No encuentro .env.example en la carpeta de SharIA.'
}

$content = Get-Content $example -Raw
$content = [regex]::Replace($content, '(?m)^GEMINI_API_KEY=.*$', 'GEMINI_API_KEY=' + $gemini)
$content = [regex]::Replace($content, '(?m)^API_ACCESS_KEY=.*$', 'API_ACCESS_KEY=' + $localKey)
$content = [regex]::Replace($content, '(?m)^\s*AGENT_WORKDIR=.*\r?\n?', '')
if ($content -notmatch '(?m)^FAST_MODEL=') {
  $content = $content.TrimEnd() + "`r`nFAST_MODEL=gemini-3.5-flash-lite`r`n"
}
if ($content -notmatch '(?m)^AGENT_AUTO_LOW_RISK=') {
  $content = $content.TrimEnd() + "`r`nAGENT_AUTO_LOW_RISK=true`r`n"
}

$utf8 = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($envPath, $content, $utf8)

Write-Host ''
Write-Host 'Listo. SharIA ya tiene su clave de Gemini.'
Write-Host ''
Write-Host 'Clave local de acceso (te la pedira la primera vez):'
Write-Host ('  ' + $localKey) -ForegroundColor Cyan
Write-Host ''
Write-Host 'Ahora abre SharIA.exe y entra en el Centro de control.'
