'use strict';

const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const { spawn } = require('child_process');
const {
  app, BrowserWindow, ipcMain, dialog, shell, Menu, Notification, nativeTheme, screen, nativeImage, session,
} = require('electron');

const { CATALOG, CATALOG_BY_ID, CONSOLES, OPTION_GROUPS, PLACEHOLDERS, catalogPort, paletteFor } = require('./catalog');
const configModule = require('./config');
const detect = require('./detect');
const { buildLaunchSpec, createRunnerManager } = require('./launcher');
const larpSettings = require('./larp-settings');
const keybinds = require('./keybinds');
const installer = require('./installer');
const security = require('./security');
const { applyLaunchFiles } = require('./launch-files');
const portwatch = require('./portwatch');
const advisor = require('./advisor');
const hardware = require('./hardware');
const saves = require('./saves');
const uninstall = require('./uninstall');
const mods = require('./mods');
const updates = require('./updates');
const { fileExists, dirExists, nowIso, formatDuration, writeTextAtomic } = require('./util');

// Arranque ligero y menos memoria: sin caché de shaders en disco, sin
// servicios de fondo de Chromium que la app no usa (Cast, sugerencias,
// autofill, traductor) y con el heap V8 acotado. Deben aplicarse antes de
// app.whenReady(). OJO: «in-process-gpu» NO se usa: en Windows deja la ventana
// en blanco/gris (el renderer pinta, pero la superficie no se presenta).
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-features', 'MediaRouter,OptimizationHints,OptimizationHintsFetching,AutofillServerCommunication,InterestFeedContentSuggestions,HardwareMediaKeyHandling,Translate,BackForwardCache');
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=192 --max-semi-space-size=8');

const APP_ROOT = app.isPackaged ? path.dirname(process.resourcesPath) : path.join(__dirname, '..');
const HOME = configModule.paddockHome(APP_ROOT);
const APP_INDEX_FILE = path.join(__dirname, '..', 'renderer', 'index.html');
// Escala global de la interfaz: agranda textos, iconos y controles (1 = 100 %).
// Se aplica en webPreferences para que también la respeten modales y recargas.
const UI_ZOOM_FACTOR = 1.2;

/**
 * Icono de la app para la ventana y la barra de tareas.
 * Empaquetada se copia fuera del ASAR (resources/icon.ico) para que Windows lo
 * lea siempre como archivo real. No se fija un AppUserModelID propio: Windows
 * agrupa la ventana con el acceso directo de Paddock.exe y usa su icono; un ID
 * explícito hacía que la barra de tareas mostrara el icono de Electron.
 */
function appIconPath() {
  const candidates = [
    app.isPackaged ? path.join(process.resourcesPath, 'icon.ico') : '',
    app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : '',
    path.join(__dirname, '..', 'assets', 'icon.ico'),
    path.join(__dirname, '..', 'assets', 'icon.png'),
  ].filter(Boolean);
  return candidates.find((file) => fs.existsSync(file)) || candidates[0];
}

/** ¿La URL pertenece exactamente al index.html del renderer de Paddock? */
function isAppUrl(url) {
  try {
    const parsed = new URL(String(url || ''));
    if (parsed.protocol !== 'file:') return false;
    const target = path.resolve(fileURLToPath(parsed));
    return target.toLowerCase() === path.resolve(APP_INDEX_FILE).toLowerCase();
  } catch {
    return false;
  }
}

// Traza opcional de arranque (solo si PADDOCK_TRACE=1): escribe marcas de tiempo
// en %APPDATA%\paddock\startup-trace.log para diagnosticar demoras de apertura.
const TRACE_ON = process.env.PADDOCK_TRACE === '1';
const TRACE_START = process.hrtime.bigint();
const TRACE_FILE = path.join(configModule.dataDir(), 'startup-trace.log');
function trace(label, extra = '') {
  if (!TRACE_ON) return;
  const ms = Number(process.hrtime.bigint() - TRACE_START) / 1e6;
  try {
    fs.mkdirSync(path.dirname(TRACE_FILE), { recursive: true });
    fs.appendFileSync(TRACE_FILE, `${new Date().toISOString()} +${ms.toFixed(0)}ms ${label}${extra ? ` (${extra})` : ''}\n`);
  } catch {
    /* la traza es best-effort */
  }
}
if (TRACE_ON) {
  try { fs.rmSync(TRACE_FILE, { force: true }); } catch { /* ignorar */ }
  trace('main.module_start', `argv0=${process.argv[1] || ''}`);
}

// Un rechazo o error no capturado en una tarea de fondo no debe tumbar la app:
// se registra en la traza (si está activa) y en consola, y la ventana sigue viva.
process.on('unhandledRejection', (reason) => {
  const msg = reason && reason.message ? reason.message : String(reason);
  trace('process.unhandledRejection', msg);
  try { console.error('Paddock: promesa rechazada sin capturar:', reason); } catch { /* ignorar */ }
});
process.on('uncaughtException', (err) => {
  trace('process.uncaughtException', (err && err.message) || String(err));
  try { console.error('Paddock: excepción no capturada:', err); } catch { /* ignorar */ }
});

let mainWindow = null;
let cfg = null;
let manager = null;
let activeLarpBridge = null;
let installing = new Set();
const modsQueues = new Map();
const modsBusyPorts = new Set();
const updatesState = { cache: updates.defaultCache(), checking: false, promise: null, generation: 0 };
const portwatchLive = { data: null, loading: false, error: '', promise: null };
const hardwareState = { promise: null, folder: null };
let configGeneration = 0;
let startupDone = false;

/** Idioma de la interfaz para los diálogos nativos ('en' por defecto, 'es' opcional). */
function uiIsEs() {
  return Boolean(cfg && cfg.settings && cfg.settings.language === 'es');
}
function uiText(es, en) {
  return uiIsEs() ? es : en;
}

/** Sincroniza los diálogos/menús nativos con el tema claro u oscuro elegido. */
function applyNativeTheme() {
  try {
    nativeTheme.themeSource = cfg && cfg.settings && cfg.settings.theme === 'light' ? 'light' : 'dark';
  } catch { /* ignorar */ }
}

/**
 * Endurecimiento de la sesión: la app no necesita cámara, micrófono,
 * geolocalización ni notificaciones web. Solo se permite escribir en el
 * portapapeles (botones Copiar); todo lo demás se deniega.
 */
function hardenSession() {
  try {
    const allowed = new Set(['clipboard-sanitized-write', 'clipboard-write']);
    const ses = session.defaultSession;
    ses.setPermissionRequestHandler((_webContents, permission, callback) => {
      callback(allowed.has(permission));
    });
    ses.setPermissionCheckHandler((_webContents, permission) => allowed.has(permission));
  } catch (err) {
    trace('session.harden_error', (err && err.message) || String(err));
  }
}

/** Serializa las mutaciones de mods por port para no perder cambios de state.json. */
async function withModsLock(portId, fn) {
  const key = String(portId || '');
  const prev = modsQueues.get(key) || Promise.resolve();
  const tail = prev.catch(() => {}).then(async () => {
    if (installing.has(key)) {
      throw new Error('Espera a que termine la instalación o actualización del port antes de tocar sus mods.');
    }
    modsBusyPorts.add(key);
    try {
      return await fn();
    } finally {
      modsBusyPorts.delete(key);
    }
  });
  modsQueues.set(key, tail);
  try {
    return await tail;
  } finally {
    if (modsQueues.get(key) === tail) modsQueues.delete(key);
  }
}

function loadUpdatesCache() {
  updatesState.cache = updates.loadCache(configModule.dataDir());
}

/** Entrada del catálogo asociada a un port (si existe). Para ports personalizados
 * con repositorio de GitHub devuelve una entrada mínima para poder consultar
 * versiones a título informativo (sin actualización automática). */
function catalogEntryForPort(port) {
  if (!port) return null;
  if (port.catalogId && CATALOG_BY_ID[port.catalogId]) return CATALOG_BY_ID[port.catalogId];
  if (port.source === 'builtin' && CATALOG_BY_ID[port.id]) return CATALOG_BY_ID[port.id];
  if (port.repo && updates.githubSlug({ repo: port.repo })) return { repo: port.repo };
  return null;
}

// ---------------------------------------------------------------------------
// Utilidades de estado
// ---------------------------------------------------------------------------

function ctx() {
  return detect.context(APP_ROOT);
}

/** Contexto para el módulo de partidas (incluye la carpeta de datos de Paddock). */
function savesCtx() {
  return { ...ctx(), dataDir: configModule.dataDir() };
}

/** Contexto para el módulo de mods. */
function modsCtx() {
  const c = ctx();
  return {
    dataDir: configModule.dataDir(),
    localAppData: c.localAppData || process.env.LOCALAPPDATA || '',
    appData: process.env.APPDATA || '',
    portsDir: c.portsDir,
  };
}

function assertNoActiveRunForMods() {
  if (manager && manager.getActive()) {
    throw new Error('Cierra el juego antes de instalar, activar o desactivar mods.');
  }
}

function assertNoActiveRunForSaves() {
  if (manager && manager.getActive()) {
    throw new Error('Cierra el juego antes de importar, restaurar, reparar o borrar partidas.');
  }
}

function runId() {
  return `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Campos derivados (pesados) que no viajan en cada evento de estado: el editor
 * los pide aparte con `ports:editorMeta` solo cuando abre un port. Así cada
 * `pushState` pasa de ~326 KB a ~150 KB.
 */
function editorMetaFor(port) {
  if (!port) return { options: [], optionsNote: '', envSuggestions: [], keybinds: { supported: false } };
  const catalogEntry = port.catalogId ? CATALOG_BY_ID[port.catalogId] : null;
  return {
    options: (catalogEntry && Array.isArray(catalogEntry.options)) ? catalogEntry.options : (port.options || []),
    optionsNote: (catalogEntry && catalogEntry.optionsNote) || port.optionsNote || '',
    envSuggestions: port.envSuggestions || [],
    keybinds: keybinds.infoForPort({ port, game: cfg.game, ctx: ctx() }),
  };
}

function publicPort(port, detection, { skipFs = false } = {}) {
  const installed = Boolean(detection && detection.installed);
  const exePath = installed ? detection.exe : null;
  let guiPath = '';
  if (!skipFs && port.guiExe && port.folder) {
    const candidate = path.isAbsolute(port.guiExe) ? port.guiExe : path.join(port.folder, port.guiExe);
    if (fileExists(candidate)) guiPath = candidate;
  }
  const catalogEntry = port.catalogId ? CATALOG_BY_ID[port.catalogId] : null;
  const { options: _options, optionsNote: _optionsNote, envSuggestions: _envSuggestions, ...rest } = port;
  return {
    ...rest,
    icon: port.icon || (catalogEntry && catalogEntry.icon) || '',
    installed,
    exePath,
    guiPath,
    isActive: cfg.activePortId === port.id,
    inCatalog: Boolean(catalogEntry),
  };
}

/** ¿Hay un análisis de hardware guardado y reciente (menos de 7 días)? */
function hardwareIsFresh() {
  const hw = cfg && cfg.hardware;
  if (!hw || !hw.detected || !hw.detectedAt) return false;
  const age = Date.now() - Date.parse(hw.detectedAt);
  return Number.isFinite(age) && age >= 0 && age < 7 * 24 * 60 * 60 * 1000;
}

/** Reanaliza el hardware del equipo (GPU, CPU, RAM, pantalla y disco del juego). */
async function refreshHardware({ broadcast = true } = {}) {
  const folder = cfg && cfg.game ? cfg.game.folder : '';
  // Deduplica análisis simultáneos del mismo equipo; si cambió la carpeta del
  // juego, espera al anterior y relanza el análisis con la carpeta nueva.
  if (hardwareState.promise) {
    if (hardwareState.folder === folder) return hardwareState.promise;
    try { await hardwareState.promise; } catch { /* el anterior falló: se relanza igualmente */ }
    if (hardwareState.promise) return refreshHardware({ broadcast });
  }
  let display = null;
  try {
    const d = screen.getPrimaryDisplay();
    display = {
      width: d.size ? d.size.width : 0,
      height: d.size ? d.size.height : 0,
      refresh: d.displayFrequency || 60,
      scaleFactor: d.scaleFactor || 1,
    };
  } catch {
    display = null;
  }
  const gen = configGeneration;
  trace('hardware.detect.start');
  const run = (async () => {
    const result = await hardware.detectHardware({ display, gameFolder: folder });
    trace('hardware.detect.done');
    // Si la configuración se importó o restableció mientras se analizaba, el
    // resultado antiguo no debe pisar la configuración nueva.
    if (gen !== configGeneration) return result;
    if (result && result.detected) {
      cfg.hardware = result;
      save();
      if (broadcast) pushState();
    }
    return result;
  })();
  hardwareState.folder = folder;
  hardwareState.promise = run;
  try {
    return await run;
  } finally {
    if (hardwareState.promise === run) {
      hardwareState.promise = null;
      hardwareState.folder = null;
    }
  }
}

function stats() {
  const playtime = {};
  let totalSeconds = 0;
  let totalSessions = 0;
  for (const [portId, raw] of Object.entries(cfg.playtime || {})) {
    if (!portId || portId === '__proto__' || portId === 'constructor' || portId === 'prototype') continue;
    if (!raw || typeof raw !== 'object') continue;
    const entry = {
      seconds: Math.max(0, Math.round(Number(raw.seconds) || 0)),
      sessions: Math.max(0, Math.round(Number(raw.sessions) || 0)),
      lastPlayedAt: raw.lastPlayedAt || null,
    };
    playtime[portId] = entry;
    totalSeconds += entry.seconds;
    totalSessions += entry.sessions;
  }
  // El port favorito y los totales salen del tiempo acumulado por port, que no
  // se pierde al borrar el historial (el historial solo guarda las últimas 250).
  const counts = new Map();
  for (const [portId, pt] of Object.entries(playtime)) {
    if (pt.sessions > 0) counts.set(portId, pt.sessions);
  }
  if (!counts.size) {
    for (const h of cfg.history) counts.set(h.portId, (counts.get(h.portId) || 0) + 1);
  }
  let favorite = null;
  let max = 0;
  for (const [portId, count] of counts) {
    if (count > max) {
      max = count;
      favorite = portId;
    }
  }
  const favoritePort = favorite ? cfg.ports.find((p) => p.id === favorite) : null;
  return {
    totalRuns: totalSessions || cfg.history.length,
    totalSeconds,
    totalLabel: formatDuration(totalSeconds),
    favoritePortId: favorite,
    favoritePortName: favoritePort ? favoritePort.name : null,
    lastSession: cfg.history[0] || null,
    playtime,
  };
}

/** Suma una sesión terminada al tiempo jugado acumulado del port. */
function recordPlaytime(entry) {
  if (!entry || !entry.portId || entry.playtimeRecorded) return;
  if (!cfg.playtime || typeof cfg.playtime !== 'object') cfg.playtime = {};
  const cur = cfg.playtime[entry.portId] || { seconds: 0, sessions: 0, lastPlayedAt: null };
  cur.seconds = Math.max(0, Math.round(Number(cur.seconds) || 0)) + Math.max(0, Math.round(Number(entry.durationSec) || 0));
  cur.sessions = Math.max(0, Math.round(Number(cur.sessions) || 0)) + 1;
  const started = entry.startedAt && Number.isFinite(Date.parse(entry.startedAt)) ? entry.startedAt : null;
  if (started && (!cur.lastPlayedAt || Date.parse(started) > Date.parse(cur.lastPlayedAt))) cur.lastPlayedAt = started;
  cfg.playtime[entry.portId] = cur;
  entry.playtimeRecorded = true;
}

/** Instantánea de PortWatch (en vivo si está disponible; si no, la incluida). */
let portwatchCache = null;
function invalidatePortwatchCache() {
  portwatchCache = null;
}

function portwatchPayload() {
  const base = portwatch.buildPortwatchState(CATALOG, portwatchLive.data);
  return {
    ...base,
    live: Boolean(portwatchLive.data),
    partial: Boolean(portwatchLive.data && portwatchLive.data.partial),
    fetchedAt: (portwatchLive.data && portwatchLive.data.fetchedAt) || null,
    loading: Boolean(portwatchLive.loading),
    error: portwatchLive.error || '',
  };
}

function portwatchState() {
  if (!portwatchCache) portwatchCache = portwatchPayload();
  return portwatchCache;
}

function pushPortwatch() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    mainWindow.webContents.send('paddock:event', { type: 'portwatch:state', portwatch: portwatchPayload() });
  } catch (err) {
    trace('pushPortwatch.error', (err && err.message) || String(err));
  }
}

/**
 * Recarga los datos de PortWatch desde sus páginas (Lab y VI) sin sondeo
 * continuo: solo al arrancar la app y cuando el usuario pulsa «Recargar».
 */
function refreshPortwatch() {
  if (portwatchLive.promise) return portwatchLive.promise;
  portwatchLive.loading = true;
  portwatchLive.error = '';
  invalidatePortwatchCache();
  pushPortwatch();
  portwatchLive.promise = (async () => {
    try {
      const fresh = await portwatch.fetchLivePortwatch();
      const merged = portwatch.mergeLiveData(portwatchLive.data, fresh);
      portwatchLive.data = merged;
      portwatchLive.error = merged.partial
        ? 'Solo se actualizó parte de PortWatch; algunos datos pueden estar desactualizados.'
        : '';
      try {
        portwatch.saveLiveCache(configModule.dataDir(), merged);
      } catch {
        /* la caché es opcional: no debe tumbar la actualización */
      }
      return { ok: !merged.partial, error: portwatchLive.error };
    } catch (err) {
      trace('portwatch.refresh.error', (err && err.message) || String(err));
      portwatchLive.error = 'No se pudo actualizar PortWatch. Se muestran los últimos datos disponibles.';
      return { ok: false, error: portwatchLive.error };
    } finally {
      portwatchLive.loading = false;
      portwatchLive.promise = null;
      invalidatePortwatchCache();
      pushPortwatch();
    }
  })();
  return portwatchLive.promise;
}

/**
 * Detección optimista para el primer pintado: usa la carpeta y el ejecutable
 * guardados en config.json sin tocar el disco. El arranque en segundo plano
 * comprueba después el estado real y actualiza la interfaz si hace falta.
 */
function quickDetectionFor(port) {
  if (port && port.folder && port.exe) {
    const full = path.isAbsolute(port.exe) ? port.exe : path.join(port.folder, port.exe);
    return { installed: true, folder: port.folder, exe: full, rel: port.exe, changed: false };
  }
  return { installed: false, folder: (port && port.folder) || '', exe: null, rel: null, changed: false };
}

function getState({ quick = false } = {}) {
  const c = ctx();
  const detections = {};
  for (const port of cfg.ports) detections[port.id] = quick ? quickDetectionFor(port) : detect.detectPort(port, c);
  const updateEntries = (updatesState.cache && updatesState.cache.entries) || {};
  const ports = cfg.ports.map((p) => {
    const pub = publicPort(p, detections[p.id], { skipFs: quick });
    const entry = catalogEntryForPort(p);
    pub.update = updates.publicUpdate(p, entry, updateEntries[p.id] || null, {
      installed: pub.installed,
      skipDisk: quick,
    });
    return pub;
  });
  const hw = cfg.hardware && cfg.hardware.detected ? cfg.hardware : null;
  const ranking = advisor.rankPorts(ports, hw);
  if (ranking.ready && ranking.bestPortId) {
    const bestPort = ports.find((p) => p.id === ranking.bestPortId);
    ranking.bestEstimate = advisor.estimateFps(bestPort, hw, ranking.recommended);
    // rankPorts ya calculó los FPS de cada port con la configuración
    // recomendada: se reutilizan en vez de recalcularlos todos.
    ranking.recommendedFps = {};
    for (const item of ranking.ranking) ranking.recommendedFps[item.portId] = item.fps;
    for (const p of ports) {
      if (ranking.recommendedFps[p.id] === undefined) {
        ranking.recommendedFps[p.id] = advisor.estimateFps(p, hw, ranking.recommended).fps;
      }
    }
  }
  return {
    app: {
      version: app.getVersion(),
      platform: process.platform,
      home: HOME,
      dataDir: configModule.dataDir(),
      configPath: configModule.configPath(),
      logsDir: configModule.logsDir(),
      portsDir: c.portsDir,
    },
    settings: { ...cfg.settings },
    game: {
      ...cfg.game,
      exists: quick ? Boolean(cfg.game.exe) : fileExists(cfg.game.exe),
      folderExists: quick ? Boolean(cfg.game.folder) : dirExists(cfg.game.folder),
      exeName: cfg.game.exe ? path.basename(cfg.game.exe) : '',
      console: cfg.settings.console,
      runnersPath: quick ? '' : (detect.runnersJsonPath(cfg.game.folder) || ''),
    },
    activePortId: cfg.activePortId,
    ports,
    hiddenBuiltins: [...cfg.hiddenBuiltins],
    hardware: hw,
    advisor: ranking,
    catalog: CATALOG.map((entry) => ({
      id: entry.id,
      name: entry.name,
      monogram: entry.monogram,
      icon: entry.icon || '',
      colors: entry.colors,
      tagline: entry.tagline,
      description: entry.description,
      repo: entry.repo,
      license: entry.license,
      download: entry.download || null,
      build: entry.build || null,
      notes: entry.notes || '',
      optionsNote: entry.optionsNote || '',
      ownGui: Boolean(entry.ownGui),
      present: cfg.ports.some((p) => p.id === entry.id),
    })),
    portwatch: portwatchState(),
    consoles: CONSOLES,
    optionGroups: OPTION_GROUPS,
    placeholders: PLACEHOLDERS,
    activeRun: manager ? manager.getActive() : null,
    history: cfg.history,
    stats: stats(),
    updates: {
      checkedAt: (updatesState.cache && updatesState.cache.checkedAt) || null,
      checking: Boolean(updatesState.checking),
    },
  };
}

let statePushTimer = null;
/** Difunde el estado a la interfaz; varias llamadas seguidas se agrupan en un solo envío. */
function pushState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (statePushTimer) return;
  statePushTimer = setTimeout(() => {
    statePushTimer = null;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    try {
      mainWindow.webContents.send('paddock:event', { type: 'state', state: getState() });
    } catch (err) {
      // Un estado puntual inválido (p. ej. hardware importado corrupto) nunca
      // debe tumbar el proceso principal.
      trace('pushState.error', (err && err.message) || String(err));
    }
  }, 16);
}

function pushEvent(payload) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('paddock:event', payload);
}

// ---------------------------------------------------------------------------
// Actualizaciones de los ports instalados
// ---------------------------------------------------------------------------

function updatesPayload() {
  const c = ctx();
  const entries = (updatesState.cache && updatesState.cache.entries) || {};
  const ports = {};
  for (const port of cfg.ports) {
    const det = detect.detectPort(port, c);
    ports[port.id] = updates.publicUpdate(port, catalogEntryForPort(port), entries[port.id] || null, {
      installed: Boolean(det.installed),
    });
  }
  return {
    updates: {
      checkedAt: (updatesState.cache && updatesState.cache.checkedAt) || null,
      checking: Boolean(updatesState.checking),
    },
    ports,
  };
}

function pushUpdates() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('paddock:event', { type: 'updates:state', ...updatesPayload() });
}

function summarizeUpdates() {
  const payload = updatesPayload();
  const installed = cfg.ports.filter((p) => payload.ports[p.id] && payload.ports[p.id].checked);
  const available = cfg.ports
    .filter((p) => payload.ports[p.id] && payload.ports[p.id].updateAvailable)
    .map((p) => ({
      portId: p.id,
      name: p.name,
      currentVersion: payload.ports[p.id].currentVersion,
      latestVersion: payload.ports[p.id].latestVersion,
    }));
  const failed = installed
    .filter((p) => !payload.ports[p.id].ok)
    .map((p) => ({ portId: p.id, name: p.name, error: payload.ports[p.id].error }));
  return {
    ok: true,
    checkedAt: payload.updates.checkedAt,
    checked: installed.length,
    available,
    failed,
  };
}

/**
 * Busca versiones nuevas de los ports instalados. Nunca lanza: los fallos de
 * red o de GitHub se reflejan en el estado de cada port.
 */
async function checkUpdates() {
  if (updatesState.promise) return updatesState.promise;
  const c = ctx();
  const targets = [];
  for (const port of cfg.ports) {
    const det = detect.detectPort(port, c);
    if (!det.installed) continue;
    const entry = catalogEntryForPort(port);
    if (!updates.githubSlug(entry)) continue;
    targets.push({ port, entry });
  }
  updatesState.checking = true;
  pushUpdates();
  updatesState.promise = (async () => {
    const cache = updatesState.cache || (updatesState.cache = updates.defaultCache());
    if (!cache.entries || typeof cache.entries !== 'object') cache.entries = {};
    const gen = updatesState.generation;
    // Foto de cada entrada antes de salir a la red: si mientras tanto se instala,
    // traduce o desinstala un port, su entrada nueva no se pisa con la antigua.
    const before = new Map();
    for (const { port } of targets) {
      before.set(port.id, JSON.stringify(cache.entries[port.id] || null));
    }
    const results = new Array(targets.length).fill(null);
    let next = 0;
    const worker = async () => {
      while (next < targets.length) {
        const idx = next;
        next += 1;
        const target = targets[idx];
        const id = target && target.port && target.port.id;
        if (!id) continue;
        const cached = cache.entries[id] || null;
        try {
          results[idx] = await updates.checkPort({
            port: target.port,
            entry: target.entry || null,
            cached,
            fetchRelease: installer.fetchLatestRelease,
            fetchTag: installer.fetchLatestTag,
          });
        } catch (err) {
          results[idx] = {
            portId: id, repo: updates.githubSlug(target.entry) || '', checkedAt: nowIso(), ok: false,
            error: updates.friendlyError(err), currentVersion: null, currentSource: null, latestVersion: '',
            latestTag: '', latestName: '', notes: '', htmlUrl: '', publishedAt: null, source: '',
            etag: '', canAutoUpdate: updates.canAutoUpdate(target.entry), updateAvailable: false, translations: {},
          };
        }
      }
    };
    try {
      await Promise.all(Array.from({ length: Math.min(4, targets.length) }, () => worker()));
      // Si hubo un reset mientras se consultaba GitHub, se descarta el lote.
      if (gen !== updatesState.generation || cache !== updatesState.cache) return summarizeUpdates();
      let committed = 0;
      for (let i = 0; i < results.length; i += 1) {
        const result = results[i];
        if (!result) continue;
        const id = result.portId;
        const current = cache.entries[id] || null;
        if (JSON.stringify(current) !== before.get(id)) continue; // cambió durante la consulta
        // Conserva traducciones que hayan podido añadirse a la entrada original.
        if (current && current.translations && result.translations && typeof result.translations === 'object') {
          const merged = { ...result.translations };
          for (const [lang, value] of Object.entries(current.translations)) {
            if (!merged[lang]) merged[lang] = value;
          }
          result.translations = merged;
        }
        cache.entries[id] = result;
        committed += 1;
      }
      if (committed > 0) {
        const stamp = nowIso();
        if (!cache.checkedAt || String(stamp) > String(cache.checkedAt)) cache.checkedAt = stamp;
        updates.saveCache(configModule.dataDir(), cache);
      }
    } catch {
      /* una comprobación fallida nunca debe bloquear la app */
    }
    return summarizeUpdates();
  })();
  try {
    return await updatesState.promise;
  } finally {
    updatesState.checking = false;
    updatesState.promise = null;
    pushUpdates();
  }
}

function save() {
  configModule.saveConfig(cfg);
}

/** Ejecuta una mutación de configuración y revierte cfg si el guardado falla. */
function withConfigRollback(fn) {
  const snapshot = structuredClone(cfg);
  try {
    return fn();
  } catch (err) {
    cfg = snapshot;
    applyNativeTheme();
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Lógica de negocio
// ---------------------------------------------------------------------------

/**
 * Al arrancar Paddock, trae a las opciones de VODKA/LarpCity lo que se haya
 * cambiado en su settings.ini (F10 o lanzador oficial), sin tocar ese archivo.
 */
function pullLarpSettingsFromIni() {
  let changed = false;
  const c = ctx();
  for (const port of cfg.ports) {
    if (!larpSettings.isBridgePort(port)) continue;
    try {
      const spec = buildLaunchSpec({ port, game: cfg.game, settings: cfg.settings, ctx: c, hardware: cfg.hardware });
      if (!spec.ok) continue;
      const dataDir = larpSettings.resolveDataDir(port, spec);
      if (!dataDir) continue;
      const res = larpSettings.pullFromIni({ port, dataDir });
      if (res.changedConfig) changed = true;
    } catch {
      /* no bloquear el arranque por settings.ini */
    }
  }
  return changed;
}

let pendingGameScan = false;
let pendingFirstRunImport = false;

/**
 * Búsqueda diferida del juego/`runners.json` cuando no hay un ejecutable ya
 * localizado: evita bloquear el primer estado y el pintado de la interfaz con
 * un recorrido síncrono de todas las unidades.
 */
function scheduleDeferredGameScan() {
  if (!pendingGameScan) return;
  pendingGameScan = false;
  setTimeout(() => {
    try {
      const result = detect.detectGame(cfg);
      let changed = Boolean(result.changed);
      if (pendingFirstRunImport) {
        pendingFirstRunImport = false;
        const imported = detect.importRunnersJson(cfg, cfg.game.folder);
        if (imported.added.length) changed = true;
      }
      if (changed) {
        const det = detect.detectAllPorts(cfg, ctx());
        if (det.changed) changed = true;
      }
      if (result.found || changed) {
        save();
        pushState();
      }
    } catch (err) {
      trace('game_scan.error', (err && err.message) || String(err));
    }
  }, 80);
}

let configExistedAtStart = false;

/** Carga síncrona mínima antes de mostrar la ventana (config + caché de actualizaciones). */
function loadInitialConfig() {
  configExistedAtStart = fileExists(configModule.configPath());
  cfg = configModule.loadConfig();
  applyNativeTheme();
  loadUpdatesCache();
  try {
    portwatchLive.data = portwatch.loadLiveCache(configModule.dataDir());
    portwatchLive.error = portwatchLive.data && portwatchLive.data.partial
      ? 'Solo se actualizó parte de PortWatch; algunos datos pueden estar desactualizados.'
      : '';
  } catch {
    portwatchLive.data = null;
    portwatchLive.error = '';
  }
  invalidatePortwatchCache();
}

/**
 * Resto del arranque: detección de juego/ports, primera importación de
 * runners.json, reconciliación de sesiones y sincronización con VODKA. Se hace
 * después de crear la ventana; los canales IPC esperan a `startupReady`.
 */
async function completeBootstrap() {
  const existed = configExistedAtStart;
  const c = ctx();
  let changed = !existed;
  // La primera búsqueda del juego en todas las unidades puede tardar en frío:
  // si no hay un ejecutable configurado que exista, se hace después de mostrar
  // la ventana y atender el primer estado (ver scheduleDeferredGameScan).
  let gameResult = { found: false, changed: false };
  pendingGameScan = false;
  pendingFirstRunImport = false;
  const gameExeReady = Boolean(cfg.game && cfg.game.exe && fileExists(cfg.game.exe));
  if (gameExeReady) {
    gameResult = detect.detectGame(cfg);
    if (gameResult.changed) changed = true;
  } else {
    pendingGameScan = true;
    pendingFirstRunImport = !existed;
  }
  const det = detect.detectAllPorts(cfg, c);
  if (det.changed) changed = true;
  if (!existed && !pendingGameScan) {
    // Primer arranque: incorpora los ports que define el runners.json del juego.
    const imported = detect.importRunnersJson(cfg, cfg.game.folder);
    if (imported.added.length) changed = true;
  }
  const recovered = manager ? await manager.recover(cfg.history) : [];
  const recoveredActive = manager ? manager.getActive() : null;
  if (recoveredActive) {
    const recoveredPort = cfg.ports.find((p) => p.id === recoveredActive.portId);
    if (recoveredPort) startBindingsRescue(recoveredPort);
  }
  if (recovered.length) {
    // Sesiones que quedaron «running» de una ejecución anterior: cuentan como
    // sesión interrumpida en el tiempo jugado (si no estaban ya contadas).
    for (const id of recovered) {
      const entry = cfg.history.find((h) => (h.id || h.runId) === id);
      if (entry && !entry.playtimeRecorded) recordPlaytime(entry);
    }
    changed = true;
  }
  if (syncVodkaLauncher(!existed)) changed = true;
  if (pullLarpSettingsFromIni()) changed = true;
  if (changed) save();
  return { firstRun: !existed, game: gameResult, imported: cfg.activePortId };
}

/**
 * Si VODKA está instalado con su lanzador oficial, Paddock hereda una sola vez
 * sus carpetas de datos/caché (partidas, ajustes y shaders), su resolución y su
 * perfil de consola para que lanzar vodka.exe desde aquí sea como usar su
 * lanzador. Después el usuario puede editar esas variables libremente.
 */
function syncVodkaLauncher(firstRun) {
  if (!Array.isArray(cfg.integrations)) cfg.integrations = [];
  if (cfg.integrations.includes('vodka-launcher')) return false;
  const launcher = detect.readVodkaLauncherConfig();
  if (!launcher) return false;
  const port = cfg.ports.find((p) => p.id === 'vodka');
  if (!port) return false;
  cfg.integrations.push('vodka-launcher');
  // Una instalación portable (data/ o cache/ junto a vodka.exe) ya usa esas carpetas.
  const portable = port.folder && (dirExists(path.join(port.folder, 'data')) || dirExists(path.join(port.folder, 'cache')));
  if (portable) return true;
  port.env = port.env || {};
  let envChanged = false;
  if (launcher.dataDir && !port.env.LARP_DATA_DIR) { port.env.LARP_DATA_DIR = launcher.dataDir; envChanged = true; }
  if (launcher.cacheDir && !port.env.LARP_CACHE_DIR) { port.env.LARP_CACHE_DIR = launcher.cacheDir; envChanged = true; }
  if (launcher.resolution && !port.env.LARP_RESOLUTION) { port.env.LARP_RESOLUTION = launcher.resolution; envChanged = true; }
  if (firstRun && launcher.console) cfg.settings.console = launcher.console;
  return envChanged || Boolean(firstRun && launcher.console);
}

function findPort(portId) {
  const port = cfg.ports.find((p) => p.id === portId);
  if (!port) throw new Error(`Port desconocido: ${portId}`);
  return port;
}

/** Deja «port activo» apuntando a un port instalado (o a ninguno). */
function ensureActiveInstalled(c) {
  const current = cfg.activePortId ? cfg.ports.find((p) => p.id === cfg.activePortId) : null;
  if (current && detect.detectPort(current, c).installed) return;
  const first = cfg.ports.find((p) => detect.detectPort(p, c).installed);
  cfg.activePortId = first ? first.id : null;
}

function pickActiveAfterRemoval(removedId) {
  if (cfg.activePortId !== removedId) return;
  ensureActiveInstalled(ctx());
}

function savePort(payload) {
  if (!payload || typeof payload !== 'object') throw new Error('Datos de port no válidos.');
  const name = String(payload.name || '').trim();
  if (!name) throw new Error('El port necesita un nombre.');
  const consoleMode = ['arg', 'env', 'none'].includes(payload.consoleMode) ? payload.consoleMode : 'arg';
  if (consoleMode === 'env' && !String(payload.consoleEnv || '').trim()) {
    throw new Error('Si eliges «variable de entorno» para la consola, indica el nombre de la variable (ej. XCL_DEVICE_TYPE).');
  }
  const envCheck = configModule.validateEnv(payload.env || {});
  if (envCheck.errors.length) {
    const err = envCheck.errors[0];
    if (err.code === 'missing-name') throw new Error('Hay una variable de entorno con valor pero sin nombre.');
    throw new Error(`Nombre de variable de entorno inválido: «${err.key}». Usa letras, números y guion bajo, y no empieces por un número.`);
  }
  const c = ctx();
  let port;
  const existing = payload.id ? cfg.ports.find((p) => p.id === payload.id) : null;
  if (existing) {
    port = configModule.normalizePort(payload, existing);
    port.source = existing.source;
    port.catalogId = existing.catalogId;
    const index = cfg.ports.indexOf(existing);
    cfg.ports[index] = port;
  } else {
    const id = configModule.uniquePortId(cfg, name);
    port = configModule.normalizePort({
      ...payload,
      id,
      source: 'custom',
      catalogId: null,
      colors: paletteFor(id),
      monogram: String(payload.monogram || name.trim().slice(0, 1).toUpperCase()),
      envSuggestions: [],
      download: null,
      build: null,
      presets: [],
    }, null);
    if (!port) throw new Error('No se pudo crear el port: datos no válidos.');
    cfg.ports.push(port);
  }
  const result = detect.detectPort(port, c);
  if (result.installed) {
    if (!cfg.activePortId) cfg.activePortId = port.id;
  }
  save();
  return port;
}

function deletePort(portId) {
  const port = findPort(portId);
  cfg.ports = cfg.ports.filter((p) => p.id !== portId);
  if (port.catalogId && CATALOG_BY_ID[port.catalogId]) {
    if (!cfg.hiddenBuiltins.includes(port.catalogId)) cfg.hiddenBuiltins.push(port.catalogId);
  }
  pickActiveAfterRemoval(portId);
  save();
}

function restorePort(portId) {
  const entry = CATALOG_BY_ID[portId];
  if (!entry) throw new Error('Solo se pueden restablecer los ports incluidos en el catálogo.');
  const fresh = catalogPort(portId);
  const c = ctx();
  cfg.hiddenBuiltins = cfg.hiddenBuiltins.filter((id) => id !== portId);
  const index = cfg.ports.findIndex((p) => p.id === portId);
  if (index >= 0) cfg.ports[index] = fresh;
  else cfg.ports.push(fresh);
  detect.detectPort(fresh, c);
  ensureActiveInstalled(c);
  save();
  return fresh;
}

function addFromCatalog(catalogId) {
  const entry = CATALOG_BY_ID[catalogId];
  if (!entry) throw new Error('Port del catálogo desconocido.');
  cfg.hiddenBuiltins = cfg.hiddenBuiltins.filter((id) => id !== catalogId);
  if (!cfg.ports.some((p) => p.id === catalogId)) {
    const port = catalogPort(catalogId);
    detect.detectPort(port, ctx());
    cfg.ports.push(port);
  }
  if (!cfg.activePortId) {
    const det = detect.detectPort(cfg.ports.find((p) => p.id === catalogId), ctx());
    if (det.installed) cfg.activePortId = catalogId;
  }
  save();
}

function setActivePort(portId) {
  const port = findPort(portId);
  const det = detect.detectPort(port, ctx());
  if (!det.installed) {
    throw new Error(`${port.name} no está instalado todavía. Instálalo o ubica su carpeta antes de usarlo.`);
  }
  cfg.activePortId = portId;
  save();
}

function updateSettings(patch) {
  if (!patch || typeof patch !== 'object') return;
  const s = cfg.settings;
  if (['dark', 'light'].includes(patch.theme)) s.theme = patch.theme;
  if (['en', 'es'].includes(patch.language)) s.language = patch.language;
  if (typeof patch.accent === 'string' && configModule.ACCENTS.includes(patch.accent)) s.accent = patch.accent;
  if (typeof patch.minimizeOnLaunch === 'boolean') s.minimizeOnLaunch = patch.minimizeOnLaunch;
  if (typeof patch.confirmLaunch === 'boolean') s.confirmLaunch = patch.confirmLaunch;
  if (typeof patch.closeOnLaunch === 'boolean') s.closeOnLaunch = patch.closeOnLaunch;
  if (typeof patch.autoCheckUpdates === 'boolean') s.autoCheckUpdates = patch.autoCheckUpdates;
  if (['series-s', 'series-x'].includes(patch.console)) s.console = patch.console;
  applyNativeTheme();
  save();
}

function sameGamePath(a, b) {
  const norm = (value) => {
    const s = String(value || '').trim();
    if (!s) return '';
    const resolved = path.resolve(s);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return norm(a) === norm(b);
}

function saveGame(patch) {
  if (!patch || typeof patch !== 'object') throw new Error('Datos del juego no válidos.');
  const prevFolder = String(cfg.game.folder || '').trim();
  const prevExe = String(cfg.game.exe || '').trim();
  const next = { ...cfg.game };
  if (patch.name != null) {
    const name = String(patch.name).trim();
    if (!name) throw new Error('El juego necesita un nombre.');
    next.name = name;
  }
  if (patch.folder != null) next.folder = String(patch.folder).trim();
  if (patch.exe != null) next.exe = String(patch.exe).trim();
  if (patch.extraArgs != null) next.extraArgs = String(patch.extraArgs);
  if (patch.env != null) {
    const envCheck = configModule.validateEnv(patch.env);
    if (envCheck.errors.length) {
      const err = envCheck.errors[0];
      if (err.code === 'missing-name') throw new Error('Hay una variable de entorno con valor pero sin nombre.');
      throw new Error(`Nombre de variable de entorno inválido: «${err.key}». Usa letras, números y guion bajo, y no empieces por un número.`);
    }
    next.env = envCheck.env;
  }
  const folderChanged = patch.folder != null && !sameGamePath(next.folder, prevFolder);
  const exeChanged = patch.exe != null && !sameGamePath(next.exe, prevExe);

  // Si solo cambia la carpeta (el renderer reenvía el exe antiguo sin tocarlo),
  // se localiza el ejecutable dentro de la carpeta nueva en vez de exigir que
  // siga existiendo el antiguo.
  if (folderChanged && !exeChanged) {
    if (!next.folder) {
      next.exe = '';
    } else {
      if (!dirExists(next.folder)) throw new Error(`La carpeta del juego no existe: ${next.folder}`);
      const hit = detect.inspectGameFolder(next.folder);
      if (hit) {
        next.folder = hit.folder;
        next.exe = hit.exe;
      } else if (!next.exe || !fileExists(next.exe)) {
        throw new Error('No se encontró ningún ejecutable de juego dentro de esa carpeta.');
      }
    }
  }
  // Solo se valida la existencia cuando el usuario está fijando o cambiando la
  // ubicación; si solo edita nombre/argumentos/variables se guarda igualmente.
  if (next.exe && (exeChanged || folderChanged)) {
    if (!fileExists(next.exe)) throw new Error(`El ejecutable del juego no existe: ${next.exe}`);
    const dir = path.dirname(next.exe);
    const expectedRoot = path.basename(dir).toLowerCase() === 'game' ? path.dirname(dir) : dir;
    const folderProvided = patch.folder != null && String(patch.folder).trim() !== '';
    const exeProvided = patch.exe != null && String(patch.exe).trim() !== '';
    if (!next.folder) {
      next.folder = expectedRoot;
    } else {
      const rel = path.relative(next.folder, next.exe);
      const inside = rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
      if (!inside) {
        if (folderProvided && exeProvided) {
          // La carpeta y el ejecutable indicado no casan: buscamos el ejecutable dentro de la carpeta.
          const hit = detect.inspectGameFolder(next.folder);
          if (hit) {
            next.folder = hit.folder;
            next.exe = hit.exe;
          } else {
            throw new Error(`El ejecutable ${path.basename(next.exe)} no está dentro de la carpeta indicada (${next.folder}).`);
          }
        } else {
          next.folder = expectedRoot;
        }
      }
    }
  }
  const gameChanged = cfg.game.folder !== next.folder || cfg.game.exe !== next.exe;
  cfg.game = next;
  save();
  // El disco del juego o la pantalla pueden haber cambiado: reanalizamos en
  // segundo plano solo si cambió la ubicación del juego.
  if (gameChanged) refreshHardware().catch(() => {});
}

/**
 * Construye la orden de lanzamiento pasando por el puente de settings.ini de
 * VODKA/LarpCity. Con apply=false (vista previa) no toca disco ni config.
 */
function buildLaunchWithBridge({ port, game, settings, ctx, runId, apply }) {
  const hardware = cfg ? cfg.hardware : null;
  let spec = buildLaunchSpec({ port, game, settings, ctx, runId, hardware });
  if (!spec.ok || !larpSettings.isBridgePort(port)) return { spec, bridgeDataDir: '', changedConfig: false };
  const plan = larpSettings.planLaunch({ port, spec });
  if (!plan.applies) return { spec, bridgeDataDir: '', changedConfig: false };
  if (!apply) {
    if (plan.dropEnv.length) {
      const preview = buildLaunchSpec({ port, game, settings, ctx, runId, omitEnv: plan.dropEnv, hardware });
      if (preview.ok) spec = preview;
    }
    return { spec, bridgeDataDir: '', changedConfig: false };
  }
  const applied = larpSettings.applyPlan({ port, plan });
  if (!applied.ok) return { spec, bridgeDataDir: '', changedConfig: false };
  if (applied.dropEnv.length) {
    const filtered = buildLaunchSpec({ port, game, settings, ctx, runId, omitEnv: applied.dropEnv, hardware });
    if (filtered.ok) spec = filtered;
  }
  return { spec, bridgeDataDir: plan.dataDir || '', changedConfig: applied.changedConfig };
}

async function startLaunch(portId) {
  if (manager.getActive()) {
    const active = manager.getActive();
    throw new Error(`Ya hay una partida en ejecución (${active.portName}). Detenla antes de lanzar otro port.`);
  }
  const port = findPort(portId || cfg.activePortId);
  if (installing.has(port.id)) {
    throw new Error(`Espera a que termine la instalación o actualización de ${port.name} antes de lanzarlo.`);
  }
  if (modsBusyPorts.has(String(port.id))) {
    throw new Error(`Espera a que termine la operación de mods de ${port.name} antes de lanzarlo.`);
  }
  const c = ctx();
  const det = detect.detectPort(port, c);
  if (det.changed) save();
  const id = runId();
  const { spec, bridgeDataDir, changedConfig } = buildLaunchWithBridge({
    port,
    game: cfg.game,
    settings: cfg.settings,
    ctx: c,
    runId: id,
    apply: true,
  });
  if (changedConfig) save();
  if (!spec.ok) return { ok: false, errors: spec.errors };
  applyLaunchFiles({ port, entry: catalogEntryForPort(port), game: cfg.game, consoleId: cfg.settings.console });
  activeLarpBridge = null;
  repairPendingBindingsForPort(port);
  const run = manager.start(spec, { runId: id, portId: port.id, portName: port.name });
  startBindingsRescue(port);
  activeLarpBridge = bridgeDataDir ? { runId: id, portId: port.id, dataDir: bridgeDataDir } : null;
  return { ok: true, run };
}

/**
 * VODKA/LARP escribe `bindings.ini.new` y lo renombra sobre `bindings.ini`. Si
 * el rename falla (archivo en uso), VODKA no reintenta y deja el `.new`; este
 * vigilante lo aplica en cuanto se puede, también en caliente durante la partida
 * (VODKA recarga el bindings.ini externo en ~0,6 s).
 */
let bindingsRescue = null;

function stopBindingsRescue() {
  if (bindingsRescue) {
    clearInterval(bindingsRescue.timer);
    bindingsRescue = null;
  }
}

function bindingsTargetForPort(port) {
  try {
    const resolved = keybinds.resolveBindingsPath({ port, game: cfg.game, ctx: ctx() });
    if (!resolved.supported || !resolved.installed || !resolved.path) return '';
    return resolved.path;
  } catch {
    return '';
  }
}

function repairPendingBindingsForPort(port, minAgeMs = 0) {
  const target = bindingsTargetForPort(port);
  if (!target) return;
  try { keybinds.repairPendingBindings(target, { minAgeMs }); } catch { /* best-effort */ }
}

function startBindingsRescue(port) {
  stopBindingsRescue();
  const target = bindingsTargetForPort(port);
  if (!target) return;
  const timer = setInterval(() => {
    try { keybinds.repairPendingBindings(target); } catch { /* se reintenta en el siguiente sondeo */ }
  }, 400);
  if (timer.unref) timer.unref();
  bindingsRescue = { timer, target };
}

function setupManager() {
  manager = createRunnerManager({
    logsRoot: configModule.logsDir(),
    onStarted: (run) => {
      cfg.history.unshift({
        id: run.runId,
        runId: run.runId,
        portId: run.portId,
        portName: run.portName,
        startedAt: run.startedAt,
        endedAt: null,
        durationSec: 0,
        status: 'running',
        exitCode: null,
        pid: run.pid,
        processName: run.processName || '',
        logPath: run.logPath,
        commandLine: run.commandLine,
      });
      if (cfg.history.length > 250) cfg.history.length = 250;
      save();
      setTimeout(pushState, 30);
    },
    onEnded: (info) => {
      if (bindingsRescue) {
        try { keybinds.repairPendingBindings(bindingsRescue.target, { minAgeMs: 0 }); } catch { /* best-effort */ }
      }
      stopBindingsRescue();
      const entry = cfg.history.find((h) => (h.runId || h.id) === info.runId);
      if (entry) {
        entry.status = info.status;
        entry.endedAt = info.endedAt;
        entry.durationSec = info.durationSec;
        entry.exitCode = info.exitCode;
        recordPlaytime(entry);
      }
      // Si se jugó con VODKA/LarpCity, traer a la config de Paddock lo que se
      // cambiara en caliente con F10 (sin pisar cambios hechos en Paddock).
      if (entry && activeLarpBridge && activeLarpBridge.runId === info.runId) {
        const bridge = activeLarpBridge;
        activeLarpBridge = null;
        const bridgePort = cfg.ports.find((p) => p.id === bridge.portId);
        if (bridgePort) {
          try {
            larpSettings.pullFromIni({ port: bridgePort, dataDir: bridge.dataDir });
          } catch {
            /* no bloquear el final de la sesión */
          }
        }
      }
      save();
      pushState();
      pushEvent({ type: 'run:ended', entry: entry || info });
      try {
        if (Notification.isSupported()) {
          const statusLabel = info.status === 'stopped' ? 'detenida' : info.status === 'finished' ? 'terminada' : 'finalizada con error';
          const notification = new Notification({
            title: `Paddock · ${info.portName}`,
            body: `Sesión ${statusLabel} · duración ${formatDuration(info.durationSec)}`,
            silent: false,
          });
          notification.on('click', () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              if (mainWindow.isMinimized()) mainWindow.restore();
              mainWindow.show();
              mainWindow.focus();
            }
          });
          notification.show();
        }
      } catch {
        /* las notificaciones son opcionales */
      }
    },
  });
}

function tailFile(file, maxBytes = 96 * 1024) {
  let fd = null;
  try {
    fd = fs.openSync(file, 'r');
    const stat = fs.fstatSync(fd);
    const start = Math.max(0, stat.size - maxBytes);
    const length = stat.size - start;
    const buffer = Buffer.alloc(length);
    const bytesRead = length ? fs.readSync(fd, buffer, 0, length, start) : 0;
    // Si el log se truncó/rotó entre medias o el corte cae a mitad de un
    // carácter UTF-8, se descartan los bytes sobrantes o inválidos del inicio.
    let text = buffer.subarray(0, bytesRead).toString('utf8');
    if (start > 0) text = text.replace(/^\uFFFD+/, '');
    return { text, size: stat.size, path: file, exists: true };
  } catch {
    return { text: '', size: 0, path: file, exists: false };
  } finally {
    try { if (fd !== null) fs.closeSync(fd); } catch { /* ignorar */ }
  }
}

async function installPort(catalogId, { allowUnscanned = false } = {}) {
  if (installing.has(catalogId)) throw new Error('Ya se está instalando ese port.');
  if (modsBusyPorts.has(String(catalogId))) {
    throw new Error('Espera a que termine la operación de mods antes de instalar o actualizar el port.');
  }
  const entry = CATALOG_BY_ID[catalogId];
  if (!entry) throw new Error('Port del catálogo desconocido.');
  if (!entry.download) throw new Error(`${entry.name} no tiene una descarga automática disponible.`);
  const activeRun = manager ? manager.getActive() : null;
  if (activeRun && activeRun.portId === catalogId) {
    throw new Error(`Detén la partida de ${entry.name} antes de actualizarlo.`);
  }
  installing.add(catalogId);
  pushEvent({ type: 'install:progress', portId: catalogId, phase: 'start', percent: 0, message: 'Iniciando descarga…' });
  try {
    const c = ctx();
    // Si el port ya estaba instalado en otra carpeta (p. ej. C:\VODKA), sus
    // runtimes verificados se reutilizan para no volver a descargarlos.
    const previous = cfg.ports.find((p) => p.id === catalogId);
    const seedFrom = previous && previous.folder ? previous.folder : '';
    const result = await installer.installCatalogPort(entry, {
      targetDir: path.join(c.portsDir, catalogId),
      downloadsDir: path.join(configModule.dataDir(), 'downloads'),
      seedFrom,
      allowUnscanned: Boolean(allowUnscanned),
      onProgress: (progress) => pushEvent({ type: 'install:progress', ...progress }),
      assertCanCommit: () => {
        const active = manager ? manager.getActive() : null;
        if (active && active.portId === catalogId) {
          throw new Error(`Detén la partida de ${entry.name} antes de actualizarlo.`);
        }
      },
    });
    cfg.hiddenBuiltins = cfg.hiddenBuiltins.filter((id) => id !== catalogId);
    let port = cfg.ports.find((p) => p.id === catalogId);
    if (!port) {
      port = catalogPort(catalogId);
      cfg.ports.push(port);
    }
    port.folder = result.folder;
    port.exe = result.exe;
    port.installedVersion = result.version;
    port.installedFrom = { asset: result.asset, sha256: result.sha256, at: result.installedAt, scan: result.scan || null };
    if (!updatesState.cache) updatesState.cache = updates.defaultCache();
    updates.markInstalled(updatesState.cache, port.id, result.version, {
      tag: result.releaseTag || result.version,
      name: result.releaseName || '',
      notes: result.releaseNotes || '',
      htmlUrl: result.releaseUrl || '',
      publishedAt: result.publishedAt || null,
    });
    updates.saveCache(configModule.dataDir(), updatesState.cache);
    detect.detectPort(port, c);
    const currentActive = cfg.ports.find((p) => p.id === cfg.activePortId);
    if (!currentActive || !detect.detectPort(currentActive, c).installed) cfg.activePortId = port.id;
    save();
    pushState();
    pushUpdates();
    return { ok: true, result, portId: port.id };
  } catch (err) {
    pushEvent({ type: 'install:progress', portId: catalogId, phase: 'error', message: err.message });
    throw err;
  } finally {
    installing.delete(catalogId);
  }
}

function exportReport() {
  const c = ctx();
  const s = getState();
  const lines = [];
  lines.push('# Informe de diagnóstico de Paddock (Windows)');
  lines.push('');
  lines.push(`- Fecha: ${new Date().toLocaleString('es-ES')}`);
  lines.push(`- Versión: ${s.app.version}`);
  lines.push(`- Sistema: ${process.platform} ${process.arch} · ${process.getSystemVersion ? process.getSystemVersion() : ''}`);
  lines.push(`- Carpeta de datos: ${s.app.dataDir}`);
  lines.push(`- Carpeta de ports descargados: ${s.app.portsDir}`);
  lines.push('');
  lines.push('## Juego');
  lines.push(`- Nombre: ${s.game.name}`);
  lines.push(`- Carpeta: ${s.game.folder || '(sin configurar)'}`);
  lines.push(`- Ejecutable: ${s.game.exe || '(sin configurar)'} ${s.game.exists ? '✔' : '✘'}`);
  lines.push(`- Perfil de consola: ${s.game.console}`);
  lines.push('');
  lines.push('## Ports');
  for (const p of s.ports) {
    const pt = s.stats.playtime[p.id];
    const upd = p.update || {};
    lines.push(`- ${p.name} [${p.source}] · ${p.installed ? `instalado en ${p.folder} (${p.exePath})` : 'no detectado'}${p.isActive ? ' · ACTIVO' : ''} · jugado ${formatDuration(pt ? pt.seconds : 0)}${upd.latestVersion ? ` · última versión ${upd.latestVersion}${upd.updateAvailable ? ' (actualización disponible)' : ''}` : ''}`);
  }
  lines.push('');
  lines.push('## Apariencia y comportamiento');
  lines.push(`- Tema: ${s.settings.theme} · Acento: ${s.settings.accent}`);
  lines.push(`- Minimizar al lanzar: ${s.settings.minimizeOnLaunch} · Confirmar: ${s.settings.confirmLaunch} · Cerrar al lanzar: ${s.settings.closeOnLaunch}`);
  lines.push('');
  lines.push('## Historial (últimas 15 sesiones)');
  for (const h of s.history.slice(0, 15)) {
    lines.push(`- ${h.startedAt} · ${h.portName} · ${h.status} · ${formatDuration(h.durationSec || 0)}${h.exitCode != null ? ` · código ${h.exitCode}` : ''}`);
  }
  lines.push('');
  lines.push('## Últimas líneas del registro del port activo');
  const activePort = s.ports.find((p) => p.id === s.activePortId);
  if (activePort) {
    const log = tailFile(path.join(s.app.logsDir, activePort.id, 'launch.log'), 6000);
    lines.push('```');
    lines.push(log.text.trim() || '(sin registro)');
    lines.push('```');
  }
  const text = `${lines.join('\n')}\n`;
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const target = path.join(configModule.dataDir(), `diagnostico-${stamp}.md`);
  writeTextAtomic(target, text, { encoding: 'utf8' });
  return { path: target, text };
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

/** Abre una carpeta en el Explorador y convierte el fallo en error si lo hay. */
async function openPathOrThrow(target) {
  const err = await shell.openPath(target);
  if (err) throw new Error(`No se pudo abrir la carpeta: ${err}`);
  return { ok: true, path: target };
}

/** ¿La ruta pertenece a una ubicación conocida de Paddock o del juego? */
function isAllowedRevealTarget(target) {
  if (!target || typeof target !== 'string' || !fs.existsSync(target)) return false;
  const resolved = path.resolve(target);
  const roots = [configModule.dataDir(), configModule.logsDir(), ctx().portsDir];
  if (cfg.game && cfg.game.folder) roots.push(cfg.game.folder);
  if (cfg.game && cfg.game.exe && sameGamePath(resolved, cfg.game.exe)) return true;
  for (const port of cfg.ports || []) {
    if (port && port.folder) roots.push(port.folder);
  }
  return roots.some((root) => root && security.insideRoot(resolved, root));
}

function cleanDialogText(value, fallback, maxLength = 120) {
  if (typeof value !== 'string') return fallback;
  const cleaned = value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLength);
  return cleaned || fallback;
}

function registerIpc() {
  const handle = (channel, fn, { waitStartup = true } = {}) => {
    ipcMain.handle(channel, async (event, payload) => {
      try {
        const senderUrl = event && event.senderFrame ? event.senderFrame.url : '';
        if (!isAppUrl(senderUrl)) throw new Error('Origen no autorizado.');
        // Nada de la app se ejecuta hasta que termina el arranque en segundo plano,
        // salvo el primer estado optimista que pinta la ventana al instante.
        if (waitStartup) await startupReady;
        // Los handlers reciben siempre un objeto: evita errores crípticos de
        // destructuring si el renderer envía null/undefined o un tipo inesperado.
        const safePayload = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {};
        return await fn(safePayload);
      } catch (err) {
        return { __error: (err && err.message) || String(err) };
      }
    });
  };

  handle('app:getState', () => {
    if (!startupDone) setTimeout(startBootstrap, 60);
    return getState({ quick: !startupDone });
  }, { waitStartup: false });

  handle('launch:preview', (payload) => {
    const { portId, console: consoleId, port: portOverride } = payload || {};
    const existing = cfg.ports.find((p) => p.id === portId) || null;
    let port = existing;
    if (portOverride && typeof portOverride === 'object') {
      // Vista previa de cambios aún no guardados (editor de ports): se normaliza
      // la mezcla con el port existente para conservar metadatos del catálogo.
      port = configModule.normalizePort(
        { ...portOverride, id: (existing && existing.id) || portOverride.id || 'nuevo' },
        existing
      );
    } else if (!port) {
      port = cfg.ports.find((p) => p.id === portId) || null;
    }
    if (!port) return { ok: false, errors: ['Port desconocido.'] };
    const c = ctx();
    const { spec } = buildLaunchWithBridge({
      port,
      game: cfg.game,
      settings: { ...cfg.settings, console: consoleId || cfg.settings.console },
      ctx: c,
      apply: false,
    });
    return {
      ok: spec.ok,
      errors: spec.errors,
      commandLine: spec.commandLine,
      envOverrides: spec.envOverrides,
      cwd: spec.cwd,
      exe: spec.exe,
      args: spec.args,
      console: spec.console,
    };
  });

  handle('launch:start', async ({ portId }) => {
    const result = await startLaunch(portId);
    if (result.ok) {
      pushState();
      if (cfg.settings.closeOnLaunch) {
        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
        }, 900);
      } else if (cfg.settings.minimizeOnLaunch) {
        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
        }, 700);
      }
    }
    return result;
  });

  handle('launch:stop', async () => {
    await manager.stop();
    return { ok: true };
  });

  handle('ports:save', (payload) => {
    const kbPayload = payload && payload.keybinds;
    const prevExisting = payload && payload.id ? cfg.ports.find((p) => p.id === payload.id) : null;
    const prevIndex = prevExisting ? cfg.ports.indexOf(prevExisting) : -1;
    const prevActive = cfg.activePortId;
    let port;
    try {
      port = withConfigRollback(() => savePort(payload));
    } catch (err) {
      // savePort ya revierte cfg si save() falla.
      throw err;
    }
    if (kbPayload) {
      try {
        keybinds.writeForPort({ port, payload: kbPayload, game: cfg.game, ctx: ctx() });
      } catch (err) {
        // Si bindings.ini falla, no dejamos el puerto a medio guardar.
        if (prevExisting && prevIndex >= 0) cfg.ports[prevIndex] = prevExisting;
        else cfg.ports = cfg.ports.filter((p) => p.id !== port.id);
        cfg.activePortId = prevActive;
        try { save(); } catch { /* se propaga el error original de bindings */ }
        throw err;
      }
    }
    pushState();
    return { ok: true, port };
  });

  // Metadatos pesados del editor (opciones del catálogo) bajo demanda.
  handle('ports:editorMeta', ({ id } = {}) => {
    const port = cfg.ports.find((p) => p.id === id) || null;
    if (!port) throw new Error('Port desconocido.');
    return { ok: true, ...editorMetaFor(port) };
  });

  handle('ports:delete', ({ id }) => {
    withConfigRollback(() => deletePort(id));
    pushState();
    return { ok: true };
  });

  handle('ports:restore', ({ id }) => {
    withConfigRollback(() => restorePort(id));
    pushState();
    return { ok: true };
  });

  handle('ports:addFromCatalog', ({ id }) => {
    withConfigRollback(() => addFromCatalog(id));
    pushState();
    return { ok: true };
  });

  handle('ports:uninstall', ({ id } = {}) => {
    const port = findPort(id);
    if (manager && manager.getActive()) {
      throw new Error('Cierra la partida antes de desinstalar un port.');
    }
    if (installing.has(port.id)) {
      throw new Error('Espera a que termine la instalación o actualización antes de desinstalar el port.');
    }
    // Serializa con las operaciones de mods: no se desinstala un port mientras
    // se instala/activa un mod suyo ni al revés.
    return withModsLock(port.id, async () => {
      const current = findPort(port.id);
      if (manager && manager.getActive()) {
        throw new Error('Cierra la partida antes de desinstalar un port.');
      }
      if (installing.has(current.id)) {
        throw new Error('Espera a que termine la instalación o actualización antes de desinstalar el port.');
      }
      const c = ctx();
      const result = uninstall.uninstallPortFiles({
        cfg,
        portId: current.id,
        portsDir: c.portsDir,
        savesCtx: savesCtx(),
      });
      try { mods.forgetPort({ ctx: modsCtx(), portId: current.id }); } catch { /* limpieza best-effort */ }
      if (updatesState.cache && updatesState.cache.entries) {
        delete updatesState.cache.entries[current.id];
        updatesState.generation += 1;
        try { updates.saveCache(configModule.dataDir(), updatesState.cache); } catch { /* ignorar */ }
      }
      const catalogId = current.catalogId || (CATALOG_BY_ID[current.id] ? current.id : null);
      if (catalogId && CATALOG_BY_ID[catalogId]) {
        const fresh = catalogPort(catalogId);
        if (current.id !== catalogId) {
          fresh.id = current.id;
          fresh.catalogId = catalogId;
        }
        const index = cfg.ports.findIndex((p) => p.id === current.id);
        if (index >= 0) cfg.ports[index] = fresh;
        else cfg.ports.push(fresh);
      } else {
        cfg.ports = cfg.ports.filter((p) => p.id !== current.id);
      }
      pickActiveAfterRemoval(current.id);
      ensureActiveInstalled(c);
      save();
      pushState();
      pushUpdates();
      return { ok: true, id: current.id, name: current.name, folder: result.folder, backup: result.backup || null };
    });
  });

  handle('ports:setActive', ({ id }) => {
    withConfigRollback(() => setActivePort(id));
    pushState();
    return { ok: true };
  });

  handle('ports:detect', () => {
    const c = ctx();
    const result = withConfigRollback(() => {
      const game = detect.detectGame(cfg);
      const det = detect.detectAllPorts(cfg, c);
      const changed = Boolean(game.changed || det.changed);
      if (changed) save();
      return {
        ok: true,
        found: cfg.ports.filter((p) => det.results[p.id] && det.results[p.id].installed).map((p) => p.name),
        gameFound: game.found,
        changed,
      };
    });
    pushState();
    return result;
  });

  handle('ports:openOwnLauncher', async ({ id } = {}) => {
    const port = findPort(id);
    const info = publicPort(port, detect.detectPort(port, ctx()));
    if (!info.guiPath) throw new Error(`${port.name} no tiene un lanzador propio detectado en su carpeta.`);
    if (!port.folder || !security.insideRoot(info.guiPath, port.folder)) {
      throw new Error('El lanzador propio debe estar dentro de la carpeta del port.');
    }
    await new Promise((resolve, reject) => {
      let child;
      try {
        child = spawn(info.guiPath, [], { cwd: port.folder, detached: true, stdio: 'ignore', windowsHide: false });
      } catch (err) {
        reject(new Error(`No se pudo abrir el lanzador de ${port.name}: ${err.message}`));
        return;
      }
      child.once('error', (err) => reject(new Error(`No se pudo abrir el lanzador de ${port.name}: ${err.message}`)));
      child.once('spawn', () => {
        try { child.unref(); } catch { /* ignorar */ }
        resolve();
      });
    });
    return { ok: true };
  });

  handle('ports:openFolder', async ({ id } = {}) => {
    const port = findPort(id);
    const info = publicPort(port, detect.detectPort(port, ctx()));
    const target = info.exePath ? path.dirname(info.exePath) : port.folder;
    if (!dirExists(target)) throw new Error(`${port.name} todavía no tiene una carpeta válida.`);
    return openPathOrThrow(target);
  });

  handle('game:save', (patch) => {
    withConfigRollback(() => saveGame(patch));
    pushState();
    return { ok: true };
  });

  handle('detect:game', () => {
    const found = detect.findGameInstallations();
    return { ok: true, installations: found };
  });

  handle('runners:import', () => {
    const result = withConfigRollback(() => {
      const res = detect.importRunnersJson(cfg, cfg.game.folder);
      if (res.added.length) {
        detect.detectAllPorts(cfg, ctx());
        save();
      }
      return res;
    });
    pushState();
    return { ok: true, ...result };
  });

  handle('settings:save', (patch) => {
    withConfigRollback(() => updateSettings(patch));
    pushState();
    return { ok: true };
  });

  handle('catalog:install', async ({ id, allowUnscanned } = {}) => {
    const result = await installPort(id, { allowUnscanned: Boolean(allowUnscanned) });
    return result;
  });

  handle('security:scanStatus', () => security.scanStatus());

  // Actualizaciones de ports instalados ----------------------------------------
  handle('updates:check', async () => checkUpdates());
  handle('portwatch:refresh', async () => refreshPortwatch());

  handle('updates:notes', ({ portId } = {}) => {
    const port = cfg.ports.find((p) => p.id === portId);
    if (!port) throw new Error('Port desconocido.');
    const entry = catalogEntryForPort(port);
    const cached = updatesState.cache && updatesState.cache.entries ? updatesState.cache.entries[portId] : null;
    const details = updates.releaseDetails(port, entry, cached);
    if (!details) throw new Error('Todavía no hay información de versiones para este port. Pulsa «Buscar actualizaciones».');
    return { ok: true, portId: port.id, portName: port.name, ...details };
  });

  // Traducción de las notas de la versión al idioma de la interfaz (español).
  handle('updates:translate', async ({ portId, lang } = {}) => {
    const port = cfg.ports.find((p) => p.id === portId);
    if (!port) throw new Error('Port desconocido.');
    const target = typeof lang === 'string' && /^[a-z]{2}$/.test(lang) ? lang : 'es';
    const result = await updates.ensureTranslation(updatesState.cache, portId, target);
    if (result.translated && !result.cached) {
      updates.saveCache(configModule.dataDir(), updatesState.cache);
    }
    return { ok: true, portId, lang: target, ...result };
  });

  handle('logs:get', ({ portId, maxBytes } = {}) => {
    const port = cfg.ports.find((p) => p.id === portId);
    if (!port) return { exists: false, text: '', path: '' };
    const file = path.join(configModule.logsDir(), portId, 'launch.log');
    const bytes = Math.max(1024, Math.min(Number(maxBytes) || 96 * 1024, 512 * 1024));
    return tailFile(file, bytes);
  });

  // Partidas (saves) ------------------------------------------------------------
  handle('saves:overview', async () => ({ ok: true, ...(await saves.overviewAsync({ cfg, ctx: savesCtx() })) }));

  handle('saves:inspectSource', async ({ path: folder }) => {
    const found = await saves.locateSavesRootAsync(folder);
    if (!found || !found.files) return { ok: false, error: 'No se encontraron partidas en esa carpeta.' };
    return { ok: true, path: found.savesRoot, slots: found.slots, files: found.files, bytes: found.bytes, newest: found.newest };
  });

  handle('saves:import', (payload) => {
    assertNoActiveRunForSaves();
    const result = saves.importSaves({
      cfg, ctx: savesCtx(),
      portId: payload.portId, sourcePath: payload.sourcePath, sourceLabel: payload.sourceLabel || '',
    });
    return result;
  });

  handle('saves:backup', ({ portId, note }) => {
    assertNoActiveRunForSaves();
    return saves.backupPortSaves({ cfg, ctx: savesCtx(), portId, note: note || '' });
  });

  handle('saves:restore', ({ portId, backupId }) => {
    assertNoActiveRunForSaves();
    return saves.restoreBackup({ cfg, ctx: savesCtx(), portId, backupId });
  });

  handle('saves:repair', ({ portId }) => {
    assertNoActiveRunForSaves();
    return saves.repairPortSaves({ cfg, ctx: savesCtx(), portId });
  });

  handle('saves:deleteBackup', ({ portId, backupId } = {}) => {
    findPort(portId);
    return saves.deleteBackup({ ctx: savesCtx(), portId, backupId });
  });

  handle('saves:clear', ({ portId }) => {
    assertNoActiveRunForSaves();
    return saves.clearPortSaves({ cfg, ctx: savesCtx(), portId });
  });

  handle('saves:backups', ({ portId } = {}) => {
    findPort(portId);
    return { ok: true, backups: saves.listBackups(savesCtx(), portId) };
  });

  handle('saves:openFolder', async ({ portId } = {}) => {
    const res = saves.openSavesFolder({ cfg, ctx: savesCtx(), portId });
    await openPathOrThrow(res.savesDir);
    return res;
  });

  // Mods ---------------------------------------------------------------------
  handle('mods:state', async ({ portId } = {}) => {
    const c = modsCtx();
    const idx = await mods.ensureIndex(c);
    return { ok: true, ...mods.overview({ cfg, ctx: c, indexData: idx, portId: portId || '' }) };
  });

  handle('mods:refreshIndex', async () => {
    const c = modsCtx();
    const idx = await mods.ensureIndex(c, { force: true });
    return {
      ok: Boolean(idx.index), error: idx.error || '', stale: Boolean(idx.stale),
      fetchedAt: idx.fetchedAt || null, count: idx.index ? idx.index.mods.length : 0,
    };
  });

  handle('mods:library', async ({ portId } = {}) => {
    const c = modsCtx();
    const idx = await mods.ensureIndex(c);
    return { ok: true, ...mods.library({ cfg, ctx: c, indexData: idx, portId: portId || cfg.activePortId || '' }) };
  });

  handle('mods:detail', async ({ portId, id } = {}) => {
    const c = modsCtx();
    const idx = await mods.ensureIndex(c);
    return { ok: true, mod: mods.detail({ cfg, ctx: c, indexData: idx, portId: portId || cfg.activePortId || '', id }) };
  });

  handle('mods:translate', async ({ texts } = {}) => {
    const c = modsCtx();
    const safe = {};
    for (const [key, value] of Object.entries(texts && typeof texts === 'object' ? texts : {})) {
      if (typeof value === 'string' && value.trim()) safe[String(key)] = value;
    }
    const translated = await mods.translateTexts({ ctx: c, texts: safe });
    return { ok: true, texts: translated };
  });

  handle('mods:install', async ({ portId, id } = {}) => withModsLock(portId, async () => {
    assertNoActiveRunForMods();
    const port = findPort(portId);
    if (!port) throw new Error('Port desconocido.');
    const c = modsCtx();
    const idx = await mods.ensureIndex(c);
    const result = await mods.installCommunityMod({
      ctx: c, port, indexData: idx, id,
      onProgress: (p) => pushEvent({ type: 'mods:progress', ...p }),
    });
    if (result && result.state) delete result.state;
    return result;
  }));

  handle('mods:pickLocal', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: uiText('Elegir mod para instalar', 'Choose mod to install'),
      buttonLabel: uiText('Elegir mod', 'Choose mod'),
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: uiText('Mods (ZIP, DLL, ASI, scripts, configuración)', 'Mods (ZIP, DLL, ASI, scripts, configuration)'), extensions: ['zip', 'dll', 'asi', 'luau', 'lua', 'ini', 'cfg', 'json', 'txt', 'toml', 'xml', 'png', 'jpg', 'jpeg', 'webp', 'dds', 'wav', 'ogg', 'mp3', 'pak'] },
        { name: uiText('Todos los archivos', 'All files'), extensions: ['*'] },
      ],
    });
    if (res.canceled || !res.filePaths || !res.filePaths.length) return { ok: true, canceled: true, files: [] };
    return { ok: true, canceled: false, files: res.filePaths };
  });

  handle('mods:installLocal', async ({ portId, files, allowUnscanned } = {}) => withModsLock(portId, async () => {
    assertNoActiveRunForMods();
    const port = findPort(portId);
    if (!port) throw new Error('Port desconocido.');
    const c = modsCtx();
    const idx = await mods.ensureIndex(c);
    const result = await mods.installLocalMod({
      ctx: c, port, files: Array.isArray(files) ? files : [], allowUnscanned: Boolean(allowUnscanned),
      deps: { indexData: idx },
      onProgress: (p) => pushEvent({ type: 'mods:progress', ...p }),
    });
    if (result && result.state) delete result.state;
    return result;
  }));

  handle('mods:setEnabled', async ({ portId, key, enabled } = {}) => withModsLock(portId, async () => {
    assertNoActiveRunForMods();
    const port = findPort(portId);
    if (!port) throw new Error('Port desconocido.');
    const c = modsCtx();
    const idx = await mods.ensureIndex(c);
    return mods.setModEnabled({ ctx: c, port, indexData: idx, key, enabled });
  }));

  handle('mods:uninstall', async ({ portId, key } = {}) => withModsLock(portId, async () => {
    assertNoActiveRunForMods();
    const port = findPort(portId);
    if (!port) throw new Error('Port desconocido.');
    const c = modsCtx();
    const idx = await mods.ensureIndex(c);
    return mods.uninstallMod({ ctx: c, port, indexData: idx, key });
  }));

  handle('mods:toggleExternal', async ({ portId, key, enabled } = {}) => withModsLock(portId, async () => {
    assertNoActiveRunForMods();
    const port = findPort(portId);
    if (!port) throw new Error('Port desconocido.');
    const c = modsCtx();
    const idx = await mods.ensureIndex(c);
    return mods.setExternalEnabled({ ctx: c, port, indexData: idx, key, enabled });
  }));

  handle('mods:adopt', async ({ portId, id } = {}) => withModsLock(portId, async () => {
    assertNoActiveRunForMods();
    const port = findPort(portId);
    if (!port) throw new Error('Port desconocido.');
    const c = modsCtx();
    const idx = await mods.ensureIndex(c);
    return mods.adoptExternalMod({ ctx: c, port, indexData: idx, id });
  }));

  handle('mods:openFolder', async ({ portId } = {}) => {
    const port = findPort(portId);
    if (!port) throw new Error('Port desconocido.');
    const c = modsCtx();
    const idx = await mods.ensureIndex(c);
    const pc = mods.resolvePortContext(port, idx.index, c);
    if (!pc.installed) throw new Error(pc.error || 'El port no está instalado.');
    fs.mkdirSync(pc.modsDir, { recursive: true });
    await openPathOrThrow(pc.modsDir);
    return { ok: true, path: pc.modsDir };
  });

  handle('history:clear', () => {
    withConfigRollback(() => {
      cfg.history = cfg.history.filter((h) => h.status === 'running');
      save();
    });
    pushState();
    return { ok: true };
  });

  handle('app:exportReport', () => {
    const report = exportReport();
    shell.showItemInFolder(report.path);
    return { ok: true, path: report.path };
  });

  // Exportar / importar la configuración completa (copia de seguridad o migrar de PC).
  handle('config:export', async () => {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: uiText('Exportar configuración de Paddock', 'Export Paddock configuration'),
      defaultPath: path.join(app.getPath('documents'), `paddock-config-${new Date().toISOString().slice(0, 10)}.json`),
      filters: [{ name: uiText('Configuración de Paddock (JSON)', 'Paddock configuration (JSON)'), extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { ok: true, canceled: true };
    const payload = {
      exportedBy: 'Paddock',
      exportedAt: new Date().toISOString(),
      appVersion: app.getVersion(),
      config: configModule.configForStorage(cfg),
    };
    writeTextAtomic(res.filePath, `${JSON.stringify(payload, null, 2)}\n`, { encoding: 'utf8' });
    return { ok: true, canceled: false, path: res.filePath };
  });

  handle('config:import', async () => {
    if (manager && manager.getActive()) {
      throw new Error('Detén la partida en curso antes de importar una configuración.');
    }
    if (installing.size) {
      throw new Error('Espera a que termine la instalación o actualización en curso antes de importar una configuración.');
    }
    if (modsBusyPorts.size) {
      throw new Error('Espera a que termine la operación de mods en curso antes de importar una configuración.');
    }
    const res = await dialog.showOpenDialog(mainWindow, {
      title: uiText('Importar configuración de Paddock', 'Import Paddock configuration'),
      filters: [{ name: uiText('Configuración de Paddock (JSON)', 'Paddock configuration (JSON)'), extensions: ['json'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths.length) return { ok: true, canceled: true };
    let doc;
    try {
      doc = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
    } catch {
      throw new Error('El archivo elegido no es un JSON válido.');
    }
    const raw = doc && typeof doc === 'object' && !Array.isArray(doc)
      && doc.config && typeof doc.config === 'object' && !Array.isArray(doc.config)
      ? doc.config : doc;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)
      || (!Array.isArray(raw.ports) && (!raw.settings || typeof raw.settings !== 'object'))) {
      throw new Error('El archivo no parece una configuración de Paddock.');
    }
    const prevCfg = cfg;
    const prevBridge = activeLarpBridge;
    cfg = configModule.normalizeConfig(raw);
    activeLarpBridge = null;
    try {
      const c = ctx();
      detect.detectGame(cfg);
      detect.detectAllPorts(cfg, c);
      save();
    } catch (err) {
      // Si falla la detección/escritura no dejamos la app con una config a medias.
      cfg = prevCfg;
      activeLarpBridge = prevBridge;
      throw err;
    }
    configGeneration += 1;
    applyNativeTheme();
    pushState();
    return { ok: true, canceled: false, ports: cfg.ports.length, activePortId: cfg.activePortId };
  });

  handle('app:openPath', async ({ which } = {}) => {
    const map = {
      data: configModule.dataDir(),
      logs: configModule.logsDir(),
      ports: ctx().portsDir,
      home: HOME,
    };
    const target = map[which];
    if (!target) throw new Error('Ruta desconocida.');
    fs.mkdirSync(target, { recursive: true });
    return openPathOrThrow(target);
  });

  handle('app:reveal', ({ target } = {}) => {
    if (!isAllowedRevealTarget(target)) throw new Error('Ruta no permitida.');
    shell.showItemInFolder(path.resolve(target));
    return { ok: true };
  });

  handle('app:reset', async () => {
    if (manager && manager.getActive()) {
      throw new Error('Detén la partida en curso antes de restablecer Paddock.');
    }
    if (installing.size) {
      throw new Error('Espera a que termine la instalación o actualización en curso antes de restablecer Paddock.');
    }
    if (modsBusyPorts.size) {
      throw new Error('Espera a que termine la operación de mods en curso antes de restablecer Paddock.');
    }
    activeLarpBridge = null;
    cfg = configModule.resetConfig();
    configGeneration += 1;
    applyNativeTheme();
    detect.detectGame(cfg);
    detect.importRunnersJson(cfg, cfg.game.folder);
    detect.detectAllPorts(cfg, ctx());
    save();
    updatesState.generation += 1;
    const freshCache = updates.defaultCache();
    if (updatesState.cache && typeof updatesState.cache === 'object') {
      updatesState.cache.version = freshCache.version;
      updatesState.cache.checkedAt = freshCache.checkedAt;
      updatesState.cache.entries = freshCache.entries;
    } else {
      updatesState.cache = freshCache;
    }
    try { fs.rmSync(updates.cachePath(configModule.dataDir()), { force: true }); } catch { /* ignorar */ }
    await refreshHardware({ broadcast: false }).catch(() => {});
    pushState();
    pushUpdates();
    return { ok: true };
  });

  handle('hardware:refresh', async () => {
    const result = await refreshHardware();
    return { ok: Boolean(result && result.detected), hardware: cfg.hardware };
  });

  handle('advisor:estimate', (payload) => {
    const hw = cfg.hardware && cfg.hardware.detected ? cfg.hardware : null;
    if (!hw) return { ready: false, results: [], fg: null, recommended: null };
    const recommended = advisor.recommendOptions(hw);
    const p = payload || {};
    // Opciones base (sin Frame Generation): las estimaciones principales son
    // siempre de fotogramas reales.
    const options = {
      console: p.console ? p.console : recommended.console,
      rt: p.rt !== undefined ? Boolean(p.rt) : recommended.rt,
      upscaler: p.upscaler ? p.upscaler : recommended.upscaler,
      quality: p.quality ? p.quality : recommended.quality,
      resolution: p.resolution ? p.resolution : recommended.resolution,
    };
    const fgSettings = {
      on: p.fg !== undefined ? Boolean(p.fg) : true,
      mode: p.fgMode || 'auto',
      mult: p.fgMult || '2x',
    };
    const results = advisor.estimateAll(cfg.ports, hw, { ...options, fg: false });
    const fgResults = advisor.estimateAll(cfg.ports, hw, {
      ...options,
      fg: fgSettings.on,
      fgMode: fgSettings.mode,
      fgMult: fgSettings.mult,
    });
    return {
      ready: true,
      options,
      recommended,
      results,
      fg: { settings: fgSettings, results: fgResults },
    };
  });

  handle('shell:openExternal', async ({ url }) => {
    if (!/^https?:\/\//i.test(String(url || ''))) throw new Error('Solo se pueden abrir enlaces http(s).');
    await shell.openExternal(url);
    return { ok: true };
  });

  // Diálogos nativos ---------------------------------------------------------
  handle('dialog:pickFolder', async (payload) => {
    const title = cleanDialogText(payload.title, uiText('Elige una carpeta', 'Choose a folder'));
    const rawDefault = cleanDialogText(payload.defaultPath, '', 520);
    const defaultPath = rawDefault && path.isAbsolute(rawDefault)
      ? rawDefault
      : (cfg.game.folder || ctx().portsDir || undefined);
    const res = await dialog.showOpenDialog(mainWindow, {
      title,
      defaultPath,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    return { canceled: false, path: res.filePaths[0] };
  });

  handle('dialog:gameFolder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: uiText('Elige la carpeta del juego', 'Choose the game folder'),
      defaultPath: cfg.game.folder || 'D:\\Games',
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const picked = res.filePaths[0];
    const hit = detect.inspectGameFolder(picked);
    return {
      canceled: false,
      folder: hit ? hit.folder : picked,
      exe: hit ? hit.exe : '',
      name: hit ? hit.name : path.basename(picked),
    };
  });

  handle('dialog:gameExe', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: uiText('Elige el ejecutable del juego', 'Choose the game executable'),
      defaultPath: cfg.game.exe || cfg.game.folder || 'D:\\Games',
      filters: [{ name: uiText('Ejecutables', 'Executables'), extensions: ['exe'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const exe = path.resolve(res.filePaths[0]);
    const dir = path.dirname(exe);
    const folder = path.basename(dir).toLowerCase() === 'game' ? path.dirname(dir) : dir;
    return { canceled: false, folder, exe };
  });

  handle('dialog:portFolder', async ({ portId }) => {
    const port = cfg.ports.find((p) => p.id === portId) || { folder: '' };
    const res = await dialog.showOpenDialog(mainWindow, {
      title: uiText('Elige la carpeta del port', 'Choose the port folder'),
      defaultPath: port.folder || ctx().portsDir,
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const folder = res.filePaths[0];
    const found = detect.resolveExeInFolder(folder, port) || detect.guessExeInFolder(folder);
    return { canceled: false, folder, found: Boolean(found), exe: found ? found.rel : '' };
  });

  handle('dialog:portExe', async ({ folder }) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: uiText('Elige el ejecutable del port', 'Choose the port executable'),
      defaultPath: folder || ctx().portsDir,
      filters: [{ name: uiText('Ejecutables', 'Executables'), extensions: ['exe', 'bat', 'cmd'] }],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths.length) return { canceled: true };
    const full = path.resolve(res.filePaths[0]);
    let exe = full;
    if (folder) {
      const rel = path.relative(folder, full);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) exe = rel;
    }
    return { canceled: false, exe };
  });

  ipcMain.on('trace:mark', (event, label) => {
    if (!event || !event.senderFrame || !isAppUrl(event.senderFrame.url)) return;
    trace(`renderer.${label || 'mark'}`);
  });

  // Controles de la ventana sin marco (Windows) ---------------------------------
  // No esperan al arranque en segundo plano: cerrar/minimizar debe responder
  // siempre, incluso si la detección inicial tarda (disco lento/red).
  handle('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
    return { ok: true };
  }, { waitStartup: false });
  handle('window:toggle-maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return { ok: false, maximized: false };
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return { ok: true, maximized: mainWindow.isMaximized() };
  }, { waitStartup: false });
  handle('window:close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
    return { ok: true };
  }, { waitStartup: false });
  handle('window:is-maximized', () => ({
    maximized: Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized()),
  }), { waitStartup: false });

  // (La barra de título superpuesta de Windows ya no se usa: la ventana es sin
  // marco y los controles son propios; ver window:* arriba).
}

// ---------------------------------------------------------------------------
// Ventana
// ---------------------------------------------------------------------------

function createWindow() {
  const bounds = cfg.settings.windowBounds;
  // En pantallas más pequeñas que el tamaño ideal, la ventana se adapta al área útil.
  const work = screen.getPrimaryDisplay().workAreaSize;
  const wantWidth = (bounds && bounds.width >= 1100) ? bounds.width : 1440;
  const wantHeight = (bounds && bounds.height >= 660) ? bounds.height : 920;
  const options = {
    width: Math.min(wantWidth, Math.max(900, work.width - 24)),
    height: Math.min(wantHeight, Math.max(600, work.height - 24)),
    minWidth: Math.min(1040, work.width),
    minHeight: Math.min(650, work.height),
    // La ventana se muestra al instante con el color de fondo del tema: la
    // interfaz pinta encima unos milisegundos después, sin esperar a ready-to-show.
    show: true,
    backgroundColor: cfg.settings.theme === 'light' ? '#eef1f8' : '#080b14',
    title: 'Paddock',
    icon: appIconPath(),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      webgl: false,
      zoomFactor: UI_ZOOM_FACTOR,
    },
  };
  if (bounds && Number.isFinite(bounds.x) && Number.isFinite(bounds.y)) {
    // Solo restauramos la posición si la ventana sigue siendo visible en algún monitor
    // (p. ej. tras desconectar una segunda pantalla).
    try {
      const displays = screen.getAllDisplays();
      const visible = displays.some((d) => {
        const a = d.workArea;
        return bounds.x < a.x + a.width && bounds.x + (Number(bounds.width) || 0) > a.x
          && bounds.y < a.y + a.height && bounds.y + (Number(bounds.height) || 0) > a.y;
      });
      if (visible) {
        options.x = bounds.x;
        options.y = bounds.y;
      }
    } catch {
      /* sin información de pantallas: posición por defecto */
    }
  }
  if (process.platform === 'win32') {
    // Ventana sin marco nativo: los botones de minimizar, maximizar y cerrar
    // son propios (HTML/CSS) y se integran con el diseño, sin el recuadro
    // opaco que dibujaba la barra de título superpuesta de Windows.
    options.frame = false;
  }
  trace('createWindow.begin');
  mainWindow = new BrowserWindow(options);
  if (process.platform === 'win32') {
    const icon = nativeImage.createFromPath(appIconPath());
    if (!icon.isEmpty() && typeof mainWindow.setIcon === 'function') mainWindow.setIcon(icon);
  }
  mainWindow.setMenuBarVisibility(false);
  mainWindow.webContents.once('dom-ready', () => trace('renderer.dom_ready'));
  mainWindow.webContents.once('did-finish-load', () => trace('renderer.did_finish_load'));
  mainWindow.loadFile(APP_INDEX_FILE);
  trace('createWindow.loadFile_called');
  trace('window.shown', 'show:true inmediato');
  if (bounds && bounds.maximized) mainWindow.maximize();

  const notifyWindowState = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    mainWindow.webContents.send('paddock:event', { type: 'window:state', maximized: mainWindow.isMaximized() });
  };
  mainWindow.on('maximize', notifyWindowState);
  mainWindow.on('unmaximize', notifyWindowState);

  mainWindow.on('close', () => {
    try {
      if (cfg) {
        const maximized = mainWindow.isMaximized();
        cfg.settings.windowBounds = { ...mainWindow.getNormalBounds(), maximized };
        configModule.saveConfig(cfg);
      }
    } catch {
      /* no bloquear el cierre */
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    // Solo puede navegarse al propio index.html de la app; cualquier otro
    // archivo local o URL externa se bloquea (los enlaces http(s) se abren fuera).
    if (!isAppUrl(url)) {
      event.preventDefault();
      if (/^https?:\/\//i.test(url)) shell.openExternal(url).catch(() => {});
    }
  });

  if (process.env.PADDOCK_DEVTOOLS === '1') mainWindow.webContents.openDevTools({ mode: 'detach' });
}

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------

// Arranque en dos fases: la ventana se crea en cuanto se lee config.json; la
// detección de juego/ports, la reconciliación de sesiones y la sincronización
// con VODKA/settings.ini terminan justo después sin retrasar la ventana.
let startupReady = Promise.resolve();
let startupResolve = null;
let bootstrapStarted = false;

/**
 * Arranque en segundo plano. Se lanza después de servir el primer estado
 * optimista a la ventana: así la interfaz aparece al instante aunque el disco
 * esté frío tras encender el PC. Al terminar se difunde el estado real.
 */
function startBootstrap() {
  if (bootstrapStarted) return;
  bootstrapStarted = true;
  setImmediate(async () => {
    try {
      await completeBootstrap();
      trace('bootstrap.done');
    } catch (err) {
      trace('bootstrap.error', (err && err.message) || String(err));
    } finally {
      startupDone = true;
      if (startupResolve) startupResolve();
    }
    setTimeout(() => pushState(), 0);
    scheduleDeferredGameScan();
    // El hardware se guarda en la configuración: solo se analiza en segundo
    // plano la primera vez (o si el análisis tiene más de 7 días). Se retrasa
    // para no competir por CPU/disco con el arranque del sistema.
    if (!hardwareIsFresh()) {
      setTimeout(() => { refreshHardware().catch(() => {}); }, 2500);
    }
    // Al iniciar se buscan versiones nuevas de los ports instalados en segundo
    // plano, sin retrasar la ventana. Se puede desactivar en Ajustes o con
    // PADDOCK_NO_UPDATE_CHECK=1.
    if (cfg.settings.autoCheckUpdates !== false && process.env.PADDOCK_NO_UPDATE_CHECK !== '1') {
      setTimeout(() => { checkUpdates().catch(() => {}); }, 3200);
    }
    // Progreso se recarga al iniciar (una sola vez; después, solo con el botón).
    if (process.env.PADDOCK_NO_PORTWATCH_FETCH !== '1') {
      setTimeout(() => { refreshPortwatch(); }, 700);
    }
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  trace('app.module_loaded', `packaged=${app.isPackaged}`);
  app.whenReady().then(() => {
    trace('app.whenReady');
    Menu.setApplicationMenu(null);
    hardenSession();
    setupManager();
    loadInitialConfig();
    trace('config.loaded');
    registerIpc();
    startupReady = new Promise((resolve) => { startupResolve = resolve; });
    createWindow();
    // El arranque en segundo plano se lanza en cuanto la interfaz pide su
    // primer estado (para que reciba el estado optimista y pinte); este
    // temporizador es solo una red de seguridad si el renderer no lo pide.
    setTimeout(startBootstrap, 1500);
  });

  app.on('before-quit', () => {
    if (manager) manager.shutdown();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });
}

module.exports = { getState };
