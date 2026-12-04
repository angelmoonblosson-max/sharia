/**
 * Almacén de sesiones en memoria con caducidad.
 * Cada sesión guarda el historial en el formato nativo de Gemini:
 * [{ role: 'user' | 'model', parts: [{ text }] }]
 */
export class SessionStore {
  constructor({ ttlMs = 60 * 60_000, maxSessions = 200, maxTurns = 60 } = {}) {
    this.ttlMs = ttlMs;
    this.maxSessions = maxSessions;
    this.maxTurns = maxTurns;
    this.map = new Map();
    this.timer = setInterval(() => this.prune(), Math.min(ttlMs, 5 * 60_000));
    this.timer.unref?.();
  }

  get(id) {
    if (!id) return null;
    const session = this.map.get(id);
    if (!session) return null;
    if (Date.now() - session.updatedAt > this.ttlMs) {
      this.map.delete(id);
      return null;
    }
    return session;
  }

  getOrCreate(id) {
    const existing = this.get(id);
    if (existing) return existing;
    const session = { id, contents: [], updatedAt: Date.now() };
    this.map.set(id, session);
    if (this.map.size > this.maxSessions) this.prune(true);
    return session;
  }

  append(id, contents) {
    const session = this.getOrCreate(id);
    session.contents.push(...contents);
    if (session.contents.length > this.maxTurns) {
      session.contents = session.contents.slice(-this.maxTurns);
    }
    session.updatedAt = Date.now();
    return session;
  }

  clear(id) {
    this.map.delete(id);
  }

  prune(force = false) {
    const now = Date.now();
    for (const [id, session] of this.map) {
      if (force || now - session.updatedAt > this.ttlMs) {
        this.map.delete(id);
        if (!force) continue;
      }
      if (force && this.map.size <= this.maxSessions) break;
    }
  }

  get size() {
    return this.map.size;
  }
}
