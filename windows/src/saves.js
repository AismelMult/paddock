'use strict';

/**
 * Partidas (saves) de los ports: localiza la carpeta de partidas de cada port,
 * las inspecciona, las importa desde otro port / copia de seguridad / carpeta,
 * hace copias de seguridad y las restaura. Todo con copia previa automática
 * antes de sobrescribir o borrar.
 *
 * Las partidas de GTA VI (build Xbox) viven en <datosDelPort>\7952987A\saves.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { CATALOG_BY_ID } = require('./catalog');
const { expandVars, nowIso, readJsonFile, writeJsonAtomic } = require('./util');

const PROFILE_ID = '7952987A';
const SLOT_RE = /^(SARC\d{4})(?:~|$)/i;
const MAX_BACKUPS_KEPT = 10;
// XGameSave (VODKA y ports derivados): el juego solo lee los contenedores en
// saves\<perfil>\<config>\<contenedor>\vN. Un árbol plano o con un nivel de
// más parece tener ranuras, pero VODKA lo ignora y arranca sin partida.
const VODKA_PROFILE = '0009000000000001';
const VODKA_CONFIG = '00000000-0000-0000-0000-00007952987a';
const VODKA_CONTAINER_RE = /~[0-9a-f]{16}$/i;
const VODKA_VERSION_RE = /^v([1-9]\d*)$/;
const VODKA_LEGACY_RE = /^(SARC\d{4}|Player|SettingsProfileSettings)$/i;

function appDataDir(ctx) {
  return (ctx && ctx.appData) || process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
}
function localAppDataDir(ctx) {
  return (ctx && ctx.localAppData) || process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
}
function pathKey(p) {
  return path.resolve(p).toLowerCase();
}
function dirExists(p) {
  try {
    return Boolean(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Expande marcadores ({portDir}, {portsDir}, {gameDir}…) y %VARIABLES% de Windows. */
function expandTemplate(text, port, ctx = {}, cfg = null) {
  if (!text) return '';
  const gameExe = cfg && cfg.game && cfg.game.exe ? cfg.game.exe : '';
  const gameDir = gameExe ? path.dirname(gameExe) : '';
  const mapping = {
    '{portDir}': (port && port.folder) || '',
    '{portsDir}': ctx.portsDir || '',
    '{home}': os.homedir(),
    '{appData}': appDataDir(ctx),
    '{localAppData}': localAppDataDir(ctx),
    '{gameDir}': gameDir,
    '{gameRoot}': gameDir ? path.dirname(gameDir) : '',
  };
  let out = String(text).trim();
  for (const [token, value] of Object.entries(mapping)) out = out.split(token).join(value);
  out = expandVars(out, {
    APPDATA: appDataDir(ctx),
    LOCALAPPDATA: localAppDataDir(ctx),
  });
  return out.trim();
}

/** Carpetas de datos candidatas (donde vive <datos>\7952987A\saves) para un port. */
function candidateDataDirs(port, ctx = {}, cfg = null) {
  const list = [];
  const env = (port && port.env) || {};
  const skipPortDir = !port || !port.folder || !dirExists(port.folder);
  const push = (template) => {
    if (!template) return;
    const raw = String(template);
    if (skipPortDir && raw.includes('{portDir}')) return;
    const expanded = expandTemplate(raw, port, ctx, cfg);
    if (expanded) list.push(expanded);
  };
  for (const key of ['LARP_DATA_DIR', 'VICTORY_DATA_DIR', 'VICTORY_HOME', 'LEILA_DATA_DIR']) {
    if (env[key]) push(env[key]);
  }
  const cat = port && port.catalogId ? CATALOG_BY_ID[port.catalogId] : null;
  if (cat && Array.isArray(cat.saveDataDirs)) {
    for (const t of cat.saveDataDirs) push(t);
  }
  if (!cat || !Array.isArray(cat.saveDataDirs)) push('{portDir}\\data');
  if (port && port.folder && dirExists(port.folder)) push('{portDir}\\data');
  // Deduplicar conservando el orden.
  const seen = new Set();
  return list.filter((dir) => {
    const key = pathKey(dir);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Resuelve dónde están las partidas de un port.
 * @returns {{dataDir, savesDir, exists, isOverride}}
 */
function resolveSaveLocation(port, ctx = {}, cfg = null) {
  if (port && port.saveDir && String(port.saveDir).trim()) {
    let raw = expandTemplate(port.saveDir, port, ctx, cfg);
    if (raw && !path.isAbsolute(raw) && port.folder) raw = path.join(port.folder, raw);
    const savesDir = path.resolve(raw);
    return { dataDir: '', savesDir, exists: dirExists(savesDir), isOverride: true };
  }
  const candidates = candidateDataDirs(port, ctx, cfg);
  let chosen = candidates.find((dir) => dirExists(path.join(dir, PROFILE_ID, 'saves')));
  if (!chosen) chosen = candidates[0] || '';
  const savesDir = chosen ? path.join(chosen, PROFILE_ID, 'saves') : '';
  return { dataDir: chosen, savesDir, exists: savesDir ? dirExists(savesDir) : false, isOverride: false };
}

/** Inspecciona una carpeta de partidas: ranuras SARC, archivos, tamaño y fecha. */
function inspectSaves(savesDir) {
  const empty = { exists: false, slots: 0, slotNames: [], files: 0, bytes: 0, newest: null, hasContent: false };
  if (!savesDir || !dirExists(savesDir)) return empty;
  let files = 0;
  let bytes = 0;
  let newestMs = 0;
  const slots = new Set();
  const stack = [savesDir];
  let guard = 0;
  while (stack.length && guard < 6000) {
    guard += 1;
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const match = SLOT_RE.exec(entry.name);
      if (match && entry.isDirectory()) slots.add(match[1].toUpperCase());
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          const st = fs.statSync(full);
          files += 1;
          bytes += st.size;
          if (st.mtimeMs > newestMs) newestMs = st.mtimeMs;
        } catch {
          /* archivo movido mientras se leía */
        }
      }
    }
  }
  return {
    exists: true,
    slots: slots.size,
    slotNames: [...slots].sort(),
    files,
    bytes,
    newest: newestMs ? new Date(newestMs).toISOString() : null,
    hasContent: files > 0,
  };
}

/**
 * Encuentra la carpeta que contiene directamente las partidas dentro de una
 * ruta elegida (carpeta del juego, su carpeta data, 7952987A, saves, una copia
 * de seguridad, etc.).
 */
function locateSavesRoot(folder) {
  if (!folder || !dirExists(folder)) return null;
  const root = path.resolve(folder);
  const direct = [
    path.join(root, PROFILE_ID, 'saves'),
    path.join(root, 'saves'),
    path.join(root, 'data', PROFILE_ID, 'saves'),
    root,
  ];
  const rootHasDirectSaves = (dir) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
    return entries.some((entry) => entry.isDirectory() && (
      SLOT_RE.test(entry.name) || VODKA_CONTAINER_RE.test(entry.name)
      || entry.name === PROFILE_ID || entry.name === VODKA_PROFILE
    ));
  };
  for (const dir of direct) {
    if (!dirExists(dir)) continue;
    const base = path.basename(dir).toLowerCase();
    if (dir === root) {
      // La propia raíz elegida solo es una carpeta de partidas si su nombre es
      // «saves» o si contiene directamente la estructura de partidas. Antes se
      // aceptaba cualquier carpeta con un SARC en profundidad (p. ej. la carpeta
      // del juego entera) y al importar se copiaba todo su contenido.
      if (base === 'saves') {
        const info = inspectSaves(root);
        if (info.files > 0) return { savesRoot: root, ...info };
      } else if (rootHasDirectSaves(root)) {
        const info = inspectSaves(root);
        if (info.slots > 0) return { savesRoot: root, ...info };
      }
      continue;
    }
    const info = inspectSaves(dir);
    if (info.slots > 0 || (base === 'saves' && info.files > 0)) {
      return { savesRoot: path.resolve(dir), ...info };
    }
  }
  // Búsqueda en profundidad: preferir carpetas llamadas «saves» con más contenido.
  let best = null;
  const queue = [{ dir: root, depth: 0 }];
  let visited = 0;
  while (queue.length && visited < 500) {
    visited += 1;
    const { dir, depth } = queue.shift();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const child = path.join(dir, entry.name);
      if (entry.name.toLowerCase() === 'saves') {
        const info = inspectSaves(child);
        if (info.files > 0) {
          const candidate = { savesRoot: path.resolve(child), ...info };
          if (!best || candidate.slots > best.slots || (candidate.slots === best.slots && String(candidate.newest || '') > String(best.newest || ''))) {
            best = candidate;
          }
        }
        continue;
      }
      if (depth < 3) queue.push({ dir: child, depth: depth + 1 });
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Diseño de partidas de VODKA (XGameSave)
// ---------------------------------------------------------------------------

const XGAMESAVE_EXTRA_IDS = new Set(['vodka-rdna', 'larp-more-better', 'dilih', 'smoothlarp']);
const XGAMESAVE_CATALOG_IDS = new Set([
  ...Object.keys(CATALOG_BY_ID).filter((id) => id === 'vodka' || id === 'larp'
    || id.startsWith('vodka-') || id.startsWith('larp-')).map((id) => id.toLowerCase()),
  ...XGAMESAVE_EXTRA_IDS,
]);
/**
 * ¿El port usa el diseño de partidas XGameSave (VODKA/LarpCity y derivados)?
 * Se usa el mismo criterio en overview, import, restore y repair.
 */
function usesXGameSaveLayout(port) {
  if (!port) return false;
  // Solo ports del catálogo (o derivados declarados): un port personalizado
  // llamado p. ej. «VODKA Test» (id `vodka-test`) no usa el árbol XGameSave.
  const ids = [];
  if (port.catalogId) ids.push(String(port.catalogId).toLowerCase());
  if ((port.source === 'builtin' || !port.source) && port.id) ids.push(String(port.id).toLowerCase());
  return ids.some((id) => XGAMESAVE_CATALOG_IDS.has(id));
}

function versionDirs(containerDir) {
  let entries;
  try {
    entries = fs.readdirSync(containerDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const m = VODKA_VERSION_RE.exec(entry.name);
    if (m) out.push({ name: entry.name, version: Number(m[1]), path: path.join(containerDir, entry.name) });
  }
  out.sort((a, b) => b.version - a.version);
  return out;
}

/** Un contenedor versionado de VODKA: carpeta <nombre>~<hash FNV> con vN válidos. */
function isVodkaContainer(dirPath, name) {
  if (!VODKA_CONTAINER_RE.test(name)) return false;
  return versionDirs(dirPath).some((v) => fs.existsSync(path.join(v.path, 'manifest')));
}

/** Busca contenedores VODKA a cualquier profundidad dentro de un árbol de partidas. */
function findVodkaContainers(root) {
  const found = [];
  if (!root || !dirExists(root)) return found;
  const stack = [{ dir: root, depth: 0, prefix: [] }];
  let guard = 0;
  while (stack.length && guard < 5000) {
    guard += 1;
    const { dir, depth, prefix } = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const full = path.join(dir, entry.name);
      if (isVodkaContainer(full, entry.name)) {
        const versions = versionDirs(full).filter((v) => fs.existsSync(path.join(v.path, 'manifest')));
        let mtimeMs = 0;
        try {
          mtimeMs = fs.statSync(full).mtimeMs;
        } catch {
          /* ignorar */
        }
        found.push({
          name: entry.name, path: full, depth: depth + 1, prefix: [...prefix, entry.name],
          version: versions.length ? versions[0].version : 0, mtimeMs,
        });
        continue;
      }
      stack.push({ dir: full, depth: depth + 1, prefix: [...prefix, entry.name] });
    }
  }
  return found;
}

/** Contenedores antiguos (sin versión) que conviene conservar al recolocar el árbol. */
function findLegacyVodkaDirs(root) {
  const out = [];
  if (!root || !dirExists(root)) return out;
  const stack = [root];
  let guard = 0;
  while (stack.length && guard < 5000) {
    guard += 1;
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const full = path.join(dir, entry.name);
      if (isVodkaContainer(full, entry.name)) continue;
      if (VODKA_LEGACY_RE.test(entry.name)) {
        out.push({ name: entry.name, path: full });
        continue;
      }
      stack.push(full);
    }
  }
  return out;
}

/** Diagnóstico: ¿están los contenedores en saves\<perfil>\<config>\<contenedor>\vN? */
function analyzeVodkaLayout(savesDir) {
  const containers = findVodkaContainers(savesDir);
  if (!containers.length) return { containers: 0, canonical: 0, misplaced: 0, needsRepair: false, profile: '', config: '' };
  const canonical = containers.filter((c) => c.depth === 3);
  const keys = new Set(canonical.map((c) => `${c.prefix[0]}\u0000${c.prefix[1]}`));
  const needsRepair = canonical.length !== containers.length || keys.size !== 1;
  let profile = '';
  let config = '';
  if (keys.size === 1) {
    [profile, config] = [...keys][0].split('\u0000');
  }
  return {
    containers: containers.length,
    canonical: canonical.length,
    misplaced: containers.length - canonical.length,
    needsRepair,
    profile,
    config,
  };
}

function cleanSegment(value, fallback) {
  const s = String(value || '').trim();
  if (!s || s === '.' || s === '..' || /[\\/:*?"<>|]/.test(s)) return fallback;
  return s;
}

/** Perfil/config que ya usa un árbol válido, para no cambiarlos al recolocar otro. */
function preferredVodkaLayout(...dirs) {
  for (const dir of dirs) {
    const a = analyzeVodkaLayout(dir);
    if (a.profile && a.config && a.canonical > 0 && !a.needsRepair) {
      return { profile: a.profile, config: a.config };
    }
  }
  return null;
}

/**
 * Recoloca los contenedores versionados de VODKA en la ruta exacta que lee el
 * juego. Si el árbol ya es válido (o no tiene contenedores VODKA) no lo toca.
 * Ante contenedores repetidos se queda con la versión más alta.
 */
/**
 * Copia a `dst` todo el contenido de `src` que NO sea un contenedor VODKA ni
 * una carpeta antigua de partidas (esas se recolocan aparte). Poda las carpetas
 * que quedan vacías para no dejar restos de la estructura antigua.
 * Devuelve true si copió algo.
 */
function copyPreservingUnrelated(src, dst) {
  let entries;
  try {
    entries = fs.readdirSync(src, { withFileTypes: true });
  } catch {
    return false;
  }
  let copied = false;
  for (const entry of entries) {
    const full = path.join(src, entry.name);
    if (entry.isDirectory()) {
      if (isVodkaContainer(full, entry.name) || VODKA_LEGACY_RE.test(entry.name)) continue;
      const subDst = path.join(dst, entry.name);
      fs.mkdirSync(subDst, { recursive: true });
      const any = copyPreservingUnrelated(full, subDst);
      if (!any) {
        try { fs.rmdirSync(subDst); } catch { /* no vacía o ya no existe */ }
      } else {
        copied = true;
      }
    } else if (entry.isFile() || entry.isSymbolicLink()) {
      fs.mkdirSync(dst, { recursive: true });
      fs.copyFileSync(full, path.join(dst, entry.name));
      copied = true;
    }
  }
  return copied;
}

function normalizeVodkaTree(dir, preferred = null) {
  const containers = findVodkaContainers(dir);
  if (!containers.length) return { changed: false, containers: 0 };
  const analysis = analyzeVodkaLayout(dir);
  const profile = cleanSegment(preferred && preferred.profile, '') || cleanSegment(analysis.profile, '') || VODKA_PROFILE;
  const config = cleanSegment(preferred && preferred.config, '') || cleanSegment(analysis.config, '') || VODKA_CONFIG;
  if (!analysis.needsRepair && analysis.profile === profile && analysis.config === config) {
    return { changed: false, containers: containers.length };
  }
  const byName = new Map();
  for (const c of containers) {
    const prev = byName.get(c.name);
    if (!prev || c.version > prev.version || (c.version === prev.version && c.mtimeMs > prev.mtimeMs)) byName.set(c.name, c);
  }
  const temp = `${dir}.paddock-norm-${process.pid}-${Date.now()}`;
  try {
    fs.rmSync(temp, { recursive: true, force: true });
    fs.mkdirSync(temp, { recursive: true });
    // Conserva archivos y carpetas ajenos a las partidas VODKA (notas, otros
    // títulos, registros…) para no perder nada al recolocar el árbol.
    copyPreservingUnrelated(dir, temp);
    const dest = path.join(temp, profile, config);
    fs.mkdirSync(dest, { recursive: true });
    const legacy = findLegacyVodkaDirs(dir);
    for (const c of byName.values()) {
      fs.cpSync(c.path, path.join(dest, c.name), { recursive: true, force: true });
    }
    for (const old of legacy) {
      if (!byName.has(old.name) && !fs.existsSync(path.join(dest, old.name))) {
        fs.cpSync(old.path, path.join(dest, old.name), { recursive: true, force: true });
      }
    }
    fs.rmSync(dir, { recursive: true, force: true });
    fs.renameSync(temp, dir);
  } catch (err) {
    try {
      fs.rmSync(temp, { recursive: true, force: true });
    } catch {
      /* ignorar */
    }
    throw new Error(`No se pudieron recolocar las partidas de VODKA: ${err.message}`);
  }
  return { changed: true, containers: byName.size };
}

// ---------------------------------------------------------------------------
// Copias de seguridad
// ---------------------------------------------------------------------------

function backupsRoot(ctx, portId) {
  return path.join(ctx.dataDir, 'save-backups', portId);
}

function listBackups(ctx, portId) {
  const root = backupsRoot(ctx, portId);
  let entries;
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    const meta = readJsonFile(path.join(dir, 'meta.json'), null);
    if (!meta || typeof meta !== 'object') continue;
    out.push({
      id: entry.name,
      createdAt: meta.createdAt || null,
      slots: Number(meta.slots) || 0,
      files: Number(meta.files) || 0,
      bytes: Number(meta.bytes) || 0,
      newest: meta.newest || null,
      note: meta.note || '',
      path: dir,
      savesPath: path.join(dir, 'saves'),
    });
  }
  out.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || String(b.id).localeCompare(String(a.id)));
  return out;
}

function pruneBackups(ctx, portId, keep = MAX_BACKUPS_KEPT, protectId = '') {
  const all = listBackups(ctx, portId);
  const excess = all.length - keep;
  if (excess <= 0) return;
  // Los más antiguos son los últimos de `all` (orden descendente por fecha).
  // `protectId` nunca se poda: si se está restaurando esa copia, se sacrifica
  // la siguiente más antigua en su lugar.
  const removable = all.filter((b) => b.id !== protectId);
  const doomed = removable.slice(Math.max(0, removable.length - excess));
  for (const backup of doomed) {
    try {
      fs.rmSync(backup.path, { recursive: true, force: true });
    } catch {
      /* mejor-effort */
    }
  }
}

/** Crea una copia de seguridad de las partidas actuales del port. */
function createBackup({ ctx, portId, savesDir, note = '', prefix = '', protectId = '' }) {
  const info = inspectSaves(savesDir);
  if (!info.hasContent) throw new Error('No hay partidas que copiar en este port.');
  const root = backupsRoot(ctx, portId);
  fs.mkdirSync(root, { recursive: true });
  const stamp = new Date().toISOString().replace(/\.\d+Z$/, '').replace(/[-:]/g, '');
  let id = `${prefix}${stamp}`;
  let n = 2;
  while (fs.existsSync(path.join(root, id))) {
    id = `${prefix}${stamp}-${n}`;
    n += 1;
  }
  const dir = path.join(root, id);
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.cpSync(savesDir, path.join(dir, 'saves'), { recursive: true, force: true });
    const meta = { createdAt: nowIso(), slots: info.slots, files: info.files, bytes: info.bytes, newest: info.newest, note: note || '' };
    writeJsonAtomic(path.join(dir, 'meta.json'), meta);
    pruneBackups(ctx, portId, MAX_BACKUPS_KEPT, protectId);
    return { id, ...meta, path: dir, savesPath: path.join(dir, 'saves') };
  } catch (err) {
    // No dejar copias a medias sin meta.json (listBackups las ignoraría).
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignorar */ }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Operaciones sobre las partidas de un port
// ---------------------------------------------------------------------------

function findPort(cfg, portId) {
  const port = cfg.ports.find((p) => p.id === portId);
  if (!port) throw new Error(`Port desconocido: ${portId}`);
  return port;
}

function assertPortReady(port) {
  if (!port.folder || !dirExists(port.folder)) {
    throw new Error(`${port.name} no está instalado todavía. Instálalo o ubica su carpeta antes de gestionar sus partidas.`);
  }
}

function targetLocation(cfg, portId, ctx) {
  const port = findPort(cfg, portId);
  assertPortReady(port);
  const loc = resolveSaveLocation(port, ctx, cfg);
  if (!loc.savesDir) throw new Error(`No se pudo determinar la carpeta de partidas de ${port.name}.`);
  assertSafeSavesTarget(port, loc, cfg, ctx);
  return { port, loc };
}

function normPathKey(p) {
  const resolved = path.resolve(String(p || ''));
  const trimmed = resolved.replace(/[\\/]+$/, '') || resolved;
  return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed;
}

/** ¿`child` es igual o está dentro de `parent`? */
function pathContains(parent, child) {
  const p = normPathKey(parent);
  const c = normPathKey(child);
  if (c === p) return true;
  const prefix = p.endsWith(path.sep) ? p : `${p}${path.sep}`;
  return c.startsWith(prefix);
}

/**
 * Evita que un `saveDir` personalizado mal puesto convierta operaciones de
 * partidas en borrados/renombrados de carpetas críticas (raíz, home, port,
 * juego, datos de Paddock o carpetas de sistema).
 */
function assertSafeSavesTarget(port, loc, cfg, ctx) {
  const dir = String((loc && loc.savesDir) || '');
  if (!dir) throw new Error(`No se pudo determinar la carpeta de partidas de ${port.name}.`);
  const resolved = path.resolve(dir);
  if (path.dirname(resolved) === resolved) {
    throw new Error('La carpeta de partidas no puede ser la raíz de una unidad.');
  }
  let existingStat = null;
  try { existingStat = fs.statSync(resolved); } catch { /* no existe todavía */ }
  if (existingStat && !existingStat.isDirectory()) {
    throw new Error(`La carpeta de partidas de ${port.name} apunta a un archivo existente, no a una carpeta: ${resolved}`);
  }
  const protectedDirs = [
    os.homedir(),
    ctx && ctx.dataDir,
    ctx && ctx.portsDir,
    port && port.folder,
    cfg && cfg.game && cfg.game.folder,
    cfg && cfg.game && cfg.game.exe ? path.dirname(cfg.game.exe) : '',
  ].filter((p) => p && String(p).trim());
  const parts = resolved.split(/[\\/]+/).map((s) => s.toLowerCase()).filter(Boolean);
  // Nunca operar sobre carpetas del sistema ni sobre sus antecesoras.
  if (parts.includes('windows') || parts.includes('system32') || parts.includes('program files') || parts.includes('program files (x86)')) {
    throw new Error(`Por seguridad, ${port.name} no puede usar como carpeta de partidas ${resolved}.`);
  }
  for (const p of protectedDirs) {
    const prot = path.resolve(String(p));
    if (pathContains(prot, resolved) && normPathKey(prot) === normPathKey(resolved)) {
      throw new Error(`Por seguridad, ${port.name} no puede usar como carpeta de partidas ${resolved}.`);
    }
    if (normPathKey(resolved) === normPathKey(prot) || pathContains(resolved, prot)) {
      throw new Error(`Por seguridad, la carpeta de partidas de ${port.name} (${resolved}) no puede ser ni contener ${prot}.`);
    }
  }
}

function assertClearableSavesDir(port, loc, cfg, ctx) {
  assertSafeSavesTarget(port, loc, cfg, ctx);
  if (loc.isOverride) {
    const resolved = path.resolve(loc.savesDir);
    const parts = resolved.split(/[\\/]+/).map((s) => s.toLowerCase()).filter(Boolean);
    if (path.basename(resolved).toLowerCase() !== 'saves' && !parts.includes('7952987a')) {
      throw new Error('Por seguridad, «Borrar partidas» solo vacía carpetas de partidas (…\\7952987A\\saves). Ajusta la carpeta de partidas o bórrala manualmente.');
    }
  }
}

/** Borra restos de sustituciones anteriores (.paddock-old-* / .paddock-tmp-*). */
function cleanupSavesSiblings(targetSavesDir) {
  if (!targetSavesDir) return;
  const parent = path.dirname(targetSavesDir);
  const base = `${path.basename(targetSavesDir)}.paddock-`;
  let entries;
  try {
    entries = fs.readdirSync(parent, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (!entry.name.startsWith(`${base}old-`) && !entry.name.startsWith(`${base}tmp-`)) continue;
    try {
      fs.rmSync(path.join(parent, entry.name), { recursive: true, force: true });
    } catch {
      /* puede estar bloqueado; se reintentará en la próxima operación */
    }
  }
}

function replaceSavesDir(targetSavesDir, sourceDir, restoreBackupInfo, options = {}) {
  fs.mkdirSync(path.dirname(targetSavesDir), { recursive: true });
  cleanupSavesSiblings(targetSavesDir);
  const suffix = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const staging = `${targetSavesDir}.paddock-tmp-${suffix}`;
  const oldDir = `${targetSavesDir}.paddock-old-${suffix}`;
  let movedOld = false;
  try {
    fs.rmSync(staging, { recursive: true, force: true });
    fs.cpSync(sourceDir, staging, { recursive: true, force: true });
    if (options.normalizeVodka) normalizeVodkaTree(staging, options.preferred || null);
    // En vez de borrar las partidas actuales antes de colocar las nuevas, se
    // apartan temporalmente: si el renombrado falla, se restauran intactas.
    fs.rmSync(oldDir, { recursive: true, force: true });
    if (fs.existsSync(targetSavesDir)) {
      fs.renameSync(targetSavesDir, oldDir);
      movedOld = true;
    }
    try {
      fs.renameSync(staging, targetSavesDir);
    } catch (err) {
      if (movedOld) {
        try { fs.renameSync(oldDir, targetSavesDir); movedOld = false; } catch { /* se intenta con la copia */ }
      }
      throw err;
    }
    if (movedOld) {
      try { fs.rmSync(oldDir, { recursive: true, force: true }); } catch { /* se limpia en el próximo intento */ }
    }
  } catch (err) {
    try {
      fs.rmSync(staging, { recursive: true, force: true });
    } catch {
      /* ignorar */
    }
    if (!fs.existsSync(targetSavesDir) && restoreBackupInfo && dirExists(restoreBackupInfo.savesPath)) {
      try {
        fs.cpSync(restoreBackupInfo.savesPath, targetSavesDir, { recursive: true, force: true });
      } catch {
        /* la copia de seguridad sigue disponible en save-backups */
      }
    }
    throw new Error(`No se pudieron escribir las partidas: ${err.message}`);
  }
}

/**
 * Importa partidas en un port desde otra carpeta (otro port, copia de
 * seguridad, carpeta elegida…). Si el port ya tenía partidas, hace una copia
 * de seguridad automática antes de sustituirlas.
 */
function importSaves({ cfg, ctx, portId, sourcePath, sourceLabel = '' }) {
  const { port, loc } = targetLocation(cfg, portId, ctx);
  const source = locateSavesRoot(sourcePath);
  if (!source || source.files === 0) {
    throw new Error('No se encontraron partidas en la carpeta de origen. Elige la carpeta que contiene las partidas (o su copia de seguridad).');
  }
  const srcKey = normPathKey(source.savesRoot);
  const dstKey = normPathKey(loc.savesDir);
  if (srcKey === dstKey) throw new Error(`${port.name} ya usa esa misma carpeta de partidas: elige otro origen.`);
  if (pathContains(source.savesRoot, loc.savesDir) || pathContains(loc.savesDir, source.savesRoot)) {
    throw new Error('La carpeta de origen y la de destino se contienen una a la otra. Elige otra carpeta.');
  }
  const before = inspectSaves(loc.savesDir);
  let backup = null;
  if (before.files > 0) {
    backup = createBackup({
      ctx, portId, savesDir: loc.savesDir, prefix: 'auto-',
      note: `Antes de importar${sourceLabel ? ` desde ${sourceLabel}` : ''}`,
    });
  }
  const xgame = usesXGameSaveLayout(port);
  const preferred = xgame ? preferredVodkaLayout(loc.savesDir, source.savesRoot) : null;
  replaceSavesDir(loc.savesDir, source.savesRoot, backup, { normalizeVodka: xgame, preferred });
  const after = inspectSaves(loc.savesDir);
  return {
    ok: true, portId, targetSavesDir: loc.savesDir, backup,
    slots: after.slots, files: after.files, bytes: after.bytes, newest: after.newest,
  };
}

function backupPortSaves({ cfg, ctx, portId, note = '' }) {
  const { port, loc } = targetLocation(cfg, portId, ctx);
  const info = inspectSaves(loc.savesDir);
  if (!info.hasContent) throw new Error(`${port.name} no tiene partidas que copiar todavía.`);
  const entry = createBackup({ ctx, portId, savesDir: loc.savesDir, note });
  return { ok: true, portId, backup: entry };
}

function restoreBackup({ cfg, ctx, portId, backupId }) {
  const { port, loc } = targetLocation(cfg, portId, ctx);
  const backup = listBackups(ctx, portId).find((b) => b.id === backupId);
  if (!backup) throw new Error('La copia de seguridad ya no existe.');
  if (!dirExists(backup.savesPath)) throw new Error('La copia de seguridad está incompleta (falta su carpeta «saves»).');
  const before = inspectSaves(loc.savesDir);
  let autoBackup = null;
  if (before.files > 0) {
    // La copia que se va a restaurar queda protegida frente a la poda.
    autoBackup = createBackup({
      ctx, portId, savesDir: loc.savesDir, prefix: 'auto-',
      note: `Antes de restaurar la copia ${backup.id}`, protectId: backup.id,
    });
  }
  const xgame = usesXGameSaveLayout(port);
  const preferred = xgame ? preferredVodkaLayout(loc.savesDir, backup.savesPath) : null;
  replaceSavesDir(loc.savesDir, backup.savesPath, autoBackup, { normalizeVodka: xgame, preferred });
  const after = inspectSaves(loc.savesDir);
  return { ok: true, portId, restoredFrom: backup.id, autoBackup, slots: after.slots, files: after.files, bytes: after.bytes, targetSavesDir: loc.savesDir, portName: port.name };
}

/**
 * Repara la ubicación de las partidas de VODKA si quedaron en un árbol que el
 * juego no lee (plano o con un nivel de más). Guarda copia automática antes.
 */
function repairPortSaves({ cfg, ctx, portId }) {
  const { port, loc } = targetLocation(cfg, portId, ctx);
  const before = inspectSaves(loc.savesDir);
  const analysis = usesXGameSaveLayout(port) ? analyzeVodkaLayout(loc.savesDir) : { containers: 0, needsRepair: false };
  if (!analysis.containers || !analysis.needsRepair) {
    return { ok: true, portId, portName: port.name, nothing: true, slots: before.slots, files: before.files, bytes: before.bytes, targetSavesDir: loc.savesDir };
  }
  const backup = createBackup({ ctx, portId, savesDir: loc.savesDir, prefix: 'auto-', note: 'Antes de reparar la ubicación de las partidas' });
  const preferred = preferredVodkaLayout(loc.savesDir);
  replaceSavesDir(loc.savesDir, loc.savesDir, backup, { normalizeVodka: true, preferred });
  const after = inspectSaves(loc.savesDir);
  return {
    ok: true, portId, portName: port.name, backup,
    slots: after.slots, files: after.files, bytes: after.bytes, newest: after.newest, targetSavesDir: loc.savesDir,
  };
}

function deleteBackup({ ctx, portId, backupId }) {
  const backup = listBackups(ctx, portId).find((b) => b.id === backupId);
  if (!backup) throw new Error('La copia de seguridad ya no existe.');
  fs.rmSync(backup.path, { recursive: true, force: true });
  return { ok: true };
}

function clearPortSaves({ cfg, ctx, portId }) {
  const { port, loc } = targetLocation(cfg, portId, ctx);
  assertClearableSavesDir(port, loc, cfg, ctx);
  const before = inspectSaves(loc.savesDir);
  if (!before.hasContent) return { ok: true, portId, nothing: true };
  const backup = createBackup({ ctx, portId, savesDir: loc.savesDir, prefix: 'auto-', note: 'Antes de borrar las partidas' });
  fs.rmSync(loc.savesDir, { recursive: true, force: true });
  return { ok: true, portId, backup, portName: port.name };
}

// ---------------------------------------------------------------------------
// Vista general: ports, orígenes detectados y copias
// ---------------------------------------------------------------------------

function overview({ cfg, ctx }) {
  const appData = appDataDir(ctx);
  const localAppData = localAppDataDir(ctx);
  const ports = cfg.ports.map((port) => {
    const loc = resolveSaveLocation(port, ctx, cfg);
    const info = inspectSaves(loc.savesDir);
    const cat = port.catalogId ? CATALOG_BY_ID[port.catalogId] : null;
    const layout = usesXGameSaveLayout(port) && loc.savesDir ? analyzeVodkaLayout(loc.savesDir) : null;
    return {
      portId: port.id,
      needsRepair: Boolean(layout && layout.needsRepair),
      name: port.name,
      icon: port.icon || (cat && cat.icon) || '',
      monogram: port.monogram,
      colors: port.colors,
      installed: Boolean(port.folder && dirExists(port.folder)),
      dataDir: loc.dataDir,
      savesDir: loc.savesDir,
      isOverride: loc.isOverride,
      exists: info.exists,
      slots: info.slots,
      files: info.files,
      bytes: info.bytes,
      newest: info.newest,
      backupsCount: listBackups(ctx, port.id).length,
      saveNote: (cat && cat.saveNote) || '',
    };
  });

  const sources = [];
  const seen = new Set();
  for (const p of ports) {
    if (!p.files || !p.savesDir) continue;
    const key = pathKey(p.savesDir);
    if (seen.has(key)) continue;
    seen.add(key);
    sources.push({
      id: `port:${p.portId}`, kind: 'port', portId: p.portId,
      label: p.name, detail: 'Partidas guardadas en este launcher',
      savesDir: p.savesDir, slots: p.slots, files: p.files, bytes: p.bytes, newest: p.newest,
    });
  }
  const pushExternal = (label, savesDir, kind = 'external', detail = '') => {
    if (!dirExists(savesDir)) return;
    const key = pathKey(savesDir);
    if (seen.has(key)) return;
    const info = inspectSaves(savesDir);
    if (!info.hasContent) return;
    seen.add(key);
    sources.push({ id: `${kind}:${key}`, kind, label, detail, savesDir, slots: info.slots, files: info.files, bytes: info.bytes, newest: info.newest });
  };
  pushExternal('Lanzador oficial de VODKA', path.join(appData, 'app.skuza.vodka', 'data', PROFILE_ID, 'saves'), 'external', 'Datos de %APPDATA%\\app.skuza.vodka');
  pushExternal('LarpCity (AppData)', path.join(localAppData, 'larp', 'data', PROFILE_ID, 'saves'), 'external', 'Datos de %LOCALAPPDATA%\\larp');
  pushExternal('Victory (AppData)', path.join(localAppData, 'victory', 'data', PROFILE_ID, 'saves'), 'external', 'Datos de %LOCALAPPDATA%\\victory');
  pushExternal('Darner (AppData)', path.join(localAppData, 'darner', 'data', PROFILE_ID, 'saves'), 'external', 'Datos de %LOCALAPPDATA%\\darner');
  // Otras carpetas de %LOCALAPPDATA% con nombres relacionados (larp/americas/gta/victory/darner/leila).
  try {
    for (const entry of fs.readdirSync(localAppData, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const lower = entry.name.toLowerCase();
      if (!/(larp|americas|gta|victory|darner|leila)/.test(lower)) continue;
      const baseDir = path.join(localAppData, entry.name);
      const candidates = [path.join(baseDir, 'data', PROFILE_ID, 'saves')];
      try {
        for (const sub of fs.readdirSync(baseDir, { withFileTypes: true })) {
          if (sub.isDirectory()) candidates.push(path.join(baseDir, sub.name, 'data', PROFILE_ID, 'saves'));
        }
      } catch {
        /* sin permiso */
      }
      for (const savesDir of candidates) pushExternal(entry.name, savesDir, 'external', 'Detectado en %LOCALAPPDATA%');
    }
  } catch {
    /* sin %LOCALAPPDATA% */
  }
  // Copias de seguridad de VODKA en Documentos\VODKA-Backups.
  try {
    const backupsDir = path.join(os.homedir(), 'Documents', 'VODKA-Backups');
    if (dirExists(backupsDir)) {
      for (const entry of fs.readdirSync(backupsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const base = path.join(backupsDir, entry.name);
        const nested = path.join(base, 'saves');
        pushExternal(`Copia de VODKA · ${entry.name}`, dirExists(nested) ? nested : base, 'backup', 'Documentos\\VODKA-Backups');
      }
    }
  } catch {
    /* sin carpeta de copias */
  }
  sources.sort((a, b) => String(b.newest || '').localeCompare(String(a.newest || '')));
  return { ports, sources };
}

// ---------------------------------------------------------------------------
// Variante asíncrona (fs.promises) para no bloquear el proceso principal de la
// app mientras se inspeccionan carpetas de partidas en discos lentos. Las
// mutaciones (importar, restaurar, borrar, copias) siguen usando la API síncrona.
// ---------------------------------------------------------------------------

async function dirExistsAsync(p) {
  if (!p) return false;
  try {
    return (await fs.promises.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function fileExistsAsync(p) {
  if (!p) return false;
  try {
    return (await fs.promises.stat(p)).isFile();
  } catch {
    return false;
  }
}

async function inspectSavesAsync(savesDir) {
  const empty = { exists: false, slots: 0, slotNames: [], files: 0, bytes: 0, newest: null, hasContent: false };
  if (!savesDir || !(await dirExistsAsync(savesDir))) return empty;
  let files = 0;
  let bytes = 0;
  let newestMs = 0;
  const slots = new Set();
  const stack = [savesDir];
  let guard = 0;
  while (stack.length && guard < 6000) {
    guard += 1;
    const dir = stack.pop();
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const match = SLOT_RE.exec(entry.name);
      if (match && entry.isDirectory()) slots.add(match[1].toUpperCase());
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          const st = await fs.promises.stat(full);
          files += 1;
          bytes += st.size;
          if (st.mtimeMs > newestMs) newestMs = st.mtimeMs;
        } catch {
          /* archivo movido mientras se leía */
        }
      }
    }
  }
  return {
    exists: true,
    slots: slots.size,
    slotNames: [...slots].sort(),
    files,
    bytes,
    newest: newestMs ? new Date(newestMs).toISOString() : null,
    hasContent: files > 0,
  };
}

async function locateSavesRootAsync(folder) {
  if (!folder || !(await dirExistsAsync(folder))) return null;
  const root = path.resolve(folder);
  const direct = [
    path.join(root, PROFILE_ID, 'saves'),
    path.join(root, 'saves'),
    path.join(root, 'data', PROFILE_ID, 'saves'),
    root,
  ];
  const rootHasDirectSavesAsync = async (dir) => {
    let entries;
    try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return false; }
    return entries.some((entry) => entry.isDirectory() && (
      SLOT_RE.test(entry.name) || VODKA_CONTAINER_RE.test(entry.name)
      || entry.name === PROFILE_ID || entry.name === VODKA_PROFILE
    ));
  };
  for (const dir of direct) {
    if (!(await dirExistsAsync(dir))) continue;
    const base = path.basename(dir).toLowerCase();
    if (dir === root) {
      if (base === 'saves') {
        const info = await inspectSavesAsync(root);
        if (info.files > 0) return { savesRoot: root, ...info };
      } else if (await rootHasDirectSavesAsync(root)) {
        const info = await inspectSavesAsync(root);
        if (info.slots > 0) return { savesRoot: root, ...info };
      }
      continue;
    }
    const info = await inspectSavesAsync(dir);
    if (info.slots > 0 || (base === 'saves' && info.files > 0)) {
      return { savesRoot: path.resolve(dir), ...info };
    }
  }
  let best = null;
  const queue = [{ dir: root, depth: 0 }];
  let visited = 0;
  while (queue.length && visited < 500) {
    visited += 1;
    const { dir, depth } = queue.shift();
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const child = path.join(dir, entry.name);
      if (entry.name.toLowerCase() === 'saves') {
        const info = await inspectSavesAsync(child);
        if (info.files > 0) {
          const candidate = { savesRoot: path.resolve(child), ...info };
          if (!best || candidate.slots > best.slots || (candidate.slots === best.slots && String(candidate.newest || '') > String(best.newest || ''))) {
            best = candidate;
          }
        }
        continue;
      }
      if (depth < 3) queue.push({ dir: child, depth: depth + 1 });
    }
  }
  return best;
}

async function versionDirsAsync(containerDir) {
  let entries;
  try {
    entries = await fs.promises.readdir(containerDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const m = VODKA_VERSION_RE.exec(entry.name);
    if (m) out.push({ name: entry.name, version: Number(m[1]), path: path.join(containerDir, entry.name) });
  }
  out.sort((a, b) => b.version - a.version);
  return out;
}

async function isVodkaContainerAsync(dirPath, name) {
  if (!VODKA_CONTAINER_RE.test(name)) return false;
  for (const v of await versionDirsAsync(dirPath)) {
    if (await fileExistsAsync(path.join(v.path, 'manifest'))) return true;
  }
  return false;
}

async function findVodkaContainersAsync(root) {
  const found = [];
  if (!root || !(await dirExistsAsync(root))) return found;
  const stack = [{ dir: root, depth: 0, prefix: [] }];
  let guard = 0;
  while (stack.length && guard < 5000) {
    guard += 1;
    const { dir, depth, prefix } = stack.pop();
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const full = path.join(dir, entry.name);
      if (await isVodkaContainerAsync(full, entry.name)) {
        let version = 0;
        for (const v of await versionDirsAsync(full)) {
          if (await fileExistsAsync(path.join(v.path, 'manifest'))) { version = v.version; break; }
        }
        let mtimeMs = 0;
        try { mtimeMs = (await fs.promises.stat(full)).mtimeMs; } catch { /* ignorar */ }
        found.push({ name: entry.name, path: full, depth: depth + 1, prefix: [...prefix, entry.name], version, mtimeMs });
        continue;
      }
      stack.push({ dir: full, depth: depth + 1, prefix: [...prefix, entry.name] });
    }
  }
  return found;
}

async function analyzeVodkaLayoutAsync(savesDir) {
  const containers = await findVodkaContainersAsync(savesDir);
  if (!containers.length) return { containers: 0, canonical: 0, misplaced: 0, needsRepair: false, profile: '', config: '' };
  const canonical = containers.filter((c) => c.depth === 3);
  const keys = new Set(canonical.map((c) => `${c.prefix[0]}\u0000${c.prefix[1]}`));
  const needsRepair = canonical.length !== containers.length || keys.size !== 1;
  let profile = '';
  let config = '';
  if (keys.size === 1) [profile, config] = [...keys][0].split('\u0000');
  return {
    containers: containers.length,
    canonical: canonical.length,
    misplaced: containers.length - canonical.length,
    needsRepair,
    profile,
    config,
  };
}

async function resolveSaveLocationAsync(port, ctx = {}, cfg = null) {
  if (port && port.saveDir && String(port.saveDir).trim()) {
    let raw = expandTemplate(port.saveDir, port, ctx, cfg);
    if (raw && !path.isAbsolute(raw) && port.folder) raw = path.join(port.folder, raw);
    const savesDir = path.resolve(raw);
    return { dataDir: '', savesDir, exists: await dirExistsAsync(savesDir), isOverride: true };
  }
  const candidates = candidateDataDirs(port, ctx, cfg);
  let chosen = '';
  for (const dir of candidates) {
    if (await dirExistsAsync(path.join(dir, PROFILE_ID, 'saves'))) { chosen = dir; break; }
  }
  if (!chosen) chosen = candidates[0] || '';
  const savesDir = chosen ? path.join(chosen, PROFILE_ID, 'saves') : '';
  return { dataDir: chosen, savesDir, exists: savesDir ? await dirExistsAsync(savesDir) : false, isOverride: false };
}

async function listBackupsAsync(ctx, portId) {
  const root = backupsRoot(ctx, portId);
  let entries;
  try {
    entries = await fs.promises.readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(root, entry.name);
    let meta = null;
    try {
      meta = JSON.parse(await fs.promises.readFile(path.join(dir, 'meta.json'), 'utf8'));
    } catch {
      continue;
    }
    if (!meta || typeof meta !== 'object') continue;
    out.push({
      id: entry.name,
      createdAt: meta.createdAt || null,
      slots: Number(meta.slots) || 0,
      files: Number(meta.files) || 0,
      bytes: Number(meta.bytes) || 0,
      newest: meta.newest || null,
      note: meta.note || '',
      path: dir,
      savesPath: path.join(dir, 'saves'),
    });
  }
  out.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')) || String(b.id).localeCompare(String(a.id)));
  return out;
}

async function overviewAsync({ cfg, ctx }) {
  const appData = appDataDir(ctx);
  const localAppData = localAppDataDir(ctx);
  const ports = await Promise.all(cfg.ports.map(async (port) => {
    const loc = await resolveSaveLocationAsync(port, ctx, cfg);
    const info = await inspectSavesAsync(loc.savesDir);
    const cat = port.catalogId ? CATALOG_BY_ID[port.catalogId] : null;
    const layout = usesXGameSaveLayout(port) && loc.savesDir ? await analyzeVodkaLayoutAsync(loc.savesDir) : null;
    const backups = await listBackupsAsync(ctx, port.id);
    return {
      portId: port.id,
      needsRepair: Boolean(layout && layout.needsRepair),
      name: port.name,
      icon: port.icon || (cat && cat.icon) || '',
      monogram: port.monogram,
      colors: port.colors,
      installed: Boolean(port.folder && await dirExistsAsync(port.folder)),
      dataDir: loc.dataDir,
      savesDir: loc.savesDir,
      isOverride: loc.isOverride,
      exists: info.exists,
      slots: info.slots,
      files: info.files,
      bytes: info.bytes,
      newest: info.newest,
      backupsCount: backups.length,
      saveNote: (cat && cat.saveNote) || '',
    };
  }));

  const sources = [];
  const seen = new Set();
  for (const p of ports) {
    if (!p.files || !p.savesDir) continue;
    const key = pathKey(p.savesDir);
    if (seen.has(key)) continue;
    seen.add(key);
    sources.push({
      id: `port:${p.portId}`, kind: 'port', portId: p.portId,
      label: p.name, detail: 'Partidas guardadas en este launcher',
      savesDir: p.savesDir, slots: p.slots, files: p.files, bytes: p.bytes, newest: p.newest,
    });
  }
  const pushExternal = async (label, savesDir, kind = 'external', detail = '') => {
    if (!(await dirExistsAsync(savesDir))) return;
    const key = pathKey(savesDir);
    if (seen.has(key)) return;
    const info = await inspectSavesAsync(savesDir);
    if (!info.hasContent) return;
    seen.add(key);
    sources.push({ id: `${kind}:${key}`, kind, label, detail, savesDir, slots: info.slots, files: info.files, bytes: info.bytes, newest: info.newest });
  };
  await pushExternal('Lanzador oficial de VODKA', path.join(appData, 'app.skuza.vodka', 'data', PROFILE_ID, 'saves'), 'external', 'Datos de %APPDATA%\\app.skuza.vodka');
  await pushExternal('LarpCity (AppData)', path.join(localAppData, 'larp', 'data', PROFILE_ID, 'saves'), 'external', 'Datos de %LOCALAPPDATA%\\larp');
  await pushExternal('Victory (AppData)', path.join(localAppData, 'victory', 'data', PROFILE_ID, 'saves'), 'external', 'Datos de %LOCALAPPDATA%\\victory');
  await pushExternal('Darner (AppData)', path.join(localAppData, 'darner', 'data', PROFILE_ID, 'saves'), 'external', 'Datos de %LOCALAPPDATA%\\darner');
  try {
    for (const entry of await fs.promises.readdir(localAppData, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const lower = entry.name.toLowerCase();
      if (!/(larp|americas|gta|victory|darner|leila)/.test(lower)) continue;
      const baseDir = path.join(localAppData, entry.name);
      const candidates = [path.join(baseDir, 'data', PROFILE_ID, 'saves')];
      try {
        for (const sub of await fs.promises.readdir(baseDir, { withFileTypes: true })) {
          if (sub.isDirectory()) candidates.push(path.join(baseDir, sub.name, 'data', PROFILE_ID, 'saves'));
        }
      } catch {
        /* sin permiso */
      }
      for (const savesDir of candidates) await pushExternal(entry.name, savesDir, 'external', 'Detectado en %LOCALAPPDATA%');
    }
  } catch {
    /* sin %LOCALAPPDATA% */
  }
  try {
    const backupsDir = path.join(os.homedir(), 'Documents', 'VODKA-Backups');
    if (await dirExistsAsync(backupsDir)) {
      for (const entry of await fs.promises.readdir(backupsDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const base = path.join(backupsDir, entry.name);
        const nested = path.join(base, 'saves');
        await pushExternal(`Copia de VODKA · ${entry.name}`, (await dirExistsAsync(nested)) ? nested : base, 'backup', 'Documentos\\VODKA-Backups');
      }
    }
  } catch {
    /* sin carpeta de copias */
  }
  sources.sort((a, b) => String(b.newest || '').localeCompare(String(a.newest || '')));
  return { ports, sources };
}

function openSavesFolder({ cfg, ctx, portId }) {
  const { loc } = targetLocation(cfg, portId, ctx);
  fs.mkdirSync(loc.savesDir, { recursive: true });
  return { ok: true, savesDir: loc.savesDir };
}

module.exports = {
  PROFILE_ID,
  MAX_BACKUPS_KEPT,
  expandTemplate,
  candidateDataDirs,
  resolveSaveLocation,
  inspectSaves,
  locateSavesRoot,
  listBackups,
  createBackup,
  importSaves,
  backupPortSaves,
  restoreBackup,
  repairPortSaves,
  analyzeVodkaLayout,
  usesXGameSaveLayout,
  normalizeVodkaTree,
  deleteBackup,
  clearPortSaves,
  overview,
  overviewAsync,
  inspectSavesAsync,
  locateSavesRootAsync,
  listBackupsAsync,
  analyzeVodkaLayoutAsync,
  openSavesFolder,
};
