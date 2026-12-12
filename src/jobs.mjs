/**
 * Tareas programadas y trabajos en segundo plano.
 *
 * Un trabajo guarda un prompt que SharIA ejecutará sola cuando llegue la hora,
 * aunque el usuario haya cerrado la pestaña. Se guardan en disco y sobreviven
 * a reinicios. Las acciones peligrosas se deniegan: una tarea desatendida no
 * puede apagar el equipo ni borrar archivos sin que nadie lo confirme.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const FIELD_RANGES = [
  { min: 0, max: 59 }, // minuto
  { min: 0, max: 23 }, // hora
  { min: 1, max: 31 }, // día del mes
  { min: 1, max: 12 }, // mes
  { min: 0, max: 7 }, // día de la semana (0 y 7 = domingo)
];

function parseField(field, index) {
  const { min, max } = FIELD_RANGES[index];
  const values = new Set();

  for (const part of String(field).split(',')) {
    if (!part) throw new Error(`Campo de programación vacío: ${field}`);
    const [range, stepRaw] = part.split('/');
    const step = stepRaw === undefined ? 1 : Number(stepRaw);
    if (!Number.isInteger(step) || step < 1) {
      throw new Error(`Paso no válido en la programación: ${part}`);
    }

    let start = min;
    let end = max;
    if (range !== '*') {
      const [a, b] = range.split('-');
      start = Number(a);
      end = b === undefined ? start : Number(b);
      if (!Number.isInteger(start) || !Number.isInteger(end)) {
        throw new Error(`Valor no válido en la programación: ${part}`);
      }
    }
    if (start < min || end > max || start > end) {
      throw new Error(`Valor fuera de rango (${min}-${max}): ${part}`);
    }

    for (let value = start; value <= end; value += step) {
      if (index === 4 && value === 7) values.add(0);
      else values.add(value);
    }
  }

  return values;
}

export function compileCron(expression) {
  const fields = String(expression ?? '').trim().split(/\s+/);
  if (fields.length !== 5) {
    throw new Error('La programación debe tener 5 campos: minuto hora día mes día-semana (ejemplo: 0 9 * * 1).');
  }
  return fields.map((field, index) => parseField(field, index));
}

function cronMatches(compiled, date) {
  const [minutes, hours, days, months, weekdays] = compiled;
  return (
    minutes.has(date.getMinutes()) &&
    hours.has(date.getHours()) &&
    days.has(date.getDate()) &&
    months.has(date.getMonth() + 1) &&
    weekdays.has(date.getDay())
  );
}

/** Siguiente minuto que cumple el cron, o null si no llega en un año. */
export function nextCronAt(expression, fromMs = Date.now()) {
  const compiled = compileCron(expression);
  const cursor = new Date(fromMs);
  cursor.setSeconds(0, 0);
  cursor.setMinutes(cursor.getMinutes() + 1);
  const limit = 366 * 24 * 60;

  for (let i = 0; i < limit; i += 1) {
    if (cronMatches(compiled, cursor)) return cursor.getTime();
    cursor.setTime(cursor.getTime() + 60_000);
  }
  return null;
}

function parseWhen(when, now = Date.now()) {
  const raw = String(when ?? '').trim();
  if (!raw) throw new Error('Falta la fecha o la programación.');

  if (raw.split(/\s+/).length === 5 && /^[\d*/,-]+(\s+[\d*/,-]+){4}$/.test(raw)) {
    const next = nextCronAt(raw, now);
    if (!next) throw new Error('Esa programación no se repite nunca.');
    return { kind: 'cron', expr: raw, nextRunAt: next };
  }

  const at = Date.parse(raw);
  if (!Number.isFinite(at)) {
    throw new Error('No entiendo la fecha. Usa una fecha ISO (2026-12-24T09:00) o un cron de 5 campos (0 9 * * 1).');
  }
  if (at <= now + 5_000) throw new Error('La fecha indicada ya pasó.');
  return { kind: 'once', at, nextRunAt: at };
}

function clip(text, max = 1500) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

export class JobStore {
  constructor({ file, run, max = 50, now = () => Date.now(), log = () => {} } = {}) {
    if (!file) throw new Error('Falta la ruta del archivo de tareas.');
    if (typeof run !== 'function') throw new Error('Falta la función que ejecuta las tareas.');
    this.file = file;
    this.run = run;
    this.max = max;
    this.now = now;
    this.log = log;
    this.jobs = [];
    this.running = false;
    this.timer = null;
    this.load();
  }

  load() {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.jobs = Array.isArray(data?.jobs) ? data.jobs.filter((job) => job?.id && job?.prompt) : [];
    } catch {
      this.jobs = [];
    }

    for (const job of this.jobs) {
      if (job.schedule?.kind === 'cron') {
        const next = nextCronAt(job.schedule.expr, this.now());
        job.schedule.nextRunAt = next;
        job.nextRunAt = next;
        if (job.enabled && !next) job.enabled = false;
      } else if (job.schedule?.kind === 'once' && job.enabled && job.schedule.at <= this.now()) {
        // La hora pasó mientras el equipo estaba apagado: no se ejecuta a destiempo.
        job.enabled = false;
        job.nextRunAt = null;
        job.lastError = 'La hora pasó con el equipo apagado; no se ejecutó.';
      }
    }
    this.save();
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), jobs: this.jobs }, null, 2),
      'utf8',
    );
    fs.renameSync(tmp, this.file);
  }

  create({ name, when, prompt }) {
    const text = String(prompt ?? '').trim();
    if (text.length < 3) throw new Error('La tarea necesita un prompt.');
    if (this.jobs.length >= this.max) throw new Error(`Ya hay ${this.max} tareas programadas.`);

    const schedule = parseWhen(when, this.now());
    const job = {
      id: `job_${randomUUID().slice(0, 8)}`,
      name: String(name ?? '').trim().slice(0, 80) || 'Tarea programada',
      prompt: text.slice(0, 4000),
      schedule,
      nextRunAt: schedule.nextRunAt,
      enabled: true,
      createdAt: new Date(this.now()).toISOString(),
      lastRunAt: null,
      lastError: '',
      runCount: 0,
      history: [],
    };
    this.jobs.unshift(job);
    this.save();
    return job;
  }

  list() {
    return [...this.jobs].sort((a, b) => {
      if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
      return (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity);
    });
  }

  get(id) {
    return this.jobs.find((job) => job.id === id) ?? null;
  }

  remove(id) {
    const before = this.jobs.length;
    this.jobs = this.jobs.filter((job) => job.id !== id);
    if (this.jobs.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  setEnabled(id, enabled) {
    const job = this.get(id);
    if (!job) return null;
    job.enabled = Boolean(enabled);
    if (job.enabled && job.schedule.kind === 'cron') {
      job.nextRunAt = nextCronAt(job.schedule.expr, this.now());
    } else if (job.enabled && job.schedule.kind === 'once') {
      // Reactivar una tarea puntual solo tiene sentido si su hora no pasó.
      job.nextRunAt = job.schedule.at > this.now() ? job.schedule.at : null;
      if (!job.nextRunAt) job.enabled = false;
    }
    if (!job.enabled) job.nextRunAt = null;
    this.save();
    return job;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => {
      this.tick().catch((error) => this.log(`[tareas] ${error.message}`));
    }, 30_000);
    this.timer.unref?.();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const now = this.now();
      const due = this.jobs.filter(
        (job) => job.enabled && job.nextRunAt && job.nextRunAt <= now + 30_000,
      );
      for (const job of due) {
        await this.execute(job, { manual: false });
      }
    } finally {
      this.running = false;
    }
  }

  /** Ejecuta una tarea ahora mismo (desde el panel o el agente). */
  async runNow(id) {
    const job = this.get(id);
    if (!job) return null;
    return this.execute(job, { manual: true });
  }

  async execute(job, { manual = false } = {}) {
    job.lastRunAt = new Date(this.now()).toISOString();
    job.runCount += 1;
    let ok = false;
    let text = '';

    try {
      const result = await this.run(job, { manual });
      text = result?.text ?? String(result ?? '');
      ok = true;
      job.lastError = '';
    } catch (error) {
      text = `Error: ${error?.message ?? String(error)}`;
      job.lastError = text;
    }

    job.history.unshift({
      at: new Date(this.now()).toISOString(),
      ok,
      text: clip(text),
      manual,
    });
    job.history = job.history.slice(0, 5);

    if (job.schedule.kind === 'cron') {
      job.nextRunAt = nextCronAt(job.schedule.expr, this.now());
      if (!job.nextRunAt) job.enabled = false;
    } else {
      job.enabled = false;
      job.nextRunAt = null;
    }
    this.save();
    return { ok, text, job };
  }
}

/* ------------------------------------------------------------------ */
/*  Herramientas del agente                                            */
/* ------------------------------------------------------------------ */

export const JOB_DECLARATIONS = [
  {
    name: 'schedule_task',
    description:
      'Programa una tarea para que SharIA la ejecute sola más tarde, aunque cierres la pestaña. Usa una fecha ISO (2026-12-24T09:00) o un cron de 5 campos (0 9 * * 1 = lunes a las 9). Las acciones peligrosas se deniegan en segundo plano.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Nombre corto de la tarea.' },
        when: { type: 'STRING', description: 'Fecha ISO o cron de 5 campos.' },
        prompt: { type: 'STRING', description: 'Lo que debe hacer cuando llegue la hora.' },
      },
      required: ['when', 'prompt'],
    },
  },
  {
    name: 'list_tasks',
    description: 'Lista las tareas programadas con su próxima ejecución y estado.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'cancel_task',
    description: 'Cancela una tarea programada por su id.',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Id de la tarea, por ejemplo job_a1b2c3d4.' },
      },
      required: ['id'],
    },
  },
];

function formatWhen(timestamp) {
  if (!timestamp) return 'sin próxima ejecución';
  return new Intl.DateTimeFormat('es-ES', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(timestamp));
}

export function createJobHandlers(store) {
  return {
    schedule_task: ({ name, when, prompt } = {}) => {
      const job = store.create({ name, when, prompt });
      return `Tarea ${job.id} creada: «${job.name}». Próxima ejecución: ${formatWhen(job.nextRunAt)}.`;
    },
    list_tasks: () => {
      const jobs = store.list();
      if (!jobs.length) return 'No hay tareas programadas.';
      return jobs
        .map(
          (job) =>
            `${job.id} · ${job.name} · ${job.enabled ? formatWhen(job.nextRunAt) : 'desactivada'}` +
            (job.lastError ? ` · último error: ${job.lastError}` : ''),
        )
        .join('\n');
    },
    cancel_task: ({ id } = {}) => {
      const removed = store.remove(String(id ?? '').trim());
      return removed ? `Tarea ${id} cancelada.` : `No existe la tarea ${id}.`;
    },
  };
}
