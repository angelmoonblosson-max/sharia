import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  generateImage,
  speak as synthSpeech,
  transcribe as transcribeAudio,
  generateMusic,
  webSearch,
  writeNarration,
} from './media.mjs';
import { makeVideo, makeBackdrops, brandImage, makeAmbientMusic } from './video.mjs';
import { renderPoster } from './local-image.mjs';

const MAX_FILE = 200 * 1024 * 1024;
const MAX_INLINE_MEDIA = 14 * 1024 * 1024;
const HTTP_TIMEOUT_MS = 60_000;

const MIME_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'audio/wav': 'wav',
  'audio/mpeg': 'mp3',
  'video/mp4': 'mp4',
};

function safeName(value) {
  return String(value ?? '')
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'archivo';
}

function stamp() {
  return new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
}

function dataUrl(mimeType, base64) {
  return `data:${mimeType};base64,${base64}`;
}

/** Capacidades extra: arte, voz, búsqueda, red, sistema y autoedición. */
export function createCapabilities({
  workdir,
  appDir,
  apiKey,
  baseUrl,
  resolve,
  escapePs,
  runPowerShell,
  PS_HEADER,
  unrestricted = false,
}) {
  const mediaDir = path.join(workdir, 'media');
  const appFiles = ['src', 'public', 'scripts', 'test.mjs', 'README.md', 'package.json', '.env.example'];

  async function saveMedia(kind, mimeType, base64, hint = '') {
    const ext = MIME_EXT[mimeType] ?? 'bin';
    const dir = path.join(mediaDir, kind);
    await fsp.mkdir(dir, { recursive: true });
    const name = `${stamp()}-${safeName(hint)}.${ext}`;
    const full = path.join(dir, name);
    await fsp.writeFile(full, Buffer.from(base64, 'base64'));
    return { full, rel: path.relative(workdir, full).split(path.sep).join('/') };
  }

  async function readImageSource(source) {
    const value = String(source ?? '').trim();
    if (!value) throw new Error('Indica la imagen: una ruta de la carpeta de trabajo o una URL.');
    if (/^https?:\/\//i.test(value)) {
      const response = await fetch(value, { signal: AbortSignal.timeout(30_000) });
      if (!response.ok) throw new Error(`No pude descargar la imagen (${response.status}).`);
      const type = response.headers.get('content-type') ?? '';
      if (!type.startsWith('image/')) throw new Error(`Esa URL no es una imagen (${type || 'tipo desconocido'}).`);
      const buffer = Buffer.from(await response.arrayBuffer());
      return { mimeType: type.split(';')[0], data: buffer.toString('base64'), label: value };
    }
    const full = resolve(value);
    const stat = await fsp.stat(full);
    if (stat.size > MAX_FILE) throw new Error('La imagen es demasiado grande (máximo 200 MB).');
    const ext = path.extname(full).toLowerCase().replace('.', '');
    const mimeType = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', avif: 'image/avif' }[ext];
    if (!mimeType) throw new Error(`No reconozco el formato de imagen «${path.basename(full)}».`);
    return { mimeType, data: (await fsp.readFile(full)).toString('base64'), label: value };
  }

  async function latestScreenshot() {
    const dir = path.join(workdir, 'screenshots');
    const files = (await fsp.readdir(dir).catch(() => []))
      .filter((name) => name.toLowerCase().endsWith('.png'))
      .sort();
    if (!files.length) return null;
    return path.join(dir, files[files.length - 1]);
  }

  /* ------------------------- Imagen ------------------------- */

  async function generateImageTool({ prompt, aspect = '1:1', name = '' } = {}) {
    let image;
    let local = false;
    try {
      image = await generateImage({ apiKey, baseUrl, prompt, aspectRatio: aspect });
    } catch (error) {
      // Sin cuota de IA: no dejamos al usuario sin imagen. Creamos un diseño
      // tipográfico local con el texto de su idea.
      const poster = await renderPoster({
        workdir,
        prompt,
        aspect,
        tag: 'Diseño local · IA de imagen sin cuota',
        name,
      });
      image = {
        mimeType: poster.mimeType,
        data: poster.buffer.toString('base64'),
        text: `Diseño creado en tu equipo (${error.message.slice(0, 160)})`,
        model: 'motor-local',
        aspect,
      };
      local = true;
    }

    if (image.model === 'pollinations-flux') {
      const branded = await brandImage({
        appDir,
        buffer: Buffer.from(image.data, 'base64'),
        mimeType: image.mimeType,
      }).catch(() => null);
      if (branded) {
        image.data = branded.buffer.toString('base64');
        image.mimeType = branded.mimeType;
      }
    }

    const saved = await saveMedia('imagenes', image.mimeType, image.data, name || prompt.slice(0, 40));
    return {
      output:
        `Imagen creada: ${saved.rel}\n` +
        `Modelo: ${image.model} · formato ${image.aspect}` +
        (image.text ? `\nNota: ${image.text.slice(0, 240)}` : ''),
      media: [{
        kind: 'image',
        mimeType: image.mimeType,
        data: image.data,
        path: saved.rel,
        label: local ? 'Diseño creado (local)' : 'Imagen generada',
      }],
    };
  }

  async function editImageTool({ image, prompt, name = '' } = {}) {
    const source = await readImageSource(image);
    const result = await generateImage({
      apiKey,
      baseUrl,
      prompt: `Edita esta imagen siguiendo esta instrucción: ${String(prompt ?? '').trim()}`,
      images: [{ mimeType: source.mimeType, data: source.data }],
    });
    const saved = await saveMedia('imagenes', result.mimeType, result.data, name || 'edicion');
    return {
      output: `Imagen editada: ${saved.rel}\nModelo: ${result.model}`,
      media: [{ kind: 'image', mimeType: result.mimeType, data: result.data, path: saved.rel, label: 'Imagen editada' }],
    };
  }

  async function viewImage({ source, question = '' } = {}) {
    const target = source ? String(source) : await latestScreenshot();
    if (!target) throw new Error('No hay capturas todavía. Indica una ruta o una URL de imagen.');
    const image = await readImageSource(target);
    return {
      output:
        `Imagen cargada: ${image.label} (${image.mimeType}).` +
        (question ? `\nLa analizas para responder: ${question}` : '\nAnalízala y describe lo relevante.'),
      inline: [{ mimeType: image.mimeType, data: image.data }],
      media: [{ kind: 'image', mimeType: image.mimeType, data: image.data, label: 'Imagen analizada' }],
    };
  }

  /* -------------------------- Voz --------------------------- */

  async function readAudioSource(source) {
    const value = String(source ?? '').trim();
    if (!value) throw new Error('Indica el archivo de audio.');
    const full = resolve(value);
    const stat = await fsp.stat(full);
    if (stat.size > MAX_FILE) throw new Error('El audio es demasiado grande.');
    const ext = path.extname(full).toLowerCase().replace('.', '');
    const mimeType = {
      wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg',
      opus: 'audio/opus', flac: 'audio/flac', aac: 'audio/aac', webm: 'audio/webm',
    }[ext];
    if (!mimeType) throw new Error(`No reconozco el formato de audio «${path.basename(full)}».`);
    return { mimeType, data: (await fsp.readFile(full)).toString('base64'), label: value };
  }

  async function speakTool({ text, voice = 'Puck', style = '', play = false, name = '' } = {}) {
    const audio = await synthSpeech({ apiKey, baseUrl, text, voice, style });
    const saved = await saveMedia('audio', audio.mimeType, audio.buffer.toString('base64'), name || text.slice(0, 30));
    if (play) {
      spawn('powershell.exe', ['-NoProfile', '-Command', `Start-Process '${saved.full.replace(/'/g, "''")}'`], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
    }
    return {
      output: `Audio creado: ${saved.rel} (voz ${audio.voice}, ${Math.round(audio.buffer.length / 1024)} KB)${play ? '. Reproduciéndose en el equipo.' : ''}`,
      media: [{ kind: 'audio', mimeType: audio.mimeType, data: audio.buffer.toString('base64'), path: saved.rel, label: 'Voz generada' }],
    };
  }

  async function transcribeTool({ source, instructions = '' } = {}) {
    const audio = await readAudioSource(source);
    const result = await transcribeAudio({ apiKey, baseUrl, audio, prompt: instructions });
    return `Transcripción (${path.basename(String(source))}, modelo ${result.model}):\n\n${result.text}`;
  }

  async function musicTool({ prompt, seconds = 20, play = false, name = '' } = {}) {
    let track;
    let note = '';
    try {
      track = await generateMusic({ apiKey, baseUrl, prompt, seconds });
    } catch (error) {
      // Sin cuota de Lyria: componemos un ambiente local para no dejarlo vacío.
      const local = await makeAmbientMusic({ appDir, seconds, seed: prompt });
      track = { ...local, model: 'compositor-local' };
      note = `\nNota: composición local (${error.message.slice(0, 160)})`;
    }
    const saved = await saveMedia('audio', track.mimeType, track.buffer.toString('base64'), name || `musica-${prompt.slice(0, 20)}`);
    if (play) {
      spawn('powershell.exe', ['-NoProfile', '-Command', `Start-Process '${saved.full.replace(/'/g, "''")}'`], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
    }
    return {
      output: `Música creada: ${saved.rel} (${Math.round(track.buffer.length / 1024)} KB, modelo ${track.model})${play ? '. Reproduciéndose en el equipo.' : ''}${note}`,
      media: [{ kind: 'audio', mimeType: track.mimeType, data: track.buffer.toString('base64'), path: saved.rel, label: 'Música generada' }],
    };
  }

  /* ------------------------- Vídeo -------------------------- */

  async function generateVideoTool({
    prompt,
    images = [],
    narration = '',
    seconds = 12,
    aspect = '16:9',
    music = false,
    voice = 'Puck',
    name = '',
  } = {}) {
    const brief = String(prompt ?? '').trim();
    if (!brief) throw new Error('Falta el tema del vídeo.');

    const total = Math.min(Math.max(Number(seconds) || 12, 3), 60);
    const ratio = ['16:9', '9:16', '1:1', '4:5'].includes(aspect) ? aspect : '16:9';
    const scenes = Math.min(5, Math.max(2, Math.round(total / 4)));
    const tempDir = path.join(workdir, '.agent', `video-${Date.now()}`);
    await fsp.mkdir(tempDir, { recursive: true });

    const notes = [];
    const frames = [];

    try {
      const provided = Array.isArray(images) ? images.filter(Boolean).slice(0, 8) : [];

      if (provided.length) {
        for (let index = 0; index < provided.length; index += 1) {
          const image = await readImageSource(provided[index]);
          const ext = MIME_EXT[image.mimeType] ?? 'png';
          const file = path.join(tempDir, `entrada-${index}.${ext}`);
          await fsp.writeFile(file, Buffer.from(image.data, 'base64'));
          frames.push(file);
        }
      } else {
        // Intenta crear una imagen por escena. Si la cuota de imagen está
        // agotada, cada escena recibe un diseño local tipográfico.
        let localScenes = 0;
        for (let index = 0; index < scenes; index += 1) {
          try {
            const image = await generateImage({
              apiKey,
              baseUrl,
              prompt:
                `${brief}. Escena ${index + 1} de ${scenes}: un plano diferente, coherente con el resto. ` +
                'Estilo cinematográfico, buena iluminación. Sin texto, sin letras, sin marcas de agua.',
              aspectRatio: ratio,
            });
            const ext = MIME_EXT[image.mimeType] ?? 'png';
            const file = path.join(tempDir, `escena-${index}.${ext}`);
            await fsp.writeFile(file, Buffer.from(image.data, 'base64'));
            frames.push(file);
          } catch (error) {
            try {
              const poster = await renderPoster({
                workdir,
                prompt: brief,
                aspect: ratio,
                index,
                total: scenes,
                tag: `Escena ${index + 1} · diseño local`,
              });
              const file = path.join(tempDir, `escena-local-${index}.png`);
              await fsp.writeFile(file, poster.buffer);
              frames.push(file);
              localScenes += 1;
            } catch {
              notes.push(`Escena ${index + 1}: no se pudo generar imagen (${error.message.slice(0, 120)}).`);
            }
          }
        }
        if (frames.length === 0) {
          const backgrounds = await makeBackdrops({
            appDir,
            outDir: tempDir,
            count: scenes,
            aspect: ratio,
            onNote: () => {},
          });
          frames.push(...backgrounds);
          notes.push('Usé fondos abstractos porque la generación de imágenes no estaba disponible.');
        } else if (localScenes > 0) {
          notes.push(`${localScenes} escena(s) usan diseño tipográfico local porque la cuota de imágenes de IA está agotada.`);
        }
      }

      let script = String(narration ?? '').trim();
      if (!script) {
        try {
          const written = await writeNarration({ apiKey, baseUrl, brief, seconds: total });
          script = written.text;
        } catch {
          script = brief;
        }
      }

      let voiceFile = null;
      if (script) {
        try {
          const audio = await synthSpeech({ apiKey, baseUrl, text: script, voice });
          voiceFile = path.join(tempDir, 'narracion.wav');
          await fsp.writeFile(voiceFile, audio.buffer);
        } catch (error) {
          notes.push(`Sin narración: ${error.message.slice(0, 120)}`);
        }
      }

      let musicFile = null;
      if (music) {
        try {
          const track = await generateMusic({ apiKey, baseUrl, prompt: `Música de fondo para: ${brief}`, seconds: total });
          musicFile = path.join(tempDir, 'musica.wav');
          await fsp.writeFile(musicFile, track.buffer);
        } catch (error) {
          notes.push(`Sin música: ${error.message.slice(0, 120)}`);
        }
      }

      const dir = path.join(mediaDir, 'videos');
      await fsp.mkdir(dir, { recursive: true });
      const outFile = path.join(dir, `${stamp()}-${safeName(name || brief)}.mp4`);

      const video = await makeVideo({
        appDir,
        workdir,
        images: frames,
        narration: voiceFile,
        music: musicFile,
        seconds: total,
        aspect: ratio,
        outFile,
        onNote: () => {},
      });

      const rel = path.relative(workdir, outFile).split(path.sep).join('/');
      const sizeMb = (video.size / 1024 / 1024).toFixed(1);
      return {
        output:
          `Vídeo creado: ${rel} (${video.seconds.toFixed(1)} s · ${sizeMb} MB · ${ratio}).\n` +
          (script ? `Narración: «${script.slice(0, 260)}${script.length > 260 ? '…' : ''}»\n` : 'Sin narración.\n') +
          (notes.length ? `Notas:\n- ${notes.join('\n- ')}` : 'Listo para ver o descargar.'),
        // El vídeo se sirve desde /media/… (no se mete en el chat como base64).
        media: [{ kind: 'video', mimeType: 'video/mp4', path: rel, label: 'Vídeo generado' }],
      };
    } finally {
      fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  /* ------------------------ Búsqueda ------------------------ */

  async function searchTool({ query, save = false } = {}) {
    const result = await webSearch({ apiKey, baseUrl, query });
    const sources = result.sources.length
      ? '\n\nFuentes:\n' + result.sources.map((item, index) => `${index + 1}. ${item.title} — ${item.uri}`).join('\n')
      : '';
    let savedNote = '';
    if (save) {
      const saved = await saveMedia('textos', 'text/plain', Buffer.from(`${result.text}\n${sources}`, 'utf8').toString('base64'), `busqueda-${safeName(query)}`);
      savedNote = `\n\nGuardado en: ${saved.rel}`;
    }
    return `Búsqueda web (${result.model}):\n${result.text}${sources}${savedNote}`;
  }

  /* --------------------------- Red -------------------------- */

  async function httpTool({ url, method = 'GET', headers = {}, body = '', save = '' } = {}) {
    const target = String(url ?? '').trim();
    if (!/^https?:\/\//i.test(target)) throw new Error('Indica una URL http:// o https:// válida.');
    const verb = String(method ?? 'GET').toUpperCase();
    const response = await fetch(target, {
      method: verb,
      headers: typeof headers === 'string' ? JSON.parse(headers || '{}') : headers,
      body: ['GET', 'HEAD'].includes(verb) || body === '' ? undefined : String(body),
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      redirect: 'follow',
    });
    const type = response.headers.get('content-type') ?? '';
    const buffer = Buffer.from(await response.arrayBuffer());

    if (!/^text\/|json|xml|javascript|x-www-form-urlencoded/i.test(type)) {
      const hint = save || path.basename(new URL(target).pathname) || 'descarga';
      const saved = await saveMedia('descargas', type.split(';')[0] || 'application/octet-stream', buffer.toString('base64'), hint);
      return `${verb} ${target} → ${response.status} ${response.statusText}\nTipo: ${type || 'desconocido'}\nGuardado en: ${saved.rel} (${Math.round(buffer.length / 1024)} KB)`;
    }

    const text = buffer.toString('utf8');
    const cut = text.slice(0, 12_000);
    return (
      `${verb} ${target} → ${response.status} ${response.statusText}\nTipo: ${type || 'desconocido'}\n\n${cut}` +
      (text.length > cut.length ? `\n\n[recortado: ${text.length} caracteres en total]` : '')
    );
  }

  async function downloadTool({ url, name = '', folder = 'descargas' } = {}) {
    const target = String(url ?? '').trim();
    if (!/^https?:\/\//i.test(target)) throw new Error('Indica una URL http:// o https:// válida.');
    const response = await fetch(target, { signal: AbortSignal.timeout(HTTP_TIMEOUT_MS * 3), redirect: 'follow' });
    if (!response.ok) throw new Error(`La descarga falló (${response.status} ${response.statusText}).`);
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > MAX_FILE) throw new Error('El archivo supera los 200 MB.');

    const fromUrl = decodeURIComponent(path.basename(new URL(target).pathname));
    const ext = path.extname(fromUrl) || '';
    const fileName = name ? (path.extname(name) ? name : `${name}${ext}`) : fromUrl || `descarga-${stamp()}`;
    const rel = path.posix.join(safeName(folder), `${stamp()}-${safeName(fileName)}`);
    const full = resolve(rel);
    await fsp.mkdir(path.dirname(full), { recursive: true });
    await fsp.writeFile(full, buffer);
    return `Descargado: ${rel} (${Math.round(buffer.length / 1024)} KB)`;
  }

  /* ------------------------- Sistema ------------------------ */

  async function systemControl({ action, text = '', title = 'SharIA', seconds } = {}) {
    const acts = {
      volume_up: { vk: 0xaf, label: 'Subir volumen', times: 3 },
      volume_down: { vk: 0xae, label: 'Bajar volumen', times: 3 },
      mute: { vk: 0xad, label: 'Silenciar', times: 1 },
      play_pause: { vk: 0xb3, label: 'Reproducir/pausar', times: 1 },
      next_track: { vk: 0xb0, label: 'Siguiente pista', times: 1 },
      prev_track: { vk: 0xb1, label: 'Pista anterior', times: 1 },
      stop: { vk: 0xb2, label: 'Detener reproducción', times: 1 },
    };
    const chosen = String(action ?? '').trim().toLowerCase();

    /* --- Energía: apagar, reiniciar, suspender, hibernar, cerrar sesión --- */
    if (chosen === 'shutdown' || chosen === 'restart') {
      const delay = Math.min(Math.max(Math.trunc(Number(seconds) || 15), 0), 600);
      const flag = chosen === 'shutdown' ? '/s' : '/r';
      const result = await runPowerShell(`shutdown.exe ${flag} /t ${delay} /c "SharIA"`, {
        timeoutMs: 15_000,
      });
      if (result.code !== 0) throw new Error(`No se pudo programar el apagado: ${String(result.stderr || '').slice(0, 200)}`);
      return chosen === 'shutdown'
        ? `El equipo se apagará en ${delay} s. Usa cancel_shutdown si quieres evitarlo.`
        : `El equipo se reiniciará en ${delay} s. Usa cancel_shutdown si quieres evitarlo.`;
    }

    if (chosen === 'cancel_shutdown') {
      const result = await runPowerShell('shutdown.exe /a', { timeoutMs: 15_000 });
      if (result.code !== 0) throw new Error('No hay ningún apagado programado.');
      return 'Apagado o reinicio cancelado.';
    }

    if (chosen === 'logoff') {
      const result = await runPowerShell('shutdown.exe /l', { timeoutMs: 15_000 });
      if (result.code !== 0) throw new Error('No se pudo cerrar la sesión.');
      return 'Sesión cerrada.';
    }

    if (chosen === 'sleep') {
      spawn('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0'], {
        detached: true,
        stdio: 'ignore',
      }).unref();
      return 'Equipo suspendido.';
    }

    if (chosen === 'hibernate') {
      const result = await runPowerShell('shutdown.exe /h', { timeoutMs: 15_000 });
      if (result.code !== 0) throw new Error('La hibernación no está disponible en este equipo.');
      return 'Equipo hibernando.';
    }

    if (acts[chosen]) {
      const { vk, label, times } = acts[chosen];
      const lines = [PS_HEADER];
      for (let i = 0; i < times; i += 1) {
        lines.push(`[Agent.Native]::keybd_event(0x${vk.toString(16)}, 0, 0, [UIntPtr]::Zero)`);
        lines.push('Start-Sleep -Milliseconds 40');
        lines.push(`[Agent.Native]::keybd_event(0x${vk.toString(16)}, 0, 2, [UIntPtr]::Zero)`);
        lines.push('Start-Sleep -Milliseconds 60');
      }
      const result = await runPowerShell(lines.join('\n'), { timeoutMs: 20_000 });
      if (result.code !== 0) throw new Error(`No se pudo ${label.toLowerCase()}.`);
      return `${label} ✓`;
    }

    if (chosen === 'lock') {
      spawn('rundll32.exe', ['user32.dll,LockWorkStation'], { detached: true, stdio: 'ignore' });
      return 'Equipo bloqueado.';
    }

    if (chosen === 'clipboard_get') {
      const result = await runPowerShell(`${PS_HEADER}\n$c = Get-Clipboard -Raw -ErrorAction SilentlyContinue\nif ($null -eq $c) { Write-Output '' } else { Write-Output $c }`, { timeoutMs: 20_000 });
      const value = result.stdout.replace(/\r?\n$/, '');
      return value ? `Portapapeles (${value.length} caracteres):\n${value.slice(0, 5000)}` : 'El portapapeles está vacío.';
    }

    if (chosen === 'clipboard_set') {
      const value = String(text ?? '');
      if (!value) throw new Error('Falta el texto que copiar.');
      const file = path.join(mediaDir, `.clip-${Date.now()}.txt`);
      await fsp.mkdir(mediaDir, { recursive: true });
      await fsp.writeFile(file, value, 'utf8');
      const result = await runPowerShell(`${PS_HEADER}\nSet-Clipboard -Value ([IO.File]::ReadAllText('${escapePs(file)}', [Text.Encoding]::UTF8))\nWrite-Output 'ok'`, { timeoutMs: 20_000 });
      await fsp.rm(file, { force: true });
      if (result.code !== 0) throw new Error('No se pudo copiar al portapapeles.');
      return `Copiado al portapapeles (${value.length} caracteres).`;
    }

    if (chosen === 'notify') {
      const body = String(text ?? '').trim();
      if (!body) throw new Error('Falta el texto de la notificación.');
      const safeTitle = String(title || 'SharIA').replace(/'/g, "''");
      const safeBody = body.replace(/'/g, "''");
      const script = [
        'Add-Type -AssemblyName System.Windows.Forms',
        'Add-Type -AssemblyName System.Drawing',
        '$n = New-Object System.Windows.Forms.NotifyIcon',
        '$n.Icon = [System.Drawing.SystemIcons]::Information',
        '$n.Visible = $true',
        `$n.ShowBalloonTip(6000, '${safeTitle}', '${safeBody}', [System.Windows.Forms.ToolTipIcon]::Info)`,
        'Start-Sleep -Seconds 6',
        '$n.Dispose()',
      ].join('\n');
      await fsp.mkdir(path.join(workdir, '.agent'), { recursive: true });
      const scriptFile = path.join(workdir, '.agent', `notify-${Date.now()}.ps1`);
      await fsp.writeFile(scriptFile, script, 'utf8');
      spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptFile], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
      return 'Notificación mostrada en el escritorio.';
    }

    throw new Error(
      `Acción desconocida: «${action}». Usa volume_up, volume_down, mute, play_pause, next_track, prev_track, stop, lock, clipboard_get, clipboard_set o notify.`,
    );
  }

  /* ---------------------- Autoedición ---------------------- */

  function appPath(rel) {
    const clean = String(rel ?? '').trim().replace(/\\/g, '/');
    if (!clean) throw new Error('Falta la ruta dentro de la aplicación.');
    if (/^([a-z]:|\/)/i.test(clean) || clean.includes('..')) {
      throw new Error('Usa una ruta relativa a la app, sin «..» ni unidades.');
    }
    if (path.basename(clean) === '.env' && !unrestricted) {
      throw new Error('No puedo modificar el archivo .env (contiene tus claves).');
    }
    const full = path.resolve(appDir, clean);
    if (!full.startsWith(path.resolve(appDir) + path.sep)) throw new Error('Esa ruta queda fuera de la aplicación.');
    if (unrestricted) return { full, clean };
    const first = clean.split('/')[0];
    const allowed = appFiles.some((entry) => entry === clean || entry === first || (entry === clean.split('/').slice(0, 2).join('/')));
    if (!allowed) throw new Error(`Solo puedo tocar: ${appFiles.join(', ')}.`);
    return { full, clean };
  }

  async function backendCheck(full) {
    if (!/\.(mjs|js|cjs)$/i.test(full)) return '';
    return await new Promise((resolvePromise) => {
      const child = spawn(process.execPath, ['--check', full], { windowsHide: true });
      let error = '';
      child.stderr.on('data', (chunk) => {
        error += chunk.toString();
      });
      child.on('close', (code) => resolvePromise(code === 0 ? '' : error.slice(0, 800)));
    });
  }

  async function selfEdit({ action, file = '', content = '', maxLines = 400 } = {}) {
    const chosen = String(action ?? '').trim().toLowerCase();

    if (chosen === 'list') {
      const rows = [];
      for (const entry of (unrestricted ? [...appFiles, '.env'] : appFiles)) {
        const full = path.resolve(appDir, entry);
        const stat = await fsp.stat(full).catch(() => null);
        if (!stat) continue;
        if (stat.isDirectory()) {
          const items = (await fsp.readdir(full)).sort();
          rows.push(`${entry}/ → ${items.join(', ')}`);
        } else {
          rows.push(`${entry} (${Math.round(stat.size / 1024)} KB)`);
        }
      }
      return `Archivos de la propia aplicación (${appDir}):\n${rows.join('\n')}`;
    }

    if (chosen === 'read') {
      const { full, clean } = appPath(file);
      const stat = await fsp.stat(full).catch(() => null);
      if (!stat || stat.isDirectory()) throw new Error(`No es un archivo: ${file}`);
      if (stat.size > 400_000) throw new Error('El archivo es demasiado grande para leerlo entero (400 KB).');
      const text = await fsp.readFile(full, 'utf8');
      const lines = text.split(/\r?\n/);
      const cut = lines.slice(0, Math.max(20, Math.min(Number(maxLines) || 400, 4000)));
      return (
        `${clean} (${lines.length} líneas, ${Math.round(stat.size / 1024)} KB)` +
        `${lines.length > cut.length ? ` — mostrando ${cut.length}` : ''}\n\n` +
        cut.map((line, index) => `${String(index + 1).padStart(4)}: ${line}`).join('\n')
      );
    }

    if (chosen === 'write') {
      const { full, clean } = appPath(file);
      const value = String(content ?? '');
      if (!value) throw new Error('Falta el contenido nuevo del archivo.');

      const backupDir = path.join(appDir, '.backups');
      await fsp.mkdir(backupDir, { recursive: true });
      const existed = fs.existsSync(full);
      let backup = '';
      if (existed) {
        backup = path.join(backupDir, `${safeName(clean.replace(/\//g, '-'))}-${stamp()}`);
        await fsp.copyFile(full, backup);
      }

      await fsp.mkdir(path.dirname(full), { recursive: true });
      await fsp.writeFile(full, value, 'utf8');

      const problem = await backendCheck(full);
      if (problem) {
        if (existed && backup) {
          await fsp.copyFile(backup, full);
          return {
            ok: false,
            output: `El código tiene un error de sintaxis; he restaurado la versión anterior de ${clean}.\n\n${problem}`,
          };
        }
        await fsp.rm(full, { force: true });
        return { ok: false, output: `El código tiene un error de sintaxis; no he guardado ${clean}.\n\n${problem}` };
      }

      return (
        `Escrito ${clean} (${value.split(/\r?\n/).length} líneas, ${Math.round(Buffer.byteLength(value) / 1024)} KB).` +
        (backup ? `\nCopia de seguridad: ${path.relative(appDir, backup)}` : '') +
        (problem ? '' : '\nSintaxis válida.')
      );
    }

    if (chosen === 'check') {
      const files = ['src/server.mjs', 'src/agent.mjs', 'src/tools.mjs', 'src/media.mjs', 'src/capabilities.mjs', 'src/config.mjs', 'src/gemini.mjs', 'test.mjs'];
      const problems = [];
      for (const rel of files) {
        const full = path.resolve(appDir, rel);
        if (!fs.existsSync(full)) continue;
        const problem = await backendCheck(full);
        if (problem) problems.push(`${rel}:\n${problem}`);
      }
      return problems.length ? `Hay errores de sintaxis:\n\n${problems.join('\n\n')}` : `Todo compila correctamente (${files.length} archivos revisados).`;
    }

    if (chosen === 'restart') {
      const files = ['src/server.mjs', 'src/agent.mjs', 'src/tools.mjs', 'src/media.mjs', 'src/capabilities.mjs'];
      const problems = [];
      for (const rel of files) {
        const full = path.resolve(appDir, rel);
        if (!fs.existsSync(full)) continue;
        const problem = await backendCheck(full);
        if (problem) problems.push(`${rel}: ${problem.split('\n')[0]}`);
      }
      if (problems.length) throw new Error(`No reinicio: hay errores de sintaxis.\n${problems.join('\n')}`);

      const script = [
        'Start-Sleep -Seconds 2',
        "Get-CimInstance Win32_Process -Filter \"Name = 'node.exe'\" | Where-Object { $_.CommandLine -match '[\\\\/]server\\.mjs' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }",
        'Start-Sleep -Milliseconds 900',
        `Start-Process -FilePath 'node' -ArgumentList 'src\\server.mjs' -WorkingDirectory '${appDir.replace(/'/g, "''")}' -RedirectStandardOutput '${path.join(appDir, 'server-live.log').replace(/'/g, "''")}' -RedirectStandardError '${path.join(appDir, 'server-live.err').replace(/'/g, "''")}' -WindowStyle Hidden`,
      ].join('\n');
      await fsp.mkdir(path.join(workdir, '.agent'), { recursive: true });
      const scriptFile = path.join(workdir, '.agent', `restart-${Date.now()}.ps1`);
      await fsp.writeFile(scriptFile, script, 'utf8');
      spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptFile], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
      return 'Reiniciando mi propio servidor en 2 segundos. La página se reconectará sola al recargar.';
    }

    throw new Error('Acciones disponibles: list, read, write, check, restart.');
  }

  /* ------------------------- Procesos ------------------------ */

  async function processControl({ action = 'list', pid, name, sort = 'cpu', limit = 15 } = {}) {
    const chosen = String(action ?? 'list').trim().toLowerCase();

    if (chosen === 'list') {
      const count = Math.min(Math.max(Math.trunc(Number(limit) || 15), 1), 50);
      const by = String(sort ?? '').trim().toLowerCase() === 'ram' ? 'WorkingSet64' : 'CPU';
      const script = [
        PS_HEADER,
        `Get-Process | Sort-Object ${by} -Descending | Select-Object -First ${count} | ForEach-Object { "{0}|{1}|{2}" -f $_.Id, $_.ProcessName, [math]::Round($_.WorkingSet64/1MB,1) }`,
      ].join('\n');
      const result = await runPowerShell(script, { timeoutMs: 30_000 });
      if (result.code !== 0) {
        throw new Error(`No se pudieron listar los procesos: ${String(result.stderr || '').slice(0, 200)}`);
      }
      const rows = result.stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.includes('|'))
        .map((line) => {
          const [id, proc, ram] = line.split('|');
          return `${id}\t${proc}\t${ram} MB`;
        });
      return `PID\tProceso\tRAM\n${rows.join('\n') || '(sin procesos)'}`;
    }

    if (chosen === 'kill') {
      if (!pid && !name) throw new Error('Indica "pid" o "name" para cerrar un proceso.');
      const target = pid
        ? `-Id ${Math.trunc(Number(pid))}`
        : `-Name '${String(name).replace(/'/g, "''")}'`;
      const result = await runPowerShell(`${PS_HEADER}\nStop-Process ${target} -Force\nWrite-Output 'ok'`, {
        timeoutMs: 20_000,
      });
      if (result.code !== 0 || !result.stdout.includes('ok')) {
        throw new Error(`No se pudo cerrar el proceso: ${String(result.stderr || '').slice(0, 200)}`);
      }
      return `Proceso cerrado${pid ? ` (PID ${pid})` : `: ${name}`}.`;
    }

    throw new Error(`Acción desconocida: "${action}". Usa list o kill.`);
  }

  /* ------------------------- Registro ----------------------- */

  const handlers = {
    generate_image: generateImageTool,
    edit_image: editImageTool,
    view_image: viewImage,
    speak: speakTool,
    transcribe_audio: transcribeTool,
    generate_music: musicTool,
    generate_video: generateVideoTool,
    web_search: searchTool,
    http_request: httpTool,
    download_file: downloadTool,
    system_control: systemControl,
    process_control: processControl,
    self_edit: selfEdit,
  };

  return { handlers };
}
