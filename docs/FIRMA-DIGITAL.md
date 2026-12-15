# Firma digital de SharIA (quitar el aviso de Windows)

Windows muestra **“Windows protegió tu PC”** o **“Editor desconocido”** porque
`SharIA.exe` y `SharIA-Setup.exe` no llevan una firma de código. Eso no se
arregla desde el código: hace falta un certificado de firma de editor emitido
por una autoridad de certificación (CA). No se puede generar uno “de verdad”
en el propio proyecto.

El proyecto ya está preparado y **probado**: `scripts/sign.ps1` firma los
ejecutables con SHA-256 y sellado de tiempo RFC3161, comprueba la firma al
terminar y los tres builds (`build-exe.ps1`, `build-package.ps1`,
`build-installer.ps1`) lo llaman automáticamente si hay certificado. Sin
certificado, el build sigue funcionando y solo omite la firma.

---

## Estado en este equipo (verificado)

- `signtool.exe` instalado (Windows SDK 10.0.26100, x64). ✔
- Servidores de sellado de tiempo DigiCert y Sectigo accesibles. ✔
- `scripts/sign.ps1` probado con un certificado temporal autofirmado:
  firma correcta, sellado de tiempo correcto y `Status: Valid`. ✔
- **No hay ningún certificado de firma de código instalado todavía.** ✘

Falta únicamente el certificado. En cuanto lo tengas, los binarios salen
firmados con un solo comando.

---

## Cómo funciona (sin sorpresas)

```powershell
# ¿Está todo listo? No firma nada, solo comprueba.
npm run sign:check

# Compila y firma SharIA.exe + SharIA-Setup.exe.
$env:SHARIA_SIGN_THUMBPRINT = 'HUELLA_SIN_ESPACIOS'
npm run build:setup

# Publica la release con los binarios firmados.
npm run publish:release
```

`sign.ps1` comprueba antes de firmar que el certificado:

- tiene el uso **Firma de código** (Code Signing EKU),
- incluye la **clave privada**,
- está **vigente** (fecha de inicio y caducidad),
- permite **Digital Signature** en Key Usage.

Si algo falla, lo dice claro. Con `-Require` el build se detiene en vez de
publicar algo sin firmar.

---

## Opción A — SignPath Foundation (gratis, recomendada)

Firma en la nube desde GitHub Actions. El certificado es de la fundación, ya
tiene reputación y no hay que comprar ni guardar ninguna clave privada.

### Requisitos (SharIA ya los cumple)

- Licencia open source aprobada por la OSI: **MIT** ✔
- Proyecto público y ya publicado: **github.com/angelmoonblosson-max/sharia** ✔
- Mantenido y documentado (README, releases, web) ✔
- Sin código propietario (Node.js y ffmpeg cuentan como librerías del sistema) ✔

### Qué tienes que hacer tú

1. Entra en **https://signpath.org/apply** y rellena el formulario.
2. Crea una cuenta en **https://signpath.io** con el mismo correo.
3. Cuando te aprueben, avísame: yo configuro el proyecto en SignPath y el
   workflow de GitHub Actions que compila y firma el instalador.

### Texto para el formulario (cópialo tal cual)

```text
Project name: SharIA
Repository: https://github.com/angelmoonblosson-max/sharia
License: MIT
Website: https://angelmoonblosson-max.github.io/sharia/
Latest release: https://github.com/angelmoonblosson-max/sharia/releases/latest

Description:
SharIA is a local AI assistant for Windows and Linux. It runs on the user's
own computer and can be opened from another computer over the local network or
Tailscale. It includes chat, PC control with approval, image/video/audio
tools, a local API and a desktop web interface.

The Windows installer (SharIA-Setup.exe) bundles Node.js and ffmpeg so users
do not need to install anything else. The Linux package is a .tar.gz with the
same contents. All the source code is in the repository above under the MIT
license.

Why we need signing:
Windows SmartScreen currently shows "Unknown publisher" / "Windows protected
your PC" for our unsigned installer, which scares users away. We want to sign
SharIA.exe and SharIA-Setup.exe so users can verify the binaries come from
this repository.

Build system:
GitHub Actions (Windows runner). We can build and sign in CI.
```

### Después de la aprobación (lo hago yo)

El workflow y las configuraciones ya están preparados:

- `.github/workflows/signpath.yml` — compila, firma en dos fases y verifica.
- `docs/signpath/sharia-exe.xml` — configuración para `SharIA.exe`.
- `docs/signpath/sharia-setup.xml` — configuración para `SharIA-Setup.exe`.
- `docs/SIGNPATH.md` — pasos exactos, variables y secretos.

Solo hay que rellenar el token y las variables en GitHub y lanzar el workflow.

---

## Opción B — Certum Open Source (49 €/año, rápido)

Certificado propio emitido a tu nombre como “Open Source Developer”. Se firma
en tu PC con SimplySign (tarjeta virtual en la nube, sin lector USB).

- Comprar: **https://shop.certum.eu/open-source-code-signing-on-simplysign.html**
- Precio orientativo: **49 € brutos/año** (IVA incluido); confirma el precio
  actual en la tienda.
- Requisitos: app **SimplySign** en el móvil, **SimplySign Desktop** en el PC,
  documento de identidad y demostrar que el proyecto es open source.
- Verificación: **https://support.certum.eu/en/code-signing-required-documents/**

### Cómo firmar cuando lo tengas

1. Instala SimplySign Desktop e inicia sesión (monta el certificado en el
   almacén de Windows).
2. Comprueba que SharIA lo detecta y que sirve:

```powershell
Get-ChildItem Cert:\CurrentUser\My |
  Where-Object { $_.Subject -like '*Open Source Developer*' } |
  Select-Object Subject, Thumbprint

npm run sign:check
```

3. Compila con la huella configurada:

```powershell
$env:SHARIA_SIGN_THUMBPRINT = 'LA_HUELLA_SIN_ESPACIOS'
npm run build:setup
```

El build firma `SharIA.exe`, el del ZIP y `SharIA-Setup.exe`, y comprueba que
la firma es válida. Después, `npm run publish:release` sustituye los archivos
de la release.

> Si SimplySign monta el certificado en otro almacén o como token, usa
> `SHARIA_SIGN_PFX` con el `.pfx` exportado y su contraseña.

> Nota: con un certificado nuevo, SmartScreen puede seguir avisando hasta que
> el archivo acumule descargas. Lo que desaparece desde el primer día es
> “Editor desconocido”: Windows mostrará tu nombre.

---

## Opción C — Ya tengo un certificado

Si tienes un `.pfx` (o `.p12`):

```powershell
$env:SHARIA_SIGN_PFX = 'C:\ruta\sharia.pfx'
$env:SHARIA_SIGN_PFX_PASSWORD = 'la-contraseña'
npm run sign:check
npm run build:setup
npm run publish:release
```

Si está instalado en Windows (token USB, SimplySign, Azure Key Vault…), usa
`SHARIA_SIGN_THUMBPRINT` como en la Opción B.

**Importante:** no subas el `.pfx` ni la contraseña al repositorio. La carpeta
`keys/` solo contiene las claves Ed25519 de las actualizaciones y está ignorada por Git.

---

## Comprobar una firma

```powershell
Get-AuthenticodeSignature dist\SharIA-Setup.exe |
  Select-Object Status, StatusMessage, @{n='Firmante';e={$_.SignerCertificate.Subject}}
```

Debe salir `Status: Valid` y el nombre del editor. También puedes usar:

```powershell
& "C:\Program Files (x86)\Windows Kits\10\bin\10.0.26100.0\x64\signtool.exe" verify /pa /all dist\SharIA-Setup.exe
```

---

## Qué cambia al firmar

- **Windows** deja de decir “Editor desconocido” y muestra tu nombre o el de
  la fundación.
- **El SHA-256 de los binarios cambia**: hay que regenerar `SHA256SUMS.txt` y
  volver a subir los assets. `publish-release.ps1` lo hace solo.
- **La actualización automática no se ve afectada**: el parche pequeño se firma
  con Ed25519 y su propio SHA-256, independiente de Authenticode.
- **SmartScreen**: la reputación se gana con descargas. Un certificado **EV**
  (más caro) da reputación inmediata; uno estándar, no.

---

## Variables de entorno que entiende `scripts/sign.ps1`

| Variable | Uso |
|---|---|
| `SHARIA_SIGN_PFX` | Ruta a un archivo `.pfx` |
| `SHARIA_SIGN_PFX_PASSWORD` | Contraseña del `.pfx` |
| `SHARIA_SIGN_THUMBPRINT` | Huella de un certificado instalado en Windows |

Si no hay ninguna, la firma se omite sin romper el build. Con `-Require` el
build falla si no puede firmar (útil para una release oficial).
Con `-Check` solo comprueba y no modifica nada.
