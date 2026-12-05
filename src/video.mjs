import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';
const FFMPEG_NAME = isWindows ? 'ffmpeg.exe' : 'ffmpeg';
const FFPROBE_NAME = isWindows ? 'ffprobe.exe' : 'ffprobe';
const FFMPEG_URL = isWindows
  ? 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
  : 'https://johnvansickle.com/ffmpeg/releases/ffmpeg-release-amd64-static.tar.xz';
const SIZES = {
  '16:9': { w: 1280, h: 720 },
  '9:16': { w: 720, h: 1280 },
  '1:1': { w: 960, h: 960 },
  '4:5': { w: 864, h: 1080 },
};

function run(bin, args, { timeoutMs = 180_000 } = {}) {
  return new Promise((resolvePromise) => {
    const child = spawn(bin, args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      stdout = (stdout + chunk.toString()).slice(-20_000);
    });
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + chunk.toString()).slice(-20_000);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolvePromise({ code: -1, stdout, stderr: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolvePromise({ code, stdout, stderr });
    });
  });
}

function findInTree(dir, name = FFMPEG_NAME) {
  const wanted = name.toLowerCase();
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let items = [];
    try {
      items = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const item of items) {
      const full = path.join(current, item.name);
      if (item.isDirectory()) stack.push(full);
      else if (item.name.toLowerCase() === wanted) return full;
    }
  }
  return null;
}

/** Localiza ffmpeg (bin/ffmpeg o PATH). Si falta, lo descarga una sola vez. */
export async function ensureFfmpeg({ appDir, onNote = () => {} }) {
  const binRoot = path.join(appDir, 'bin');
  const direct = [
    path.join(binRoot, 'ffmpeg', FFMPEG_NAME),
    path.join(binRoot, FFMPEG_NAME),
  ];
  for (const candidate of direct) {
    if (fs.existsSync(candidate)) {
      return { ffmpeg: candidate, ffprobe: path.join(path.dirname(candidate), FFPROBE_NAME) };
    }
  }
  const existing = fs.existsSync(binRoot) ? findInTree(binRoot) : null;
  if (existing) return { ffmpeg: existing, ffprobe: path.join(path.dirname(existing), FFPROBE_NAME) };

  onNote('Descargando ffmpeg para poder montar vídeos (una sola vez, ~110 MB)…');
  await fsp.mkdir(binRoot, { recursive: true });
  const downloadName = isWindows ? 'ffmpeg.zip' : 'ffmpeg.tar.xz';
  const archivePath = path.join(binRoot, downloadName);

  const response = await fetch(FFMPEG_URL, { signal: AbortSignal.timeout(900_000) });
  if (!response.ok) throw new Error(`No pude descargar ffmpeg (${response.status}).`);
  await fsp.writeFile(archivePath, Buffer.from(await response.arrayBuffer()));

  onNote('Descomprimiendo ffmpeg…');
  const extracted = path.join(binRoot, 'ffmpeg');
  await fsp.rm(extracted, { recursive: true, force: true });
  await fsp.mkdir(extracted, { recursive: true });
  const unzip = await run('tar', ['-xf', archivePath, '-C', extracted], { timeoutMs: 300_000 });
  if (unzip.code !== 0) throw new Error(`No pude descomprimir ffmpeg: ${unzip.stderr.slice(0, 200)}`);
  await fsp.rm(archivePath, { force: true });

  const ffmpeg = findInTree(extracted);
  if (!ffmpeg) throw new Error('La descarga de ffmpeg no contenía el ejecutable.');
  return { ffmpeg, ffprobe: path.join(path.dirname(ffmpeg), FFPROBE_NAME) };
}

/**
 * Fondos abstractos generados localmente (sin gastar cuota de imagen).
 * Devuelve una lista de archivos PNG del tamaño del vídeo.
 */
export async function makeBackdrops({ appDir, outDir, count, aspect = '16:9', onNote = () => {} }) {
  const { ffmpeg } = await ensureFfmpeg({ appDir, onNote });
  const size = SIZES[aspect] ?? SIZES['16:9'];
  const palettes = [
    ['0x050505', '0x2e2e2e'],
    ['0x080d1a', '0x1e3a63'],
    ['0x170808', '0x4d1c1c'],
    ['0x08160f', '0x1c4a33'],
    ['0x120818', '0x3a1c4d'],
    ['0x1a1405', '0x4d3a12'],
  ];
  await fsp.mkdir(outDir, { recursive: true });
  const files = [];

  for (let index = 0; index < count; index += 1) {
    const [c0, c1] = palettes[index % palettes.length];
    const file = path.join(outDir, `fondo-${index}.png`);
    onNote(`Creando fondo ${index + 1}/${count}…`);
    const result = await run(ffmpeg, [
      '-y',
      '-f', 'lavfi',
      '-i', `gradients=s=${size.w}x${size.h}:c0=${c0}:c1=${c1}:x0=0:y0=0:x1=${size.w}:y1=${size.h}:d=1`,
      '-frames:v', '1',
      '-update', '1',
      file,
    ], { timeoutMs: 60_000 });
    if (result.code !== 0 || !fs.existsSync(file)) {
      throw new Error(`No pude crear el fondo del vídeo: ${result.stderr.slice(-300)}`);
    }
    files.push(file);
  }

  return files;
}

/**
 * Música ambiental generada en el equipo con ffmpeg (sin cuota de IA).
 * Progresión de cuatro acordes, pad suave con eco.
 */
export async function makeAmbientMusic({ appDir, seconds = 20, seed = '', onNote = () => {} }) {
  const { ffmpeg } = await ensureFfmpeg({ appDir, onNote });
  const total = Math.min(Math.max(Number(seconds) || 20, 5), 60);
  const progressions = [
    [[220.0, 261.63, 329.63, 110.0], [174.61, 220.0, 261.63, 87.31], [261.63, 329.63, 392.0, 130.81], [196.0, 246.94, 293.66, 98.0]],
    [[146.83, 174.61, 220.0, 73.42], [196.0, 246.94, 293.66, 98.0], [220.0, 261.63, 329.63, 110.0], [164.81, 207.65, 246.94, 82.41]],
    [[130.81, 164.81, 196.0, 65.41], [174.61, 220.0, 261.63, 87.31], [196.0, 246.94, 293.66, 98.0], [146.83, 174.61, 220.0, 73.42]],
  ];
  const hash = [...String(seed || 'sharia')].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const chords = progressions[hash % progressions.length];
  const segment = total / chords.length + 0.6;
  const dir = path.join(appDir, '.agent', `music-${Date.now()}`);
  await fsp.mkdir(dir, { recursive: true });

  try {
    const files = [];
    for (let index = 0; index < chords.length; index += 1) {
      const freqs = chords[index];
      const inputs = freqs.flatMap((freq) => ['-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=${segment.toFixed(2)}`]);
      const labels = freqs.map((_, i) => `[${i}:a]`).join('');
      const file = path.join(dir, `chord-${index}.wav`);
      onNote('Componiendo acorde ' + (index + 1) + '/' + chords.length + '…');
      const result = await run(ffmpeg, [
        '-y', ...inputs,
        '-filter_complex',
        `${labels}amix=inputs=${freqs.length}:normalize=1,volume=0.85,lowpass=f=1700,` +
          `aecho=0.8:0.9:420:0.28,afade=t=in:st=0:d=0.45,` +
          `afade=t=out:st=${(segment - 0.5).toFixed(2)}:d=0.5[a]`,
        '-map', '[a]', '-ar', '24000', '-ac', '1', file,
      ], { timeoutMs: 60_000 });
      if (result.code !== 0 || !fs.existsSync(file)) {
        throw new Error(`No pude componer el acorde ${index + 1}: ${result.stderr.slice(-250)}`);
      }
      files.push(file);
    }

    const inputs = files.flatMap((file) => ['-i', file]);
    const chain = files.map((_, i) => `[${i}:a]`).join('');
    const filter = files.length > 1
      ? `${chain}concat=n=${files.length}:v=0:a=1,atrim=0:${total.toFixed(2)},afade=t=out:st=${Math.max(0, total - 2).toFixed(2)}:d=2[a]`
      : `[0:a]atrim=0:${total.toFixed(2)},afade=t=out:st=${Math.max(0, total - 2).toFixed(2)}:d=2[a]`;
    const outFile = path.join(dir, 'music.wav');
    const final = await run(ffmpeg, [
      '-y', ...inputs,
      '-filter_complex', filter,
      '-map', '[a]', '-ar', '24000', '-ac', '1', outFile,
    ], { timeoutMs: 120_000 });
    if (final.code !== 0 || !fs.existsSync(outFile)) {
      throw new Error(`No pude terminar la música: ${final.stderr.slice(-300)}`);
    }
    return { buffer: await fsp.readFile(outFile), mimeType: 'audio/wav', seconds: total };
  } finally {
    fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Tapa la marca de agua del servicio de imágenes y añade una banda "SharIA". */
export async function brandImage({ appDir, buffer, mimeType }) {
  const { ffmpeg } = await ensureFfmpeg({ appDir });
  const dir = path.join(appDir, '.agent', `brand-${Date.now()}`);
  await fsp.mkdir(dir, { recursive: true });
  const isPng = /png/i.test(mimeType);
  const input = path.join(dir, isPng ? 'in.png' : 'in.jpg');
  const output = path.join(dir, isPng ? 'out.png' : 'out.jpg');
  await fsp.writeFile(input, buffer);

  const filter = [
    'drawbox=x=0:y=ih*0.94:w=iw:h=ih*0.06:color=black@1:t=fill',
    "drawtext=fontfile='C\\:/Windows/Fonts/arialbd.ttf':text='SharIA':fontcolor=white:fontsize=h*0.030:x=w*0.02:y=h-th-h*0.018",
    "drawtext=fontfile='C\\:/Windows/Fonts/arial.ttf':text='imagen creada en tu equipo':fontcolor=0x9a9a9a:fontsize=h*0.019:x=w-tw-w*0.02:y=h-th-h*0.022",
  ].join(',');

  try {
    const result = await run(ffmpeg, [
      '-y', '-i', input,
      '-vf', filter,
      '-frames:v', '1',
      '-update', '1',
      ...(isPng ? [] : ['-q:v', '2']),
      output,
    ], { timeoutMs: 60_000 });
    if (result.code !== 0 || !fs.existsSync(output)) return { buffer, mimeType };
    return { buffer: await fsp.readFile(output), mimeType: isPng ? 'image/png' : 'image/jpeg' };
  } finally {
    fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function audioDuration(ffprobe, file) {
  if (!fs.existsSync(ffprobe)) return 0;
  const result = await run(ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file], { timeoutMs: 30_000 });
  const value = Number(String(result.stdout).trim());
  return Number.isFinite(value) ? value : 0;
}

/**
 * Monta un vídeo a partir de imágenes fijas con movimiento de cámara.
 * audio: { narration?: ruta, music?: ruta }
 */
export async function makeVideo({
  appDir,
  workdir,
  images,
  narration,
  music,
  seconds = 12,
  aspect = '16:9',
  outFile,
  onNote = () => {},
}) {
  if (!images.length) throw new Error('No hay imágenes para montar el vídeo.');
  const { ffmpeg, ffprobe } = await ensureFfmpeg({ appDir, onNote });
  const size = SIZES[aspect] ?? SIZES['16:9'];
  const fps = 25;

  const narrationSeconds = narration ? await audioDuration(ffprobe, narration) : 0;
  const total = Math.min(Math.max(Math.max(Number(seconds) || 12, narrationSeconds + 0.6), 3), 60);
  const per = total / images.length;
  const frames = Math.max(2, Math.round(per * fps));

  const tempDir = path.join(workdir, '.agent', `video-${Date.now()}`);
  await fsp.mkdir(tempDir, { recursive: true });

  const clips = [];
  try {
    for (let index = 0; index < images.length; index += 1) {
      const clip = path.join(tempDir, `clip-${index}.mp4`);
      const pan = index % 2 === 0;
      const rate = (0.12 / frames).toFixed(6);
      const zoomExpr = pan
        ? `min(1.12,1.0+on*${rate})`
        : `if(lte(on,1),1.12,max(1.0,1.12-on*${rate}))`;
      const fade = Math.min(0.35, per / 6).toFixed(2);
      const filter =
        `scale=${size.w}:${size.h}:force_original_aspect_ratio=increase,` +
        `crop=${size.w}:${size.h},` +
        `zoompan=z='${zoomExpr}':d=${frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${size.w}x${size.h}:fps=${fps},` +
        `fade=t=in:st=0:d=${fade},fade=t=out:st=${Math.max(0, per - Number(fade)).toFixed(2)}:d=${fade},format=yuv420p`;

      onNote(`Montando escena ${index + 1}/${images.length}…`);
      const result = await run(ffmpeg, [
        '-y', '-loop', '1', '-i', images[index],
        '-t', per.toFixed(2),
        '-vf', filter,
        '-r', String(fps),
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '22',
        '-an', clip,
      ], { timeoutMs: 240_000 });
      if (result.code !== 0 || !fs.existsSync(clip)) {
        throw new Error(`ffmpeg falló en la escena ${index + 1}: ${result.stderr.slice(-400)}`);
      }
      clips.push(clip);
    }

    const listFile = path.join(tempDir, 'lista.txt');
    await fsp.writeFile(listFile, clips.map((clip) => `file '${clip.replace(/\\/g, '/')}'`).join('\n'), 'utf8');
    const silent = path.join(tempDir, 'video.mp4');
    const joined = await run(ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', silent], { timeoutMs: 120_000 });
    if (joined.code !== 0) throw new Error(`ffmpeg no pudo unir las escenas: ${joined.stderr.slice(-300)}`);

    await fsp.mkdir(path.dirname(outFile), { recursive: true });

    if (!narration && !music) {
      await fsp.rename(silent, outFile);
      return { file: outFile, seconds: total, size: (await fsp.stat(outFile)).size };
    }

    const args = ['-y', '-i', silent];
    if (music) args.push('-stream_loop', '-1', '-i', music);
    if (narration) args.push('-i', narration);

    const inputs = [];
    if (music) inputs.push({ index: 1, label: 'music' });
    if (narration) inputs.push({ index: music ? 2 : 1, label: 'voice' });

    const musicIndex = music ? 1 : -1;
    const voiceIndex = narration ? (music ? 2 : 1) : -1;
    const filters = [];
    if (music) filters.push(`[${musicIndex}:a]volume=0.16,afade=t=out:st=${Math.max(0, total - 1.2).toFixed(2)}:d=1.2[m]`);
    if (narration) filters.push(`[${voiceIndex}:a]volume=1.0,apad,atrim=0:${total.toFixed(2)}[v]`);

    let mapAudio;
    if (music && narration) {
      filters.push('[v][m]amix=inputs=2:duration=first:dropout_transition=2[a]');
      mapAudio = '[a]';
    } else if (narration) {
      mapAudio = '[v]';
    } else {
      filters.push('[m]apad,atrim=0:' + total.toFixed(2) + '[a]');
      mapAudio = '[a]';
    }

    args.push(
      '-filter_complex', filters.join(';'),
      '-map', '0:v', '-map', mapAudio,
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k',
      '-t', total.toFixed(2), '-movflags', '+faststart',
      outFile,
    );

    onNote('Mezclando voz y música…');
    const final = await run(ffmpeg, args, { timeoutMs: 240_000 });
    if (final.code !== 0 || !fs.existsSync(outFile)) {
      throw new Error(`ffmpeg no pudo terminar el vídeo: ${final.stderr.slice(-400)}`);
    }
    return { file: outFile, seconds: total, size: (await fsp.stat(outFile)).size };
  } finally {
    fsp.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}
