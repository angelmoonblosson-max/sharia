/**
 * Memoria persistente de SharIA: datos que el usuario pide recordar y
 * preferencias de sus proyectos. Se guarda en la carpeta de datos, así que
 * sobrevive a las actualizaciones y a los reinicios.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const MAX_TEXT = 1200;

function cleanText(value) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT);
}

function cleanTags(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(',');
  return [...new Set(list.map((tag) => String(tag).trim().toLowerCase()).filter(Boolean))].slice(0, 8);
}

export class MemoryStore {
  constructor({ file, max = 300 } = {}) {
    if (!file) throw new Error('Falta la ruta del archivo de memoria.');
    this.file = file;
    this.max = max;
    this.entries = [];
    this.load();
  }

  load() {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.entries = Array.isArray(data?.entries) ? data.entries.filter((entry) => entry?.text) : [];
    } catch {
      this.entries = [];
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    const data = { version: 1, updatedAt: new Date().toISOString(), entries: this.entries };
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  /** Guarda un dato. Si ya existe uno igual, solo actualiza la fecha. */
  add(text, { tags = [], source = 'user' } = {}) {
    const value = cleanText(text);
    if (value.length < 3) throw new Error('El dato a recordar es demasiado corto.');
    const normalized = value.toLowerCase();
    const existing = this.entries.find((entry) => entry.text.toLowerCase() === normalized);
    const now = new Date().toISOString();

    if (existing) {
      existing.updatedAt = now;
      existing.tags = [...new Set([...(existing.tags ?? []), ...cleanTags(tags)])].slice(0, 8);
      this.save();
      return existing;
    }

    const entry = {
      id: `mem_${randomUUID().slice(0, 8)}`,
      text: value,
      tags: cleanTags(tags),
      source,
      createdAt: now,
      updatedAt: now,
    };
    this.entries.unshift(entry);
    if (this.entries.length > this.max) this.entries.length = this.max;
    this.save();
    return entry;
  }

  list({ query = '', limit = 50 } = {}) {
    const needle = String(query ?? '').trim().toLowerCase();
    const list = needle
      ? this.entries.filter((entry) => {
          const haystack = `${entry.text} ${(entry.tags ?? []).join(' ')}`.toLowerCase();
          return needle.split(/\s+/).every((word) => haystack.includes(word));
        })
      : this.entries;
    return list.slice(0, Math.max(1, Math.min(Number(limit) || 50, 200)));
  }

  remove(id) {
    const before = this.entries.length;
    this.entries = this.entries.filter((entry) => entry.id !== id);
    if (this.entries.length !== before) {
      this.save();
      return true;
    }
    return false;
  }

  clear() {
    const count = this.entries.length;
    this.entries = [];
    this.save();
    return count;
  }

  /**
   * Bloque para el prompt del sistema. Con `query` prioriza lo relacionado;
   * sin ella devuelve lo más reciente.
   */
  systemBlock({ query = '', limit = 12 } = {}) {
    const related = query ? this.list({ query, limit }) : [];
    const recent = this.list({ limit });
    const merged = [...related, ...recent.filter((entry) => !related.some((item) => item.id === entry.id))];
    const chosen = merged.slice(0, Math.max(1, Math.min(Number(limit) || 12, 30)));
    if (!chosen.length) return '';
    return [
      '[MEMORIA DEL USUARIO] Datos que ya te pidió recordar. Úsalos si vienen al caso; no los repitas sin motivo.',
      ...chosen.map((entry) => `- ${entry.text}${entry.tags?.length ? ` (${entry.tags.join(', ')})` : ''}`),
    ].join('\n');
  }
}

/* ------------------------------------------------------------------ */
/*  Herramientas del agente                                            */
/* ------------------------------------------------------------------ */

export const MEMORY_DECLARATIONS = [
  {
    name: 'memory_save',
    description:
      'Guarda en tu memoria persistente un dato que el usuario quiera que recuerdes (preferencias, proyectos, rutas, nombres). Úsalo cuando diga "recuerda", "ten en cuenta" o "no olvides".',
    parameters: {
      type: 'OBJECT',
      properties: {
        text: { type: 'STRING', description: 'El dato, en una frase clara y autosuficiente.' },
        tags: { type: 'STRING', description: 'Etiquetas separadas por comas (opcional).' },
      },
      required: ['text'],
    },
  },
  {
    name: 'memory_search',
    description: 'Busca en tu memoria persistente por palabras clave.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Palabras a buscar.' },
        limit: { type: 'INTEGER', description: 'Cuántos resultados (1-30).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'memory_list',
    description: 'Lista los datos guardados en tu memoria persistente.',
    parameters: {
      type: 'OBJECT',
      properties: {
        limit: { type: 'INTEGER', description: 'Cuántos mostrar (1-50).' },
      },
    },
  },
  {
    name: 'memory_delete',
    description: 'Borra de tu memoria un dato por su id (obtenido con memory_list o memory_search).',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Id del recuerdo, por ejemplo mem_a1b2c3d4.' },
      },
      required: ['id'],
    },
  },
];

export function createMemoryHandlers(store) {
  return {
    memory_save: ({ text, tags } = {}) => {
      const entry = store.add(text, { tags, source: 'agent' });
      return `Guardado en memoria: ${entry.text}`;
    },
    memory_search: ({ query, limit } = {}) => {
      const list = store.list({ query, limit });
      if (!list.length) return 'No hay recuerdos que coincidan.';
      return list.map((entry) => `${entry.id}: ${entry.text}`).join('\n');
    },
    memory_list: ({ limit } = {}) => {
      const list = store.list({ limit });
      if (!list.length) return 'La memoria está vacía.';
      return list.map((entry) => `${entry.id}: ${entry.text}`).join('\n');
    },
    memory_delete: ({ id } = {}) => {
      const removed = store.remove(String(id ?? '').trim());
      return removed ? `Recuerdo ${id} borrado.` : `No existe el recuerdo ${id}.`;
    },
  };
}
