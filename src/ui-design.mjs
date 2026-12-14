/**
 * Diseñador con IA del estudio de personalización.
 *
 * El usuario describe cómo quiere su SharIA (o adjunta fotos de referencia) y
 * el modelo devuelve una propuesta de configuración. Aquí se valida, se mezcla
 * con la configuración actual y se sanea: el modelo nunca escribe HTML.
 */
import { sanitizeUi } from './ui-config.mjs';

const MAX_REPLY = 4_000;

/** Vista compacta de la configuración, sin imágenes ni CSS enorme. */
export function describeUi(ui) {
  const clean = sanitizeUi(ui);
  const links = clean.menu.links.map((link) => `${link.id}:${link.visible ? 'sí' : 'no'}:${link.label}`);
  return [
    `Identidad: nombre="${clean.identity.name}", frase="${clean.identity.tagline}", bienvenida="${clean.identity.welcome}", avatar=${clean.identity.avatar ? 'imagen/emoji' : 'no'}, logo=${clean.identity.logo ? 'imagen/emoji' : 'no'}.`,
    `Personalidad: ${clean.persona.enabled ? 'activada' : 'desactivada'}${clean.persona.prompt ? `, texto="${clean.persona.prompt.slice(0, 500)}"` : ''}.`,
    `Aspecto: acento=${clean.theme.accent}, luz=${clean.theme.brightness}, resplandor=${clean.theme.glow}, redondeo=${clean.theme.radius}, densidad=${clean.theme.density}, barra=${clean.theme.width}px.`,
    `Fondo: ${clean.background.image ? 'imagen propia' : 'sin imagen'}, opacidad=${clean.background.opacity}, desenfoque=${clean.background.blur}, oscurecido=${clean.background.dim}, ajuste=${clean.background.fit}, posición=${clean.background.position}.`,
    `Tipografía: fuente=${clean.typography.font}, tamaño=${clean.typography.size}, interlineado=${clean.typography.line}.`,
    `Menú: nuevoChat=${clean.menu.newChat}, buscador=${clean.menu.search}, recientes=${clean.menu.recent}, enlaces=[${links.join(', ')}].`,
    `IA: modelo=${clean.assistant.model || 'el del servidor'}, temperatura=${clean.assistant.temperature}, máximo de tokens=${clean.assistant.maxTokens || 'automático'}, longitud=${clean.assistant.responseLength}, emojis=${clean.assistant.emojis}, voz=${clean.assistant.voice ? 'sí' : 'no'}, sonido=${clean.assistant.sound ? 'sí' : 'no'}, sugerencias=${clean.assistant.suggestions ? 'sí' : 'no'}.`,
  ].join('\n');
}

export function designSystemPrompt(ui) {
  return [
    'Eres el diseñador de SharIA, la IA local del usuario. Tu trabajo es convertir lo que pide en una configuración de la interfaz y del comportamiento.',
    'Responde SIEMPRE en español y SOLO con un objeto JSON válido, sin markdown ni texto fuera del JSON, con esta forma:',
    '{"reply":"2 a 5 frases explicando qué cambiaste y qué falta por decidir","ui":{...cambios parciales...}}',
    'Si el usuario solo saluda, pregunta algo o pide una foto que no puedes incrustar, devuelve "ui":{}.',
    '',
    'Puedes cambiar estas claves (solo las que necesites):',
    '- identity: name (máx. 32), tagline (máx. 60), welcome (máx. 90).',
    '- persona: enabled (booleano), prompt (texto libre, máx. 2000), preset (libre, gatito, pirata, mentor, cientifico, poeta, sarcastico, breve).',
    '- theme: accent ("#rrggbb"), glow (0-100), brightness (0-70), radius (0-26), density (compacta, comoda, amplia), width (220-340), customCss (máx. 8000).',
    '- typography: font (sistema, humana, geometrica, serif, mono, redondeada, manuscrita, elegante), size (13-19), line (1.4-2).',
    '- background: opacity (0-100), blur (0-24), dim (0-95), fit (cover, contain, repeat), position (center, top, bottom).',
    '- menu: newChat, search, recent (booleanos), links (lista de {id, label, visible} con id memoria, tareas, panel o personalizar; label máx. 20).',
    '- assistant: model (id exacto del modelo, o "" para el del servidor), temperature (0-2), maxTokens (0-8192, 0 = automático), voice, sound, notify, suggestions (booleanos), responseLength (breve, normal, detallada), emojis (auto, pocos, ninguno).',
    '',
    'Reglas:',
    '- No puedes incrustar imágenes ni inventar data URLs. Si el usuario adjunta una foto y quiere usarla de fondo, avatar o logo, explícale que pulse Aspecto → Fondo o Identidad → Subir imagen, o que la adjunte aquí para inspirarte; no pongas image, avatar ni logo con datos.',
    '- Si pide "algo como la foto", elige colores, luz, tipografía y fondo a partir de lo que se ve, sin copiar marcas ni texto de la imagen.',
    '- La personalidad y estas preferencias cambian cómo habla: nunca la verdad, la seguridad, el agente ni lo que puede hacer.',
    '- No propongas CSS que oculte controles de seguridad, botones de enviar/guardar ni nada que impida usar la app.',
    '- Sé concreto y estético; evita cambios enormes si con dos ajustes basta. Puedes proponer varios a la vez si el usuario lo pide ("todo").',
    '',
    'Configuración actual:',
    describeUi(ui),
  ].join('\n');
}

function cleanReply(value) {
  if (typeof value !== 'string') return '';
  const clean = value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\r\n?/g, '\n')
    .trim();
  return clean.slice(0, MAX_REPLY);
}

/**
 * Acepta texto normal, JSON con fences o JSON rodeado de prosa.
 * Nunca lanza: si no hay JSON, devuelve el texto como respuesta de chat.
 */
export function parseDesignReply(raw) {
  const text = cleanReply(raw);
  if (!text) return { reply: '', ui: null };

  let candidate = text;
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) candidate = fence[1];
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) candidate = candidate.slice(start, end + 1);

  try {
    const data = JSON.parse(candidate);
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { reply: text, ui: null };
    return {
      reply: cleanReply(data.reply ?? data.message ?? '') || 'He preparado una propuesta.',
      ui: data.ui && typeof data.ui === 'object' && !Array.isArray(data.ui) ? data.ui : null,
    };
  } catch {
    return { reply: text, ui: null };
  }
}

/** Mezcla un cambio parcial con la configuración actual sin perder lo demás. */
export function mergeUiPatch(current, patch) {
  const base = sanitizeUi(current);
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return base;
  const next = JSON.parse(JSON.stringify(base));

  for (const section of ['identity', 'persona', 'theme', 'typography', 'background', 'assistant']) {
    const value = patch[section];
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      next[section] = { ...next[section], ...value };
    }
  }

  const menu = patch.menu;
  if (menu && typeof menu === 'object' && !Array.isArray(menu)) {
    if (typeof menu.newChat === 'boolean') next.menu.newChat = menu.newChat;
    if (typeof menu.search === 'boolean') next.menu.search = menu.search;
    if (typeof menu.recent === 'boolean') next.menu.recent = menu.recent;
    if (Array.isArray(menu.links)) {
      const byId = new Map();
      for (const item of menu.links) {
        if (!item || typeof item !== 'object') continue;
        const id = String(item.id ?? '');
        if (id) byId.set(id, item);
      }
      next.menu.links = next.menu.links.map((link) => {
        const change = byId.get(link.id);
        return change ? { ...link, ...change } : link;
      });
      const order = menu.links
        .map((item) => (item && typeof item === 'object' ? String(item.id ?? '') : ''))
        .filter((id) => next.menu.links.some((link) => link.id === id));
      if (order.length) {
        next.menu.links.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
      }
    }
  }

  return sanitizeUi(next);
}
