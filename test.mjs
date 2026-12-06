/**
 * Test de humo completo. Uso:  npm test
 * Necesita el servidor levantado (npm start) o lo arranca él mismo.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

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

  if (!(await serverIsUp())) {
    console.log('· El servidor no está levantado, iniciándolo temporalmente…\n');
    serverProcess = spawn(process.execPath, ['src/server.mjs'], {
      cwd: rootDir,
      env: { ...process.env, ...env },
      stdio: 'ignore',
    });
    for (let i = 0; i < 40; i += 1) {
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

  // 8. Validaciones
  const invalid = await json('/v1/chat', { method: 'POST', body: { messages: [] } });
  ok('Rechaza messages vacío (400)', invalid.status === 400, `→ ${invalid.status}`);
  const badModel = await json('/v1/chat', {
    method: 'POST',
    body: { model: '../etc/passwd', messages: [{ role: 'user', content: 'hola' }] },
  });
  ok('Rechaza model malicioso (400)', badModel.status === 400, `→ ${badModel.status}`);

  // 9. Health
  const health = await json('/health');
  ok('Health responde ok', health.status === 200 && health.data.status === 'ok');

  console.log(`\n\x1b[1mResultado:\x1b[0m \x1b[32m${passed} correctos\x1b[0m, ${failed ? `\x1b[31m${failed} fallidos\x1b[0m` : '0 fallidos'}\n`);

  serverProcess?.kill();
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error('\nError inesperado:', error);
  serverProcess?.kill();
  process.exit(1);
});
