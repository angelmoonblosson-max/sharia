/**
 * Personalización de SharIA: identidad, personalidad, aspecto, tipografía y menú.
 *
 * El archivo se guarda en SHARIA_DATA_DIR/ui.json y lo comparten el PC y el
 * móvil. Todo lo que entra se sanea aquí: la interfaz solo pinta lo que este
 * módulo devuelve, así que un valor absurdo o malicioso nunca llega al HTML.
 */
import fs from 'node:fs';
import path from 'node:path';

export const UI_LINK_IDS = ['memoria', 'tareas', 'panel', 'personalizar'];
export const UI_FONTS = [
  'sistema',
  'humana',
  'geometrica',
  'serif',
  'mono',
  'redondeada',
  'manuscrita',
  'elegante',
];
export const UI_DENSITIES = ['compacta', 'comoda', 'amplia'];
export const UI_BACKGROUND_FITS = ['cover', 'contain', 'repeat'];
export const UI_BACKGROUND_POSITIONS = ['center', 'top', 'bottom'];
export const UI_RESPONSE_LENGTHS = ['breve', 'normal', 'detallada'];
export const UI_EMOJI_MODES = ['auto', 'pocos', 'ninguno'];

const MAX_IMAGE = 220_000;
const MAX_BACKGROUND = 600_000;
const MAX_PERSONA = 2_000;
const MAX_CSS = 8_000;

const LINK_LABELS = {
  memoria: 'Memoria',
  tareas: 'Tareas',
  panel: 'Panel',
  personalizar: 'Personalizar',
};

const DEFAULT_LINKS = [
  { id: 'memoria', label: 'Memoria', visible: true },
  { id: 'tareas', label: 'Tareas', visible: true },
  { id: 'panel', label: 'Panel', visible: true },
  { id: 'personalizar', label: 'Personalizar', visible: true },
];

/** Configuración de fábrica. Devuelve siempre un objeto nuevo. */
export function defaultUi() {
  return {
    schema: 1,
    identity: {
      name: 'SharIA',
      tagline: 'IA local · PC y móvil',
      avatar: '',
      logo: '',
      welcome: '¿En qué puedo ayudarte?',
    },
    persona: {
      enabled: false,
      prompt: '',
      preset: 'libre',
    },
    theme: {
      accent: '#ffffff',
      glow: 42,
      brightness: 16,
      radius: 16,
      density: 'comoda',
      width: 278,
      customCss: '',
    },
    typography: {
      font: 'sistema',
      size: 15.5,
      line: 1.7,
    },
    background: {
      image: '',
      opacity: 100,
      blur: 0,
      dim: 55,
      fit: 'cover',
      position: 'center',
      fixed: true,
    },
    assistant: {
      model: '',
      temperature: 0.7,
      maxTokens: 0,
      voice: false,
      voiceName: '',
      sound: false,
      notify: false,
      suggestions: true,
      responseLength: 'normal',
      emojis: 'auto',
    },
    menu: {
      newChat: true,
      search: true,
      recent: true,
      links: DEFAULT_LINKS.map((link) => ({ ...link })),
    },
  };
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number * 10) / 10));
}

function safeText(value, max, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const clean = value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return clean ? clean.slice(0, max) : fallback;
}

function safeMultiline(value, max, fallback = '') {
  if (typeof value !== 'string') return fallback;
  const clean = value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\r\n?/g, '\n')
    .trim();
  return clean ? clean.slice(0, max) : fallback;
}

function safeHex(value, fallback) {
  if (typeof value !== 'string') return fallback;
  const clean = value.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(clean)) {
    return `#${clean[1]}${clean[1]}${clean[2]}${clean[2]}${clean[3]}${clean[3]}`;
  }
  if (/^#[0-9a-f]{6}$/.test(clean)) return clean;
  return fallback;
}

function safeAvatar(value, max = MAX_IMAGE) {
  if (typeof value !== 'string') return '';
  const clean = value.trim();
  if (!clean) return '';
  // Emoji o inicial corta.
  if (clean.length <= 16 && !/[\s<>"']/.test(clean)) return clean;
  // Imagen incrustada. Solo tipos que el navegador pinta como imagen.
  if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(clean) && clean.length <= max) {
    return clean;
  }
  return '';
}

/** Solo imágenes incrustadas (para el fondo no vale un emoji). */
function safeBackgroundImage(value, max = MAX_BACKGROUND) {
  if (typeof value !== 'string') return '';
  const clean = value.trim();
  if (!clean) return '';
  if (/^data:image\/(png|jpeg|webp|gif);base64,[a-z0-9+/=\s]+$/i.test(clean) && clean.length <= max) {
    return clean;
  }
  return '';
}

function safeInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function safeEnum(value, list, fallback) {
  return list.includes(value) ? value : fallback;
}

function safeModelId(value) {
  if (typeof value !== 'string') return '';
  const clean = value.trim();
  if (!/^[a-zA-Z0-9._:/-]{1,80}$/.test(clean)) return '';
  if (clean.startsWith('.') || clean.includes('..') || clean.includes('//')) return '';
  return clean;
}

function safeCss(value) {
  if (typeof value !== 'string') return '';
  return value
    .slice(0, MAX_CSS)
    .replace(/<\/?style/gi, '')
    .replace(/@import[^;]+;?/gi, '')
    .replace(/expression\s*\(/gi, '')
    .replace(/javascript\s*:/gi, '')
    .trim();
}

function safeFont(value) {
  return UI_FONTS.includes(value) ? value : 'sistema';
}

function safeDensity(value) {
  return UI_DENSITIES.includes(value) ? value : 'comoda';
}

function normalizeLinks(input) {
  const list = Array.isArray(input) ? input : [];
  const byId = new Map();
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id ?? '');
    if (!UI_LINK_IDS.includes(id) || byId.has(id)) continue;
    byId.set(id, item);
  }
  const links = UI_LINK_IDS.map((id) => {
    const item = byId.get(id);
    return {
      id,
      label: safeText(item?.label, 20, LINK_LABELS[id]),
      visible: item ? item.visible !== false : true,
    };
  });
  // Se permite reordenar: el orden de entrada manda para los enlaces presentes.
  const order = list
    .map((item) => (item && UI_LINK_IDS.includes(String(item.id ?? '')) ? String(item.id) : null))
    .filter(Boolean);
  links.sort((a, b) => {
    const ia = order.indexOf(a.id);
    const ib = order.indexOf(b.id);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  return links;
}

/**
 * Acepta cualquier cosa y devuelve una configuración segura y completa.
 * No lanza nunca: si algo no encaja, usa el valor de fábrica.
 */
export function sanitizeUi(raw) {
  const base = defaultUi();
  const src = raw && typeof raw === 'object' ? raw : {};
  const identity = src.identity && typeof src.identity === 'object' ? src.identity : {};
  const persona = src.persona && typeof src.persona === 'object' ? src.persona : {};
  const theme = src.theme && typeof src.theme === 'object' ? src.theme : {};
  const typography = src.typography && typeof src.typography === 'object' ? src.typography : {};
  const background = src.background && typeof src.background === 'object' ? src.background : {};
  const assistant = src.assistant && typeof src.assistant === 'object' ? src.assistant : {};
  const menu = src.menu && typeof src.menu === 'object' ? src.menu : {};

  const preset = safeText(persona.preset, 20, 'libre');
  return {
    schema: 1,
    identity: {
      name: safeText(identity.name, 32, base.identity.name),
      tagline: safeText(identity.tagline, 60, base.identity.tagline),
      avatar: safeAvatar(identity.avatar),
      logo: safeAvatar(identity.logo),
      welcome: safeText(identity.welcome, 90, base.identity.welcome),
    },
    persona: {
      enabled: persona.enabled === true,
      prompt: safeMultiline(persona.prompt, MAX_PERSONA, ''),
      preset: /^[a-z]{1,20}$/.test(preset) ? preset : 'libre',
    },
    theme: {
      accent: safeHex(theme.accent, base.theme.accent),
      glow: clampNumber(theme.glow, 0, 100, base.theme.glow),
      brightness: clampNumber(theme.brightness, 0, 70, base.theme.brightness),
      radius: clampNumber(theme.radius, 0, 26, base.theme.radius),
      density: safeDensity(theme.density),
      width: clampNumber(theme.width, 220, 340, base.theme.width),
      customCss: safeCss(theme.customCss),
    },
    typography: {
      font: safeFont(typography.font),
      size: clampNumber(typography.size, 13, 19, base.typography.size),
      line: clampNumber(typography.line, 1.4, 2, base.typography.line),
    },
    background: {
      image: safeBackgroundImage(background.image),
      opacity: clampNumber(background.opacity, 0, 100, base.background.opacity),
      blur: clampNumber(background.blur, 0, 24, base.background.blur),
      dim: clampNumber(background.dim, 0, 95, base.background.dim),
      fit: safeEnum(background.fit, UI_BACKGROUND_FITS, base.background.fit),
      position: safeEnum(background.position, UI_BACKGROUND_POSITIONS, base.background.position),
      fixed: background.fixed !== false,
    },
    assistant: {
      model: safeModelId(assistant.model),
      temperature: clampNumber(assistant.temperature, 0, 2, base.assistant.temperature),
      maxTokens: safeInt(assistant.maxTokens, 0, 8192, base.assistant.maxTokens),
      voice: assistant.voice === true,
      voiceName: safeText(assistant.voiceName, 80, ''),
      sound: assistant.sound === true,
      notify: assistant.notify === true,
      suggestions: assistant.suggestions !== false,
      responseLength: safeEnum(assistant.responseLength, UI_RESPONSE_LENGTHS, base.assistant.responseLength),
      emojis: safeEnum(assistant.emojis, UI_EMOJI_MODES, base.assistant.emojis),
    },
    menu: {
      newChat: menu.newChat !== false,
      search: menu.search !== false,
      recent: menu.recent !== false,
      links: normalizeLinks(menu.links),
    },
  };
}

/**
 * Bloque que se añade al sistema cuando la petición viene de la interfaz.
 * La personalidad cambia el estilo; nunca las reglas de seguridad ni la verdad.
 */
export function uiPromptBlock(ui) {
  const clean = sanitizeUi(ui);
  const parts = [];
  const name = clean.identity.name;
  if (name) parts.push(`Te llamas ${name}.`);
  if (clean.identity.tagline) parts.push(`Preséntate como: ${clean.identity.tagline}.`);
  if (clean.persona.enabled && clean.persona.prompt) {
    parts.push(`Personalidad elegida por el usuario: ${clean.persona.prompt}`);
  }
  if (clean.assistant.responseLength === 'breve') {
    parts.push('Responde breve: la idea principal primero y los detalles solo si hacen falta.');
  } else if (clean.assistant.responseLength === 'detallada') {
    parts.push('Responde con detalle y explica los pasos importantes, sin relleno.');
  }
  if (clean.assistant.emojis === 'ninguno') {
    parts.push('No uses emojis en las respuestas.');
  } else if (clean.assistant.emojis === 'pocos') {
    parts.push('Usa emojis solo de vez en cuando, nunca varios seguidos.');
  }
  if (!parts.length) return '';
  return [
    ...parts,
    'Mantén siempre la veracidad, las reglas de seguridad y el formato que ya tienes: ' +
      'estas preferencias solo cambian cómo hablas, nunca lo que puedes hacer ni lo que afirmas.',
  ].join(' ');
}

/** Lee ui.json; si no existe o está roto, devuelve la configuración de fábrica. */
export function loadUiConfig(file) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return sanitizeUi(JSON.parse(raw));
  } catch {
    return defaultUi();
  }
}

/** Guarda de forma atómica (archivo temporal + rename). */
export function saveUiConfig(file, ui) {
  const clean = sanitizeUi(ui);
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(clean, null, 2), 'utf8');
  fs.renameSync(temp, file);
  return clean;
}

/** Tamaño máximo del JSON serializado (para rechazar subidas enormes). */
export function uiByteSize(ui) {
  return Buffer.byteLength(JSON.stringify(sanitizeUi(ui)), 'utf8');
}
