/**
 * Pruebas de integración de los endpoints de memoria y tareas.
 *
 * Arranca un servidor real en un puerto aislado y con un directorio de datos
 * temporal: no toca la instalación del usuario ni necesita ningún proveedor
 * de IA.
 *
 * Uso: node test-endpoints.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sharia-endpoints-'));
const PORT = Number(process.env.TEST_ENDPOINTS_PORT ?? 8799);
const BASE = `http://127.0.0.1:${PORT}`;
const KEY = 'clave-de-pruebas-endpoints';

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

function request(pathname, { method = 'GET', body, key = KEY } = {}) {
  return fetch(BASE + pathname, {
    method,
    headers: {
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(key ? { 'x-api-key': key } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  }).then(async (response) => {
    const raw = await response.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
    return { status: response.status, data };
  });
}

let child = null;

function startServer() {
  child = spawn(process.execPath, ['src/server.mjs'], {
    cwd: rootDir,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(PORT),
      API_ACCESS_KEY: KEY,
      SHARIA_DATA_DIR: dataDir,
      AGENT_WORKDIR: path.join(dataDir, 'IA'),
      UPDATE_ENABLED: 'false',
      RATE_LIMIT_PER_MIN: '600',
      GEMINI_API_KEY: 'clave-de-pruebas',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  child.on('exit', (code) => {
    if (code !== 0 && code !== null) console.error(`[servidor] salió con ${code}\n${output}`);
  });

  return waitForServer();
}

async function waitForServer() {
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/health`);
      if (response.ok) return;
    } catch {
      /* todavía arrancando */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('El servidor de pruebas no arrancó a tiempo.');
}

async function stopServer() {
  if (!child) return;
  const current = child;
  child = null;
  await new Promise((resolve) => {
    const timer = setTimeout(() => { current.kill('SIGKILL'); resolve(); }, 5_000);
    current.once('exit', () => { clearTimeout(timer); resolve(); });
    current.kill();
  });
}

async function restartServer() {
  await stopServer();
  await startServer();
}

async function main() {
  console.log('Endpoints de memoria y tareas');

  try {
    await startServer();

    await test('la memoria exige autenticación', async () => {
      const response = await request('/v1/memory', { key: '' });
      assert.equal(response.status, 401);
    });

    let memoryId = '';

    await test('guarda un recuerdo por API', async () => {
      const response = await request('/v1/memory', {
        method: 'POST',
        body: { text: 'Mi proyecto se llama SharIA', tags: 'proyecto, pruebas' },
      });
      assert.equal(response.status, 201);
      assert.equal(response.data.text, 'Mi proyecto se llama SharIA');
      assert.ok(String(response.data.id).startsWith('mem_'));
      memoryId = response.data.id;
    });

    await test('lo devuelve en la lista y en la búsqueda', async () => {
      const list = await request('/v1/memory');
      assert.equal(list.status, 200);
      assert.ok(list.data.data.some((item) => item.id === memoryId));

      const search = await request('/v1/memory?q=proyecto');
      assert.equal(search.status, 200);
      assert.equal(search.data.data.length, 1);
      assert.equal(search.data.data[0].id, memoryId);
    });

    await test('sobrevive a un reinicio del servidor', async () => {
      await restartServer();
      const list = await request('/v1/memory');
      assert.equal(list.status, 200);
      assert.ok(list.data.data.some((item) => item.id === memoryId));
    });

    await test('borra un recuerdo y avisa si ya no existe', async () => {
      const removed = await request(`/v1/memory?id=${encodeURIComponent(memoryId)}`, { method: 'DELETE' });
      assert.equal(removed.status, 200);
      assert.equal(removed.data.ok, true);

      const again = await request(`/v1/memory?id=${encodeURIComponent(memoryId)}`, { method: 'DELETE' });
      assert.equal(again.status, 404);
    });

    await test('rechaza una programación que no entiende', async () => {
      const response = await request('/v1/tasks', {
        method: 'POST',
        body: { name: 'Mala', when: 'algún día', prompt: 'Haz algo' },
      });
      assert.equal(response.status, 400);
    });

    await test('rechaza una tarea sin prompt', async () => {
      const response = await request('/v1/tasks', {
        method: 'POST',
        body: { name: 'Vacía', when: '2030-01-01T09:00:00', prompt: '' },
      });
      assert.equal(response.status, 400);
    });

    let jobId = '';

    await test('crea una tarea de una sola vez', async () => {
      const when = new Date(Date.now() + 3_600_000).toISOString();
      const response = await request('/v1/tasks', {
        method: 'POST',
        body: { name: 'Aviso de prueba', when, prompt: 'Recuérdame revisar el correo' },
      });
      assert.equal(response.status, 201);
      assert.equal(response.data.name, 'Aviso de prueba');
      assert.equal(response.data.enabled, true);
      assert.ok(response.data.nextRunAtIso);
      assert.ok(String(response.data.id).startsWith('job_'));
      jobId = response.data.id;
    });

    await test('la lista incluye la tarea y su próxima ejecución', async () => {
      const response = await request('/v1/tasks');
      assert.equal(response.status, 200);
      const job = response.data.data.find((item) => item.id === jobId);
      assert.ok(job);
      assert.equal(job.schedule.kind, 'once');
      assert.ok(job.nextRunAtIso);
    });

    await test('pausa y reactiva la tarea', async () => {
      const paused = await request(`/v1/tasks?id=${encodeURIComponent(jobId)}`, {
        method: 'PATCH',
        body: { enabled: false },
      });
      assert.equal(paused.status, 200);
      assert.equal(paused.data.enabled, false);
      assert.equal(paused.data.nextRunAtIso, null);

      const resumed = await request(`/v1/tasks?id=${encodeURIComponent(jobId)}`, {
        method: 'PATCH',
        body: { enabled: true },
      });
      assert.equal(resumed.status, 200);
      assert.equal(resumed.data.enabled, true);
      assert.ok(resumed.data.nextRunAtIso);
    });

    await test('ejecutar una tarea inexistente devuelve 404', async () => {
      const response = await request('/v1/tasks/run', {
        method: 'POST',
        body: { id: 'job_no_existe' },
      });
      assert.equal(response.status, 404);
    });

    await test('borra la tarea de prueba', async () => {
      const removed = await request(`/v1/tasks?id=${encodeURIComponent(jobId)}`, { method: 'DELETE' });
      assert.equal(removed.status, 200);
      const list = await request('/v1/tasks');
      assert.ok(!list.data.data.some((item) => item.id === jobId));
    });

    await test('las tareas también sobreviven a un reinicio', async () => {
      const when = new Date(Date.now() + 7_200_000).toISOString();
      const created = await request('/v1/tasks', {
        method: 'POST',
        body: { name: 'Persistente', when, prompt: 'Comprueba que sigo aquí' },
      });
      assert.equal(created.status, 201);
      const id = created.data.id;

      await restartServer();

      const list = await request('/v1/tasks');
      assert.equal(list.status, 200);
      assert.ok(list.data.data.some((item) => item.id === id));
      await request(`/v1/tasks?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    });
    await test('el trabajador de servicio tiene página sin conexión', async () => {
      const response = await fetch(`${BASE}/sw.js`);
      const js = await response.text();
      assert.equal(response.status, 200);
      assert.match(js, /sharia-shell-v6/);
      assert.match(js, /Sin conexión con el PC/);
    });

    await test('la interfaz sirve estilos y scripts separados', async () => {
      const cases = [
        ['/styles.css', /text\/css/, '--bg:'],
        ['/app.js', /javascript/, 'unlimitedDialog'],
        ['/sw-register.js', /javascript/, 'serviceWorker'],
      ];
      for (const [pathname, type, token] of cases) {
        const response = await fetch(`${BASE}${pathname}`);
        const text = await response.text();
        assert.equal(response.status, 200);
        assert.match(response.headers.get('content-type') ?? '', type);
        assert.ok(text.includes(token), `${pathname} no contiene ${token}`);
      }
    });

    await test('la auditoría exige autenticación', async () => {
      const response = await request('/v1/audit', { key: '' });
      assert.equal(response.status, 401);
    });

    await test('la auditoría devuelve una lista de acciones', async () => {
      const response = await request('/v1/audit');
      assert.equal(response.status, 200);
      assert.ok(Array.isArray(response.data.entries));
    });

    await test('la personalización exige autenticación', async () => {
      const response = await request('/v1/ui', { key: '' });
      assert.equal(response.status, 401);
    });

    await test('la personalización empieza con valores seguros', async () => {
      const response = await request('/v1/ui');
      assert.equal(response.status, 200);
      assert.equal(response.data.ui.identity.name, 'SharIA');
      assert.equal(response.data.ui.persona.enabled, false);
      assert.equal(response.data.ui.menu.links.length, 4);
    });

    await test('guarda identidad, personalidad, aspecto y menú', async () => {
      const response = await request('/v1/ui', {
        method: 'PUT',
        body: {
          ui: {
            identity: { name: 'Michi', tagline: 'Gatita doméstica', welcome: '¿Miau? ¿Qué hacemos?' },
            persona: { enabled: true, prompt: 'Habla como un gatito y termina con miau.', preset: 'gatito' },
            theme: { accent: '#7C5CFF', glow: 80, brightness: 30, radius: 20, density: 'compacta', width: 300 },
            typography: { font: 'serif', size: 17, line: 1.8 },
            background: { opacity: 60, blur: 5, dim: 70, fit: 'contain', position: 'top' },
            assistant: {
              temperature: 1.2,
              maxTokens: 1600,
              voice: true,
              sound: true,
              notify: true,
              suggestions: false,
              responseLength: 'detallada',
              emojis: 'pocos',
            },
            menu: {
              newChat: false,
              links: [
                { id: 'personalizar', label: 'Mi estudio' },
                { id: 'memoria', label: 'Recuerdos', visible: false },
              ],
            },
          },
        },
      });
      assert.equal(response.status, 200);
      assert.equal(response.data.ui.identity.name, 'Michi');
      assert.equal(response.data.ui.theme.accent, '#7c5cff');
      assert.equal(response.data.ui.persona.enabled, true);
      assert.match(response.data.ui.persona.prompt, /gatito/);
      assert.equal(response.data.ui.menu.newChat, false);
      assert.equal(response.data.ui.menu.links[0].id, 'personalizar');
      assert.equal(response.data.ui.menu.links[1].visible, false);
      assert.equal(response.data.ui.background.opacity, 60);
      assert.equal(response.data.ui.background.fit, 'contain');
      assert.equal(response.data.ui.assistant.responseLength, 'detallada');
      assert.equal(response.data.ui.assistant.temperature, 1.2);
      assert.equal(response.data.ui.assistant.suggestions, false);
    });

    await test('ui.json queda escrito en la carpeta de datos', async () => {
      const file = path.join(dataDir, 'ui.json');
      assert.ok(fs.existsSync(file));
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.equal(saved.identity.name, 'Michi');
    });

    await test('la personalización sobrevive a un reinicio', async () => {
      await restartServer();
      const response = await request('/v1/ui');
      assert.equal(response.status, 200);
      assert.equal(response.data.ui.identity.name, 'Michi');
      assert.equal(response.data.ui.typography.font, 'serif');
      assert.equal(response.data.ui.menu.links[0].label, 'Mi estudio');
    });

    await test('descarta avatares que no son imágenes', async () => {
      const response = await request('/v1/ui', {
        method: 'PUT',
        body: {
          ui: {
            identity: { name: 'Michi', avatar: 'data:text/html;base64,PHNjcmlwdD4=' },
            theme: { customCss: '@import url("http://malo"); body{}' },
          },
        },
      });
      assert.equal(response.status, 200);
      assert.equal(response.data.ui.identity.avatar, '');
      assert.equal(response.data.ui.theme.customCss.includes('@import'), false);
    });

    await test('el diseñador exige una idea o una foto', async () => {
      const response = await request('/v1/ui/design', { method: 'POST', body: {} });
      assert.equal(response.status, 400);
    });

    await test('el diseñador exige autenticación', async () => {
      const response = await request('/v1/ui/design', { method: 'POST', key: '', body: { message: 'algo' } });
      assert.equal(response.status, 401);
    });
  } finally {
    await stopServer();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  console.log(`\n${passed} pruebas correctas, ${failures.length} fallidas.`);
  if (failures.length) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
