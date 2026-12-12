/**
 * Pruebas del adaptador OpenAI-compatible y del enrutador de proveedores.
 * No usan red externa: el "proveedor" es un servidor HTTP local de prueba.
 *
 * Uso: node test-providers.mjs
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { ApiError } from './src/gemini.mjs';
import {
  OpenAiCompatClient,
  normalizeSchema,
  openAiText,
  toOpenAiMessages,
  toOpenAiTools,
} from './src/providers/openai-compat.mjs';
import { ProviderRouter, isFallbackError } from './src/providers/router.mjs';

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

function startServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, base: `http://127.0.0.1:${port}/v1` });
    });
  });
}

function sse(res, chunks) {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  for (const chunk of chunks) res.write(`data: ${JSON.stringify(chunk)}\n\n`);
  res.write('data: [DONE]\n\n');
  res.end();
}

async function main() {
  console.log('Adaptador OpenAI-compatible');

  await test('normaliza tipos en mayúsculas de Gemini a minúsculas', () => {
    const schema = normalizeSchema({
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING' },
        options: {
          type: 'OBJECT',
          properties: { deep: { type: 'BOOLEAN' } },
        },
        tags: { type: 'ARRAY', items: { type: 'STRING' } },
      },
    });
    assert.equal(schema.type, 'object');
    assert.equal(schema.properties.path.type, 'string');
    assert.equal(schema.properties.options.type, 'object');
    assert.equal(schema.properties.options.properties.deep.type, 'boolean');
    assert.equal(schema.properties.tags.items.type, 'string');
  });

  await test('convierte declaraciones a herramientas de OpenAI', () => {
    const tools = toOpenAiTools([
      {
        name: 'read_file',
        description: 'Lee un archivo',
        parameters: { type: 'OBJECT', properties: { path: { type: 'STRING' } }, required: ['path'] },
      },
    ]);
    assert.equal(tools.length, 1);
    assert.equal(tools[0].type, 'function');
    assert.equal(tools[0].function.name, 'read_file');
    assert.equal(tools[0].function.parameters.type, 'object');
    assert.equal(tools[0].function.parameters.properties.path.type, 'string');
  });

  await test('toOpenAiTools devuelve undefined sin declaraciones', () => {
    assert.equal(toOpenAiTools([]), undefined);
    assert.equal(toOpenAiTools(null), undefined);
  });

  await test('traduce historial con llamada y resultado emparejados por id', () => {
    const messages = toOpenAiMessages(
      [
        { role: 'user', parts: [{ text: 'Abre el archivo' }] },
        {
          role: 'model',
          parts: [{ functionCall: { name: 'read_file', args: { path: 'a.txt' }, id: 'call_1' } }],
        },
        {
          role: 'user',
          parts: [
            { functionResponse: { name: 'read_file', id: 'call_1', response: { ok: true, output: 'hola' } } },
          ],
        },
      ],
      ['Eres SharIA'],
    );

    assert.equal(messages[0].role, 'system');
    assert.equal(messages[0].content, 'Eres SharIA');
    assert.equal(messages[1].role, 'user');
    assert.equal(messages[2].role, 'assistant');
    assert.equal(messages[2].tool_calls[0].id, 'call_1');
    assert.equal(messages[2].tool_calls[0].function.name, 'read_file');
    assert.equal(messages[3].role, 'tool');
    assert.equal(messages[3].tool_call_id, 'call_1');
    assert.deepEqual(JSON.parse(messages[3].content), { ok: true, output: 'hola' });
  });

  await test('empareja por nombre si el historial no trae id', () => {
    const messages = toOpenAiMessages([
      { role: 'model', parts: [{ functionCall: { name: 'turn_on', args: {} } }] },
      { role: 'user', parts: [{ functionResponse: { name: 'turn_on', response: { ok: true } } }] },
    ]);
    assert.equal(messages[0].tool_calls[0].id, messages[1].tool_call_id);
  });

  await test('convierte imágenes en content parts', () => {
    const messages = toOpenAiMessages([
      {
        role: 'user',
        parts: [
          { text: 'Mira esto' },
          { inlineData: { mimeType: 'image/png', data: 'AAAA' } },
        ],
      },
    ]);
    assert.equal(messages[0].content[0].text, 'Mira esto');
    assert.equal(messages[0].content[1].type, 'image_url');
    assert.match(messages[0].content[1].image_url.url, /^data:image\/png;base64,AAAA$/);
  });

  await test('openAiText acepta cadena y lista de partes', () => {
    assert.equal(openAiText('hola'), 'hola');
    assert.equal(openAiText([{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }]), 'ab');
    assert.equal(openAiText(null), '');
  });

  /* ------------------------- Cliente real de prueba ---------------------- */

  let lastBody = null;
  let requestCount = 0;
  const { server, base } = await startServer((req, res) => {
    if (req.method === 'GET' && req.url === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: [{ id: 'fast' }, { id: 'text-embedding-3' }] }));
      return;
    }

    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      lastBody = body;
      requestCount += 1;

      if (body.model === 'slow') {
        res.writeHead(429, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'cupo agotado' } }));
        return;
      }

      if (body.stream) {
        sse(res, [
          { choices: [{ delta: { content: 'Hola ' } }] },
          { choices: [{ delta: { content: 'mundo' } }] },
          {
            choices: [{
              delta: {
                tool_calls: [{
                  index: 0,
                  id: 'call_9',
                  function: { name: 'read_file', arguments: '{"path":' },
                }],
              },
            }],
          },
          {
            choices: [{
              delta: { tool_calls: [{ index: 0, function: { arguments: '"a.txt"}' } }] },
            }],
          },
          { choices: [{ delta: {}, finish_reason: 'tool_calls' }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } },
        ]);
        return;
      }

      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        choices: [{
          message: {
            content: 'Listo',
            tool_calls: [{
              id: 'call_7',
              function: { name: 'read_file', arguments: '{"path":"a.txt"}' },
            }],
          },
          finish_reason: 'tool_calls',
        }],
        usage: { prompt_tokens: 8, completion_tokens: 3, total_tokens: 11 },
      }));
    });
  });

  try {
    const client = new OpenAiCompatClient({ baseUrl: base, label: 'Prueba' });

    await test('lista modelos y filtra embeddings', async () => {
      const models = await client.listModels();
      assert.deepEqual(models.map((model) => model.id), ['fast']);
    });

    await test('generate traduce llamadas y uso', async () => {
      const result = await client.generate({
        models: ['fast'],
        contents: [{ role: 'user', parts: [{ text: 'hola' }] }],
        systemParts: ['sistema'],
        tools: [{ name: 'read_file', parameters: { type: 'OBJECT', properties: {} } }],
      });
      assert.equal(result.text, 'Listo');
      assert.equal(result.toolCalls[0].name, 'read_file');
      assert.equal(result.toolCalls[0].args.path, 'a.txt');
      assert.equal(result.toolCalls[0].id, 'call_7');
      assert.equal(result.usage.totalTokens, 11);
      assert.equal(lastBody.tools[0].function.parameters.type, 'object');
      assert.equal(lastBody.messages[0].role, 'system');
    });

    await test('stream acumula texto y argumentos partidos', async () => {
      const events = [];
      for await (const event of client.stream({
        models: ['fast'],
        contents: [{ role: 'user', parts: [{ text: 'hola' }] }],
      })) {
        events.push(event);
      }
      assert.equal(events[0].type, 'start');
      assert.equal(events.filter((event) => event.type === 'delta').map((event) => event.text).join(''), 'Hola mundo');
      const end = events.at(-1);
      assert.equal(end.type, 'end');
      assert.equal(end.text, 'Hola mundo');
      assert.equal(end.toolCalls[0].name, 'read_file');
      assert.equal(end.toolCalls[0].args.path, 'a.txt');
      assert.equal(end.usage.totalTokens, 15);
    });

    await test('cambia de modelo si el primero da 429', async () => {
      const events = [];
      for await (const event of client.stream({
        models: ['slow', 'fast'],
        contents: [{ role: 'user', parts: [{ text: 'hola' }] }],
      })) {
        events.push(event);
      }
      assert.equal(events[0].model, 'fast');
    });

    await test('toolMode ANY pide tool_choice required', async () => {
      await client.generate({
        models: ['fast'],
        contents: [{ role: 'user', parts: [{ text: 'hola' }] }],
        tools: [{ name: 'read_file', parameters: { type: 'OBJECT', properties: {} } }],
        toolMode: 'ANY',
      });
      assert.equal(lastBody.tool_choice, 'required');
    });
  } finally {
    server.close();
  }

  /* ----------------------------- Enrutador ------------------------------- */

  console.log('Enrutador de proveedores');

  const makeProvider = (name, behavior) => ({
    name,
    label: name,
    models: ['m'],
    client: behavior,
  });

  await test('isFallbackError reconoce cupo y saturación', () => {
    assert.equal(isFallbackError(new ApiError(429, 'cupo')), true);
    assert.equal(isFallbackError(new ApiError(503, 'saturado')), true);
    assert.equal(isFallbackError(new ApiError(400, 'inválido')), false);
  });

  await test('pasa al segundo proveedor si el primero falla antes de responder', async () => {
    let secondCalled = false;
    const router = new ProviderRouter({
      providers: [
        makeProvider('uno', {
          async *stream() { throw new ApiError(429, 'sin cupo'); },
          async generate() { throw new ApiError(429, 'sin cupo'); },
          async listModels() { throw new ApiError(429, 'sin cupo'); },
        }),
        makeProvider('dos', {
          async *stream() { secondCalled = true; yield { type: 'start', model: 'm' }; yield { type: 'end', text: 'ok', parts: [] }; },
          async generate() { secondCalled = true; return { model: 'm', text: 'ok', toolCalls: [], parts: [] }; },
          async listModels() { secondCalled = true; return [{ id: 'm' }]; },
        }),
      ],
    });

    const events = [];
    for await (const event of router.stream({ models: ['m'], contents: [] })) events.push(event);
    assert.equal(secondCalled, true);
    assert.deepEqual(events.map((event) => event.type), ['start', 'end']);

    const generated = await router.generate({ models: ['m'], contents: [] });
    assert.equal(generated.text, 'ok');
    const models = await router.listModels();
    assert.equal(models[0].id, 'm');
  });

  await test('no repite el turno en otro proveedor si ya se envió texto', async () => {
    let secondCalled = false;
    const router = new ProviderRouter({
      providers: [
        makeProvider('uno', {
          async *stream() {
            yield { type: 'delta', text: 'parcial' };
            throw new ApiError(429, 'cortó a mitad');
          },
        }),
        makeProvider('dos', {
          async *stream() { secondCalled = true; yield { type: 'delta', text: 'otra vez' }; },
        }),
      ],
    });

    await assert.rejects(async () => {
      for await (const _ of router.stream({ models: ['m'], contents: [] })) {
        // Consume el primer evento y deja que falle.
      }
    }, /cortó a mitad|cupo/);
    assert.equal(secondCalled, false);
  });

  await test('el proveedor principal recibe primero el modelo pedido', async () => {
    let received = null;
    const router = new ProviderRouter({
      providers: [
        makeProvider('uno', {
          async *stream(options) { received = options.models; yield { type: 'end' }; },
        }),
      ],
    });
    for await (const _ of router.stream({ models: ['elegido'], contents: [] })) { /* consume */ }
    assert.equal(received[0], 'elegido');
    assert.ok(received.includes('m'));
  });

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
