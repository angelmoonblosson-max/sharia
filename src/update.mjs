/**
 * Actualizaciones de SharIA.
 *
 * Comprueba la última Release de GitHub, elige el paquete de esta plataforma,
 * descarga el archivo, verifica su SHA-256 y lanza el instalador en segundo
 * plano. La descarga y la huella se validan ANTES de ejecutar nada.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const DEFAULT_REPO = 'angelmoonblosson-max/sharia';
export const RELEASE_API = 'https://api.github.com/repos';

const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
]);

const MAX_PACKAGE_BYTES = 350 * 1024 * 1024;
const CHECK_TIMEOUT_MS = 20_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

export class UpdateError extends Error {
  constructor(message, code = 'update_error') {
    super(message);
    this.name = 'UpdateError';
    this.code = code;
  }
}

/** Convierte "v1.4.0" en { major, minor, patch, prerelease }. */
export function parseVersion(value) {
  const match = String(value ?? '')
    .trim()
    .match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ?? '',
  };
}

/** Devuelve 1 si a > b, -1 si a < b y 0 si son iguales. */
export function compareVersions(a, b) {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return 0;
  for (const key of ['major', 'minor', 'patch']) {
    if (left[key] !== right[key]) return left[key] > right[key] ? 1 : -1;
  }
  if (left.prerelease === right.prerelease) return 0;
  if (!left.prerelease) return 1;
  if (!right.prerelease) return -1;
  return left.prerelease.localeCompare(right.prerelease, 'en', { numeric: true }) > 0 ? 1 : -1;
}

/** Acepta "sha256:ABC..." o "ABC..." y devuelve el hash en minúsculas. */
export function normalizeDigest(value) {
  const match = String(value ?? '').trim().match(/^(?:sha256:)?([a-f0-9]{64})$/i);
  return match ? match[1].toLowerCase() : '';
}

/** Lee un archivo SHA256SUMS con líneas "<hash>  <nombre>". */
export function parseChecksums(text) {
  const map = new Map();
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
    if (!match) continue;
    map.set(path.basename(match[2].trim()), match[1].toLowerCase());
  }
  return map;
}

/** El paquete que corresponde a esta plataforma. */
export function pickAsset(release, platform = process.platform) {
  const name =
    platform === 'win32'
      ? 'SharIA-Setup.exe'
      : platform === 'linux'
        ? 'SharIA-Linux-x86_64.tar.gz'
        : '';
  if (!name) return null;
  return (release?.assets ?? []).find((asset) => asset?.name === name) ?? null;
}

/** Solo se descargan paquetes HTTPS servidos por GitHub. */
export function isAllowedDownloadUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && ALLOWED_DOWNLOAD_HOSTS.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function timeoutSignal(ms) {
  return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(ms)
    : undefined;
}

function trimNotes(value, max = 2_400) {
  const text = String(value ?? '').trim();
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}

/**
 * Descarga un archivo y comprueba su SHA-256 mientras escribe. Si algo falla
 * (red, tamaño o huella), borra el archivo parcial y no deja basura.
 */
export async function downloadToFile({
  url,
  dest,
  expectedSha256,
  fetchImpl = fetch,
  maxBytes = MAX_PACKAGE_BYTES,
  timeoutMs = DOWNLOAD_TIMEOUT_MS,
}) {
  const expected = normalizeDigest(expectedSha256);
  if (!expected) {
    throw new UpdateError(
      'La versión nueva no publica una huella SHA-256. No se instalará automáticamente.',
      'missing_checksum',
    );
  }

  let response;
  try {
    response = await fetchImpl(url, {
      redirect: 'follow',
      headers: { 'user-agent': 'SharIA-Updater' },
      signal: timeoutSignal(timeoutMs),
    });
  } catch {
    throw new UpdateError('No pude descargar la actualización. Revisa tu conexión.', 'download_failed');
  }

  if (!response.ok || !response.body) {
    throw new UpdateError(
      `GitHub respondió ${response.status} al descargar la actualización.`,
      'download_failed',
    );
  }

  const announced = Number(response.headers.get('content-length') ?? 0);
  if (announced > maxBytes) {
    throw new UpdateError('El paquete de actualización es demasiado grande.', 'package_too_large');
  }

  const hash = createHash('sha256');
  let bytes = 0;
  const meter = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        callback(new UpdateError('El paquete de actualización es demasiado grande.', 'package_too_large'));
        return;
      }
      hash.update(chunk);
      callback(null, chunk);
    },
  });

  try {
    await pipeline(Readable.fromWeb(response.body), meter, fs.createWriteStream(dest));
  } catch (error) {
    await fsp.rm(dest, { force: true }).catch(() => {});
    if (error instanceof UpdateError) throw error;
    throw new UpdateError('La descarga se interrumpió. Inténtalo otra vez.', 'download_failed');
  }

  const actual = hash.digest('hex');
  if (actual !== expected) {
    await fsp.rm(dest, { force: true }).catch(() => {});
    throw new UpdateError(
      'El archivo descargado no coincide con la huella SHA-256 publicada. Se ha borrado por seguridad.',
      'checksum_mismatch',
    );
  }
  return { bytes, sha256: actual };
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

/**
 * Crea el actualizador. Se inyectan fetch/spawn/plataforma para poder probarlo
 * sin tocar la red ni instalar nada de verdad.
 */
export function createUpdater({
  currentVersion = '0.0.0',
  repo = DEFAULT_REPO,
  channel = 'stable',
  platform = process.platform,
  rootDir = process.cwd(),
  fetchImpl = fetch,
  spawnImpl = spawn,
  cacheMs = 10 * 60_000,
  now = Date.now,
  tempDir = os.tmpdir(),
  delayMs = 1_800,
} = {}) {
  let cached = null;
  let cachedAt = 0;
  let lastCheck = null;
  let installing = false;

  async function fetchRelease() {
    const endpoint =
      channel === 'beta'
        ? `${RELEASE_API}/${repo}/releases?per_page=30`
        : `${RELEASE_API}/${repo}/releases/latest`;
    let response;
    try {
      response = await fetchImpl(endpoint, {
        headers: { accept: 'application/vnd.github+json', 'user-agent': 'SharIA' },
        signal: timeoutSignal(CHECK_TIMEOUT_MS),
      });
    } catch {
      throw new UpdateError(
        'No pude comprobar si hay una versión nueva. ¿Tienes conexión?',
        'check_failed',
      );
    }
    if (!response.ok) {
      throw new UpdateError(
        `GitHub respondió ${response.status} al buscar actualizaciones.`,
        'check_failed',
      );
    }
    try {
      const data = await response.json();
      if (channel !== 'beta') return data;

      // Canal beta: la versión más alta, incluidas las publicadas como preliminares.
      const releases = Array.isArray(data) ? data : [];
      const usable = releases.filter((item) => {
        if (!item || item.draft) return false;
        return Boolean(parseVersion(String(item.tag_name ?? item.name ?? '').replace(/^v/i, '')));
      });
      if (!usable.length) {
        throw new UpdateError('El canal beta no tiene versiones publicadas.', 'check_failed');
      }
      usable.sort((a, b) =>
        compareVersions(
          String(b.tag_name ?? b.name ?? '').replace(/^v/i, ''),
          String(a.tag_name ?? a.name ?? '').replace(/^v/i, ''),
        ),
      );
      return usable[0];
    } catch (error) {
      if (error instanceof UpdateError) throw error;
      throw new UpdateError('GitHub devolvió una respuesta que no entiendo.', 'check_failed');
    }
  }

  async function checksumFromFile(release, asset) {
    const checksums = (release.assets ?? []).find((item) => item?.name === 'SHA256SUMS.txt');
    if (!checksums || !isAllowedDownloadUrl(checksums.browser_download_url)) return '';
    try {
      const response = await fetchImpl(checksums.browser_download_url, {
        headers: { 'user-agent': 'SharIA-Updater' },
        signal: timeoutSignal(CHECK_TIMEOUT_MS),
      });
      if (!response.ok) return '';
      return parseChecksums(await response.text()).get(asset?.name) ?? '';
    } catch {
      return '';
    }
  }

  async function check({ force = false } = {}) {
    if (!force && cached && now() - cachedAt < cacheMs) return cached;

    const release = await fetchRelease();
    const latestVersion = String(release.tag_name ?? release.name ?? '').replace(/^v/i, '');
    const available = Boolean(parseVersion(latestVersion)) && compareVersions(latestVersion, currentVersion) > 0;
    const asset = pickAsset(release, platform);
    const sha256 =
      normalizeDigest(asset?.digest) ||
      (available && asset ? await checksumFromFile(release, asset) : '');
    const canInstall = Boolean(
      available &&
        asset &&
        sha256 &&
        isAllowedDownloadUrl(asset.browser_download_url),
    );

    let reason = '';
    if (available && !asset) {
      reason = 'Esta versión no tiene un paquete para tu sistema.';
    } else if (available && !sha256) {
      reason = 'La versión nueva no publica una huella SHA-256; descárgala a mano.';
    } else if (available && !isAllowedDownloadUrl(asset?.browser_download_url)) {
      reason = 'La descarga no apunta a GitHub. Se ha bloqueado por seguridad.';
    }

    const result = {
      available,
      currentVersion,
      latestVersion,
      channel,
      tag: release.tag_name ?? '',
      name: release.name ?? '',
      notes: trimNotes(release.body),
      publishedAt: release.published_at ?? '',
      releaseUrl: release.html_url ?? '',
      manualUrl: asset?.browser_download_url ?? release.html_url ?? '',
      asset: asset
        ? {
            name: asset.name,
            size: Number(asset.size) || 0,
            url: asset.browser_download_url,
          }
        : null,
      sha256,
      canInstall,
      reason,
      checkedAt: new Date(now()).toISOString(),
    };
    cached = result;
    cachedAt = now();
    lastCheck = result;
    return result;
  }

  function scheduleLaunch(command, args, cwd) {
    const timer = setTimeout(() => {
      try {
        const child = spawnImpl(command, args, {
          cwd,
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        });
        child.on?.('error', () => {});
        child.unref?.();
      } catch {
        /* El servidor ya habrá respondido; el instalador se puede abrir a mano. */
      }
    }, delayMs);
    timer.unref?.();
  }

  async function installWindows(result) {
    const dir = await fsp.mkdtemp(path.join(tempDir, 'sharia-update-'));
    const installer = path.join(dir, 'SharIA-Setup.exe');
    try {
      await downloadToFile({
        url: result.asset.url,
        dest: installer,
        expectedSha256: result.sha256,
        fetchImpl,
      });
    } catch (error) {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
      throw error;
    }
    installing = true;
    scheduleLaunch(
      installer,
      ['/SILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CLOSEAPPLICATIONS'],
      dir,
    );
    return { version: result.latestVersion, package: installer, action: 'installer' };
  }

  async function installLinux(result) {
    const dir = await fsp.mkdtemp(path.join(tempDir, 'sharia-update-'));
    const archive = path.join(dir, 'SharIA-Linux-x86_64.tar.gz');
    try {
      await downloadToFile({
        url: result.asset.url,
        dest: archive,
        expectedSha256: result.sha256,
        fetchImpl,
      });
    } catch (error) {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
      throw error;
    }

    const script = path.join(dir, 'apply-update.sh');
    const target = rootDir;
    const body = `#!/bin/sh
set -eu
TARGET=${shellQuote(target)}
sleep 2
WORK=$(mktemp -d)
cleanup() { rm -rf "$WORK" ${shellQuote(dir)}; }
trap cleanup EXIT
mkdir -p "$WORK"
tar -xzf ${shellQuote(archive)} -C "$WORK"
SRC="$WORK/SharIA-Linux"
if [ ! -x "$SRC/install.sh" ]; then
  echo "El paquete no contiene install.sh." >&2
  exit 1
fi
"$SRC/install.sh" --no-config --prefix "$TARGET"
"$TARGET/SharIA" --startup >/dev/null 2>&1 &
`;
    await fsp.writeFile(script, body, { mode: 0o755 });
    await fsp.chmod(script, 0o755).catch(() => {});
    installing = true;
    scheduleLaunch('/bin/sh', [script], dir);
    return { version: result.latestVersion, package: archive, action: 'script' };
  }

  async function install() {
    if (installing) {
      throw new UpdateError('Ya hay una actualización en marcha.', 'busy');
    }
    const result = lastCheck ?? (await check());
    if (!result.available) {
      throw new UpdateError('Ya tienes la última versión de SharIA.', 'no_update');
    }
    if (!result.canInstall) {
      throw new UpdateError(result.reason || 'Esta actualización no se puede instalar sola.', 'manual_update');
    }
    if (!isAllowedDownloadUrl(result.asset?.url)) {
      throw new UpdateError('La descarga no apunta a GitHub. Se ha bloqueado.', 'unsafe_url');
    }
    if (platform === 'win32') return installWindows(result);
    if (platform === 'linux') return installLinux(result);
    throw new UpdateError(
      'La actualización automática no está disponible en este sistema. Descárgala desde la página de la versión.',
      'unsupported_platform',
    );
  }

  return {
    check,
    install,
    get state() {
      return { cached, lastCheck, installing };
    },
  };
}
