/**
 * Adaptador para cualquier API compatible con OpenAI (/chat/completions):
 * OpenAI, Groq, Ollama, LM Studio, OpenRouter, DeepSeek, etc.
 *
 * Traduce el formato interno de SharIA (el mismo que usa Gemini: contents con
 * parts, functionCall y functionResponse) al formato OpenAI y de vuelta, para
 * que el agente y el chat funcionen igual con cualquier proveedor.
 */
import { ApiError } from '../gemini.mjs';

const FALLBACK_STATUS = new Set([401, 403, 404, 408, 409, 429, 500, 502, 503, 504]);

/** Los esquemas de Gemini usan tipos en mayúsculas; OpenAI exige minúsculas. */
export function normalizeSchema(schema) {
  if (Array.isArray(schema)) return schema.map(normalizeSchema);
  if (!schema || typeof schema !== 'object') return schema;

  const out = {};
  for (const [key, value] of Object.entries(schema)) {
    if (key === 'type' && typeof value === 'string') {
      out.type = value.toLowerCase();
    } else if (key === 'properties' && value && typeof value === 'object') {
      out.properties = Object.fromEntries(
        Object.entries(value).map(([name, child]) => [name, normalizeSchema(child)]),
      );
    } else if ((key === 'items' || key === 'additionalProperties') && value && typeof value === 'object') {
      out[key] = normalizeSchema(value);
    } else if ((key === 'anyOf' || key === 'oneOf' || key === 'allOf') && Array.isArray(value)) {
      out[key] = value.map(normalizeSchema);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/** Declaraciones internas → herramientas de OpenAI. */
export function toOpenAiTools(declarations) {
  if (!Array.isArray(declarations) || declarations.length === 0) return undefined;
  return declarations.map((declaration) => ({
    type: 'function',
    function: {
      name: declaration.name,
      description: declaration.description ?? '',
      parameters: normalizeSchema(
        declaration.parameters ?? { type: 'object', properties: {} },
      ),
    },
  }));
}

/** Texto plano de un contenido OpenAI (cadena o lista de partes). */
export function openAiText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((part) => part?.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
}

/**
 * contents (formato Gemini) → messages (formato OpenAI).
 *
 * Los ids de las llamadas a herramientas se conservan para emparejar cada
 * functionResponse con su tool_call. Si un historial antiguo no trae id, se
 * empareja por nombre en orden de aparición.
 */
export function toOpenAiMessages(contents, systemParts = []) {
  const messages = [];
  const system = (systemParts ?? []).filter(Boolean).join('\n\n');
  if (system) messages.push({ role: 'system', content: system });

  const pending = new Map();
  let autoId = 0;

  for (const turn of contents ?? []) {
    const parts = Array.isArray(turn?.parts) ? turn.parts : [];
    const isModel = turn?.role === 'model';

    if (isModel) {
      const text = parts
        .filter((part) => part && part.thought !== true && typeof part.text === 'string')
        .map((part) => part.text)
        .join('');
      const calls = parts.filter((part) => part?.functionCall?.name);

      if (calls.length) {
        const toolCalls = calls.map((part) => {
          const name = part.functionCall.name;
          const id = part.functionCall.id || `call_${++autoId}`;
          if (!pending.has(name)) pending.set(name, []);
          pending.get(name).push(id);
          return {
            id,
            type: 'function',
            function: {
              name,
              arguments: JSON.stringify(part.functionCall.args ?? {}),
            },
          };
        });
        messages.push({ role: 'assistant', content: text || null, tool_calls: toolCalls });
      } else if (text) {
        messages.push({ role: 'assistant', content: text });
      }
      continue;
    }

    // Turno del usuario: pueden venir resultados de herramientas e imágenes.
    for (const part of parts.filter((item) => item?.functionResponse?.name)) {
      const name = part.functionResponse.name;
      const queue = pending.get(name) ?? [];
      const id = part.functionResponse.id || queue.shift() || `call_${++autoId}`;
      pending.set(name, queue);
      messages.push({
        role: 'tool',
        tool_call_id: id,
        content: JSON.stringify(part.functionResponse.response ?? {}),
      });
    }

    const images = parts.filter((part) => part?.inlineData?.data);
    const text = parts
      .filter((part) => typeof part?.text === 'string')
      .map((part) => part.text)
      .join('\n');

    if (images.length) {
      const content = [];
      if (text) content.push({ type: 'text', text });
      for (const image of images) {
        const mimeType = image.inlineData.mimeType || 'image/png';
        content.push({
          type: 'image_url',
          image_url: { url: `data:${mimeType};base64,${image.inlineData.data}` },
        });
      }
      messages.push({ role: 'user', content });
    } else if (text) {
      messages.push({ role: 'user', content: text });
    }
  }

  return messages;
}

function mapUsage(usage) {
  if (!usage) return null;
  return {
    promptTokens: usage.prompt_tokens ?? 0,
    completionTokens: usage.completion_tokens ?? 0,
    totalTokens: usage.total_tokens ?? 0,
    cachedTokens: usage.prompt_tokens_details?.cached_tokens ?? 0,
    thoughtsTokens: usage.completion_tokens_details?.reasoning_tokens ?? 0,
  };
}

function parseArguments(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    throw new ApiError(
      502,
      'El proveedor devolvió argumentos de herramienta que no son JSON válido.',
      'invalid_tool_arguments',
    );
  }
}

async function* sseJson(body) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r/g, '');
      let index;
      while ((index = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        for (const line of block.split('\n')) {
          if (!line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            yield JSON.parse(payload);
          } catch {
            // Fragmento incompleto: se ignora.
          }
        }
      }
    }
  } finally {
    reader.releaseLock?.();
  }
}

export class OpenAiCompatClient {
  constructor({ apiKey = '', baseUrl, label = 'OpenAI', timeoutMs = 120_000, onUsage = null, streamUsage = false }) {
    if (!baseUrl) throw new Error('Falta la URL base del proveedor compatible con OpenAI.');
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.label = label;
    this.timeoutMs = timeoutMs;
    this.onUsage = typeof onUsage === 'function' ? onUsage : null;
    this.streamUsage = streamUsage;
    this.coolUntil = new Map();
    this.cooldownMs = 60_000;
  }

  modelOrder(models) {
    const list = [...new Set((models ?? []).filter(Boolean))];
    const now = Date.now();
    const fresh = list.filter((model) => (this.coolUntil.get(model) ?? 0) <= now);
    return fresh.length ? fresh : list;
  }

  noteFailure(model, error) {
    if (error instanceof ApiError && (error.status === 429 || error.status === 503)) {
      this.coolUntil.set(model, Date.now() + this.cooldownMs);
    }
  }

  signalWithTimeout(clientSignal) {
    const signals = [AbortSignal.timeout(this.timeoutMs)];
    if (clientSignal) signals.push(clientSignal);
    return AbortSignal.any(signals);
  }

  async request(pathname, { method = 'POST', body, signal } = {}) {
    const headers = { 'content-type': 'application/json' };
    if (this.apiKey) headers.authorization = `Bearer ${this.apiKey}`;

    let response;
    try {
      response = await fetch(`${this.baseUrl}${pathname}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: this.signalWithTimeout(signal),
      });
    } catch (error) {
      if (error?.name === 'TimeoutError') {
        throw new ApiError(504, `El modelo de ${this.label} tardó demasiado en responder.`, 'timeout');
      }
      if (error?.name === 'AbortError') {
        throw new ApiError(499, 'La petición fue cancelada por el cliente.', 'cancelled');
      }
      throw new ApiError(
        502,
        `No se pudo contactar con ${this.label}: ${error.message}`,
        'upstream_error',
      );
    }

    if (!response.ok) {
      let detail = '';
      try {
        const data = await response.clone().json();
        detail = data?.error?.message ?? data?.message ?? '';
      } catch {
        detail = await response.text().catch(() => '');
      }
      throw this.translateError(response.status, detail);
    }

    return response;
  }

  translateError(status, detail) {
    const hint = detail ? ` Detalle: ${detail.slice(0, 400)}` : '';
    switch (status) {
      case 400:
        return new ApiError(400, `La petición no es válida para ${this.label}.${hint}`, 'invalid_request');
      case 401:
      case 403:
        return new ApiError(
          502,
          `La clave de ${this.label} no es válida o no tiene permisos. Revisa su clave en .env.${hint}`,
          'upstream_auth_error',
        );
      case 404:
        return new ApiError(404, `El modelo solicitado no existe en ${this.label}.${hint}`, 'model_not_found');
      case 429:
        return new ApiError(
          429,
          `Límite de peticiones de ${this.label} alcanzado. Espera un momento.${hint}`,
          'upstream_rate_limit',
        );
      default:
        return new ApiError(
          status >= 500 ? 502 : status,
          `Error de ${this.label} (${status}).${hint}`,
          'upstream_error',
        );
    }
  }

  shouldFallback(error) {
    return error instanceof ApiError && FALLBACK_STATUS.has(error.status);
  }

  async listModels(signal) {
    const response = await this.request('/models', { method: 'GET', signal });
    const data = await response.json();
    const list = Array.isArray(data?.data)
      ? data.data
      : Array.isArray(data?.models)
        ? data.models
        : [];
    return list
      .map((model) => {
        if (typeof model === 'string') return { id: model, name: model };
        const id = model?.id ?? model?.name ?? '';
        return {
          id,
          name: model?.name ?? model?.display_name ?? id,
          description: model?.description ?? '',
          inputTokenLimit: model?.context_length ?? null,
          outputTokenLimit: null,
        };
      })
      .filter((model) => model.id && !/embed|whisper|tts|moderation/i.test(model.id))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  buildBody({ model, messages, temperature, maxTokens, topP, tools, toolMode, stream }) {
    const body = { model, messages };
    if (stream) body.stream = true;
    if (typeof temperature === 'number') body.temperature = temperature;
    if (typeof maxTokens === 'number') body.max_tokens = maxTokens;
    if (typeof topP === 'number') body.top_p = topP;
    if (this.streamUsage && stream) body.stream_options = { include_usage: true };

    const openAiTools = toOpenAiTools(tools);
    if (openAiTools) {
      body.tools = openAiTools;
      if (toolMode === 'ANY') body.tool_choice = 'required';
      else if (toolMode === 'NONE') body.tool_choice = 'none';
      else body.tool_choice = 'auto';
    }
    return body;
  }

  /** Si el proveedor rechaza tool_choice/stream_options, se reintenta sin ellos. */
  async requestWithFallback(body, signal) {
    try {
      return await this.request('/chat/completions', { body, signal });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 400) throw error;
      let next = body;
      let changed = false;
      for (const field of ['tool_choice', 'stream_options']) {
        if (next?.[field] !== undefined) {
          if (!changed) next = { ...next };
          delete next[field];
          changed = true;
        }
      }
      if (!changed) throw error;
      return await this.request('/chat/completions', { body: next, signal });
    }
  }

  async generate({ models, contents, systemParts, temperature, maxTokens, topP, tools, toolMode, signal }) {
    const messages = toOpenAiMessages(contents, systemParts);
    let lastError = null;

    for (const model of this.modelOrder(models)) {
      try {
        const body = this.buildBody({
          model,
          messages,
          temperature,
          maxTokens,
          topP,
          tools,
          toolMode,
          stream: false,
        });
        const response = await this.requestWithFallback(body, signal);
        const data = await response.json();
        const choice = data?.choices?.[0];
        if (!choice) {
          throw new ApiError(502, `${this.label} devolvió una respuesta vacía.`, 'empty_response');
        }
        const message = choice.message ?? {};
        const text = openAiText(message.content);
        const calls = (message.tool_calls ?? [])
          .filter((call) => call?.function?.name)
          .map((call, index) => {
            const id = call.id || `call_${index}`;
            const args = parseArguments(call.function.arguments);
            return { name: call.function.name, args, id, part: { functionCall: { name: call.function.name, args, id } } };
          });
        const usage = mapUsage(data.usage);
        this.onUsage?.({ model, usage });
        return {
          model,
          text,
          toolCalls: calls,
          parts: [...(text ? [{ text }] : []), ...calls.map((call) => call.part)],
          finishReason: choice.finish_reason ?? null,
          usage,
        };
      } catch (error) {
        if (!this.shouldFallback(error)) throw error;
        this.noteFailure(model, error);
        lastError = error;
      }
    }

    throw lastError ?? new ApiError(502, 'No hay modelos disponibles.', 'no_models');
  }

  async *stream({ models, contents, systemParts, temperature, maxTokens, topP, tools, toolMode, signal }) {
    const messages = toOpenAiMessages(contents, systemParts);
    let lastError = null;

    for (const model of this.modelOrder(models)) {
      const body = this.buildBody({
        model,
        messages,
        temperature,
        maxTokens,
        topP,
        tools,
        toolMode,
        stream: true,
      });

      let response;
      try {
        response = await this.requestWithFallback(body, signal);
      } catch (error) {
        if (!this.shouldFallback(error)) throw error;
        this.noteFailure(model, error);
        lastError = error;
        continue;
      }

      yield { type: 'start', model };

      let text = '';
      let usage = null;
      let finishReason = null;
      const accumulator = new Map();

      for await (const chunk of sseJson(response.body)) {
        if (chunk?.usage) usage = mapUsage(chunk.usage);
        const choice = chunk?.choices?.[0];
        if (!choice) continue;
        if (choice.finish_reason) finishReason = choice.finish_reason;
        const delta = choice.delta ?? {};

        if (typeof delta.content === 'string' && delta.content) {
          text += delta.content;
          yield { type: 'delta', text: delta.content };
        }

        if (Array.isArray(delta.tool_calls)) {
          for (const toolCall of delta.tool_calls) {
            const index = Number.isInteger(toolCall.index) ? toolCall.index : accumulator.size;
            const entry = accumulator.get(index) ?? { id: '', name: '', arguments: '' };
            if (toolCall.id) entry.id = toolCall.id;
            if (toolCall.function?.name) entry.name += toolCall.function.name;
            if (toolCall.function?.arguments) entry.arguments += toolCall.function.arguments;
            accumulator.set(index, entry);
          }
        }
      }

      const calls = [...accumulator.entries()]
        .sort((a, b) => a[0] - b[0])
        .filter(([, value]) => value.name)
        .map(([index, value]) => {
          const id = value.id || `call_${index}`;
          const args = parseArguments(value.arguments);
          return {
            name: value.name,
            args,
            id,
            part: { functionCall: { name: value.name, args, id } },
          };
        });

      this.onUsage?.({ model, usage });
      yield {
        type: 'end',
        model,
        finishReason,
        usage,
        text,
        toolCalls: calls,
        parts: [...(text ? [{ text }] : []), ...calls.map((call) => call.part)],
      };
      return;
    }

    throw lastError ?? new ApiError(502, 'No hay modelos disponibles.', 'no_models');
  }
}
