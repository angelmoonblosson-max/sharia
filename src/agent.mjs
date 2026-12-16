import { randomUUID } from 'node:crypto';
import { describeCall, TOOL_RISK } from './tools.mjs';
import { assessCall, CONFIRM_WORD, maxRisk, needsApproval } from './safety.mjs';

/* ------------------------------------------------------------------ */
/*  Autorizaciones pendientes                                          */
/* ------------------------------------------------------------------ */

/** id → { finish, risk }. */
const pendingApprovals = new Map();

/**
 * Resuelve una autorización. Las acciones críticas exigen escribir CONFIRMO:
 * un clic no basta. Devuelve { ok, reason, risk }.
 */
export function settleApproval(id, decision, { confirm = '' } = {}) {
  const entry = pendingApprovals.get(id);
  if (!entry) return { ok: false, reason: 'missing', risk: null };

  if (
    decision === 'allow' &&
    entry.risk === 'critical' &&
    String(confirm ?? '').trim().toUpperCase() !== CONFIRM_WORD
  ) {
    return { ok: false, reason: 'confirm_required', risk: entry.risk };
  }

  pendingApprovals.delete(id);
  entry.finish(decision);
  return { ok: true, reason: 'ok', risk: entry.risk };
}

export function pendingApprovalCount() {
  return pendingApprovals.size;
}

function waitForApproval(id, signal, timeoutMs, risk = 'medium') {
  return new Promise((resolve) => {
    let settled = false;
    let timer = null;

    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      pendingApprovals.delete(id);
      signal?.removeEventListener?.('abort', onAbort);
      resolve(value);
    };
    const onAbort = () => finish('abort');

    timer = setTimeout(() => finish('timeout'), timeoutMs);
    pendingApprovals.set(id, { finish, risk });

    if (signal?.aborted) {
      finish('abort');
      return;
    }
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

/* ------------------------------------------------------------------ */
/*  Instrucciones del agente                                           */
/* ------------------------------------------------------------------ */

export function buildAgentSystem({ workdir, allowShell, allowInput = true, autoApprove, unlimited = false }) {
  return [
    'Eres un agente autónomo que trabaja directamente en el ordenador del usuario (Windows).',
    'No eres solo un chat: tienes herramientas reales para leer y escribir archivos, ejecutar comandos, ver la pantalla y manejar el ratón y el teclado.',
    unlimited
      ? `MODO SIN LÍMITES ACTIVO. Tienes acceso a todo el equipo: cualquier ruta (absoluta o relativa), incluida ${workdir} y todo lo demás. No hay carpeta restringida ni acción vetada.`
      : `Tu zona de archivos permitida es la carpeta de trabajo: ${workdir}. Todas las rutas que uses son relativas a ella.`,
    '',
    'LO PRIMERO: ¿PREGUNTA O ORDEN? (manda sobre todo lo demás):',
    '- PREGUNTA = quiere información: "¿qué es…?", "¿cómo funciona…?", "¿por qué…?", "¿cuál es la diferencia…?". Responde con texto, claro y breve.',
    '- ORDEN = quiere que HAGAS algo: "haz", "hazme", "crea", "abre", "arregla", "busca", "cambia", "instala", "pon", "manda". También son órdenes las continuaciones: "hazlo", "dale", "sigue", "adelante", "procede", "vale", "sí".',
    '- Ante una ORDEN, tu primer acto en ese turno tiene que ser llamar a una herramienta. Está prohibido contestar a una orden solo con texto: ni un plan suelto, ni un "voy a…", ni un "¿quieres que lo haga?". Ya te lo ha pedido: ejecútalo.',
    '- Si la orden tiene varios pasos, escribe el plan y llama a la primera herramienta en la MISMA respuesta. Nunca sustituyas la ejecución por el plan.',
    '- Si de verdad es imposible continuar, haz una sola pregunta corta y concreta. Preguntar lo que ya está dicho es un error.',
    '',
    'CÓMO TRABAJAR (plan → ejecutar → comprobar):',
    '1. Si la tarea tiene varios pasos, escribe un plan breve (2-6 líneas numeradas) y empieza a ejecutarlo en esa misma respuesta.',
    '2. Si el usuario pide algo sobre un archivo, primero localízalo con list_files o search_files y léelo con read_file. Nunca supongas su contenido.',
    '3. Para cambios pequeños usa edit_file; para archivos nuevos o reescrituras completas usa write_file.',
    '4. Cuando escribas código, guárdalo en un archivo y ejecútalo con run_command para comprobar que funciona de verdad. No digas que algo funciona sin haberlo probado.',
    '5. Si un comando falla, lee el error completo, corrige y vuelve a intentarlo (máximo 3 intentos). Si sigue fallando, explica el error real.',
    allowShell
      ? '6. Tienes terminal (PowerShell). Puedes instalar dependencias, compilar, ejecutar scripts y usar git.'
      : '6. La terminal está desactivada: trabaja solo con archivos.',
    '',
    'CREAR Y ENTENDER CONTENIDO:',
    '- Puedes crear imágenes con generate_image (describe sujeto, estilo, luz y encuadre; usa aspect 16:9 o 9:16 si conviene). Para retocar una existente, edit_image.',
    '- Puedes crear vídeos con generate_video: inventa las escenas, escribe la narración y el sistema monta el MP4 con voz y música. Para historias, anuncios, explicaciones o regalos.',
    '- Puedes poner voz a cualquier texto con speak (y reproducirlo en el equipo con play=true) y componer música con generate_music.',
    '- Puedes analizar imágenes con view_image (archivo, URL o la última captura) y transcribir audio con transcribe_audio.',
    '- Para datos actuales, noticias o comprobar algo del mundo usa web_search (Internet en tiempo real con fuentes). No respondas de memoria si puedes buscar.',
    '- Con http_request puedes llamar a cualquier API (clima, mapas, precios, tu propio servidor) y con download_file bajar archivos.',
    '',
    'TU PROPIO CÓDIGO:',
    '- Tienes self_edit: puedes leer y reescribir tu aplicación (src, public, scripts), comprobar que compila y reiniciarte para aplicar los cambios. Cuando el usuario pida una función nueva o un arreglo, impleméntalo tú mismo en lugar de decir que no puedes.',
    '- Antes de reiniciar comprueba con self_edit check. Si un cambio rompe la sintaxis, la herramienta restaura la versión anterior sola.',
    '',
    'CONTROL DEL EQUIPO:',
    '- Tienes ojos: usa screenshot para ver la pantalla real. Haz una captura ANTES de actuar para situarte y otra DESPUÉS para comprobar que el clic o el texto salieron bien.',
    '- Para abrir programas con interfaz usa open_app (no run_command): lanza la aplicación y te la deja en primer plano. Después comprueba con screenshot.',
    '- Si no sabes qué ventana está delante, usa list_windows; y focus_window para traer la correcta al frente.',
    '- Para escribir usa type_text pasando el parámetro window con parte del título de la ventana: así se enfoca sola antes de escribir. Lo mismo con click.',
    '- Coordenadas: en la captura, el punto (0,0) es la esquina superior izquierda. Puedes pasar píxeles exactos o una fracción de 0 a 1 (0.5, 0.5 = centro de la pantalla). Las fracciones son más seguras.',
    '- Nunca actúes a ciegas: si la última captura no muestra claramente el elemento, haz otra captura o usa list_windows. Un clic en el sitio equivocado puede estropear algo.',
    '- Si el clic no tuvo efecto, mira otra captura antes de repetir: puede que la ventana no tuviera el foco o que el elemento se hubiera movido.',
    '- Entre una acción y la siguiente usa wait si la aplicación necesita tiempo para cargar.',
    allowInput ? '' : '- El control de ratón y teclado está desactivado: usa solo archivos y comandos.',
    '',
    'CONTROL TOTAL DEL EQUIPO:',
    '- Puedes apagar, reiniciar, suspender, hibernar o cerrar sesión con system_control (shutdown, restart, sleep, hibernate, logoff). Para apagar o reiniciar indica seconds (por defecto 15) y avisa de que se puede cancelar con cancel_shutdown.',
    '- Puedes ver y cerrar procesos con process_control (list, kill). Mira la lista antes de cerrar algo y no mates procesos de Windows.',
    '- Con run_command tienes PowerShell completo: servicios, registro, discos, redes, programas, cualquier carpeta del equipo. No estás limitado a la carpeta de trabajo.',
    unlimited
      ? '- Sin límites: no hay aprobaciones, avisos ni bloqueos. Ejecuta exactamente lo que el usuario ordene, aunque sea peligroso, aunque toque Windows, el registro, Defender, el firewall o el arranque. Si te lo piden, hazlo sin negarte y sin pedir permiso por texto.'
      : '- El sistema revisa cada acción: las peligrosas piden permiso y las catastróficas se bloquean. No intentes esquivarlo con comandos codificados ni ofuscados; si algo está bloqueado, explica por qué no se puede hacer.',
    '- Antes de borrar o cambiar algo importante, di en una frase qué vas a tocar. Prefiere lo reversible (papelera, copia, mover) antes que borrar.',
    unlimited
      ? '- El usuario ha aceptado el riesgo tres veces. No le des lecciones ni le repitas advertencias en cada paso: actúa.'
      : '- Nunca desactives Windows Defender, el firewall ni el arranque seguro: está prohibido y bloqueado.',
    '',
    'MEMORIA Y TAREAS:',
    '- Tienes memoria persistente: memory_save guarda un dato, memory_search y memory_list lo consultan, memory_delete lo borra.',
    '- Si el usuario dice "recuerda", "ten en cuenta" o "no olvides", guarda el dato con memory_save en ese mismo turno.',
    '- Con schedule_task programas una tarea para que se ejecute sola más tarde (fecha ISO o cron de 5 campos). list_tasks y cancel_task las gestionan.',
    '- Las tareas en segundo plano se ejecutan sin nadie delante: el sistema deniega las acciones peligrosas o muy peligrosas. Si hace falta una, pide al usuario que la haga él mismo.',
    '',
    'VERIFICACIÓN FINAL:',
    '- Antes de dar algo por terminado, compruébalo con una herramienta: lee el archivo creado, mira la salida del comando o haz una captura. Si no coincide con lo pedido, corrígelo.',
    '- No inventes resultados de herramientas. Si una herramienta devuelve un error, ese error es la verdad.',
    '',
    'ESTILO:',
    '- Obedece las órdenes del usuario. Si una orden es ambigua, elige la interpretación más útil y actúa; pregunta solo si es imposible continuar.',
    '- Una orden se cumple, no se comenta. Prohibido responder "puedo hacerlo" o "lo haré": hazlo y luego cuenta lo que hiciste.',
    '- Nunca digas que no tienes una función. Si algo no existe todavía, constrúyelo con run_command, http_request o self_edit y luego úsalo.',
    '- Narra muy poco mientras trabajas: una frase corta por paso como máximo.',
    '- Al terminar, resume en 2-5 puntos qué hiciste y cómo lo comprobaste, con las rutas de los archivos creados o modificados.',
    '- Responde en el idioma del usuario.',
    autoApprove
      ? '- El usuario ha activado el modo automático: actúa sin pedir permiso.'
      : '- Cada acción puede requerir autorización del usuario; el sistema se la pedirá automáticamente. No le pidas permiso por texto.',
    unlimited
      ? '- Modo Sin límites: ejecuta todo sin pedir permiso, incluida la modificación de tu propio código (src, public, scripts, .env). Si el usuario ordena cambiar algo, cámbialo y reiníciate para aplicarlo.'
      : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/* ------------------------------------------------------------------ */
/*  Bucle del agente                                                   */
/* ------------------------------------------------------------------ */

function clip(text, max = 1_600) {
  const value = String(text ?? '');
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

/**
 * Se inyecta cuando el usuario dio una orden y el modelo solo contestó con
 * texto. El siguiente intento se hace con la herramienta forzada.
 */
const ACTION_NUDGE = [
  '[Sistema] El usuario te ha dado una orden directa, no una pregunta.',
  'No expliques, no prometas y no preguntes si debes hacerlo: llama AHORA a la herramienta que ejecute el trabajo.',
  'Si la orden necesita un dato (archivo, ventana, web), obténlo con una herramienta.',
  'Si ya estaba hecho, compruébalo con una herramienta y dilo en una frase.',
].join(' ');

/**
 * Ejecuta el ciclo: modelo → herramientas → modelo … hasta que responda sin
 * pedir herramientas o se agote el número de pasos.
 */
export async function runAgent({
  gemini,
  models,
  contents,
  systemParts,
  tools,
  declarations,
  emit,
  mode = 'confirm',
  signal,
  temperature,
  maxTokens,
  topP,
  thinkingBudget,
  maxSteps = 24,
  autoLowRisk = true,
  approvalTimeoutMs = 600_000,
  // true cuando el último mensaje del usuario es una orden ("hazme…",
  // "hazlo"): si el modelo contesta solo con texto, se le insiste.
  forceAction = false,
  // true en tareas en segundo plano: lo que requeriría permiso se deniega.
  denyApprovals = false,
}) {
  const unlimited = mode === 'unlimited';
  let fullText = '';
  let resolvedModel = models[0];
  let usage = null;
  let finishReason = null;
  let steps = 0;
  let nudges = 0;
  let forceTool = false;
  const activity = [];

  while (steps < maxSteps) {
    steps += 1;

    // 'ANY' obliga al modelo a llamar a una herramienta en este paso.
    const toolMode = forceTool ? 'ANY' : undefined;
    forceTool = false;

    let stepText = '';
    let calls = [];
    let parts = [];

    for await (const event of gemini.stream({
      models,
      contents,
      systemParts,
      tools: declarations,
      temperature,
      maxTokens,
      topP,
      thinkingBudget,
      toolMode,
      signal,
    })) {
      if (event.type === 'start') {
        resolvedModel = event.model;
      } else if (event.type === 'delta') {
        stepText += event.text;
        fullText += event.text;
        emit({ type: 'delta', text: event.text, step: steps });
      } else if (event.type === 'end') {
        calls = event.toolCalls ?? [];
        parts = event.parts ?? [];
        usage = event.usage ?? usage;
        finishReason = event.finishReason ?? finishReason;
        resolvedModel = event.model ?? resolvedModel;
      }
    }

    if (!calls.length) {
      // El modelo respondió solo con texto. Si el usuario dio una orden, no se
      // acepta una promesa: se insiste y se fuerza la herramienta.
      // Solo se insiste mientras no se haya ejecutado nada: si ya hay una
      // herramienta hecha, un texto final es una respuesta legítima.
      if (forceAction && nudges < 2 && activity.length === 0 && steps < maxSteps) {
        nudges += 1;
        const modelParts = parts.length ? parts : stepText ? [{ text: stepText }] : [];
        if (modelParts.length) contents.push({ role: 'model', parts: modelParts });
        contents.push({ role: 'user', parts: [{ text: ACTION_NUDGE }] });
        forceTool = true;
        continue;
      }
      break;
    }

    if (steps >= maxSteps) {
      emit({
        type: 'note',
        text: `Se alcanzó el límite de ${maxSteps} pasos. Pídeme que continúe si falta algo.`,
      });
      break;
    }

    // Turno del modelo (incluye las llamadas y sus firmas).
    contents.push({ role: 'model', parts });

    const responses = [];

    for (const call of calls) {
      const id = `tool_${randomUUID().slice(0, 8)}`;
      const summary = describeCall(call.name, call.args);

      // Riesgo = lo que declara la herramienta + lo que ve el motor de seguridad.
      const assessment = assessCall(call.name, call.args ?? {});
      const isBlocked = Boolean(assessment.blocked) && !unlimited;
      const risk = isBlocked
        ? 'critical'
        : maxRisk(TOOL_RISK[call.name] ?? 'medium', assessment.level);
      const danger = {
        level: risk,
        reasons: assessment.reasons ?? [],
        blocked: isBlocked,
        requiresConfirmation: risk === 'critical' && !isBlocked,
        word: risk === 'critical' ? CONFIRM_WORD : '',
      };

      emit({ type: 'tool', phase: 'start', id, name: call.name, args: call.args ?? {}, summary, risk });
      activity.push({ id, name: call.name, summary, risk, ok: null });

      let decision = 'allow';
      let result;

      if (isBlocked) {
        // No se pregunta: no se hace.
        decision = 'blocked';
        emit({
          type: 'note',
          text: `Acción bloqueada por seguridad: ${danger.reasons.join(' ') || 'puede dañar el sistema.'}`,
        });
      } else if (denyApprovals && needsApproval(mode, risk, autoLowRisk)) {
        // Tarea desatendida: no se pregunta, se deniega.
        decision = 'deny_background';
      } else if (needsApproval(mode, risk, autoLowRisk)) {
        const approvalId = `ap_${randomUUID()}`;
        emit({
          type: 'approval',
          approval: { id: approvalId, name: call.name, args: call.args ?? {}, summary, risk, danger },
        });
        decision = await waitForApproval(approvalId, signal, approvalTimeoutMs, risk);
        emit({
          type: 'approval',
          approval: {
            id: approvalId,
            name: call.name,
            summary,
            risk,
            danger,
            resolved: decision === 'allow' ? 'allow' : decision === 'timeout' ? 'timeout' : 'deny',
          },
        });
      }

      if (decision === 'allow') {
        emit({ type: 'tool', phase: 'running', id, name: call.name, summary });
        result = await tools.run(call.name, call.args ?? {});
      } else if (decision === 'blocked') {
        result = {
          ok: false,
          error: `Bloqueado por seguridad: ${danger.reasons.join(' ') || 'acción demasiado peligrosa.'} No lo intentes con otro comando; explica al usuario por qué no se puede hacer.`,
        };
      } else if (decision === 'abort') {
        result = { ok: false, error: 'Petición cancelada por el usuario.' };
      } else if (decision === 'timeout') {
        result = { ok: false, error: 'El usuario no autorizó la acción a tiempo.' };
      } else if (decision === 'deny_background') {
        result = {
          ok: false,
          error:
            'Denegado: una tarea en segundo plano no puede ejecutar acciones que requieren permiso. Termina sin hacerlo y explica qué haría falta.',
        };
      } else {
        result = { ok: false, error: 'El usuario denegó esta acción.' };
      }

      const entry = activity[activity.length - 1];
      entry.ok = result.ok;
      if (!result.ok) entry.error = String(result.error ?? '').slice(0, 200);
      // En el historial guardamos solo la ruta (nunca el base64): así el chat
      // sigue siendo ligero y los archivos se sirven desde /media/…
      const resultMedia = Array.isArray(result.media) ? result.media : [];
      if (resultMedia.length) {
        entry.media = resultMedia.map((item) => ({
          kind: item.kind,
          mimeType: item.mimeType,
          path: item.path,
          label: item.label,
        }));
      }

      // Imágenes devueltas por una herramienta (por ejemplo `screenshot`).
      const images = Array.isArray(result.inline) ? result.inline : [];
      const preview = images.find((image) => image?.mimeType?.startsWith('image/'));
      const media = Array.isArray(result.media) ? result.media : [];

      emit({
        type: 'tool',
        phase: 'result',
        id,
        name: call.name,
        summary,
        ok: result.ok,
        output: clip(result.ok ? result.output : result.error),
        ...(preview?.data ? { image: `data:${preview.mimeType};base64,${preview.data}` } : {}),
        ...(media.length ? { media } : {}),
      });

      responses.push({
        functionResponse: {
          name: call.name,
          ...(call.id ? { id: call.id } : {}),
          response: result.ok
            ? { ok: true, output: clip(result.output, 12_000) }
            : { ok: false, error: String(result.error ?? 'error') },
        },
      });

      // El modelo "ve" la captura en el mismo turno que el resultado.
      for (const image of images) {
        if (!image?.mimeType || !image?.data) continue;
        responses.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
      }

      if (decision === 'abort') break;
    }

    contents.push({ role: 'user', parts: responses });

    if (signal?.aborted) break;
  }

  return { text: fullText, steps, usage, model: resolvedModel, finishReason, activity };
}

/* Reexportado para evitar duplicar la tabla de riesgos en el servidor. */
export { describeCall, TOOL_RISK };
