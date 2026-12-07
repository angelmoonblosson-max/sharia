/**
 * Instalador de actualizaciones pequeñas con verificación y rollback.
 *
 * Este archivo lo lanza el servidor en un proceso aparte justo antes de
 * reiniciarse. Su trabajo:
 *   1. Extraer el paquete .tar.gz y comprobar la huella de cada archivo.
 *   2. Parar el servidor anterior.
 *   3. Guardar una copia de los archivos que va a reemplazar.
 *   4. Copiar la versión nueva y arrancarla.
 *   5. Si no responde con la versión esperada, restaurar la copia y arrancar
 *      la versión anterior.
 *
 * Al ser un proceso independiente sobrevive al reinicio del servidor, así que
 * puede deshacer una actualización rota. También se puede ejecutar a mano:
 *   node src/apply-update.mjs --job <ruta-del-job.json>
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const BACKUP_KEEP = 3;

function safeJoin(root, relative) {
  const base = path.resolve(root);
  const full = path.resolve(base, relative);
  if (full !== base && !full.startsWith(base + path.sep)) {
    throw new Error(`Ruta fuera de la carpeta de la app: ${relative}`);
  }
  return full;
}

async function sha256File(file) {
  const hash = createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.once('error', reject);
    stream.once('end', resolve);
  });
  return hash.digest('hex');
}

function runCommand(command, args, options = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(command, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        ...options,
      });
    } catch (error) {
      resolve({ code: -1, stdout: '', stderr: String(error?.message ?? error) });
      return;
    }
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk) => {
      stdout += chunk.toString();
      if (stdout.length > 200_000) stdout = stdout.slice(-100_000);
    });
    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString();
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    child.once('error', (error) => resolve({ code: -1, stdout, stderr: String(error?.message ?? error) }));
    child.once('close', (code) => resolve({ code: code ?? -1, stdout, stderr }));
  });
}

async function healthVersion(url, timeoutMs = 2500) {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return null;
    const data = await response.json();
    return typeof data?.version === 'string' ? data.version : null;
  } catch {
    return null;
  }
}

function spawnDetached(command, args, options) {
  const child = spawn(command, args, {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    ...options,
  });
  child.on?.('error', () => {});
  child.unref?.();
  return child;
}

async function removeDir(dir) {
  if (!dir) return;
  await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
}

async function pruneBackups(backupsRoot, keep = BACKUP_KEEP) {
  try {
    const entries = (await fsp.readdir(backupsRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort();
    for (const name of entries.slice(0, Math.max(0, entries.length - keep))) {
      await fsp.rm(path.join(backupsRoot, name), { recursive: true, force: true }).catch(() => {});
    }
  } catch {
    /* Sin copias todavía. */
  }
}

/**
 * Ejecuta un trabajo de actualización. `deps` permite inyectar reloj, espera,
 * comprobación de salud y lanzamiento de procesos en las pruebas.
 */
export async function applyJob(job, deps = {}) {
  const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const run = deps.run ?? runCommand;
  const health = deps.health ?? healthVersion;
  const launch = deps.launch ?? spawnDetached;
  const kill = deps.kill ?? ((pid) => process.kill(pid));
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? (() => {});
  const timings = {
    killDelayMs: 1500,
    stopTimeoutMs: 12_000,
    startTimeoutMs: 60_000,
    ...(deps.timings ?? {}),
  };

  if (!job || job.schema !== 1) throw new Error('Trabajo de actualización no válido.');
  const target = path.resolve(job.target ?? '');
  const archive = String(job.archive ?? '');
  const expectedVersion = String(job.expectedVersion ?? '');
  const fromVersion = String(job.fromVersion ?? '');
  if (!expectedVersion || !fromVersion) throw new Error('Faltan las versiones del trabajo.');
  if (!archive || !fs.existsSync(archive)) throw new Error('No encuentro el paquete descargado.');
  if (!Array.isArray(job.files) || !job.files.length) throw new Error('El trabajo no trae archivos.');

  const stateFile = path.join(job.dataDir ?? os.tmpdir(), 'update-state.json');
  const writeState = async (patch) => {
    let previous = {};
    try {
      previous = JSON.parse(await fsp.readFile(stateFile, 'utf8'));
    } catch {
      /* Primer intento. */
    }
    const merged = { ...previous, ...patch, updatedAt: new Date(now()).toISOString() };
    await fsp.mkdir(path.dirname(stateFile), { recursive: true }).catch(() => {});
    await fsp.writeFile(stateFile, JSON.stringify(merged, null, 2), 'utf8').catch(() => {});
  };

  const extractDir = await fsp.mkdtemp(path.join(job.workDir ?? os.tmpdir(), 'extract-'));
  try {
    const result = await run('tar', ['-xzf', archive, '-C', extractDir]);
    if (result.code !== 0) {
      throw new Error(`No pude extraer el paquete: ${result.stderr || result.code}`);
    }

    // Verificar TODO antes de tocar nada.
    for (const file of job.files) {
      const full = safeJoin(extractDir, file.path);
      let stats;
      try {
        stats = await fsp.stat(full);
      } catch {
        throw new Error(`Falta ${file.path} en el paquete.`);
      }
      if (!stats.isFile()) throw new Error(`${file.path} no es un archivo.`);
      const digest = await sha256File(full);
      if (digest !== String(file.sha256).toLowerCase()) {
        throw new Error(`La huella de ${file.path} no coincide.`);
      }
    }

    await writeState({
      status: 'applying',
      fromVersion,
      toVersion: expectedVersion,
      startedAt: new Date(now()).toISOString(),
    });

    // Parar el servidor anterior.
    await sleep(timings.killDelayMs);
    try {
      kill(Number(job.serverPid));
    } catch {
      /* Puede haber terminado solo. */
    }
    let stopped = false;
    const stopDeadline = Date.now() + timings.stopTimeoutMs;
    while (Date.now() < stopDeadline) {
      if ((await health(job.healthUrl)) === null) {
        stopped = true;
        break;
      }
      await sleep(400);
    }
    if (!stopped) throw new Error('El servidor anterior no se detuvo.');

    // Copia de seguridad de lo que se va a reemplazar.
    const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-');
    const backupDir = path.join(job.dataDir ?? os.tmpdir(), 'backups', `${fromVersion}-${stamp}`);
    const existed = new Set();
    for (const file of job.files) {
      const full = safeJoin(target, file.path);
      try {
        const stats = await fsp.stat(full);
        if (!stats.isFile()) continue;
        const copy = path.join(backupDir, file.path);
        await fsp.mkdir(path.dirname(copy), { recursive: true });
        await fsp.copyFile(full, copy);
        existed.add(file.path);
      } catch {
        /* Archivo nuevo: no hay nada que copiar. */
      }
    }

    // Copiar la versión nueva.
    for (const file of job.files) {
      const from = safeJoin(extractDir, file.path);
      const to = safeJoin(target, file.path);
      await fsp.mkdir(path.dirname(to), { recursive: true });
      await fsp.copyFile(from, to);
    }

    const startServer = () => {
      const env = { ...process.env };
      if (job.restartHost) env.HOST = job.restartHost;
      return launch(job.nodeExe || process.execPath, [path.join(target, 'src', 'server.mjs')], {
        cwd: target,
        env,
      });
    };

    // Arrancar y comprobar que responde la versión nueva.
    let running = startServer();
    let ok = false;
    const upDeadline = Date.now() + timings.startTimeoutMs;
    while (Date.now() < upDeadline) {
      await sleep(800);
      if ((await health(job.healthUrl)) === expectedVersion) {
        ok = true;
        break;
      }
    }

    if (!ok) {
      // Rollback: detener la versión nueva, restaurar la copia y volver a arrancar.
      try {
        if (running?.pid) kill(running.pid);
      } catch {
        /* Ya estaba caída. */
      }
      const downDeadline = Date.now() + timings.stopTimeoutMs;
      while (Date.now() < downDeadline && (await health(job.healthUrl)) !== null) {
        await sleep(400);
      }

      for (const file of job.files) {
        const dest = safeJoin(target, file.path);
        if (existed.has(file.path)) {
          await fsp.mkdir(path.dirname(dest), { recursive: true });
          await fsp.copyFile(path.join(backupDir, file.path), dest);
        } else {
          await fsp.rm(dest, { force: true }).catch(() => {});
        }
      }

      running = startServer();
      let recovered = false;
      const recoverDeadline = Date.now() + timings.startTimeoutMs;
      while (Date.now() < recoverDeadline) {
        await sleep(800);
        if ((await health(job.healthUrl)) === fromVersion) {
          recovered = true;
          break;
        }
      }

      await writeState({
        status: 'rolled_back',
        fromVersion,
        toVersion: expectedVersion,
        recovered,
        at: new Date(now()).toISOString(),
      });
      log(`rollback a ${fromVersion}: ${recovered ? 'ok' : 'sin respuesta'}`);
      return { ok: false, rolledBack: true, recovered, fromVersion, toVersion: expectedVersion };
    }

    await writeState({
      status: 'ok',
      fromVersion,
      toVersion: expectedVersion,
      appliedAt: new Date(now()).toISOString(),
      backup: backupDir,
    });
    await pruneBackups(path.join(job.dataDir ?? os.tmpdir(), 'backups'));
    log(`actualizado a ${expectedVersion}`);
    return { ok: true, version: expectedVersion, backup: backupDir };
  } catch (error) {
    // Si falló antes de tocar archivos, no hay nada que restaurar.
    await writeState({
      status: 'failed',
      fromVersion,
      toVersion: expectedVersion,
      error: String(error?.message ?? error),
      at: new Date(now()).toISOString(),
    }).catch(() => {});
    throw error;
  } finally {
    await removeDir(extractDir);
  }
}

/* ------------------------------- CLI -------------------------------- */

async function main() {
  const index = process.argv.indexOf('--job');
  const jobFile = index >= 0 ? process.argv[index + 1] : '';
  if (!jobFile) {
    console.error('Uso: node src/apply-update.mjs --job <archivo.json>');
    process.exit(2);
  }
  let job;
  try {
    job = JSON.parse(await fsp.readFile(jobFile, 'utf8'));
  } catch (error) {
    console.error(`No pude leer el trabajo: ${error.message}`);
    process.exit(2);
  }

  const logFile = path.join(job.dataDir ?? os.tmpdir(), 'logs', 'update.log');
  const log = (message) => {
    try {
      fs.mkdirSync(path.dirname(logFile), { recursive: true });
      fs.appendFileSync(logFile, `${new Date().toISOString()} ${message}\n`);
    } catch {
      /* El registro es opcional. */
    }
  };

  try {
    const result = await applyJob(job, { log: (message) => log(message) });
    log(JSON.stringify(result));
    await removeDir(job.workDir).catch(() => {});
    process.exit(result.ok ? 0 : 1);
  } catch (error) {
    log(`error: ${error?.message ?? error}`);
    await removeDir(job.workDir).catch(() => {});
    process.exit(1);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) main();
