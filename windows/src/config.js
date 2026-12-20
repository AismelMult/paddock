'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { CATALOG, CATALOG_BY_ID, catalogPort, paletteFor } = require('./catalog');
const { deepClone, readJsonFile, writeTextAtomic, writeJsonAtomic, slugify } = require('./util');

function dataDir() {
  if (process.env.PADDOCK_DATA_DIR) return path.resolve(process.env.PADDOCK_DATA_DIR);
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(appData, 'paddock');
}

function configPath() {
  return path.join(dataDir(), 'config.json');
}

function logsDir() {
  return path.join(dataDir(), 'logs');
}

/** Carpeta raíz de Paddock (D:\paddock en una instalación normal). */
function paddockHome(appRoot) {
  if (process.env.PADDOCK_DATA_DIR) return dataDir();
  if (appRoot) {
    const parent = path.dirname(appRoot);
    try {
      const entries = fs.readdirSync(parent);
      if (entries.includes('paddock') || entries.includes('windows')) return parent;
    } catch {
      /* sin permiso: seguimos */
    }
  }
  return dataDir();
}

function portsDir(appRoot) {
  if (process.env.PADDOCK_DATA_DIR) return path.join(dataDir(), 'ports');
  return path.join(paddockHome(appRoot), 'ports');
}

const DEFAULT_SETTINGS = {
  language: 'en',
  theme: 'dark',
  accent: 'vice',
  minimizeOnLaunch: true,
  confirmLaunch: false,
  closeOnLaunch: false,
  autoCheckUpdates: true,
  console: 'series-s',
  windowBounds: null,
};
const ACCENTS = ['vice', 'ocean', 'violet', 'lime'];

function defaultPort(id) {
  return catalogPort(id);
}

function defaultConfig() {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    game: { name: 'Grand Theft Auto VI', folder: '', exe: '', extraArgs: '', env: {} },
    activePortId: null,
    hiddenBuiltins: [],
    integrations: [],
    ports: CATALOG.map((entry) => defaultPort(entry.id)),
    history: [],
    playtime: {},
  };
}

/**
 * Tiempo jugado acumulado por port (`{ [portId]: { seconds, sessions, lastPlayedAt } }`).
 * Si la configuración es anterior y no trae `playtime`, se calcula a partir del
 * historial (sesiones ya terminadas) para no perder lo ya jugado.
 */
function normalizePlaytime(value, history) {
  const out = {};
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [portId, raw] of Object.entries(value)) {
      if (!portId || DANGEROUS_KEYS.has(portId) || !raw || typeof raw !== 'object') continue;
      const seconds = Math.max(0, Math.round(Number(raw.seconds) || 0));
      const sessions = Math.max(0, Math.round(Number(raw.sessions) || 0));
      const lastPlayedAt = raw.lastPlayedAt && Number.isFinite(Date.parse(raw.lastPlayedAt)) ? String(raw.lastPlayedAt) : null;
      out[String(portId)] = { seconds, sessions, lastPlayedAt };
    }
    return out;
  }
  for (const h of (Array.isArray(history) ? history : [])) {
    if (!h || !h.portId || h.status === 'running') continue;
    const key = String(h.portId);
    if (DANGEROUS_KEYS.has(key)) continue;
    const cur = out[key] || (out[key] = { seconds: 0, sessions: 0, lastPlayedAt: null });
    cur.seconds += Math.max(0, Math.round(Number(h.durationSec) || 0));
    cur.sessions += 1;
    const started = h.startedAt && Number.isFinite(Date.parse(h.startedAt)) ? h.startedAt : null;
    if (started && (!cur.lastPlayedAt || Date.parse(started) > Date.parse(cur.lastPlayedAt))) cur.lastPlayedAt = started;
  }
  return out;
}

const ENV_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function normalizeEnv(value) {
  const out = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, val] of Object.entries(value)) {
    const name = String(key).trim();
    if (!name || DANGEROUS_KEYS.has(name) || !ENV_NAME_RE.test(name)) continue;
    out[name] = val == null ? '' : String(val);
  }
  return out;
}

/**
 * Valida variables de entorno con la misma regla estricta en toda la app.
 * Devuelve { env, errors } sin lanzar para que cada handler decida el mensaje.
 */
function validateEnv(value) {
  const env = {};
  const errors = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { env, errors };
  for (const [rawKey, rawVal] of Object.entries(value)) {
    const key = String(rawKey).trim();
    if (!key) {
      if (String(rawVal == null ? '' : rawVal).trim() !== '') errors.push({ code: 'missing-name' });
      continue;
    }
    if (DANGEROUS_KEYS.has(key) || !ENV_NAME_RE.test(key)) {
      errors.push({ code: 'invalid-name', key: String(rawKey) });
      continue;
    }
    env[key] = rawVal == null ? '' : String(rawVal);
  }
  return { env, errors };
}

const SAFE_PORT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const RESERVED_PORT_IDS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Id seguro para usar como clave JSON y como nombre de carpeta/archivo
 * (logs, copias de partidas, estado de mods). Evita rutas con «..», barras o
 * claves que contaminan prototipos.
 */
function isValidPortId(value) {
  if (typeof value !== 'string') return false;
  return SAFE_PORT_ID_RE.test(value) && !RESERVED_PORT_IDS.has(value);
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Campos que normaliza `normalizePort`; el resto se conserva tal cual de `raw`. */
const NORMALIZED_PORT_KEYS = new Set([
  'id', 'catalogId', 'source', 'name', 'tagline', 'description', 'monogram', 'colors',
  'folder', 'exe', 'exeCandidates', 'args', 'presetArgs', 'consoleMode', 'consoleEnv',
  'env', 'larpSynced', 'presets', 'presetApplied', 'repo', 'notes', 'envSuggestions',
  'download', 'build', 'guiExe', 'ownGui', 'license', 'icon', 'win', 'options',
  'optionsNote', 'workDir', 'saveDir', 'installedVersion', 'installedFrom',
]);

function plainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizePort(raw, existing = null) {
  if (!plainObject(raw)) return null;
  const id = String(raw.id || '').trim() || (existing && existing.id);
  if (!isValidPortId(id)) return null;
  const catalogEntry = CATALOG_BY_ID[id] || (raw.catalogId && CATALOG_BY_ID[raw.catalogId]) || null;
  const base = existing ? deepClone(existing) : (catalogEntry ? defaultPort(catalogEntry.id) : null);
  const source = raw.source || (base && base.source) || (catalogEntry ? 'builtin' : 'custom');
  const colors = Array.isArray(raw.colors) && raw.colors.length >= 2 && !existing
    ? raw.colors.slice(0, 2)
    : (base && base.colors) || paletteFor(id);
  const name = String(raw.name != null ? raw.name : (base && base.name) || id).trim() || id;
  // 1) Plantilla base (catálogo o port existente) y 2) campos extra de `raw`
  //    que normalizePort no conoce (saveDataDirs, folderCandidates, launchFiles,
  //    installedVersion, installedFrom, saveNote…): así no se pierde nada al
  //    recargar config.json ni al guardar desde el editor.
  const port = { ...(base || {}) };
  for (const [key, value] of Object.entries(raw)) {
    if (NORMALIZED_PORT_KEYS.has(key) || value === undefined) continue;
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    port[key] = value && typeof value === 'object' ? deepClone(value) : value;
  }
  Object.assign(port, {
    id,
    catalogId: catalogEntry ? catalogEntry.id : (raw.catalogId || null),
    source,
    name,
    tagline: String(raw.tagline != null ? raw.tagline : (base && base.tagline) || ''),
    description: String(raw.description != null ? raw.description : (base && base.description) || ''),
    monogram: String(raw.monogram != null && raw.monogram !== '' ? raw.monogram : (base && base.monogram) || name.slice(0, 1).toUpperCase()),
    colors,
    folder: String(raw.folder != null ? raw.folder : (base && base.folder) || ''),
    exe: String(raw.exe != null ? raw.exe : (base && base.exe) || ''),
    exeCandidates: Array.isArray(raw.exeCandidates) && raw.exeCandidates.length
      ? raw.exeCandidates.map(String)
      : ((base && base.exeCandidates) || []),
    args: String(raw.args != null ? raw.args : (base && base.args) || ''),
    presetArgs: String(raw.presetArgs != null ? raw.presetArgs : (base && base.presetArgs) || ''),
    consoleMode: ['arg', 'env', 'none'].includes(raw.consoleMode)
      ? raw.consoleMode
      : ((base && base.consoleMode) || 'arg'),
    consoleEnv: String(raw.consoleEnv != null ? raw.consoleEnv : (base && base.consoleEnv) || ''),
    env: normalizeEnv(raw.env != null ? raw.env : (base && base.env) || {}),
    // Últimos valores de opciones LARP_* sincronizados con settings.ini (F10).
    larpSynced: normalizeEnv(raw.larpSynced != null ? raw.larpSynced : (base && base.larpSynced) || {}),
    presets: Array.isArray(raw.presets) ? deepClone(raw.presets) : ((base && base.presets) || []),
    presetApplied: raw.presetApplied != null ? String(raw.presetApplied) : ((base && base.presetApplied) || ''),
    repo: String(raw.repo != null ? raw.repo : (base && base.repo) || ''),
    notes: String(raw.notes != null ? raw.notes : (base && base.notes) || ''),
    // Derivados del catálogo para ports integrados; para customs/importados se
    // conserva lo que traiga el propio port.
    envSuggestions: (catalogEntry && catalogEntry.envSuggestions) || (base && base.envSuggestions) || [],
    download: (catalogEntry && catalogEntry.download) || (base && base.download) || null,
    build: (catalogEntry && catalogEntry.build)
      || (raw.build && typeof raw.build === 'object' ? deepClone(raw.build) : null)
      || (base && base.build) || null,
    guiExe: String(raw.guiExe != null ? raw.guiExe : (base && base.guiExe) || ''),
    ownGui: Boolean(raw.ownGui != null ? raw.ownGui : (base && base.ownGui)),
    license: raw.license || (base && base.license) || '',
    icon: String(raw.icon != null ? raw.icon : (base && base.icon) || ''),
    // El perfil `win` de los ports del catálogo es dato del catálogo (no se
    // edita en la app): se refresca siempre para que una copia antigua en
    // config.json no deje calibraciones viejas de FPS.
    win: catalogEntry && catalogEntry.win
      ? deepClone(catalogEntry.win)
      : (plainObject(raw.win) ? deepClone(raw.win) : (plainObject(base && base.win) ? deepClone(base.win) : null)),
    options: Array.isArray(raw.options)
      ? deepClone(raw.options)
      : ((base && Array.isArray(base.options)) ? deepClone(base.options) : []),
    optionsNote: String(raw.optionsNote != null ? raw.optionsNote : (base && base.optionsNote) || ''),
    workDir: String(raw.workDir != null ? raw.workDir : (base && base.workDir) || ''),
    saveDir: String(raw.saveDir != null ? raw.saveDir : (base && base.saveDir) || ''),
    // Registro de instalación gestionada por Paddock (versión/asset/hash): se
    // conserva siempre; antes se perdía al recargar la configuración.
    installedVersion: raw.installedVersion != null
      ? String(raw.installedVersion)
      : String((base && base.installedVersion) || ''),
    installedFrom: plainObject(raw.installedFrom)
      ? deepClone(raw.installedFrom)
      : (plainObject(base && base.installedFrom) ? deepClone(base.installedFrom) : null),
  });
  return port;
}

function normalizeConfig(doc) {
  const base = defaultConfig();
  const history = Array.isArray(doc && doc.history) ? doc.history.filter((h) => h && typeof h === 'object').slice(0, 250) : [];
  const docSettings = plainObject(doc && doc.settings) ? doc.settings : {};
  const docGame = plainObject(doc && doc.game) ? doc.game : {};
  const out = {
    version: 1,
    settings: { ...base.settings, ...docSettings },
    game: { ...base.game, ...docGame },
    activePortId: doc && doc.activePortId ? String(doc.activePortId) : null,
    hiddenBuiltins: Array.isArray(doc && doc.hiddenBuiltins) ? doc.hiddenBuiltins.map(String) : [],
    integrations: Array.isArray(doc && doc.integrations) ? doc.integrations.map(String) : [],
    hardware: doc && plainObject(doc.hardware) && doc.hardware.detected ? deepClone(doc.hardware) : null,
    ports: [],
    history,
    playtime: normalizePlaytime(doc && doc.playtime, history),
  };
  if (!['dark', 'light'].includes(out.settings.theme)) out.settings.theme = 'dark';
  if (!['en', 'es'].includes(out.settings.language)) out.settings.language = DEFAULT_SETTINGS.language;
  if (!ACCENTS.includes(out.settings.accent)) out.settings.accent = 'vice';
  if (!['series-s', 'series-x'].includes(out.settings.console)) out.settings.console = 'series-s';
  const boolOr = (value, fallback) => (typeof value === 'boolean' ? value : fallback);
  out.settings.minimizeOnLaunch = boolOr(out.settings.minimizeOnLaunch, true);
  out.settings.confirmLaunch = boolOr(out.settings.confirmLaunch, false);
  out.settings.closeOnLaunch = boolOr(out.settings.closeOnLaunch, false);
  out.settings.autoCheckUpdates = boolOr(out.settings.autoCheckUpdates, true);
  const wb = out.settings.windowBounds;
  if (wb && typeof wb === 'object') {
    const x = Number(wb.x);
    const y = Number(wb.y);
    const width = Number(wb.width);
    const height = Number(wb.height);
    out.settings.windowBounds = [x, y, width, height].every(Number.isFinite)
      ? { x, y, width, height, maximized: Boolean(wb.maximized) }
      : null;
  } else {
    out.settings.windowBounds = null;
  }
  out.game.name = String(out.game.name || 'Grand Theft Auto VI');
  out.game.folder = String(out.game.folder || '');
  out.game.exe = String(out.game.exe || '');
  out.game.extraArgs = String(out.game.extraArgs || '');
  out.game.env = normalizeEnv(out.game.env);

  const hidden = new Set(out.hiddenBuiltins);
  const seen = new Set();
  for (const rawPort of Array.isArray(doc && doc.ports) ? doc.ports : []) {
    const port = normalizePort(rawPort);
    if (!port || seen.has(port.id)) continue;
    // Los ports del catálogo ocultos explícitamente no se re-añaden.
    if (port.source === 'builtin' && port.catalogId && hidden.has(port.catalogId)) continue;
    seen.add(port.id);
    out.ports.push(port);
  }
  for (const entry of CATALOG) {
    if (seen.has(entry.id) || hidden.has(entry.id)) continue;
    out.ports.push(defaultPort(entry.id));
    seen.add(entry.id);
  }
  // Quitar de hiddenBuiltins ids que ya estén presentes (por si acaso).
  out.hiddenBuiltins = out.hiddenBuiltins.filter((id) => !seen.has(id));

  // El port activo debe estar instalado: si no lo está (o no hay ninguno), se
  // elige el primer port instalado; si no hay ninguno instalado, queda vacío.
  const installedPorts = out.ports.filter((p) => p.folder && isExeThere(p));
  const activeInstalled = out.activePortId && installedPorts.some((p) => p.id === out.activePortId);
  if (!activeInstalled) {
    out.activePortId = installedPorts.length ? installedPorts[0].id : null;
  }
  return out;
}

/** Comprobación rápida (sin depender de detect.js para evitar ciclos). */
function isExeThere(port) {
  if (!port || !port.folder) return false;
  const candidates = [];
  if (port.exe) candidates.push(port.exe);
  for (const c of port.exeCandidates || []) candidates.push(c);
  for (const candidate of candidates) {
    const full = path.isAbsolute(candidate) ? candidate : path.join(port.folder, candidate);
    try {
      if (fs.statSync(full).isFile()) return true;
    } catch {
      /* no existe */
    }
  }
  return false;
}

function loadConfig() {
  const file = configPath();
  if (fs.existsSync(file)) {
    const doc = readJsonFile(file, null);
    if (doc && typeof doc === 'object' && !Array.isArray(doc)) return normalizeConfig(doc);
    // Configuración corrupta: se conserva una copia para recuperación manual
    // antes de recurrir al .bak o a la configuración por defecto.
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.renameSync(file, `${file}.corrupt-${stamp}`);
    } catch {
      /* si no se puede renombrar (bloqueada), se sigue con el respaldo */
    }
  }
  // Configuración ausente o corrupta: se intenta recuperar la última copia válida.
  const backup = readJsonFile(`${file}.bak`, null);
  if (backup && typeof backup === 'object' && !Array.isArray(backup)) return normalizeConfig(backup);
  return normalizeConfig(null);
}

/**
 * Campos de un port del catálogo que no hace falta duplicar en config.json:
 * se reconstruyen desde `catalog.js` al cargar (y `publicPort`/el editor los
 * piden al catálogo). Guardarlos en disco solo hinchaba la configuración y
 * hacía más lentas cada lectura y escritura.
 */
const CATALOG_DERIVED_PORT_KEYS = [
  'win', 'options', 'optionsNote', 'envSuggestions', 'download', 'build', 'saveDataDirs',
];

/** Copia del port lista para guardar en disco (sin datos derivados del catálogo). */
function portForStorage(port) {
  if (!port || typeof port !== 'object') return port;
  const entry = port.catalogId && CATALOG_BY_ID[port.catalogId];
  if (!entry) return port;
  const out = { ...port };
  for (const key of CATALOG_DERIVED_PORT_KEYS) delete out[key];
  return out;
}

/** Configuración lista para guardar: ports de catálogo aligerados. */
function configForStorage(cfg) {
  if (!cfg || typeof cfg !== 'object') return cfg;
  return { ...cfg, ports: (Array.isArray(cfg.ports) ? cfg.ports : []).map(portForStorage) };
}

function saveConfig(cfg) {
  const file = configPath();
  // Antes de sobrescribir, guarda una copia de la última configuración válida.
  try {
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, 'utf8');
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) writeTextAtomic(`${file}.bak`, raw, { encoding: 'utf8' });
      } catch {
        /* la configuración actual está corrupta: no se copia */
      }
    }
  } catch {
    /* la copia es best-effort */
  }
  // Compacta el JSON: son ~100 KB menos de espacios en cada guardado.
  writeJsonAtomic(file, configForStorage(cfg), { pretty: false });
}

function resetConfig() {
  const cfg = defaultConfig();
  writeJsonAtomic(configPath(), configForStorage(cfg), { pretty: false });
  try { fs.rmSync(`${configPath()}.bak`, { force: true }); } catch { /* ignorar */ }
  return cfg;
}

function uniquePortId(cfg, baseName) {
  const existing = new Set(cfg.ports.map((p) => p.id));
  const base = slugify(baseName);
  let id = base;
  let n = 2;
  while (existing.has(id) || CATALOG_BY_ID[id] || !isValidPortId(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  return id;
}

module.exports = {
  dataDir,
  configPath,
  logsDir,
  paddockHome,
  portsDir,
  DEFAULT_SETTINGS,
  ACCENTS,
  defaultConfig,
  defaultPort,
  normalizeConfig,
  normalizePort,
  normalizeEnv,
  validateEnv,
  normalizePlaytime,
  isValidPortId,
  isExeThere,
  portForStorage,
  configForStorage,
  loadConfig,
  saveConfig,
  resetConfig,
  uniquePortId,
};
