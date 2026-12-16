import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createCapabilities } from './capabilities.mjs';
import { MEMORY_DECLARATIONS } from './memory.mjs';
import { JOB_DECLARATIONS } from './jobs.mjs';

/** Carpeta de la propia aplicación (para que el agente pueda mejorarse a sí mismo). */
const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------------------------------------------ */
/*  Límites y utilidades                                               */
/* ------------------------------------------------------------------ */

const MAX_OUTPUT = 20_000;
const MAX_READ = 60_000;
const MAX_SEARCH_FILES = 4_000;
const SHELL_TIMEOUT_MS = 120_000;
const SKIP_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', '.cache', '.next', 'dist', 'build',
  'venv', '.venv', '__pycache__', 'AppData', '$RECYCLE.BIN', 'System Volume Information', 'screenshots',
]);

/**
 * Comandos que pueden dañar el sistema operativo entero (no solo la carpeta de
 * trabajo). Se bloquean siempre, incluso en modo automático.
 */
const FORBIDDEN_COMMANDS = [
  /\bformat\s+[a-z]:/i,
  /\bdiskpart\b/i,
  /\bbcdedit\b/i,
  /\bvssadmin\s+delete\b/i,
  /\bcipher\s+\/w\b/i,
  /\breg\s+delete\s+hklm/i,
  /\bremove-item\s+.*-recurse\s+[a-z]:[\\/]?\s*$/i,
  /\brm\s+-rf\s+[\\/](\s|$)/,
  /\bdel\s+\/[a-z]\s+[a-z]:[\\/]?\s*\*/i,
];

function clip(text, max = MAX_OUTPUT) {
  const value = String(text ?? '');
  if (value.length <= max) return value;
  return `${value.slice(0, max)}\n… [salida recortada: ${value.length - max} caracteres omitidos]`;
}

function normalizeText(text) {
  return String(text ?? '').replace(/\r\n/g, '\n');
}

/* ------------------------------------------------------------------ */
/*  Declaraciones de herramientas para Gemini                          */
/* ------------------------------------------------------------------ */

export const TOOL_DECLARATIONS = [
  {
    name: 'list_files',
    description:
      'Lista archivos y carpetas dentro del espacio de trabajo. Usa recursive=true para ver subcarpetas.',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Ruta relativa a la carpeta de trabajo. Por defecto "." (raíz).' },
        recursive: { type: 'BOOLEAN', description: 'Si es true, recorre subcarpetas (máx. 3 niveles).' },
      },
    },
  },
  {
    name: 'read_file',
    description: 'Lee el contenido de un archivo de texto del espacio de trabajo.',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Ruta del archivo.' },
        startLine: { type: 'INTEGER', description: 'Primera línea (1-based). Opcional.' },
        maxLines: { type: 'INTEGER', description: 'Número máximo de líneas a devolver. Opcional.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description:
      'Crea o sobrescribe un archivo con el contenido indicado. Crea las carpetas necesarias.',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Ruta del archivo a escribir.' },
        content: { type: 'STRING', description: 'Contenido completo del archivo.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'append_file',
    description: 'Añade contenido al final de un archivo (lo crea si no existe).',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Ruta del archivo.' },
        content: { type: 'STRING', description: 'Texto a añadir.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'edit_file',
    description:
      'Reemplaza un fragmento exacto dentro de un archivo. Es la forma recomendada de modificar código existente.',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Ruta del archivo.' },
        find: { type: 'STRING', description: 'Texto exacto que ya existe en el archivo.' },
        replace: { type: 'STRING', description: 'Texto nuevo que sustituye al anterior.' },
        replaceAll: { type: 'BOOLEAN', description: 'Sustituir todas las apariciones.' },
      },
      required: ['path', 'find', 'replace'],
    },
  },
  {
    name: 'delete_path',
    description: 'Elimina un archivo o una carpeta (con todo su contenido). Acción irreversible.',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Ruta a eliminar.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'move_path',
    description: 'Mueve o renombra un archivo o carpeta.',
    parameters: {
      type: 'OBJECT',
      properties: {
        from: { type: 'STRING', description: 'Ruta de origen.' },
        to: { type: 'STRING', description: 'Ruta de destino.' },
      },
      required: ['from', 'to'],
    },
  },
  {
    name: 'make_dir',
    description: 'Crea una carpeta (y sus padres si faltan).',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Ruta de la carpeta.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'search_files',
    description:
      'Busca texto dentro de los archivos del espacio de trabajo y devuelve las líneas que coinciden.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'Texto o expresión regular a buscar.' },
        path: { type: 'STRING', description: 'Carpeta donde buscar. Por defecto la raíz.' },
        maxResults: { type: 'INTEGER', description: 'Máximo de coincidencias (por defecto 60).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'run_command',
    description:
      'Ejecuta un comando en la terminal (PowerShell en Windows) dentro del espacio de trabajo. Úsalo para instalar, compilar, ejecutar scripts, git, etc. Devuelve la salida y el código de salida.',
    parameters: {
      type: 'OBJECT',
      properties: {
        command: { type: 'STRING', description: 'Comando completo a ejecutar.' },
        cwd: { type: 'STRING', description: 'Subcarpeta donde ejecutarlo. Opcional.' },
        timeoutSeconds: { type: 'INTEGER', description: 'Tiempo máximo (5-120 s). Opcional.' },
      },
      required: ['command'],
    },
  },
  {
    name: 'open_path',
    description: 'Abre un archivo o carpeta del espacio de trabajo con la aplicación predeterminada de Windows.',
    parameters: {
      type: 'OBJECT',
      properties: {
        path: { type: 'STRING', description: 'Ruta a abrir.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'open_url',
    description: 'Abre una URL en el navegador predeterminado.',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: { type: 'STRING', description: 'Dirección http(s) a abrir.' },
      },
      required: ['url'],
    },
  },
  {
    name: 'fetch_url',
    description: 'Descarga el contenido de una URL (texto) para consultarlo o guardarlo.',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: { type: 'STRING', description: 'Dirección http(s).' },
      },
      required: ['url'],
    },
  },
  {
    name: 'system_info',
    description:
      'Estado real del equipo en una sola llamada: sistema, CPU y su uso actual, memoria total/en uso/libre, tiempo encendido, usuario y carpeta de trabajo. Úsala para cualquier pregunta sobre el PC antes de recurrir a comandos.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'screenshot',
    description:
      'Hace una captura de la pantalla actual y te la muestra como imagen. Úsala para ver qué hay en pantalla antes y después de usar el ratón o el teclado, o para leer lo que se ve en una aplicación.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'mouse_move',
    description:
      'Mueve el cursor a una posición. x e y en píxeles de la pantalla; si pasas valores entre 0 y 1 se interpretan como proporción de la pantalla (0.5, 0.5 = centro).',
    parameters: {
      type: 'OBJECT',
      properties: {
        x: { type: 'NUMBER', description: 'Coordenada X (píxeles o fracción 0-1).' },
        y: { type: 'NUMBER', description: 'Coordenada Y (píxeles o fracción 0-1).' },
      },
      required: ['x', 'y'],
    },
  },
  {
    name: 'click',
    description:
      'Hace clic con el ratón: mueve el cursor a la posición y pulsa. Después haz una captura para comprobar el resultado.',
    parameters: {
      type: 'OBJECT',
      properties: {
        x: { type: 'NUMBER', description: 'Coordenada X (píxeles o fracción 0-1).' },
        y: { type: 'NUMBER', description: 'Coordenada Y (píxeles o fracción 0-1).' },
        button: { type: 'STRING', description: 'left (por defecto), right o middle.' },
        double: { type: 'BOOLEAN', description: 'Doble clic si es true.' },
        window: { type: 'STRING', description: 'Título de la ventana a enfocar antes del clic (opcional).' },
      },
      required: ['x', 'y'],
    },
  },
  {
    name: 'scroll',
    description: 'Desplaza la rueda del ratón. amount positivo sube, negativo baja (1 = una muesca).',
    parameters: {
      type: 'OBJECT',
      properties: {
        amount: { type: 'INTEGER', description: 'Muescas: positivo arriba, negativo abajo.' },
        x: { type: 'NUMBER', description: 'X opcional para mover antes el cursor.' },
        y: { type: 'NUMBER', description: 'Y opcional para mover antes el cursor.' },
      },
      required: ['amount'],
    },
  },
  {
    name: 'type_text',
    description:
      'Escribe texto en la ventana que tiene el foco (lo pega desde el portapapeles, admite acentos y emojis). Usa submit=true para pulsar Enter al terminar.',
    parameters: {
      type: 'OBJECT',
      properties: {
        text: { type: 'STRING', description: 'Texto exacto a escribir.' },
        submit: { type: 'BOOLEAN', description: 'Pulsar Enter después de escribir.' },
        window: { type: 'STRING', description: 'Título de la ventana donde escribir (opcional; la enfoca antes).' },
      },
      required: ['text'],
    },
  },
  {
    name: 'press_key',
    description:
      'Pulsa una tecla o combinación: "enter", "tab", "esc", "ctrl+s", "alt+tab", "win+r", "f5", "arrowup"... Usa "+" para combinaciones.',
    parameters: {
      type: 'OBJECT',
      properties: {
        key: { type: 'STRING', description: 'Tecla o combinación, por ejemplo "ctrl+shift+t".' },
        times: { type: 'INTEGER', description: 'Repeticiones (1-20).' },
      },
      required: ['key'],
    },
  },
  {
    name: 'wait',
    description:
      'Espera unos segundos (máx. 30) para que una aplicación termine de cargar o de responder.',
    parameters: {
      type: 'OBJECT',
      properties: { seconds: { type: 'NUMBER', description: 'Segundos a esperar (0.2-30).' } },
      required: ['seconds'],
    },
  },
  {
    name: 'list_windows',
    description: 'Lista las ventanas visibles del escritorio con su proceso y su título.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'focus_window',
    description:
      'Pone en primer plano la ventana que coincida con parte del título o con el nombre del proceso. Úsala antes de escribir o hacer clic si no estás seguro de qué ventana está activa.',
    parameters: {
      type: 'OBJECT',
      properties: {
        title: { type: 'STRING', description: 'Parte del título de la ventana o nombre del proceso (ej. "Bloc de notas", "chrome").' },
      },
      required: ['title'],
    },
  },
  {
    name: 'open_app',
    description:
      'Abre una aplicación de Windows y la deja en primer plano. Es la forma correcta de lanzar programas con interfaz (notepad, calc, mspaint, chrome, explorador...).',
    parameters: {
      type: 'OBJECT',
      properties: {
        command: { type: 'STRING', description: 'Ejecutable o comando, por ejemplo "notepad.exe" o "explorer.exe".' },
        args: { type: 'STRING', description: 'Argumentos opcionales.' },
        title: { type: 'STRING', description: 'Parte del título de la ventana que se abrirá (opcional, ayuda a enfocarla).' },
        waitSeconds: { type: 'INTEGER', description: 'Segundos máximos a esperar a que aparezca (1-20).' },
      },
      required: ['command'],
    },
  },
  {
    name: 'generate_image',
    description:
      'Crea una imagen desde cero con IA a partir de una descripción detallada. Se guarda en media/imagenes y se muestra en el chat. Cuanto más concreta la descripción (sujeto, estilo, luz, colores, encuadre), mejor el resultado.',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING', description: 'Descripción de la imagen que quieres crear.' },
        aspect: { type: 'STRING', description: 'Proporción: 1:1 (por defecto), 16:9, 9:16, 4:3, 3:2...' },
        name: { type: 'STRING', description: 'Nombre corto del archivo (opcional).' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'edit_image',
    description:
      'Modifica una imagen existente (ruta de la carpeta de trabajo o URL): cambia el estilo, quita o añade elementos, cambia el fondo... Devuelve una imagen nueva.',
    parameters: {
      type: 'OBJECT',
      properties: {
        image: { type: 'STRING', description: 'Ruta de la imagen o URL.' },
        prompt: { type: 'STRING', description: 'Qué quieres cambiar, con precisión.' },
        name: { type: 'STRING', description: 'Nombre corto del archivo de salida (opcional).' },
      },
      required: ['image', 'prompt'],
    },
  },
  {
    name: 'view_image',
    description:
      'Abre una imagen para verla y analizarla (archivo o URL). Si no indicas ninguna, usa la última captura de pantalla. Úsala para leer fotos, gráficos, documentos escaneados o capturas.',
    parameters: {
      type: 'OBJECT',
      properties: {
        source: { type: 'STRING', description: 'Ruta o URL de la imagen (opcional: por defecto la última captura).' },
        question: { type: 'STRING', description: 'Qué quieres averiguar de la imagen (opcional).' },
      },
    },
  },
  {
    name: 'generate_video',
    description:
      'Crea un vídeo MP4 real: genera o usa imágenes, añade movimiento de cámara, narración con voz y música, y lo guarda en media/videos. Se muestra en el chat.',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING', description: 'De qué va el vídeo (tema, escenas, estilo).' },
        images: { type: 'ARRAY', items: { type: 'STRING' }, description: 'Imágenes a usar (opcional). Si no, se generan a partir del prompt.' },
        narration: { type: 'STRING', description: 'Texto que se narra con voz (opcional; si falta, se escribe uno).' },
        seconds: { type: 'INTEGER', description: 'Duración total aproximada en segundos (3-30).' },
        aspect: { type: 'STRING', description: '16:9 (por defecto) o 9:16.' },
        music: { type: 'BOOLEAN', description: 'Añadir música de fondo generada.' },
        voice: { type: 'STRING', description: 'Voz de la narración (Puck, Kore, Fenrir...).' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'speak',
    description:
      'Convierte texto en voz (audio real). Se guarda en media/audio y se puede escuchar en el chat; con play=true también suena en el equipo.',
    parameters: {
      type: 'OBJECT',
      properties: {
        text: { type: 'STRING', description: 'Lo que debe decir.' },
        voice: { type: 'STRING', description: 'Voz: Puck, Charon, Kore, Fenrir, Aoede... (por defecto Puck).' },
        style: { type: 'STRING', description: 'Estilo: susurro, alegre, serio, narrador... (opcional).' },
        play: { type: 'BOOLEAN', description: 'Reproducirlo en el equipo al terminar.' },
      },
      required: ['text'],
    },
  },
  {
    name: 'transcribe_audio',
    description:
      'Transcribe a texto un archivo de audio o vídeo (wav, mp3, m4a, ogg, flac...). Útil para notas de voz, reuniones o subtítulos.',
    parameters: {
      type: 'OBJECT',
      properties: {
        source: { type: 'STRING', description: 'Ruta del audio/vídeo.' },
        instructions: { type: 'STRING', description: 'Indicaciones extra (idioma, formato, separar hablantes...).' },
      },
      required: ['source'],
    },
  },
  {
    name: 'generate_music',
    description: 'Compone música original a partir de una descripción (estilo, instrumentos, ambiente, duración).',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: { type: 'STRING', description: 'Qué música quieres.' },
        seconds: { type: 'INTEGER', description: 'Duración aproximada (5-60 s).' },
        play: { type: 'BOOLEAN', description: 'Reproducirla en el equipo.' },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'web_search',
    description:
      'Busca en Internet en tiempo real con Google y te devuelve una respuesta con fuentes. Úsala para noticias, precios, datos actuales o cualquier cosa que no puedas saber con certeza.',
    parameters: {
      type: 'OBJECT',
      properties: {
        query: { type: 'STRING', description: 'La búsqueda o la pregunta.' },
        save: { type: 'BOOLEAN', description: 'Guardar el resultado en un archivo.' },
      },
      required: ['query'],
    },
  },
  {
    name: 'http_request',
    description:
      'Llama a cualquier API o web con el método que quieras (GET, POST, PUT, DELETE) y cabeceras propias. Devuelve el texto o guarda el archivo si es binario.',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: { type: 'STRING', description: 'URL completa.' },
        method: { type: 'STRING', description: 'GET (por defecto), POST, PUT, PATCH, DELETE...' },
        headers: { type: 'OBJECT', description: 'Cabeceras HTTP como objeto (opcional).' },
        body: { type: 'STRING', description: 'Cuerpo de la petición (opcional).' },
        save: { type: 'STRING', description: 'Nombre para guardar la respuesta binaria (opcional).' },
      },
      required: ['url'],
    },
  },
  {
    name: 'download_file',
    description: 'Descarga un archivo de Internet a la carpeta de trabajo (máx. 200 MB).',
    parameters: {
      type: 'OBJECT',
      properties: {
        url: { type: 'STRING', description: 'URL del archivo.' },
        name: { type: 'STRING', description: 'Nombre con el que guardarlo (opcional).' },
        folder: { type: 'STRING', description: 'Subcarpeta de destino (por defecto descargas).' },
      },
      required: ['url'],
    },
  },
  {
    name: 'system_control',
    description:
      'Controla el sistema: apagar (shutdown), reiniciar (restart), suspender (sleep), hibernar (hibernate), cerrar sesión (logoff), cancelar un apagado (cancel_shutdown), volumen, reproducción multimedia, bloqueo, portapapeles y notificaciones. Apagar, reiniciar y cerrar sesión piden confirmación al usuario.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: {
          type: 'STRING',
          description:
            'shutdown, restart, sleep, hibernate, logoff, cancel_shutdown, volume_up, volume_down, mute, play_pause, next_track, prev_track, stop, lock, clipboard_get, clipboard_set o notify.',
        },
        text: { type: 'STRING', description: 'Texto para clipboard_set o notify.' },
        title: { type: 'STRING', description: 'Título de la notificación (opcional).' },
        seconds: {
          type: 'INTEGER',
          description: 'Retardo en segundos antes de apagar o reiniciar (0-600, por defecto 15).',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'process_control',
    description:
      'Gestiona los procesos del equipo: list (ver los que más consumen, ordenados por cpu o ram) y kill (cerrar un proceso por pid o por nombre). Matar procesos del sistema está muy restringido.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: { type: 'STRING', description: 'list o kill.' },
        pid: { type: 'INTEGER', description: 'Identificador del proceso (para kill).' },
        name: { type: 'STRING', description: 'Nombre del proceso, por ejemplo chrome (para kill).' },
        sort: { type: 'STRING', description: 'cpu o ram (para list).' },
        limit: { type: 'INTEGER', description: 'Cuántos procesos mostrar (1-50, por defecto 15).' },
      },
      required: ['action'],
    },
  },
  {
    name: 'self_edit',
    description:
      'Tu propio código. Acciones: list (ver archivos), read (leer), write (escribir con copia de seguridad y comprobación de sintaxis), check (comprobar que todo compila), restart (reiniciar el servidor para aplicar cambios). Úsalo cuando el usuario te pida mejorar o arreglar tu propia aplicación.',
    parameters: {
      type: 'OBJECT',
      properties: {
        action: { type: 'STRING', description: 'list, read, write, check o restart.' },
        file: { type: 'STRING', description: 'Ruta relativa dentro de la app (src/agent.mjs, public/index.html...).' },
        content: { type: 'STRING', description: 'Contenido completo nuevo (para write).' },
        maxLines: { type: 'INTEGER', description: 'Límite de líneas al leer (por defecto 400).' },
      },
      required: ['action'],
    },
  },
  ...MEMORY_DECLARATIONS,
  ...JOB_DECLARATIONS,
];

export const TOOL_RISK = {
  read_file: 'low',
  list_files: 'low',
  search_files: 'low',
  system_info: 'low',
  fetch_url: 'low',
  screenshot: 'low',
  wait: 'low',
  list_windows: 'low',
  write_file: 'medium',
  append_file: 'medium',
  make_dir: 'medium',
  edit_file: 'medium',
  open_path: 'medium',
  open_url: 'medium',
  scroll: 'medium',
  focus_window: 'medium',
  run_command: 'medium',
  delete_path: 'medium',
  move_path: 'medium',
  mouse_move: 'medium',
  click: 'medium',
  type_text: 'medium',
  press_key: 'medium',
  open_app: 'medium',
  generate_image: 'low',
  edit_image: 'low',
  view_image: 'low',
  speak: 'low',
  transcribe_audio: 'low',
  generate_music: 'low',
  web_search: 'low',
  generate_video: 'medium',
  http_request: 'medium',
  download_file: 'medium',
  system_control: 'low',
  process_control: 'low',
  self_edit: 'high',
  memory_save: 'low',
  memory_search: 'low',
  memory_list: 'low',
  memory_delete: 'medium',
  schedule_task: 'medium',
  list_tasks: 'low',
  cancel_task: 'low',
};

/* ------------------------------------------------------------------ */
/*  Resumen legible para la interfaz                                   */
/* ------------------------------------------------------------------ */

export function describeCall(name, args = {}) {
  const short = (value, max = 70) => {
    const text = String(value ?? '').replace(/\s+/g, ' ').trim();
    return text.length > max ? `${text.slice(0, max)}…` : text;
  };

  switch (name) {
    case 'list_files':
      return `Listar archivos en ${args.path || '.'}`;
    case 'read_file':
      return `Leer ${args.path}`;
    case 'write_file':
      return `Escribir ${args.path} (${String(args.content ?? '').length} caracteres)`;
    case 'append_file':
      return `Añadir texto a ${args.path}`;
    case 'edit_file':
      return `Editar ${args.path}`;
    case 'delete_path':
      return `Eliminar ${args.path}`;
    case 'move_path':
      return `Mover ${args.from} → ${args.to}`;
    case 'make_dir':
      return `Crear carpeta ${args.path}`;
    case 'search_files':
      return `Buscar «${short(args.query, 40)}»`;
    case 'run_command':
      return `Ejecutar: ${short(args.command, 110)}`;
    case 'open_path':
      return `Abrir ${args.path}`;
    case 'open_url':
      return `Abrir ${args.url}`;
    case 'fetch_url':
      return `Descargar ${args.url}`;
    case 'system_info':
      return 'Consultar el sistema';
    case 'screenshot':
      return 'Ver la pantalla';
    case 'mouse_move':
      return `Mover el ratón a (${short(args.x, 12)}, ${short(args.y, 12)})`;
    case 'click':
      return `Clic ${args.button === 'right' ? 'derecho' : args.button === 'middle' ? 'central' : 'izquierdo'}${args.double ? ' doble' : ''} en (${short(args.x, 12)}, ${short(args.y, 12)})`;
    case 'scroll':
      return `Rueda del ratón ${Number(args.amount) >= 0 ? 'arriba' : 'abajo'} (${Math.abs(Number(args.amount) || 0)})`;
    case 'type_text':
      return `Escribir: «${short(args.text, 60)}»${args.submit ? ' + Enter' : ''}`;
    case 'press_key':
      return `Pulsar ${short(args.key, 40)}${Number(args.times) > 1 ? ` ×${args.times}` : ''}`;
    case 'wait':
      return `Esperar ${short(args.seconds, 6)} s`;
    case 'list_windows':
      return 'Ver ventanas abiertas';
    case 'focus_window':
      return `Enfocar ventana «${short(args.title, 50)}»`;
    case 'open_app':
      return `Abrir ${short(args.command, 40)}${args.title ? ` («${short(args.title, 30)}»)` : ''}`;
    case 'generate_image':
      return `Crear imagen: «${short(args.prompt, 60)}»${args.aspect ? ` · ${args.aspect}` : ''}`;
    case 'edit_image':
      return `Editar imagen: «${short(args.prompt, 50)}»`;
    case 'view_image':
      return `Mirar imagen: ${short(args.source || 'última captura', 50)}`;
    case 'generate_video':
      return `Crear vídeo: «${short(args.prompt, 55)}»${args.seconds ? ` · ${args.seconds} s` : ''}`;
    case 'speak':
      return `Hablar: «${short(args.text, 55)}»${args.play ? ' (en voz alta)' : ''}`;
    case 'transcribe_audio':
      return `Transcribir ${short(args.source, 50)}`;
    case 'generate_music':
      return `Componer música: «${short(args.prompt, 50)}»`;
    case 'web_search':
      return `Buscar en Internet: «${short(args.query, 55)}»`;
    case 'http_request':
      return `${String(args.method ?? 'GET').toUpperCase()} ${short(args.url, 55)}`;
    case 'download_file':
      return `Descargar ${short(args.url, 55)}`;
    case 'process_control':
      return args.action === 'kill'
        ? `Cerrar proceso ${short(args.name ?? args.pid, 40)}`
        : 'Ver procesos del equipo';
    case 'system_control':
      return `Sistema: ${short(args.action, 30)}${args.text ? ` («${short(args.text, 30)}»)` : ''}`;
    case 'self_edit': {
      const action = String(args.action ?? '').toLowerCase();
      const label = { list: 'Ver mis archivos', read: `Leer mi código (${short(args.file, 32)})`, write: `Modificar mi código (${short(args.file, 32)})`, check: 'Comprobar mi código', restart: 'Reiniciarme' }[action];
      return label ?? `Autoedición: ${short(args.action, 20)}`;
    }
    default:
      return name;
  }
}

/* ------------------------------------------------------------------ */
/*  Herramientas                                                       */
/* ------------------------------------------------------------------ */

export function createTools({ workdir, allowShell = true, allowInput = true, apiKey = '', baseUrl = '', extraHandlers = {}, unrestricted = false }) {
  const root = path.resolve(workdir);
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(path.join(root, 'uploads'), { recursive: true });
  const tmpDir = path.join(root, '.agent');
  const shotsDir = path.join(root, 'screenshots');

  /** Resuelve una ruta y garantiza que queda dentro de la carpeta de trabajo. */
  function resolve(input) {
    const raw = String(input ?? '').trim() || '.';
    if (raw.includes('\0')) throw new Error('Ruta no válida.');
    // Sin límites: cualquier ruta del equipo, absoluta o relativa al trabajo.
    if (unrestricted) {
      return path.isAbsolute(raw) ? path.normalize(raw) : path.resolve(root, raw);
    }
    const target = path.resolve(root, raw);
    const relative = path.relative(root, target);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(`Ruta fuera de la carpeta de trabajo: ${raw}`);
    }
    return target;
  }

  function relative(target) {
    const rel = path.relative(root, target).split(path.sep).join('/');
    if (!rel) return '.';
    // Fuera de la carpeta de trabajo se muestra la ruta completa.
    if (rel.startsWith('..') || path.isAbsolute(rel)) return target.split(path.sep).join('/');
    return rel;
  }

  async function listFiles({ path: input = '.', recursive = false } = {}) {
    const base = resolve(input);
    const stats = await fsp.stat(base).catch(() => null);
    if (!stats) throw new Error(`No existe: ${input}`);
    const entries = [];
    const maxDepth = recursive ? 3 : 1;

    async function walk(dir, depth) {
      if (entries.length >= 500) return;
      const items = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const item of items.sort((a, b) => a.name.localeCompare(b.name))) {
        if (entries.length >= 500) return;
        if (item.name.startsWith('.') && item.name !== '.env') continue;
        if (SKIP_DIRS.has(item.name)) {
          entries.push(`${relative(path.join(dir, item.name))}/ (omitido)`);
          continue;
        }
        const full = path.join(dir, item.name);
        if (item.isDirectory()) {
          entries.push(`${relative(full)}/`);
          if (depth < maxDepth) await walk(full, depth + 1);
        } else {
          const size = await fsp.stat(full).then((s) => s.size).catch(() => 0);
          entries.push(`${relative(full)}  (${formatBytes(size)})`);
        }
      }
    }

    if (stats.isFile()) return `${relative(base)}  (${formatBytes(stats.size)})`;
    await walk(base, 1);
    return entries.length ? entries.join('\n') : '(carpeta vacía)';
  }

  async function readFile({ path: input, startLine, maxLines } = {}) {
    const target = resolve(input);
    const stats = await fsp.stat(target).catch(() => null);
    if (!stats) throw new Error(`No existe: ${input}`);
    if (stats.isDirectory()) throw new Error(`Es una carpeta, usa list_files: ${input}`);
    if (stats.size > 2 * 1024 * 1024) {
      throw new Error(`El archivo es demasiado grande (${formatBytes(stats.size)}). Usa run_command para procesarlo.`);
    }

    const raw = await fsp.readFile(target, 'utf8');
    let lines = normalizeText(raw).split('\n');
    const from = Number.isInteger(startLine) && startLine > 0 ? startLine - 1 : 0;
    const take = Number.isInteger(maxLines) && maxLines > 0 ? maxLines : lines.length;
    lines = lines.slice(from, from + take);
    const body = clip(lines.join('\n'), MAX_READ);
    const label = from || take < lines.length ? ` (líneas ${from + 1}-${from + lines.length})` : '';
    return `${relative(target)}${label}\n---\n${body}`;
  }

  async function writeFile({ path: input, content = '' } = {}) {
    const target = resolve(input);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, String(content ?? ''), 'utf8');
    return `Archivo escrito: ${relative(target)} (${formatBytes(Buffer.byteLength(String(content ?? '')))})`;
  }

  async function appendFile({ path: input, content = '' } = {}) {
    const target = resolve(input);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.appendFile(target, String(content ?? ''), 'utf8');
    return `Añadido a ${relative(target)}`;
  }

  async function editFile({ path: input, find, replace = '', replaceAll = false } = {}) {
    const target = resolve(input);
    if (typeof find !== 'string' || find === '') throw new Error('Falta el texto a buscar ("find").');
    const raw = await fsp.readFile(target, 'utf8');
    const normalized = normalizeText(raw);
    const needle = normalizeText(find);
    const occurrences = normalized.split(needle).length - 1;
    if (occurrences === 0) {
      throw new Error(`No se encontró el texto indicado en ${relative(target)}. Lee el archivo de nuevo y usa un fragmento exacto.`);
    }
    if (occurrences > 1 && !replaceAll) {
      throw new Error(`El texto aparece ${occurrences} veces. Añade más contexto o usa replaceAll=true.`);
    }
    const next = replaceAll
      ? normalized.split(needle).join(normalizeText(replace))
      : normalized.replace(needle, normalizeText(replace));
    await fsp.writeFile(target, next, 'utf8');
    return `Editado ${relative(target)} (${occurrences} sustitución${occurrences === 1 ? '' : 'es'})`;
  }

  async function deletePath({ path: input } = {}) {
    const target = resolve(input);
    if (target === root) throw new Error('No se puede eliminar la carpeta de trabajo completa.');
    const stats = await fsp.stat(target).catch(() => null);
    if (!stats) throw new Error(`No existe: ${input}`);
    await fsp.rm(target, { recursive: true, force: true });
    return `Eliminado: ${relative(target)}`;
  }

  async function movePath({ from, to } = {}) {
    const source = resolve(from);
    const target = resolve(to);
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.rename(source, target);
    return `Movido: ${relative(source)} → ${relative(target)}`;
  }

  async function makeDir({ path: input } = {}) {
    const target = resolve(input);
    await fsp.mkdir(target, { recursive: true });
    return `Carpeta creada: ${relative(target)}`;
  }

  async function searchFiles({ query, path: input = '.', maxResults = 60 } = {}) {
    if (!query || !String(query).trim()) throw new Error('Falta el texto a buscar.');
    let matcher;
    try {
      matcher = new RegExp(String(query), 'i');
    } catch {
      matcher = new RegExp(String(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    }
    const base = resolve(input);
    const limit = Math.min(Math.max(Number(maxResults) || 60, 1), 200);
    const hits = [];
    let scanned = 0;

    async function walk(dir, depth) {
      if (hits.length >= limit || scanned >= MAX_SEARCH_FILES || depth > 5) return;
      const items = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const item of items) {
        if (hits.length >= limit || scanned >= MAX_SEARCH_FILES) return;
        if (item.name.startsWith('.') || SKIP_DIRS.has(item.name)) continue;
        const full = path.join(dir, item.name);
        if (item.isDirectory()) {
          await walk(full, depth + 1);
          continue;
        }
        const stats = await fsp.stat(full).catch(() => null);
        if (!stats || stats.size > 512 * 1024) continue;
        scanned += 1;
        const text = await fsp.readFile(full, 'utf8').catch(() => null);
        if (text === null || text.includes('\0')) continue;
        const lines = normalizeText(text).split('\n');
        for (let i = 0; i < lines.length && hits.length < limit; i += 1) {
          if (matcher.test(lines[i])) {
            hits.push(`${relative(full)}:${i + 1}: ${lines[i].trim().slice(0, 220)}`);
          }
        }
      }
    }

    const stats = await fsp.stat(base).catch(() => null);
    if (!stats) throw new Error(`No existe: ${input}`);
    if (stats.isFile()) {
      const text = await fsp.readFile(base, 'utf8');
      normalizeText(text).split('\n').forEach((line, index) => {
        if (hits.length < limit && matcher.test(line)) {
          hits.push(`${relative(base)}:${index + 1}: ${line.trim().slice(0, 220)}`);
        }
      });
    } else {
      await walk(base, 1);
    }

    if (!hits.length) return `Sin coincidencias para «${query}» (${scanned} archivos revisados).`;
    return `${hits.length} coincidencia(s):\n${hits.join('\n')}`;
  }

  async function runCommand({ command, cwd, timeoutSeconds } = {}) {
    if (!allowShell) throw new Error('La ejecución de comandos está desactivada (AGENT_ALLOW_SHELL=false).');
    const text = String(command ?? '').trim();
    if (!text) throw new Error('Falta el comando.');
    const blocked = FORBIDDEN_COMMANDS.find((pattern) => pattern.test(text));
    if (blocked) throw new Error('Ese comando está bloqueado por seguridad porque afecta a todo el sistema.');

    const workingDir = cwd ? resolve(cwd) : root;
    const stats = await fsp.stat(workingDir).catch(() => null);
    if (!stats?.isDirectory()) throw new Error(`La carpeta no existe: ${cwd ?? '.'}`);

    const timeout = Math.min(Math.max(Number(timeoutSeconds) || SHELL_TIMEOUT_MS / 1000, 5), 120) * 1000;
    const isWindows = process.platform === 'win32';
    const shell = isWindows ? 'powershell.exe' : '/bin/sh';
    const shellArgs = isWindows
      ? ['-NoProfile', '-NonInteractive', '-Command', text]
      : ['-lc', text];

    return await new Promise((resolvePromise) => {
      let stdout = '';
      let stderr = '';
      let settled = false;
      const child = spawn(shell, shellArgs, {
        cwd: workingDir,
        windowsHide: true,
        env: { ...process.env, GIT_PAGER: 'cat', PAGER: 'cat' },
      });

      const timer = setTimeout(() => {
        if (settled) return;
        // En Windows hay que matar el árbol completo: el comando puede haber
        // lanzado Python, Node u otro proceso hijo que seguiría vivo.
        if (process.platform === 'win32' && child.pid) {
          spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
            windowsHide: true,
            stdio: 'ignore',
          });
        } else {
          child.kill('SIGKILL');
        }
      }, timeout);

      child.stdout?.on('data', (chunk) => {
        stdout = clip(stdout + chunk.toString('utf8'), MAX_OUTPUT * 2);
      });
      child.stderr?.on('data', (chunk) => {
        stderr = clip(stderr + chunk.toString('utf8'), MAX_OUTPUT);
      });

      child.on('error', (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolvePromise(`Error al ejecutar: ${error.message}`);
      });

      child.on('close', (code, signal) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const parts = [];
        parts.push(`$ ${text}`);
        parts.push(`cwd: ${relative(workingDir)}`);
        parts.push(`exit: ${code ?? '?'}${signal ? ` (${signal})` : ''}`);
        if (stdout.trim()) parts.push(`--- stdout ---\n${stdout.trimEnd()}`);
        if (stderr.trim()) parts.push(`--- stderr ---\n${stderr.trimEnd()}`);
        if (!stdout.trim() && !stderr.trim()) parts.push('(sin salida)');
        if (code === null) parts.push('(el proceso se detuvo por tiempo de espera)');
        resolvePromise(clip(parts.join('\n')));
      });
    });
  }

  async function openPath({ path: input } = {}) {
    const target = resolve(input);
    const stats = await fsp.stat(target).catch(() => null);
    if (!stats) throw new Error(`No existe: ${input}`);
    openExternal(target);
    return `Abierto: ${relative(target)}`;
  }

  async function openUrl({ url } = {}) {
    const safe = safeUrl(url);
    openExternal(safe);
    return `Abierto en el navegador: ${safe}`;
  }

  async function fetchUrl({ url } = {}) {
    const safe = safeUrl(url);
    const response = await fetch(safe, {
      redirect: 'follow',
      signal: AbortSignal.timeout(20_000),
      headers: { 'user-agent': 'sharia/1.0' },
    });
    const type = response.headers.get('content-type') ?? '';
    const raw = await response.text();
    return clip(`HTTP ${response.status} · ${type || 'sin tipo'}\n---\n${raw}`, MAX_OUTPUT);
  }

  async function systemInfo() {
    const cpus = os.cpus();
    const before = cpus.map((cpu) => ({ ...cpu.times }));
    await new Promise((resolve) => setTimeout(resolve, 220));
    const after = os.cpus();

    let idle = 0;
    let total = 0;
    for (let index = 0; index < after.length; index += 1) {
      const prev = before[index] ?? after[index].times;
      const now = after[index].times;
      const idleDelta = now.idle - prev.idle;
      const totalDelta =
        now.user - prev.user +
        now.nice - prev.nice +
        now.sys - prev.sys +
        now.idle - prev.idle +
        now.irq - prev.irq;
      idle += idleDelta;
      total += totalDelta;
    }
    const cpuUsage = total > 0 ? Math.round((1 - idle / total) * 100) : 0;
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const uptimeHours = Math.floor(os.uptime() / 3600);
    const uptimeMinutes = Math.floor((os.uptime() % 3600) / 60);

    return [
      `Sistema: ${os.type()} ${os.release()} (${os.arch()})`,
      `Equipo: ${os.hostname()}`,
      `Usuario: ${os.userInfo().username}`,
      `CPU: ${cpus[0]?.model ?? 'desconocida'} × ${cpus.length} hilos · uso actual ${cpuUsage}%`,
      `Memoria: ${formatBytes(totalMem)} total · ${formatBytes(usedMem)} en uso (${Math.round((usedMem / totalMem) * 100)}%) · ${formatBytes(freeMem)} libre`,
      `Encendido desde hace: ${uptimeHours} h ${uptimeMinutes} min`,
      `Node: ${process.version}`,
      `Carpeta de trabajo: ${root}`,
      `Fecha: ${new Date().toISOString()}`,
    ].join('\n');
  }

  /* --------------------- Control del equipo ------------------------ */

  /** Cabecera común de los scripts: DPI real y funciones nativas de Windows. */
  const PS_HEADER = [
    "$ErrorActionPreference = 'Stop'",
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    "Add-Type -Namespace Agent -Name Native -MemberDefinition @'",
    '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();',
    '[DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);',
    '[DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, System.UIntPtr dwExtraInfo);',
    '[DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, System.UIntPtr dwExtraInfo);',
    '[DllImport("user32.dll")] public static extern System.IntPtr GetForegroundWindow();',
    '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(System.IntPtr hWnd, System.Text.StringBuilder text, int count);',
    '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr hWnd);',
    '[DllImport("user32.dll")] public static extern bool ShowWindow(System.IntPtr hWnd, int nCmdShow);',
    '[DllImport("user32.dll")] public static extern bool IsIconic(System.IntPtr hWnd);',
    '[DllImport("user32.dll")] public static extern bool BringWindowToTop(System.IntPtr hWnd);',
    '[DllImport("user32.dll")] public static extern bool SetWindowPos(System.IntPtr hWnd, System.IntPtr after, int x, int y, int cx, int cy, uint flags);',
    '[StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public System.IntPtr dwExtraInfo; }',
    '[StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public System.IntPtr dwExtraInfo; }',
    '[StructLayout(LayoutKind.Explicit, Size = 40)] public struct INPUT { [FieldOffset(0)] public uint type; [FieldOffset(8)] public MOUSEINPUT mi; [FieldOffset(8)] public KEYBDINPUT ki; }',
    '[DllImport("user32.dll", SetLastError = true)] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);',
    '[DllImport("user32.dll")] public static extern bool PostMessage(System.IntPtr hWnd, uint msg, System.IntPtr wParam, System.IntPtr lParam);',
    'private static INPUT UniInput(char c, uint flags) { INPUT i = new INPUT(); i.type = 1; i.ki.wScan = c; i.ki.dwFlags = flags; return i; }',
    'private static INPUT VkInput(ushort vk, uint flags) { INPUT i = new INPUT(); i.type = 1; i.ki.wVk = vk; i.ki.dwFlags = flags; return i; }',
    'public static void WarmUp() { INPUT[] arr = new INPUT[] { VkInput(0x87, 0), VkInput(0x87, 0x0002) }; SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT))); }',
    'public static void CancelMode(System.IntPtr hWnd) { PostMessage(hWnd, 0x001F, System.IntPtr.Zero, System.IntPtr.Zero); }',
    'public static uint TypeText(string text) {',
    '  if (string.IsNullOrEmpty(text)) return 0;',
    '  System.Collections.Generic.List<INPUT> list = new System.Collections.Generic.List<INPUT>();',
    '  foreach (char c in text) {',
    '    if (c == (char)10 || c == (char)13) { list.Add(VkInput(0x0D, 0)); list.Add(VkInput(0x0D, 0x0002)); }',
    '    else if (c == (char)9) { list.Add(VkInput(0x09, 0)); list.Add(VkInput(0x09, 0x0002)); }',
    '    else { list.Add(UniInput(c, 0x0004)); list.Add(UniInput(c, 0x0006)); }',
    '  }',
    '  INPUT[] arr = list.ToArray();',
    '  return SendInput((uint)arr.Length, arr, Marshal.SizeOf(typeof(INPUT)));',
    '}',
    "'@",
    '[Agent.Native]::SetProcessDPIAware() | Out-Null',
  ].join('\n');

  const VK = {
    backspace: 0x08, tab: 0x09, enter: 0x0d, return: 0x0d, shift: 0x10, ctrl: 0x11,
    control: 0x11, alt: 0x12, pause: 0x13, capslock: 0x14, esc: 0x1b, escape: 0x1b,
    space: 0x20, pageup: 0x21, pagedown: 0x22, end: 0x23, home: 0x24,
    arrowleft: 0x25, left: 0x25, arrowup: 0x26, up: 0x26, arrowright: 0x27, right: 0x27,
    arrowdown: 0x28, down: 0x28, insert: 0x2d, delete: 0x2e, del: 0x2e,
    win: 0x5b, windows: 0x5b, meta: 0x5b, lwin: 0x5b, rwin: 0x5c,
    numlock: 0x90, scrolllock: 0x91, printscreen: 0x2c, prtsc: 0x2c,
    ',': 0xbc, '.': 0xbe, '/': 0xbf, ';': 0xba, "'": 0xde, '[': 0xdb, ']': 0xdd,
    '\\': 0xdc, '-': 0xbd, '=': 0xbb, '`': 0xc0,
  };
  const VK_EXTENDED = new Set([0x2d, 0x2e, 0x24, 0x23, 0x21, 0x22, 0x25, 0x26, 0x27, 0x28, 0x2c, 0x5b, 0x5c, 0x90]);

  function escapePs(value) {
    return String(value).replace(/'/g, "''");
  }

  function psError(result) {
    const detail = (result.stderr || result.stdout || '').trim().replace(/\s+/g, ' ');
    return `No se pudo controlar el equipo: ${detail.slice(0, 400) || 'error desconocido'}`;
  }

  /** Ejecuta un script de PowerShell desde un archivo temporal (sin problemas de comillas). */
  async function runPowerShell(script, { timeoutMs = 30_000 } = {}) {
    await fsp.mkdir(tmpDir, { recursive: true });
    const file = path.join(
      tmpDir,
      `ps-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}.ps1`,
    );
    await fsp.writeFile(file, `\uFEFF${script}`, 'utf8');
    try {
      return await new Promise((resolvePromise) => {
        let stdout = '';
        let stderr = '';
        let settled = false;
        let timer = null;

        const child = spawn(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', file],
          { windowsHide: true, env: { ...process.env } },
        );

        const finish = (value) => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          resolvePromise(value);
        };

        timer = setTimeout(() => {
          if (process.platform === 'win32' && child.pid) {
            spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
          } else {
            child.kill('SIGKILL');
          }
          finish({ code: null, stdout, stderr: `${stderr}\n(tiempo de espera agotado)` });
        }, timeoutMs);

        child.stdout?.on('data', (chunk) => {
          stdout = clip(stdout + chunk.toString('utf8'), 8_000);
        });
        child.stderr?.on('data', (chunk) => {
          stderr = clip(stderr + chunk.toString('utf8'), 8_000);
        });
        child.on('error', (error) => finish({ code: null, stdout, stderr: error.message }));
        child.on('close', (code) => finish({ code, stdout, stderr }));
      });
    } finally {
      fsp.rm(file, { force: true }).catch(() => {});
    }
  }

  /** Coordenadas en píxeles o como fracción 0-1 de la pantalla. */
  function point(x, y) {
    const nx = Number(x);
    const ny = Number(y);
    if (!Number.isFinite(nx) || !Number.isFinite(ny)) {
      throw new Error('Coordenadas no válidas: usa píxeles o fracciones entre 0 y 1.');
    }
    const relative = nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1;
    return { relative, nx, ny };
  }

  function pointScript({ relative, nx, ny }) {
    return [
      '$b = [System.Windows.Forms.SystemInformation]::VirtualScreen',
      `$rel = $${relative ? 'true' : 'false'}`,
      `$nx = ${nx}`,
      `$ny = ${ny}`,
      '$px = if ($rel) { [int]($b.Left + ($nx * $b.Width)) } else { [int]$nx }',
      '$py = if ($rel) { [int]($b.Top + ($ny * $b.Height)) } else { [int]$ny }',
    ];
  }

  function parseCombo(input) {
    const raw = String(input ?? '').trim().toLowerCase();
    if (!raw) throw new Error('Falta la tecla o combinación.');
    const mods = [];
    const keys = [];

    const vkFor = (token) => {
      if (/^f([1-9]|1[0-2])$/.test(token)) return 0x6f + Number(token.slice(1));
      if (/^[a-z]$/.test(token)) return token.toUpperCase().charCodeAt(0);
      if (/^[0-9]$/.test(token)) return token.charCodeAt(0);
      const code = VK[token];
      if (code === undefined) throw new Error(`Tecla desconocida: «${token}».`);
      return code;
    };

    for (const token of raw.split('+').map((value) => value.trim()).filter(Boolean)) {
      if (token === 'ctrl' || token === 'control') mods.push(0x11);
      else if (token === 'shift') mods.push(0x10);
      else if (token === 'alt') mods.push(0x12);
      else if (['win', 'windows', 'meta', 'super'].includes(token)) mods.push(0x5b);
      else keys.push(vkFor(token));
    }

    if (!keys.length) throw new Error(`Combinación no válida: ${input}`);
    return { mods: [...new Set(mods)], keys };
  }

  /* ------------------------- Ventanas ------------------------------ */

  /** Pone una ventana en primer plano (truco del ALT para romper el bloqueo de Windows). */
  const FOCUS_SNIPPET = [
    'if ([Agent.Native]::IsIconic($hwnd)) { [void][Agent.Native]::ShowWindow($hwnd, 9) }',
    '[Agent.Native]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)',
    'Start-Sleep -Milliseconds 40',
    '[Agent.Native]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)',
    '[void][Agent.Native]::SetWindowPos($hwnd, [IntPtr](-1), 0, 0, 0, 0, 0x43)',
    '[void][Agent.Native]::SetForegroundWindow($hwnd)',
    '[void][Agent.Native]::BringWindowToTop($hwnd)',
    '[void][Agent.Native]::SetWindowPos($hwnd, [IntPtr](-2), 0, 0, 0, 0, 0x43)',
    'Start-Sleep -Milliseconds 220',
  ].join('\n');

  function findWindowLines(needle) {
    return [
      `$needle = '${escapePs(needle)}'`,
      '$wins = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -ne "" }',
      '$match = $wins | Where-Object { $_.MainWindowTitle -like "*$needle*" -or $_.ProcessName -like "*$needle*" } | Select-Object -First 1',
      'if (-not $match) { Write-Output "NOFOUND"; exit 0 }',
      '$hwnd = $match.MainWindowHandle',
    ];
  }

  async function listWindows() {
    const script = [
      PS_HEADER,
      'Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -ne "" } |',
      '  Sort-Object ProcessName |',
      '  ForEach-Object { "{0} :: {1}" -f $_.ProcessName, $_.MainWindowTitle }',
    ].join('\n');
    const result = await runPowerShell(script, { timeoutMs: 20_000 });
    if (result.code !== 0) throw new Error(psError(result));
    const rows = result.stdout.trim().split(/\r?\n/).filter(Boolean);
    return rows.length ? `Ventanas abiertas (${rows.length}):\n${rows.join('\n')}` : 'No hay ventanas visibles.';
  }

  async function focusWindow({ title } = {}) {
    if (!allowInput) throw new Error('El control del equipo está desactivado (AGENT_ALLOW_INPUT=false).');
    const needle = String(title ?? '').trim();
    if (!needle) throw new Error('Indica parte del título de la ventana o el nombre del proceso.');

    const script = [
      PS_HEADER,
      ...findWindowLines(needle),
      FOCUS_SNIPPET,
      'Write-Output ("OK|" + $match.ProcessName + "|" + $match.MainWindowTitle)',
    ].join('\n');

    const result = await runPowerShell(script, { timeoutMs: 20_000 });
    if (result.code !== 0) throw new Error(psError(result));
    const raw = result.stdout.trim();
    if (raw.startsWith('NOFOUND')) {
      const list = await listWindows().catch(() => '');
      throw new Error(`No encontré ninguna ventana que coincida con «${needle}». ${list}`);
    }
    const [, process, windowTitle] = raw.split('|');
    return `Ventana en primer plano: ${process} · «${windowTitle}»`;
  }

  async function openApp({ command, args = '', title = '', waitSeconds = 6 } = {}) {
    const cmd = String(command ?? '').trim();
    if (!cmd) throw new Error('Falta la aplicación o el comando a abrir.');
    const waitMs = Math.min(Math.max((Number(waitSeconds) || 6) * 1000, 1_000), 20_000);
    const hint = String(title ?? '').trim();

    const script = [
      PS_HEADER,
      `$p = Start-Process -FilePath '${escapePs(cmd)}'${args ? ` -ArgumentList '${escapePs(args)}'` : ''} -PassThru`,
      `$deadline = (Get-Date).AddMilliseconds(${waitMs})`,
      '$hwnd = [IntPtr]::Zero',
      `$needle = '${escapePs(hint)}'`,
      'while ((Get-Date) -lt $deadline) {',
      '  Start-Sleep -Milliseconds 250',
      '  try { $p.Refresh(); $hwnd = $p.MainWindowHandle } catch { $hwnd = [IntPtr]::Zero }',
      '  if ($hwnd -ne [IntPtr]::Zero) { break }',
      '  if ($needle -ne "") {',
      '    $m = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like "*$needle*" } | Select-Object -First 1',
      '    if ($m) { $hwnd = $m.MainWindowHandle; $p = $m; break }',
      '  }',
      '}',
      'if ($hwnd -ne [IntPtr]::Zero) {',
      FOCUS_SNIPPET,
      '}',
      'try { $p.Refresh() } catch {}',
      'Write-Output (("OK|{0}|{1}|{2}" -f $p.Id, $p.ProcessName, $p.MainWindowTitle))',
    ].join('\n');

    const result = await runPowerShell(script, { timeoutMs: waitMs + 20_000 });
    if (result.code !== 0) throw new Error(psError(result));
    const raw = result.stdout.trim();
    if (!raw.startsWith('OK|')) throw new Error(`No se pudo abrir «${cmd}». ${raw.slice(0, 200)}`);

    const [, pid, process, windowTitle] = raw.split('|');
    const focused = Boolean(windowTitle);
    return (
      `Abierto: ${process} (PID ${pid})${windowTitle ? ` · ventana «${windowTitle}»` : ''}\n` +
      (focused
        ? 'La ventana ya está en primer plano, puedes escribir o hacer clic directamente.'
        : 'No detecté su ventana todavía. Usa list_windows y focus_window antes de escribir.')
    );
  }

  /* --------------------------- Captura ----------------------------- */

  async function pruneShots() {
    const files = await fsp.readdir(shotsDir).catch(() => []);
    const shots = files.filter((name) => name.toLowerCase().endsWith('.png')).sort();
    for (const old of shots.slice(0, Math.max(0, shots.length - 15))) {
      await fsp.rm(path.join(shotsDir, old), { force: true }).catch(() => {});
    }
  }

  async function screenshot() {
    await fsp.mkdir(shotsDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const rel = path.posix.join('screenshots', `captura-${stamp}.png`);
    const target = resolve(rel);

    const script = [
      PS_HEADER,
      '$b = [System.Windows.Forms.SystemInformation]::VirtualScreen',
      '$bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height',
      '$g = [System.Drawing.Graphics]::FromImage($bmp)',
      '$g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size)',
      '$g.Dispose()',
      '$maxW = 1600',
      'if ($b.Width -gt $maxW) {',
      '  $ratio = $maxW / $b.Width',
      '  $nw = [int]($b.Width * $ratio); $nh = [int]($b.Height * $ratio)',
      '  $small = New-Object System.Drawing.Bitmap $nw, $nh',
      '  $g2 = [System.Drawing.Graphics]::FromImage($small)',
      '  $g2.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic',
      '  $g2.DrawImage($bmp, 0, 0, $nw, $nh)',
      '  $g2.Dispose(); $bmp.Dispose(); $bmp = $small',
      '}',
      `$bmp.Save('${escapePs(target)}', [System.Drawing.Imaging.ImageFormat]::Png)`,
      '$iw = $bmp.Width; $ih = $bmp.Height; $bmp.Dispose()',
      '$hwnd = [Agent.Native]::GetForegroundWindow()',
      '$sb = New-Object System.Text.StringBuilder 512',
      '[void][Agent.Native]::GetWindowText($hwnd, $sb, 512)',
      'Write-Output (("{0}x{1}|{2}x{3}|{4}" -f $b.Width, $b.Height, $iw, $ih, $sb.ToString()))',
    ].join('\n');

    const result = await runPowerShell(script, { timeoutMs: 25_000 });
    if (result.code !== 0) throw new Error(psError(result));

    const [screenSize, imageSize, title] = result.stdout.trim().split('|');
    const buffer = await fsp.readFile(target);
    await pruneShots();

    return {
      output:
        `Captura guardada: ${rel}\n` +
        `Imagen: ${imageSize} px · pantalla real: ${screenSize} px (misma proporción).\n` +
        `Ventana activa: ${title || 'desconocida'}`,
      inline: [{ mimeType: 'image/png', data: buffer.toString('base64') }],
    };
  }

  /* --------------------------- Ratón ------------------------------- */

  async function mouseMove({ x, y } = {}) {
    if (!allowInput) throw new Error('El control del equipo está desactivado (AGENT_ALLOW_INPUT=false).');
    const p = point(x, y);
    const script = [
      PS_HEADER,
      ...pointScript(p),
      '[void][Agent.Native]::SetCursorPos($px, $py)',
      'Write-Output "$px,$py"',
    ].join('\n');
    const result = await runPowerShell(script, { timeoutMs: 20_000 });
    if (result.code !== 0) throw new Error(psError(result));
    return `Cursor movido a (${result.stdout.trim()}).`;
  }

  async function clickAt({ x, y, button = 'left', double = false, window } = {}) {
    if (!allowInput) throw new Error('El control del equipo está desactivado (AGENT_ALLOW_INPUT=false).');
    if (window) await focusWindow({ title: window });
    const p = point(x, y);
    const kind = String(button ?? 'left').toLowerCase();
    const flags = kind === 'right' ? [0x0008, 0x0010] : kind === 'middle' ? [0x0020, 0x0040] : [0x0002, 0x0004];
    const reps = double ? 2 : 1;

    const lines = [
      PS_HEADER,
      ...pointScript(p),
      '[void][Agent.Native]::SetCursorPos($px, $py)',
      'Start-Sleep -Milliseconds 80',
    ];
    for (let i = 0; i < reps; i += 1) {
      lines.push(`[Agent.Native]::mouse_event([uint32]0x000${flags[0].toString(16)}, 0, 0, 0, [UIntPtr]::Zero)`);
      lines.push('Start-Sleep -Milliseconds 40');
      lines.push(`[Agent.Native]::mouse_event([uint32]0x000${flags[1].toString(16)}, 0, 0, 0, [UIntPtr]::Zero)`);
      lines.push('Start-Sleep -Milliseconds 90');
    }
    lines.push('Write-Output "$px,$py"');

    const result = await runPowerShell(lines.join('\n'), { timeoutMs: 20_000 });
    if (result.code !== 0) throw new Error(psError(result));
    const label = kind === 'right' ? 'derecho' : kind === 'middle' ? 'central' : 'izquierdo';
    return `Clic ${label}${double ? ' doble' : ''} en (${result.stdout.trim()}).`;
  }

  async function scrollAt({ amount, x, y } = {}) {
    if (!allowInput) throw new Error('El control del equipo está desactivado (AGENT_ALLOW_INPUT=false).');
    const notches = Math.min(Math.max(Math.trunc(Number(amount) || 0), -20), 20);
    if (!notches) throw new Error('Indica cuántas muescas desplazar (positivo arriba, negativo abajo).');
    const delta = notches * 120;

    const lines = [PS_HEADER];
    if (x !== undefined && y !== undefined) {
      lines.push(...pointScript(point(x, y)));
      lines.push('[void][Agent.Native]::SetCursorPos($px, $py)', 'Start-Sleep -Milliseconds 60');
    }
    lines.push(`[Agent.Native]::mouse_event([uint32]0x0800, 0, 0, ${delta}, [UIntPtr]::Zero)`);
    lines.push(`Write-Output "${notches}"`);

    const result = await runPowerShell(lines.join('\n'), { timeoutMs: 20_000 });
    if (result.code !== 0) throw new Error(psError(result));
    return `Rueda del ratón: ${notches > 0 ? 'arriba' : 'abajo'} ${Math.abs(notches)} muesca(s).`;
  }

  /* -------------------------- Teclado ------------------------------ */

  async function typeText({ text = '', submit = false, window } = {}) {
    if (!allowInput) throw new Error('El control del equipo está desactivado (AGENT_ALLOW_INPUT=false).');
    const value = String(text ?? '');
    if (!value) throw new Error('Falta el texto a escribir.');
    if (window) await focusWindow({ title: window });

    await fsp.mkdir(tmpDir, { recursive: true });
    const textFile = path.join(tmpDir, `texto-${Date.now().toString(36)}.txt`);
    await fsp.writeFile(textFile, value, 'utf8');

    const script = [
      PS_HEADER,
      '$hwnd = [Agent.Native]::GetForegroundWindow()',
      '$sb = New-Object System.Text.StringBuilder 512',
      '[void][Agent.Native]::GetWindowText($hwnd, $sb, 512)',
      '$ventana = $sb.ToString()',
      `$texto = [IO.File]::ReadAllText('${escapePs(textFile)}', [Text.Encoding]::UTF8)`,
      '$prev = $null',
      'try { $prev = Get-Clipboard -Raw -ErrorAction Stop } catch { $prev = $null }',
      // Al traer una ventana al frente con la tecla ALT, Windows la deja en "modo menú"
      // y se come la primera tecla. Cancelamos ese modo antes de escribir.
      '[Agent.Native]::CancelMode($hwnd)',
      'Start-Sleep -Milliseconds 140',
      '[Agent.Native]::WarmUp()',
      'Start-Sleep -Milliseconds 120',
      'Set-Clipboard -Value $texto',
      'Start-Sleep -Milliseconds 320',
      "[System.Windows.Forms.SendKeys]::SendWait('^v')",
      'Start-Sleep -Milliseconds 900',
      submit ? "[System.Windows.Forms.SendKeys]::SendWait('{ENTER}')" : '',
      submit ? 'Start-Sleep -Milliseconds 250' : '',
      'if ($null -ne $prev -and $prev.Length -lt 100000) { try { Set-Clipboard -Value $prev } catch {} }',
      'Write-Output ("OK|1|{0}" -f $ventana)',
    ]
      .filter(Boolean)
      .join('\n');

    let activeWindow = '';
    let sent = 0;
    try {
      const result = await runPowerShell(script, { timeoutMs: 25_000 });
      if (result.code !== 0) throw new Error(psError(result));
      const raw = result.stdout.trim();
      if (!raw.startsWith('OK|')) {
        throw new Error(`No se pudo escribir: ${raw.slice(0, 300) || 'sin respuesta'}`);
      }
      const [, count, title] = raw.split('|');
      sent = Number(count) || 0;
      activeWindow = title ?? '';
    } finally {
      fsp.rm(textFile, { force: true }).catch(() => {});
    }

    if (!sent) {
      throw new Error(
        'Windows bloqueó la escritura (la ventana en primer plano no acepta entrada simulada). Prueba a hacer clic dentro de ella primero.',
      );
    }

    return (
      `Escrito${submit ? ' y Enter pulsado' : ''} (${value.length} caracteres)` +
      `${activeWindow ? ` en la ventana «${activeWindow}»` : ''}.\n` +
      'Si esa no es la ventana correcta, usa focus_window y repite.'
    );
  }

  async function pressKey({ key, times = 1 } = {}) {
    if (!allowInput) throw new Error('El control del equipo está desactivado (AGENT_ALLOW_INPUT=false).');
    const combo = parseCombo(key);
    const reps = Math.min(Math.max(Math.trunc(Number(times) || 1), 1), 20);

    const lines = [
      PS_HEADER,
      `$mods = @(${combo.mods.join(', ')})`,
      `$keys = @(${combo.keys.join(', ')})`,
      `$extended = @(${[...VK_EXTENDED].join(', ')})`,
      `for ($r = 0; $r -lt ${reps}; $r += 1) {`,
      '  foreach ($m in $mods) { [Agent.Native]::keybd_event([byte]$m, 0, [uint32]0, [UIntPtr]::Zero); Start-Sleep -Milliseconds 18 }',
      '  foreach ($k in $keys) {',
      '    $flag = if ($extended -contains $k) { [uint32]0x0001 } else { [uint32]0 }',
      '    [Agent.Native]::keybd_event([byte]$k, 0, $flag, [UIntPtr]::Zero)',
      '    Start-Sleep -Milliseconds 35',
      '    [Agent.Native]::keybd_event([byte]$k, 0, [uint32]($flag -bor 0x0002), [UIntPtr]::Zero)',
      '    Start-Sleep -Milliseconds 25',
      '  }',
      '  $rev = @($mods); [array]::Reverse($rev)',
      '  foreach ($m in $rev) { [Agent.Native]::keybd_event([byte]$m, 0, [uint32]0x0002, [UIntPtr]::Zero); Start-Sleep -Milliseconds 18 }',
      '}',
      'Write-Output "ok"',
    ];

    const result = await runPowerShell(lines.join('\n'), { timeoutMs: 25_000 });
    if (result.code !== 0) throw new Error(psError(result));
    return `Pulsado ${key}${reps > 1 ? ` ×${reps}` : ''}.`;
  }

  async function waitSeconds({ seconds } = {}) {
    const value = Math.min(Math.max(Number(seconds) || 0, 0.2), 30);
    await new Promise((resolvePromise) => setTimeout(resolvePromise, value * 1000));
    return `Esperado ${value} s.`;
  }

  const handlers = {
    list_files: listFiles,
    read_file: readFile,
    write_file: writeFile,
    append_file: appendFile,
    edit_file: editFile,
    delete_path: deletePath,
    move_path: movePath,
    make_dir: makeDir,
    search_files: searchFiles,
    run_command: runCommand,
    open_path: openPath,
    open_url: openUrl,
    fetch_url: fetchUrl,
    system_info: systemInfo,
    screenshot,
    mouse_move: mouseMove,
    click: clickAt,
    scroll: scrollAt,
    type_text: typeText,
    press_key: pressKey,
    wait: waitSeconds,
    list_windows: listWindows,
    focus_window: focusWindow,
    open_app: openApp,
  };

  // Arte, voz, búsqueda, red, sistema y autoedición (src/capabilities.mjs).
  const capabilities = createCapabilities({
    workdir: root,
    appDir: APP_DIR,
    apiKey,
    baseUrl,
    resolve,
    escapePs,
    runPowerShell,
    PS_HEADER,
    unrestricted,
  });
  Object.assign(handlers, capabilities.handlers);
  Object.assign(handlers, extraHandlers);

  /** Ejecuta una herramienta y devuelve siempre un objeto serializable. */
  async function run(name, args = {}) {
    const handler = handlers[name];
    if (!handler) return { ok: false, error: `Herramienta desconocida: ${name}` };
    try {
      const value = await handler(args ?? {});
      // Las herramientas pueden devolver texto o { output, inline, media }.
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const media = Array.isArray(value.media) ? value.media : [];
        return {
          ok: true,
          output: clip(value.output ?? ''),
          ...(Array.isArray(value.inline) && value.inline.length ? { inline: value.inline } : {}),
          ...(media.length ? { media } : {}),
        };
      }
      return { ok: true, output: clip(value) };
    } catch (error) {
      return { ok: false, error: error?.message ?? String(error) };
    }
  }

  return {
    root,
    resolve,
    relative,
    run,
    declaraciones: TOOL_DECLARATIONS,
    /** Guarda un archivo subido desde la interfaz y devuelve sus datos. */
    async saveUpload({ name, mime, data }) {
      const safeName = sanitizeName(name);
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      const rel = path.posix.join('uploads', `${stamp}-${safeName}`);
      const target = resolve(rel);
      const buffer = Buffer.from(String(data ?? ''), 'base64');
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, buffer);
      return { path: rel, name: safeName, mime: mime || 'application/octet-stream', size: buffer.length };
    },
    /** Metadatos + contenido de un adjunto (texto o binario en base64). */
    async readAttachment(rel) {
      const target = resolve(rel);
      const stats = await fsp.stat(target);
      if (stats.isDirectory()) throw new Error('El adjunto es una carpeta.');
      const name = path.basename(target);
      const lower = name.toLowerCase();
      const textLike = /\.(txt|md|markdown|json|js|mjs|cjs|ts|tsx|jsx|css|html?|xml|yml|yaml|csv|tsv|log|ini|env|py|java|c|h|cpp|hpp|cs|go|rs|rb|php|sh|bat|ps1|sql|toml|srt|vtt)$/i.test(lower);
      if (textLike && stats.size <= 400_000) {
        const text = await fsp.readFile(target, 'utf8').catch(() => null);
        if (text !== null) {
          return { path: relative(target), name, mime: guessMime(lower), size: stats.size, text: clip(normalizeText(text), 30_000) };
        }
      }
      const isImage = /\.(png|jpe?g|webp|gif|heic|heif)$/i.test(lower);
      const isPdf = /\.pdf$/i.test(lower);
      const payload = isImage || isPdf
        ? (await fsp.readFile(target)).toString('base64')
        : null;
      return {
        path: relative(target),
        name,
        mime: guessMime(lower),
        size: stats.size,
        ...(payload ? { inline: payload } : {}),
      };
    },
  };
}

/* ------------------------------------------------------------------ */
/*  Auxiliares                                                         */
/* ------------------------------------------------------------------ */

function formatBytes(bytes) {
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = Number(bytes) || 0;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function sanitizeName(name) {
  const base = path.basename(String(name ?? 'archivo')).replace(/[^\w.\- ()\[\]]+/g, '_').trim();
  return (base || 'archivo').slice(0, 120);
}

function guessMime(name) {
  const ext = path.extname(name).toLowerCase();
  const map = {
    '.txt': 'text/plain', '.md': 'text/markdown', '.json': 'application/json',
    '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
    '.html': 'text/html', '.csv': 'text/csv', '.xml': 'application/xml',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.webp': 'image/webp', '.gif': 'image/gif', '.pdf': 'application/pdf',
  };
  return map[ext] ?? 'application/octet-stream';
}

function safeUrl(value) {
  let parsed;
  try {
    parsed = new URL(String(value ?? '').trim());
  } catch {
    throw new Error('URL no válida.');
  }
  if (!/^https?:$/.test(parsed.protocol)) throw new Error('Solo se permiten URLs http o https.');
  return parsed.href;
}

function openExternal(target) {
  if (process.platform === 'win32') {
    spawn('cmd.exe', ['/c', 'start', '', target], { detached: true, windowsHide: true, stdio: 'ignore' }).unref();
    return;
  }
  const command = process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(command, [target], { detached: true, stdio: 'ignore' }).unref();
}
