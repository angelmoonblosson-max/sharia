/**
 * Clasificación de intención: distingue una pregunta de una orden.
 *
 * Se usa para dos cosas:
 *  1. Enrutar: una orden nunca debe caer en el modo rápido (que no tiene
 *     herramientas) ni en el agente reducido de solo lectura.
 *  2. Forzar: si el usuario ya ha dicho "hazlo", el agente no puede volver a
 *     contestar con texto y quedarse esperando.
 */

export function normalizeForMatch(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Verbos que, por sí solos, exigen tocar el equipo o producir algo real.
 * Están en imperativo (o infinitivo) para no confundirlos con preguntas del
 * tipo "¿cómo creo un archivo?".
 */
const HARD_VERB =
  /\b(abre|abreme|abrir|cierra|cierrame|cerrar|crea|creame|crear|genera|generame|generar|borra|borrame|borrar|elimina|eliminame|eliminar|mueve|mover|copia|copiar|renombra|renombrar|guarda|guardar|exporta|exportar|importa|importar|instala|instalar|desinstala|desinstalar|ejecuta|ejecutalo|ejecutar|lanza|lanzar|inicia|iniciar|descarga|descargar|sube|subir|envia|enviar|reproduce|reproducir|pausa|silencia|captura|capturar|pulsa|pulsar|arrastra|arrastrar|bloquea|bloquear|apaga|apagar|reinicia|reiniciar|programa|programar|edita|editar|modifica|modificar|organiza|organizar|ordena|ordenar|busca|buscame|buscar|investiga|investigar|actualiza|actualizar|configura|configurar|conecta|conectar|desconecta|desconectar|mide|medir|monitoriza|monitorizar|vigila|vigilar|arregla|arreglar|corrige|corregir|soluciona|solucionar|implementa|implementar|anade|anadir|agrega|agregar|construye|construir|monta|montar|prepara|preparar|revisa|revisar|comprueba|comprobar|verifica|verificar|testea|optimiza|optimizar|mejora|mejorar)\b/;

/** Verbos que pueden ser una orden pero no siempre necesitan herramientas. */
const SOFT_VERB =
  /\b(haz|hazme|haznos|hacer|dame|damelo|dime|dimelo|muestra|muestrame|ensename|escribe|escribeme|redacta|redactame|traduce|calcula|analiza|compara|resume|disena|disename|arma)\b/;

/** "haz una captura", "hazme un vídeo": la orden implica un archivo o el equipo. */
const HARD_PHRASE =
  /\b(haz|hazme|haznos)\s+(?:el|la|los|las|un|una|unos|unas)?\s*(clic|captura|foto|imagen|video|pdf|archivo|fichero|carpeta|directorio|documento|pagina|web|sitio|html|app|aplicacion|programa|script|codigo|proyecto|csv|excel|word|powerpoint|informe|presentacion|zip|instalador|apk|exe)\b/;

/** Objetos que delatan una orden de producción aunque el verbo sea suave. */
const PRODUCT =
  /\b(archivo|fichero|carpeta|directorio|documento|pdf|word|excel|powerpoint|diapositivas|presentacion|informe|memoria|pagina|web|sitio|html|css|javascript|script|codigo|programa|aplicacion|app|proyecto|imagen|foto|video|cancion|musica|audio|csv|json|xml|zip|backup|copia de seguridad|instalador|apk|exe|tabla|hoja de calculo)\b/;

/** Fórmulas de cortesía que también expresan una orden. */
const POLITE =
  /\b(quiero que|necesito que|me gustaria que|me gustaria|puedes|podrias|me ayudas a|ayudame a|haz el favor|seria posible|te pido que|encargate de)\b/;

/** Continuaciones explícitas: el usuario ya lo pidió y ahora exige ejecución. */
const CONTINUATION =
  /^(hazlo( ya| ahora| de una vez| porfa| por favor)?|dale( ya| dale)?|adelante|procede|ejecuta(lo)?|sigue( adelante)?|continua|termina(lo)?|acaba(lo)?|haz el resto|el resto|pues hazlo|si hazlo|vale hazlo|ok hazlo|ahora hazlo|venga hazlo|hazlo tu)$/;

/** Continuaciones dentro de una frase corta ("dale, hazlo ya"). */
const CONTINUATION_WORDS =
  /\b(hazlo|hazlo ya|hazlo ahora|dale|adelante|procede|ejecutalo|sigue|continua|termina|acaba|el resto)\b/;

/** Confirmaciones sueltas ("vale", "sí"): se enrutan al agente, sin forzar. */
const CONFIRM =
  /^(si|si claro|vale|ok|okay|de acuerdo|venga|perfecto|bien|genial|claro|claro que si|eso es|exacto|correcto)$/;

const QUESTION_START =
  /^(que|quien|quienes|como|cuando|donde|adonde|por que|porque|para que|cual|cuales|cuanto|cuanta|cuantos|cuantas|hay|existe|existen|sabes|crees|opinas|me recomiendas|es posible|se puede)\b/;

/**
 * @returns {{ clean: string, kind: 'empty'|'continuation'|'action'|'question'|'chat',
 *             action: boolean, continuation: boolean, hard: boolean }}
 * `action`  → necesita el agente completo (herramientas).
 * `hard`    → además hay que forzar una llamada a herramienta si el modelo
 *             intenta contestar solo con texto.
 */
export function classifyRequest(text) {
  const raw = String(text ?? '');
  const clean = normalizeForMatch(raw)
    .replace(/[¿?¡!.,;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!clean) {
    return { clean: '', kind: 'empty', action: false, continuation: false, hard: false };
  }

  const continuation =
    CONTINUATION.test(clean) || (clean.length <= 80 && CONTINUATION_WORDS.test(clean));
  const confirmation = !continuation && CONFIRM.test(clean);
  const hardVerb = HARD_VERB.test(clean) || HARD_PHRASE.test(clean);
  const softVerb = SOFT_VERB.test(clean);
  const polite = POLITE.test(clean);
  const product = PRODUCT.test(clean);

  const action = continuation || confirmation || hardVerb || softVerb || polite;
  const hard = continuation || hardVerb || (product && (softVerb || polite));

  const question =
    !action && (raw.includes('?') || raw.includes('¿') || QUESTION_START.test(clean));

  const kind = continuation || confirmation
    ? 'continuation'
    : action
      ? 'action'
      : question
        ? 'question'
        : 'chat';

  return { clean, kind, action, continuation, hard };
}

const DATA_WORDS =
  /\b(mi pc|mi equipo|mi ordenador|mi computadora|mi portatil|uso de cpu|procesos|disco|espacio libre|mi red|mi ip|pantalla|ventana|ventanas|archivo|archivos|carpeta|carpetas|fichero|clima|noticias|precio|partido|marcador|resultado|volumen|musica|cancion|canciones|video|videos|imagen|imagenes|foto|fotos|voz|audio)\b/;

const CONCEPTUAL_START =
  /^(que es|que significa|como funciona|explicame|dime|cuentame|diferencia entre|para que sirve|quien eres|que puedes hacer|como se dice|traduce|corrige|resume|resumen|dame ideas|escribe un poema|escribeme|recomiendame|aconsejame)/;

/**
 * ¿Es una conversación simple? En ese caso no hace falta cargar las 37
 * herramientas ni el prompt largo del agente: respondemos con el modelo ligero.
 */
export function isSimplePrompt(text) {
  const clean = normalizeForMatch(text);
  if (!clean) return false;
  if (classifyRequest(text).action) return false;
  if (clean.includes('```') || DATA_WORDS.test(clean)) return false;
  if (CONCEPTUAL_START.test(clean)) return clean.length <= 8_000;
  return clean.length <= 600;
}

/**
 * ¿Pide datos del equipo? Entonces conviene el agente reducido: responde con
 * herramientas de solo lectura sin cargar las 37 declaraciones ni el prompt largo.
 */
export function isDataQuery(text) {
  const clean = normalizeForMatch(text);
  if (!clean || clean.length > 500) return false;
  if (clean.includes('```')) return false;
  if (classifyRequest(text).action) return false;
  if (DATA_WORDS.test(clean)) return true;
  // Mencionar un archivo concreto (package.json, notas.md…) también es consulta.
  return /\.(json|txt|md|js|mjs|cjs|ts|tsx|py|html|css|csv|log|xml|yml|yaml|ini|bat|ps1|vbs)\b/.test(clean);
}
