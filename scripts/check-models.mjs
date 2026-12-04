/**
 * Diagnóstico: comprueba qué modelos de tu clave responden de verdad.
 * Uso: npm run check   (o: node scripts/check-models.mjs [modelo...])
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readEnv() {
  const file = path.join(rootDir, '.env');
  const map = {};
  if (!fs.existsSync(file)) return map;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) map[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
  }
  return map;
}

const env = readEnv();
const apiKey = process.env.GEMINI_API_KEY || env.GEMINI_API_KEY;
const baseUrl = (process.env.GEMINI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '');

if (!apiKey) {
  console.error('Falta GEMINI_API_KEY en .env');
  process.exit(1);
}

async function listModels() {
  const response = await fetch(`${baseUrl}/models?pageSize=1000`, {
    headers: { 'x-goog-api-key': apiKey },
  });
  if (!response.ok) throw new Error(`No se pudo listar modelos: HTTP ${response.status}`);
  const data = await response.json();
  return (data.models ?? [])
    .filter((model) => (model.supportedGenerationMethods ?? []).includes('generateContent'))
    .map((model) => model.name.replace(/^models\//, ''));
}

async function tryModel(model) {
  const response = await fetch(`${baseUrl}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: 'Di exactamente: ok' }] }],
      generationConfig: { maxOutputTokens: 64, temperature: 0 },
    }),
    signal: AbortSignal.timeout(45_000),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    return { ok: false, status: response.status, error: data?.error?.message ?? '' };
  }
  const data = await response.json();
  const candidate = data.candidates?.[0];
  return {
    ok: true,
    text: (candidate?.content?.parts ?? []).map((part) => part.text ?? '').join('').trim(),
    finishReason: candidate?.finishReason,
  };
}

const requested = process.argv.slice(2);
const models = requested.length ? requested : await listModels();
const results = [];

const queue = [...models];
const workers = Array.from({ length: 4 }, async () => {
  while (queue.length) {
    const model = queue.shift();
    try {
      results.push({ model, ...(await tryModel(model)) });
    } catch (error) {
      results.push({ model, ok: false, error: error.message });
    }
  }
});
await Promise.all(workers);

results.sort((a, b) => a.model.localeCompare(b.model));
for (const result of results) {
  if (result.ok) {
    console.log(`  OK    ${result.model.padEnd(42)} → "${result.text.slice(0, 40)}" (${result.finishReason})`);
  } else {
    console.log(`  FALLO ${result.model.padEnd(42)} → ${result.status ?? ''} ${result.error.slice(0, 120)}`);
  }
}

const working = results.filter((result) => result.ok).map((result) => result.model);
console.log(`\n${working.length} de ${results.length} modelos responden correctamente.`);
console.log(`Recomendado para .env: DEFAULT_MODEL=${working[0] ?? 'ninguno'}`);
