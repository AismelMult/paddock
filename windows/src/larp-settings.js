'use strict';

/**
 * Puente entre las opciones de Paddock y el settings.ini de VODKA / LarpCity.
 *
 * VODKA (y LarpCity) leen su menú en caliente (F10) del archivo
 * <datos>\7952987A\settings.ini. Si una opción llega como variable de entorno
 * (LARP_*), F10 la muestra como "Fixed by ... in the environment" y no deja
 * cambiarla. Por eso las opciones que gestiona F10 se escriben en settings.ini
 * en vez de pasarse como variable de entorno; el resto de LARP_* (rutas,
 * resolución, parches, etc.) siguen yendo por entorno.
 *
 * Sincronización:
 *  - port.env guarda lo configurado en Paddock.
 *  - port.larpSynced guarda el último valor de port.env que Paddock sincronizó.
 *  - Si port.env cambió respecto a larpSynced, gana Paddock (se escribe en el ini).
 *  - Si settings.ini cambió respecto a lo que corresponde a port.env, gana F10
 *    (se actualiza port.env para que la interfaz muestre el valor real).
 */

const fs = require('fs');
const path = require('path');

const SETTINGS_DIR = '7952987A';
const SETTINGS_FILE = 'settings.ini';

const same = (list) => list.map((v) => [v, v]);
const HDR_PAPER_WHITES = ['80', '100', '120', '150', '180', '203', '250', '300', '400', '500'];
const SHARPENING = ['0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9', '1'];
const DRAW_SCALES = ['20%', '30%', '40%', '50%', '60%', '70%', '80%', '90%', '100%', '125%', '150%'];
const DENSITIES = ['0%', '10%', '25%', '40%', '50%', '65%', '75%', '85%', '100%', '125%', '150%'];
const PANEL_SCALES = ['75%', '100%', '125%', '150%', '200%'];
const ON_OFF = [['1', 'on'], ['0', 'off']];

// Cada entrada: variable de entorno de Paddock -> clave de settings.ini y
// pares [valor en Paddock, texto que entiende VODKA en settings.ini].
const BRIDGE = {
  LARP_DISPLAY_MODE: { ini: 'display_mode', pairs: same(['borderless', 'windowed']) },
  LARP_HDR: { ini: 'hdr', pairs: ON_OFF },
  LARP_HDR_PAPER_WHITE: { ini: 'hdr_paper_white', pairs: same(HDR_PAPER_WHITES) },
  LARP_FRAME_RATE: { ini: 'frame_rate', pairs: same(['20', '30', '40', '60']) },
  LARP_UPSCALER: { ini: 'upscaler', pairs: same(['off', 'dlss', 'fsr', 'xess']) },
  LARP_UPSCALER_SCALE: {
    ini: 'upscaler_mode',
    pairs: [
      ['1', 'native'], ['0.77', 'ultra quality'], ['0.6667', 'quality'],
      ['0.58', 'balanced'], ['0.5', 'performance'], ['0.3333', 'ultra performance'],
    ],
  },
  LARP_SHARPENING: { ini: 'upscaler_sharpening', pairs: [['off', 'off'], ...same(SHARPENING)] },
  LARP_SHARPENER: { ini: 'upscaler_sharpener', pairs: same(['rcas', 'cas']) },
  LARP_RR: { ini: 'ray_reconstruction', pairs: same(['on', 'off']) },
  LARP_FRAME_GENERATION: { ini: 'frame_generation', pairs: same(['2x', '3x', '4x']), unsetIni: ['off'] },
  LARP_FRAME_GENERATOR: { ini: 'frame_generator', pairs: same(['dlss', 'fsr', 'xess']) },
  LARP_REFLEX: { ini: 'reflex', pairs: same(['off', 'on', 'boost']) },
  LARP_FRAME_WARP_MAX_DEG: { ini: 'frame_warp_reach', pairs: same(['1.0', '1.5', '1.9', '2.5', '3.0', '4.0']) },
  LARP_TEXTURE_DETAIL: { ini: 'texture_detail', pairs: [['1', '1 level down'], ['2', '2 levels down']], defaultIni: ['full'] },
  LARP_DEPTH_OF_FIELD: { ini: 'depth_of_field', pairs: ON_OFF },
  LARP_FIRST_PERSON: { ini: 'first_person', pairs: ON_OFF },
  LARP_VIGNETTE: { ini: 'vignette', pairs: ON_OFF },
  LARP_AIM_VIGNETTE: { ini: 'aim_vignette', pairs: ON_OFF },
  LARP_DARK_EDGES: { ini: 'dark_edges', pairs: ON_OFF },
  LARP_HEAT_HAZE: { ini: 'heat_haze', pairs: ON_OFF },
  LARP_DRAW_SCALE: { ini: 'draw_scale', pairs: same(DRAW_SCALES) },
  LARP_CROWD_DENSITY: { ini: 'crowd_density', pairs: same(DENSITIES) },
  LARP_TRAFFIC_DENSITY: { ini: 'traffic_density', pairs: same(DENSITIES) },
  LARP_PANEL_SCALE: { ini: 'panel_scale', pairs: same(PANEL_SCALES) },
};

/**
 * Puertos con el sistema de ajustes de VODKA/LarpCity (LARP_* + settings.ini/F10):
 * VODKA, LarpCity y todos sus forks directos (Larp More Better, RDNA, AMD, XMEM,
 * Smoothlarp...). Los ports con launcher propio que no usan settings.ini de LARP
 * siguen con su propia configuración.
 */
function isBridgePort(port) {
  if (!port) return false;
  const keys = [port.catalogId, port.id].filter(Boolean).map((v) => String(v).toLowerCase());
  return keys.some((id) => id === 'smoothlarp' || id === 'vodka' || id === 'larp'
    || id.startsWith('vodka-') || id.startsWith('larp-'));
}

function dirExists(p) {
  try {
    return Boolean(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Primer valor numérico de un texto (admite porcentajes tipo "50%"). */
function numeric(text) {
  const s = String(text == null ? '' : text).trim();
  if (!s) return null;
  if (s.endsWith('%')) {
    const n = Number(s.slice(0, -1));
    return Number.isFinite(n) ? n / 100 : null;
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function findPairByEnv(def, envValue) {
  const lower = String(envValue).trim().toLowerCase();
  return def.pairs.find((p) => p[0].toLowerCase() === lower) || null;
}

function findPairByIni(def, iniValue) {
  const raw = String(iniValue == null ? '' : iniValue).trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const byText = def.pairs.find((p) => p[1].toLowerCase() === lower);
  if (byText) return byText;
  const n = numeric(raw);
  if (n == null) return null;
  return def.pairs.find((p) => {
    const v = numeric(p[0]);
    return v != null && Math.abs(v - n) < 5e-4;
  }) || null;
}

function isDefaultIni(value) {
  const s = String(value == null ? '' : value).trim();
  return !s || s.toLowerCase() === 'default';
}

function existingIniValue(def, iniValue) {
  if (isDefaultIni(iniValue)) return { kind: 'unset' };
  const pair = findPairByIni(def, iniValue);
  if (pair) return { kind: 'value', env: pair[0], ini: pair[1] };
  const lower = String(iniValue).trim().toLowerCase();
  if (Array.isArray(def.defaultIni) && def.defaultIni.some((v) => v.toLowerCase() === lower)) return { kind: 'default' };
  if (Array.isArray(def.unsetIni) && def.unsetIni.some((v) => v.toLowerCase() === lower)) return { kind: 'default' };
  return { kind: 'invalid' };
}

function isDefaultFor(def, value) {
  if (isDefaultIni(value)) return true;
  const lower = String(value == null ? '' : value).trim().toLowerCase();
  if (Array.isArray(def.defaultIni) && def.defaultIni.some((v) => v.toLowerCase() === lower)) return true;
  return Array.isArray(def.unsetIni) && def.unsetIni.some((v) => v.toLowerCase() === lower);
}

function iniMatchesDef(def, iniValue, desired) {
  if (iniValue == null) return false;
  if (String(iniValue).trim().toLowerCase() === desired.toLowerCase()) return true;
  const pair = findPairByIni(def, iniValue);
  return Boolean(pair && pair[1].toLowerCase() === desired.toLowerCase());
}

// ---------------------------------------------------------------------------
// Lectura/escritura mínima de settings.ini (mismo formato que VODKA)
// ---------------------------------------------------------------------------

function iniEntry(line) {
  const t = String(line).trim();
  if (!t || t.startsWith(';') || t.startsWith('#') || t.startsWith('[')) return null;
  const eq = t.indexOf('=');
  if (eq < 0) return null;
  const key = t.slice(0, eq).trim();
  const value = t.slice(eq + 1).split(/[;#]/)[0].trim();
  return { key, value };
}

function readIniValue(text, key) {
  let found = null;
  for (const line of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const entry = iniEntry(line);
    if (entry && entry.key === key) found = entry.value;
  }
  return found;
}

/** Cambia solo las líneas de las claves indicadas, conservando comentarios y el resto. */
function applyIniChanges(text, changes) {
  const entries = Object.entries(changes || {});
  if (!entries.length) return String(text == null ? '' : text);
  const original = String(text == null ? '' : text);
  const bom = original.startsWith('\uFEFF') ? '\uFEFF' : '';
  const source = bom ? original.slice(1) : original;
  const newline = /\r\n/.test(source) ? '\r\n' : '\n';
  const lines = source.split(/\r?\n/);
  while (lines.length && lines[lines.length - 1] === '') lines.pop();

  const pending = [];
  for (const [key, value] of entries) {
    const wanted = String(value);
    let replaced = false;
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const line = lines[i];
      const t = line.trim();
      if (!t || t.startsWith(';') || t.startsWith('#') || t.startsWith('[')) continue;
      const eq = t.indexOf('=');
      if (eq < 0 || t.slice(0, eq).trim() !== key) continue;
      const rawEq = line.indexOf('=');
      const prefix = line.slice(0, rawEq);
      const after = line.slice(rawEq + 1);
      const commentAt = after.search(/[;#]/);
      const comment = commentAt >= 0 ? ` ${after.slice(commentAt).trim()}` : '';
      lines[i] = `${prefix}= ${wanted}${comment}`;
      replaced = true;
      break;
    }
    if (!replaced) pending.push(`${key} = ${wanted}`);
  }

  if (pending.length) {
    let header = -1;
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      if (lines[i].trim().toLowerCase() === '[picture]') { header = i; break; }
    }
    if (header < 0) {
      if (lines.length && lines[lines.length - 1].trim() !== '') lines.push('');
      lines.push('[picture]');
      header = lines.length - 1;
    }
    let end = lines.length;
    for (let i = header + 1; i < lines.length; i += 1) {
      if (lines[i].trimStart().startsWith('[')) { end = i; break; }
    }
    let after = header;
    for (let i = end - 1; i > header; i -= 1) {
      if (iniEntry(lines[i])) { after = i; break; }
    }
    lines.splice(after + 1, 0, ...pending);
  }

  return `${bom}${lines.join(newline)}${newline}`;
}

function writeAtomic(file, text) {
  const tmp = `${file}.paddock-tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, file);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignorar */ }
    throw err;
  }
}

function syncedDiffers(prev, next) {
  const a = prev && typeof prev === 'object' ? prev : {};
  const ak = Object.keys(a).filter((k) => String(a[k] == null ? '' : a[k]).trim() !== '');
  const bk = Object.keys(next || {});
  if (ak.length !== bk.length) return true;
  return bk.some((k) => String(a[k] == null ? '' : a[k]).trim() !== String(next[k] == null ? '' : next[k]).trim());
}

// ---------------------------------------------------------------------------
// Plantilla de settings.ini del port (settings-template.ini junto al runtime)
// ---------------------------------------------------------------------------

const templateCache = new Map();

/**
 * Lee las claves y valores admitidos por el settings.ini/F10 de una versión
 * concreta del runtime. Las versiones nuevas (Larp More Better v0.6.x) traen
 * bin/settings-template.ini con comentarios `; Values: ...`.
 */
function parseSettingsTemplate(text) {
  const map = new Map();
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^\s*([A-Za-z0-9_.]+)\s*=/.exec(lines[i]);
    if (!m) continue;
    const key = m[1].toLowerCase();
    let values = null;
    for (let j = i - 1; j >= Math.max(0, i - 6); j -= 1) {
      const line = lines[j].trim();
      if (!line) break;
      if (!line.startsWith(';') && !line.startsWith('#')) break;
      const vm = /^[;#]\s*Values:\s*(.+)$/i.exec(line);
      if (vm) {
        let raw = vm[1];
        // Corta la descripción posterior al listado ("... Takes effect at once.").
        const cut = raw.search(/\.\s/);
        if (cut >= 0) raw = raw.slice(0, cut);
        raw = raw.replace(/\.$/, '');
        values = raw.split(',').map((s) => s.trim()).filter(Boolean);
        break;
      }
    }
    map.set(key, { values });
  }
  return map;
}

function findTemplateFile(port) {
  if (!port || !port.folder) return '';
  const candidates = [];
  const exe = String(port.exe || '').trim();
  if (exe) {
    const full = path.isAbsolute(exe) ? exe : path.join(port.folder, exe);
    candidates.push(path.join(path.dirname(full), 'settings-template.ini'));
  }
  candidates.push(path.join(port.folder, 'settings-template.ini'));
  candidates.push(path.join(port.folder, 'bin', 'settings-template.ini'));
  const seen = new Set();
  for (const candidate of candidates) {
    const key = path.resolve(candidate).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      if (fs.statSync(candidate).isFile()) return path.resolve(candidate);
    } catch {
      /* siguiente */
    }
  }
  return '';
}

function loadSettingsTemplate(port) {
  const file = findTemplateFile(port);
  if (!file) return null;
  try {
    const stat = fs.statSync(file);
    const cached = templateCache.get(file);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached.map;
    const map = parseSettingsTemplate(fs.readFileSync(file, 'utf8'));
    templateCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, map });
    return map;
  } catch {
    return null;
  }
}

/**
 * Tabla de puente efectiva para un port. Si el runtime trae plantilla, solo se
 * puentean las claves que su F10/settings.ini entiende y con los valores que
 * acepta (p. ej. 120 fps o frame_generation=off); el resto sigue por entorno
 * para no escribir claves que el runtime ignoraría.
 */
function effectiveBridge(port) {
  const template = loadSettingsTemplate(port);
  if (!template) return BRIDGE;
  const defs = {};
  for (const [envKey, base] of Object.entries(BRIDGE)) {
    const info = template.get(base.ini.toLowerCase());
    if (!info) continue;
    const def = {
      ...base,
      pairs: [],
      defaultIni: Array.isArray(base.defaultIni) ? [...base.defaultIni] : [],
      unsetIni: Array.isArray(base.unsetIni) ? [...base.unsetIni] : [],
    };
    if (Array.isArray(info.values) && info.values.length) {
      const allowed = info.values.filter((v) => String(v).trim().toLowerCase() !== 'default');
      const seen = new Set();
      const addPair = (envVal, iniVal) => {
        const k = `${String(envVal).toLowerCase()}\u0000${String(iniVal).toLowerCase()}`;
        if (seen.has(k)) return;
        seen.add(k);
        def.pairs.push([String(envVal), String(iniVal)]);
      };
      for (const iniVal of allowed) {
        const lower = String(iniVal).toLowerCase();
        if (def.unsetIni.some((u) => String(u).toLowerCase() === lower)) continue;
        const direct = base.pairs.find((p) => String(p[1]).toLowerCase() === lower)
          || base.pairs.find((p) => {
            const a = numeric(p[1]);
            const b = numeric(iniVal);
            return a != null && b != null && Math.abs(a - b) < 5e-4;
          });
        if (direct) addPair(direct[0], iniVal);
        else addPair(iniVal, iniVal);
      }
      // Valores "por defecto" que en Paddock equivalen a Automático (p. ej.
      // texture_detail = full): solo si la plantilla los admite.
      def.defaultIni = def.defaultIni.filter((v) => allowed.some((a) => String(a).toLowerCase() === String(v).toLowerCase()));
    } else {
      def.pairs = base.pairs.map((p) => [...p]);
    }
    if (def.pairs.length || def.unsetIni.length) defs[envKey] = def;
  }
  return defs;
}

// ---------------------------------------------------------------------------
// Planificación y aplicación
// ---------------------------------------------------------------------------

function resolveDataDir(port, spec) {
  if (!spec || !spec.ok) return '';
  const env = spec.env || {};
  const portKey = String((port && (port.catalogId || port.id)) || '').toLowerCase();
  const localAppData = String(env.LOCALAPPDATA || process.env.LOCALAPPDATA || '').trim();
  const appData = String(env.APPDATA || '').trim();
  let explicit = String(env.LARP_DATA_DIR || '').trim();
  if ((explicit.startsWith('"') && explicit.endsWith('"')) || (explicit.startsWith("'") && explicit.endsWith("'"))) {
    explicit = explicit.slice(1, -1).trim();
  }
  if (explicit) {
    let dir;
    if (path.isAbsolute(explicit)) dir = path.resolve(explicit);
    else if (port && port.folder) dir = path.resolve(port.folder, explicit);
    else return '';
    if (dirExists(dir)) return dir;
    // Primer lanzamiento: permitir crear la carpeta de datos si el port ya está
    // instalado o la carpeta padre existe (p. ej. {portDir}\data).
    if (dirExists(port && port.folder) || dirExists(path.dirname(dir))) return dir;
    return '';
  }
  const candidates = [];
  if (port && port.folder) candidates.push(path.join(port.folder, 'data'));
  if (appData) {
    if (portKey === 'vodka-rdna') candidates.push(path.join(appData, 'app.vglalala.vodka-rdna', 'data'));
    else if (portKey === 'vodka') candidates.push(path.join(appData, 'app.skuza.vodka', 'data'));
  }
  if (localAppData) candidates.push(path.join(localAppData, 'larp', 'data'));
  const found = candidates.find((dir) => dir && dirExists(dir));
  if (found) return path.resolve(found);
  // Sin carpeta de datos todavía: si el port está instalado, usar la ruta por
  // defecto para que el primer lanzamiento ya pueda escribir settings.ini.
  if (port && port.folder && dirExists(port.folder)) {
    if (appData && portKey === 'vodka') return path.resolve(path.join(appData, 'app.skuza.vodka', 'data'));
    if (appData && portKey === 'vodka-rdna') return path.resolve(path.join(appData, 'app.vglalala.vodka-rdna', 'data'));
    return path.resolve(path.join(port.folder, 'data'));
  }
  return '';
}

function emptyPlan() {
  return { applies: false, dataDir: '', settingsPath: '', dropEnv: [], iniChanges: {}, envUpdates: {}, synced: {}, changedConfig: false };
}

function planForDataDir({ port, dataDir, mode = 'launch' }) {
  const plan = emptyPlan();
  if (!dataDir) return plan;
  const settingsPath = path.join(dataDir, SETTINGS_DIR, SETTINGS_FILE);
  let text = '';
  try {
    if (fs.existsSync(settingsPath)) text = fs.readFileSync(settingsPath, 'utf8');
  } catch {
    return plan;
  }
  const portEnv = (port && port.env && typeof port.env === 'object') ? port.env : {};
  const previous = (port && port.larpSynced && typeof port.larpSynced === 'object') ? port.larpSynced : {};
  const defs = effectiveBridge(port);
  const dropEnv = [];
  const iniChanges = {};
  const envUpdates = {};
  const synced = {};

  for (const [envKey, def] of Object.entries(defs)) {
    const hasKey = Object.prototype.hasOwnProperty.call(portEnv, envKey);
    const raw = hasKey ? String(portEnv[envKey] == null ? '' : portEnv[envKey]).trim() : '';
    if (!raw) {
      // Sin valor en Paddock (Automático): no se pisa lo que tenga settings.ini.
      if (hasKey) dropEnv.push(envKey);
      // Al recoger cambios de F10, un valor explícito en settings.ini se
      // adopta en Paddock aunque la opción estuviera en Automático (con o sin
      // la clave vacía en port.env).
      if (mode === 'pull') {
        const currentIni = readIniValue(text, def.ini);
        const existing = existingIniValue(def, currentIni);
        if (existing.kind === 'value' && existing.env !== '') {
          envUpdates[envKey] = existing.env;
          synced[envKey] = existing.env;
        }
      }
      continue;
    }
    const pair = findPairByEnv(def, raw);
    if (!pair) continue; // valor que settings.ini no admite (p. ej. 20 fps en esta versión): sigue por entorno
    dropEnv.push(envKey);
    const desired = pair[1];
    const prev = Object.prototype.hasOwnProperty.call(previous, envKey)
      ? String(previous[envKey] == null ? '' : previous[envKey]).trim()
      : undefined;
    const currentIni = readIniValue(text, def.ini);

    if (prev === undefined) {
      // Primera sincronización: si settings.ini ya tiene un valor válido distinto
      // (cambio hecho con F10 o en el lanzador oficial), se adopta en Paddock.
      const existing = existingIniValue(def, currentIni);
      if (existing.kind === 'value') {
        if (existing.env !== raw) envUpdates[envKey] = existing.env;
        synced[envKey] = existing.env;
      } else if (existing.kind === 'default') {
        // Equivale a "Automático" en Paddock (p. ej. texture_detail = full).
        envUpdates[envKey] = null;
      } else {
        // Sin valor o valor inválido en settings.ini: se aplica lo de Paddock.
        if (!iniMatchesDef(def, currentIni, desired)) iniChanges[def.ini] = desired;
        synced[envKey] = raw;
      }
      continue;
    }
    if (prev !== raw) {
      // Cambio hecho en Paddock desde la última sincronización: gana Paddock.
      if (!iniMatchesDef(def, currentIni, desired)) iniChanges[def.ini] = desired;
      synced[envKey] = raw;
      continue;
    }
    // Paddock no ha cambiado esta opción desde la última sincronización.
    if (iniMatchesDef(def, currentIni, desired)) {
      synced[envKey] = raw;
      continue;
    }
    if (isDefaultFor(def, currentIni)) {
      // F10 la dejó en Automático/por defecto: se quita la variable para que el juego use su valor.
      envUpdates[envKey] = null;
      continue;
    }
    const back = findPairByIni(def, currentIni);
    if (back) {
      const envVal = back[0];
      if (envVal !== raw) envUpdates[envKey] = envVal;
      synced[envKey] = envVal;
    } else {
      // Valor desconocido en settings.ini: Paddock vuelve a aplicar el suyo.
      iniChanges[def.ini] = desired;
      synced[envKey] = raw;
    }
  }

  plan.applies = true;
  plan.dataDir = dataDir;
  plan.settingsPath = settingsPath;
  plan.dropEnv = dropEnv;
  plan.iniChanges = iniChanges;
  plan.envUpdates = envUpdates;
  plan.synced = synced;
  plan.changedConfig = Object.keys(envUpdates).length > 0 || syncedDiffers(previous, synced);
  return plan;
}

/** Calcula qué hacer al lanzar un port LARP/VODKA. No toca disco. */
function planLaunch({ port, spec }) {
  if (!isBridgePort(port)) return emptyPlan();
  const dataDir = resolveDataDir(port, spec);
  if (!dataDir) return emptyPlan();
  return planForDataDir({ port, dataDir });
}

/**
 * Aplica un plan antes de lanzar: escribe settings.ini y actualiza port.env y
 * port.larpSynced. Si falla la escritura devuelve ok:false y dropEnv vacío
 * para que el lanzamiento siga funcionando como antes (variables de entorno).
 */
function applyPlan({ port, plan }) {
  if (!plan || !plan.applies) return { ok: true, written: false, changedConfig: false, dropEnv: [] };
  const changes = plan.iniChanges || {};
  let written = false;
  if (Object.keys(changes).length) {
    try {
      fs.mkdirSync(path.dirname(plan.settingsPath), { recursive: true });
      const before = fs.existsSync(plan.settingsPath) ? fs.readFileSync(plan.settingsPath, 'utf8') : '';
      const after = applyIniChanges(before, changes);
      if (after !== before) {
        writeAtomic(plan.settingsPath, after);
        written = true;
      }
    } catch (err) {
      return { ok: false, error: err.message, written: false, changedConfig: false, dropEnv: [] };
    }
  }
  if (!port.env || typeof port.env !== 'object') port.env = {};
  let changedConfig = false;
  for (const [key, value] of Object.entries(plan.envUpdates || {})) {
    if (value == null) {
      if (Object.prototype.hasOwnProperty.call(port.env, key)) {
        delete port.env[key];
        changedConfig = true;
      }
    } else if (String(port.env[key] == null ? '' : port.env[key]) !== String(value)) {
      port.env[key] = String(value);
      changedConfig = true;
    }
  }
  const nextSynced = {};
  for (const [k, v] of Object.entries(plan.synced || {})) {
    if (String(v == null ? '' : v).trim() !== '') nextSynced[k] = String(v);
  }
  const prevSynced = port.larpSynced && typeof port.larpSynced === 'object' ? port.larpSynced : {};
  if (syncedDiffers(prevSynced, nextSynced)) {
    port.larpSynced = nextSynced;
    changedConfig = true;
  } else if (!port.larpSynced || typeof port.larpSynced !== 'object') {
    port.larpSynced = {};
  }
  return { ok: true, written, changedConfig, dropEnv: plan.dropEnv || [] };
}

/**
 * Al terminar la partida: trae a port.env los cambios hechos con F10, sin
 * escribir settings.ini ni pisar cambios que el usuario haya hecho en Paddock.
 */
function pullFromIni({ port, dataDir }) {
  if (!isBridgePort(port) || !dataDir) return { changedConfig: false };
  const plan = planForDataDir({ port, dataDir, mode: 'pull' });
  if (!plan.applies) return { changedConfig: false };
  const pendingIni = new Set(Object.keys(plan.iniChanges || {}));
  let changed = false;
  if (!port.env || typeof port.env !== 'object') port.env = {};
  for (const [envKey, value] of Object.entries(plan.envUpdates || {})) {
    const iniKey = BRIDGE[envKey] && BRIDGE[envKey].ini;
    if (pendingIni.has(iniKey)) continue;
    if (value == null) {
      if (Object.prototype.hasOwnProperty.call(port.env, envKey)) {
        delete port.env[envKey];
        changed = true;
      }
    } else if (String(port.env[envKey] == null ? '' : port.env[envKey]) !== String(value)) {
      port.env[envKey] = String(value);
      changed = true;
    }
  }
  const next = { ...(port.larpSynced && typeof port.larpSynced === 'object' ? port.larpSynced : {}) };
  for (const [envKey, value] of Object.entries(plan.synced || {})) {
    const iniKey = BRIDGE[envKey] && BRIDGE[envKey].ini;
    if (pendingIni.has(iniKey)) continue;
    next[envKey] = String(value);
  }
  for (const envKey of Object.keys(next)) {
    const iniKey = BRIDGE[envKey] && BRIDGE[envKey].ini;
    if (pendingIni.has(iniKey)) continue;
    if (!String(port.env[envKey] == null ? '' : port.env[envKey]).trim()) delete next[envKey];
  }
  if (syncedDiffers(port.larpSynced || {}, next)) {
    port.larpSynced = next;
    changed = true;
  }
  return { changedConfig: changed };
}

module.exports = {
  BRIDGE,
  SETTINGS_DIR,
  SETTINGS_FILE,
  isBridgePort,
  planLaunch,
  planForDataDir,
  applyPlan,
  pullFromIni,
  resolveDataDir,
  // utilidades expuestas para pruebas
  applyIniChanges,
  readIniValue,
  findPairByEnv,
  findPairByIni,
  parseSettingsTemplate,
  effectiveBridge,
};
