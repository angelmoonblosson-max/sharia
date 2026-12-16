import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { config, ensureEnvFile } from './config.mjs';
import { ApiError, GeminiClient } from './gemini.mjs';
import { OpenAiCompatClient } from './providers/openai-compat.mjs';
import { ProviderRouter } from './providers/router.mjs';
import { SessionStore } from './sessions.mjs';
import { createTools, TOOL_DECLARATIONS } from './tools.mjs';
import {
  buildAgentSystem,
  pendingApprovalCount,
  runAgent,
  settleApproval,
} from './agent.mjs';
import { classifyRequest, isDataQuery, isSimplePrompt } from './intent.mjs';
import * as pc from './pc.mjs';
import { createUpdater, UpdateError } from './update.mjs';
import { createUsageTracker } from './usage.mjs';
import { openApiDocument } from './openapi.mjs';
import { MemoryStore, createMemoryHandlers } from './memory.mjs';
import { JobStore, createJobHandlers } from './jobs.mjs';
import { loadUiConfig, saveUiConfig, sanitizeUi, uiPromptBlock, uiByteSize } from './ui-config.mjs';
import { designSystemPrompt, mergeUiPatch, parseDesignReply } from './ui-design.mjs';

/* ------------------------------------------------------------------ */
/*  Arranque y estado                                                  */
/* ------------------------------------------------------------------ */

ensureEnvFile();

/**
 * Restos de la versión con móvil. Una actualización pequeña solo escribe los
 * archivos nuevos, así que al arrancar se borran los que ya no existen.
 */
for (const legacy of [
  'public/movil.html',
  'public/vendor/qrcode.js',
  'public/apple-touch-icon.png',
  'scripts/mobile-on.bat',
  'assets/phone.webp',
  'assets/apple-touch-icon.png',
]) {
  try {
    fs.unlinkSync(path.join(config.rootDir, legacy));
  } catch {
    // Sin el archivo o sin permisos: no es grave, el servidor ya no lo usa.
  }
}
try {
  // Solo si quedó vacía; nunca se borra nada más de vendor.
  fs.rmdirSync(path.join(config.rootDir, 'public', 'vendor'));
} catch { /* sigue habiendo archivos o no existe */ }

if (!config.accessKey) {
  console.error('\n[ERROR] Falta API_ACCESS_KEY en el archivo .env\n');
  process.exit(1);
}

const usageTracker = createUsageTracker({
  file: path.join(config.dataDir, 'usage.json'),
  inputPricePerM: config.priceInputPerM,
  outputPricePerM: config.priceOutputPerM,
  dailyTokenLimit: config.dailyTokenLimit,
});

const recordUsage = (event) => usageTracker.record(event);

/* ------------------------------------------------------------------ */
/*  Proveedores de IA: principal y alternativas                        */
/* ------------------------------------------------------------------ */

function makeOpenAiProvider({ name, label, apiKey, baseUrl, models }) {
  return {
    name,
    label,
    models: [...new Set(models.filter(Boolean))],
    client: new OpenAiCompatClient({
      apiKey,
      baseUrl,
      label,
      timeoutMs: config.requestTimeoutMs,
      onUsage: recordUsage,
      streamUsage: config.openaiStreamUsage || /api\.openai\.com/i.test(baseUrl),
    }),
  };
}

async function ollamaAvailable() {
  if (!config.ollamaEnabled) return false;
  if (config.aiProvider === 'ollama') return true;
  try {
    const base = config.ollamaBaseUrl.replace(/\/v1\/?$/, '');
    const response = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(900) });
    return response.ok;
  } catch {
    return false;
  }
}

async function buildProviders() {
  const list = [];
  const wantsGemini = config.aiProvider === 'gemini' || config.aiProvider === 'auto';
  const wantsOpenAi = config.aiProvider === 'openai' || config.aiProvider === 'auto';
  const wantsGroq = config.aiProvider === 'groq' || config.aiProvider === 'auto';
  const wantsOllama = config.aiProvider === 'ollama' || config.aiProvider === 'auto';

  if (wantsGemini && config.geminiApiKey) {
    list.push({
      name: 'gemini',
      label: 'Gemini',
      models: [...new Set([config.defaultModel, ...config.fallbackModels])],
      client: new GeminiClient({
        apiKey: config.geminiApiKey,
        baseUrl: config.geminiBaseUrl,
        timeoutMs: config.requestTimeoutMs,
        onUsage: recordUsage,
      }),
    });
  }

  if (wantsOpenAi && (config.aiProvider === 'openai' || config.openaiApiKey)) {
    list.push(
      makeOpenAiProvider({
        name: 'openai',
        label: 'OpenAI',
        apiKey: config.openaiApiKey,
        baseUrl: config.openaiBaseUrl,
        models: [config.openaiModel, ...config.openaiFallbackModels],
      }),
    );
  }

  if (wantsGroq && config.groqApiKey) {
    list.push(
      makeOpenAiProvider({
        name: 'groq',
        label: 'Groq',
        apiKey: config.groqApiKey,
        baseUrl: config.groqBaseUrl,
        models: [config.groqModel],
      }),
    );
  }

  if (wantsOllama && (await ollamaAvailable())) {
    list.push(
      makeOpenAiProvider({
        name: 'ollama',
        label: 'Ollama',
        apiKey: '',
        baseUrl: config.ollamaBaseUrl,
        models: [config.ollamaModel],
      }),
    );
  }

  return list;
}

const ai = new ProviderRouter({ providers: await buildProviders(), onUsage: recordUsage });
if (ai.providers.length === 0) {
  console.error(
    '\n[ERROR] No hay ningún proveedor de IA configurado.\n' +
      'Añade GEMINI_API_KEY o OPENAI_API_KEY en .env, o ten Ollama encendido.\n',
  );
  process.exit(1);
}

// Modelo y modelo rápido reales del proveedor principal.
const defaultModel = ai.defaultModel || config.defaultModel;
const fastModel = ai.primary?.name === 'gemini' ? config.fastModel : '';

const sessions = new SessionStore({
  ttlMs: config.sessionTtlMs,
  maxSessions: config.maxSessions,
});

/** Herramientas locales (solo si el agente está activado). */
const memoryStore = new MemoryStore({ file: path.join(config.dataDir, 'memory.json') });
const jobHandlers = {};

/** Personalización de la interfaz, guardada en este PC. */
const uiPath = path.join(config.dataDir, 'ui.json');
let uiConfig = loadUiConfig(uiPath);

const jobStore = new JobStore({
  file: path.join(config.dataDir, 'jobs.json'),
  run: runScheduledJob,
  log: (message) => log(message),
});
Object.assign(jobHandlers, createJobHandlers(jobStore));

const agentTools = config.agentEnabled
  ? createTools({
      workdir: config.agentWorkdir,
      allowShell: config.agentAllowShell,
      allowInput: config.agentAllowInput,
      apiKey: config.geminiApiKey,
      baseUrl: config.geminiBaseUrl,
      extraHandlers: { ...createMemoryHandlers(memoryStore), ...jobHandlers },
    })
  : null;

/** Juego de herramientas sin carpeta restringida para el modo Sin límites. */
const unlimitedTools = config.agentEnabled
  ? createTools({
      workdir: config.agentWorkdir,
      allowShell: config.agentAllowShell,
      allowInput: config.agentAllowInput,
      apiKey: config.geminiApiKey,
      baseUrl: config.geminiBaseUrl,
      extraHandlers: { ...createMemoryHandlers(memoryStore), ...jobHandlers },
      unrestricted: true,
    })
  : null;

/**
 * Registro de auditoría del modo Sin límites. Cada herramienta que se ejecuta
 * sin restricciones deja una línea JSON en el disco, aunque la app se cierre.
 */
const unlimitedAuditPath = path.join(config.dataDir, 'audit-unlimited.log');

function auditArgs(args) {
  const out = {};
  if (!args || typeof args !== 'object') return out;
  for (const [key, value] of Object.entries(args)) {
    if (typeof value === 'string') out[key] = value.length > 240 ? `${value.slice(0, 240)}…` : value;
    else if (typeof value === 'number' || typeof value === 'boolean' || value === null) out[key] = value;
    else if (Array.isArray(value)) out[key] = `[${value.length} elementos]`;
    else out[key] = '[objeto]';
  }
  return out;
}

function recordUnlimitedAudit(name, args, result, ms) {
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const line = JSON.stringify({
      t: new Date().toISOString(),
      tool: String(name ?? 'desconocida'),
      args: auditArgs(args),
      ok: result?.ok !== false,
      ms: Number(ms) || 0,
    });
    fs.appendFileSync(unlimitedAuditPath, `${line}\n`, 'utf8');
  } catch (error) {
    log(`No pude guardar la auditoría de Sin límites: ${error.message}`);
  }
}

if (unlimitedTools) {
  const runUnlimited = unlimitedTools.run.bind(unlimitedTools);
  unlimitedTools.run = async (name, args = {}) => {
    const started = Date.now();
    const result = await runUnlimited(name, args);
    recordUnlimitedAudit(name, args, result, Date.now() - started);
    return result;
  };
}

jobStore.start();

const indexPath = path.join(config.rootDir, 'public', 'index.html');
const panelPath = path.join(config.rootDir, 'public', 'panel.html');
const redPath = path.join(config.rootDir, 'public', 'red.html');
const manifestPath = path.join(config.rootDir, 'public', 'manifest.webmanifest');
const packagePath = path.join(config.rootDir, 'SharIA.zip');
const setupPath = path.join(config.rootDir, 'SharIA-Setup.exe');

let appVersion = '';
try {
  appVersion = JSON.parse(fs.readFileSync(path.join(config.rootDir, 'package.json'), 'utf8')).version ?? '';
} catch { }

const updater = config.updateEnabled
  ? createUpdater({
      currentVersion: appVersion,
      repo: config.updateRepo,
      channel: config.updateChannel,
      rootDir: config.rootDir,
      dataDir: config.dataDir,
      port: config.port,
      host: config.host,
    })
  : null;

/** Dirección IPv4 de la red local, para abrir SharIA desde otro ordenador. */
function lanAddress() {
  const candidates = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    if (/virtual|vethernet|vmware|vbox|loopback|bluetooth|docker|wsl/i.test(name)) continue;
    for (const address of addresses ?? []) {
      if (address.family !== 'IPv4' || address.internal) continue;
      if (/^169\.254\./.test(address.address)) continue;
      let score = 3;
      if (/^192\.168\./.test(address.address)) score = 0;
      else if (/^10\./.test(address.address)) score = 1;
      else if (/^172\.(1[6-9]|2\d|3[01])\./.test(address.address)) score = 2;
      const nice = /wi-?fi|wlan|ethernet|red inal/i.test(name) ? 0 : 1;
      candidates.push({ score, nice, address: address.address });
    }
  }
  candidates.sort((a, b) => a.score - b.score || a.nice - b.nice);
  return candidates[0]?.address ?? '127.0.0.1';
}

function serveFile(res, file, type, cache = 'public, max-age=86400') {
  if (!fs.existsSync(file)) throw new ApiError(404, 'Archivo no disponible.', 'not_found');
  const body = fs.readFileSync(file);
  res.writeHead(200, {
    'content-type': type,
    'content-length': body.length,
    'cache-control': cache,
  });
  res.end(body);
}

const rateBuckets = new Map();
const startedAt = Date.now();

const logsDir = path.join(config.dataDir, 'logs');
const logFile = path.join(logsDir, 'sharia.log');
try {
  fs.mkdirSync(logsDir, { recursive: true });
} catch {
  /* Sin permisos: se registra solo en la consola. */
}

/* ------------------------------------------------------------------ */
/*  Utilidades HTTP                                                    */
/* ------------------------------------------------------------------ */

function rotateLog() {
  try {
    const stats = fs.statSync(logFile);
    if (stats.size > 2 * 1024 * 1024) {
      fs.renameSync(logFile, path.join(logsDir, 'sharia.log.1'));
    }
  } catch {
    /* El archivo aún no existe. */
  }
}

function log(message) {
  const time = new Date().toLocaleTimeString('es-ES', { hour12: false });
  console.log(`[${time}] ${message}`);
  try {
    rotateLog();
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${message}\n`);
  } catch {
    /* El registro en archivo es opcional. */
  }
}

function readLogTail(maxLines = 200) {
  try {
    const lines = fs.readFileSync(logFile, 'utf8').split(/\r?\n/);
    return lines.slice(-maxLines).join('\n');
  } catch {
    return '';
  }
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  if (!origin) return {};
  if (config.corsOrigin === '*') return { 'access-control-allow-origin': '*' };
  const allowed = config.corsOrigin.split(',').map((value) => value.trim());
  if (allowed.includes(origin)) {
    return { 'access-control-allow-origin': origin, vary: 'Origin' };
  }
  return {};
}

function sendJson(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function sendError(res, req, error) {
  const apiError =
    error instanceof ApiError
      ? error
      : new ApiError(500, 'Error interno del servidor.', 'internal_error');

  if (res.headersSent) {
    res.end();
    return;
  }

  const payload = {
    error: {
      type: apiError.type,
      message: apiError.message,
      ...(apiError.extra ? { details: apiError.extra } : {}),
    },
  };

  sendJson(res, apiError.status, payload, {
    ...corsHeaders(req),
    ...(apiError.status === 429 ? { 'retry-after': '60' } : {}),
  });
}

async function readJson(req, maxBytes = config.maxBodyBytes) {
  const type = String(req.headers['content-type'] ?? '');
  if (type && !type.toLowerCase().includes('application/json')) {
    throw new ApiError(415, 'El Content-Type debe ser application/json.', 'unsupported_media_type');
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new ApiError(413, `El cuerpo supera el límite de ${maxBytes} bytes.`, 'payload_too_large');
    }
    chunks.push(chunk);
  }

  if (!size) throw new ApiError(400, 'El cuerpo de la petición está vacío.', 'invalid_request');

  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiError(400, 'JSON inválido.', 'invalid_json');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new ApiError(400, 'El JSON debe ser un objeto.', 'invalid_request');
  }
  return data;
}

function sseSend(res, payload, event) {
  if (event) res.write(`event: ${event}\n`);
  const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
  res.write(`data: ${data}\n\n`);
}

function startSse(res, req) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
    ...corsHeaders(req),
  });
  res.flushHeaders?.();
}

/* ------------------------------------------------------------------ */
/*  Seguridad: autenticación y límite de peticiones                    */
/* ------------------------------------------------------------------ */

function sha256(value) {
  return createHash('sha256').update(String(value)).digest();
}

function safeEqual(a, b) {
  return timingSafeEqual(sha256(a), sha256(b));
}

function extractToken(req) {
  const header = req.headers['x-api-key'];
  if (typeof header === 'string' && header.trim()) return header.trim();
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && /^bearer\s+/i.test(auth)) {
    return auth.replace(/^bearer\s+/i, '').trim();
  }
  return null;
}

function requireAuth(req) {
  const token = extractToken(req);
  if (!token || !safeEqual(token, config.accessKey)) {
    throw new ApiError(
      401,
      'API key no válida. Envía la cabecera "x-api-key" o "Authorization: Bearer <clave>".',
      'unauthorized',
    );
  }
}

/**
 * Tailscale Funnel publica el puerto en Internet. Sus peticiones también
 * llegan desde 127.0.0.1, así que NO deben tratarse como locales: si no,
 * cualquiera con la URL recibiría la clave. Tailscale marca ese tráfico con
 * la cabecera "Tailscale-Funnel-Request". El modo recomendado (Serve) no la
 * envía y sigue siendo privado.
 */
function isFunnel(req) {
  return req.headers['tailscale-funnel-request'] !== undefined;
}

/** True si la petición viene del propio equipo (localhost). */
function isLoopback(req) {
  if (isFunnel(req)) return false;
  const remote = req.socket.remoteAddress ?? '';
  return remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
}

/**
 * En el propio PC la clave se escribe sola en la página. Nunca se inyecta
 * en peticiones que llegan por la red local.
 */
function withLocalKey(req, html) {
  if (!isLoopback(req) || !config.accessKey) return html;
  if (!html.includes('<!--SHARIA_LOCAL_KEY-->')) return html;
  const keyJson = JSON.stringify(config.accessKey).replace(/</g, '\\u003c');
  return html.replace(
    '<!--SHARIA_LOCAL_KEY-->',
    `<script>window.__SHARIA_LOCAL_KEY__=${keyJson};</script>`,
  );
}

function requireRateLimit(req) {
  const ip = req.socket.remoteAddress ?? 'desconocido';
  const now = Date.now();
  let bucket = rateBuckets.get(ip);

  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + 60_000 };
    rateBuckets.set(ip, bucket);
  }

  bucket.count += 1;
  if (bucket.count > config.rateLimitPerMin) {
    throw new ApiError(
      429,
      `Demasiadas peticiones (${config.rateLimitPerMin}/min). Inténtalo en un momento.`,
      'rate_limit_exceeded',
    );
  }

  if (rateBuckets.size > 10_000) {
    for (const [key, value] of rateBuckets) {
      if (now >= value.resetAt) rateBuckets.delete(key);
    }
  }
}

/** Límite diario de tokens (0 = sin límite). */
function requireDailyBudget() {
  if (config.dailyTokenLimit <= 0) return;
  if (usageTracker.todayTotal() < config.dailyTokenLimit) return;
  throw new ApiError(
    429,
    `Has alcanzado el límite diario de ${config.dailyTokenLimit.toLocaleString('es-ES')} tokens. ` +
      'Se renueva mañana o cambia DAILY_TOKEN_LIMIT en .env.',
    'daily_token_limit',
  );
}

/* ------------------------------------------------------------------ */
/*  Validación de parámetros                                           */
/* ------------------------------------------------------------------ */

function parseModel(value) {
  if (value === undefined || value === null || value === '') return defaultModel;
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]{1,100}$/.test(value)) {
    throw new ApiError(400, 'El campo "model" no es válido.', 'invalid_request');
  }
  return value;
}

/** Cadena de modelos: el pedido primero; el enrutador añade los de reserva. */
function modelChain(requested) {
  return [...new Set([requested].filter(Boolean))].slice(0, 4);
}

/** Cadena rápida: primero el modelo ligero, luego el principal. */
function fastModelChain(requested) {
  return [...new Set([fastModel, requested].filter(Boolean))].slice(0, 4);
}

function buildSnapshot() {
  const cpus = os.cpus();
  const gib = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${os.type()} ${os.release()} · ${cpus[0]?.model?.trim() ?? 'CPU desconocida'} (${cpus.length} hilos) · RAM ${gib(os.totalmem())} total, ${gib(os.freemem())} libre · equipo ${os.hostname()}`;
}

function buildFastSystem() {
  let stamp = '';
  try {
    stamp = new Intl.DateTimeFormat('es-ES', { dateStyle: 'full', timeStyle: 'short' }).format(new Date());
  } catch {
    stamp = new Date().toISOString();
  }
  return [
    'Eres la IA local del usuario, instalada en su PC con Windows.',
    `Fecha y hora actual: ${stamp}.`,
    `Datos reales del equipo ahora mismo: ${buildSnapshot()}.`,
    'Responde de forma directa, natural y breve: 1-4 frases, sin repetir la pregunta ni anunciar lo que vas a hacer.',
    'En este modo no ejecutas acciones: responde solo con información. No prometas ejecutar nada ni describas pasos que no vas a dar.',
    'No inventes datos del equipo ni resultados de acciones.',
  ].join('\n');
}

/** Herramientas de solo lectura que bastan para responder dudas del equipo. */
const MINI_TOOL_NAMES = new Set([
  'system_info',
  'process_control',
  'list_windows',
  'list_files',
  'read_file',
  'search_files',
  'screenshot',
  'wait',
]);

const MINI_DECLARATIONS = TOOL_DECLARATIONS.filter((tool) => MINI_TOOL_NAMES.has(tool.name));

function buildMiniSystem() {
  let stamp = '';
  try {
    stamp = new Intl.DateTimeFormat('es-ES', { dateStyle: 'full', timeStyle: 'short' }).format(new Date());
  } catch {
    stamp = new Date().toISOString();
  }
  return [
    'Eres la IA local del usuario, instalada en su PC con Windows.',
    `Fecha y hora actual: ${stamp}.`,
    `Datos reales del equipo ahora mismo: ${buildSnapshot()}.`,
    'Tienes herramientas de solo lectura para consultar el equipo de verdad: system_info (CPU, RAM, sistema), process_control con action list (procesos que más CPU o RAM consumen), list_windows (ventanas abiertas), list_files/read_file/search_files (archivos de la carpeta de trabajo) y screenshot (ver la pantalla).',
    'Úsalas cuando la pregunta pida datos actuales del equipo; si ya tienes el dato arriba, responde directamente. No inventes datos.',
    'Responde breve y directo (1-3 frases), en el idioma del usuario, sin anunciar lo que vas a hacer.',
  ].join('\n');
}

/** thinking: true/false o thinkingBudget: -1..32768. Por defecto, sin razonamiento. */
function parseThinking(body) {
  if (typeof body.thinking === 'boolean') return body.thinking ? -1 : 0;
  if (body.thinkingBudget !== undefined && body.thinkingBudget !== null) {
    const value = body.thinkingBudget;
    if (!Number.isInteger(value) || value < -1 || value > 32_768) {
      throw new ApiError(400, '"thinkingBudget" debe ser un entero entre -1 y 32768.', 'invalid_request');
    }
    return value;
  }
  return config.defaultThinkingBudget;
}

function parseSessionId(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/.test(value)) {
    throw new ApiError(400, 'El campo "sessionId" no es válido (máx. 64 caracteres alfanuméricos).', 'invalid_request');
  }
  return value;
}

function optionalNumber(value, { min, max, name }) {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw new ApiError(400, `"${name}" debe ser un número entre ${min} y ${max}.`, 'invalid_request');
  }
  return value;
}

function optionalInt(value, { min, max, name }) {
  if (value === undefined || value === null) return undefined;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ApiError(400, `"${name}" debe ser un entero entre ${min} y ${max}.`, 'invalid_request');
  }
  return value;
}

function textFromContent(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('');
  }
  return '';
}

function normalizeMessages(messages) {  if (!Array.isArray(messages) || messages.length === 0) {
    throw new ApiError(400, 'El campo "messages" debe ser un array con al menos un mensaje.', 'invalid_request');
  }

  const contents = [];
  const systemParts = [];

  for (const message of messages) {
    if (!message || typeof message !== 'object') {
      throw new ApiError(400, 'Cada mensaje debe ser un objeto { role, content }.', 'invalid_request');
    }
    const text = textFromContent(message.content);
    if (!text.trim()) continue;

    if (message.role === 'system' || message.role === 'developer') {
      systemParts.push(text);
      continue;
    }
    if (message.role !== 'user' && message.role !== 'assistant' && message.role !== 'model') {
      throw new ApiError(400, `Rol no válido: "${message.role}". Usa user, assistant o system.`, 'invalid_request');
    }

    contents.push({
      role: message.role === 'user' ? 'user' : 'model',
      parts: [{ text }],
    });
  }

  if (contents.length === 0) {
    throw new ApiError(400, 'No hay mensajes de usuario o asistente con contenido.', 'invalid_request');
  }

  return { contents, systemParts };
}

/**
 * Recorta conversaciones largas para que el modelo no procese un histórico
 * enorme en cada mensaje. Conserva los mensajes más recientes completos.
 */
function trimContents(contents, { maxMessages = 24, maxChars = 30_000 } = {}) {
  if (contents.length <= 1) return contents;
  const window = contents.slice(-maxMessages);
  let total = 0;
  const kept = [];

  for (let index = window.length - 1; index >= 0; index -= 1) {
    const message = window[index];
    const size = (message.parts ?? []).reduce(
      (sum, part) => sum + (typeof part.text === 'string' ? part.text.length : 0),
      0,
    );
    if (kept.length > 0 && total + size > maxChars) break;
    total += size;
    kept.unshift(message);
  }

  while (kept.length > 1 && kept[0].role !== 'user') kept.shift();
  return kept;
}

/* ------------------------------------------------------------------ */
/*  Handlers                                                           */
/* ------------------------------------------------------------------ */

async function handleHealth(req, res) {
  sendJson(res, 200, {
    status: 'ok',
    version: appVersion,
    model: defaultModel,
    provider: ai.primary?.label ?? '',
    providers: ai.names,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    activeSessions: sessions.size,
    time: new Date().toISOString(),
  }, corsHeaders(req));
}

async function handleModels(req, res) {
  const models = await ai.listModels();
  const ordered = [...models].sort((a, b) => {
    if (a.id === defaultModel) return -1;
    if (b.id === defaultModel) return 1;
    return a.id.localeCompare(b.id);
  });
  sendJson(
    res,
    200,
    { object: 'list', default: defaultModel, data: ordered },
    corsHeaders(req),
  );
}

async function handleUsage(req, res) {
  const ip = req.socket.remoteAddress ?? 'desconocido';
  const now = Date.now();
  let bucket = rateBuckets.get(ip);
  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + 60_000 };
  }

  sendJson(
    res,
    200,
    {
      limit: config.rateLimitPerMin,
      used: bucket.count,
      remaining: Math.max(0, config.rateLimitPerMin - bucket.count),
      windowSeconds: 60,
      resetsInSeconds: Math.max(0, Math.ceil((bucket.resetAt - now) / 1000)),
    },
    corsHeaders(req),
  );
}

/* ------------------------------------------------------------------ */
/*  Actualizaciones                                                    */
/* ------------------------------------------------------------------ */

function requireUpdateLocal(req) {
  requireAuth(req);
  if (!isLoopback(req)) {
    throw new ApiError(
      403,
      'Las actualizaciones solo se pueden instalar desde el propio PC.',
      'forbidden',
    );
  }
}

function toUpdateError(error) {
  if (error instanceof ApiError) return error;
  const code = error instanceof UpdateError ? error.code : 'update_failed';
  const message =
    error instanceof Error && error.message
      ? error.message
      : 'No pude completar la actualización.';
  return new ApiError(502, message, code);
}

async function handleUpdateCheck(req, res, force = false) {
  if (!updater) {
    throw new ApiError(403, 'Las actualizaciones están desactivadas.', 'updates_disabled');
  }
  requireUpdateLocal(req);
  try {
    sendJson(res, 200, await updater.check({ force }), corsHeaders(req));
  } catch (error) {
    throw toUpdateError(error);
  }
}

async function handleUpdateApply(req, res) {
  if (!updater) {
    throw new ApiError(403, 'Las actualizaciones están desactivadas.', 'updates_disabled');
  }
  requireUpdateLocal(req);
  requireRateLimit(req);
  try {
    const result = await updater.install();
    log(`Actualización ${result.version} descargada y verificada. Instalando…`);
    sendJson(
      res,
      200,
      {
        ok: true,
        version: result.version,
        message: 'Descarga verificada. SharIA se reiniciará sola al terminar.',
      },
      corsHeaders(req),
    );
  } catch (error) {
    throw toUpdateError(error);
  }
}

/* ------------------------------------------------------------------ */
/*  Diagnóstico                                                        */
/* ------------------------------------------------------------------ */

function handleDiagnostics(req, res) {
  requireAuth(req);
  if (!isLoopback(req)) {
    throw new ApiError(
      403,
      'El diagnóstico completo solo está disponible desde el propio PC.',
      'forbidden',
    );
  }
  const memory = process.memoryUsage();
  const update = updater?.state?.lastCheck ?? null;
  let lastApply = null;
  try {
    lastApply = JSON.parse(fs.readFileSync(path.join(config.dataDir, 'update-state.json'), 'utf8'));
  } catch {
    /* Todavía no se ha aplicado ninguna actualización pequeña. */
  }
  sendJson(
    res,
    200,
    {
      app: {
        name: 'SharIA',
        version: appVersion,
        startedAt: new Date(startedAt).toISOString(),
        uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
        pid: process.pid,
      },
      runtime: {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        memory: {
          rss: memory.rss,
          heapUsed: memory.heapUsed,
          heapTotal: memory.heapTotal,
        },
      },
      system: {
        hostname: os.hostname(),
        release: os.release(),
        totalMemory: os.totalmem(),
        freeMemory: os.freemem(),
        cpus: os.cpus().length,
      },
      config: {
        host: config.host,
        port: config.port,
        model: defaultModel,
        agentWorkdir: config.agentWorkdir,
        agentEnabled: config.agentEnabled,
        updateRepo: config.updateRepo,
        updateChannel: config.updateChannel,
        dailyTokenLimit: config.dailyTokenLimit,
      },
      paths: {
        root: config.rootDir,
        data: config.dataDir,
        logs: logFile,
      },
      update: update
        ? {
            currentVersion: update.currentVersion,
            latestVersion: update.latestVersion,
            available: update.available,
            canInstall: update.canInstall,
            mode: update.mode ?? 'none',
            checkedAt: new Date(update.checkedAt ?? Date.now()).toISOString(),
          }
        : null,
      lastApply,
      usage: usageTracker.snapshot(),
      log: readLogTail(250),
    },
    corsHeaders(req),
  );
}

/* ------------------------------------------------------------------ */
/*  Agente local: archivos, terminal y autorizaciones                  */
/* ------------------------------------------------------------------ */

function requireAgent(mode = 'confirm') {
  const tools = mode === 'unlimited' ? unlimitedTools : agentTools;
  if (!tools) {
    throw new ApiError(
      403,
      'El agente local está desactivado. Actívalo con AGENT_ENABLED=true en .env.',
      'agent_disabled',
    );
  }
  return tools;
}

/**
 * Ejecuta una tarea programada sin nadie delante. Las acciones que pedirían
 * permiso se deniegan (denyApprovals), así que la tarea nunca puede apagar el
 * equipo ni borrar algo importante por su cuenta.
 */
async function runScheduledJob(job) {
  if (!agentTools) throw new Error('El agente local está desactivado (AGENT_ENABLED=false).');

  const contents = [{ role: 'user', parts: [{ text: job.prompt }] }];
  const system = [
    buildAgentSystem({
      workdir: config.agentWorkdir,
      allowShell: config.agentAllowShell,
      allowInput: config.agentAllowInput,
      autoApprove: false,
    }),
    memoryStore.systemBlock({ query: job.prompt }),
    '[TAREA PROGRAMADA] Se ejecuta sola, sin nadie delante. Haz lo que se pide y termina con un resumen breve. Las acciones que requieran permiso se deniegan: si hacen falta, explica qué debería hacer el usuario.',
  ].filter(Boolean);

  const result = await runAgent({
    gemini: ai,
    models: modelChain(defaultModel),
    contents,
    systemParts: system,
    tools: agentTools,
    declarations: TOOL_DECLARATIONS,
    emit: () => {},
    mode: 'confirm',
    autoLowRisk: true,
    maxSteps: Math.min(config.agentMaxSteps, 12),
    denyApprovals: true,
  });

  const text = result.text?.trim() || 'La tarea terminó sin texto.';
  log(`[tarea programada] ${job.name} (${result.steps} pasos)`);
  return { text };
}

/* ------------------------------------------------------------------ */
/*  Memoria y tareas programadas (API)                                 */
/* ------------------------------------------------------------------ */

async function handleMemory(req, res) {
  requireRateLimit(req);
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET') {
    const query = url.searchParams.get('q') ?? '';
    const limit = Number(url.searchParams.get('limit') ?? 50);
    sendJson(
      res,
      200,
      { object: 'list', data: memoryStore.list({ query, limit }) },
      corsHeaders(req),
    );
    return;
  }

  if (req.method === 'POST') {
    const body = await readJson(req);
    let entry;
    try {
      entry = memoryStore.add(body.text, { tags: body.tags, source: 'user' });
    } catch (error) {
      throw new ApiError(400, error.message, 'invalid_request');
    }
    sendJson(res, 201, entry, corsHeaders(req));
    return;
  }

  if (req.method === 'DELETE') {
    const id = url.searchParams.get('id') ?? '';
    if (!id) throw new ApiError(400, 'Falta el id del recuerdo.', 'invalid_request');
    const removed = memoryStore.remove(id);
    if (!removed) throw new ApiError(404, 'Ese recuerdo no existe.', 'not_found');
    sendJson(res, 200, { ok: true, id }, corsHeaders(req));
    return;
  }

  throw new ApiError(405, 'Método no permitido.', 'method_not_allowed');
}

function publicJob(job) {
  return {
    ...job,
    nextRunAtIso: job.nextRunAt ? new Date(job.nextRunAt).toISOString() : null,
  };
}

async function handleTasks(req, res) {
  requireRateLimit(req);
  const url = new URL(req.url, 'http://localhost');

  if (req.method === 'GET') {
    sendJson(
      res,
      200,
      { object: 'list', data: jobStore.list().map(publicJob) },
      corsHeaders(req),
    );
    return;
  }

  if (req.method === 'POST') {
    const body = await readJson(req);
    let job;
    try {
      job = jobStore.create({ name: body.name, when: body.when, prompt: body.prompt });
    } catch (error) {
      throw new ApiError(400, error.message, 'invalid_request');
    }
    sendJson(res, 201, publicJob(job), corsHeaders(req));
    return;
  }

  if (req.method === 'PATCH') {
    const body = await readJson(req);
    const id = url.searchParams.get('id') ?? body.id ?? '';
    if (!id) throw new ApiError(400, 'Falta el id de la tarea.', 'invalid_request');
    const job = jobStore.setEnabled(id, body.enabled !== false);
    if (!job) throw new ApiError(404, 'Esa tarea no existe.', 'not_found');
    sendJson(res, 200, publicJob(job), corsHeaders(req));
    return;
  }

  if (req.method === 'DELETE') {
    const id = url.searchParams.get('id') ?? '';
    if (!id) throw new ApiError(400, 'Falta el id de la tarea.', 'invalid_request');
    const removed = jobStore.remove(id);
    if (!removed) throw new ApiError(404, 'Esa tarea no existe.', 'not_found');
    sendJson(res, 200, { ok: true, id }, corsHeaders(req));
    return;
  }

  throw new ApiError(405, 'Método no permitido.', 'method_not_allowed');
}

async function handleTaskRun(req, res) {
  requireRateLimit(req);
  const body = await readJson(req);
  const id = body.id ?? '';
  if (!id) throw new ApiError(400, 'Falta el id de la tarea.', 'invalid_request');
  const result = await jobStore.runNow(id);
  if (!result) throw new ApiError(404, 'Esa tarea no existe.', 'not_found');
  sendJson(res, 200, { ok: result.ok, text: result.text, task: publicJob(result.job) }, corsHeaders(req));
}

async function handleUpload(req, res) {
  const tools = requireAgent();
  requireRateLimit(req);
  const body = await readJson(req, config.uploadMaxBytes + 4_096);

  const data = typeof body.data === 'string' ? body.data : '';
  if (!data) throw new ApiError(400, 'Falta el contenido del archivo en base64.', 'invalid_request');
  if (data.length > Math.ceil((config.uploadMaxBytes * 4) / 3) + 16) {
    throw new ApiError(413, `El archivo supera el límite de ${config.uploadMaxBytes} bytes.`, 'payload_too_large');
  }

  const saved = await tools.saveUpload({
    name: body.name,
    mime: body.mime,
    data,
  });

  log(`Archivo subido: ${saved.path} (${saved.size} bytes)`);
  sendJson(res, 201, { object: 'file', ...saved }, corsHeaders(req));
}

async function prepareAttachments(list) {
  const notes = [];
  const inline = [];
  if (!Array.isArray(list) || list.length === 0) return { notes, inline };
  const tools = requireAgent();

  for (const item of list.slice(0, 8)) {
    const rel = typeof item === 'string' ? item : item?.path;
    if (!rel || typeof rel !== 'string') continue;
    try {
      const data = await tools.readAttachment(rel);
      notes.push(`- ${data.path} · ${data.mime} · ${data.size} bytes`);
      if (data.text) {
        notes.push(`--- inicio de ${data.path} ---\n${data.text}\n--- fin de ${data.path} ---`);
      }
      if (data.inline && data.size <= 8 * 1024 * 1024) {
        inline.push({ inlineData: { mimeType: data.mime, data: data.inline } });
      }
    } catch (error) {
      notes.push(`- ${rel}: no se pudo leer (${error.message})`);
    }
  }

  return { notes, inline };
}

function attachFilesToLastUser(contents, { notes, inline }) {
  if (!notes.length && !inline.length) return;
  let target = null;
  for (let index = contents.length - 1; index >= 0; index -= 1) {
    if (contents[index].role === 'user') {
      target = contents[index];
      break;
    }
  }
  if (!target) return;
  if (notes.length) {
    target.parts.push({
      text: `\n\n[Archivos adjuntos en la carpeta de trabajo]\n${notes.join('\n')}`,
    });
  }
  for (const part of inline) target.parts.push(part);
}

async function handleAudit(req, res) {
  let text = '';
  try {
    text = fs.readFileSync(unlimitedAuditPath, 'utf8');
  } catch {
    text = '';
  }
  const entries = text
    .split(/\r?\n/)
    .filter(Boolean)
    .slice(-100)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  sendJson(res, 200, { ok: true, entries, file: unlimitedAuditPath }, corsHeaders(req));
}

async function handleAgentInfo(req, res) {  sendJson(
    res,
    200,
    {
      enabled: Boolean(agentTools),
      workdir: config.agentWorkdir,
      autoApprove: config.agentAutoApprove,
      modes: ['confirm', 'auto', 'unlimited'],
      unlimited: Boolean(unlimitedTools),
      allowShell: config.agentAllowShell,
      allowInput: config.agentAllowInput,
      maxSteps: config.agentMaxSteps,
      pendingApprovals: pendingApprovalCount(),
      fastModel,
      tools: TOOL_DECLARATIONS.map((tool) => ({ name: tool.name, description: tool.description })),
    },
    corsHeaders(req),
  );
}

async function handleApproval(req, res) {
  const body = await readJson(req);
  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (!id) throw new ApiError(400, 'Falta el campo "id" de la autorización.', 'invalid_request');

  const decision = body.decision === 'allow' ? 'allow' : 'deny';
  const result = settleApproval(id, decision, { confirm: body.confirm });

  if (result.reason === 'confirm_required') {
    throw new ApiError(
      400,
      'Esta acción es muy peligrosa: escribe CONFIRMO para autorizarla.',
      'confirmation_required',
    );
  }

  if (result.ok) log(`Autorización ${decision === 'allow' ? 'concedida' : 'denegada'}: ${id} (${result.risk})`);
  sendJson(
    res,
    200,
    {
      ok: result.ok,
      decision,
      resolved: result.ok ? decision : 'already_resolved',
      risk: result.risk,
    },
    corsHeaders(req),
  );
}

async function handleAgent(req, res) {
  requireRateLimit(req);
  requireDailyBudget();
  const body = await readJson(req);

  const model = parseModel(body.model);
  const mode = body.mode === 'auto'
    ? 'auto'
    : body.mode === 'unlimited'
      ? 'unlimited'
      : body.mode === 'confirm'
        ? 'confirm'
        : (config.agentAutoApprove ? 'auto' : 'confirm');
  const tools = requireAgent(mode);
  if (mode === 'unlimited') {
    log('Agente en modo Sin límites: sin aprobaciones, sin bloqueos y con acceso a todo el equipo.');
  }
  const temperature = optionalNumber(body.temperature, { min: 0, max: 2, name: 'temperature' });
  const topP = optionalNumber(body.topP, { min: 0, max: 1, name: 'topP' });
  const maxTokens = optionalInt(body.maxTokens, { min: 1, max: 65_536, name: 'maxTokens' });
  const thinkingBudget = body.thinkingBudget !== undefined || body.thinking !== undefined
    ? parseThinking(body)
    : config.agentThinkingBudget;

  const { contents: rawContents, systemParts } = normalizeMessages(body.messages);
  const contents = trimContents(rawContents);
  const attachments = await prepareAttachments(body.attachments);
  attachFilesToLastUser(contents, attachments);

  const system = [
    ...resolveSystemParts(body, systemParts, wantsPersonalization(req)),
    buildAgentSystem({
      workdir: config.agentWorkdir,
      allowShell: config.agentAllowShell,
      allowInput: config.agentAllowInput,
      autoApprove: mode === 'auto',
      unlimited: mode === 'unlimited',
    }),
  ];

  let lastUserText = '';
  for (let index = body.messages.length - 1; index >= 0; index -= 1) {
    const message = body.messages[index];
    if (message?.role === 'user') {
      lastUserText = textFromContent(message.content);
      break;
    }
  }
  const memoryBlock = memoryStore.systemBlock({ query: lastUserText });
  if (memoryBlock) system.push(memoryBlock);
  // ¿Pregunta o manda? Una orden no puede caer en el modo rápido (sin
  // herramientas): se quedaría describiendo lo que debería hacer.
  const intent = classifyRequest(lastUserText);

  const wantsFast =
    !intent.action &&
    Boolean(fastModel) &&
    (!body.model || body.model === defaultModel) &&
    !attachments.notes.length &&
    !attachments.inline.length &&
    isSimplePrompt(lastUserText);

  const wantsMini =
    !intent.action &&
    !wantsFast &&
    Boolean(fastModel) &&
    (!body.model || body.model === defaultModel) &&
    !attachments.notes.length &&
    !attachments.inline.length &&
    isDataQuery(lastUserText);

  const requestId = `agent_${randomUUID()}`;
  const t0 = Date.now();

  startSse(res, req);

  const controller = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  const emit = (payload) => {
    if (res.writableEnded || res.destroyed) return;
    sseSend(res, payload);
  };

  try {
    if (wantsFast) {
      const fastModels = fastModelChain(model);
      let fastText = '';
      let fastModel = fastModels[0];
      let fastUsage = null;
      let fastFinish = null;

      try {
        for await (const event of ai.stream({
          models: fastModels,
          contents,
          systemParts: [...resolveSystemParts(body, systemParts, wantsPersonalization(req)), memoryBlock, buildFastSystem()].filter(Boolean),
          temperature: temperature ?? 0.5,
          maxTokens: maxTokens ?? 900,
          topP,
          thinkingBudget: 0,
          signal: controller.signal,
        })) {
          if (event.type === 'start') {
            fastModel = event.model;
            emit({
              type: 'start',
              id: requestId,
              model: fastModel,
              mode,
              workdir: config.agentWorkdir,
              fast: true,
              createdAt: Math.floor(t0 / 1000),
            });
          } else if (event.type === 'delta') {
            fastText += event.text;
            emit({ type: 'delta', text: event.text, step: 1 });
          } else if (event.type === 'end') {
            fastUsage = event.usage ?? fastUsage;
            fastFinish = event.finishReason ?? fastFinish;
            fastModel = event.model ?? fastModel;
          }
        }
      } catch (error) {
        log(`[rápido] ${error.message}`);
      }

      if (fastText) {
        emit({
          type: 'done',
          id: requestId,
          model: fastModel,
          mode,
          steps: 1,
          finishReason: fastFinish,
          usage: fastUsage,
          text: fastText,
          activity: [],
          fast: true,
          latencyMs: Date.now() - t0,
        });
        sseSend(res, '[DONE]');
        res.end();
        return;
      }
    }

    if (wantsMini) {
      try {
        const result = await runAgent({
          gemini: ai,
          models: fastModelChain(model),
          contents,
          systemParts: [...resolveSystemParts(body, systemParts, wantsPersonalization(req)), memoryBlock, buildMiniSystem()].filter(Boolean),
          tools,
          declarations: MINI_DECLARATIONS,
          emit,
          mode,
          signal: controller.signal,
          temperature: temperature ?? 0.4,
          topP,
          maxTokens: maxTokens ?? 1_200,
          thinkingBudget: 0,
          maxSteps: 5,
          autoLowRisk: true,
          approvalTimeoutMs: config.agentApprovalTimeoutMs,
        });

        emit({
          type: 'done',
          id: requestId,
          model: result.model,
          mode,
          steps: result.steps,
          finishReason: result.finishReason,
          usage: result.usage,
          text: result.text,
          activity: result.activity,
          fast: true,
          mini: true,
          latencyMs: Date.now() - t0,
        });
        sseSend(res, '[DONE]');
        res.end();
        return;
      } catch (error) {
        log(`[reducido] ${error.message}`);
        emit({
          type: 'start',
          id: requestId,
          model,
          mode,
          workdir: config.agentWorkdir,
          fast: false,
          createdAt: Math.floor(t0 / 1000),
        });
        // Si el modo reducido falla, el agente completo toma el relevo.
      }
    }

    emit({
      type: 'start',
      id: requestId,
      model,
      mode,
      workdir: config.agentWorkdir,
      fast: false,
      createdAt: Math.floor(t0 / 1000),
    });

    const result = await runAgent({
      gemini: ai,
      models: modelChain(model),
      contents,
      systemParts: system,
      tools,
      declarations: TOOL_DECLARATIONS,
      emit,
      mode,
      signal: controller.signal,
      temperature,
      topP,
      maxTokens,
      thinkingBudget,
      maxSteps: config.agentMaxSteps,
      autoLowRisk: config.agentAutoLowRisk,
      approvalTimeoutMs: config.agentApprovalTimeoutMs,
      forceAction: intent.hard,
    });

    emit({
      type: 'done',
      id: requestId,
      model: result.model,
      mode,
      steps: result.steps,
      finishReason: result.finishReason,
      usage: result.usage,
      text: result.text,
      activity: result.activity,
      fast: false,
      latencyMs: Date.now() - t0,
    });
    sseSend(res, '[DONE]');
    res.end();
  } catch (error) {
    const apiError =
      error instanceof ApiError ? error : new ApiError(500, 'Error interno del agente.', 'internal_error');
    if (!(error instanceof ApiError)) console.error('[AGENTE]', error);
    emit({ type: 'error', error: { type: apiError.type, message: apiError.message } });
    sseSend(res, '[DONE]');
    res.end();
  }
}

function resolveSystemParts(body, systemParts, personalize = false) {
  const parts = [...systemParts];
  if (typeof body.system === 'string' && body.system.trim()) parts.push(body.system);
  if (typeof body.systemInstruction === 'string' && body.systemInstruction.trim()) {
    parts.push(body.systemInstruction);
  }
  if (personalize) {
    const block = uiPromptBlock(uiConfig);
    if (block) parts.push(block);
  }
  return parts;
}

/** La interfaz marca sus peticiones para recibir la personalidad elegida. */
function wantsPersonalization(req) {
  return req.headers['x-sharia-ui'] === '1';
}

async function handleUiGet(req, res) {
  sendJson(res, 200, { ok: true, ui: uiConfig }, corsHeaders(req));
}

async function handleUiPut(req, res) {
  requireRateLimit(req);
  const body = await readJson(req, 2_600_000);
  const next = sanitizeUi(body?.ui ?? body);
  if (uiByteSize(next) > 1_400_000) {
    throw new ApiError(413, 'La personalización con imágenes ocupa demasiado.', 'payload_too_large');
  }
  uiConfig = saveUiConfig(uiPath, next);
  log('Personalización actualizada.');
  sendJson(res, 200, { ok: true, ui: uiConfig }, corsHeaders(req));
}

/**
 * El diseñador: una conversación aparte que propone cambios de configuración.
 * No guarda nada; la interfaz enseña la propuesta y el usuario decide.
 */
async function handleUiDesign(req, res) {
  requireRateLimit(req);
  requireDailyBudget();
  const body = await readJson(req, 1_500_000);

  const message = typeof body.message === 'string' ? body.message.trim().slice(0, 4_000) : '';
  const draft = sanitizeUi(body.draft ?? uiConfig);
  if (!message && !(Array.isArray(body.attachments) && body.attachments.length)) {
    throw new ApiError(400, 'Escribe qué quieres cambiar o adjunta una foto.', 'invalid_request');
  }

  const contents = [];
  const history = Array.isArray(body.history) ? body.history.slice(-10) : [];
  for (const item of history) {
    if (!item || typeof item !== 'object') continue;
    const text = typeof item.text === 'string' ? item.text.trim().slice(0, 4_000) : '';
    if (!text) continue;
    const role = item.role === 'assistant' ? 'model' : 'user';
    contents.push({ role, parts: [{ text }] });
  }
  contents.push({
    role: 'user',
    parts: [{ text: message || '[Quiero usar una foto como referencia para el diseño]' }],
  });

  let attachments = { notes: [], inline: [] };
  if (Array.isArray(body.attachments) && body.attachments.length) {
    if (!agentTools) {
      throw new ApiError(400, 'Para adjuntar fotos hace falta el agente local activado.', 'agent_disabled');
    }
    attachments = await prepareAttachments(body.attachments);
  }
  attachFilesToLastUser(contents, attachments);

  const requested = typeof body.model === 'string' && body.model.trim()
    ? parseModel(body.model)
    : defaultModel;
  let result;
  try {
    result = await ai.generate({
      models: modelChain(requested),
      contents,
      systemParts: [designSystemPrompt(draft)],
      temperature: 0.6,
      maxTokens: 1_800,
      thinkingBudget: 0,
    });
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(502, 'El diseñador no pudo responder. Prueba otra vez.', 'design_failed');
  }

  const parsed = parseDesignReply(result.text);
  const merged = parsed.ui ? mergeUiPatch(draft, parsed.ui) : draft;
  const changed = parsed.ui ? JSON.stringify(merged) !== JSON.stringify(draft) : false;
  log(`Diseñador: propuesta ${changed ? 'con cambios' : 'sin cambios'}.`);

  sendJson(
    res,
    200,
    {
      ok: true,
      reply: parsed.reply,
      ui: changed ? merged : null,
      changed,
      model: result.model,
      usage: result.usage ?? null,
    },
    corsHeaders(req),
  );
}

async function handleNativeChat(req, res) {
  requireRateLimit(req);
  requireDailyBudget();
  const body = await readJson(req);

  const model = parseModel(body.model);
  const sessionId = parseSessionId(body.sessionId);
  const stream = body.stream === true;
  const temperature = optionalNumber(body.temperature, { min: 0, max: 2, name: 'temperature' });
  const topP = optionalNumber(body.topP, { min: 0, max: 1, name: 'topP' });
  const topK = optionalInt(body.topK, { min: 1, max: 500, name: 'topK' });
  const maxTokens = optionalInt(body.maxTokens, { min: 1, max: 65_536, name: 'maxTokens' });
  const thinkingBudget = parseThinking(body);

  const { contents: newContents, systemParts } = normalizeMessages(body.messages);
  const system = resolveSystemParts(body, systemParts, wantsPersonalization(req));

  if (sessionId && body.reset === true) sessions.clear(sessionId);
  const history = sessionId ? sessions.getOrCreate(sessionId).contents : [];
  const contents = trimContents([...history, ...newContents]);

  const requestId = `chat_${randomUUID()}`;
  const t0 = Date.now();

  if (stream) {
    startSse(res, req);

    const controller = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) controller.abort();
    });

    let text = '';
    let final = { finishReason: null, usage: null };
    let announced = false;
    let resolvedModel = model;

    try {
      for await (const event of ai.stream({
        models: modelChain(model),
        contents,
        systemParts: system,
        temperature,
        topP,
        topK,
        maxTokens,
        thinkingBudget,
        signal: controller.signal,
      })) {
        if (event.type === 'start') {
          resolvedModel = event.model;
          announced = true;
          sseSend(res, {
            type: 'start',
            id: requestId,
            model: resolvedModel,
            sessionId,
            createdAt: Math.floor(t0 / 1000),
          });
        } else if (event.type === 'delta') {
          if (!announced) {
            announced = true;
            sseSend(res, { type: 'start', id: requestId, model, sessionId, createdAt: Math.floor(t0 / 1000) });
          }
          text += event.text;
          sseSend(res, { type: 'delta', text: event.text });
        } else {
          final = event;
        }
      }

      if (sessionId && text) {
        sessions.append(sessionId, [...newContents, { role: 'model', parts: [{ text }] }]);
      }

      sseSend(res, {
        type: 'done',
        id: requestId,
        model: final.model ?? resolvedModel,
        sessionId,
        finishReason: final.finishReason,
        usage: final.usage,
        latencyMs: Date.now() - t0,
      });
      sseSend(res, '[DONE]');
      res.end();
    } catch (error) {
      const apiError =
        error instanceof ApiError ? error : new ApiError(500, 'Error interno.', 'internal_error');
      sseSend(res, { error: { type: apiError.type, message: apiError.message } }, 'error');
      sseSend(res, '[DONE]');
      res.end();
    }
    return;
  }

  const result = await ai.generate({
    models: modelChain(model),
    contents,
    systemParts: system,
    temperature,
    topP,
    topK,
    maxTokens,
    thinkingBudget,
  });

  if (sessionId && result.text) {
    sessions.append(sessionId, [...newContents, { role: 'model', parts: [{ text: result.text }] }]);
  }

  sendJson(
    res,
    200,
    {
      id: requestId,
      object: 'chat.completion',
      createdAt: Math.floor(t0 / 1000),
      model: result.model,
      requestedModel: model,
      sessionId,
      text: result.text,
      finishReason: result.finishReason,
      usage: result.usage,
      latencyMs: Date.now() - t0,
    },
    corsHeaders(req),
  );
}

/* ------------------- Compatibilidad con OpenAI -------------------- */

function toOpenAIFinishReason(reason) {
  switch (reason) {
    case 'STOP':
      return 'stop';
    case 'MAX_TOKENS':
      return 'length';
    case 'SAFETY':
    case 'RECITATION':
    case 'BLOCKLIST':
    case 'PROHIBITED_CONTENT':
      return 'content_filter';
    case 'OTHER':
    default:
      return reason ? 'stop' : null;
  }
}

function toOpenAIUsage(usage) {
  if (!usage) return undefined;
  return {
    prompt_tokens: usage.promptTokens,
    completion_tokens: usage.completionTokens,
    total_tokens: usage.totalTokens,
    ...(usage.cachedTokens ? { prompt_tokens_details: { cached_tokens: usage.cachedTokens } } : {}),
  };
}

async function handleOpenAIChat(req, res) {
  requireRateLimit(req);
  requireDailyBudget();
  const body = await readJson(req);

  try {
    const model = parseModel(body.model);
    const sessionId = parseSessionId(body.sessionId);
    const stream = body.stream === true;
    const temperature = optionalNumber(body.temperature, { min: 0, max: 2, name: 'temperature' });
    const topP = optionalNumber(body.top_p ?? body.topP, { min: 0, max: 1, name: 'top_p' });
    const maxTokens = optionalInt(body.max_completion_tokens ?? body.max_tokens, {
      min: 1,
      max: 65_536,
      name: 'max_tokens',
    });
    const thinkingBudget = parseThinking(body);

    const { contents: newContents, systemParts } = normalizeMessages(body.messages);
    const system = resolveSystemParts(body, systemParts, wantsPersonalization(req));

    if (sessionId && body.reset === true) sessions.clear(sessionId);
    const history = sessionId ? sessions.getOrCreate(sessionId).contents : [];
    const contents = trimContents([...history, ...newContents]);

    const id = `chatcmpl-${randomUUID().replace(/-/g, '')}`;
    const created = Math.floor(Date.now() / 1000);
    const t0 = Date.now();

    if (stream) {
      startSse(res, req);
      const controller = new AbortController();
      res.on('close', () => {
        if (!res.writableEnded) controller.abort();
      });

      let resolvedModel = model;
      let announced = false;
      const announce = () => {
        if (announced) return;
        announced = true;
        sseSend(res, {
          id,
          object: 'chat.completion.chunk',
          created,
          model: resolvedModel,
          choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }],
        });
      };
      const baseChunk = () => ({ id, object: 'chat.completion.chunk', created, model: resolvedModel });

      let text = '';
      let finishReason = null;

      try {
        for await (const event of ai.stream({
          models: modelChain(model),
          contents,
          systemParts: system,
          temperature,
          topP,
          maxTokens,
          thinkingBudget,
          signal: controller.signal,
        })) {
          if (event.type === 'start') {
            resolvedModel = event.model;
            announce();
          } else if (event.type === 'delta') {
            announce();
            text += event.text;
            sseSend(res, {
              ...baseChunk(),
              choices: [{ index: 0, delta: { content: event.text }, finish_reason: null }],
            });
          } else {
            finishReason = event.finishReason;
          }
        }

        announce();

        if (sessionId && text) {
          sessions.append(sessionId, [...newContents, { role: 'model', parts: [{ text }] }]);
        }

        sseSend(res, {
          ...baseChunk(),
          choices: [{ index: 0, delta: {}, finish_reason: toOpenAIFinishReason(finishReason) ?? 'stop' }],
        });
        sseSend(res, '[DONE]');
        res.end();
      } catch (error) {
        const apiError =
          error instanceof ApiError ? error : new ApiError(500, 'Error interno.', 'internal_error');
        sseSend(res, { error: { message: apiError.message, type: apiError.type, code: apiError.type } });
        sseSend(res, '[DONE]');
        res.end();
      }
      return;
    }

    const result = await ai.generate({
      models: modelChain(model),
      contents,
      systemParts: system,
      temperature,
      topP,
      maxTokens,
      thinkingBudget,
    });

    if (sessionId && result.text) {
      sessions.append(sessionId, [...newContents, { role: 'model', parts: [{ text: result.text }] }]);
    }

    sendJson(
      res,
      200,
      {
        id,
        object: 'chat.completion',
        created,
        model: result.model,
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: result.text },
            finish_reason: toOpenAIFinishReason(result.finishReason) ?? 'stop',
          },
        ],
        usage: toOpenAIUsage(result.usage),
        system_fingerprint: 'sharia',
      },
      corsHeaders(req),
    );
  } catch (error) {
    if (res.headersSent) throw error;
    const apiError =
      error instanceof ApiError ? error : new ApiError(500, 'Error interno del servidor.', 'internal_error');
    sendJson(
      res,
      apiError.status,
      { error: { message: apiError.message, type: apiError.type, param: null, code: apiError.type } },
      corsHeaders(req),
    );
  }
}

/* ------------------------------------------------------------------ */
/*  Enrutador                                                          */
/* ------------------------------------------------------------------ */

async function route(req, res) {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  const { pathname } = url;

  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      ...corsHeaders(req),
      'access-control-allow-methods': 'GET, POST, OPTIONS',
      'access-control-allow-headers': 'content-type, x-api-key, authorization',
      'access-control-max-age': '86400',
    });
    res.end();
    return;
  }

  if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
    if (!fs.existsSync(indexPath)) throw new ApiError(404, 'Interfaz web no disponible.', 'not_found');
    const page = withLocalKey(req, fs.readFileSync(indexPath, 'utf8'));
    const body = Buffer.from(page);
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-length': body.length,
      'cache-control': 'no-cache',
    });
    res.end(body);
    return;
  }

  if (req.method === 'GET' && (pathname === '/panel' || pathname === '/panel.html')) {
    if (!fs.existsSync(panelPath)) throw new ApiError(404, 'Centro de control no disponible.', 'not_found');
    const page = Buffer.from(withLocalKey(req, fs.readFileSync(panelPath, 'utf8')));
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-length': page.length,
      'cache-control': 'no-cache',
    });
    res.end(page);
    return;
  }

  if (req.method === 'GET' && pathname === '/red') {
    serveFile(res, redPath, 'text/html; charset=utf-8', 'no-cache');
    return;
  }

  // Alias heredado: las versiones anteriores abrían aquí el modo móvil. Ahora
  // esta dirección lleva a la página para abrir SharIA desde otro ordenador.
  if (req.method === 'GET' && (pathname === '/movil' || pathname === '/mobile')) {
    res.writeHead(302, { location: '/red', 'cache-control': 'no-store' });
    res.end();
    return;
  }

  if (req.method === 'GET' && pathname === '/movil/info') {
    res.writeHead(302, { location: '/network/info', 'cache-control': 'no-store' });
    res.end();
    return;
  }

  if (req.method === 'GET' && pathname === '/network/info') {
    const address = lanAddress();
    const domain = `sharia.${address}.sslip.io`;
    sendJson(res, 200, {
      url: `http://${address}:${config.port}`,
      domain,
      domainUrl: `http://${domain}:${config.port}`,
      address,
      port: config.port,
      hostname: os.hostname(),
      version: appVersion,
      lan: config.host === '0.0.0.0',
    });
    return;
  }

  if (req.method === 'GET' && pathname === '/manifest.webmanifest') {
    serveFile(res, manifestPath, 'application/manifest+json; charset=utf-8');
    return;
  }

  if (req.method === 'GET' && pathname === '/sw.js') {
    serveFile(res, path.join(config.rootDir, 'public', 'sw.js'), 'text/javascript; charset=utf-8', 'no-cache');
    return;
  }

  if (req.method === 'GET' && pathname === '/styles.css') {
    serveFile(res, path.join(config.rootDir, 'public', 'styles.css'), 'text/css; charset=utf-8', 'no-cache');
    return;
  }

  if (req.method === 'GET' && pathname === '/app.js') {
    serveFile(res, path.join(config.rootDir, 'public', 'app.js'), 'text/javascript; charset=utf-8', 'no-cache');
    return;
  }

  if (req.method === 'GET' && pathname === '/sw-register.js') {
    serveFile(res, path.join(config.rootDir, 'public', 'sw-register.js'), 'text/javascript; charset=utf-8', 'no-cache');
    return;
  }

  if (req.method === 'GET' && pathname === '/icon-180.png') {
    serveFile(res, path.join(config.rootDir, 'public', 'icon-180.png'), 'image/png');
    return;
  }

  if (req.method === 'GET' && pathname === '/icon-192.png') {
    serveFile(res, path.join(config.rootDir, 'public', 'icon-192.png'), 'image/png');
    return;
  }

  if (req.method === 'GET' && pathname === '/icon-512.png') {
    serveFile(res, path.join(config.rootDir, 'public', 'icon-512.png'), 'image/png');
    return;
  }

  // Descarga de la app: instalador .exe si existe; si no, el ZIP portátil.
  if ((req.method === 'GET' || req.method === 'HEAD') &&
      (pathname === '/descargar' || pathname === '/download')) {
    const token = extractToken(req);
    if (!isLoopback(req) && !(token && safeEqual(token, config.accessKey))) {
      throw new ApiError(403, 'La descarga solo está disponible desde este equipo.', 'forbidden');
    }
    const wantsZip = url.searchParams.get('format') === 'zip';
    const setup = fs.existsSync(setupPath)
      ? { file: setupPath, name: 'SharIA-Setup.exe', type: 'application/vnd.microsoft.portable-executable' }
      : null;
    const zip = fs.existsSync(packagePath)
      ? { file: packagePath, name: 'SharIA.zip', type: 'application/zip' }
      : null;
    const download = wantsZip ? (zip || setup) : (setup || zip);
    if (!download) {
      throw new ApiError(
        404,
        'El paquete todavía no está creado. Ejecuta scripts\\build-installer.ps1 o scripts\\build-package.ps1.',
        'not_found',
      );
    }
    const stat = fs.statSync(download.file);
    res.writeHead(200, {
      'content-type': download.type,
      'content-length': stat.size,
      'content-disposition': `attachment; filename="${download.name}"; filename*=UTF-8''${encodeURIComponent(download.name)}`,
      'cache-control': 'no-store',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(download.file)
      .on('error', () => res.destroy())
      .pipe(res);
    return;
  }

  if (req.method === 'GET' && pathname === '/favicon.ico') {
    res.writeHead(204).end();
    return;
  }

  if (pathname === '/health' && req.method === 'GET') {
    await handleHealth(req, res);
    return;
  }

  if (pathname === '/update/check' && req.method === 'GET') {
    await handleUpdateCheck(req, res, url.searchParams.get('force') === '1');
    return;
  }

  if (pathname === '/update/apply' && req.method === 'POST') {
    await handleUpdateApply(req, res);
    return;
  }

  if (pathname === '/diagnostics' && req.method === 'GET') {
    handleDiagnostics(req, res);
    return;
  }

  if (pathname === '/openapi.json' && req.method === 'GET') {
    sendJson(res, 200, openApiDocument(appVersion, { defaultModel }, corsHeaders(req)));
    return;
  }

  if (pathname === '/v1' && req.method === 'GET') {
    sendJson(
      res,
      200,
      {
        name: 'sharia',
        description: 'API de IA propia: Gemini, OpenAI-compatible u Ollama',
        endpoints: {
          'GET /health': 'Estado del servicio (sin autenticación)',
          'GET /panel': 'Centro de control del equipo (interfaz)',
          'GET /red': 'Cómo abrir SharIA desde otro PC de tu red',
          'GET /descargar': 'Descarga la app completa en un ZIP (solo desde este equipo)',
          'GET /update/check': 'Comprueba si hay una versión nueva (solo desde este equipo)',
          'POST /update/apply': 'Descarga, verifica e instala la versión nueva (solo desde este equipo)',
          'GET /pc/overview': 'Resumen del PC: CPU, memoria, discos y sistema',
          'GET /pc/performance': 'Rendimiento en vivo (CPU y memoria)',
          'GET /pc/components': 'Componentes y especificaciones del equipo',
          'GET /pc/processes': 'Procesos activos con CPU y memoria',
          'GET /pc/files': 'Explorador de archivos de solo lectura',
          'GET /pc/preview': 'Vista previa de un archivo',
          'GET /pc/network': 'Adaptadores y conexiones de red',
          'GET /pc/screenshot': 'Captura de pantalla actual',
          'GET /v1/models': 'Modelos disponibles',
          'GET /v1/usage': 'Uso del límite de peticiones de tu IP',
          'GET /v1/usage/today': 'Tokens y coste estimado de hoy',
          'GET /diagnostics': 'Diagnóstico del servidor (solo desde este equipo)',
          'GET /openapi.json': 'Especificación OpenAPI de esta API',
          'GET /v1/agent': 'Estado del agente local y sus herramientas',
          'POST /v1/agent': 'Agente con control del PC (streaming SSE)',
          'POST /v1/agent/approve': 'Autorizar o denegar una acción pendiente',
      'GET /v1/audit': 'Últimas acciones ejecutadas en modo Sin límites',
          'POST /v1/files': 'Subir un archivo a la carpeta de trabajo',
          'POST /v1/chat': 'Chat con memoria de sesión y streaming SSE',
          'POST /v1/chat/completions': 'Chat compatible con el SDK de OpenAI',
        },
        auth: 'Cabecera "x-api-key" o "Authorization: Bearer <clave>"',
      },
      corsHeaders(req),
    );
    return;
  }

  // Archivos generados por la IA (imágenes, audio, vídeo) para verlos en el chat.
  // Solo lectura y confinados a <carpeta de trabajo>/media.
  if ((req.method === 'GET' || req.method === 'HEAD') && pathname.startsWith('/media/')) {
    const relativeMedia = decodeURIComponent(pathname.slice('/media/'.length));
    const mediaRoot = path.resolve(config.agentWorkdir, 'media');
    const fullMedia = path.resolve(mediaRoot, relativeMedia);
    if (!fullMedia.startsWith(mediaRoot + path.sep)) {
      throw new ApiError(403, 'Ruta de archivo no permitida.', 'forbidden');
    }
    let stats;
    try {
      stats = await fs.promises.stat(fullMedia);
    } catch {
      throw new ApiError(404, 'Ese archivo ya no existe.', 'not_found');
    }
    if (!stats.isFile()) throw new ApiError(404, 'Ese archivo ya no existe.', 'not_found');

    const mimeByExt = {
      '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
      '.gif': 'image/gif', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4',
      '.webm': 'video/webm', '.txt': 'text/plain; charset=utf-8',
    };
    const mediaType = mimeByExt[path.extname(fullMedia).toLowerCase()] ?? 'application/octet-stream';
    const range = String(req.headers.range ?? '');

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
      if (match) {
        const start = match[1] ? Number(match[1]) : 0;
        const end = match[2] ? Math.min(Number(match[2]), stats.size - 1) : stats.size - 1;
        if (start >= 0 && start <= end && end < stats.size) {
          res.writeHead(206, {
            'content-type': mediaType,
            'content-length': end - start + 1,
            'content-range': `bytes ${start}-${end}/${stats.size}`,
            'accept-ranges': 'bytes',
            'cache-control': 'private, max-age=3600',
          });
          if (req.method === 'HEAD') {
            res.end();
          } else {
            fs.createReadStream(fullMedia, { start, end }).pipe(res);
          }
          return;
        }
      }
    }

    res.writeHead(200, {
      'content-type': mediaType,
      'content-length': stats.size,
      'accept-ranges': 'bytes',
      'cache-control': 'private, max-age=3600',
    });
    if (req.method === 'HEAD') {
      res.end();
    } else {
      fs.createReadStream(fullMedia).pipe(res);
    }
    return;
  }

  // Centro de control: datos del equipo para el panel local.
  if (pathname.startsWith('/pc/')) {
    requireAuth(req);

    if (pathname === '/pc/overview' && req.method === 'GET') {
      sendJson(res, 200, await pc.overview(), corsHeaders(req));
      return;
    }
    if (pathname === '/pc/components' && req.method === 'GET') {
      sendJson(res, 200, { components: await pc.components(), locations: pc.quickLocations(), drives: pc.drives() }, corsHeaders(req));
      return;
    }
    if (pathname === '/pc/performance' && req.method === 'GET') {
      sendJson(res, 200, await pc.performance(), corsHeaders(req));
      return;
    }
    if (pathname === '/pc/processes' && req.method === 'GET') {
      const limit = Number(url.searchParams.get('limit') ?? 40);
      const sort = url.searchParams.get('sort') === 'memory' ? 'memory' : 'cpu';
      const list = await pc.processes({ sort, limit });
      sendJson(res, 200, { processes: list, total: pc.processTotal() }, corsHeaders(req));
      return;
    }
    if (pathname === '/pc/files' && req.method === 'GET') {
      const dir = url.searchParams.get('dir') ?? undefined;
      sendJson(res, 200, await pc.listFiles({ dir }), corsHeaders(req));
      return;
    }
    if (pathname === '/pc/preview' && req.method === 'GET') {
      const file = url.searchParams.get('file');
      if (!file) throw new ApiError(400, 'Falta el campo "file".', 'invalid_request');
      sendJson(res, 200, await pc.previewFile({ file }), corsHeaders(req));
      return;
    }
    if (pathname === '/pc/network' && req.method === 'GET') {
      sendJson(res, 200, await pc.networkInfo(), corsHeaders(req));
      return;
    }
    if (pathname === '/pc/screenshot' && req.method === 'GET') {
      if (!agentTools) throw new ApiError(400, 'El agente local está desactivado.', 'agent_disabled');
      const shot = await agentTools.run('screenshot');
      if (!shot.ok) throw new ApiError(500, shot.error ?? 'No pude capturar la pantalla.', 'screenshot_failed');
      const inline = shot.inline?.[0];
      sendJson(
        res,
        200,
        {
          output: shot.output,
          image: inline ? `data:${inline.mimeType ?? 'image/png'};base64,${inline.data}` : null,
        },
        corsHeaders(req),
      );
      return;
    }
    if (pathname === '/pc/open' && req.method === 'POST') {
      const body = await readJson(req);
      const result = await pc.openItem({ target: body.path, reveal: Boolean(body.reveal) });
      sendJson(res, 200, { ok: true, ...result }, corsHeaders(req));
      return;
    }
    if (pathname === '/pc/kill' && req.method === 'POST') {
      const body = await readJson(req);
      const result = await pc.killProcess({ pid: body.pid });
      log(`Proceso cerrado desde el panel: ${result.name} (${result.pid})`);
      sendJson(res, 200, { ok: true, ...result }, corsHeaders(req));
      return;
    }
    if (pathname === '/pc/lock' && req.method === 'POST') {
      const result = await pc.lockPc();
      sendJson(res, 200, { ok: true, ...result }, corsHeaders(req));
      return;
    }
    throw new ApiError(404, 'Ese recurso del panel no existe.', 'not_found');
  }

  if (pathname.startsWith('/v1/')) {
    requireAuth(req);

    if (pathname === '/v1/models' && req.method === 'GET') {
      await handleModels(req, res);
      return;
    }
    if (pathname === '/v1/usage' && req.method === 'GET') {
      await handleUsage(req, res);
      return;
    }
    if (pathname === '/v1/usage/today' && req.method === 'GET') {
      sendJson(res, 200, usageTracker.snapshot(), corsHeaders(req));
      return;
    }
    if (pathname === '/v1/agent' && req.method === 'GET') {
      await handleAgentInfo(req, res);
      return;
    }
    if (pathname === '/v1/audit' && req.method === 'GET') {
      await handleAudit(req, res);
      return;
    }
    if (pathname === '/v1/agent' && req.method === 'POST') {
      await handleAgent(req, res);
      return;
    }
    if (pathname === '/v1/agent/approve' && req.method === 'POST') {
      await handleApproval(req, res);
      return;
    }
    if (pathname === '/v1/memory') {
      await handleMemory(req, res);
      return;
    }
    if (pathname === '/v1/ui' && req.method === 'GET') {
      await handleUiGet(req, res);
      return;
    }
    if (pathname === '/v1/ui' && (req.method === 'PUT' || req.method === 'POST')) {
      await handleUiPut(req, res);
      return;
    }
    if (pathname === '/v1/ui/design' && req.method === 'POST') {
      await handleUiDesign(req, res);
      return;
    }
    if (pathname === '/v1/tasks') {
      await handleTasks(req, res);
      return;
    }
    if (pathname === '/v1/tasks/run' && req.method === 'POST') {
      await handleTaskRun(req, res);
      return;
    }
    if (pathname === '/v1/files' && req.method === 'POST') {
      await handleUpload(req, res);
      return;
    }
    if (pathname === '/v1/chat' && req.method === 'POST') {
      await handleNativeChat(req, res);
      return;
    }
    if (pathname === '/v1/chat/completions' && req.method === 'POST') {
      await handleOpenAIChat(req, res);
      return;
    }
    throw new ApiError(404, 'Endpoint no encontrado.', 'not_found');
  }

  throw new ApiError(404, 'Ruta no encontrada.', 'not_found');
}

const server = http.createServer((req, res) => {
  const t0 = Date.now();
  const requestId = randomUUID().slice(0, 8);
  res.setHeader('x-request-id', requestId);

  route(req, res)
    .catch((error) => {
      if (error instanceof ApiError && error.status === 499) {
        res.end();
        return;
      }
      if (!(error instanceof ApiError)) console.error('[ERROR]', error);
      sendError(res, req, error);
    })
    .finally(() => {
      if (!res.writableEnded) return;
      log(`${req.method} ${new URL(req.url ?? '/', 'http://localhost').pathname} ${res.statusCode} ${Date.now() - t0}ms`);
    });
});

server.on('clientError', (error, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

server.listen(config.port, config.host, () => {
  const masked = `${config.accessKey.slice(0, 10)}…${config.accessKey.slice(-4)}`;
  console.log('');
  console.log('  ╔══════════════════════════════════════════════════╗');
  console.log('  ║              MI API DE IA · GEMINI               ║');
  console.log('  ╚══════════════════════════════════════════════════╝');
  console.log('');
  console.log(`  Servidor:     http://${config.host}:${config.port}`);
  console.log(`  Interfaz web: http://${config.host}:${config.port}/`);
  if (config.host === '0.0.0.0') {
    const address = lanAddress();
    console.log(`  Otros PCs:    http://${address}:${config.port}`);
    console.log(`  Dominio:      http://sharia.${address}.sslip.io:${config.port}`);
  }
  console.log(`  Modelo:       ${defaultModel}`);
  console.log(`  Proveedores:  ${ai.names.join(', ')}`);
  console.log(`  Clave de API: ${masked}  (completa en .env)`);
  console.log(`  Límite:       ${config.rateLimitPerMin} peticiones/min por IP`);
  if (config.agentEnabled) {
    console.log(`  Agente:       activo · carpeta ${config.agentWorkdir}`);
    console.log(`  Permisos:     ${config.agentAutoApprove ? 'automático (sin preguntar)' : 'pide autorización en cada acción'}`);
  } else {
    console.log('  Agente:       desactivado');
  }
  console.log('');
  console.log('  Pulsa Ctrl+C para detener el servidor.');
  console.log('');
});

if (updater) {
  const checkSilently = () => {
    updater
      .check()
      .then((result) => {
        if (result.available) {
          log(`Actualización disponible: ${result.latestVersion} (tienes ${result.currentVersion})`);
        }
      })
      .catch(() => {
        /* Sin conexión no es un error: se reintenta en la próxima comprobación. */
      });
  };
  setTimeout(checkSilently, 8_000).unref();
  setInterval(checkSilently, config.updateCheckMinutes * 60_000).unref();
}

function shutdown(signal) {
  console.log(`\n[${signal}] Cerrando servidor…`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
