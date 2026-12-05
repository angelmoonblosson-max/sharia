import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const SIZES = {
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

function findInPath(name) {
  const dirs = String(process.env.PATH ?? '').split(path.delimiter);
  for (const dir of dirs) {
    if (!dir) continue;
    const full = path.join(dir, name);
    try {
      if (fs.existsSync(full)) return full;
    } catch { }
  }
  return null;
}

const BROWSERS = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  `${process.env.LOCALAPPDATA ?? ''}/Google/Chrome/Application/chrome.exe`,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge',
  '/snap/bin/chromium',
  findInPath('google-chrome'),
  findInPath('chromium'),
  findInPath('chromium-browser'),
  findInPath('microsoft-edge'),
].filter(Boolean);

function findBrowser() {
  for (const candidate of BROWSERS) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shortTitle(prompt) {
  const clean = String(prompt ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= 90) return clean;
  const cut = clean.slice(0, 90);
  return `${cut.slice(0, Math.max(20, cut.lastIndexOf(' ')))}…`;
}

function buildHtml({ width, height, prompt, index = 0, total = 0, tag = '' }) {
  const title = escapeHtml(shortTitle(prompt));
  const footer = escapeHtml(tag || 'Diseño local · SharIA');
  const scene = total > 1 ? `<span class="scene">${index + 1} / ${total}</span>` : '';
  const tilt = index % 2 === 0 ? -16 : 14;
  const hue = ['#f5f5f5', '#d9d9d9', '#bdbdbd'][index % 3];

  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; background: #000; }
  body {
    font-family: "Segoe UI", "Helvetica Neue", Arial, sans-serif;
    color: #fff;
  }
  .stage {
    position: relative;
    width: 100%;
    height: 100%;
    padding: ${Math.round(Math.min(width, height) * 0.085)}px;
    background:
      radial-gradient(120% 90% at 18% 8%, #333 0%, #101010 48%, #000 78%),
      linear-gradient(135deg, #000 0%, #0a0a0a 100%);
  }
  .grain {
    position: absolute; inset: 0;
    background-image: repeating-linear-gradient(0deg, rgba(255,255,255,.028) 0 1px, transparent 1px 4px);
    opacity: .55;
    pointer-events: none;
  }
  .bars {
    position: absolute;
    right: ${Math.round(width * -0.06)}px;
    top: ${Math.round(height * -0.1)}px;
    transform: rotate(${tilt}deg);
    opacity: .13;
  }
  .bars span {
    display: block;
    width: ${Math.round(width * 0.46)}px;
    height: ${Math.round(Math.max(14, width * 0.032))}px;
    background: ${hue};
    margin-bottom: ${Math.round(width * 0.026)}px;
  }
  .ring {
    position: absolute;
    right: ${Math.round(width * 0.08)}px;
    bottom: ${Math.round(height * 0.16)}px;
    width: ${Math.round(Math.min(width, height) * 0.34)}px;
    height: ${Math.round(Math.min(width, height) * 0.34)}px;
    border: 1px solid rgba(255,255,255,.22);
    border-radius: 50%;
  }
  .ring::after {
    content: "";
    position: absolute;
    inset: 12%;
    border: 1px solid rgba(255,255,255,.12);
    border-radius: 50%;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: ${Math.round(Math.min(width, height) * 0.022)}px;
    letter-spacing: .38em;
    text-transform: uppercase;
    color: #8d8d8d;
  }
  .mark { display: flex; align-items: center; gap: .8em; }
  .mark i {
    display: inline-block;
    width: .7em; height: 2.1em;
    background: #fff;
    transform: skewX(-14deg);
  }
  h1 {
    position: absolute;
    left: ${Math.round(Math.min(width, height) * 0.085)}px;
    right: ${Math.round(Math.min(width, height) * 0.085)}px;
    top: 50%;
    transform: translateY(-52%);
    margin: 0;
    font-size: ${Math.round(Math.min(width, height) * (prompt.length > 60 ? 0.072 : 0.095))}px;
    line-height: .98;
    letter-spacing: -0.035em;
    text-transform: uppercase;
    text-wrap: balance;
    font-weight: 800;
    max-height: 62%;
    overflow: hidden;
  }
  .footer {
    position: absolute;
    left: ${Math.round(Math.min(width, height) * 0.085)}px;
    right: ${Math.round(Math.min(width, height) * 0.085)}px;
    bottom: ${Math.round(Math.min(width, height) * 0.075)}px;
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 20px;
    font-size: ${Math.round(Math.min(width, height) * 0.022)}px;
    letter-spacing: .24em;
    text-transform: uppercase;
    color: #9a9a9a;
  }
  .scene {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: .5em .9em;
    border: 1px solid rgba(255,255,255,.28);
    color: #fff;
    letter-spacing: .2em;
  }
</style>
</head>
<body>
  <div class="stage">
    <div class="grain"></div>
    <div class="bars"><span></span><span></span><span></span><span></span><span></span></div>
    <div class="ring"></div>
    <div class="top">
      <span class="mark"><i></i><i></i><i></i> SharIA</span>
      <span>Creado en tu equipo</span>
    </div>
    <h1>${title}</h1>
    <div class="footer"><span>${footer}</span>${scene}</div>
  </div>
</body>
</html>`;
}

function runBrowser(browser, args, timeoutMs = 45_000) {
  return new Promise((resolvePromise) => {
    const child = spawn(browser, args, { windowsHide: true });
    let stderr = '';
    const timer = setTimeout(() => child.kill(), timeoutMs);
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-4000);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolvePromise({ code: -1, stderr: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolvePromise({ code, stderr });
    });
  });
}

/**
 * Crea una imagen de diseño (tipográfica) sin depender de la cuota de IA.
 * Útil como respaldo cuando Gemini y los servicios externos no responden.
 */
export async function renderPoster({ workdir, prompt, aspect = '1:1', index = 0, total = 0, tag = '', name = '' }) {
  const browser = findBrowser();
  if (!browser) throw new Error('No encontré Chrome ni Edge para crear la imagen local.');

  const [width, height] = SIZES[aspect] ?? SIZES['1:1'];
  const dir = path.join(workdir, '.agent', `poster-${Date.now()}-${index}`);
  await fsp.mkdir(dir, { recursive: true });
  const htmlFile = path.join(dir, 'poster.html');
  const pngFile = path.join(dir, 'poster.png');
  await fsp.writeFile(htmlFile, buildHtml({ width, height, prompt, index, total, tag }), 'utf8');

  try {
    const result = await runBrowser(browser, [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${path.join(dir, 'profile')}`,
      `--window-size=${width},${height}`,
      `--screenshot=${pngFile}`,
      `file:///${htmlFile.replace(/\\/g, '/')}`,
    ]);
    if (!fs.existsSync(pngFile)) {
      throw new Error(`No pude renderizar la imagen local: ${result.stderr.slice(-300)}`);
    }
    return {
      buffer: await fsp.readFile(pngFile),
      mimeType: 'image/png',
      width,
      height,
      name: name || `diseno-${index + 1}`,
    };
  } finally {
    fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
