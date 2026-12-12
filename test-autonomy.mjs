/**
 * Pruebas de memoria persistente y tareas programadas.
 * Usan un directorio temporal: no tocan los datos reales.
 *
 * Uso: node test-autonomy.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MemoryStore, createMemoryHandlers } from './src/memory.mjs';
import {
  JobStore,
  compileCron,
  createJobHandlers,
  nextCronAt,
} from './src/jobs.mjs';

let passed = 0;
const failures = [];

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok  ${name}`);
  } catch (error) {
    failures.push({ name, error });
    console.error(`  FALLO  ${name}: ${error.message}`);
  }
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharia-autonomia-'));
const memoryFile = path.join(dir, 'memory.json');
const jobsFile = path.join(dir, 'jobs.json');

async function main() {
  console.log('Memoria persistente');

  await test('guarda, busca y deduplica recuerdos', () => {
    const store = new MemoryStore({ file: memoryFile });
    store.add('El usuario se llama Ángel', { tags: 'nombre, personal' });
    store.add('Prefiere respuestas cortas', { tags: ['estilo'] });
    const repeated = store.add('El usuario se llama Ángel', { tags: 'otra' });

    assert.equal(store.list().length, 2);
    assert.equal(repeated.tags.includes('otra'), true);
    assert.equal(store.list({ query: 'ángel' }).length, 1);
    assert.equal(store.list({ query: 'cortas' })[0].text, 'Prefiere respuestas cortas');
  });

  await test('sobrevive a reinicios', () => {
    const reloaded = new MemoryStore({ file: memoryFile });
    assert.equal(reloaded.list().length, 2);
    assert.match(reloaded.systemBlock({ query: 'nombre' }), /Ángel/);
  });

  await test('las herramientas de memoria funcionan', () => {
    const store = new MemoryStore({ file: memoryFile });
    const handlers = createMemoryHandlers(store);
    const saved = handlers.memory_save({ text: 'Trabaja en un proyecto llamado SharIA' });
    assert.match(saved, /SharIA/);
    const found = handlers.memory_search({ query: 'proyecto' });
    assert.match(found, /mem_/);
    const id = found.split(':')[0].trim();
    assert.match(handlers.memory_delete({ id }), /borrado/);
    assert.doesNotMatch(handlers.memory_search({ query: 'proyecto' }), /SharIA/);
  });

  console.log('Tareas programadas');

  await test('interpreta cron de 5 campos', () => {
    const compiled = compileCron('0 9 * * 1');
    assert.equal(compiled[0].has(0), true);
    assert.equal(compiled[1].has(9), true);
    assert.equal(compiled[4].has(1), true);
  });

  await test('calcula la próxima ejecución de un cron', () => {
    const from = new Date('2026-12-11T10:30:00');
    const next = nextCronAt('0 9 * * 1', from.getTime());
    const date = new Date(next);
    assert.equal(date.getDay(), 1);
    assert.equal(date.getHours(), 9);
    assert.equal(date.getMinutes(), 0);
    assert.ok(next > from.getTime());
  });

  await test('rechaza programaciones imposibles', () => {
    assert.throws(() => compileCron('0 9 * *'), /5 campos/);
    assert.throws(() => compileCron('90 9 * * *'), /fuera de rango/);
  });

  await test('crea una tarea de una sola vez y la desactiva al ejecutarse', async () => {
    const calls = [];
    const store = new JobStore({
      file: jobsFile,
      run: async (job) => {
        calls.push(job.prompt);
        return { text: 'hecho' };
      },
      now: () => Date.parse('2026-12-11T10:00:00'),
    });

    const job = store.create({
      name: 'Aviso',
      when: '2026-12-11T11:00:00',
      prompt: 'Recuérdame beber agua',
    });

    assert.equal(store.list().length, 1);
    assert.equal(job.enabled, true);

    const result = await store.runNow(job.id);
    assert.equal(result.ok, true);
    assert.equal(result.text, 'hecho');
    assert.equal(calls[0], 'Recuérdame beber agua');

    const after = store.get(job.id);
    assert.equal(after.enabled, false);
    assert.equal(after.nextRunAt, null);
    assert.equal(after.runCount, 1);
    assert.equal(after.history.length, 1);
  });

  await test('una tarea cron sigue activa tras ejecutarse', async () => {
    const store = new JobStore({
      file: path.join(dir, 'jobs-cron.json'),
      run: async () => ({ text: 'ok' }),
      now: () => Date.parse('2026-12-11T10:00:00'),
    });
    const job = store.create({ name: 'Diaria', when: '0 9 * * *', prompt: 'Resume el día' });
    await store.runNow(job.id);
    const after = store.get(job.id);
    assert.equal(after.enabled, true);
    assert.ok(after.nextRunAt > Date.parse('2026-12-11T10:00:00'));
  });

  await test('las tareas sobreviven a reinicios sin ejecutarse tarde', () => {
    const file = path.join(dir, 'jobs-reinicio.json');
    const first = new JobStore({
      file,
      run: async () => ({ text: 'ok' }),
      now: () => Date.parse('2026-12-11T10:00:00'),
    });
    const job = first.create({
      name: 'Puntual',
      when: '2026-12-11T10:30:00',
      prompt: 'Algo',
    });

    const second = new JobStore({
      file,
      run: async () => ({ text: 'ok' }),
      now: () => Date.parse('2026-12-11T12:00:00'),
    });
    const reloaded = second.get(job.id);
    assert.equal(reloaded.enabled, false);
    assert.match(reloaded.lastError, /equipo apagado/);
  });

  await test('reactivar una tarea puntual futura recupera su hora', () => {
    const store = new JobStore({
      file: path.join(dir, 'jobs-reactivar.json'),
      run: async () => ({ text: 'ok' }),
      now: () => Date.parse('2026-12-11T10:00:00'),
    });
    const job = store.create({ name: 'Futura', when: '2026-12-11T11:00:00', prompt: 'Algo' });
    store.setEnabled(job.id, false);
    const resumed = store.setEnabled(job.id, true);
    assert.equal(resumed.enabled, true);
    assert.equal(resumed.nextRunAt, Date.parse('2026-12-11T11:00:00'));
  });

  await test('las herramientas de tareas crean, listan y cancelan', () => {
    const store = new JobStore({
      file: path.join(dir, 'jobs-tools.json'),
      run: async () => ({ text: 'ok' }),
      now: () => Date.parse('2026-12-11T10:00:00'),
    });
    const handlers = createJobHandlers(store);
    const created = handlers.schedule_task({
      name: 'Prueba',
      when: '2026-12-11T11:00:00',
      prompt: 'Haz algo útil',
    });
    const match = created.match(/job_[a-z0-9]+/);
    assert.ok(match);
    assert.match(handlers.list_tasks(), /Prueba/);
    assert.match(handlers.cancel_task({ id: match[0] }), /cancelada/);
    assert.match(handlers.list_tasks(), /No hay tareas/);
  });

  await test('una tarea fallida guarda el error y no rompe el planificador', async () => {
    const store = new JobStore({
      file: path.join(dir, 'jobs-error.json'),
      run: async () => {
        throw new Error('sin conexión');
      },
      now: () => Date.parse('2026-12-11T10:00:00'),
    });
    const job = store.create({ name: 'Falla', when: '2026-12-11T11:00:00', prompt: 'Algo' });
    const result = await store.runNow(job.id);
    assert.equal(result.ok, false);
    assert.match(result.job.lastError, /sin conexión/);
    assert.equal(result.job.enabled, false);
  });

  fs.rmSync(dir, { recursive: true, force: true });

  console.log('');
  console.log(`Resultado: ${passed} correctos, ${failures.length} fallos`);
  if (failures.length) {
    for (const failure of failures) console.error(`\n${failure.name}\n${failure.error.stack}`);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(`Error inesperado: ${error.stack || error.message}`);
  process.exitCode = 1;
});
