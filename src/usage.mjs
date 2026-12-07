/**
 * Contador de tokens por día. Guarda un JSON pequeño en la carpeta de datos
 * para que el panel pueda mostrar el consumo y el coste estimado.
 */
import fs from 'node:fs';
import path from 'node:path';

function emptyDay() {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0, requests: 0, models: {} };
}

function dayKey(timestamp) {
  const date = new Date(timestamp);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function createUsageTracker({
  file,
  now = Date.now,
  inputPricePerM = 0.30,
  outputPricePerM = 2.50,
  dailyTokenLimit = 0,
  keepDays = 60,
} = {}) {
  let data = { days: {} };

  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (raw && typeof raw === 'object' && raw.days && typeof raw.days === 'object') {
      data = raw;
    }
  } catch {
    /* Primer arranque o archivo corrupto: se empieza de cero. */
  }

  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const days = Object.entries(data.days)
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-keepDays);
      data.days = Object.fromEntries(days);
      fs.writeFileSync(file, JSON.stringify(data), 'utf8');
    } catch {
      /* Sin permisos de escritura: el contador sigue en memoria. */
    }
  }

  function costFor(promptTokens, completionTokens) {
    return (promptTokens / 1_000_000) * inputPricePerM +
      (completionTokens / 1_000_000) * outputPricePerM;
  }

  function record({ model = '', usage } = {}) {
    if (!usage) return;
    const promptTokens = Number(usage.promptTokens) || 0;
    const completionTokens = Number(usage.completionTokens) || 0;
    if (!promptTokens && !completionTokens) return;

    const key = dayKey(now());
    const day = data.days[key] ?? emptyDay();
    data.days[key] = day;
    day.promptTokens += promptTokens;
    day.completionTokens += completionTokens;
    day.totalTokens += promptTokens + completionTokens;
    day.requests += 1;

    const name = model || 'desconocido';
    const modelStats = day.models[name] ?? { promptTokens: 0, completionTokens: 0, requests: 0 };
    day.models[name] = modelStats;
    modelStats.promptTokens += promptTokens;
    modelStats.completionTokens += completionTokens;
    modelStats.requests += 1;

    save();
  }

  function todayTotal() {
    return data.days[dayKey(now())]?.totalTokens ?? 0;
  }

  function snapshot() {
    const todayKey = dayKey(now());
    const today = data.days[todayKey] ?? emptyDay();
    const last7Days = Object.entries(data.days)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-7)
      .map(([day, stats]) => ({
        day,
        promptTokens: stats.promptTokens,
        completionTokens: stats.completionTokens,
        totalTokens: stats.totalTokens,
        requests: stats.requests,
        costUsd: costFor(stats.promptTokens, stats.completionTokens),
      }));

    return {
      today: {
        day: todayKey,
        ...today,
        costUsd: costFor(today.promptTokens, today.completionTokens),
      },
      last7Days,
      prices: {
        inputPerMillion: inputPricePerM,
        outputPerMillion: outputPricePerM,
        currency: 'USD',
      },
      dailyLimit: dailyTokenLimit,
      remaining: dailyTokenLimit > 0 ? Math.max(0, dailyTokenLimit - today.totalTokens) : null,
    };
  }

  return { record, snapshot, todayTotal };
}
