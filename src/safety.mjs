/**
 * Motor de riesgo: decide cuánto puede doler una acción antes de ejecutarla.
 *
 * Niveles:
 *   low      → inocua (leer, listar, ver la pantalla)
 *   medium   → cambio normal (escribir en la carpeta de trabajo, clics)
 *   high     → peligrosa (borrar fuera de la carpeta, apagar, matar procesos)
 *   critical → muy peligrosa (tocar Windows, el registro, cuentas o el arranque)
 *
 * `blocked` es otra cosa: acciones que dejarían el equipo inservible o que
 * desactivan su seguridad. Esas no se preguntan, se rechazan… salvo en el modo
 * Sin límites, que las ejecuta igual porque el usuario lo confirmó tres veces.
 */

export const RISK_ORDER = { low: 0, medium: 1, high: 2, critical: 3 };
export const CONFIRM_WORD = 'CONFIRMO';

export function maxRisk(a, b) {
  const left = RISK_ORDER[a] ?? RISK_ORDER.medium;
  const right = RISK_ORDER[b] ?? RISK_ORDER.medium;
  return right > left ? b : a;
}

/**
 * ¿Hace falta parar y pedir permiso?
 * En automático solo se pregunta por lo peligroso; lo normal fluye.
 */
export function needsApproval(mode, level, autoLowRisk = true) {
  // Sin límites: no se pregunta nada, ni siquiera lo crítico. Se activa a mano
  // tras tres confirmaciones y solo dura la sesión abierta.
  if (mode === 'unlimited') return false;
  if (level === 'critical') return true;
  if (mode === 'auto') return level === 'high';
  if (autoLowRisk) return level !== 'low';
  return true;
}

/* ------------------------------------------------------------------ */
/*  Listas                                                             */
/* ------------------------------------------------------------------ */

/** Sistema, arranque o seguridad: no se ejecuta ni con confirmación. */
const BLOCKED = [
  { re: /\bformat\s+[a-z]:/i, why: 'formatear una unidad borra todo su contenido' },
  { re: /\bdiskpart\b|\bclear-disk\b|\binitialize-disk\b|\bformat-volume\b/i, why: 'reparticionar o formatear discos' },
  { re: /\bbcdedit\b|\breagentc\b[^\n]*\/disable/i, why: 'modificar la configuración de arranque' },
  { re: /\bvssadmin\s+delete\b|\bwbadmin\s+delete\b/i, why: 'borrar copias de seguridad del sistema' },
  { re: /\bcipher\s+\/w\b/i, why: 'sobrescribir datos de forma irreversible' },
  { re: /\b(rm|remove-item)\b[^\n]*(--no-preserve-root|\s[a-z]:[\\/]\s*$)/i, why: 'borrar la raíz de una unidad' },
  { re: /\bdel\s+[^|;&\n]*[a-z]:[\\/]\*/i, why: 'borrar todo el contenido de una unidad' },
  { re: /\bphysicaldrive\b/i, why: 'escribir directamente sobre el disco físico' },
  { re: /\bset-mppreference\b[^\n]*disable/i, why: 'desactivar Windows Defender' },
  { re: /\bnetsh\s+(advfirewall|firewall)\b[^\n]*\b(off|disable)\b/i, why: 'desactivar el firewall' },
  { re: /\bset-service\b[^\n]*\b(defender|windefend|mpssvc)\b[^\n]*\b(disabled|stop)/i, why: 'detener la protección de Windows' },
];

/** Muy peligroso: se puede hacer, pero con confirmación escrita. */
const SYSTEM_PATH = String.raw`(c:[\\/]+windows|%systemroot%|%windir%|\$env:systemroot|\$env:windir|c:[\\/]+program files( \(x86\))?|c:[\\/]+programdata|c:[\\/]+users[\\/]*(public|default|all users)|c:[\\/]+users(?![\\/]+\S)|\$env:userprofile(?![\\/]+\S))`;
const DESTRUCTIVE = String.raw`(remove-item|del|erase|rmdir|rd|rm|move-item|move|delete\s*\()`;

const CRITICAL = [
  {
    re: new RegExp(`(?=[^\\n]*\\b${DESTRUCTIVE})(?=[^\\n]*${SYSTEM_PATH})`, 'i'),
    why: 'borra o mueve archivos del sistema o de todos los usuarios',
  },
  {
    re: /\b(remove-item|del|erase|rmdir|rd)\b[^\n]*\b(c:\\|%systemdrive%\\?|\$env:systemdrive\\)\s*(-|$)/i,
    why: 'afecta a la raíz del disco del sistema',
  },
  { re: /\breg\s+delete\s+(hklm|hkcr|hku|hkcu)/i, why: 'borra claves del registro de Windows' },
  { re: /\bremove-item\b[^\n]*\b(hklm|hkcu|hkcr|hku):/i, why: 'borra claves del registro de Windows' },
  {
    re: /(?=[^\n]*\b(csrss|wininit|winlogon|lsass|services|smss|sihost|fontdrvhost)\b)(?=[^\n]*\b(taskkill|stop-process|kill|wmic|terminate)\b)/i,
    why: 'mata procesos vitales: el equipo se reiniciaría o quedaría bloqueado',
  },
  { re: /\b(takeown|icacls)\b[^\n]*\b(c:[\\/]+windows|c:[\\/]+program files)/i, why: 'cambia los permisos de carpetas del sistema' },
  { re: /\bnet\s+(user|localgroup)\b[^\n]*\/(add|delete)\b/i, why: 'crea o elimina cuentas de usuario' },
  { re: /\b(remove-item|del)\b[^\n]*\bappdata[\\/]+(local|roaming)\b[^\n]*-recurse/i, why: 'borra datos de aplicaciones del usuario' },
  { re: /-encodedcommand\b/i, why: 'el comando va codificado y no se puede revisar' },
];

/** Peligroso: aviso claro y un clic. */
const HIGH = [
  { re: /\b(shutdown|restart-computer|stop-computer)\b/i, why: 'apaga o reinicia el equipo y cierra todos los programas' },
  { re: /\b(taskkill|stop-process|kill)\b/i, why: 'cierra procesos que pueden tener trabajo sin guardar' },
  { re: /\b(remove-item|del|erase|rmdir|rd|rm)\b/i, why: 'borra archivos o carpetas' },
  { re: /\b(move-item|move|rename-item)\b/i, why: 'mueve o renombra archivos' },
  { re: /\b(sc|set-service|stop-service|start-service|new-service)\b/i, why: 'cambia servicios de Windows' },
  { re: /\breg\s+(add|delete|import)\b/i, why: 'modifica el registro de Windows' },
  { re: /\b(schtasks|register-scheduledtask)\b/i, why: 'programa tareas que se ejecutan solas' },
  { re: /\b(winget|choco|scoop)\b[^\n]*\b(uninstall|remove)\b|\buninstall\b/i, why: 'desinstala programas' },
  { re: /\bset-executionpolicy\b/i, why: 'cambia la política de scripts del sistema' },
  { re: /\bchkdsk\b[^\n]*\/f/i, why: 'repara el disco y puede tardar mucho' },
];

/* ------------------------------------------------------------------ */
/*  Evaluación                                                         */
/* ------------------------------------------------------------------ */

function assessCommand(command) {
  const text = String(command ?? '');
  if (!text.trim()) return { level: 'medium', reasons: [] };

  for (const rule of BLOCKED) {
    if (rule.re.test(text)) {
      return {
        level: 'critical',
        blocked: true,
        reasons: [`Bloqueado: ${rule.why}. SharIA no ejecuta acciones que puedan dejar el equipo inservible.`],
      };
    }
  }

  const critical = CRITICAL.filter((rule) => rule.re.test(text));
  if (critical.length) {
    return { level: 'critical', reasons: critical.map((rule) => rule.why) };
  }

  const high = HIGH.filter((rule) => rule.re.test(text));
  if (high.length) {
    return { level: 'high', reasons: [...new Set(high.map((rule) => rule.why))] };
  }

  return { level: 'medium', reasons: [] };
}

const SYSTEM_PROCESSES = /^(csrss|wininit|winlogon|lsass|services|smss|system|sihost|fontdrvhost)$/i;

/**
 * Evalúa una llamada a herramienta.
 * @returns {{ level: 'low'|'medium'|'high'|'critical', reasons: string[], blocked: boolean }}
 */
export function assessCall(name, args = {}) {
  switch (name) {
    case 'run_command':
      return { blocked: false, ...assessCommand(args.command) };

    case 'delete_path': {
      const target = String(args.path ?? '');
      const system = /^(c:[\\/]+windows|c:[\\/]+program files|c:[\\/]+programdata|%systemroot%|%windir%|\/etc|\/usr|\/bin|\/var)/i.test(target.trim());
      return {
        level: system ? 'critical' : 'medium',
        blocked: false,
        reasons: system ? ['borra archivos del sistema operativo'] : [],
      };
    }

    case 'move_path': {
      const from = String(args.from ?? '');
      const system = /^(c:[\\/]+windows|c:[\\/]+program files|c:[\\/]+programdata|%systemroot%|%windir%)/i.test(from.trim());
      return {
        level: system ? 'critical' : 'medium',
        blocked: false,
        reasons: system ? ['mueve archivos del sistema operativo'] : [],
      };
    }

    case 'system_control': {
      const action = String(args.action ?? '').toLowerCase();
      if (action === 'shutdown') {
        return { level: 'high', blocked: false, reasons: ['apaga el equipo y cierra todos los programas'] };
      }
      if (action === 'restart') {
        return { level: 'high', blocked: false, reasons: ['reinicia el equipo y cierra todos los programas'] };
      }
      if (action === 'hibernate' || action === 'logoff') {
        return { level: 'high', blocked: false, reasons: ['cierra la sesión y todo lo que tengas abierto'] };
      }
      if (action === 'sleep') {
        return { level: 'medium', blocked: false, reasons: [] };
      }
      return { level: 'low', blocked: false, reasons: [] };
    }

    case 'process_control': {
      const action = String(args.action ?? 'list').toLowerCase();
      if (action !== 'kill') return { level: 'low', blocked: false, reasons: [] };
      const target = String(args.name ?? args.pid ?? '');
      if (SYSTEM_PROCESSES.test(target)) {
        return {
          level: 'critical',
          blocked: false,
          reasons: ['es un proceso vital de Windows: matarlo puede bloquear o reiniciar el equipo'],
        };
      }
      return {
        level: 'high',
        blocked: false,
        reasons: ['cierra un proceso y puede perder trabajo sin guardar'],
      };
    }

    case 'self_edit':
      return {
        level: 'high',
        blocked: false,
        reasons: ['modifica el código de SharIA; un error puede dejarla sin arrancar'],
      };

    case 'open_app': {
      const target = String(args.command ?? '');
      if (/\b(powershell|pwsh|cmd|wscript|cscript|mshta)\b/i.test(target)) {
        return { level: 'high', blocked: false, reasons: ['abre una consola que puede ejecutar cualquier cosa'] };
      }
      return { level: 'medium', blocked: false, reasons: [] };
    }

    default:
      return { level: 'medium', blocked: false, reasons: [] };
  }
}

/** Texto corto para la cabecera de la tarjeta de permiso. */
export function riskTitle(level) {
  return {
    critical: 'MUY PELIGROSO',
    high: 'peligroso',
    medium: 'cambio',
    low: 'lectura',
  }[level] ?? 'cambio';
}
