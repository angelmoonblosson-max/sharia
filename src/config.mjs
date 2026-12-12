import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envPath = path.join(rootDir, '.env');

/** Parser .env mínimo, sin dependencias. No sobrescribe variables ya presentes. */
function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  const raw = fs.readFileSync(file, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

loadEnvFile(envPath);

const int = (name, fallback, min = 0) => {
  const n = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) && n >= min ? n : fallback;
};

const thinkingBudget = Number.parseInt(process.env.THINKING_BUDGET ?? '0', 10);

const str = (name, fallback) => (process.env[name] ?? '').trim() || fallback;

const bool = (name, fallback) => {
  const raw = (process.env[name] ?? '').trim().toLowerCase();
  if (!raw) return fallback;
  return ['1', 'true', 'si', 'sí', 'yes', 'on'].includes(raw);
};

const csv = (name, fallback = '') =>
  str(name, fallback)
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);

/* --- Proveedor de IA: Gemini, OpenAI-compatible, Ollama o automático --- */
const aiProvider = (() => {
  const raw = str('AI_PROVIDER', 'auto').toLowerCase();
  return ['gemini', 'openai', 'ollama', 'auto'].includes(raw) ? raw : 'auto';
})();
const openaiModel = str('OPENAI_MODEL', 'gpt-4o-mini');
const ollamaModel = str('OLLAMA_MODEL', 'llama3.1:8b');
const envDefaultModel = (process.env.DEFAULT_MODEL ?? '').trim();
const envFastModel = (process.env.FAST_MODEL ?? '').trim();
// Si se elige un proveedor que no es Gemini, mandan OPENAI_MODEL / OLLAMA_MODEL
// (DEFAULT_MODEL y FAST_MODEL del .env son de Gemini y no aplican).
const defaultModel =
  aiProvider === 'openai'
    ? openaiModel
    : aiProvider === 'ollama'
      ? ollamaModel
      : envDefaultModel || 'gemini-2.5-flash';
const fastModel =
  aiProvider === 'openai' || aiProvider === 'ollama'
    ? ''
    : envFastModel || 'gemini-3.5-flash-lite';
const fallbackModels =
  aiProvider === 'openai' ? csv('OPENAI_FALLBACK_MODELS') : aiProvider === 'ollama' ? [] : csv('FALLBACK_MODELS');

/**
 * Carpeta de datos que sobrevive a las actualizaciones (logs, uso, respaldos).
 * No se usa la carpeta de la app porque el instalador la reemplaza.
 */
const dataDir = path.resolve(
  str(
    'SHARIA_DATA_DIR',
    process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA || os.homedir(), 'SharIA')
      : path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), '.local', 'state'), 'SharIA'),
  ),
);

export const config = {
  rootDir,
  envPath,
  dataDir,
  host: str('HOST', '127.0.0.1'),
  port: int('PORT', 8787, 1),
  geminiApiKey: str('GEMINI_API_KEY', ''),
  geminiBaseUrl: str('GEMINI_BASE_URL', 'https://generativelanguage.googleapis.com/v1beta'),
  accessKey: str('API_ACCESS_KEY', ''),
  aiProvider,
  openaiApiKey: str('OPENAI_API_KEY', ''),
  openaiBaseUrl: str('OPENAI_BASE_URL', 'https://api.openai.com/v1'),
  openaiModel,
  openaiFallbackModels: csv('OPENAI_FALLBACK_MODELS'),
  openaiStreamUsage: bool('OPENAI_STREAM_USAGE', false),
  groqApiKey: str('GROQ_API_KEY', ''),
  groqBaseUrl: str('GROQ_BASE_URL', 'https://api.groq.com/openai/v1'),
  groqModel: str('GROQ_MODEL', 'llama-3.3-70b-versatile'),
  ollamaEnabled: bool('OLLAMA_ENABLED', true),
  ollamaBaseUrl: str('OLLAMA_BASE_URL', 'http://127.0.0.1:11434/v1'),
  ollamaModel,
  defaultModel,
  // Modelo ligero para charla y preguntas simples (menos latencia).
  fastModel,
  // 0 = sin razonamiento interno, -1 = dinámico (más lento, más "pensado")
  defaultThinkingBudget: Number.isFinite(thinkingBudget) ? thinkingBudget : 0,
  fallbackModels,
  rateLimitPerMin: int('RATE_LIMIT_PER_MIN', 60, 1),
  requestTimeoutMs: int('REQUEST_TIMEOUT_MS', 120_000, 1_000),
  maxBodyBytes: int('MAX_BODY_BYTES', 1_048_576, 1_024),
  sessionTtlMs: int('SESSION_TTL_MIN', 60, 1) * 60_000,
  maxSessions: int('MAX_SESSIONS', 200, 1),
  corsOrigin: str('CORS_ORIGIN', '*'),

  /* --- Agente local (control del PC, confinado a una carpeta) --- */
  agentEnabled: bool('AGENT_ENABLED', true),
  agentWorkdir: path.resolve(str('AGENT_WORKDIR', path.join(os.homedir(), 'IA'))),
  // true = actúa sin pedir permiso; false = cada acción requiere autorización.
  agentAutoApprove: bool('AGENT_AUTO_APPROVE', false),
  agentAllowShell: bool('AGENT_ALLOW_SHELL', true),
  agentAllowInput: bool('AGENT_ALLOW_INPUT', true),
  agentMaxSteps: int('AGENT_MAX_STEPS', 24, 1),
  agentThinkingBudget: int('AGENT_THINKING_BUDGET', 0, -1),
  // Las herramientas de solo lectura no piden permiso aunque estés en modo Preguntar.
  agentAutoLowRisk: bool('AGENT_AUTO_LOW_RISK', true),
  agentApprovalTimeoutMs: int('AGENT_APPROVAL_TIMEOUT_MIN', 10, 1) * 60_000,
  uploadMaxBytes: int('UPLOAD_MAX_BYTES', 25 * 1024 * 1024, 1_024),

  /* --- Uso y coste estimado (precios en USD por millón de tokens) --- */
  priceInputPerM: Number.parseFloat(process.env.PRICE_INPUT_PER_M ?? '0.30') || 0,
  priceOutputPerM: Number.parseFloat(process.env.PRICE_OUTPUT_PER_M ?? '2.50') || 0,
  dailyTokenLimit: int('DAILY_TOKEN_LIMIT', 0, 0),

  /* --- Actualizaciones --- */
  updateEnabled: bool('UPDATE_ENABLED', true),
  updateRepo: str('UPDATE_REPO', 'angelmoonblosson-max/sharia'),
  updateChannel: str('UPDATE_CHANNEL', 'stable').toLowerCase() === 'beta' ? 'beta' : 'stable',
  updateCheckMinutes: int('UPDATE_CHECK_MINUTES', 360, 5),
};

/**
 * Deja el archivo .env listo para usar. Si falta la clave de acceso de la API,
 * genera una aleatoria y la guarda (así la API nunca queda abierta por defecto).
 */
export function ensureEnvFile() {
  const generatedKey = `sk-local-${randomBytes(24).toString('base64url')}`;
  const geminiKey = process.env.GEMINI_API_KEY || '';

  if (!fs.existsSync(envPath)) {
    const content = [
      '# Archivo de secretos. NO lo compartas ni lo subas a un repositorio.',
      `GEMINI_API_KEY=${geminiKey}`,
      `API_ACCESS_KEY=${generatedKey}`,
      'HOST=127.0.0.1',
      'PORT=8787',
      '# Proveedor de IA: auto (Gemini y, si falla, el resto), gemini, openai u ollama.',
      'AI_PROVIDER=auto',
      '# Alternativa compatible con OpenAI (OpenAI, Groq, LM Studio, OpenRouter...).',
      '# OPENAI_API_KEY=',
      '# OPENAI_BASE_URL=https://api.openai.com/v1',
      '# OPENAI_MODEL=gpt-4o-mini',
      '# GROQ_API_KEY=',
      '# Ollama local (sin internet ni cuota).',
      '# OLLAMA_BASE_URL=http://127.0.0.1:11434/v1',
      '# OLLAMA_MODEL=llama3.1:8b',
      'DEFAULT_MODEL=gemini-2.5-flash',
      'RATE_LIMIT_PER_MIN=60',
      'REQUEST_TIMEOUT_MS=120000',
      'MAX_BODY_BYTES=1048576',
      'SESSION_TTL_MIN=60',
      'MAX_SESSIONS=200',
      'CORS_ORIGIN=*',
      '# Agente local: trabaja SOLO dentro de esta carpeta.',
      `AGENT_WORKDIR=${path.join(os.homedir(), 'IA')}`,
      'AGENT_ENABLED=true',
      'AGENT_AUTO_APPROVE=false',
      'AGENT_ALLOW_SHELL=true',
      'AGENT_MAX_STEPS=10',
      '',
    ].join('\n');
    fs.writeFileSync(envPath, content, { mode: 0o600 });
    process.env.API_ACCESS_KEY ||= generatedKey;
    return { created: true, geminiKey };
  }

  if (!process.env.API_ACCESS_KEY) {
    fs.appendFileSync(envPath, `\nAPI_ACCESS_KEY=${generatedKey}\n`);
    process.env.API_ACCESS_KEY = generatedKey;
    return { created: false, geminiKey, accessKeyGenerated: true };
  }

  return { created: false, geminiKey };
}
