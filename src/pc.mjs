/**
 * Centro de control del equipo: datos reales de Windows para el panel.
 * Solo lectura salvo abrir archivos y terminar procesos (acciones explícitas).
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { config } from './config.mjs';

const isWin = process.platform === 'win32';

/* --------------------------- PowerShell ---------------------------- */

function powershell(script, timeoutMs = 25_000) {
  const command = [
    "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8",
    "$OutputEncoding=[System.Text.Encoding]::UTF8",
    "$ErrorActionPreference='Stop'",
    script,
  ].join(';');
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 12 * 1024 * 1024, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error) {
          reject(new Error(String(stderr || error.message || '').trim().slice(0, 400) || 'PowerShell falló.'));
          return;
        }
        resolve(String(stdout ?? '').trim());
      },
    );
  });
}

async function psJson(script, timeoutMs) {
  const output = await powershell(script, timeoutMs);
  if (!output) return null;
  const clean = output.replace(/^\uFEFF/, '').trim();
  try {
    return JSON.parse(clean);
  } catch {
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start !== -1 && end > start) return JSON.parse(clean.slice(start, end + 1));
    throw new Error('No pude interpretar la respuesta del sistema.');
  }
}

const arr = (value) => (Array.isArray(value) ? value : value == null ? [] : [value]);
const num = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

function readText(file) {
  try { return fs.readFileSync(file, 'utf8').trim(); } catch { return ''; }
}

function runSimple(command, args = [], timeout = 8_000) {
  return new Promise((resolve) => {
    execFile(command, args, { timeout, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8' }, (error, stdout) => {
      resolve(error ? '' : String(stdout ?? '').trim());
    });
  });
}

/* ------------------------------ Caché ------------------------------ */

const cache = new Map();

async function memo(key, ttlMs, factory) {
  const hit = cache.get(key);
  const now = Date.now();
  if (hit && hit.pending) return hit.pending;
  if (hit && now - hit.at < ttlMs) return hit.value;
  const pending = factory()
    .then((value) => {
      cache.set(key, { at: Date.now(), value });
      return value;
    })
    .catch((error) => {
      cache.delete(key);
      throw error;
    });
  cache.set(key, { pending });
  return pending;
}

/* --------------------------- Componentes --------------------------- */

const COMPONENTS_SCRIPT = `
$os = Get-CimInstance Win32_OperatingSystem
$cs = Get-CimInstance Win32_ComputerSystem
$cpu = @(Get-CimInstance Win32_Processor)[0]
$gpus = @(Get-CimInstance Win32_VideoController | Select-Object Name, AdapterRAM, DriverVersion)
$mem = @(Get-CimInstance Win32_PhysicalMemory | Select-Object Manufacturer, PartNumber, Capacity, Speed, DeviceLocator, FormFactor)
$drives = @(Get-CimInstance Win32_DiskDrive | Select-Object Model, Size, MediaType, InterfaceType)
$volumes = @(Get-CimInstance Win32_LogicalDisk -Filter 'DriveType=3' | Select-Object DeviceID, VolumeName, Size, FreeSpace, FileSystem)
$board = @(Get-CimInstance Win32_BaseBoard)[0]
$bios = @(Get-CimInstance Win32_BIOS)[0]
$battery = @(Get-CimInstance Win32_Battery)[0]
$monitors = @(Get-CimInstance Win32_DesktopMonitor | Select-Object Name, ScreenWidth, ScreenHeight)
[pscustomobject]@{
  os = [pscustomobject]@{ caption = $os.Caption; version = $os.Version; build = $os.BuildNumber; arch = $os.OSArchitecture; install = $os.InstallDate; boot = $os.LastBootUpTime }
  computer = [pscustomobject]@{ name = $cs.Name; manufacturer = $cs.Manufacturer; model = $cs.Model; domain = $cs.Domain; user = $cs.UserName; ram = $cs.TotalPhysicalMemory }
  cpu = [pscustomobject]@{ name = $cpu.Name; cores = $cpu.NumberOfCores; threads = $cpu.NumberOfLogicalProcessors; maxClock = $cpu.MaxClockSpeed; socket = $cpu.SocketDesignation }
  gpus = $gpus
  ramModules = $mem
  disks = $drives
  volumes = $volumes
  board = [pscustomobject]@{ manufacturer = $board.Manufacturer; product = $board.Product }
  bios = [pscustomobject]@{ vendor = $bios.Manufacturer; version = $bios.SMBIOSBIOSVersion; date = $bios.ReleaseDate }
  battery = $battery
  monitors = $monitors
} | ConvertTo-Json -Depth 6 -Compress
`;

export async function components() {
  if (!isWin) {
    return memo('components', 30_000, async () => {
      const cpuList = os.cpus();
      const release = readText('/etc/os-release');
      const pretty = /^PRETTY_NAME="?([^"\n]+)"?/m.exec(release)?.[1] ?? 'Linux';
      const volumes = [];
      const df = await runSimple('df', ['-B1P']);
      for (const line of df.split('\n').slice(1)) {
        const match = /^(\S+)\s+(\d+)\s+(\d+)\s+(\d+)\s+\d+%\s+(.+)$/.exec(line.trim());
        if (!match) continue;
        const [, source, total, , free, mount] = match;
        if (/^(tmpfs|devtmpfs|squashfs|overlay|none)$/.test(source)) continue;
        if (mount.startsWith('/snap/') || mount.startsWith('/boot/efi')) continue;
        if (num(total) === 0) continue;
        volumes.push({
          id: mount,
          label: mount,
          total: num(total),
          free: num(free),
          filesystem: source,
        });
      }
      const disks = [];
      const lsblk = await runSimple('lsblk', ['-b', '-d', '-o', 'NAME,MODEL,SIZE,TYPE']);
      for (const line of lsblk.split('\n').slice(1)) {
        const parts = line.trim().split(/\s+/);
        if (parts.length < 4 || parts[parts.length - 1] !== 'disk') continue;
        const size = num(parts[parts.length - 2]);
        const name = parts[0];
        const model = parts.slice(1, -2).join(' ') || name;
        disks.push({ model, size, media: 'disco', interface: '' });
      }
      const gpus = [];
      const lspci = await runSimple('lspci', []);
      for (const line of lspci.split('\n')) {
        if (!/(VGA compatible controller|3D controller|Display controller)/i.test(line)) continue;
        const name = line.split(':').slice(2).join(':').trim();
        if (name) gpus.push({ name, memory: 0, driver: '' });
      }
      return {
        os: {
          caption: pretty,
          version: os.release(),
          build: '',
          arch: os.arch(),
          install: '',
          boot: new Date(Date.now() - os.uptime() * 1000).toISOString(),
        },
        computer: {
          name: os.hostname(),
          manufacturer: '',
          model: '',
          domain: '',
          user: os.userInfo().username,
          ram: os.totalmem(),
        },
        cpu: {
          name: cpuList[0]?.model ?? 'CPU',
          cores: cpuList.length,
          threads: cpuList.length,
          maxClock: cpuList[0]?.speed ?? 0,
          socket: '',
        },
        gpus,
        ramModules: [],
        disks,
        volumes,
        board: {},
        bios: {},
        battery: null,
        monitors: [],
      };
    });
  }
  return memo('components', 30_000, async () => {
    const raw = (await psJson(COMPONENTS_SCRIPT, 30_000)) ?? {};
    return {
      os: raw.os ?? {},
      computer: raw.computer ?? {},
      cpu: raw.cpu ?? {},
      gpus: arr(raw.gpus).map((gpu) => ({
        name: gpu.Name ?? 'GPU',
        memory: num(gpu.AdapterRAM),
        driver: gpu.DriverVersion ?? '',
      })),
      ramModules: arr(raw.ramModules).map((module) => ({
        manufacturer: module.Manufacturer ?? '',
        part: module.PartNumber ?? '',
        capacity: num(module.Capacity),
        speed: num(module.Speed),
        slot: module.DeviceLocator ?? '',
      })),
      disks: arr(raw.disks).map((disk) => ({
        model: disk.Model ?? '',
        size: num(disk.Size),
        media: disk.MediaType ?? '',
        interface: disk.InterfaceType ?? '',
      })),
      volumes: arr(raw.volumes).map((volume) => ({
        id: volume.DeviceID ?? '',
        label: volume.VolumeName ?? '',
        total: num(volume.Size),
        free: num(volume.FreeSpace),
        filesystem: volume.FileSystem ?? '',
      })),
      board: raw.board ?? {},
      bios: raw.bios ?? {},
      battery: raw.battery ?? null,
      monitors: arr(raw.monitors).map((monitor) => ({
        name: monitor.Name ?? 'Pantalla',
        width: num(monitor.ScreenWidth),
        height: num(monitor.ScreenHeight),
      })),
    };
  });
}

/* ---------------------------- Rendimiento -------------------------- */

function cpuSnapshot() {
  const cpus = os.cpus();
  let total = 0;
  let idle = 0;
  const cores = [];
  for (const cpu of cpus) {
    const times = cpu.times;
    const coreTotal = times.user + times.nice + times.sys + times.idle + times.irq;
    total += coreTotal;
    idle += times.idle;
    cores.push({ total: coreTotal, idle: times.idle });
  }
  return { total, idle, cores, count: cpus.length };
}

let lastCpuSample = null;

async function cpuUsage() {
  let previous = lastCpuSample;
  let current = cpuSnapshot();
  if (!previous) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    previous = current;
    current = cpuSnapshot();
  }
  lastCpuSample = current;

  const totalDelta = current.total - previous.total;
  const idleDelta = current.idle - previous.idle;
  const percent = totalDelta > 0 ? Math.max(0, Math.min(100, (1 - idleDelta / totalDelta) * 100)) : 0;

  const perCore = current.cores.map((core, index) => {
    const before = previous.cores[index];
    if (!before) return 0;
    const delta = core.total - before.total;
    const idle = core.idle - before.idle;
    return delta > 0 ? Math.max(0, Math.min(100, (1 - idle / delta) * 100)) : 0;
  });

  return { percent, perCore };
}

export async function performance() {
  const cpu = await cpuUsage();
  const total = os.totalmem();
  const free = os.freemem();
  const used = Math.max(0, total - free);
  return {
    cpu: {
      percent: Math.round(cpu.percent * 10) / 10,
      perCore: cpu.perCore.map((value) => Math.round(value * 10) / 10),
      model: os.cpus()[0]?.model ?? 'CPU',
      threads: os.cpus().length,
    },
    memory: {
      total,
      free,
      used,
      percent: total > 0 ? Math.round((used / total) * 1000) / 10 : 0,
    },
    uptimeSeconds: Math.round(os.uptime()),
    time: Date.now(),
  };
}

/* ---------------------------- Procesos ----------------------------- */

const PROCESS_SCRIPT = `
$list = Get-Process | Where-Object { $_.Id -gt 4 } | ForEach-Object {
  $cpuValue = $null
  try { $cpuValue = $_.CPU } catch { }
  $pathValue = ''
  try { $pathValue = $_.Path } catch { }
  [pscustomobject]@{ pid = $_.Id; name = $_.ProcessName; cpu = $cpuValue; mem = $_.WorkingSet64; path = $pathValue }
}
$list | ConvertTo-Json -Compress
`;

async function rawProcesses() {
  const rows = await psJson(PROCESS_SCRIPT, 30_000);
  return {
    at: Date.now(),
    rows: arr(rows).map((row) => ({
      pid: num(row.pid),
      name: String(row.name ?? 'proceso'),
      cpuSeconds: row.cpu == null ? null : num(row.cpu),
      memory: num(row.mem),
      path: String(row.path ?? ''),
    })),
  };
}

let processCalc = null;

export function processTotal() {
  return processCalc?.rows.length ?? 0;
}

export async function processes({ sort = 'cpu', limit = 40 } = {}) {
  if (!isWin) return [];
  const sample = await memo('processes', 1800, rawProcesses);
  const fetchedAt = sample.at;
  const cores = Math.max(1, os.cpus().length);

  let computed;
  if (processCalc && processCalc.fetchedAt === fetchedAt) {
    computed = processCalc.rows;
  } else {
    const previous = processCalc && fetchedAt - processCalc.fetchedAt < 30_000 ? processCalc : null;
    const deltaSeconds = previous ? (fetchedAt - previous.fetchedAt) / 1000 : 0;
    const previousByPid = new Map((previous?.rows ?? []).map((item) => [item.pid, item]));
    computed = sample.rows.map((row) => {
      let percent = 0;
      const before = previousByPid.get(row.pid);
      if (previous && deltaSeconds > 0.3 && row.cpuSeconds != null && before?.cpuSeconds != null) {
        percent = ((row.cpuSeconds - before.cpuSeconds) / deltaSeconds / cores) * 100;
      }
      return {
        pid: row.pid,
        name: row.name,
        memory: row.memory,
        path: row.path,
        cpuSeconds: row.cpuSeconds,
        percent: Math.max(0, Math.min(100, Math.round(percent * 10) / 10)),
      };
    });
    processCalc = { fetchedAt, rows: computed };
  }

  const key = sort === 'memory' ? 'memory' : 'percent';
  return [...computed]
    .sort((a, b) => b[key] - a[key] || b.memory - a.memory)
    .slice(0, Math.min(Math.max(Number(limit) || 40, 1), 120))
    .map(({ cpuSeconds, ...row }) => row);
}

/* ----------------------------- Archivos ---------------------------- */

function homePath() {
  return os.homedir();
}

function existingPath(candidate) {
  try {
    return fs.existsSync(candidate);
  } catch {
    return false;
  }
}

export function quickLocations() {
  const home = homePath();
  const candidates = [
    ['Inicio', home],
    ['Escritorio', path.join(home, 'Desktop')],
    ['Escritorio', path.join(home, 'OneDrive', 'Desktop')],
    ['Documentos', path.join(home, 'Documents')],
    ['Documentos', path.join(home, 'OneDrive', 'Documents')],
    ['Descargas', path.join(home, 'Downloads')],
    ['Imágenes', path.join(home, 'Pictures')],
    ['Vídeos', path.join(home, 'Videos')],
    ['Música', path.join(home, 'Music')],
    ['Carpeta de la IA', config.agentWorkdir],
  ];
  if (!isWin) candidates.push(['Sistema', '/']);
  const seen = new Set();
  const locations = [];
  for (const [label, full] of candidates) {
    if (!full || seen.has(full) || !existingPath(full)) continue;
    seen.add(full);
    locations.push({ label, path: full });
  }
  return locations;
}

export function drives() {
  if (!isWin) return [];
  const found = [];
  for (let code = 65; code <= 90; code += 1) {
    const letter = String.fromCharCode(code);
    const root = `${letter}:\\`;
    if (existingPath(root)) found.push({ label: `Unidad ${letter}:`, path: root });
  }
  return found;
}

export function roots() {
  const list = [...quickLocations(), ...drives()];
  const seen = new Set();
  return list.filter((item) => {
    const key = item.path.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function listFiles({ dir } = {}) {
  const target = path.resolve(String(dir || homePath()));
  let stats;
  try {
    stats = await fsp.stat(target);
  } catch {
    throw new Error('Esa carpeta no existe o no tengo permiso para verla.');
  }
  if (!stats.isDirectory()) throw new Error('Eso no es una carpeta.');

  let names;
  try {
    names = await fsp.readdir(target, { withFileTypes: true });
  } catch {
    throw new Error('El sistema no me deja leer esa carpeta.');
  }

  const limited = names.slice(0, 800);
  const entries = await Promise.all(
    limited.map(async (item) => {
      const full = path.join(target, item.name);
      let info = null;
      try {
        info = await fsp.stat(full);
      } catch {
        // Sin permisos: se muestra igualmente el nombre.
      }
      return {
        name: item.name,
        path: full,
        dir: item.isDirectory(),
        hidden: item.name.startsWith('.'),
        size: info && info.isFile() ? info.size : null,
        modified: info ? info.mtimeMs : null,
        extension: path.extname(item.name).toLowerCase(),
      };
    }),
  );

  entries.sort((a, b) => {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    return a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' });
  });

  return {
    path: target,
    parent: path.dirname(target) === target ? null : path.dirname(target),
    roots: roots(),
    total: names.length,
    truncated: names.length > limited.length,
    entries,
  };
}

const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.markdown', '.json', '.jsonc', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.css', '.scss', '.html', '.htm', '.xml', '.csv', '.tsv', '.log', '.ini', '.cfg', '.conf',
  '.env', '.bat', '.cmd', '.ps1', '.sh', '.yml', '.yaml', '.toml', '.py', '.java', '.c',
  '.cpp', '.h', '.hpp', '.cs', '.go', '.rs', '.sql', '.gitignore', '.gitattributes', '.editorconfig',
]);
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.svg']);
const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac']);
const VIDEO_EXTENSIONS = new Set(['.mp4', '.webm', '.mov', '.mkv', '.avi']);

const MIME_BY_EXT = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.bmp': 'image/bmp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.flac': 'audio/flac', '.aac': 'audio/aac',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mkv': 'video/x-matroska',
};

export async function previewFile({ file } = {}) {
  const target = path.resolve(String(file || ''));
  let stats;
  try {
    stats = await fsp.stat(target);
  } catch {
    throw new Error('Ese archivo ya no existe.');
  }
  if (!stats.isFile()) throw new Error('Eso no es un archivo.');

  const extension = path.extname(target).toLowerCase();
  const base = { name: path.basename(target), path: target, size: stats.size, modified: stats.mtimeMs, extension };

  if (stats.size > 26 * 1024 * 1024) {
    return { ...base, type: 'too-big', message: 'Es muy grande para verlo aquí. Ábrelo con su programa.' };
  }

  if (TEXT_EXTENSIONS.has(extension) || (!extension && stats.size < 128 * 1024)) {
    const buffer = await fsp.readFile(target);
    if (!buffer.includes(0)) {
      return { ...base, type: 'text', text: buffer.toString('utf8').slice(0, 400_000) };
    }
  }

  const mime = MIME_BY_EXT[extension];
  if (IMAGE_EXTENSIONS.has(extension) && mime) {
    const buffer = await fsp.readFile(target);
    return { ...base, type: 'image', mime, dataUrl: `data:${mime};base64,${buffer.toString('base64')}` };
  }
  if ((AUDIO_EXTENSIONS.has(extension) || VIDEO_EXTENSIONS.has(extension)) && mime) {
    const buffer = await fsp.readFile(target);
    return { ...base, type: 'media', mime, dataUrl: `data:${mime};base64,${buffer.toString('base64')}` };
  }
  if (extension === '.pdf') {
    return { ...base, type: 'pdf', message: 'Abre el PDF con su programa para verlo completo.' };
  }

  return { ...base, type: 'binary', message: 'Vista previa no disponible para este formato.' };
}

/* ----------------------------- Acciones ----------------------------- */

function launchDetached(command, args) {
  try {
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // Si el sistema no tiene el comando, la acción simplemente no abre nada.
  }
}

export async function openItem({ target, reveal = false } = {}) {
  const full = path.resolve(String(target || ''));
  let stats;
  try {
    stats = await fsp.stat(full);
  } catch {
    throw new Error('Ese elemento ya no existe.');
  }

  if (reveal) {
    if (isWin) {
      launchDetached('explorer.exe', [`/select,${full}`]);
    } else {
      launchDetached('xdg-open', [stats.isDirectory() ? full : path.dirname(full)]);
    }
    return { opened: 'reveal', path: full };
  }
  if (stats.isDirectory()) {
    launchDetached(isWin ? 'explorer.exe' : 'xdg-open', [full]);
    return { opened: 'folder', path: full };
  }
  if (isWin) launchDetached('cmd.exe', ['/c', 'start', '', full]);
  else launchDetached('xdg-open', [full]);
  return { opened: 'file', path: full };
}

const PROTECTED_PROCESSES = new Set([
  'system', 'idle', 'registry', 'memory compression', 'smss', 'csrss', 'wininit', 'services',
  'lsass', 'winlogon', 'svchost', 'dwm', 'fontdrvhost', 'explorer', 'spoolsv', 'sihost',
  'ctfmon', 'audiodg', 'msmpeng', 'securityhealthservice', 'taskhostw', 'runtimebroker',
]);

export async function killProcess({ pid } = {}) {
  const target = Number(pid);
  if (!Number.isInteger(target) || target <= 4) throw new Error('Ese proceso está protegido.');
  if (target === process.pid) throw new Error('No puedo cerrar el servidor de la IA desde aquí.');
  if (!isWin) throw new Error('Solo disponible en Windows.');

  let name = '';
  try {
    name = (await powershell(`(Get-Process -Id ${target} -ErrorAction Stop).ProcessName`, 10_000)).trim().toLowerCase();
  } catch {
    throw new Error('Ese proceso ya no existe.');
  }
  if (PROTECTED_PROCESSES.has(name)) throw new Error(`«${name}» es un proceso del sistema y está protegido.`);

  const output = await new Promise((resolve, reject) => {
    execFile('taskkill.exe', ['/PID', String(target), '/F'], { windowsHide: true, timeout: 15_000 }, (error, stdout, stderr) => {
      if (error) reject(new Error(String(stderr || stdout || error.message).trim() || 'No pude cerrar el proceso.'));
      else resolve(String(stdout ?? '').trim());
    });
  });

  processCalc = null;
  cache.delete('processes');
  return { pid: target, name, output };
}

export async function lockPc() {
  if (!isWin) throw new Error('Solo disponible en Windows.');
  spawn('rundll32.exe', ['user32.dll,LockWorkStation'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return { locked: true };
}

/* ------------------------------- Red ------------------------------- */

const NETWORK_SCRIPT = `
$adapters = @(Get-CimInstance Win32_NetworkAdapterConfiguration -Filter 'IPEnabled=True' | ForEach-Object {
  [pscustomobject]@{
    name = $_.Description
    mac = $_.MACAddress
    ips = @($_.IPAddress)
    gateways = @($_.DefaultIPGateway)
    dns = @($_.DNSServerSearchOrder)
    dhcp = [bool]$_.DHCPEnabled
  }
})
$profiles = @()
try { $profiles = @(Get-NetConnectionProfile | Select-Object Name, InterfaceAlias, NetworkCategory) } catch { }
[pscustomobject]@{ adapters = $adapters; profiles = $profiles } | ConvertTo-Json -Depth 5 -Compress
`;

export async function networkInfo() {
  if (!isWin) return { adapters: [], profiles: [] };
  return memo('network', 15_000, async () => {
    const raw = (await psJson(NETWORK_SCRIPT, 20_000)) ?? {};
    return {
      adapters: arr(raw.adapters).map((adapter) => ({
        name: adapter.name ?? 'Adaptador',
        mac: adapter.mac ?? '',
        ips: arr(adapter.ips).filter(Boolean),
        gateways: arr(adapter.gateways).filter(Boolean),
        dns: arr(adapter.dns).filter(Boolean),
        dhcp: Boolean(adapter.dhcp),
      })),
      profiles: arr(raw.profiles).map((profile) => ({
        name: profile.Name ?? '',
        interface: profile.InterfaceAlias ?? '',
        category: profile.NetworkCategory ?? '',
      })),
    };
  });
}

/* ----------------------------- Resumen ----------------------------- */

export async function overview() {
  const [comp, perf] = await Promise.all([components().catch(() => null), performance().catch(() => null)]);
  const total = os.totalmem();
  const free = os.freemem();
  const volumes = comp?.volumes ?? [];
  return {
    user: os.userInfo().username,
    host: os.hostname(),
    platform: `${os.platform()} ${os.release()}`,
    uptimeSeconds: Math.round(os.uptime()),
    serverUptimeSeconds: Math.round(process.uptime()),
    time: Date.now(),
    cpu: {
      model: comp?.cpu?.name?.trim() || os.cpus()[0]?.model || 'CPU',
      cores: num(comp?.cpu?.cores) || os.cpus().length,
      threads: num(comp?.cpu?.threads) || os.cpus().length,
      percent: perf?.cpu?.percent ?? 0,
    },
    memory: {
      total,
      free,
      used: total - free,
      percent: total > 0 ? Math.round(((total - free) / total) * 1000) / 10 : 0,
    },
    os: {
      caption: comp?.os?.caption ?? os.version(),
      version: comp?.os?.version ?? '',
      build: comp?.os?.build ?? '',
      arch: comp?.os?.arch ?? os.arch(),
    },
    computer: comp?.computer ?? {},
    gpus: comp?.gpus ?? [],
    volumes,
    battery: comp?.battery ?? null,
    locations: quickLocations(),
    drives: drives(),
  };
}
