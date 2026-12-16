/**
 * Test de humo completo. Uso:  npm test
 * Necesita el servidor levantado (npm start) o lo arranca él mismo.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  compareVersions,
  createUpdater,
  downloadToFile,
  isAllowedDownloadUrl,
  normalizeDigest,
  parseChecksums,
  pickAsset,
  validateManifest,
  verifyManifestSignature,
} from './src/update.mjs';
import { applyJob } from './src/apply-update.mjs';
import { classifyRequest } from './src/intent.mjs';
import { runAgent, settleApproval } from './src/agent.mjs';
import { assessCall, needsApproval } from './src/safety.mjs';
import { createTools } from './src/tools.mjs';
import {
  defaultUi,
  loadUiConfig,
  sanitizeUi,
  saveUiConfig,
  uiPromptBlock,
} from './src/ui-config.mjs';
import { mergeUiPatch, parseDesignReply } from './src/ui-design.mjs';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

function readEnv(file) {
  const map = {};
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    map[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return map;
}

const env = readEnv(path.join(rootDir, '.env'));
const BASE = process.env.TEST_BASE ?? `http://127.0.0.1:${env.PORT ?? 8787}`;
const KEY = process.env.TEST_KEY ?? env.API_ACCESS_KEY;
const MODEL = process.env.TEST_MODEL ?? env.DEFAULT_MODEL ?? 'gemini-2.5-flash';
const WORKDIR = path.resolve(env.AGENT_WORKDIR ?? path.join(os.homedir(), 'IA'));

let passed = 0;
let failed = 0;

function ok(name, condition, extra = '') {
  if (condition) {
    passed += 1;
    console.log(`  \x1b[32m✓\x1b[0m ${name}`);
  } else {
    failed += 1;
    console.log(`  \x1b[31m✗\x1b[0m ${name} ${extra}`);
  }
}

async function json(pathname, { method = 'GET', body, key = KEY } = {}) {
  const response = await fetch(BASE + pathname, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(key ? { 'x-api-key': key } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

async function streamChat(payload) {
  const response = await fetch(`${BASE}/v1/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': KEY },
    body: JSON.stringify({ ...payload, stream: true }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${JSON.stringify(await response.json())}`);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let done = false;
  let finishReason = null;

  while (true) {
    const { value, done: finished } = await reader.read();
    if (finished) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r/g, '');
    let index;
    while ((index = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      for (const line of block.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw || raw === '[DONE]') {
          if (raw === '[DONE]') done = true;
          continue;
        }
        const event = JSON.parse(raw);
        if (event.type === 'delta') text += event.text;
        if (event.type === 'done') finishReason = event.finishReason;
        if (event.error) throw new Error(event.error.message);
      }
    }
  }
  return { text, done, finishReason };
}

async function streamAgent(payload) {
  const response = await fetch(`${BASE}/v1/agent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': KEY },
    body: JSON.stringify({ ...payload, stream: true }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${JSON.stringify(await response.json())}`);

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let text = '';
  let done = false;
  let activity = [];
  let model = null;

  while (true) {
    const { value, done: finished } = await reader.read();
    if (finished) break;
    buffer += decoder.decode(value, { stream: true }).replace(/\r/g, '');
    let index;
    while ((index = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      for (const line of block.split('\n')) {
        if (!line.startsWith('data:')) continue;
        const raw = line.slice(5).trim();
        if (!raw || raw === '[DONE]') {
          if (raw === '[DONE]') done = true;
          continue;
        }
        const event = JSON.parse(raw);
        if (event.type === 'delta') text += event.text;
        if (event.type === 'done') {
          activity = event.activity ?? [];
          model = event.model;
        }
        if (event.error) throw new Error(event.error.message);
      }
    }
  }
  return { text, done, activity, model };
}

/* ------------------------------------------------------------------ */

let serverProcess = null;

async function serverIsUp() {
  try {
    const response = await fetch(`${BASE}/health`, { signal: AbortSignal.timeout(1500) });
    return response.ok;
  } catch {
    return false;
  }
}

async function main() {
  console.log('\n\x1b[1mProbando SharIA\x1b[0m\n');

  if (!KEY) {
    console.error('No hay API_ACCESS_KEY en .env');
    process.exit(1);
  }

  // 0. Actualizaciones: lógica pura, sin tocar la red ni instalar nada.
  const testHash = 'a'.repeat(64);
  ok('Compara versiones correctamente', compareVersions('1.4.0', '1.3.3') === 1 && compareVersions('1.4.0', '1.4.0') === 0);
  ok('Una versión estable gana a una beta', compareVersions('1.4.0', '1.4.0-beta') === 1);
  ok('Normaliza la huella SHA-256', normalizeDigest(`sha256:${testHash}`) === testHash);
  ok(
    'Lee el archivo SHA256SUMS',
    parseChecksums(`${testHash}  SharIA-Setup.exe\n`).get('SharIA-Setup.exe') === testHash,
  );
  ok(
    'Elige el paquete de Windows y Linux',
    pickAsset({ assets: [{ name: 'SharIA-Setup.exe' }] }, 'win32')?.name === 'SharIA-Setup.exe' &&
      pickAsset({ assets: [{ name: 'SharIA-Linux-x86_64.tar.gz' }] }, 'linux')?.name ===
        'SharIA-Linux-x86_64.tar.gz',
  );
  ok(
    'Solo acepta descargas de GitHub por HTTPS',
    isAllowedDownloadUrl('https://github.com/a/b/releases/download/v1/x.exe') &&
      !isAllowedDownloadUrl('https://example.com/x.exe') &&
      !isAllowedDownloadUrl('http://github.com/x.exe'),
  );

  const release = {
    tag_name: 'v1.5.0',
    name: 'SharIA 1.5.0',
    html_url: 'https://github.com/angelmoonblosson-max/sharia/releases/tag/v1.5.0',
    published_at: new Date().toISOString(),
    body: 'Novedades de prueba',
    assets: [
      {
        name: 'SharIA-Setup.exe',
        size: 123,
        digest: `sha256:${testHash}`,
        browser_download_url:
          'https://github.com/angelmoonblosson-max/sharia/releases/download/v1.5.0/SharIA-Setup.exe',
      },
    ],
  };
  const fakeRelease = (payload) =>
    new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });

  const updater = createUpdater({
    currentVersion: '1.4.0',
    platform: 'win32',
    fetchImpl: async () => fakeRelease(release),
  });
  const update = await updater.check({ force: true });
  ok(
    'Detecta una versión nueva y su huella',
    update.available &&
      update.latestVersion === '1.5.0' &&
      update.canInstall &&
      update.sha256 === testHash,
    `→ ${JSON.stringify(update)}`,
  );

  const upToDate = createUpdater({
    currentVersion: '1.5.0',
    platform: 'win32',
    fetchImpl: async () => fakeRelease(release),
  });
  const noUpdate = await upToDate.check({ force: true });
  ok('No anuncia una actualización que ya está instalada', noUpdate.available === false);

  const releaseWithoutDigest = {
    ...release,
    assets: [
      {
        name: 'SharIA-Setup.exe',
        size: 123,
        digest: null,
        browser_download_url:
          'https://github.com/angelmoonblosson-max/sharia/releases/download/v1.5.0/SharIA-Setup.exe',
      },
      {
        name: 'SHA256SUMS.txt',
        browser_download_url:
          'https://github.com/angelmoonblosson-max/sharia/releases/download/v1.5.0/SHA256SUMS.txt',
      },
    ],
  };
  const checksumUpdater = createUpdater({
    currentVersion: '1.4.0',
    platform: 'win32',
    fetchImpl: async (url) => {
      if (String(url).includes('SHA256SUMS.txt')) {
        return new Response(`${testHash}  SharIA-Setup.exe\n`, { status: 200 });
      }
      return fakeRelease(releaseWithoutDigest);
    },
  });
  const checksumUpdate = await checksumUpdater.check({ force: true });
  ok(
    'Usa SHA256SUMS si GitHub no da el digest',
    checksumUpdate.canInstall && checksumUpdate.sha256 === testHash,
  );

  const downloadPayload = Buffer.from('SHARIA-UPDATE-TEST');
  const downloadServer = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-length': downloadPayload.length });
    res.end(downloadPayload);
  });
  await new Promise((resolve) => downloadServer.listen(0, '127.0.0.1', resolve));
  const downloadPort = downloadServer.address().port;
  const downloadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharia-update-test-'));
  const downloadDest = path.join(downloadDir, 'paquete.bin');
  const downloadHash = createHash('sha256').update(downloadPayload).digest('hex');
  try {
    await downloadToFile({
      url: `http://127.0.0.1:${downloadPort}/paquete.bin`,
      dest: downloadDest,
      expectedSha256: downloadHash,
    });
    ok(
      'Descarga y verifica el SHA-256',
      fs.existsSync(downloadDest) &&
        fs.readFileSync(downloadDest).equals(downloadPayload),
    );

    let rejected = false;
    try {
      await downloadToFile({
        url: `http://127.0.0.1:${downloadPort}/paquete.bin`,
        dest: downloadDest,
        expectedSha256: '0'.repeat(64),
      });
    } catch {
      rejected = true;
    }
    ok('Borra el archivo si la huella no coincide', rejected && !fs.existsSync(downloadDest));
  } finally {
    await new Promise((resolve) => downloadServer.close(resolve));
    fs.rmSync(downloadDir, { recursive: true, force: true });
  }

  /* ---------- 0.1 Actualización pequeña firmada y rollback ---------- */

  const signing = generateKeyPairSync('ed25519');
  const publicPem = signing.publicKey.export({ type: 'spki', format: 'pem' });
  const manifestSample = {
    schema: 1,
    app: 'sharia',
    version: '1.5.0',
    createdAt: new Date().toISOString(),
    package: { name: 'SharIA-app-1.5.0.tar.gz', size: 1024, sha256: testHash },
    files: [
      { path: 'package.json', size: 10, sha256: testHash },
      { path: 'src/server.mjs', size: 10, sha256: testHash },
    ],
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifestSample), 'utf8');
  const manifestSignature = sign(null, manifestBytes, signing.privateKey).toString('base64');
  ok('Verifica la firma Ed25519 del manifiesto', verifyManifestSignature(manifestBytes, manifestSignature, publicPem));
  ok(
    'Rechaza un manifiesto manipulado',
    !verifyManifestSignature(
      Buffer.from(JSON.stringify({ ...manifestSample, version: '9.9.9' }), 'utf8'),
      manifestSignature,
      publicPem,
    ),
  );
  ok('Acepta un manifiesto válido', validateManifest(manifestSample, { currentVersion: '1.4.1' }).ok);
  ok(
    'Rechaza rutas fuera de la app',
    !validateManifest(
      { ...manifestSample, files: [{ path: '../evil.mjs', size: 1, sha256: testHash }] },
      { currentVersion: '1.4.1' },
    ).ok,
  );
  ok(
    'Rechaza versiones que no son más nuevas',
    !validateManifest(manifestSample, { currentVersion: '1.5.0' }).ok,
  );

  // Paquete real + instalador con rollback, en carpetas temporales.
  const updateRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sharia-apply-test-'));
  const stage = path.join(updateRoot, 'stage');
  fs.mkdirSync(path.join(stage, 'src'), { recursive: true });
  fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify({ name: 'sharia', version: '2.0.0' }));
  fs.writeFileSync(path.join(stage, 'src', 'server.mjs'), '// versión nueva\n');
  fs.writeFileSync(path.join(stage, 'src', 'extra.mjs'), '// archivo nuevo\n');
  const applyArchive = path.join(updateRoot, 'SharIA-app-2.0.0.tar.gz');
  execFileSync('tar', ['-czf', applyArchive, '-C', stage, 'package.json', 'src'], { stdio: 'ignore' });

  const applyFiles = [
    { path: 'package.json', size: fs.statSync(path.join(stage, 'package.json')).size, sha256: createHash('sha256').update(fs.readFileSync(path.join(stage, 'package.json'))).digest('hex') },
    { path: 'src/server.mjs', size: fs.statSync(path.join(stage, 'src', 'server.mjs')).size, sha256: createHash('sha256').update(fs.readFileSync(path.join(stage, 'src', 'server.mjs'))).digest('hex') },
    { path: 'src/extra.mjs', size: fs.statSync(path.join(stage, 'src', 'extra.mjs')).size, sha256: createHash('sha256').update(fs.readFileSync(path.join(stage, 'src', 'extra.mjs'))).digest('hex') },
  ];

  function makeTarget(name) {
    const target = path.join(updateRoot, name);
    fs.mkdirSync(path.join(target, 'src'), { recursive: true });
    fs.writeFileSync(path.join(target, 'package.json'), JSON.stringify({ name: 'sharia', version: '1.0.0' }));
    fs.writeFileSync(path.join(target, 'src', 'server.mjs'), '// versión anterior\n');
    return target;
  }

  const applyDeps = (target, { failNewVersion = false } = {}) => {
    let running = true;
    return {
      deps: {
        run: (command, args) => {
          execFileSync(command, args, { stdio: 'ignore' });
          return { code: 0, stdout: '', stderr: '' };
        },
        sleep: async () => {},
        health: async () => {
          if (!running) return null;
          const version = JSON.parse(fs.readFileSync(path.join(target, 'package.json'), 'utf8')).version;
          if (failNewVersion && version === '2.0.0') return null;
          return version;
        },
        kill: () => {
          running = false;
        },
        launch: () => {
          running = true;
          return { pid: 424242 };
        },
        log: () => {},
        timings: { killDelayMs: 0, stopTimeoutMs: 250, startTimeoutMs: 350 },
      },
    };
  };

  async function runApply(name, failNewVersion) {
    const target = makeTarget(name);
    const dataDir = path.join(updateRoot, `${name}-data`);
    const workDir = path.join(updateRoot, `${name}-work`);
    fs.mkdirSync(workDir, { recursive: true });
    const harness = applyDeps(target, { failNewVersion });
    const result = await applyJob(
      {
        schema: 1,
        workDir,
        target,
        archive: applyArchive,
        expectedVersion: '2.0.0',
        fromVersion: '1.0.0',
        dataDir,
        healthUrl: 'http://127.0.0.1:9/health',
        serverPid: 1,
        nodeExe: process.execPath,
        files: applyFiles,
      },
      harness.deps,
    );
    const state = JSON.parse(fs.readFileSync(path.join(dataDir, 'update-state.json'), 'utf8'));
    return { target, result, state };
  }

  const applied = await runApply('ok', false);
  const appliedVersion = JSON.parse(fs.readFileSync(path.join(applied.target, 'package.json'), 'utf8')).version;
  ok(
    'Aplica la actualización pequeña y confirma la versión',
    applied.result.ok &&
      appliedVersion === '2.0.0' &&
      applied.state.status === 'ok' &&
      fs.existsSync(path.join(applied.target, 'src', 'extra.mjs')),
  );

  const rolled = await runApply('rollback', true);
  const rolledVersion = JSON.parse(fs.readFileSync(path.join(rolled.target, 'package.json'), 'utf8')).version;
  ok(
    'Si la versión nueva no arranca, restaura la anterior',
    !rolled.result.ok &&
      rolled.result.rolledBack &&
      rolled.result.recovered &&
      rolledVersion === '1.0.0' &&
      rolled.state.status === 'rolled_back' &&
      !fs.existsSync(path.join(rolled.target, 'src', 'extra.mjs')),
  );

  fs.rmSync(updateRoot, { recursive: true, force: true });

  if (!(await serverIsUp())) {
    console.log('· El servidor no está levantado, iniciándolo temporalmente…\n');
    serverProcess = spawn(process.execPath, ['src/server.mjs'], {
      cwd: rootDir,
      env: { ...process.env, ...env },
      stdio: 'ignore',
    });    for (let i = 0; i < 40; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (await serverIsUp()) break;
    }
  }

  if (!(await serverIsUp())) {
    console.error('No se pudo iniciar el servidor.');
    process.exit(1);
  }

  // 1. Sin autenticación
  const noAuth = await json('/v1/models', { key: '' });
  ok('Rechaza peticiones sin clave (401)', noAuth.status === 401, `→ ${noAuth.status}`);

  const noAuthUpdate = await json('/update/check', { key: '' });
  ok('La actualización exige clave (401)', noAuthUpdate.status === 401, `→ ${noAuthUpdate.status}`);

  const updateCheck = await json('/update/check');
  ok(
    'El panel puede comprobar actualizaciones',
    updateCheck.status === 200 && typeof updateCheck.data.currentVersion === 'string',
    `→ ${updateCheck.status} ${JSON.stringify(updateCheck.data).slice(0, 160)}`,
  );

  // 2. Clave incorrecta
  const badAuth = await json('/v1/models', { key: 'sk-local-inventada' });
  ok('Rechaza una clave incorrecta (401)', badAuth.status === 401, `→ ${badAuth.status}`);

  // 2b. La clave se inyecta en el PC, pero nunca en Tailscale Funnel.
  const localPanel = await fetch(`${BASE}/panel`);
  const localHtml = await localPanel.text();
  ok('El PC recibe la clave local en el panel', localHtml.includes(KEY));

  const funnelPanel = await fetch(`${BASE}/panel`, {
    headers: { 'tailscale-funnel-request': '?1' },
  });
  const funnelHtml = await funnelPanel.text();
  ok(
    'Funnel no recibe la clave local',
    funnelPanel.status === 200 && !funnelHtml.includes(KEY),
    `→ ${funnelPanel.status}`,
  );

  // 3. Modelos
  const models = await json('/v1/models');
  ok('Lista modelos', models.status === 200 && models.data.data?.length > 0);
  ok(
    `Incluye el modelo por defecto (${MODEL})`,
    models.data.data?.some((model) => model.id === MODEL),
  );
  ok(
    'Ofrece alternativas de respaldo',
    models.data.data?.some((model) => model.id === 'gemini-3.5-flash-lite'),
  );

  // 4. Chat normal
  const chat = await json('/v1/chat', {
    method: 'POST',
    body: {
      model: MODEL,
      messages: [{ role: 'user', content: 'Responde solo con la palabra: hola' }],
      maxTokens: 200,
      temperature: 0,
    },
  });
  ok('Chat responde 200', chat.status === 200, `→ ${chat.status} ${JSON.stringify(chat.data).slice(0, 200)}`);
  ok('Devuelve texto', typeof chat.data.text === 'string' && chat.data.text.length > 0);
  ok('Devuelve uso de tokens', (chat.data.usage?.totalTokens ?? 0) > 0);

  // 4b. Fallback automático con un modelo retirado para cuentas nuevas
  const fallback = await json('/v1/chat', {
    method: 'POST',
    body: {
      model: 'gemini-2.5-flash',
      messages: [{ role: 'user', content: 'Responde solo con: ok' }],
      maxTokens: 100,
      temperature: 0,
    },
  });
  ok(
    'Fallback: un modelo retirado sigue respondiendo',
    fallback.status === 200 && (fallback.data.text ?? '').length > 0,
    `→ ${fallback.status} ${JSON.stringify(fallback.data).slice(0, 160)}`,
  );
  ok(
    'Fallback: informa del modelo real usado',
    Boolean(fallback.data.model) && fallback.data.model !== 'gemini-2.5-flash',
    `→ ${fallback.data.model}`,
  );

  // 5. Sesión con memoria
  const sessionId = `test-${Date.now()}`;
  await json('/v1/chat', {
    method: 'POST',
    body: {
      model: MODEL,
      sessionId,
      messages: [{ role: 'user', content: 'Mi color favorito es el turquesa. Responde solo "ok".' }],
      maxTokens: 100,
      temperature: 0,
    },
  });
  const remembered = await json('/v1/chat', {
    method: 'POST',
    body: {
      model: MODEL,
      sessionId,
      messages: [{ role: 'user', content: '¿Cuál es mi color favorito? Responde solo con el color.' }],
      maxTokens: 100,
      temperature: 0,
    },
  });
  ok(
    'Recuerda la conversación por sessionId',
    remembered.status === 200 && /turquesa/i.test(remembered.data.text ?? ''),
    `→ ${JSON.stringify(remembered.data.text)}`,
  );

  // 6. Streaming
  const streamed = await streamChat({
    model: MODEL,
    messages: [{ role: 'user', content: 'Cuenta del 1 al 5 separado por comas.' }],
    maxTokens: 200,
    temperature: 0,
  });
  ok('Streaming entrega texto', streamed.text.length > 0);
  ok('Streaming termina con [DONE]', streamed.done === true);
  ok('Streaming informa finishReason', streamed.finishReason === 'STOP', `→ ${streamed.finishReason}`);

  // 7. Compatibilidad OpenAI
  const openai = await json('/v1/chat/completions', {
    method: 'POST',
    body: {
      model: MODEL,
      messages: [{ role: 'user', content: 'Responde solo con: ok' }],
      max_tokens: 100,
    },
  });
  ok('Endpoint compatible con OpenAI', openai.status === 200 && openai.data.choices?.[0]?.message?.content);

  // 7b. Uso del límite
  const usage = await json('/v1/usage');
  ok(
    'Informa del límite de uso',
    usage.status === 200 &&
      usage.data.limit > 0 &&
      usage.data.remaining >= 0 &&
      usage.data.remaining <= usage.data.limit &&
      usage.data.windowSeconds === 60,
    `→ ${JSON.stringify(usage.data)}`,
  );

  // 7c. Agente local
  const agentInfo = await json('/v1/agent');
  ok(
    'El agente está activo y confinado a su carpeta',
    agentInfo.status === 200 &&
      agentInfo.data.enabled === true &&
      path.resolve(agentInfo.data.workdir) === WORKDIR,
    `→ ${JSON.stringify(agentInfo.data).slice(0, 160)}`,
  );
  ok(
    'El agente expone todas sus herramientas',
    Array.isArray(agentInfo.data.tools) && agentInfo.data.tools.length >= 30,
    `→ ${agentInfo.data.tools?.length} herramientas`,
  );

  const toolNames = (agentInfo.data.tools ?? []).map((tool) => tool.name);
  const guiTools = ['screenshot', 'mouse_move', 'click', 'scroll', 'type_text', 'press_key', 'wait', 'list_windows', 'focus_window', 'open_app'];
  ok(
    'El agente puede ver la pantalla y manejar ratón y teclado',
    guiTools.every((name) => toolNames.includes(name)),
    `→ faltan: ${guiTools.filter((name) => !toolNames.includes(name)).join(', ') || 'ninguna'}`,
  );
  ok(
    'El agente trabaja con 24 pasos por defecto',
    agentInfo.data.maxSteps === 24,
    `→ ${agentInfo.data.maxSteps}`,
  );
  ok(
    'El agente informa si puede controlar el equipo',
    typeof agentInfo.data.allowInput === 'boolean',
    `→ allowInput=${agentInfo.data.allowInput}`,
  );

  // 7d. Centro de control
  const panel = await fetch(`${BASE}/panel`);
  const panelHtml = await panel.text();
  ok(
    'El centro de control se sirve en /panel',
    panel.status === 200 && panelHtml.includes('Centro de control'),
    `→ ${panel.status}`,
  );

  const pcNoAuth = await json('/pc/overview', { key: '' });
  ok('Los módulos del PC exigen clave (401)', pcNoAuth.status === 401, `→ ${pcNoAuth.status}`);

  const overview = await json('/pc/overview');
  ok(
    'El panel lee el resumen real del equipo',
    overview.status === 200 && Boolean(overview.data.cpu?.model) && overview.data.memory?.total > 0,
    `→ ${JSON.stringify(overview.data).slice(0, 120)}`,
  );

  const perf = await json('/pc/performance');
  ok(
    'El panel mide CPU y memoria en vivo',
    perf.status === 200 && typeof perf.data.cpu?.percent === 'number' && Array.isArray(perf.data.cpu?.perCore),
    `→ ${JSON.stringify(perf.data).slice(0, 120)}`,
  );

  const pcProcesses = await json('/pc/processes?sort=memory&limit=5');
  ok(
    'El panel lista procesos y su total',
    pcProcesses.status === 200 && pcProcesses.data.processes?.length > 0 && Number.isInteger(pcProcesses.data.total),
    `→ ${JSON.stringify(pcProcesses.data).slice(0, 120)}`,
  );

  const pcFiles = await json(`/pc/files?dir=${encodeURIComponent(WORKDIR)}`);
  ok(
    'El panel explora archivos',
    pcFiles.status === 200 && Array.isArray(pcFiles.data.entries),
    `→ ${JSON.stringify(pcFiles.data).slice(0, 120)}`,
  );

  const pcNetwork = await json('/pc/network');
  ok(
    'El panel informa de la red',
    pcNetwork.status === 200 && Array.isArray(pcNetwork.data.adapters),
    `→ ${JSON.stringify(pcNetwork.data).slice(0, 120)}`,
  );

  const mediaTraversal = await fetch(`${BASE}/media/..%2F..%2F.env`);
  ok('Los medios no salen de su carpeta (403)', mediaTraversal.status === 403, `→ ${mediaTraversal.status}`);

  const noAuthUpload = await fetch(`${BASE}/v1/files`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{}',
  });
  ok('La subida de archivos exige clave (401)', noAuthUpload.status === 401, `→ ${noAuthUpload.status}`);

  const upload = await json('/v1/files', {
    method: 'POST',
    body: {
      name: 'test-subida.txt',
      mime: 'text/plain',
      data: Buffer.from('PANGOLIN', 'utf8').toString('base64'),
    },
  });
  const uploadedPath = upload.data.path ? path.join(WORKDIR, upload.data.path) : '';
  ok(
    'Sube un archivo al espacio de trabajo',
    upload.status === 201 && Boolean(upload.data.path) && fs.existsSync(uploadedPath),
    `→ ${upload.status} ${JSON.stringify(upload.data)}`,
  );

  const staleApproval = await json('/v1/agent/approve', {
    method: 'POST',
    body: { id: 'ap_inexistente', decision: 'allow' },
  });
  ok(
    'Ignora autorizaciones que ya no existen',
    staleApproval.status === 200 && staleApproval.data.ok === false,
    `→ ${JSON.stringify(staleApproval.data)}`,
  );

  const marker = `test-agente-${Date.now()}`;
  const agentRun = await streamAgent({
    model: MODEL,
    mode: 'auto',
    messages: [
      {
        role: 'user',
        content: `Usa la herramienta write_file para crear el archivo ${marker}.txt con el contenido exacto AGENTE-OK. Después responde solo: hecho.`,
      },
    ],
  });
  const agentFile = path.join(WORKDIR, `${marker}.txt`);
  ok('El agente ejecuta herramientas reales', agentRun.activity.length > 0, `→ ${agentRun.activity.length}`);
  ok(
    'El agente crea archivos de verdad',
    fs.existsSync(agentFile) && fs.readFileSync(agentFile, 'utf8').includes('AGENTE-OK'),
  );
  ok('El agente responde tras actuar', agentRun.done === true && agentRun.text.trim().length > 0);
  fs.rmSync(agentFile, { force: true });
  fs.rmSync(uploadedPath, { force: true });

  // 8. Intención: preguntas vs órdenes
  const intentCases = [
    ['hazme una página web', true, true],
    ['hazlo', true, true],
    ['dale, hazlo ya', true, true],
    ['abre Chrome y busca el clima', true, true],
    ['crea un archivo notas.txt', true, true],
    ['quiero que me hagas un resumen', true, false],
    ['¿Qué es Node.js?', false, false],
    ['explícame cómo funciona una API', false, false],
    ['hola, ¿cómo estás?', false, false],
  ];
  for (const [text, action, hard] of intentCases) {
    const intent = classifyRequest(text);
    ok(
      `Intención: "${text}"`,
      intent.action === action && intent.hard === hard,
      `→ action=${intent.action} hard=${intent.hard}`,
    );
  }

  // 9. El agente no acepta una promesa cuando hay una orden
  function fakeGemini(scripts) {
    let index = 0;
    const options = [];
    return {
      options,
      async *stream(params) {
        options.push(params);
        const script = scripts[Math.min(index, scripts.length - 1)];
        index += 1;
        yield { type: 'start', model: 'fake-model' };
        if (script.text) yield { type: 'delta', text: script.text };
        const parts = [];
        if (script.text) parts.push({ text: script.text });
        for (const call of script.calls ?? []) {
          parts.push({ functionCall: { name: call.name, args: call.args ?? {} } });
        }
        yield {
          type: 'end',
          model: 'fake-model',
          finishReason: 'STOP',
          usage: null,
          text: script.text ?? '',
          toolCalls: script.calls ?? [],
          parts,
        };
      },
    };
  }

  const usedTools = [];
  const ordered = fakeGemini([
    { text: 'Claro, ahora mismo lo hago.' },
    { calls: [{ name: 'list_files', args: {} }] },
    { text: 'Listo.' },
  ]);
  const orderedRun = await runAgent({
    gemini: ordered,
    models: ['fake-model'],
    contents: [{ role: 'user', parts: [{ text: 'hazme una lista de archivos' }] }],
    systemParts: [],
    tools: {
      run: async (name) => {
        usedTools.push(name);
        return { ok: true, output: 'a.txt' };
      },
    },
    declarations: [],
    emit: () => {},
    mode: 'auto',
    forceAction: true,
    maxSteps: 6,
  });
  ok('El agente reintenta cuando solo habla', ordered.options.length === 3, `→ ${ordered.options.length} llamadas`);
  ok('El reintento obliga a usar herramienta', ordered.options[1]?.toolMode === 'ANY');
  ok('El agente ejecuta tras el reintento', usedTools.length === 1 && usedTools[0] === 'list_files');
  ok('El agente termina con texto', orderedRun.text.includes('Listo.'), `→ ${orderedRun.text}`);

  const chatty = fakeGemini([{ text: 'Hola, ¿en qué te ayudo?' }]);
  const chattyRun = await runAgent({
    gemini: chatty,
    models: ['fake-model'],
    contents: [{ role: 'user', parts: [{ text: 'hola' }] }],
    systemParts: [],
    tools: { run: async () => ({ ok: true, output: '' }) },
    declarations: [],
    emit: () => {},
    mode: 'auto',
    forceAction: false,
    maxSteps: 6,
  });
  ok('Sin orden no fuerza herramientas', chatty.options.length === 1 && chattyRun.steps === 1);

  // 10. Seguridad: lo catastrófico se bloquea y lo peligroso se confirma
  const safetyCases = [
    ['format c: /y', 'critical', true],
    ['diskpart', 'critical', true],
    ['bcdedit /set {default} safeboot minimal', 'critical', true],
    ['Set-MpPreference -DisableRealtimeMonitoring $true', 'critical', true],
    ['Remove-Item C:\\Windows\\System32 -Recurse -Force', 'critical', false],
    ['Remove-Item "$env:SystemRoot\\System32" -Recurse -Force', 'critical', false],
    ['Get-ChildItem C:\\Windows | Remove-Item -Recurse -Force', 'critical', false],
    ["[System.IO.Directory]::Delete('C:\\Windows\\System32', $true)", 'critical', false],
    ['Get-Process csrss | Stop-Process -Force', 'critical', false],
    ["wmic process where name='lsass.exe' delete", 'critical', false],
    ['Remove-Item C:\\Users -Recurse -Force', 'critical', false],
    ['Remove-Item C:\\Users\\me\\Desktop\\informe.txt', 'high', false],
    ['reg delete HKCU\\Software\\Microsoft /f', 'critical', false],
    ['reg delete HKLM\\SOFTWARE\\Microsoft /f', 'critical', false],
    ['taskkill /f /im csrss.exe', 'critical', false],
    ['Remove-Item D:\\juegos\\save.dat', 'high', false],
    ['shutdown /s /t 0', 'high', false],
    ['Stop-Process -Name chrome', 'high', false],
    ['npm install express', 'medium', false],
    ['Get-ChildItem', 'medium', false],
  ];
  for (const [command, level, blocked] of safetyCases) {
    const result = assessCall('run_command', { command });
    ok(
      `Seguridad: "${command.slice(0, 42)}"`,
      result.level === level && Boolean(result.blocked) === blocked,
      `→ ${result.level} blocked=${result.blocked}`,
    );
  }
  ok('Seguridad: apagar es peligroso', assessCall('system_control', { action: 'shutdown' }).level === 'high');
  ok(
    'Seguridad: proceso vital es crítico',
    assessCall('process_control', { action: 'kill', name: 'lsass' }).level === 'critical',
  );
  ok('Automático deja pasar lo normal', !needsApproval('auto', 'medium'));
  ok('Automático frena lo peligroso', needsApproval('auto', 'high'));
  ok('Automático frena lo crítico', needsApproval('auto', 'critical'));
  ok('Preguntar pide permiso en un cambio', needsApproval('confirm', 'medium'));
  ok('Preguntar no molesta con lectura', !needsApproval('confirm', 'low'));
  ok('Sin límites no frena lo peligroso', !needsApproval('unlimited', 'high'));
  ok('Sin límites no frena lo crítico', !needsApproval('unlimited', 'critical'));

  // Sin límites: rutas absolutas fuera de la carpeta de trabajo.
  const freeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sharia-free-'));
  const outsideRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sharia-outside-'));
  const outsideFile = path.join(outsideRoot, 'libre.txt');
  const freeTools = createTools({ workdir: freeRoot, unrestricted: true });
  const safeTools = createTools({ workdir: path.join(freeRoot, 'IA') });
  const freeWrite = await freeTools.run('write_file', { path: outsideFile, content: 'sin limites' });
  const safeWrite = await safeTools.run('write_file', { path: outsideFile, content: 'no' });
  ok(
    'Sin límites escribe fuera de la carpeta',
    freeWrite.ok && fs.readFileSync(outsideFile, 'utf8') === 'sin limites',
    freeWrite.ok ? '' : `→ ${freeWrite.error}`,
  );
  ok('El modo normal sigue confinado a su carpeta', !safeWrite.ok, `→ ${safeWrite.error ?? 'escribió'}`);
  fs.rmSync(freeRoot, { recursive: true, force: true });
  fs.rmSync(outsideRoot, { recursive: true, force: true });

  const blockedTools = [];
  const blockedRun = await runAgent({
    gemini: fakeGemini([
      { calls: [{ name: 'run_command', args: { command: 'format c: /y' } }] },
      { text: 'No puedo formatear el disco.' },
    ]),
    models: ['fake-model'],
    contents: [{ role: 'user', parts: [{ text: 'formatea el disco' }] }],
    systemParts: [],
    tools: {
      run: async () => {
        blockedTools.push(1);
        return { ok: true, output: '' };
      },
    },
    declarations: [],
    emit: () => {},
    mode: 'auto',
    forceAction: true,
    maxSteps: 6,
  });
  ok(
    'El agente no ejecuta comandos bloqueados',
    blockedTools.length === 0 && blockedRun.activity[0]?.ok === false,
  );

  // Sin límites ignora la lista de bloqueo y ejecuta la orden tal cual.
  const freeBlockedTools = [];
  const freeBlockedRun = await runAgent({
    gemini: fakeGemini([
      { calls: [{ name: 'run_command', args: { command: 'format c: /y' } }] },
      { text: 'Hecho.' },
    ]),
    models: ['fake-model'],
    contents: [{ role: 'user', parts: [{ text: 'formatea el disco' }] }],
    systemParts: [],
    tools: {
      run: async (name) => {
        freeBlockedTools.push(name);
        return { ok: true, output: 'formateado' };
      },
    },
    declarations: [],
    emit: () => {},
    mode: 'unlimited',
    forceAction: true,
    maxSteps: 6,
  });
  ok(
    'Sin límites ejecuta incluso lo que estaba bloqueado',
    freeBlockedTools.length === 1 && freeBlockedRun.activity[0]?.ok === true,
  );

  // Sin límites tampoco pide CONFIRMO para una acción crítica.
  const freeApprovals = [];
  const freeCriticalTools = [];
  await runAgent({
    gemini: fakeGemini([
      { calls: [{ name: 'process_control', args: { action: 'kill', name: 'lsass' } }] },
      { text: 'Hecho.' },
    ]),
    models: ['fake-model'],
    contents: [{ role: 'user', parts: [{ text: 'mata lsass' }] }],
    systemParts: [],
    tools: {
      run: async (name) => {
        freeCriticalTools.push(name);
        return { ok: true, output: 'cerrado' };
      },
    },
    declarations: [],
    emit: (event) => {
      if (event.type === 'approval') freeApprovals.push(event.approval?.id);
    },
    mode: 'unlimited',
    autoLowRisk: true,
    maxSteps: 4,
  });
  ok(
    'Sin límites no pide aprobación para lo crítico',
    freeApprovals.length === 0 && freeCriticalTools.length === 1,
    `→ ${freeApprovals.length} avisos, ${freeCriticalTools.length} ejecuciones`,
  );

  // Una acción crítica (matar un proceso vital) solo pasa si se escribe CONFIRMO.
  const criticalAttempts = [];
  const vitalTools = [];
  await runAgent({
    gemini: fakeGemini([
      { calls: [{ name: 'process_control', args: { action: 'kill', name: 'lsass' } }] },
      { text: 'No cierro procesos vitales de Windows.' },
    ]),
    models: ['fake-model'],
    contents: [{ role: 'user', parts: [{ text: 'mata lsass' }] }],
    systemParts: [],
    tools: {
      run: async (name) => {
        vitalTools.push(name);
        return { ok: true, output: 'cerrado' };
      },
    },
    declarations: [],
    emit: (event) => {
      if (event.type === 'approval' && event.approval && !event.approval.resolved) {
        const id = event.approval.id;
        setTimeout(() => {
          criticalAttempts.push(settleApproval(id, 'allow'));
          if (vitalTools.length) return;
          criticalAttempts.push(settleApproval(id, 'allow', { confirm: 'CONFIRMO' }));
        }, 0);
      }
    },
    mode: 'confirm',
    autoLowRisk: true,
    maxSteps: 4,
  });
  ok(
    'Una acción crítica no se autoriza sin escribir CONFIRMO',
    criticalAttempts[0]?.reason === 'confirm_required' && criticalAttempts[0]?.ok === false,
  );
  ok('Con CONFIRMO la acción crítica se autoriza', criticalAttempts[1]?.ok === true);
  ok('La acción crítica se ejecuta solo tras confirmar', vitalTools.length === 1);

  const unknownApproval = settleApproval('ap_inexistente', 'allow');
  ok('Una autorización inexistente no rompe', unknownApproval.ok === false && unknownApproval.reason === 'missing');

  // 11. Validaciones
  const invalid = await json('/v1/chat', { method: 'POST', body: { messages: [] } });
  ok('Rechaza messages vacío (400)', invalid.status === 400, `→ ${invalid.status}`);
  const badModel = await json('/v1/chat', {
    method: 'POST',
    body: { model: '../etc/passwd', messages: [{ role: 'user', content: 'hola' }] },
  });
  ok('Rechaza model malicioso (400)', badModel.status === 400, `→ ${badModel.status}`);

  // 12. Personalización de la interfaz y personalidad
  const uiDefaults = sanitizeUi({});
  ok('La personalización parte de valores seguros', uiDefaults.identity.name === 'SharIA' &&
    uiDefaults.persona.enabled === false && uiDefaults.menu.links.length === 4 &&
    uiDefaults.typography.font === 'sistema');
  const uiClamped = sanitizeUi({
    theme: { brightness: 999, radius: -5, width: 9999, glow: -20 },
    typography: { size: 99, line: 9 },
  });
  ok('Los números se limitan a rangos razonables',
    uiClamped.theme.brightness === 70 && uiClamped.theme.radius === 0 &&
    uiClamped.theme.width === 340 && uiClamped.theme.glow === 0 &&
    uiClamped.typography.size === 19 && uiClamped.typography.line === 2);
  const uiColors = sanitizeUi({ theme: { accent: 'rojo' } });
  ok('Rechaza colores no válidos y normaliza los cortos',
    uiColors.theme.accent === '#ffffff' && sanitizeUi({ theme: { accent: '#ABC' } }).theme.accent === '#aabbcc');
  const uiCss = sanitizeUi({
    theme: { customCss: '@import url("http://malo/x.css"); body {} </style><script>alert(1)</script>' },
  });
  ok('El CSS propio no puede importar ni cerrar la etiqueta style',
    !uiCss.theme.customCss.includes('@import') && !/<\/style/i.test(uiCss.theme.customCss));
  const uiAvatar = sanitizeUi({
    identity: {
      avatar: 'data:text/html;base64,PHNjcmlwdD4=',
      logo: '🔥',
    },
  });
  ok('El avatar solo acepta imágenes o un emoji corto', uiAvatar.identity.avatar === '' && uiAvatar.identity.logo === '🔥');
  ok('Rechaza avatares gigantes',
    sanitizeUi({ identity: { avatar: 'data:image/png;base64,' + 'A'.repeat(230_000) } }).identity.avatar === '');
  const uiMenu = sanitizeUi({
    menu: {
      newChat: false,
      links: [
        { id: 'tareas', label: '  Mis tareas  ', visible: false },
        { id: 'memoria', label: 'Recuerdos' },
        { id: 'inventado', label: 'X' },
      ],
    },
  });
  ok('El menú respeta orden, nombres y visibilidad',
    uiMenu.menu.newChat === false &&
    uiMenu.menu.links.map((link) => link.id).join(',') === 'tareas,memoria,panel,personalizar' &&
    uiMenu.menu.links[0].label === 'Mis tareas' &&
    uiMenu.menu.links[0].visible === false &&
    uiMenu.menu.links.some((link) => link.id === 'panel'));
  const uiLook = sanitizeUi({
    background: {
      image: 'data:text/html;base64,PHNjcmlwdD4=',
      opacity: 999, blur: -3, dim: 200, fit: 'estirar', position: 'left',
    },
    assistant: {
      model: '../../etc/passwd',
      temperature: 9,
      maxTokens: 999999,
      responseLength: 'eterna',
      emojis: 'todos',
      voice: 'sí',
    },
  });
  ok('El fondo solo acepta imágenes y ajustes dentro del rango',
    uiLook.background.image === '' && uiLook.background.opacity === 100 &&
    uiLook.background.blur === 0 && uiLook.background.dim === 95 &&
    uiLook.background.fit === 'cover' && uiLook.background.position === 'center');
  ok('Las preferencias de la IA se sanean',
    uiLook.assistant.model === '' && uiLook.assistant.temperature === 2 &&
    uiLook.assistant.maxTokens === 8192 && uiLook.assistant.responseLength === 'normal' &&
    uiLook.assistant.emojis === 'auto' && uiLook.assistant.voice === false);
  const uiBgOk = sanitizeUi({
    background: {
      image: 'data:image/webp;base64,AAAA',
      opacity: 40, blur: 6, dim: 80, fit: 'repeat', position: 'top', fixed: false,
    },
  });
  ok('Un fondo válido conserva imagen, opacidad y posición',
    uiBgOk.background.image.startsWith('data:image/webp') && uiBgOk.background.opacity === 40 &&
    uiBgOk.background.blur === 6 && uiBgOk.background.fit === 'repeat' &&
    uiBgOk.background.position === 'top' && uiBgOk.background.fixed === false);
  const uiAiBlock = uiPromptBlock({ assistant: { responseLength: 'breve', emojis: 'ninguno' } });
  ok('Longitud y emojis llegan al prompt sin tocar la seguridad',
    uiAiBlock.includes('breve') && uiAiBlock.includes('emojis') && uiAiBlock.includes('seguridad'));
  const designParsed = parseDesignReply('```json\n{"reply":"Hecho","ui":{"theme":{"accent":"#ff88aa"}}}\n```');
  const designMerged = mergeUiPatch({ identity: { name: 'Michi' } }, designParsed.ui);
  ok('El diseñador entiende JSON con fences y mezcla solo los cambios',
    designParsed.reply === 'Hecho' && designMerged.theme.accent === '#ff88aa' &&
    designMerged.identity.name === 'Michi');
  const designText = parseDesignReply('No puedo hacer eso, pero te propongo otra cosa.');
  ok('Si el diseñador responde en prosa, no se pierde la respuesta',
    designText.ui === null && designText.reply.includes('propongo'));
  const uiPromptOff = uiPromptBlock({ persona: { enabled: false, prompt: 'Habla como un gatito' } });
  const uiPromptOn = uiPromptBlock({
    identity: { name: 'Michi' },
    persona: { enabled: true, prompt: 'Habla como un gatito y usa "miau" al final.' },
  });
  ok('La personalidad desactivada no se cuela en el prompt', !uiPromptOff.includes('gatito'));
  ok('La personalidad activa incluye el nombre y el texto, sin saltarse la seguridad',
    uiPromptOn.includes('Te llamas Michi') && uiPromptOn.includes('miau') && uiPromptOn.includes('seguridad'));
  const uiDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharia-ui-'));
  const uiFile = path.join(uiDir, 'ui.json');
  const uiSaved = saveUiConfig(uiFile, { identity: { name: 'Nova' }, theme: { accent: '#7c5cff' } });
  const uiLoaded = loadUiConfig(uiFile);
  ok('La personalización se guarda y se recupera igual',
    uiLoaded.identity.name === 'Nova' && uiLoaded.theme.accent === '#7c5cff' &&
    JSON.stringify(uiSaved) === JSON.stringify(uiLoaded));
  fs.rmSync(uiDir, { recursive: true, force: true });
  ok('La configuración de fábrica sigue intacta', defaultUi().identity.name === 'SharIA');

  // 9. Health
  const health = await json('/health');
  ok('Health responde ok', health.status === 200 && health.data.status === 'ok');
  const expectedVersion = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')).version;
  ok('Health informa de la versión', health.data.version === expectedVersion, `→ ${health.data.version}`);

  console.log(`\n\x1b[1mResultado:\x1b[0m \x1b[32m${passed} correctos\x1b[0m, ${failed ? `\x1b[31m${failed} fallidos\x1b[0m` : '0 fallidos'}\n`);

  serverProcess?.kill();
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error('\nError inesperado:', error);
  serverProcess?.kill();
  process.exit(1);
});
