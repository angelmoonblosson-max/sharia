/**
 * Capacidades multimedia sobre Gemini: imagen, voz, transcripción, música y
 * búsqueda web con fuentes. Todo con fetch nativo, sin dependencias.
 *
 * Las cuotas del plan gratuito son bajas para imagen/música: cuando se agotan,
 * el error se traduce a un mensaje claro en vez de un JSON críptico.
 */

const TIMEOUT_MS = 180_000;

export class MediaError extends Error {
  constructor(message, { kind = 'media', retryAfter = null, quota = false } = {}) {
    super(message);
    this.kind = kind;
    this.retryAfter = retryAfter;
    this.quota = quota;
  }
}

const IMAGE_MODELS = ['gemini-3.1-flash-image', 'gemini-2.5-flash-image', 'gemini-3.1-flash-lite-image', 'gemini-3-pro-image'];
const TTS_MODELS = ['gemini-3.1-flash-tts-preview', 'gemini-2.5-flash-preview-tts'];
const MUSIC_MODELS = ['lyria-3.5', 'lyria-3-pro-preview', 'lyria-3-clip-preview'];
const TRANSCRIBE_MODELS = ['gemini-3.5-transcribe', 'gemini-2.5-flash'];
const SEARCH_MODELS = ['gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-2.5-flash'];

export const VOICES = [
  'Puck', 'Charon', 'Kore', 'Fenrir', 'Aoede', 'Leda', 'Orus', 'Zephyr',
  'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome',
  'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar', 'Alnilam', 'Schedar',
  'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia',
  'Sadaltager', 'Sulafat',
];

function isRetryable(status) {
  return status === 429 || status === 500 || status === 503;
}

/** Traduce un error de la API a algo que el usuario (y el agente) entienda. */
function explain(body, status, model) {
  const error = body?.error ?? {};
  const details = error.details ?? [];
  const descriptions = details.map((entry) => entry?.description ?? '').filter(Boolean);
  const text = String(error.message ?? '');
  const perDay = descriptions.some((line) => /per day/i.test(line)) || /per day/i.test(text);
  const perMinute = descriptions.some((line) => /per minute/i.test(line)) || /per minute/i.test(text);

  if (status === 429) {
    const scope = perDay ? 'la cuota diaria' : perMinute ? 'la cuota por minuto' : 'la cuota';
    return new MediaError(
      `Se agotó ${scope} del plan gratuito para «${model}». ` +
        (perDay
          ? 'Se reinicia a medianoche (hora del Pacífico). Si necesitas más, activa la facturación en Google AI Studio.'
          : 'Espera un minuto y vuelve a intentarlo.'),
      { quota: true, retryAfter: 60 },
    );
  }
  if (status === 403) {
    return new MediaError(`Tu clave no tiene permiso para «${model}». Puede requerir facturación activada en Google AI Studio.`, { kind: 'permiso' });
  }
  if (status === 404) {
    return new MediaError(`El modelo «${model}» no está disponible para tu clave.`, { kind: 'modelo' });
  }
  return new MediaError(`Error de Gemini (${status}) en «${model}»: ${(error.message ?? 'sin detalle').slice(0, 300)}`);
}

async function callModel({ apiKey, baseUrl, model, body, timeoutMs = TIMEOUT_MS }) {
  let response;
  try {
    response = await fetch(`${baseUrl}/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new MediaError(
      error?.name === 'TimeoutError'
        ? `«${model}» tardó demasiado en responder (${Math.round(timeoutMs / 1000)} s).`
        : `No pude conectar con Gemini: ${error?.message ?? error}`,
      { kind: 'red' },
    );
  }
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = explain(data, response.status, model);
    error.status = response.status;
    throw error;
  }
  return data;
}

function firstInline(data, prefix = 'image/') {
  const parts = data?.candidates?.[0]?.content?.parts ?? [];
  return parts.find((part) => part?.inlineData?.data && String(part.inlineData.mimeType ?? '').startsWith(prefix))?.inlineData ?? null;
}

function allText(data) {
  return (data?.candidates?.[0]?.content?.parts ?? [])
    .filter((part) => part && part.thought !== true && typeof part.text === 'string')
    .map((part) => part.text)
    .join('')
    .trim();
}

/** Recorre modelos en orden y devuelve el primero que responda. */
async function tryModels(models, run) {
  const errors = [];
  for (const model of models) {
    try {
      return { model, value: await run(model) };
    } catch (error) {
      errors.push(error);
      // La cuota es por modelo: otro modelo del mismo tipo puede tener saldo.
    }
  }
  const best = errors.find((error) => error?.quota) ?? errors[errors.length - 1];
  throw best ?? new MediaError('No hay modelos disponibles.');
}

/* ----------------------------- Imagen ------------------------------ */

const ASPECTS = new Set(['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']);

const IMAGE_SIZES = {
  '1:1': [1024, 1024],
  '16:9': [1280, 720],
  '9:16': [720, 1280],
  '4:3': [1024, 768],
  '3:4': [768, 1024],
  '3:2': [1200, 800],
  '2:3': [800, 1200],
  '4:5': [864, 1080],
  '5:4': [1080, 864],
  '21:9': [1344, 576],
};

/**
 * Respaldo gratuito cuando la cuota de imágenes de Gemini está agotada.
 * No se usa para editar imágenes (solo texto → imagen).
 */
async function pollinationsImage({ prompt, aspect }) {
  const [width, height] = IMAGE_SIZES[aspect] ?? IMAGE_SIZES['1:1'];
  const url =
    `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}` +
    `?width=${width}&height=${height}&nologo=true&model=flux&seed=${Date.now() % 1_000_000}`;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) return null;
    const type = String(response.headers.get('content-type') ?? '');
    if (!type.startsWith('image/')) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length < 1024) return null;
    return {
      mimeType: type.split(';')[0] || 'image/jpeg',
      data: buffer.toString('base64'),
      text: 'Imagen creada con el servicio gratuito de respaldo (Pollinations · Flux) porque la cuota de imágenes de Gemini estaba agotada. Para usar solo Gemini, activa la facturación en Google AI Studio.',
      model: 'pollinations-flux',
      aspect,
    };
  } catch {
    return null;
  }
}

export async function generateImage({ apiKey, baseUrl, prompt, aspectRatio = '1:1', images = [] }) {
  const clean = String(prompt ?? '').trim();
  if (!clean) throw new MediaError('Falta la descripción de la imagen.');

  const parts = [{ text: clean }];
  for (const image of images) {
    parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
  }
  const aspect = ASPECTS.has(aspectRatio) ? aspectRatio : '1:1';

  let geminiError = null;
  try {
    const { model, value } = await tryModels(IMAGE_MODELS, async (candidate) => {
      const body = {
        contents: [{ role: 'user', parts }],
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspect } },
      };
      let data;
      try {
        data = await callModel({ apiKey, baseUrl, model: candidate, body });
      } catch (error) {
        // Algunos modelos no aceptan imageConfig: reintenta sin él.
        if (/imageConfig|aspect/i.test(error?.message ?? '')) {
          const { imageConfig, ...rest } = body.generationConfig;
          data = await callModel({ apiKey, baseUrl, model: candidate, body: { ...body, generationConfig: rest } });
        } else {
          throw error;
        }
      }
      const inline = firstInline(data);
      if (!inline) {
        const note = allText(data);
        throw new MediaError(
          'El modelo no devolvió ninguna imagen' + (note ? ` (dijo: ${note.slice(0, 160)})` : '.'),
          { kind: 'vacio' },
        );
      }
      return { mimeType: inline.mimeType || 'image/png', data: inline.data, text: allText(data) };
    });

    return { ...value, model, aspect };
  } catch (error) {
    geminiError = error;
  }

  // Si Gemini no tiene cuota, usa el respaldo gratuito (solo texto → imagen).
  if (!images.length) {
    const backup = await pollinationsImage({ prompt: clean, aspect });
    if (backup) return backup;
  }

  throw geminiError;
}

/* ------------------------------ Voz -------------------------------- */

/** Envuelve PCM 16 bits little-endian en un WAV reproducible. */
export function pcmToWav(pcm, { sampleRate = 24000, channels = 1 } = {}) {
  const buffer = Buffer.isBuffer(pcm) ? pcm : Buffer.from(pcm, 'base64');
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + buffer.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * channels * 2, 28);
  header.writeUInt16LE(channels * 2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(buffer.length, 40);
  return Buffer.concat([header, buffer]);
}

/** Convierte audio/l16;rate=24000;channels=1 a WAV. */
export function toWav(inline) {
  const mime = String(inline.mimeType ?? '');
  const raw = Buffer.from(inline.data, 'base64');
  if (/wav/i.test(mime)) return { buffer: raw, mimeType: 'audio/wav' };
  if (/mpeg|mp3/i.test(mime)) return { buffer: raw, mimeType: 'audio/mpeg' };
  const rate = Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000);
  const channels = Number(/channels=(\d+)/.exec(mime)?.[1] ?? 1);
  return { buffer: pcmToWav(raw, { sampleRate: rate, channels }), mimeType: 'audio/wav' };
}

export async function speak({ apiKey, baseUrl, text, voice = 'Puck', style = '' }) {
  const clean = String(text ?? '').trim();
  if (!clean) throw new MediaError('Falta el texto que quieres que diga.');
  const chosen = VOICES.includes(voice) ? voice : 'Puck';
  const prompt = style ? `Di esto con este estilo (${style}): ${clean}` : clean;

  const { model, value } = await tryModels(TTS_MODELS, async (candidate) => {
    const data = await callModel({
      apiKey,
      baseUrl,
      model: candidate,
      body: {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: chosen } } },
        },
      },
    });
    const inline = firstInline(data, 'audio/');
    if (!inline) throw new MediaError('El modelo de voz no devolvió audio.');
    return toWav(inline);
  });

  return { ...value, model, voice: chosen };
}

/* -------------------------- Transcripción --------------------------- */

export async function transcribe({ apiKey, baseUrl, audio, prompt = '' }) {
  const { model, value } = await tryModels(TRANSCRIBE_MODELS, async (candidate) => {
    const data = await callModel({
      apiKey,
      baseUrl,
      model: candidate,
      body: {
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt || 'Transcribe literalmente todo el audio. Si hay varias personas, indica quién habla cuando se distinga. No resumas.' },
              { inlineData: { mimeType: audio.mimeType, data: audio.data } },
            ],
          },
        ],
      },
    });
    const text = allText(data);
    if (!text) throw new MediaError('No se pudo extraer texto del audio.');
    return text;
  });
  return { text: value, model };
}

/* ----------------------------- Música ------------------------------- */

export async function generateMusic({ apiKey, baseUrl, prompt, seconds = 20 }) {
  const clean = String(prompt ?? '').trim();
  if (!clean) throw new MediaError('Falta la descripción de la música.');

  const { model, value } = await tryModels(MUSIC_MODELS, async (candidate) => {
    const data = await callModel({
      apiKey,
      baseUrl,
      model: candidate,
      timeoutMs: 240_000,
      body: {
        contents: [{ role: 'user', parts: [{ text: `${clean}. Duración aproximada: ${Math.min(Math.max(Number(seconds) || 20, 5), 60)} segundos.` }] }],
      },
    });
    const inline = firstInline(data, 'audio/');
    if (!inline) throw new MediaError('El modelo de música no devolvió audio.');
    return toWav(inline);
  });

  return { ...value, model };
}

/* ------------------------ Guion para vídeo -------------------------- */

const TEXT_MODELS = ['gemini-3.5-flash', 'gemini-3-flash-preview', 'gemini-2.5-flash'];

/** Escribe una narración breve y natural para un vídeo. */
export async function writeNarration({ apiKey, baseUrl, brief, seconds = 12 }) {
  const clean = String(brief ?? '').trim();
  if (!clean) throw new MediaError('Falta el tema del vídeo.');
  const words = Math.max(20, Math.min(140, Math.round((Number(seconds) || 12) * 2.3)));

  const { model, value } = await tryModels(TEXT_MODELS, async (candidate) => {
    const data = await callModel({
      apiKey,
      baseUrl,
      model: candidate,
      body: {
        contents: [
          {
            role: 'user',
            parts: [
              {
                text:
                  `Escribe la narración en off para un vídeo sobre: ${clean}.\n` +
                  `Requisitos: unas ${words} palabras, tono natural y directo, sin títulos, sin acotaciones, sin comillas, sin markdown. ` +
                  'Debe sonar bien leída en voz alta y encajar con imágenes que se van sucediendo.',
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.85, maxOutputTokens: 600 },
      },
    });
    const text = allText(data);
    if (!text) throw new MediaError('El modelo no escribió la narración.');
    return text.replace(/^["'«»\s]+|["'«»\s]+$/g, '');
  });

  return { text: value, model };
}

/* --------------------------- Búsqueda web --------------------------- */

function decodeEntities(value) {
  return String(value ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/\s+/g, ' ')
    .trim();
}

function realBingLink(link) {
  try {
    const target = new URL(link);
    const real = target.searchParams.get('url');
    if (real) return decodeURIComponent(real);
  } catch {
    // enlace normal
  }
  return String(link ?? '').replace(/&amp;/g, '&');
}

/** Respaldo sin clave: titulares y resultados de Bing en formato RSS. */
async function bingSearch(query) {
  const wanted = encodeURIComponent(query);
  const feeds = [
    `https://www.bing.com/news/search?format=rss&q=${wanted}`,
    `https://www.bing.com/search?format=rss&q=${wanted}`,
  ];
  const found = [];
  const seen = new Set();

  for (const feed of feeds) {
    let text = '';
    try {
      const response = await fetch(feed, {
        headers: {
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36',
          'accept-language': 'es-ES,es;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(25_000),
      });
      if (!response.ok) continue;
      text = await response.text();
    } catch {
      continue;
    }

    for (const match of text.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const block = match[1];
      const title = decodeEntities(/<title>([\s\S]*?)<\/title>/.exec(block)?.[1] ?? '');
      const link = realBingLink(/<link>([\s\S]*?)<\/link>/.exec(block)?.[1] ?? '');
      const description = decodeEntities(/<description>([\s\S]*?)<\/description>/.exec(block)?.[1] ?? '');
      const key = `${title}|${link}`;
      if (!title || seen.has(key)) continue;
      seen.add(key);
      found.push({ title, uri: link, description: description.slice(0, 360) });
      if (found.length >= 8) break;
    }
    if (found.length >= 8) break;
  }

  if (!found.length) return null;
  const text = found
    .map((item, index) => `${index + 1}. ${item.title}${item.description ? ` — ${item.description}` : ''}`)
    .join('\n');
  return {
    text:
      `Resultados en tiempo real de Bing para «${query}»:\n${text}\n\n` +
      'Usa estos resultados para responder; si necesitas el detalle exacto, abre la fuente con fetch_url.',
    sources: found.map((item) => ({ title: item.title, uri: item.uri })),
    model: 'bing-rss',
  };
}

export async function webSearch({ apiKey, baseUrl, query }) {
  const clean = String(query ?? '').trim();
  if (!clean) throw new MediaError('Falta la búsqueda.');

  let geminiError = null;
  try {
    const { model, value } = await tryModels(SEARCH_MODELS, async (candidate) => {
      const data = await callModel({
        apiKey,
        baseUrl,
        model: candidate,
        body: {
          contents: [{ role: 'user', parts: [{ text: clean }] }],
          tools: [{ google_search: {} }],
        },
      });
      const text = allText(data);
      if (!text) throw new MediaError('La búsqueda no devolvió respuesta.');

      const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      const sources = [];
      for (const chunk of chunks) {
        const uri = chunk?.web?.uri;
        const title = chunk?.web?.title;
        if (uri && !sources.some((item) => item.uri === uri)) {
          sources.push({ title: title || uri, uri });
        }
      }
      return { text, sources };
    });

    return { ...value, model };
  } catch (error) {
    geminiError = error;
  }

  const backup = await bingSearch(clean);
  if (backup) return backup;
  throw geminiError;
}
