# Firma digital de SharIA (quitar el aviso de Windows)

Windows muestra **“Windows protegió tu PC”** o **“Editor desconocido”** porque
`SharIA.exe` y `SharIA-Setup.exe` no llevan una firma de código. Eso no se
arregla desde el código: hace falta un certificado de firma de editor.

El proyecto ya está preparado: `scripts/sign.ps1` firma y verifica los
ejecutables, y los tres builds (`build-exe.ps1`, `build-package.ps1`,
`build-installer.ps1`) lo llaman automáticamente si hay certificado. Sin
certificado, el build sigue funcionando y solo omite la firma.

Hay dos caminos.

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
own computer and is controlled from the PC or from an iPhone/Android over the
local network. It includes chat, PC control with approval, image/video/audio
tools, a local API and an installable mobile web app.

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

- Crear el proyecto y la política de firma en SignPath.
- Añadir `.github/workflows/release.yml` que:
  1. compila `SharIA.exe` con `csc.exe`,
  2. arma el ZIP y el instalador con Inno Setup,
  3. envía los artefactos a SignPath,
  4. publica los archivos firmados en la Release.
- Verificar la firma con `Get-AuthenticodeSignature`.

---

## Opción B — Certum Open Source (49 €/año, rápido)

Certificado propio emitido a tu nombre como “Open Source Developer”. Se firma
en tu PC con SimplySign (tarjeta virtual en la nube, sin lector USB).

- Comprar: **https://shop.certum.eu/open-source-code-signing-on-simplysign.html**
- Precio: **49 € brutos/año** (IVA incluido).
- Requisitos: app **SimplySign** en el móvil, **SimplySign Desktop** en el PC,
  documento de identidad y demostrar que el proyecto es open source.
- Verificación: **https://support.certum.eu/en/code-signing-required-documents/**

### Cómo firmar cuando lo tengas

1. Instala SimplySign Desktop e inicia sesión (monta el certificado en el
   almacén de Windows).
2. Averigua la huella del certificado:

```powershell
Get-ChildItem Cert:\CurrentUser\My |
  Where-Object { $_.Subject -like '*Open Source Developer*' } |
  Select-Object Subject, Thumbprint
```

3. Compila con la huella configurada:

```powershell
$env:SHARIA_SIGN_THUMBPRINT = 'LA_HUELLA_SIN_ESPACIOS'
npm run build:setup
```

El build firma `SharIA.exe`, el del ZIP y `SharIA-Setup.exe`, y comprueba que
la firma es válida.

> Nota: con un certificado nuevo, SmartScreen puede seguir avisando hasta que
> el archivo acumule descargas. Lo que desaparece desde el primer día es
> “Editor desconocido”: Windows mostrará tu nombre.

---

## Comprobar una firma

```powershell
Get-AuthenticodeSignature dist\SharIA-Setup.exe |
  Select-Object Status, StatusMessage, @{n='Firmante';e={$_.SignerCertificate.Subject}}
```

Debe salir `Status: Valid` y el nombre del editor.

---

## Variables de entorno que entiende `scripts/sign.ps1`

| Variable | Uso |
|---|---|
| `SHARIA_SIGN_PFX` | Ruta a un archivo `.pfx` |
| `SHARIA_SIGN_PFX_PASSWORD` | Contraseña del `.pfx` |
| `SHARIA_SIGN_THUMBPRINT` | Huella de un certificado instalado en Windows |

Si no hay ninguna, la firma se omite sin romper el build. Con `-Require` el
build falla si no puede firmar (útil para una release oficial).
