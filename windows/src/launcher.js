'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, execFile } = require('child_process');
const { tokenizeArgs, formatCommandLine, nowIso, fileExists, dirExists } = require('./util');
const { resolveExeInFolder } = require('./detect');

const LOG_ROTATE_BYTES = 5 << 20;

function quoteForCmd(arg) {
  const s = String(arg);
  if (s === '') return '""';
  if (/[\s"&|<>^()]/.test(s)) {
    // En cmd.exe los % se expanden incluso dentro de comillas: se parte la
    // cadena en comillas y se escapa cada % como "^%" para que llegue literal.
    const escaped = s.replace(/"/g, '""').replace(/%/g, '"^%"');
    return `"${escaped}"`;
  }
  return s.replace(/%/g, '^%');
}

function expandPlaceholders(text, mapping) {
  let out = String(text == null ? '' : text);
  for (const [token, value] of Object.entries(mapping)) {
    out = out.split(token).join(value == null ? '' : String(value));
  }
  return out;
}

/**
 * Construye la orden de lanzamiento sin ejecutar nada.
 * @param {object} options
 * @param {object} options.port     port de la configuración
 * @param {object} options.game     { exe, extraArgs, env }
 * @param {object} options.settings { console }
 * @param {object} options.ctx      { portsDir }
 * @param {string} [options.exePath] ejecutable ya resuelto (opcional)
 * @param {string} [options.runId]
 */
function buildLaunchSpec({ port, game, settings, ctx, exePath, runId, omitEnv, hardware }) {
  const errors = [];
  const warnings = [];
  const consoleId = (settings && settings.console) || 'series-s';
  const gameExe = (game && game.exe) || '';
  const gameExists = fileExists(gameExe);
  const gameDir = gameExe ? path.dirname(gameExe) : '';
  const gameRoot = gameDir && path.basename(gameDir).toLowerCase() === 'game' ? path.dirname(gameDir) : gameDir;
  const portDir = (port && port.folder) || '';

  let resolved = null;
  if (exePath && fileExists(exePath)) {
    resolved = { full: exePath, rel: port && port.exe ? port.exe : exePath };
  } else if (port) {
    resolved = resolveExeInFolder(portDir, port);
  }

  if (!port) errors.push('No hay ningún port seleccionado.');
  if (!resolved) {
    errors.push(
      port && port.name
        ? `No se encontró el ejecutable de ${port.name}. Abre «Editar» y revisa la carpeta y el ejecutable del port.`
        : 'No se encontró el ejecutable del port.'
    );
  }
  if (!gameExists && !(port && port.ownGui)) {
    errors.push('No se encontró el ejecutable del juego. Configura la carpeta del juego en Ajustes.');
  }

  const mapping = {
    '{gameExe}': gameExe,
    '{gameDir}': gameDir,
    '{gameRoot}': gameRoot,
    '{portDir}': portDir,
    '{portsDir}': (ctx && ctx.portsDir) || '',
    '{console}': consoleId,
  };

  const exe = resolved ? expandPlaceholders(resolved.full, mapping) : (port && port.exe) || '';
  const argsTemplate = (port && port.args) || '';
  const args = [];
  for (const rawToken of tokenizeArgs(argsTemplate)) {
    const token = expandPlaceholders(rawToken, mapping);
    if (token === '') continue;
    args.push(token);
  }

  const consoleMode = (port && port.consoleMode) || 'none';
  const hasConsoleToken = [argsTemplate, port && port.presetArgs, game && game.extraArgs]
    .some((tpl) => String(tpl || '').includes('{console}'));
  if (consoleMode === 'arg' && consoleId && !hasConsoleToken) {
    args.push('--console', consoleId);
  }

  if (port && port.presetArgs) {
    for (const rawToken of tokenizeArgs(port.presetArgs)) {
      const token = expandPlaceholders(rawToken, mapping);
      if (token !== '') args.push(token);
    }
  }
  if (game && game.extraArgs) {
    for (const rawToken of tokenizeArgs(game.extraArgs)) {
      const token = expandPlaceholders(rawToken, mapping);
      if (token !== '') args.push(token);
    }
  }

  const env = { ...process.env };
  const envOverrides = [];
  // Windows trata los nombres de variables sin distinguir mayúsculas, pero el
  // objeto env de Node sí las distingue. Antes de asignar una variable se
  // elimina cualquier variante con otro casing para que el override gane.
  const setEnv = (name, value, label) => {
    if (!name) return;
    const val = String(value == null ? '' : value);
    const upper = String(name).toUpperCase();
    for (const key of Object.keys(env)) {
      if (key.toUpperCase() === upper) delete env[key];
    }
    for (let i = envOverrides.length - 1; i >= 0; i -= 1) {
      if (String(envOverrides[i].name).toUpperCase() === upper) envOverrides.splice(i, 1);
    }
    env[name] = val;
    envOverrides.push({ name, value: val, label: label || 'port' });
  };
  if (port && port.env) {
    for (const [name, value] of Object.entries(port.env)) {
      const expandedName = expandPlaceholders(String(name).trim(), mapping);
      if (!expandedName) continue;
      setEnv(expandedName, expandPlaceholders(value, mapping), 'port');
    }
  }
  // VODKA/LarpCity no incluyen los runtimes en el ZIP: si están instalados junto
  // al ejecutable (dlss/, streamline/, fsr/, mfg/MFGUnlocker.dll) se pasan sus
  // rutas por defecto para que DLSS, Frame Generation, Reflex y FSR funcionen,
  // salvo que el usuario ya haya definido esas variables a mano.
  // MFG Unlocker NO se inyecta por defecto: VODKA 0.8+ usa su DLSS Frame
  // Generation nativo en RTX 40/50 (y el unlocker propio en RTX 20/30). Solo se
  // aporta la ruta heredada cuando el hardware detectado es NVIDIA RTX 20/30 sin
  // DLSS FG nativo; en el resto se evita cargar su overlay.
  const catalogKey = port && (port.catalogId || port.id);
  const vodkaLike = ['vodka', 'vodka-rdna', 'larp'].includes(catalogKey);
  if (vodkaLike && portDir) {
    // Se respeta cualquier LARP_* que ya venga definida en el entorno del
    // usuario (no solo las de port.env/game.env).
    const alreadySet = new Set(Object.keys(env).map((k) => k.toUpperCase()));
    const gpu = hardware && hardware.detected && hardware.gpu ? hardware.gpu : null;
    const legacyNvidiaFg = Boolean(gpu && gpu.vendor === 'nvidia' && gpu.rayTracing && !gpu.dlssFg);
    const runtimeDefaults = [
      ['LARP_DLSS_PATH', path.join(portDir, 'dlss'), 'dir'],
      ['LARP_STREAMLINE_DIR', path.join(portDir, 'streamline'), 'dir'],
      ['LARP_FSR_PATH', path.join(portDir, 'fsr'), 'dir'],
    ];
    if (legacyNvidiaFg) runtimeDefaults.push(['LARP_MFG_UNLOCKER', path.join(portDir, 'mfg', 'MFGUnlocker.dll'), 'file']);
    for (const [name, candidate, kind] of runtimeDefaults) {
      if (alreadySet.has(name)) continue;
      if (kind === 'dir' ? dirExists(candidate) : fileExists(candidate)) setEnv(name, candidate, 'port');
    }
    // TrueKeys (truekeys.ini junto al ejecutable del juego) sustituye el modo de
    // teclado y ratón de VODKA. Su lanzador oficial pide a VODKA el ratón de la
    // ventana (LARP_MOUSE_RAW_THREAD=0) para no chocar con el hilo raw.
    const trueKeysIni = gameDir ? path.join(gameDir, 'truekeys.ini') : '';
    if (trueKeysIni && fileExists(trueKeysIni) && !alreadySet.has('LARP_MOUSE_RAW_THREAD')) {
      setEnv('LARP_MOUSE_RAW_THREAD', '0', 'port');
    }
  }
  // Kestrel-Next usa su propio prefijo KN_*; si los runtimes están junto al
  // ejecutable se pasan sus rutas por defecto (igual que hace su start .ps1).
  if (catalogKey === 'kestrel' && portDir) {
    const alreadySet = new Set(Object.keys(env).map((k) => k.toUpperCase()));
    const binDir = path.join(portDir, 'bin');
    const runtimeDefaults = [
      ['KN_FSR_PATH', path.join(binDir, 'fsr'), 'dir'],
      ['KN_DLSS_PATH', path.join(binDir, 'dlss'), 'dir'],
      ['KN_XESS_PATH', path.join(binDir, 'xess'), 'dir'],
      ['KN_CONTROLS_INI', path.join(portDir, 'controls.ini'), 'file'],
    ];
    for (const [name, candidate, kind] of runtimeDefaults) {
      if (alreadySet.has(name)) continue;
      if (kind === 'dir' ? dirExists(candidate) : fileExists(candidate)) setEnv(name, candidate, 'port');
    }
  }
  if (game && game.env) {
    for (const [name, value] of Object.entries(game.env)) {
      const expandedName = expandPlaceholders(String(name).trim(), mapping);
      if (!expandedName) continue;
      setEnv(expandedName, expandPlaceholders(value, mapping), 'juego');
    }
  }
  if (consoleMode === 'env') {
    const varName = expandPlaceholders((port && port.consoleEnv) || '', mapping).trim();
    if (!varName) {
      errors.push('El modo de consola es «variable de entorno» pero no indicaste el nombre de la variable (ej. XCL_DEVICE_TYPE).');
    } else if (consoleId) {
      setEnv(varName, consoleId, 'consola');
    }
  }
  // Opciones que ya viajan en settings.ini (F10): no se pasan como variable de
  // entorno para que VODKA/LarpCity no las bloquee en su menú.
  const omit = new Set((Array.isArray(omitEnv) ? omitEnv : []).map((n) => String(n).toUpperCase()));
  if (omit.size) {
    for (const key of Object.keys(env)) {
      if (omit.has(key.toUpperCase())) delete env[key];
    }
    for (let i = envOverrides.length - 1; i >= 0; i -= 1) {
      if (omit.has(String(envOverrides[i].name).toUpperCase())) envOverrides.splice(i, 1);
    }
  }
  if (port && port.id) setEnv('PADDOCK_RUNNER', port.id, 'paddock');
  if (runId) setEnv('PADDOCK_TREE', runId, 'paddock');

  // Directorio de trabajo: si el port define workDir se respeta (con marcadores);
  // si no existe o está vacío, se usa la carpeta del port y luego la del juego.
  let cwd = '';
  if (port && port.workDir) {
    const expanded = expandPlaceholders(port.workDir, mapping);
    if (expanded && dirExists(expanded)) cwd = expanded;
  }
  if (!cwd && portDir && dirExists(portDir)) cwd = portDir;
  if (!cwd && gameRoot && dirExists(gameRoot)) cwd = gameRoot;
  if (!cwd) cwd = (resolved && path.dirname(resolved.full)) || process.cwd();

  const commandLine = formatCommandLine(exe, args);
  return {
    ok: errors.length === 0,
    errors,
    warnings,
    exe,
    args,
    cwd,
    env,
    envOverrides,
    commandLine,
    console: consoleId,
    placeholders: mapping,
  };
}

function commandLineForHistory(spec) {
  const parts = [];
  for (const item of spec.envOverrides || []) {
    if (item.label === 'port' || item.label === 'juego' || item.label === 'consola') {
      parts.push(`  ${item.name}=${item.value}`);
    }
  }
  return { command: spec.commandLine, env: parts };
}

function pidAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code === 'EPERM';
  }
}

/** Identidad del proceso (nombre, fecha de creación y ruta) vía CIM (asíncrono). */
function processIdentity(pid) {
  if (!pid) return Promise.resolve(null);
  const script = `$p = Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}" -ErrorAction SilentlyContinue; if ($p) { Write-Output ("PADDOCKID|" + $p.Name + "|" + $p.CreationDate.ToUniversalTime().ToString('o') + "|" + $p.ExecutablePath) } else { Write-Output "PADDOCKNONE" }`;
  return new Promise((resolve) => {
    try {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        encoding: 'utf8',
        timeout: 5000,
        windowsHide: true,
      }, (err, out) => {
        if (err) { resolve(null); return; }
        const line = String(out || '').split(/\r?\n/).find((l) => l.startsWith('PADDOCKID|'));
        if (!line) { resolve(null); return; }
        const parts = line.split('|');
        resolve({ name: parts[1] || '', created: parts[2] || '', exePath: parts.slice(3).join('|') || '' });
      });
    } catch {
      resolve(null);
    }
  });
}

/** ¿El PID vivo corresponde realmente a la sesión registrada (y no a un PID reutilizado)? */
async function processMatchesEntry(entry) {
  if (!entry || !entry.pid || !pidAlive(entry.pid)) return false;
  const info = await processIdentity(entry.pid);
  if (!info) return false;
  const startedMs = Date.parse(entry.startedAt || '');
  const createdMs = Date.parse(info.created || '');
  if (!Number.isFinite(startedMs) || !Number.isFinite(createdMs)) return false;
  if (createdMs < startedMs - 30000 || createdMs > startedMs + 120000) return false;
  if (entry.processName) {
    const want = path.basename(String(entry.processName)).toLowerCase();
    const got = String(info.name || '').toLowerCase();
    if (want && got && want !== got) return false;
  }
  return true;
}

function stopTree(pid) {
  return new Promise((resolve) => {
    if (!pid) return resolve(false);
    execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, (err) => resolve(!err));
  });
}

function createRunnerManager({ logsRoot, onStarted, onEnded }) {
  let active = null;

  function prepareLog(portId) {
    const dir = path.join(logsRoot, portId);
    fs.mkdirSync(dir, { recursive: true });
    const logPath = path.join(dir, 'launch.log');
    try {
      if (fs.existsSync(logPath) && fs.statSync(logPath).size > LOG_ROTATE_BYTES) {
        fs.renameSync(logPath, `${logPath}.1`);
      }
    } catch {
      /* rotación best-effort */
    }
    return logPath;
  }

  function appendLog(logPath, text) {
    try {
      fs.appendFileSync(logPath, text, 'utf8');
    } catch {
      /* sin log no se detiene el lanzamiento */
    }
  }

  function finalize(run, code, signal, forcedStatus) {
    if (!run || active !== run) return;
    if (run.poll) clearInterval(run.poll);
    active = null;
    const endedAt = nowIso();
    const startedMs = Date.parse(run.startedAt);
    const durationSec = Math.max(0, Math.round((Date.parse(endedAt) - startedMs) / 1000));
    let status = forcedStatus || (run.stopRequested ? 'stopped' : (code === 0 ? 'finished' : 'error'));
    appendLog(run.logPath, `\n=== [${new Date().toLocaleString('es-ES')}] Sesión finalizada · estado=${status} · código=${code == null ? 'n/d' : code} · duración=${durationSec}s\n`);
    if (onEnded) onEnded({ ...run.publicInfo, endedAt, durationSec, status, exitCode: code == null ? null : code, signal: signal || null });
  }

  /**
   * Lanza un port. spec debe venir de buildLaunchSpec con runId ya asignado.
   */
  function start(spec, info) {
    if (active) {
      throw new Error(`Ya hay una partida en ejecución (${active.portName}). Detenla antes de lanzar otro port.`);
    }
    if (!spec || !spec.ok) {
      throw new Error((spec && spec.errors && spec.errors.join(' ')) || 'La configuración de lanzamiento no es válida.');
    }
    const logPath = prepareLog(info.portId);
    const startedAt = nowIso();
    const header = `\n=== [${new Date().toLocaleString('es-ES')}] ${info.portName} · ${spec.commandLine}\n`;
    appendLog(logPath, header);
    for (const line of commandLineForHistory(spec).env) appendLog(logPath, `${line}\n`);

    const isBatch = /\.(bat|cmd)$/i.test(spec.exe);
    let spawnExe = spec.exe;
    let spawnArgs = spec.args;
    let verbatim = false;
    if (isBatch) {
      const comspec = process.env.ComSpec || 'cmd.exe';
      const inner = [spec.exe, ...spec.args].map(quoteForCmd).join(' ');
      spawnExe = comspec;
      spawnArgs = ['/d', '/s', '/c', `"${inner}"`];
      verbatim = true;
    }

    const fd = fs.openSync(logPath, 'a');
    let child;
    try {
      child = spawn(spawnExe, spawnArgs, {
        cwd: spec.cwd,
        env: spec.env,
        stdio: ['ignore', fd, fd],
        // Los ports son ejecutables de consola: sin esto Windows abre (y deja
        // abierta) una ventana negra de símbolo del sistema durante la partida.
        windowsHide: true,
        windowsVerbatimArguments: verbatim,
        detached: false,
      });
    } catch (err) {
      fs.closeSync(fd);
      appendLog(logPath, `\nNo se pudo iniciar el proceso: ${err.message}\n`);
      throw new Error(`No se pudo iniciar ${info.portName}: ${err.message}`);
    }
    // El hijo ya heredó el descriptor; cerramos el nuestro.
    try { fs.closeSync(fd); } catch { /* ignorar */ }

    const run = {
      runId: info.runId,
      portId: info.portId,
      portName: info.portName,
      pid: child.pid,
      processName: path.basename(spawnExe),
      startedAt,
      logPath,
      commandLine: spec.commandLine,
      child,
      poll: null,
      stopRequested: false,
      publicInfo: null,
    };
    run.publicInfo = {
      runId: run.runId,
      portId: run.portId,
      portName: run.portName,
      pid: run.pid,
      processName: run.processName,
      startedAt: run.startedAt,
      logPath: run.logPath,
      commandLine: run.commandLine,
      recovered: false,
      stopRequested: false,
    };
    active = run;

    let spawnError = null;
    let exitInfo = null;
    child.once('error', (err) => {
      spawnError = err;
      appendLog(logPath, `\nError del proceso: ${err.message}\n`);
      if (active === run) {
        finalize(run, null, null, 'error');
      }
    });
    child.once('exit', (code, signal) => {
      if (spawnError) return;
      // Guardamos el código real cuanto antes para que stop() no lo pierda si
      // el PID desaparece antes de que se ejecute el finalize diferido.
      exitInfo = { code, signal };
      run.exitInfo = exitInfo;
      // Pequeña espera para que se vacíen los buffers del log.
      setTimeout(() => finalize(run, code, signal), 150);
    });

    if (onStarted) onStarted({ ...run.publicInfo });
    return { ...run.publicInfo };
  }

  /** Detiene el árbol de procesos de la sesión activa. */
  async function stop() {
    if (!active) return { stopped: false };
    const run = active;
    // Si la sesión se adoptó tras reiniciar Paddock, comprobamos que el PID
    // sigue siendo el proceso del juego antes de matar su árbol.
    if (!run.child && pidAlive(run.pid) && !(await processMatchesEntry(run))) {
      finalize(run, null, null, 'stopped');
      return { stopped: true, portId: run.portId };
    }
    run.stopRequested = true;
    run.publicInfo.stopRequested = true;
    const killed = await stopTree(run.pid);
    const deadline = Date.now() + (run.child ? 5000 : 4000);
    while (active === run && Date.now() < deadline) {
      if (!run.child && !pidAlive(run.pid)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (active === run) {
      if (!pidAlive(run.pid)) {
        // El proceso ya no existe aunque el evento 'exit' aún no se haya
        // procesado: usamos su código real si ya lo conocemos.
        const info = run.exitInfo || {};
        finalize(run, info.code == null ? null : info.code, info.signal || null, run.child ? null : 'stopped');
      } else {
        // No se pudo matar: mantenemos la sesión activa para no permitir dos
        // instancias del juego a la vez y avisamos del error.
        run.stopRequested = false;
        run.publicInfo.stopRequested = false;
        throw new Error(`No se pudo detener ${run.portName}${killed ? ': el proceso sigue en ejecución' : ' (taskkill falló)'}. Inténtalo de nuevo o ciérralo desde el Administrador de tareas.`);
      }
    }
    return { stopped: true, portId: run.portId };
  }

  /** Reconcilia sesiones que quedaron "running" de una ejecución anterior del launcher. */
  async function recover(history) {
    const changed = [];
    if (!Array.isArray(history)) return changed;
    for (const entry of history) {
      if (entry.status !== 'running') continue;
      // Fast-path sin lanzar PowerShell: tras reiniciar el PC el PID antiguo
      // casi siempre ya no existe. Solo si sigue vivo se comprueba su identidad.
      const alive = Boolean(entry.pid) && pidAlive(entry.pid);
      if (!active && alive && await processMatchesEntry(entry)) {
        const run = {
          runId: entry.runId || entry.id,
          portId: entry.portId,
          portName: entry.portName || entry.portId,
          pid: entry.pid,
          processName: entry.processName || '',
          startedAt: entry.startedAt || nowIso(),
          logPath: entry.logPath || '',
          commandLine: entry.commandLine || '',
          child: null,
          poll: null,
          stopRequested: false,
        };
        run.publicInfo = {
          runId: run.runId,
          portId: run.portId,
          portName: run.portName,
          pid: run.pid,
          processName: run.processName,
          startedAt: run.startedAt,
          logPath: run.logPath,
          commandLine: run.commandLine,
          recovered: true,
          stopRequested: false,
        };
        active = run;
        run.poll = setInterval(() => {
          if (active === run && !pidAlive(run.pid)) finalize(run, null, null, run.stopRequested ? 'stopped' : 'finished');
        }, 1500);
        if (run.poll.unref) run.poll.unref();
      } else {
        entry.status = 'interrupted';
        entry.endedAt = entry.endedAt || nowIso();
        entry.durationSec = entry.durationSec || 0;
        changed.push(entry.id || entry.runId);
      }
    }
    return changed;
  }

  function getActive() {
    return active ? { ...active.publicInfo } : null;
  }

  function shutdown() {
    // Al cerrar el launcher no matamos la partida: solo dejamos de vigilarla.
    if (active && active.poll) clearInterval(active.poll);
  }

  return { start, stop, recover, getActive, shutdown };
}

module.exports = {
  LOG_ROTATE_BYTES,
  quoteForCmd,
  expandPlaceholders,
  buildLaunchSpec,
  commandLineForHistory,
  pidAlive,
  stopTree,
  createRunnerManager,
};
