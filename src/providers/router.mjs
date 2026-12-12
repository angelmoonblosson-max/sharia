/**
 * Enrutador de proveedores: intenta el principal y, si se agota el cupo o
 * falla, pasa al siguiente sin que el usuario tenga que hacer nada.
 *
 * Cada proveedor trae su propia lista de modelos porque los nombres cambian
 * (gemini-3.5-flash, gpt-4o-mini, llama3.1…).
 */
import { ApiError } from '../gemini.mjs';

const FALLBACK_STATUS = new Set([401, 403, 404, 408, 409, 429, 500, 502, 503, 504]);

export function isFallbackError(error) {
  return error instanceof ApiError && FALLBACK_STATUS.has(error.status);
}

export class ProviderRouter {
  constructor({ providers = [], onUsage = null } = {}) {
    this.providers = providers.filter((provider) => provider?.client);
    this.onUsage = typeof onUsage === 'function' ? onUsage : null;
  }

  get names() {
    return this.providers.map((provider) => provider.label ?? provider.name);
  }

  get primary() {
    return this.providers[0] ?? null;
  }

  get defaultModel() {
    return this.primary?.models?.[0] ?? '';
  }

  modelsFor(provider, requested, isPrimary) {
    const own = (provider.models ?? []).filter(Boolean);
    if (!isPrimary) return [...new Set(own)];
    return [...new Set([...(requested ?? []).filter(Boolean), ...own])];
  }

  async *stream(options) {
    let lastError = null;
    let delivered = false;

    for (let index = 0; index < this.providers.length; index += 1) {
      const provider = this.providers[index];
      const models = this.modelsFor(provider, options.models, index === 0);
      try {
        for await (const event of provider.client.stream({ ...options, models })) {
          delivered = true;
          yield event;
        }
        return;
      } catch (error) {
        // Si ya se envió texto no se puede repetir el turno en otro proveedor.
        if (delivered || !isFallbackError(error)) throw error;
        lastError = error;
      }
    }

    throw lastError ?? new ApiError(502, 'No hay ningún proveedor de IA configurado.', 'no_providers');
  }

  async generate(options) {
    let lastError = null;

    for (let index = 0; index < this.providers.length; index += 1) {
      const provider = this.providers[index];
      const models = this.modelsFor(provider, options.models, index === 0);
      try {
        return await provider.client.generate({ ...options, models });
      } catch (error) {
        if (!isFallbackError(error)) throw error;
        lastError = error;
      }
    }

    throw lastError ?? new ApiError(502, 'No hay ningún proveedor de IA configurado.', 'no_providers');
  }

  async listModels(signal) {
    let lastError = null;
    for (let index = 0; index < this.providers.length; index += 1) {
      try {
        return await this.providers[index].client.listModels(signal);
      } catch (error) {
        if (!isFallbackError(error)) throw error;
        lastError = error;
      }
    }
    throw lastError ?? new ApiError(502, 'No hay ningún proveedor de IA configurado.', 'no_providers');
  }
}
