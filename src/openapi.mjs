/**
 * Documento OpenAPI 3.1 de SharIA. Se sirve en /openapi.json para que otras
 * herramientas (Postman, Insomnia, SDK de OpenAI…) puedan hablar con la API.
 */

const jsonContent = (schema) => ({ 'application/json': { schema } });

const messageSchema = {
  type: 'object',
  required: ['role', 'content'],
  properties: {
    role: { type: 'string', enum: ['user', 'assistant', 'system'] },
    content: { type: 'string' },
  },
};

export function openApiDocument(version = '0.0.0', { defaultModel = 'gemini-3.5-flash' } = {}) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'SharIA',
      version,
      description:
        'API local de SharIA: chat con memoria, agente que controla el PC, archivos, ' +
        'diagnóstico y actualizaciones. Requiere la clave local en la cabecera x-api-key ' +
        'o Authorization: Bearer <clave>.',
      license: { name: 'Uso privado' },
    },
    servers: [{ url: 'http://127.0.0.1:8787', description: 'Servidor local' }],
    security: [{ ApiKeyAuth: [] }],
    components: {
      securitySchemes: {
        ApiKeyAuth: { type: 'apiKey', in: 'header', name: 'x-api-key' },
        BearerAuth: { type: 'http', scheme: 'bearer' },
      },
      schemas: {
        Message: messageSchema,
        ChatRequest: {
          type: 'object',
          required: ['messages'],
          properties: {
            model: { type: 'string', default: defaultModel },
            messages: { type: 'array', items: messageSchema },
            stream: { type: 'boolean', default: false },
            sessionId: { type: 'string', description: 'Memoria de conversación entre peticiones' },
            temperature: { type: 'number', minimum: 0, maximum: 2 },
            maxTokens: { type: 'integer', minimum: 1, maximum: 65536 },
          },
        },
        ChatResponse: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            model: { type: 'string' },
            usage: {
              type: 'object',
              properties: {
                promptTokens: { type: 'integer' },
                completionTokens: { type: 'integer' },
                totalTokens: { type: 'integer' },
              },
            },
          },
        },
        Usage: {
          type: 'object',
          properties: {
            today: {
              type: 'object',
              properties: {
                day: { type: 'string' },
                totalTokens: { type: 'integer' },
                requests: { type: 'integer' },
                costUsd: { type: 'number' },
              },
            },
            last7Days: { type: 'array', items: { type: 'object' } },
            prices: { type: 'object' },
            dailyLimit: { type: 'integer' },
            remaining: { type: ['integer', 'null'] },
          },
        },
        Error: {
          type: 'object',
          properties: {
            error: {
              type: 'object',
              properties: { message: { type: 'string' }, code: { type: 'string' } },
            },
          },
        },
      },
    },
    paths: {
      '/health': {
        get: {
          security: [],
          summary: 'Estado del servicio',
          responses: { 200: { description: 'Servicio activo', content: jsonContent({ type: 'object' }) } },
        },
      },
      '/v1/models': {
        get: {
          summary: 'Modelos disponibles',
          responses: { 200: { description: 'Lista de modelos', content: jsonContent({ type: 'object' }) } },
        },
      },
      '/v1/chat': {
        post: {
          summary: 'Chat con memoria de sesión',
          description: 'Con stream=true responde con eventos SSE (data: {...}).',
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/ChatRequest' }) },
          responses: {
            200: { description: 'Respuesta', content: jsonContent({ $ref: '#/components/schemas/ChatResponse' }) },
            401: { description: 'Clave incorrecta', content: jsonContent({ $ref: '#/components/schemas/Error' }) },
            429: { description: 'Límite alcanzado', content: jsonContent({ $ref: '#/components/schemas/Error' }) },
          },
        },
      },
      '/v1/chat/completions': {
        post: {
          summary: 'Chat compatible con el SDK de OpenAI',
          requestBody: { required: true, content: jsonContent({ type: 'object' }) },
          responses: { 200: { description: 'Respuesta estilo OpenAI', content: jsonContent({ type: 'object' }) } },
        },
      },
      '/v1/agent': {
        get: {
          summary: 'Estado del agente local',
          responses: { 200: { description: 'Herramientas y carpeta de trabajo', content: jsonContent({ type: 'object' }) } },
        },
        post: {
          summary: 'Agente que controla el PC (SSE)',
          requestBody: { required: true, content: jsonContent({ $ref: '#/components/schemas/ChatRequest' }) },
          responses: { 200: { description: 'Eventos del agente' } },
        },
      },
      '/v1/audit': {
        get: {
          summary: 'Últimas acciones ejecutadas en modo Sin límites',
          responses: { 200: { description: 'Registro de auditoría', content: jsonContent({ type: 'object' }) } },
        },
      },
      '/v1/agent/approve': {
        post: {
          summary: 'Autorizar o denegar una acción pendiente',
          requestBody: {
            required: true,
            content: jsonContent({
              type: 'object',
              required: ['id', 'approved'],
              properties: { id: { type: 'string' }, approved: { type: 'boolean' } },
            }),
          },
          responses: { 200: { description: 'Acción resuelta', content: jsonContent({ type: 'object' }) } },
        },
      },
      '/v1/ui': {
        get: {
          summary: 'Personalización actual (identidad, aspecto, fondo y IA)',
          responses: { 200: { description: 'Configuración saneada', content: jsonContent({ type: 'object' }) } },
        },
        put: {
          summary: 'Guardar la personalización',
          requestBody: { required: true, content: jsonContent({ type: 'object' }) },
          responses: { 200: { description: 'Configuración guardada', content: jsonContent({ type: 'object' }) } },
        },
      },
      '/v1/ui/design': {
        post: {
          summary: 'Diseñador con IA: propone una configuración a partir de texto y fotos',
          requestBody: {
            required: true,
            content: jsonContent({
              type: 'object',
              properties: {
                message: { type: 'string' },
                history: { type: 'array', items: { type: 'object' } },
                attachments: { type: 'array', items: { type: 'object' } },
                draft: { type: 'object' },
                model: { type: 'string' },
              },
            }),
          },
          responses: { 200: { description: 'Propuesta de diseño', content: jsonContent({ type: 'object' }) } },
        },
      },
      '/v1/files': {
        post: {
          summary: 'Subir un archivo a la carpeta de trabajo',
          requestBody: {
            required: true,
            content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' } } } } },
          },
          responses: { 200: { description: 'Archivo guardado', content: jsonContent({ type: 'object' }) } },
        },
      },
      '/v1/usage': {
        get: {
          summary: 'Peticiones restantes del límite por minuto',
          responses: { 200: { description: 'Estado del límite', content: jsonContent({ type: 'object' }) } },
        },
      },
      '/v1/usage/today': {
        get: {
          summary: 'Tokens y coste estimado',
          responses: { 200: { description: 'Uso diario', content: jsonContent({ $ref: '#/components/schemas/Usage' }) } },
        },
      },
      '/diagnostics': {
        get: {
          summary: 'Diagnóstico del servidor (solo desde el propio PC)',
          responses: { 200: { description: 'Estado, rutas y últimas líneas del registro', content: jsonContent({ type: 'object' }) } },
        },
      },
      '/update/check': {
        get: {
          summary: 'Comprobar si hay una versión nueva',
          parameters: [{ name: 'force', in: 'query', schema: { type: 'string', enum: ['1'] } }],
          responses: { 200: { description: 'Última versión publicada', content: jsonContent({ type: 'object' }) } },
        },
      },
      '/update/apply': {
        post: {
          summary: 'Descargar, verificar e instalar la versión nueva',
          responses: { 202: { description: 'Instalación iniciada', content: jsonContent({ type: 'object' }) } },
        },
      },
    },
  };
}
