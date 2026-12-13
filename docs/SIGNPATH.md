# SignPath paso a paso (firma gratis)

Esta guía es la parte que se hace **después** de que SignPath apruebe el
proyecto. El workflow ya está en el repositorio
(`.github/workflows/signpath.yml`) y las configuraciones de artefacto están en
`docs/signpath/`. Sin la variable `SIGNPATH_ENABLED=true`, el workflow no hace
nada.

Para solicitar la aprobación usa el texto de `docs/FIRMA-DIGITAL.md`
(Opción A) en **https://signpath.org/apply**.

---

## 1. En SignPath.io

1. Entra en **https://signpath.io** con la cuenta aprobada.
2. **Trusted Build Systems → GitHub.com → Add**. Es el conector que permite
   firmar builds de GitHub Actions.
3. Instala la **SignPath GitHub App** en el repositorio
   `angelmoonblosson-max/sharia` (Settings → GitHub App).
4. Crea el proyecto:
   - Nombre: **SharIA**
   - Repositorio: `angelmoonblosson-max/sharia`
   - Build system: **GitHub.com**
5. Crea la política de firma:
   - Slug: **release-signing**
   - Tipo: *Release signing* (firma con el certificado real)
   - Opcional: otra política **test-signing** para pruebas.
6. Crea dos **Artifact Configurations** y pega el XML correspondiente:
   - Slug **sharia-exe** → `docs/signpath/sharia-exe.xml`
   - Slug **sharia-setup** → `docs/signpath/sharia-setup.xml`
7. Crea un **API token** con permiso de *submitter* para el proyecto y la
   política. Guárdalo: solo se muestra una vez.

## 2. En GitHub (repositorio → Settings)

**Secrets and variables → Actions → Secrets:**

| Nombre | Valor |
|---|---|
| `SIGNPATH_API_TOKEN` | El token del paso 1.7 |

**Secrets and variables → Actions → Variables:**

| Nombre | Valor |
|---|---|
| `SIGNPATH_ENABLED` | `true` |
| `SIGNPATH_ORGANIZATION_ID` | El ID de tu organización en SignPath |
| `SIGNPATH_PROJECT_SLUG` | `sharia` |
| `SIGNPATH_SIGNING_POLICY_SLUG` | `release-signing` |
| `SIGNPATH_ARTIFACT_CONFIG_EXE` | `sharia-exe` |
| `SIGNPATH_ARTIFACT_CONFIG_SETUP` | `sharia-setup` |

## 3. Lanzar la firma

En GitHub: **Actions → Firma Windows (SignPath) → Run workflow**.

El workflow:

1. compila `SharIA.exe` sin firmar y lo envía a SignPath,
2. recibe el `SharIA.exe` firmado y comprueba la firma,
3. empaqueta el ZIP y el instalador con ese ejecutable,
4. envía `SharIA-Setup.exe` a SignPath y recibe el instalador firmado,
5. verifica ambas firmas y guarda el artefacto **sharia-firmado** con:
   - `SharIA-Setup.exe`
   - `SharIA-public.zip`
   - `SharIA.exe`
   - `SHA256SUMS-win.txt`

## 4. Publicar la release

SignPath firma en la nube, pero el parche pequeño de actualización se firma
con la clave Ed25519 que **no está en el repositorio**. Por eso la publicación
final se hace en el PC donde está esa clave:

1. Descarga el artefacto **sharia-firmado**.
2. Copia `SharIA-Setup.exe` y `SharIA-public.zip` a `dist\`.
3. Ejecuta:

```powershell
npm run publish:release
```

Ese script reconstruye el parche firmado, recalcula `SHA256SUMS.txt` y sube
todos los assets. Los binarios de Windows conservan la firma de SignPath.

## 5. Comprobar

```powershell
Get-AuthenticodeSignature dist\SharIA-Setup.exe |
  Select-Object Status, @{n='Firmante';e={$_.SignerCertificate.Subject}}
```

Debe salir `Status: Valid` y el firmante de **SignPath Foundation**.

---

## Notas

- SignPath exige que **todos los jobs** del workflow se ejecuten en runners
  alojados por GitHub. Este workflow usa `windows-latest`. No cambies a
  runners propios.
- El repositorio debe ser **público** y con licencia OSI (**MIT**). SharIA ya
  cumple ambas.
- Si SignPath cambia el nombre de algún parámetro, la acción avisa en el log;
  los valores están todos en un solo bloque al principio del workflow.
- Si prefieres firmar en tu PC (Certum, token, `.pfx`), no necesitas este
  workflow: usa `SHARIA_SIGN_THUMBPRINT` o `SHARIA_SIGN_PFX` como explica
  `docs/FIRMA-DIGITAL.md`.
