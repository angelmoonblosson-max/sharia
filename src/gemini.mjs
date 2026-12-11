/** Error uniforme que el servidor traduce a JSON. */
export class ApiError extends Error {
  constructor(status, message, type = 'api_error', extra = undefined) {
    super(message);
    this.status = status;
    this.type = type;
    this.extra = extra;
  }
}

const TIMEOUT = Symbol('timeout');

function mapUsage(usageMetadata) {
  if (!usageMetadata) return null;
  return {
    promptTokens: usageMetadata.promptTokenCount ?? 0,
    completionTokens: usageMetadata.candidatesTokenCount ?? 0,
    totalTokens: usageMetadata.totalTokenCount ?? 0,
    cachedTokens: usageMetadata.cachedContentTokenCount ?? 0,
    thoughtsTokens: usageMetadata.thoughtsTokenCount ?? 0,
  };
}

function extractText(candidate) {
  const parts = candidate?.content?.parts ?? [];
  return parts
    .filter((part) => part && part.thought !== true && typeof part.text === 'string')
    .map((part) => part.text)
    .join('');
}

/** Llamadas a herramientas pedidas por el modelo. */
function extractToolCalls(candidate) {
  return (candidate?.content?.parts ?? [])
    .filter((part) => part?.functionCall?.name)
    .map((part) => ({
      name: part.functionCall.name,
      args: part.functionCall.args ?? {},
      part,
    }));
}

/** Itera los eventos SSE de una respuesta HTTP de Gemini. */
async function* sseEvents(body) {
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

export class GeminiClient {
  constructor({ apiKey, baseUrl, timeoutMs = 120_000, onUsage = null }) {
    this.apiKey = apiKey;
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.timeoutMs = timeoutMs;
    this.onUsage = typeof onUsage === 'function' ? onUsage : null;
    // Modelos que acaban de dar 429/503: se evitan un rato para no pagar la espera.
    this.coolUntil = new Map();
    this.cooldownMs = 60_000;
  }

  /** Reordena la cadena dejando fuera (temporalmente) los modelos saturados. */
  modelOrder(models) {
    const now = Date.now();
    const fresh = models.filter((model) => (this.coolUntil.get(model) ?? 0) <= now);
    return fresh.length ? fresh : models;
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
    let response;
    try {
      response = await fetch(`${this.baseUrl}${pathname}`, {
        method,
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: this.signalWithTimeout(signal),
      });
    } catch (error) {
      if (error?.name === 'TimeoutError') {
        throw new ApiError(504, 'El modelo tardó demasiado en responder.', 'timeout');
      }
      if (error?.name === 'AbortError') {
        throw new ApiError(499, 'La petición fue cancelada por el cliente.', 'cancelled');
      }
      throw new ApiError(502, `No se pudo contactar con el proveedor de IA: ${error.message}`, 'upstream_error');
    }

    if (!response.ok) {
      let detail = '';
      try {
        const data = await response.clone().json();
        detail = data?.error?.message ?? '';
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
        return new ApiError(400, `La petición no es válida para el modelo.${hint}`, 'invalid_request');
      case 401:
      case 403:
        return new ApiError(
          502,
          `La API key del proveedor no es válida o no tiene permisos. Revisa GEMINI_API_KEY en .env.${hint}`,
          'upstream_auth_error',
        );
      case 404:
        return new ApiError(404, `El modelo solicitado no existe o no está disponible.${hint}`, 'model_not_found');
      case 429:
        return new ApiError(429, `Límite de peticiones del proveedor alcanzado. Espera un momento.${hint}`, 'upstream_rate_limit');
      default:
        return new ApiError(
          status >= 500 ? 502 : status,
          `Error del proveedor de IA (${status}).${hint}`,
          'upstream_error',
        );
    }
  }

  async listModels(signal) {
    const response = await this.request('/models?pageSize=1000', { method: 'GET', signal });
    const data = await response.json();
    // Fuera modelos que no son de chat de texto (imagen, audio, robótica, etc.)
    const notChat = /(tts|image|embedding|lyria|nano-banana|robotics|computer-use|deep-research|transcribe|antigravity)/i;
    return (data.models ?? [])
      .filter((model) => (model.supportedGenerationMethods ?? []).includes('generateContent'))
      .filter((model) => !notChat.test(model.name))
      .map((model) => ({
        id: model.name.replace(/^models\//, ''),
        name: model.displayName ?? model.name,
        description: model.description ?? '',
        inputTokenLimit: model.inputTokenLimit ?? null,
        outputTokenLimit: model.outputTokenLimit ?? null,
      }))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  buildBody({ contents, systemParts, temperature, maxTokens, topP, topK, thinkingBudget, tools, toolMode }) {
    const body = { contents };
    if (systemParts?.length) {
      body.systemInstruction = { parts: systemParts.map((text) => ({ text })) };
    }
    if (Array.isArray(tools) && tools.length) {
      body.tools = [{ functionDeclarations: tools }];
      // AUTO = el modelo decide; ANY = obligado a llamar a una herramienta.
      if (toolMode === 'ANY' || toolMode === 'NONE') {
        body.toolConfig = { functionCallingConfig: { mode: toolMode } };
      }
    }
    const generationConfig = {};
    if (typeof temperature === 'number') generationConfig.temperature = temperature;
    if (typeof maxTokens === 'number') generationConfig.maxOutputTokens = maxTokens;
    if (typeof topP === 'number') generationConfig.topP = topP;
    if (typeof topK === 'number') generationConfig.topK = topK;
    // thinkingBudget: 0 = sin razonamiento, -1 = dinámico, N = presupuesto fijo.
    if (typeof thinkingBudget === 'number' && thinkingBudget >= -1) {
      generationConfig.thinkingConfig = { thinkingBudget };
    }
    if (Object.keys(generationConfig).length) body.generationConfig = generationConfig;
    return body;
  }

  /**
   * Si un modelo no admite thinkingConfig o toolConfig (devuelve 400), se
   * reintenta sin ese extra en lugar de fallar: permite usar modelos "lite"
   * con la misma configuración.
   */
  async requestWithThinkingFallback(pathname, body, signal) {
    try {
      return await this.request(pathname, { body, signal });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 400) throw error;

      let nextBody = body;
      let changed = false;

      if (nextBody?.generationConfig?.thinkingConfig) {
        const generationConfig = { ...nextBody.generationConfig };
        delete generationConfig.thinkingConfig;
        nextBody = { ...nextBody };
        if (Object.keys(generationConfig).length) nextBody.generationConfig = generationConfig;
        else delete nextBody.generationConfig;
        changed = true;
      }

      if (nextBody?.toolConfig) {
        nextBody = { ...nextBody };
        delete nextBody.toolConfig;
        changed = true;
      }

      if (!changed) throw error;
      return await this.request(pathname, { body: nextBody, signal });
    }
  }

  shouldFallback(error) {
    return error instanceof ApiError && [404, 429, 500, 502, 503, 504].includes(error.status);
  }

  async generate({ models, contents, systemParts, temperature, maxTokens, topP, topK, thinkingBudget, tools, toolMode, signal }) {
    let lastError = null;

    for (const model of this.modelOrder(models)) {
      try {
        const body = this.buildBody({ contents, systemParts, temperature, maxTokens, topP, topK, thinkingBudget, tools, toolMode });
        const response = await this.requestWithThinkingFallback(
          `/models/${encodeURIComponent(model)}:generateContent`,
          body,
          signal,
        );
        const data = await response.json();

        const blockReason = data?.promptFeedback?.blockReason;
        if (blockReason) {
          throw new ApiError(400, `Solicitud bloqueada por los filtros de seguridad (${blockReason}).`, 'content_blocked');
        }

        const candidate = data.candidates?.[0];
        if (!candidate) {
          throw new ApiError(502, 'El proveedor devolvió una respuesta vacía.', 'empty_response');
        }

        const usage = mapUsage(data.usageMetadata);
        this.onUsage?.({ model, usage });
        return {
          model,
          text: extractText(candidate),
          toolCalls: extractToolCalls(candidate),
          parts: candidate.content?.parts ?? [],
          finishReason: candidate.finishReason ?? null,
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

  async *stream({ models, contents, systemParts, temperature, maxTokens, topP, topK, thinkingBudget, tools, toolMode, signal }) {
    let lastError = null;

    for (const model of this.modelOrder(models)) {
      const body = this.buildBody({ contents, systemParts, temperature, maxTokens, topP, topK, thinkingBudget, tools, toolMode });
      let response;

      try {
        response = await this.requestWithThinkingFallback(
          `/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`,
          body,
          signal,
        );
      } catch (error) {
        // Solo se prueba el siguiente modelo si aún no se ha enviado nada.
        if (!this.shouldFallback(error)) throw error;
        this.noteFailure(model, error);
        lastError = error;
        continue;
      }

      yield { type: 'start', model };

      let finishReason = null;
      let usage = null;
      let textAll = '';
      const calls = [];

      for await (const payload of sseEvents(response.body)) {
        const blockReason = payload?.promptFeedback?.blockReason;
        if (blockReason) {
          throw new ApiError(400, `Solicitud bloqueada por los filtros de seguridad (${blockReason}).`, 'content_blocked');
        }
        const candidate = payload.candidates?.[0];
        if (candidate?.finishReason) finishReason = candidate.finishReason;
        if (payload.usageMetadata) usage = mapUsage(payload.usageMetadata);

        for (const part of candidate?.content?.parts ?? []) {
          if (!part) continue;
          if (part.functionCall?.name) {
            calls.push({ name: part.functionCall.name, args: part.functionCall.args ?? {}, part });
            continue;
          }
          if (part.thought === true) continue;
          if (typeof part.text === 'string' && part.text) {
            textAll += part.text;
            yield { type: 'delta', text: part.text };
          }
        }
      }

      this.onUsage?.({ model, usage });
      yield {
        type: 'end',
        model,
        finishReason,
        usage,
        text: textAll,
        toolCalls: calls,
        // Turno del modelo listo para devolverse tal cual (conserva firmas de pensamiento).
        parts: [...(textAll ? [{ text: textAll }] : []), ...calls.map((call) => call.part)],
      };
      return;
    }

    throw lastError ?? new ApiError(502, 'No hay modelos disponibles.', 'no_models');
  }
}
