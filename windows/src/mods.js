'use strict';

/**
 * Mods: biblioteca comunitaria (índice firmado de aVIary Registry), instalación
 * segura, filtro antivirus (Windows Defender + reglas estáticas), mods locales
 * y gestión de mods por port.
 *
 * Principios de seguridad:
 *  - El índice comunitario se verifica con su firma Ed25519 antes de usarlo.
 *  - Cada archivo descargado se comprueba por tamaño y SHA-256 contra el índice.
 *  - Nunca se ejecuta nada descargado: no se permiten instaladores ni .exe.
 *  - Los ZIP se validan (sin rutas que escapen, sin enlaces, sin bombas ZIP,
 *    sin archivos de juego) y se extraen en una carpeta temporal.
 *  - Los archivos a instalar se validan (cabecera PE en .dll/.asi, sin
 *    extensiones ejecutables) y se analizan con Windows Defender antes de
 *    copiarlos al port.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const installer = require('./installer');
const { readJsonFile, nowIso } = require('./util');

const OFFICIAL_INDEX_URL = 'https://raw.githubusercontent.com/CrumbleCode/aVIary-registry/published/index.json';
// Clave pública Ed25519 del índice oficial de aVIary Registry.
const OFFICIAL_PUBLIC_KEY = 'KKw72u6HhVBbzhwQ3R2Joe+0QqtFpDpha4jct1qmIPM=';

const MAX_ARCHIVE_BYTES = 300 * 1024 * 1024;
const MAX_EXTRACTED_BYTES = 1024 * 1024 * 1024;
const MAX_FILE_BYTES = 250 * 1024 * 1024;
const MAX_ENTRIES = 20000;
const MAX_RATIO = 200;
const MAX_SCRIPT_BYTES = 4 * 1024 * 1024;

// Builds que usa Paddock (respaldo si el índice no trae builds).
const DEFAULT_BUILDS = [
  { id: 'larpcity', name: 'LarpCity', family: 'larp', exe: ['larp.exe'], mods_dirs: ['{exe}/mods', '{root}/mods', '{localappdata}/larp/mods'], exe_files: true },
  { id: 'vodka', name: 'VODKA', family: 'larp', exe: ['vodka.exe'], mods_dirs: ['{exe}/mods'], exe_files: true },
  { id: 'darner', name: 'Darner', family: 'victory', exe: ['darner.exe'], mods_dirs: ['{localappdata}/darner/mods', '{exe}/mods'], exe_files: false },
  { id: 'victory', name: 'VIctory', family: 'victory', exe: ['victory.exe'], mods_dirs: ['{localappdata}/victory/mods'], exe_files: false },
];

const PORT_BUILD_MAP = {
  vodka: 'vodka',
  'vodka-rdna': 'vodka',
  larp: 'larpcity',
  'larp-more-better': 'larpcity',
  'larp-amd': 'larpcity',
  'larp-xmem': 'larpcity',
  clancy: 'larpcity',
  dilih: 'larpcity',
  smoothlarp: 'larpcity',
  darner: 'darner',
  cgbj: 'victory',
  revictory: 'victory',
  'victory-bogdy': 'victory',
};

// Extensiones que el filtro de seguridad nunca instala ni deja pasar en un mod local.
const BLOCKED_EXT = new Set([
  'exe', 'com', 'bat', 'cmd', 'ps1', 'psm1', 'psd1', 'vbs', 'vbe', 'js', 'jse', 'wsf', 'wsh',
  'msi', 'msp', 'msc', 'scr', 'pif', 'lnk', 'url', 'reg', 'hta', 'cpl', 'jar', 'py', 'pyw',
  'sh', 'bash', 'inf', 'gadget', 'application', 'appref-ms', 'vb', 'sys', 'drv',
]);

// ---------------------------------------------------------------------------
// Utilidades generales
// ---------------------------------------------------------------------------

function uid() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function writeFileAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.paddock-${process.pid}-${uid()}.tmp`;
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignorar */ }
    throw err;
  }
}

function lowerPath(p) {
  return path.resolve(p).toLowerCase();
}

function insideRoot(full, root) {
  const f = lowerPath(full);
  const r = lowerPath(root);
  return f === r || f.startsWith(r + path.sep);
}

function extOf(name) {
  const base = String(name || '').split('/').pop().split('\\').pop();
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i + 1).toLowerCase() : '';
}

function isBlockedFile(name) {
  return BLOCKED_EXT.has(extOf(name));
}

function isGameFile(filePath) {
  const name = String(filePath || '').split('/').pop().toLowerCase();
  return name.endsWith('.rpf') || name.startsWith('game_scarlett_master') || name.endsWith('.xvc')
    || name === 'appxmanifest.xml' || name === 'microsoftgame.config';
}

/** Ruta relativa segura para Windows (sin escapes, unidades ni nombres reservados). */
function isSafeRelPath(rel) {
  if (!rel || typeof rel !== 'string') return false;
  if (/[\u0000-\u001f\u007f]/.test(rel)) return false;
  if (/^[a-zA-Z]:/.test(rel) || rel.startsWith('/')) return false;
  const segs = rel.replace(/\/+$/, '').split('/');
  if (!segs.length) return false;
  for (const seg of segs) {
    if (!seg || seg === '.' || seg === '..') return false;
    if (/[<>:"|?*]/.test(seg)) return false;
    if (/[ .]$/.test(seg)) return false;
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(seg)) return false;
  }
  return true;
}

function sanitizeRelFromZip(name) {
  return String(name || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

function compareVersions(a, b) {
  const parse = (v) => {
    const s = String(v == null ? '' : v).trim().replace(/^v/i, '');
    const [core, pre = ''] = s.split('-', 2);
    const nums = core.split('.').map((x) => (/^\d+$/.test(x) ? Number(x) : NaN));
    return { nums, pre, raw: s };
  };
  const pa = parse(a);
  const pb = parse(b);
  if (pa.nums.every(Number.isFinite) && pb.nums.every(Number.isFinite)) {
    const len = Math.max(pa.nums.length, pb.nums.length);
    for (let i = 0; i < len; i += 1) {
      const x = pa.nums[i] || 0;
      const y = pb.nums[i] || 0;
      if (x !== y) return x < y ? -1 : 1;
    }
    if (pa.pre !== pb.pre) {
      if (!pa.pre) return 1;
      if (!pb.pre) return -1;
      return pa.pre.localeCompare(pb.pre, undefined, { numeric: true });
    }
    return 0;
  }
  return pa.raw.localeCompare(pb.raw, undefined, { numeric: true });
}

function latestVersion(entry) {
  const versions = Array.isArray(entry && entry.versions) ? entry.versions : [];
  return versions
    .filter((v) => v && v.available !== false)
    .sort((a, b) => compareVersions(b.version, a.version) || String(b.released || '').localeCompare(String(a.released || '')))[0] || null;
}

function pickText(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'object') return String(value.es || value.en || Object.values(value)[0] || '');
  return '';
}

// ---------------------------------------------------------------------------
// Firma, índice comunitario y caché
// ---------------------------------------------------------------------------

function verifyIndexSignature(body, sigBase64, publicKeyBase64 = OFFICIAL_PUBLIC_KEY) {
  try {
    const raw = Buffer.from(String(publicKeyBase64 || '').trim(), 'base64');
    if (raw.length !== 32) return false;
    const der = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), raw]);
    const key = crypto.createPublicKey({ key: der, format: 'der', type: 'spki' });
    const sig = Buffer.from(String(sigBase64 || '').trim(), 'base64');
    if (sig.length !== 64) return false;
    return crypto.verify(null, Buffer.isBuffer(body) ? body : Buffer.from(String(body)), key, sig);
  } catch {
    return false;
  }
}

function publicKey() {
  return process.env.PADDOCK_MODS_PUBKEY || OFFICIAL_PUBLIC_KEY;
}

function indexUrl() {
  return String(process.env.PADDOCK_MODS_INDEX_URL || OFFICIAL_INDEX_URL);
}

function cacheDir(ctx) {
  return path.join(ctx.dataDir, 'mods-cache');
}

const indexCacheMemo = new Map();

function readIndexCache(ctx) {
  const dir = cacheDir(ctx);
  const rawPath = path.join(dir, 'index.json');
  const sigPath = path.join(dir, 'index.json.sig');
  const metaPath = path.join(dir, 'meta.json');
  try {
    if (!fs.existsSync(rawPath) || !fs.existsSync(sigPath)) return null;
    const pub = publicKey();
    // La verificación Ed25519 + JSON.parse es síncrona y se llamaba en cada IPC
    // de mods: se memoiza por mtime/tamaño de los archivos de caché.
    let memoKey = '';
    try {
      const a = fs.statSync(rawPath);
      const b = fs.statSync(sigPath);
      const c = fs.existsSync(metaPath) ? fs.statSync(metaPath) : { mtimeMs: 0, size: 0 };
      memoKey = `${path.resolve(dir)}|${pub}|${a.mtimeMs}|${a.size}|${b.mtimeMs}|${b.size}|${c.mtimeMs}|${c.size}`;
      if (indexCacheMemo.has(memoKey)) return indexCacheMemo.get(memoKey);
    } catch { memoKey = ''; }
    let result = null;
    const body = fs.readFileSync(rawPath);
    const sig = fs.readFileSync(sigPath, 'utf8');
    if (verifyIndexSignature(body, sig, pub)) {
      const index = JSON.parse(body.toString('utf8'));
      if (index && index.schema === 1 && Array.isArray(index.mods) && Array.isArray(index.builds)) {
        const meta = readJsonFile(metaPath, {}) || {};
        result = { index, fetchedAt: meta.fetchedAt || null };
      }
    }
    if (memoKey) indexCacheMemo.set(memoKey, result);
    return result;
  } catch {
    return null;
  }
}

function validIndex(index) {
  return Boolean(index && index.schema === 1 && Array.isArray(index.mods) && Array.isArray(index.builds));
}

async function readResponse(res, maxBytes = 16 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of res) {
    total += chunk.length;
    if (total > maxBytes) {
      try { res.destroy(); } catch { /* ignorar */ }
      throw new Error('La respuesta de la biblioteca es demasiado grande.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function fetchBuffer(url, { request = installer.request, maxBytes = 16 * 1024 * 1024 } = {}) {
  const res = await request(url, { timeoutMs: 25000, headers: { Accept: 'application/json, text/plain, */*', 'Cache-Control': 'no-cache' } });
  return readResponse(res, maxBytes);
}

async function fetchIndexFromNetwork(ctx, { request = installer.request } = {}) {
  const url = indexUrl();
  const parsed = new URL(url);
  const testOverride = Boolean(process.env.PADDOCK_MODS_INDEX_URL);
  const localTest = testOverride && ['127.0.0.1', 'localhost'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !(localTest && parsed.protocol === 'http:')) {
    throw new Error('La biblioteca comunitaria debe descargarse por HTTPS.');
  }
  const body = await fetchBuffer(url, { request });
  const sigText = (await fetchBuffer(`${url}.sig`, { request, maxBytes: 1024 })).toString('utf8').trim();
  const key = publicKey();
  if (!verifyIndexSignature(body, sigText, key)) {
    throw new Error('La firma de la biblioteca comunitaria no es válida. No se ha actualizado.');
  }
  let index;
  try { index = JSON.parse(body.toString('utf8')); } catch { throw new Error('La biblioteca comunitaria no tiene un formato válido.'); }
  if (!validIndex(index)) throw new Error('La biblioteca comunitaria no tiene un formato válido.');
  const fetchedAt = nowIso();
  const dir = cacheDir(ctx);
  // Un fallo al escribir la caché (disco lleno, permisos) no debe tirar un
  // índice recién descargado y verificado: se devuelve igualmente.
  try {
    fs.mkdirSync(dir, { recursive: true });
    writeFileAtomic(path.join(dir, 'index.json'), body);
    writeFileAtomic(path.join(dir, 'index.json.sig'), sigText);
    writeFileAtomic(path.join(dir, 'meta.json'), JSON.stringify({ fetchedAt, generated: index.generated || null, url }, null, 2));
  } catch {
    /* la caché es best-effort */
  }
  return { index, fetchedAt };
}

/**
 * Devuelve { index, fetchedAt, stale, error }. Usa la caché verificada si
 * existe; con force vuelve a descargar (y si falla, conserva la caché).
 */
async function ensureIndex(ctx, { force = false, request = installer.request } = {}) {
  const key = publicKey();
  // La caché se verifica siempre con la clave activa.
  const cachedBefore = readIndexCache(ctx);
  if (!force && cachedBefore) return { index: cachedBefore.index, fetchedAt: cachedBefore.fetchedAt, stale: false, error: '' };
  try {
    const fresh = await fetchIndexFromNetwork(ctx, { request });
    return { index: fresh.index, fetchedAt: fresh.fetchedAt, stale: false, error: '' };
  } catch (err) {
    const cached = readIndexCache(ctx);
    if (cached) return { index: cached.index, fetchedAt: cached.fetchedAt, stale: true, error: err.message };
    return { index: null, fetchedAt: null, stale: false, error: err.message };
  }
}

// ---------------------------------------------------------------------------
// Contexto del port y rutas {exe}/{mods}
// ---------------------------------------------------------------------------

function expandBuildTemplate(template, exeDir, rootDir, localAppData) {
  const s = String(template || '')
    .replace(/\{exe\}/g, exeDir)
    .replace(/\{root\}/g, rootDir)
    .replace(/\{localappdata\}/g, localAppData || '');
  return path.resolve(s);
}

function buildsOf(index) {
  const list = index && Array.isArray(index.builds) && index.builds.length ? index.builds.slice() : [];
  for (const b of DEFAULT_BUILDS) if (!list.some((x) => x.id === b.id)) list.push(b);
  return list;
}

function resolvePortContext(port, index, ctx) {
  if (!port) return { installed: false, portId: '', portName: '', error: 'Port desconocido.' };
  const base = { installed: false, portId: port.id, portName: port.name || port.id, catalogId: port.catalogId || port.id, modsDir: '' };
  if (!port.folder || !fs.existsSync(port.folder)) return { ...base, error: 'El port no está instalado o su carpeta no existe.' };
  let exePath = String(port.exe || '');
  if (exePath && !path.isAbsolute(exePath)) exePath = path.join(port.folder, exePath);
  if (!exePath || !fs.existsSync(exePath)) return { ...base, error: 'No se encontró el ejecutable del port.' };
  exePath = path.resolve(exePath);
  const exeDir = path.dirname(exePath);
  const root = path.basename(exeDir).toLowerCase() === 'bin' ? path.dirname(exeDir) : exeDir;
  const localAppData = ctx.localAppData || process.env.LOCALAPPDATA || '';
  const builds = buildsOf(index);
  const catalogId = port.catalogId || port.id;
  let buildId = PORT_BUILD_MAP[catalogId] || PORT_BUILD_MAP[port.id] || null;
  if ((port.id === 'mandy' || catalogId === 'mandy') && path.basename(exePath).toLowerCase() === 'victory.exe') buildId = 'victory';
  let build = buildId ? builds.find((b) => b.id === buildId) || DEFAULT_BUILDS.find((b) => b.id === buildId) || null : null;
  if (!build) buildId = null;
  const known = Boolean(build);
  let modsDir = '';
  // Si la plantilla depende de {localappdata} y no existe esa variable, no se
  // resuelve contra la raíz de la unidad actual: se usa la carpeta del port.
  const needsLocalAppData = build && Array.isArray(build.mods_dirs) && build.mods_dirs.some((d) => /\{localappdata\}/i.test(String(d || '')));
  if (build && Array.isArray(build.mods_dirs) && build.mods_dirs.length && (localAppData || !needsLocalAppData)) {
    modsDir = expandBuildTemplate(build.mods_dirs[0], exeDir, root, localAppData);
  } else {
    modsDir = path.join(exeDir, 'mods');
  }
  // Cargador nativo de mods (VODKA/LarpCity y todos sus forks): se decide por
  // la familia del build, no por una lista literal de ids.
  const nativeLoader = Boolean(build && (['vodka', 'larpcity'].includes(String(build.id || '').toLowerCase())
    || String(build.family || '').toLowerCase() === 'larp'))
    || ['vodka', 'larp'].includes(catalogId) || ['vodka', 'larp'].includes(port.id);
  const env = port.env || {};
  const larpNoMods = nativeLoader && String(env.LARP_NO_MODS || '').trim() === '1';
  const extraModsRaw = String(env.LARP_MODS_DIR || '').trim();
  let extraModsDir = '';
  if (nativeLoader && extraModsRaw) {
    extraModsDir = extraModsRaw
      .replace(/\{portDir\}/g, port.folder || '')
      .replace(/\{portsDir\}/g, ctx.portsDir || '')
      .replace(/%APPDATA%/gi, process.env.APPDATA || '');
    if (!path.isAbsolute(extraModsDir)) extraModsDir = path.join(port.folder || '', extraModsDir);
  }
  return {
    ...base,
    installed: true,
    catalogId,
    exePath,
    exeDir,
    root,
    modsDir,
    buildId,
    build,
    buildName: build ? build.name : '',
    generic: !known,
    nativeLoader,
    larpNoMods,
    extraModsDir,
    roots: { exe: exeDir, mods: modsDir, root },
    localAppData,
  };
}

function parseTokenPath(text) {
  const raw = String(text || '').replace(/\\/g, '/');
  let root = '';
  let rest = '';
  if (raw.startsWith('{exe}')) { root = 'exe'; rest = raw.slice(5); }
  else if (raw.startsWith('{mods}')) { root = 'mods'; rest = raw.slice(6); }
  else throw new Error(`Ruta de destino no permitida: ${text}`);
  if (rest && !rest.startsWith('/')) throw new Error(`Ruta de destino no permitida: ${text}`);
  const trailing = rest.endsWith('/');
  const rel = rest.replace(/^\/+/, '').replace(/\/+$/, '');
  if (rel && !isSafeRelPath(rel)) throw new Error(`Ruta de destino no permitida: ${text}`);
  return { root, rel: rel + (trailing && rel ? '/' : '') };
}

function resolveTokenPath(token, roots) {
  const base = token.root === 'exe' ? roots.exe : roots.mods;
  const dir = token.rel === '' || token.rel.endsWith('/');
  const full = path.resolve(base, ...String(token.rel).split('/').filter(Boolean));
  if (!insideRoot(full, base)) throw new Error(`Ruta fuera de la carpeta del port: ${token.rel}`);
  return { full, isDir: dir, base };
}

function tokenString(token) {
  const t = token.root === 'exe' ? '{exe}' : '{mods}';
  return `${t}/${token.rel}`.replace(/\/+$/, '');
}

// ---------------------------------------------------------------------------
// Compatibilidad e instalabilidad de los mods de la biblioteca
// ---------------------------------------------------------------------------

function versionSupport(version) {
  const reasons = [];
  if (!version) reasons.push('No hay una versión disponible.');
  if (!reasons.length) {
    if (version.installer) reasons.push('Necesita ejecutar su propio instalador.');
    if (Array.isArray(version.launch) && version.launch.length) reasons.push('Necesita ejecutar un programa auxiliar.');
    if (Array.isArray(version.ini) && version.ini.length) reasons.push('Necesita modificar archivos de configuración del port.');
    if ((version.install || []).some((r) => r && r.program)) reasons.push('Incluye un programa .exe que Paddock no ejecuta por seguridad.');
    if (!Array.isArray(version.install) || !version.install.length) reasons.push('No tiene reglas de instalación.');
  }
  return { ok: reasons.length === 0, reasons };
}

function fitVersion(version, build, builds) {
  if (!build) return { fit: 'unsupported_port' };
  if (build.exe_files === false && (version.install || []).some((r) => r && String(r.to || '').startsWith('{exe}'))) {
    return { fit: 'impossible', reason: 'Necesita archivos junto al ejecutable y este port no los carga desde ahí.' };
  }
  const statuses = version.builds || {};
  const own = statuses[build.id];
  if (own === 'works') return { fit: 'works' };
  if (own === 'broken') return { fit: 'broken' };
  const sameFamily = (b) => b.id === build.id || Boolean(build.family && b.family && b.family === build.family);
  const listed = builds.filter((b) => b && statuses[b.id]);
  const familyWorks = listed.find((b) => b.id !== build.id && statuses[b.id] === 'works' && sameFamily(b));
  if (familyWorks) return { fit: 'likely', via: familyWorks.name };
  if (own) return { fit: 'untested' };
  const notBroken = listed.filter((b) => statuses[b.id] !== 'broken');
  if (!notBroken.length || notBroken.some(sameFamily)) return { fit: 'untested' };
  return { fit: 'made_for', builds: notBroken.map((b) => b.name) };
}

function evaluateMod(entry, { indexData, portCtx, state, externalByLibrary, builds: buildsIn, modIndex: modIndexIn }) {
  const version = latestVersion(entry);
  const builds = buildsIn || buildsOf(indexData && indexData.index);
  const modIndex = modIndexIn || new Map(((indexData && indexData.index && indexData.index.mods) || []).map((m) => [m.id, m]));
  const build = portCtx && portCtx.build ? portCtx.build : null;
  const support = versionSupport(version);
  let fit = version ? fitVersion(version, build, builds) : { fit: 'untested' };
  let blockedReason = '';
  if (!version) blockedReason = 'No hay una versión disponible.';
  else if (!build) blockedReason = 'Este port no está en la biblioteca comunitaria.';
  else if (!support.ok) blockedReason = support.reasons.join(' ');
  else if (fit.fit === 'broken') blockedReason = 'La biblioteca indica que no funciona en este port.';
  else if (fit.fit === 'impossible') blockedReason = fit.reason || 'No se puede instalar en este port.';

  const requires = [];
  for (const req of (entry.requires || [])) {
    const dep = modIndex.get(req.id);
    const depManaged = state && state.mods ? state.mods[req.id] : null;
    const depExternal = !depManaged && externalByLibrary ? externalByLibrary.get(req.id) : null;
    const depInst = depManaged || depExternal;
    if (!dep) {
      requires.push({ id: req.id, name: req.id, found: false, min: req.min || null, installed: false, ok: false });
      if (!blockedReason) blockedReason = `Necesita "${req.id}", que no está en la biblioteca.`;
      continue;
    }
    const depV = latestVersion(dep);
    const depInstalled = Boolean(depInst && (!req.min || compareVersions(depInst.version || '', req.min) >= 0));
    const installedOk = depManaged
      ? Boolean(depManaged.source === 'community' && (!req.min || compareVersions(depManaged.version, req.min) >= 0))
      : Boolean(depExternal && depInstalled);
    const depSupport = versionSupport(depV);
    const depFit = depV ? fitVersion(depV, build, builds) : { fit: 'untested' };
    const ok = Boolean(depV && depSupport.ok && depFit.fit !== 'broken' && depFit.fit !== 'impossible');
    requires.push({
      id: dep.id, name: dep.name, found: true, min: req.min || null,
      installed: Boolean(depInst), installedVersion: depInst ? depInst.version || '' : null,
      enabled: depInst ? Boolean(depInst.enabled) : null, detected: Boolean(depExternal),
      version: depV ? depV.version : null, ok,
    });
    if (!blockedReason && !installedOk) {
      if (!depV) blockedReason = `Necesita ${dep.name}, que no tiene versión disponible.`;
      else if (!depSupport.ok) blockedReason = `Necesita ${dep.name}, que no está disponible en Paddock (${depSupport.reasons[0]})`;
      else if (depFit.fit === 'broken') blockedReason = `Necesita ${dep.name}, que no funciona en este port.`;
      else if (depFit.fit === 'impossible') blockedReason = `Necesita ${dep.name}, que no se puede instalar en este port.`;
      else if (req.min && depV && compareVersions(depV.version, req.min) < 0) blockedReason = `Necesita ${dep.name} ${req.min} o superior.`;
    }
  }
  const managed = state && state.mods ? state.mods[entry.id] : null;
  const external = !managed && externalByLibrary ? externalByLibrary.get(entry.id) : null;
  const installed = managed || (external ? {
    version: external.version || '', enabled: Boolean(external.enabled), detected: true, source: 'detected',
  } : null);
  const updateAvailable = Boolean(managed && managed.source === 'community' && version && compareVersions(version.version, managed.version) > 0);
  return {
    entry, version, support, fit, requires,
    blockedReason, installable: !blockedReason,
    installed: installed || null, updateAvailable,
  };
}

function compactMod(evaluation) {
  const { entry, version, fit, support, requires, blockedReason, installable, installed, updateAvailable } = evaluation;
  return {
    id: entry.id,
    name: entry.name,
    author: entry.author || '',
    kind: entry.kind || 'mod',
    categories: Array.isArray(entry.category) ? entry.category : [],
    summary: pickText(entry.summary),
    version: version ? version.version : '',
    released: version ? version.released || '' : '',
    size: version && version.asset ? Number(version.asset.size) || 0 : 0,
    homepage: entry.homepage || '',
    fit,
    installable,
    blockedReason: blockedReason || '',
    supportReasons: support.reasons || [],
    installed: installed ? { version: installed.version, enabled: Boolean(installed.enabled), detected: Boolean(installed.detected) } : null,
    updateAvailable,
    requires: requires.map((r) => ({ id: r.id, name: r.name, min: r.min, installed: r.installed, detected: Boolean(r.detected), ok: r.ok })),
  };
}

// ---------------------------------------------------------------------------
// Estado de mods instalados por port
// ---------------------------------------------------------------------------

function statePath(ctx, portId) {
  const safe = String(portId || 'port').replace(/[^A-Za-z0-9._-]/g, '_');
  return path.join(ctx.dataDir, 'mods', 'state', `${safe}.json`);
}

function loadState(ctx, portId) {
  const raw = readJsonFile(statePath(ctx, portId), null);
  // Objeto sin prototipo y sin claves peligrosas: evita que un state manipulado
  // contamine Object.prototype al leer/escribir state.mods[key].
  const mods = Object.create(null);
  if (raw && typeof raw === 'object' && raw.mods && typeof raw.mods === 'object' && !Array.isArray(raw.mods)) {
    for (const [key, rec] of Object.entries(raw.mods)) {
      if (!rec || typeof rec !== 'object') continue;
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      mods[key] = rec;
    }
  }
  return { schema: 1, mods };
}

function forgetPort({ ctx, portId } = {}) {
  if (!ctx || !ctx.dataDir || !portId) return false;
  try {
    const file = statePath(ctx, portId);
    if (!fs.existsSync(file)) return false;
    fs.rmSync(file, { force: true });
    return true;
  } catch {
    return false;
  }
}

function saveState(ctx, portId, state) {
  writeFileAtomic(statePath(ctx, portId), JSON.stringify(state, null, 2));
}

function ownedPaths(state) {
  const out = new Map();
  for (const [key, rec] of Object.entries((state && state.mods) || {})) {
    for (const f of rec.files || []) {
      out.set(`${f.root}:${String(f.rel).toLowerCase()}`, { key, record: rec, file: f });
    }
  }
  return out;
}

function sumFiles(record) {
  const files = Array.isArray(record.files) ? record.files : [];
  return { files: files.length, bytes: files.reduce((n, f) => n + (Number(f.size) || 0), 0) };
}

function prettifyModName(name) {
  return String(name || 'Mod').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/^./, (c) => c.toUpperCase()) || 'Mod';
}

function normToggleRel(rel) {
  const clean = String(rel || '').replace(/\\/g, '/');
  const m = /^(.+)\.(?:off|disabled)$/i.exec(clean);
  if (!m) return { rel: clean, active: true };
  // Cualquier archivo con extensión propia (data.dat, mod.yaml, x.dll…) puede
  // estar desactivado con .off/.disabled; antes solo se reconocía una lista
  // blanca de extensiones y el resto quedaba como «archivo activo» distinto.
  if (!/\.[^./]+$/.test(m[1])) return { rel: clean, active: true };
  return { rel: m[1], active: false };
}

const MOD_ACTIVE_EXTS = /\.(?:dll|asi|luau|lua)$/i;
const MOD_ANCHOR_EXTS = ['dll', 'asi', 'luau', 'lua'];

/** Archivos presentes en el port que no pertenecen a ningún mod gestionado por Paddock. */
function scanPortTokens(portCtx, state) {
  const owned = ownedPaths(state);
  const pool = new Map();
  const add = (root, abs, rel, scannable) => {
    const parsed = normToggleRel(rel);
    if (!parsed.rel || parsed.rel.endsWith('/')) return;
    const key = `${root}:${parsed.rel.toLowerCase()}`;
    if (owned.has(key)) return;
    let size = 0;
    try { size = fs.statSync(abs).size; } catch { return; }
    const prev = pool.get(key);
    if (prev) {
      prev.active = prev.active || parsed.active;
      if (size) prev.size = size;
      return;
    }
    pool.set(key, { root, rel: parsed.rel, key, size, active: parsed.active, scannable });
  };
  const walk = (root, dir, relPrefix, depth) => {
    if (depth > 4) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (entries.length > 4000) entries = entries.slice(0, 4000);
    for (const e of entries) {
      if (e.name.startsWith('.paddock')) continue;
      const full = path.join(dir, e.name);
      const rel = relPrefix ? `${relPrefix}/${e.name}` : e.name;
      let st;
      try { st = fs.lstatSync(full); } catch { continue; }
      if (st.isSymbolicLink()) continue;
      if (e.isDirectory()) { walk(root, full, rel, depth + 1); continue; }
      if (e.isFile()) add(root, full, rel, true);
    }
  };
  if (portCtx.modsDir && fs.existsSync(portCtx.modsDir)) walk('mods', portCtx.modsDir, '', 0);
  if (portCtx.exeDir) {
    for (const sub of ['plugins', 'scripts']) {
      const dir = path.join(portCtx.exeDir, sub);
      if (fs.existsSync(dir)) walk('exe', dir, sub, 1);
    }
  }
  return pool;
}

/** Firmas de archivos/carpetas que instala cada versión de cada mod de la biblioteca. */
function buildModSignatures(index) {
  const sigs = [];
  for (const m of (index && index.mods) || []) {
    for (const v of m.versions || []) {
      if (v.available === false) continue;
      if (!versionSupport(v).ok) continue;
      const files = new Set();
      const folders = new Map();
      for (const rule of v.install || []) {
        if (!rule || rule.program) continue;
        let to;
        try { to = parseTokenPath(rule.to); } catch { continue; }
        const rawFrom = String(rule.from || '').replace(/\\/g, '/').replace(/^\.\//, '');
        const isGlob = hasGlob(rawFrom) || rawFrom.endsWith('/');
        const dirTarget = to.rel === '' || to.rel.endsWith('/');
        if (!isGlob) {
          const name = rawFrom.split('/').pop();
          if (!name || isBlockedFile(name) || isGameFile(name)) continue;
          const rel = dirTarget ? [to.rel.replace(/\/+$/, ''), name].filter(Boolean).join('/') : to.rel;
          if (rel) files.add(`${to.root}:${rel.toLowerCase()}`);
        } else if (dirTarget) {
          const rel = to.rel.replace(/\/+$/, '');
          if (!rel) continue;
          const segs = rel.split('/');
          let key = '';
          // Solo se reconocen destinos bajo {mods} o {exe}/plugins|scripts.
          if (to.root === 'mods') key = `mods:${rel.toLowerCase()}`;
          else if ((segs[0].toLowerCase() === 'plugins' || segs[0].toLowerCase() === 'scripts') && segs.length >= 2) {
            key = `exe:${rel.toLowerCase()}`;
          }
          if (!key) continue;
          // Solo casan los archivos cuyo nombre relativo encaja con el patrón
          // glob real (p. ej. Mod/*.asi): no se reclama cualquier archivo ajeno
          // que caiga en la misma carpeta (configs, saves, otros mods…).
          const base = globBase(rawFrom);
          const suffix = rawFrom.slice(base.length) || '**';
          let re = null;
          try { re = globToRegExp(suffix); } catch { re = null; }
          if (!re) continue;
          if (!folders.has(key)) folders.set(key, []);
          folders.get(key).push(re);
        }
      }
      if (files.size || folders.size) {
        sigs.push({
          mod: m, version: v, files: [...files],
          folders: [...folders.keys()], folderPatterns: folders,
        });
      }
    }
  }
  return sigs;
}

function hasAnchorInPool(pool, root, sub, stemLower) {
  return MOD_ANCHOR_EXTS.some((ext) => pool.has(root === 'mods' ? `mods:${stemLower}.${ext}` : `exe:${sub}/${stemLower}.${ext}`));
}

const signatureCache = new WeakMap();

function signaturesForIndex(index) {
  if (!index) return [];
  const cached = signatureCache.get(index);
  if (cached) return cached;
  const sigs = buildModSignatures(index);
  signatureCache.set(index, sigs);
  return sigs;
}

/**
 * Detecta mods ya instalados en el port fuera de Paddock (a mano, con el
 * lanzador oficial u otra herramienta): primero intenta reconocer mods de la
 * biblioteca por sus archivos/carpetas características y el resto los agrupa
 * como mods externos genéricos.
 */
function detectExternalMods(portCtx, state, index) {
  const groups = [];
  const matchedByLibrary = new Map();
  if (!portCtx || !portCtx.installed) return { groups, matchedByLibrary };
  const st = state || { mods: {} };
  const pool = scanPortTokens(portCtx, st);
  const sigs = signaturesForIndex(index);
  const owned = ownedPaths(st);
  // Archivos sueltos junto al ejecutable que algunas firmas esperan (p. ej. VISE: xinput1_4.dll, vise_core.dll).
  for (const s of sigs) {
    for (const tok of s.files) {
      if (!tok.startsWith('exe:')) continue;
      const rel = tok.slice(4);
      if (rel.startsWith('plugins/') || rel.startsWith('scripts/')) continue;
      if (pool.has(tok) || owned.has(tok)) continue;
      const abs = path.resolve(portCtx.exeDir, ...rel.split('/'));
      if (!insideRoot(abs, portCtx.exeDir)) continue;
      try { if (!fs.statSync(abs).isFile()) continue; } catch { continue; }
      pool.set(tok, { root: 'exe', rel, key: tok, size: 0, active: true, scannable: false });
    }
  }
  // Mejor firma de carpeta para cada archivo (la más específica gana). Solo
  // cuenta como coincidencia de carpeta si el archivo encaja con el glob real.
  const folderBest = new Map();
  for (const s of sigs) {
    for (const folder of s.folders) {
      const sep = folder.indexOf(':');
      const root = folder.slice(0, sep);
      const prefix = folder.slice(sep + 1);
      const full = `${root}:${prefix}/`;
      const patterns = (s.folderPatterns && s.folderPatterns.get(folder)) || [];
      for (const tok of pool.keys()) {
        if (!tok.startsWith(full)) continue;
        const rem = tok.slice(full.length);
        if (!patterns.some((re) => re.test(rem))) continue;
        const cur = folderBest.get(tok);
        if (!cur || prefix.length > cur.prefix.length || (prefix.length === cur.prefix.length && s.files.length > cur.files)) {
          folderBest.set(tok, { prefix, files: s.files.length, sig: s });
        }
      }
    }
  }
  const candidates = sigs.map((s) => {
    let score = s.files.length * 1000;
    for (const f of s.folders) score += (f.length - f.indexOf(':') - 1) * 10;
    return { s, score };
  }).sort((a, b) => b.score - a.score || compareVersions(b.s.version.version, a.s.version.version));

  const claimed = new Set();
  const matchedMods = new Set();
  for (const { s } of candidates) {
    if (matchedMods.has(s.mod.id)) continue;
    if (s.files.length) {
      const exact = s.files.filter((tok) => pool.has(tok) && !claimed.has(tok));
      if (exact.length !== s.files.length) continue;
    }
    const tokens = new Set();
    for (const tok of s.files) tokens.add(tok);
    for (const folder of s.folders) {
      const sep = folder.indexOf(':');
      const root = folder.slice(0, sep);
      const prefix = folder.slice(sep + 1);
      const full = `${root}:${prefix}/`;
      const patterns = (s.folderPatterns && s.folderPatterns.get(folder)) || [];
      for (const tok of pool.keys()) {
        if (claimed.has(tok) || !tok.startsWith(full)) continue;
        if (!patterns.some((re) => re.test(tok.slice(full.length)))) continue;
        const best = folderBest.get(tok);
        // Solo cede ante una carpeta más específica (más profunda); mismo prefijo lo reclama el primer candidato.
        if (best && best.sig !== s && best.prefix.length > prefix.length) continue;
        tokens.add(tok);
      }
    }
    if (!tokens.size) continue;
    const files = [...tokens].map((tok) => {
      const f = pool.get(tok);
      return { root: f.root, rel: f.rel, size: f.size, active: f.active };
    });
    const activeCount = files.filter((f) => f.active).length;
    const group = {
      key: `lib:${s.mod.id}`, source: 'detected', libraryId: s.mod.id, name: s.mod.name,
      author: s.mod.author || '', version: s.version.version || '', files,
      enabled: activeCount > 0, partial: activeCount > 0 && activeCount < files.length,
      matched: true, canAdopt: true, kind: 'mod',
      bytes: files.reduce((n, f) => n + (Number(f.size) || 0), 0),
      note: 'Detectado en el port (instalado fuera de Paddock)',
    };
    groups.push(group);
    matchedByLibrary.set(s.mod.id, group);
    matchedMods.add(s.mod.id);
    for (const tok of tokens) claimed.add(tok);
  }

  // Resto de archivos: agrupar por carpeta (mods/<X> o plugins|scripts/<X>) y por nombre base.
  const buckets = new Map();
  const addBucket = (key, name, tok, kind) => {
    if (!buckets.has(key)) buckets.set(key, { name, kind, tokens: [] });
    buckets.get(key).tokens.push(tok);
  };
  for (const [tok, f] of pool) {
    if (claimed.has(tok) || !f.scannable) continue;
    if (f.root === 'mods') {
      if (f.rel.includes('/')) addBucket(`dir:mods:${f.rel.split('/')[0].toLowerCase()}`, prettifyModName(f.rel.split('/')[0]), tok, 'folder');
    } else if (f.root === 'exe') {
      const low = f.rel.toLowerCase();
      const sub = low.startsWith('plugins/') ? 'plugins' : (low.startsWith('scripts/') ? 'scripts' : '');
      if (!sub) continue;
      const rest = f.rel.slice(sub.length + 1);
      if (rest && rest.includes('/')) {
        const top = rest.split('/')[0];
        addBucket(`dir:${sub}:${top.toLowerCase()}`, prettifyModName(top), tok, 'folder');
      }
    }
  }
  for (const [tok, f] of pool) {
    if (claimed.has(tok) || !f.scannable) continue;
    let rootKind = '';
    let sub = '';
    let baseName = '';
    if (f.root === 'mods' && !f.rel.includes('/')) { rootKind = 'mods'; baseName = f.rel; }
    else if (f.root === 'exe') {
      const low = f.rel.toLowerCase();
      if (low.startsWith('plugins/')) sub = 'plugins';
      else if (low.startsWith('scripts/')) sub = 'scripts';
      if (!sub) continue;
      const rest = f.rel.slice(sub.length + 1);
      if (!rest || rest.includes('/')) continue;
      rootKind = 'exe';
      baseName = rest;
    }
    if (!rootKind || !baseName) continue;
    const stem = baseName.replace(/\.[^.]+$/, '');
    const isAnchor = MOD_ACTIVE_EXTS.test(baseName);
    if (!isAnchor && !hasAnchorInPool(pool, f.root, sub, stem.toLowerCase())) continue;
    addBucket(`file:${rootKind}:${sub}:${stem.toLowerCase()}`, prettifyModName(stem), tok, isAnchor ? 'file' : 'companion');
  }
  for (const [key, bucket] of buckets) {
    const unique = [...new Set(bucket.tokens)];
    const files = unique.map((tok) => {
      const f = pool.get(tok);
      return { root: f.root, rel: f.rel, size: f.size, active: f.active };
    });
    const activeCount = files.filter((x) => x.active).length;
    groups.push({
      key: `ext:${crypto.createHash('sha1').update(unique.slice().sort().join('|')).digest('hex').slice(0, 12)}`,
      source: 'detected', libraryId: null, name: bucket.name, author: '', version: '',
      files, enabled: activeCount > 0, partial: activeCount > 0 && activeCount < files.length,
      matched: false, canAdopt: false, kind: bucket.kind,
      bytes: files.reduce((n, x) => n + (Number(x.size) || 0), 0),
      note: 'Detectado en el port (instalado fuera de Paddock)',
    });
  }
  groups.sort((a, b) => (b.matched ? 1 : 0) - (a.matched ? 1 : 0) || a.name.localeCompare(b.name, 'es'));
  return { groups, matchedByLibrary };
}

/** Activa o desactiva (renombrando a .off) todos los archivos de un mod detectado. */
function setExternalEnabled({ ctx, port, indexData, key, enabled }) {
  const index = indexData && indexData.index ? indexData.index : null;
  const portCtx = resolvePortContext(port, index, ctx);
  if (!portCtx.installed) throw new Error(portCtx.error || 'El port no está instalado.');
  const state = loadState(ctx, port.id);
  const external = detectExternalMods(portCtx, state, index);
  const group = external.groups.find((g) => g.key === key);
  if (!group) throw new Error('Ese mod detectado ya no está en la carpeta del port.');
  const want = Boolean(enabled);
  // Un mod externo del que depende un mod gestionado activo no se puede apagar.
  if (!want && group.libraryId) {
    const blocking = Object.values(state.mods).filter((rec) => rec && rec.enabled
      && Array.isArray(rec.requires) && rec.requires.includes(group.libraryId));
    if (blocking.length) {
      throw new Error(`No se puede desactivar ${group.name}: lo necesitan ${blocking.map((r) => r.name).join(', ')}. Desactiva o desinstala primero esos mods.`);
    }
  }
  const moved = [];
  try {
    for (const f of group.files) {
      const active = resolveTokenPath({ root: f.root, rel: f.rel }, portCtx.roots).full;
      const off = `${active}.off`;
      const dis = `${active}.disabled`;
      if (want) {
        if (!fs.existsSync(active)) {
          if (fs.existsSync(off)) { fs.renameSync(off, active); moved.push({ from: off, to: active }); }
          else if (fs.existsSync(dis)) { fs.renameSync(dis, active); moved.push({ from: dis, to: active }); }
        }
      } else if (fs.existsSync(active) && !fs.existsSync(off)) {
        fs.renameSync(active, off);
        moved.push({ from: active, to: off });
      }
    }
  } catch (err) {
    for (const m of moved.reverse()) {
      try { if (fs.existsSync(m.to) && !fs.existsSync(m.from)) fs.renameSync(m.to, m.from); } catch { /* ignorar */ }
    }
    throw err;
  }
  return { ok: true, changed: moved.length > 0, moved: moved.length, key, name: group.name, enabled: want };
}

/** Adopta un mod de la biblioteca detectado fuera de Paddock para gestionarlo desde aquí. */
async function adoptExternalMod({ ctx, port, indexData, id, deps = {} }) {
  const index = indexData && indexData.index;
  if (!validIndex(index)) throw new Error('La biblioteca comunitaria no está disponible.');
  const portCtx = resolvePortContext(port, index, ctx);
  if (!portCtx.installed) throw new Error(portCtx.error || 'El port no está instalado.');
  const state = loadState(ctx, port.id);
  if (state.mods[id]) throw new Error('Ese mod ya está gestionado por Paddock.');
  const entry = index.mods.find((m) => m.id === id);
  if (!entry) throw new Error('Ese mod no está en la biblioteca comunitaria.');
  const external = detectExternalMods(portCtx, state, index);
  const group = external.groups.find((g) => g.libraryId === id);
  if (!group) throw new Error(`No se detectó ${entry.name} instalado en este port.`);
  const sha256Impl = (deps && deps.sha256File) || installer.sha256File;
  const files = [];
  for (const f of group.files) {
    const active = resolveTokenPath({ root: f.root, rel: f.rel }, portCtx.roots).full;
    const existing = [active, `${active}.off`, `${active}.disabled`].find((p) => fs.existsSync(p));
    if (!existing) continue;
    const stMeta = fs.statSync(existing);
    files.push({ root: f.root, rel: f.rel, sha256: String(await sha256Impl(existing)).toLowerCase(), size: stMeta.size, from: '' });
  }
  if (!files.length) throw new Error('No se encontraron los archivos del mod detectado.');
  const now = nowIso();
  state.mods[id] = {
    key: id, id, source: 'community', name: entry.name, author: entry.author || '', version: group.version || '',
    kind: entry.kind || 'mod', homepage: entry.homepage || '', enabled: Boolean(group.enabled),
    requires: (entry.requires || []).map((r) => r.id), files,
    scan: { defender: 'unknown', detail: 'Detectado instalado fuera de Paddock; adopta el análisis ejecutando una actualización.', catalog: 'detected', at: now },
    installedAt: now, updatedAt: now,
  };
  saveState(ctx, port.id, state);
  return { ok: true, portId: port.id, id, name: entry.name, version: group.version || '', files: files.length, enabled: Boolean(group.enabled) };
}

// ---------------------------------------------------------------------------
// Escaneo de archivos y Windows Defender
// ---------------------------------------------------------------------------

function validatePeFile(file) {
  try {
    const st = fs.statSync(file);
    if (st.size < 64) return false;
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(64);
      fs.readSync(fd, head, 0, 64, 0);
      if (head[0] !== 0x4d || head[1] !== 0x5a) return false;
      const peOff = head.readUInt32LE(0x3c);
      if (peOff < 0x40 || peOff > 4 * 1024 * 1024 || peOff + 4 > st.size) return false;
      const pe = Buffer.alloc(4);
      fs.readSync(fd, pe, 0, 4, peOff);
      return pe[0] === 0x50 && pe[1] === 0x45 && pe[2] === 0 && pe[3] === 0;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return false;
  }
}

/** Filtro estático de un archivo que se va a instalar. Lanza error si no es seguro. */
function staticScanFile(file, displayName) {
  const ext = extOf(displayName || file);
  if (BLOCKED_EXT.has(ext)) throw new Error(`Archivo bloqueado por seguridad: ${displayName || path.basename(file)}`);
  if (isGameFile(displayName || file)) throw new Error(`El archivo parece del juego y no se instala: ${displayName}`);
  const st = fs.statSync(file);
  if (st.size > MAX_FILE_BYTES) throw new Error(`Archivo demasiado grande: ${displayName || path.basename(file)}`);
  if (ext === 'dll' || ext === 'asi') {
    if (!validatePeFile(file)) throw new Error(`${displayName || path.basename(file)} no es una DLL/ASI válida (cabecera PE incorrecta).`);
  }
  if (ext === 'luau' || ext === 'lua') {
    if (st.size > MAX_SCRIPT_BYTES) throw new Error(`Script demasiado grande: ${displayName}`);
    const buf = fs.readFileSync(file);
    if (buf.includes(0)) throw new Error(`El script ${displayName} contiene datos binarios y no es un script de texto válido.`);
  }
  return { ext, size: st.size };
}

function findDefender() {
  const candidates = [];
  const pf = process.env.ProgramFiles || process.env.PROGRAMFILES || 'C:\\Program Files';
  const pd = process.env.ProgramData || process.env.PROGRAMDATA || 'C:\\ProgramData';
  candidates.push(path.join(pf, 'Windows Defender', 'MpCmdRun.exe'));
  try {
    const platform = path.join(pd, 'Microsoft', 'Windows Defender', 'Platform');
    if (fs.existsSync(platform)) {
      const dirs = fs.readdirSync(platform, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
        .sort((a, b) => compareVersions(b.split('-')[0], a.split('-')[0]));
      for (const d of dirs) candidates.push(path.join(platform, d, 'MpCmdRun.exe'));
    }
  } catch { /* ignorar */ }
  return candidates.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } }) || '';
}

function scanStatus() {
  const exe = findDefender();
  return { defender: Boolean(exe), defenderLabel: exe ? 'Windows Defender disponible' : 'Windows Defender no disponible' };
}

function runDefender(dirPath, { exec = execFile, find = findDefender } = {}) {
  const mp = find();
  if (!mp) return Promise.resolve({ status: 'unavailable', detail: 'Windows Defender no está disponible en este equipo.' });
  return new Promise((resolve) => {
    exec(mp, ['-Scan', '-ScanType', '3', '-File', dirPath, '-DisableRemediation'], { windowsHide: true, timeout: 180000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      const out = `${stdout || ''}\n${stderr || ''}`;
      const lower = out.toLowerCase();
      const code = err && typeof err.code === 'number' ? err.code : 0;
      // Confirmación positiva de «sin amenazas» (inglés y otros idiomas de Windows).
      const noThreat = /found no threats|no se encontr(?:ó|o|aron)\s+(?:ninguna\s+)?amenaza|aucune menace|keine bedrohung|nenhuma ameaça/i.test(out);
      if (!err && noThreat) {
        resolve({ status: 'clean', detail: 'Windows Defender no encontró amenazas.' });
        return;
      }
      if (code === 2 || /found\s+\d+\s+threat|found\s+threats|threat\s+found|malware|virus detected|detected\s+\d+\s+threat/i.test(lower)) {
        const line = out.split(/\r?\n/).map((s) => s.trim()).find((s) => /threat|malware|virus|found/i.test(s) && !/no threats/i.test(s));
        resolve({ status: 'threat', detail: line || 'Windows Defender detectó una amenaza.' });
        return;
      }
      if (err) {
        const codeInfo = err.code != null ? err.code : (err.signal || (err.killed ? 'tiempo agotado' : 'desconocido'));
        resolve({ status: 'unavailable', detail: `Windows Defender no pudo completar el análisis (código ${codeInfo}).` });
        return;
      }
      // Sin una confirmación positiva ("Found no threats") no se da por limpio:
      // ante salida vacía, truncada o en otro idioma se pide confirmación.
      resolve({ status: 'unavailable', detail: 'Windows Defender terminó sin un resultado reconocible; no se pudo confirmar que el archivo esté limpio.' });
    });
  });
}

// ---------------------------------------------------------------------------
// ZIP: inspección y extracción seguras
// ---------------------------------------------------------------------------

function psEncoded(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

function runPowerShell(script, extraEnv, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', psEncoded(script)], {
      env: { ...process.env, ...extraEnv },
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      if (err) {
        // La salida de error de PowerShell puede venir como CLIXML (progreso +
        // error): se extrae solo el mensaje real.
        const raw = `${String(stderr || '')}\n${String(stdout || '')}`;
        const parts = [...raw.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)]
          .map((m) => m[1].replace(/_x000D__x000A_/g, ' ').replace(/_x000A_/g, ' ').replace(/_x000D_/g, ' ').trim())
          .filter(Boolean);
        const detail = parts.length
          ? parts.join(' ').replace(/\s+/g, ' ').slice(0, 500)
          : raw.replace(/#< CLIXML[\s\S]*$/g, '').trim().split(/\r?\n/).slice(-3).join(' ').slice(0, 500);
        reject(new Error(detail || err.message));
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

async function inspectZip(zipPath) {
  const out = `${zipPath}.paddock-list-${uid()}.json`;
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($env:PADDOCK_ZIP)
try {
  $items = foreach ($e in $zip.Entries) {
    $mode = ($e.ExternalAttributes -shr 16) -band 0xFFFF
    [pscustomobject]@{
      name = $e.FullName
      length = [int64]$e.Length
      compressed = [int64]$e.CompressedLength
      link = (($mode -band 0xF000) -eq 0xA000)
      dir = ($e.FullName.EndsWith('/') -or $e.FullName.EndsWith('\\'))
    }
  }
  $json = ConvertTo-Json -InputObject @($items) -Depth 4 -Compress
  [IO.File]::WriteAllText($env:PADDOCK_ZIP_OUT, $json, (New-Object System.Text.UTF8Encoding($false)))
} finally { $zip.Dispose() }
`;
  try {
    await runPowerShell(script, { PADDOCK_ZIP: zipPath, PADDOCK_ZIP_OUT: out }, 60000);
    const raw = fs.existsSync(out) ? fs.readFileSync(out, 'utf8').trim() : '';
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    return list.filter(Boolean).map((e) => ({
      path: String(e.name || '').replace(/\\/g, '/'),
      size: Number(e.length) || 0,
      compressed: Number(e.compressed) || 0,
      link: Boolean(e.link),
      dir: Boolean(e.dir) || String(e.name || '').endsWith('/') || String(e.name || '').endsWith('\\'),
    }));
  } catch (err) {
    throw new Error(`El ZIP no es válido o está dañado: ${err.message}`);
  } finally {
    try { fs.rmSync(out, { force: true }); } catch { /* ignorar */ }
  }
}

/**
 * Valida las entradas de un ZIP. Para mods locales (local=true) además rechaza
 * cualquier archivo ejecutable/script bloqueado; para la comunidad solo se
 * instalarán los archivos que marquen las reglas (los extras se ignoran).
 */
function validateArchiveEntries(entries, { local = false } = {}) {
  if (!Array.isArray(entries) || !entries.length) throw new Error('El ZIP está vacío.');
  if (entries.length > MAX_ENTRIES) throw new Error('El ZIP tiene demasiados archivos.');
  const seen = new Set();
  const files = [];
  let total = 0;
  let blocked = 0;
  for (const e of entries) {
    const raw = sanitizeRelFromZip(e.path);
    if (e.link) throw new Error(`El ZIP contiene un enlace simbólico no permitido: ${raw}`);
    const clean = raw.replace(/\/+$/, '');
    if (!clean) continue; // entrada raíz de carpeta
    if (!isSafeRelPath(clean)) throw new Error(`El ZIP contiene una ruta no segura: ${raw}`);
    if (e.dir || raw.endsWith('/')) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) throw new Error(`El ZIP contiene un archivo duplicado: ${clean}`);
    seen.add(key);
    if (isGameFile(clean)) throw new Error(`El ZIP contiene un archivo del juego y no se permite: ${clean}`);
    if (e.size > MAX_FILE_BYTES) throw new Error(`El archivo ${clean} supera el tamaño máximo permitido.`);
    if (e.size > 1024 * 1024 && e.compressed > 0 && e.size / e.compressed > MAX_RATIO) {
      throw new Error(`El archivo ${clean} parece una bomba ZIP (se descomprime demasiado).`);
    }
    total += e.size;
    if (total > MAX_EXTRACTED_BYTES) throw new Error('El ZIP descomprimido supera 1 GB y no se permite.');
    if (local && isBlockedFile(clean)) blocked += 1;
    files.push({ path: clean, size: e.size });
  }
  if (!files.length) throw new Error('El ZIP no contiene archivos.');
  if (local && blocked) throw new Error('El filtro de seguridad ha bloqueado el mod: contiene programas o scripts no permitidos (.exe, .bat, .cmd, .ps1, .js, etc.).');
  return files;
}

async function extractZip(zipPath, destDir, expectedEntries) {
  fs.mkdirSync(destDir, { recursive: true });
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::ExtractToDirectory($env:PADDOCK_ZIP, $env:PADDOCK_ZIP_DEST)
`;
  try {
    await runPowerShell(script, { PADDOCK_ZIP: zipPath, PADDOCK_ZIP_DEST: destDir }, 120000);
  } catch (err) {
    throw new Error(`No se pudo extraer el ZIP: ${err.message}`);
  }
  const expected = (expectedEntries || []).filter((e) => !e.dir).map((e) => String(e.path).replace(/\\/g, '/'));
  const out = new Map();
  for (const rel of expected) {
    if (!isSafeRelPath(rel)) throw new Error(`Entrada extraída no segura: ${rel}`);
    const full = path.join(destDir, ...rel.split('/'));
    if (!insideRoot(full, destDir)) throw new Error(`El ZIP intentó escribir fuera de la carpeta temporal: ${rel}`);
    let st;
    try { st = fs.lstatSync(full); } catch { throw new Error(`El ZIP no contenía el archivo esperado: ${rel}`); }
    if (!st.isFile() || st.isSymbolicLink()) throw new Error(`Archivo extraído no válido: ${rel}`);
    out.set(rel.toLowerCase(), full);
  }
  // Comprobar que no haya archivos inesperados fuera de la lista validada.
  let count = 0;
  const stack = [destDir];
  while (stack.length) {
    const dir = stack.pop();
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) throw new Error('El ZIP contiene un enlace no permitido.');
      if (ent.isDirectory()) { stack.push(full); continue; }
      if (!ent.isFile()) throw new Error('El ZIP contiene un elemento no permitido.');
      count += 1;
      if (!insideRoot(full, destDir)) throw new Error('El ZIP intentó escribir fuera de la carpeta temporal.');
    }
  }
  if (count !== expected.length) throw new Error('El contenido extraído del ZIP no coincide con lo validado.');
  return out;
}

// ---------------------------------------------------------------------------
// Reglas de instalación de la comunidad ({from} -> {to})
// ---------------------------------------------------------------------------

function hasGlob(s) {
  return /[*?[\]{}]/.test(s);
}

function globBase(pattern) {
  let base = '';
  for (const seg of String(pattern).split('/')) {
    if (hasGlob(seg)) break;
    base += `${seg}/`;
  }
  return base;
}

function globToRegExp(pattern) {
  let re = '^';
  for (let i = 0; i < pattern.length; i += 1) {
    const c = pattern[i];
    if (c === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') { re += '(?:.*/)?'; i += 2; } else { re += '.*'; i += 1; }
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if (c === '[') {
      const end = pattern.indexOf(']', i + 1);
      if (end > i) {
        let inner = pattern.slice(i + 1, end).replace(/\\/g, '\\\\');
        if (inner.startsWith('!')) inner = `^${inner.slice(1)}`;
        re += `[${inner}]`;
        i = end;
      } else {
        re += '\\[';
      }
    } else {
      re += c.replace(/[.+^${}()|\\]/g, '\\$&');
    }
  }
  return new RegExp(`${re}$`, 'i');
}

function addPlacement(out, from, to, rel) {
  if (!isSafeRelPath(rel)) throw new Error(`Ruta de destino no permitida: ${rel}`);
  const key = `${to.root}:${rel.toLowerCase()}`;
  const prev = out.get(key);
  if (prev) {
    if (prev.from === from) return;
    throw new Error(`Dos archivos del mod quieren instalarse en el mismo sitio: ${rel}`);
  }
  out.set(key, { from, root: to.root, rel, key });
}

/** Convierte las reglas install del mod en una lista de {from, root, rel}. */
function planVersionPlacements(version, files) {
  const rules = Array.isArray(version.install) ? version.install : [];
  if (!rules.length) throw new Error('El mod no tiene reglas de instalación.');
  const out = new Map();
  for (const rule of rules) {
    if (rule.program) throw new Error('El mod necesita ejecutar un programa .exe y Paddock no lo permite por seguridad.');
    const to = parseTokenPath(rule.to);
    const rawFrom = String(rule.from || '').replace(/\\/g, '/').replace(/^\.\//, '');
    if (!rawFrom || rawFrom.startsWith('/') || /^[a-zA-Z]:/.test(rawFrom)) throw new Error(`Regla de instalación no válida: ${rule.from}`);
    const dirTarget = to.rel === '' || to.rel.endsWith('/');
    const isGlob = hasGlob(rawFrom) || rawFrom.endsWith('/');
    const fromNorm = rawFrom.endsWith('/') ? `${rawFrom.replace(/\/+$/, '')}/**` : rawFrom;
    let matched = 0;
    if (isGlob) {
      if (!dirTarget) throw new Error(`La regla ${rawFrom} apunta a varios archivos y el destino debe ser una carpeta.`);
      const base = globBase(fromNorm);
      const re = globToRegExp(fromNorm);
      for (const f of files) {
        if (isBlockedFile(f.path)) continue;
        if (!re.test(f.path)) continue;
        const lower = f.path.toLowerCase();
        const baseLower = base.toLowerCase();
        const rest = lower.startsWith(baseLower) ? f.path.slice(base.length) : f.path;
        if (!rest) continue;
        addPlacement(out, f.path, to, [to.rel.replace(/\/+$/, ''), rest].filter(Boolean).join('/'));
        matched += 1;
      }
    } else {
      const f = files.find((x) => String(x.path).toLowerCase() === rawFrom.toLowerCase());
      if (f) {
        if (isBlockedFile(f.path)) throw new Error(`El mod intenta instalar un archivo bloqueado por seguridad: ${f.path}`);
        const name = String(f.path).split('/').pop();
        addPlacement(out, f.path, to, dirTarget ? [to.rel.replace(/\/+$/, ''), name].filter(Boolean).join('/') : to.rel);
        matched += 1;
      }
    }
    if (!matched) throw new Error(`El archivo ${rawFrom} no está dentro del ZIP del mod.`);
  }
  return [...out.values()];
}

// ---------------------------------------------------------------------------
// Descarga y verificación de assets
// ---------------------------------------------------------------------------

function checkAssetUrl(url, allowTestHttp = false) {
  let u;
  try { u = new URL(url); } catch { throw new Error('URL de descarga no válida.'); }
  const testHttp = allowTestHttp || process.env.PADDOCK_MODS_ALLOW_HTTP === '1';
  const local = ['127.0.0.1', 'localhost'].includes(u.hostname);
  if (u.protocol === 'http:' && testHttp && local) return;
  if (u.protocol !== 'https:') throw new Error('La descarga del mod debe usar HTTPS.');
  if (testHttp && local) return;
  if (u.hostname !== 'github.com') throw new Error('Los mods de la comunidad solo se descargan de releases oficiales de GitHub.');
  if (!/^\/[^/]+\/[^/]+\/releases\/download\//.test(u.pathname)) throw new Error('URL de descarga no permitida.');
}

function filenameFromUrl(url) {
  try {
    const u = new URL(url);
    const raw = decodeURIComponent(u.pathname.split('/').pop() || '');
    const name = raw.replace(/[\\/:*?"<>|]/g, '_').trim();
    return name && isSafeRelPath(name) ? name : `download-${uid()}.bin`;
  } catch {
    return `download-${uid()}.bin`;
  }
}

async function isZipFile(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(4);
    const n = fs.readSync(fd, buf, 0, 4, 0);
    return n === 4 && ((buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04) || (buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x05 && buf[3] === 0x06));
  } finally {
    fs.closeSync(fd);
  }
}

async function downloadAsset({ url, dest, sha256, size, deps, onProgress }) {
  checkAssetUrl(url, Boolean(deps && deps.allowTestHttp));
  const declared = Number(size);
  if (!Number.isFinite(declared) || declared <= 0 || declared > MAX_ARCHIVE_BYTES) throw new Error('El tamaño del archivo del mod no es válido.');
  const download = (deps && deps.downloadFile) || installer.downloadFile;
  await download(url, dest, (p) => {
    if (onProgress && p && p.total) onProgress(Math.min(100, Math.round((p.received / p.total) * 100)));
  });
  const st = fs.statSync(dest);
  if (st.size !== declared) throw new Error(`El tamaño del archivo descargado (${st.size} bytes) no coincide con la biblioteca (${declared} bytes).`);
  const hash = await ((deps && deps.sha256File) || installer.sha256File)(dest);
  if (String(hash).toLowerCase() !== String(sha256 || '').toLowerCase()) {
    throw new Error('El SHA-256 del archivo descargado no coincide con la biblioteca firmada. Instalación cancelada.');
  }
  return { sha256: String(hash).toLowerCase(), size: st.size };
}

// ---------------------------------------------------------------------------
// Análisis de un mod antes de instalarlo
// ---------------------------------------------------------------------------

async function prepareCommunityItem({ entry, version, portCtx, workDir, itemIndex, deps, emit }) {
  const modsById = new Map(((deps && deps.indexData && deps.indexData.index && deps.indexData.index.mods) || []).map((m) => [m.id, m]));
  const asset = version.asset || {};
  const url = String(asset.url || '');
  const itemDir = path.join(workDir, `item-${itemIndex}`);
  fs.mkdirSync(itemDir, { recursive: true });
  const filename = filenameFromUrl(url);
  const assetFile = path.join(itemDir, filename);
  emit({ stage: 'download', percent: 0, message: 'Descargando…' });
  const added = await downloadAsset({
    url, dest: assetFile, sha256: asset.sha256, size: asset.size, deps,
    onProgress: (pct) => emit({ stage: 'download', percent: pct, message: 'Descargando…' }),
  });
  emit({ stage: 'verify', percent: 100, message: 'SHA-256 verificado' });
  const srcDir = path.join(itemDir, 'src');
  let entries;
  const inspectZipImpl = (deps && deps.inspectZip) || inspectZip;
  const extractZipImpl = (deps && deps.extractZip) || extractZip;
  let singleFile = null;
  if (await isZipFile(assetFile)) {
    emit({ stage: 'extract', message: 'Comprobando el ZIP…' });
    let zipPath = assetFile;
    if (path.extname(assetFile).toLowerCase() !== '.zip') {
      zipPath = path.join(itemDir, 'archive.zip');
      fs.copyFileSync(assetFile, zipPath);
    }
    const rawEntries = await inspectZipImpl(zipPath);
    const listing = validateArchiveEntries(rawEntries, { local: false });
    const allEntries = rawEntries.map((e) => ({ ...e, path: sanitizeRelFromZip(e.path) }));
    const extracted = await extractZipImpl(zipPath, srcDir, allEntries);
    entries = listing.map((f) => {
      const sourcePath = extracted.get(f.path.toLowerCase());
      if (!sourcePath) throw new Error(`No se encontró ${f.path} al extraer el mod.`);
      return { path: f.path, size: f.size, sourcePath };
    });
  } else {
    if (isBlockedFile(filename) || isGameFile(filename)) throw new Error(`El archivo ${filename} está bloqueado por seguridad.`);
    fs.mkdirSync(srcDir, { recursive: true });
    const dest = path.join(srcDir, filename);
    fs.copyFileSync(assetFile, dest);
    entries = [{ path: filename, size: added.size, sourcePath: dest }];
    singleFile = dest;
  }
  emit({ stage: 'extract', message: 'Reglas de instalación…' });
  const placements = planVersionPlacements(version, entries);
  for (const p of placements) {
    const src = entries.find((e) => e.path === p.from);
    if (!src || !src.sourcePath) throw new Error(`El archivo ${p.from} no está en el mod.`);
    p.sourcePath = src.sourcePath;
    p.size = staticScanFile(src.sourcePath, p.rel).size;
    p.sha256 = String(await ((deps && deps.sha256File) || installer.sha256File)(src.sourcePath)).toLowerCase();
    p.token = tokenString({ root: p.root, rel: p.rel });
  }
  emit({ stage: 'scan', message: 'Analizando con Windows Defender…' });
  const scanner = (deps && deps.scanDefender) || runDefender;
  const scan = singleFile ? await scanner(singleFile, deps || {}) : await scanner(srcDir, deps || {});
  if (!scan || typeof scan !== 'object') throw new Error('El análisis de seguridad no devolvió un resultado válido.');
  if (scan.status === 'threat') throw new Error(`Windows Defender ha detectado una amenaza en ${entry.name}: ${scan.detail || 'amenaza detectada'}. Instalación cancelada.`);
  return {
    entry, version, placements, scan,
    keep: new Set((version.keep_on_update || []).map((k) => String(k).replace(/\\/g, '/').toLowerCase())),
  };
}

async function prepareLocalItem({ ctx, portCtx, files, workDir, deps, emit, allowUnscanned }) {
  const fileList = (Array.isArray(files) ? files : []).map(String).filter(Boolean);
  if (!fileList.length) throw new Error('No has elegido ningún archivo.');
  for (const f of fileList) {
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) throw new Error(`No se encontró el archivo: ${f}`);
  }
  const zips = fileList.filter((f) => path.extname(f).toLowerCase() === '.zip');
  if (zips.length && fileList.length > 1) throw new Error('Elige un solo ZIP o varios archivos sueltos, no una mezcla.');
  const itemDir = path.join(workDir, 'local');
  const srcDir = path.join(itemDir, 'src');
  fs.mkdirSync(srcDir, { recursive: true });
  let entries = [];
  let displayName = '';
  let sourceForScan = srcDir;
  const inspectZipImpl = (deps && deps.inspectZip) || inspectZip;
  const extractZipImpl = (deps && deps.extractZip) || extractZip;
  if (zips.length) {
    const zip = zips[0];
    displayName = path.basename(zip, path.extname(zip)).replace(/[_-]+/g, ' ').trim().slice(0, 60) || 'Mod local';
    emit({ stage: 'extract', message: 'Comprobando el ZIP…' });
    const rawEntries = await inspectZipImpl(zip);
    // Para mods locales el filtro es estricto: cualquier archivo bloqueado invalida el ZIP.
    const filesSafe = validateArchiveEntries(rawEntries, { local: true });
    const allEntries = rawEntries.map((e) => ({ ...e, path: sanitizeRelFromZip(e.path) }));
    const extracted = await extractZipImpl(zip, srcDir, allEntries);
    entries = filesSafe.map((f) => ({ path: f.path, size: f.size, sourcePath: extracted.get(f.path.toLowerCase()) }));
  } else {
    for (const src of fileList) {
      const name = path.basename(src);
      if (!isSafeRelPath(name)) throw new Error(`Nombre de archivo no permitido: ${name}`);
      if (isBlockedFile(name)) throw new Error(`El filtro de seguridad ha bloqueado ${name}: tipo de archivo no permitido.`);
      if (isGameFile(name)) throw new Error(`${name} parece un archivo del juego y no se permite.`);
      const dest = path.join(srcDir, name);
      if (fs.existsSync(dest)) throw new Error(`Hay dos archivos con el mismo nombre: ${name}`);
      fs.copyFileSync(src, dest);
      entries.push({ path: name, size: fs.statSync(dest).size, sourcePath: dest });
    }
    const main = fileList.find((f) => /\.(dll|asi)$/i.test(f)) || fileList[0];
    displayName = path.basename(main, path.extname(main)).replace(/[_-]+/g, ' ').trim().slice(0, 60) || 'Mod local';
    if (fileList.length === 1) sourceForScan = entries[0].sourcePath;
  }
  // Colocación: en VODKA/LarpCity los mods nativos (.dll/.asi) se cargan en la raíz
  // de mods, así que se planos ahí. En el resto se conserva la estructura (sin la
  // carpeta raíz común que suelen traer los ZIP).
  let rels = entries.map((e) => e.path);
  if (!portCtx.nativeLoader && entries.length) {
    const parts = entries.map((e) => e.path.split('/'));
    const first = parts[0][0];
    if (parts.every((p) => p.length > 1 && p[0] === first)) rels = parts.map((p) => p.slice(1).join('/'));
    else rels = entries.map((e) => path.basename(e.path));
  } else {
    rels = entries.map((e) => path.basename(e.path));
  }
  const seen = new Map();
  const placements = [];
  for (let i = 0; i < entries.length; i += 1) {
    const rel = rels[i];
    if (!isSafeRelPath(rel)) throw new Error(`Ruta de destino no permitida: ${rel}`);
    const key = `mods:${rel.toLowerCase()}`;
    if (seen.has(key)) throw new Error(`Hay dos archivos que quieren instalarse en el mismo sitio: ${rel}`);
    const scan = staticScanFile(entries[i].sourcePath, rel);
    const sha256 = String(await ((deps && deps.sha256File) || installer.sha256File)(entries[i].sourcePath)).toLowerCase();
    const p = { from: entries[i].path, root: 'mods', rel, key, sourcePath: entries[i].sourcePath, size: scan.size, sha256, token: `{mods}/${rel}` };
    seen.set(key, p);
    placements.push(p);
  }
  emit({ stage: 'scan', message: 'Analizando con Windows Defender…' });
  const scanner = (deps && deps.scanDefender) || runDefender;
  const scan = await scanner(sourceForScan, deps || {});
  if (scan && scan.status === 'threat') throw new Error(`Windows Defender ha detectado una amenaza en el mod: ${scan.detail || 'amenaza detectada'}. Instalación cancelada.`);
  if (scan && scan.status === 'unavailable' && !allowUnscanned) {
    return { needsConfirm: true, reason: 'defender-unavailable', message: scan.detail || 'Windows Defender no está disponible.' };
  }
  return {
    entry: { id: `local-${uid()}`, name: displayName, author: '', version: '', kind: 'mod', homepage: '', requires: [] },
    version: { version: '', keep_on_update: [] },
    placements,
    scan: scan || { status: 'unavailable', detail: '' },
    keep: new Set(),
    local: true,
  };
}

// ---------------------------------------------------------------------------
// Aplicación transaccional de mods
// ---------------------------------------------------------------------------

function fileVariants(absPath) {
  return [absPath, `${absPath}.off`, `${absPath}.disabled`];
}

function pruneEmptyDirs(startDir, stopAt) {
  let dir = startDir;
  while (dir && insideRoot(dir, stopAt) && lowerPath(dir) !== lowerPath(stopAt)) {
    try {
      if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
      else break;
    } catch { break; }
    dir = path.dirname(dir);
  }
}

/**
 * Coloca los archivos preparados en el port de forma todo-o-nada.
 * prepared: [{ entry, version, placements, scan, keep, local }]
 */
async function applyPreparedItems({ ctx, portId, portCtx, state, prepared, workDir, enableKeys = [], deps = {} }) {
  const roots = portCtx.roots;
  const owners = ownedPaths(state);
  const oldState = JSON.parse(JSON.stringify(state));
  const txDir = path.join(workDir, 'tx');
  fs.mkdirSync(txDir, { recursive: true });
  const log = { backups: [], createdFiles: [], movedOff: [], createdDirs: [] };
  let backupSeq = 0;

  // Comprobaciones previas de conflictos entre items y con lo ya instalado.
  const plannedKeys = new Map();
  const preparedWithKeep = [];
  const sha256Impl = (deps && deps.sha256File) || installer.sha256File;
  for (const item of prepared) {
    const recordKey = item.entry.id;
    const oldRecord = state.mods[recordKey] || null;
    const keptFiles = [];
    const toWrite = [];
    for (const p of item.placements) {
      const token = tokenString({ root: p.root, rel: p.rel }).toLowerCase();
      const target = resolveTokenPath({ root: p.root, rel: p.rel }, roots);
      if (oldRecord && item.keep && item.keep.has(token)) {
        let existing = fileVariants(target.full).find((f) => fs.existsSync(f));
        if (existing) {
          const relFromRoot = p.root === 'exe' ? path.relative(roots.exe, existing) : path.relative(roots.mods, existing);
          const activeRel = relFromRoot.replace(/\.(off|disabled)$/i, '');
          const sha = String(await sha256Impl(existing)).toLowerCase();
          const size = fs.statSync(existing).size;
          keptFiles.push({ root: p.root, rel: activeRel.replace(/\\/g, '/'), sha256: sha, size, from: p.from });
          continue;
        }
      }
      if (plannedKeys.has(p.key)) {
        const other = plannedKeys.get(p.key);
        if (other !== recordKey) throw new Error(`Dos mods quieren instalar el mismo archivo: ${p.token}.`);
        continue;
      }
      plannedKeys.set(p.key, recordKey);
      const owner = owners.get(p.key);
      if (owner && owner.key !== recordKey) throw new Error(`El archivo ${p.token} ya pertenece al mod "${owner.record.name}".`);
      const existing = fileVariants(target.full).find((f) => fs.existsSync(f));
      if (existing && !(oldRecord && owner && owner.key === recordKey)) {
        throw new Error(`Ya existe ${p.token} en la carpeta del port y Paddock no lo gestiona. Muévelo o bórralo antes de instalar.`);
      }
      toWrite.push(p);
    }
    preparedWithKeep.push({ ...item, recordKey, oldRecord, keptFiles, toWrite });
  }

  // Mueve archivos .off -> activos para dependencias que ya estaban instaladas y desactivadas.
  const enableSet = new Set(enableKeys.map(String));
  try {
    for (const key of enableSet) {
      const rec = state.mods[key];
      if (!rec || rec.enabled) continue;
      const plans = recordFilePlans(rec, roots, true);
      for (const p of plans) {
        fs.renameSync(p.from, p.to);
        log.movedOff.push({ from: p.to, to: p.from });
      }
      rec.enabled = true;
    }

    for (const item of preparedWithKeep) {
      const { entry, version, oldRecord, recordKey, keptFiles, toWrite } = item;
      const wasEnabled = oldRecord ? Boolean(oldRecord.enabled) : true;
      // Una dependencia que se actualiza en este lote porque otro mod activo la
      // necesita debe quedar activa aunque antes estuviera desactivada.
      const enabled = wasEnabled || enableSet.has(recordKey);
      const keepLower = item.keep || new Set();
      // Respaldar y retirar los archivos de la versión anterior (salvo los que se conservan).
      if (oldRecord) {
        for (const f of oldRecord.files || []) {
          const target = resolveTokenPath({ root: f.root, rel: f.rel }, roots).full;
          const token = tokenString({ root: f.root, rel: f.rel }).toLowerCase();
          if (keepLower.has(token) && fileVariants(target).some((v) => fs.existsSync(v))) continue;
          for (const variant of fileVariants(target)) {
            if (!fs.existsSync(variant)) continue;
            const bak = path.join(txDir, `bak-${backupSeq++}`);
            fs.copyFileSync(variant, bak);
            log.backups.push({ original: variant, backup: bak });
            fs.rmSync(variant, { force: true });
          }
        }
      }
      const files = [...keptFiles];
      for (const p of toWrite) {
        const target = resolveTokenPath({ root: p.root, rel: p.rel }, roots).full;
        const finalPath = enabled ? target : `${target}.off`;
        const parent = path.dirname(finalPath);
        if (!fs.existsSync(parent)) {
          fs.mkdirSync(parent, { recursive: true });
          log.createdDirs.push(parent);
        }
        if (fs.existsSync(finalPath)) throw new Error(`Ya existe ${p.token} y no se puede sobrescribir.`);
        const tmp = `${finalPath}.paddock-new-${uid()}`;
        try {
          fs.copyFileSync(p.sourcePath, tmp);
          fs.renameSync(tmp, finalPath);
        } catch (err) {
          try { fs.rmSync(tmp, { force: true }); } catch { /* ignorar */ }
          throw err;
        }
        log.createdFiles.push(finalPath);
        files.push({ root: p.root, rel: p.rel, sha256: p.sha256, size: p.size, from: p.from });
      }
      const now = nowIso();
      state.mods[recordKey] = {
        key: recordKey,
        id: entry.id,
        source: item.local ? 'local' : 'community',
        name: entry.name,
        author: entry.author || '',
        version: version.version || '',
        kind: entry.kind || 'mod',
        homepage: entry.homepage || '',
        enabled,
        requires: (entry.requires || []).map((r) => r.id),
        files,
        scan: {
          defender: item.scan && item.scan.status === 'clean' ? 'clean' : 'unavailable',
          detail: item.scan && item.scan.detail ? String(item.scan.detail) : '',
          catalog: item.local ? 'local' : 'aviary-signed',
          at: now,
        },
        installedAt: oldRecord && oldRecord.installedAt ? oldRecord.installedAt : now,
        updatedAt: now,
      };
    }
    saveState(ctx, portId, state);
    return { state, log };
  } catch (err) {
    // Deshacer todo lo hecho.
    for (const f of log.createdFiles.slice().reverse()) {
      try { fs.rmSync(f, { force: true }); } catch { /* ignorar */ }
    }
    for (const b of log.backups.slice().reverse()) {
      try {
        fs.mkdirSync(path.dirname(b.original), { recursive: true });
        fs.copyFileSync(b.backup, b.original);
      } catch { /* ignorar */ }
    }
    for (const m of log.movedOff.slice().reverse()) {
      try { if (fs.existsSync(m.from) && !fs.existsSync(m.to)) fs.renameSync(m.from, m.to); } catch { /* ignorar */ }
    }
    for (const d of log.createdDirs.slice().reverse()) {
      try { if (fs.existsSync(d) && fs.readdirSync(d).length === 0) fs.rmdirSync(d); } catch { /* ignorar */ }
    }
    Object.keys(state.mods).forEach((k) => { delete state.mods[k]; });
    Object.assign(state.mods, oldState.mods);
    throw err;
  }
}

// ---------------------------------------------------------------------------
// API: instalar / desinstalar / activar / desactivar
// ---------------------------------------------------------------------------

async function installCommunityMod({ ctx, port, indexData, id, onProgress, deps = {} }) {
  const index = indexData && indexData.index;
  if (!validIndex(index)) throw new Error('La biblioteca comunitaria no está disponible. Pulsa «Actualizar biblioteca» e inténtalo de nuevo.');
  const portCtx = resolvePortContext(port, index, ctx);
  if (!portCtx.installed) throw new Error(portCtx.error || 'El port no está instalado.');
  if (!portCtx.build) throw new Error('Este port no está en la biblioteca comunitaria.');
  const modsById = new Map(index.mods.map((m) => [m.id, m]));
  const entry = modsById.get(id);
  if (!entry) throw new Error('Ese mod no está en la biblioteca comunitaria.');
  const state = loadState(ctx, port.id);
  const external = detectExternalMods(portCtx, state, index);
  const build = portCtx.build;
  const builds = buildsOf(index);
  const latest = latestVersion(entry);
  if (!latest) throw new Error('Ese mod no tiene una versión disponible.');
  const current = state.mods[entry.id];
  if (current && current.enabled && current.version === latest.version) throw new Error(`${entry.name} ya está instalado en su última versión.`);
  if (!current && external.matchedByLibrary.has(entry.id)) {
    throw new Error(`${entry.name} ya está instalado en este port (detectado fuera de Paddock). Adóptalo desde Mods para actualizarlo o gestionarlo.`);
  }

  // Plan de dependencias (primero dependencias, luego el mod).
  const order = [];
  const seenMin = new Map();
  const visiting = new Set();
  const enableKeys = [];
  const visit = (e, minReq) => {
    if (seenMin.has(e.id)) {
      // Ya visitado (p. ej. diamante A→B→C con dos cotas distintas): se
      // revalida la cota mínima más estricta contra la versión disponible.
      const prev = seenMin.get(e.id);
      const stricter = prev && minReq
        ? (compareVersions(String(prev), String(minReq)) >= 0 ? prev : minReq)
        : (prev || minReq);
      const v = latestVersion(e);
      if (stricter && (!v || compareVersions(v.version, stricter) < 0)) {
        throw new Error(`La versión disponible de ${e.name} (${v ? v.version : 'ninguna'}) es anterior a la mínima necesaria (${stricter}).`);
      }
      if (stricter && stricter !== prev) seenMin.set(e.id, stricter);
      return;
    }
    if (visiting.has(e.id)) throw new Error('El mod tiene dependencias circulares y no se puede instalar.');
    visiting.add(e.id);
    const v = latestVersion(e);
    if (!v) throw new Error(`${e.name} no tiene una versión disponible.`);
    if (minReq && compareVersions(v.version, minReq) < 0) throw new Error(`La versión disponible de ${e.name} (${v.version}) es anterior a la mínima necesaria (${minReq}).`);
    for (const req of e.requires || []) {
      const dep = modsById.get(req.id);
      if (!dep) throw new Error(`${e.name} necesita "${req.id}", que no está en la biblioteca comunitaria.`);
      const inst = state.mods[dep.id];
      if (inst && inst.source === 'community' && (!req.min || compareVersions(inst.version, req.min) >= 0)) {
        if (!inst.enabled) enableKeys.push(inst.key || dep.id);
        continue;
      }
      const det = external.matchedByLibrary.get(dep.id);
      if (det) {
        if (!det.enabled) throw new Error(`${dep.name} está detectado en el port pero desactivado. Actívalo en Mods antes de instalar ${entry.name}.`);
        if (req.min && compareVersions(det.version || '', req.min) < 0) {
          throw new Error(`La versión detectada de ${dep.name} (${det.version || 'desconocida'}) es anterior a la mínima necesaria (${req.min}). Adóptala y actualízala primero.`);
        }
        continue;
      }
      // Dependencia instalada pero desactualizada: se actualizará en este lote
      // y debe quedar activa (la necesita un mod que quedará activo).
      if (inst && inst.source === 'community' && !enableKeys.includes(dep.id)) enableKeys.push(dep.id);
      visit(dep, req.min || null);
    }
    visiting.delete(e.id);
    seenMin.set(e.id, minReq || null);
    const support = versionSupport(v);
    const fit = fitVersion(v, build, builds);
    if (!support.ok) throw new Error(`${e.name} no está disponible en Paddock: ${support.reasons[0]}`);
    if (fit.fit === 'broken') throw new Error(`${e.name} no funciona en ${port.name} según la biblioteca.`);
    if (fit.fit === 'impossible') throw new Error(`${e.name} no se puede instalar en ${port.name}: ${fit.reason || 'requiere archivos junto al ejecutable.'}`);
    order.push({ entry: e, version: v });
  };
  visit(entry, null);
  const enableKeySet = [...new Set(enableKeys)];

  // Descargar, verificar, validar y analizar ANTES de tocar la carpeta del port.
  fs.mkdirSync(path.join(ctx.dataDir, 'mods'), { recursive: true });
  const workDir = fs.mkdtempSync(path.join(path.join(ctx.dataDir, 'mods'), 'tmp-'));
  const warnings = [];
  const scans = [];
  const prepared = [];
  let activeId = id;
  let activeName = entry.name;
  const emit = (p) => {
    if (typeof onProgress !== 'function') return;
    try { onProgress({ portId: port.id, id: activeId, name: activeName, ...p }); } catch { /* ignorar */ }
  };
  try {
    let idx = 0;
    for (const step of order) {
      activeId = step.entry.id;
      activeName = step.entry.name;
      const item = await prepareCommunityItem({
        entry: step.entry, version: step.version, portCtx, workDir, itemIndex: idx,
        deps: { ...deps, indexData }, emit,
      });
      if (item.scan.status === 'unavailable' || item.scan.status === 'error') {
        warnings.push(`Windows Defender no pudo analizar ${step.entry.name}: se instalará como mod del catálogo firmado y con SHA-256 verificado.`);
      }
      scans.push({ id: step.entry.id, name: step.entry.name, status: item.scan.status, detail: item.scan.detail });
      prepared.push(item);
      idx += 1;
    }
    emit({ stage: 'install', percent: 100, message: 'Instalando archivos…' });
    const result = await applyPreparedItems({ ctx, portId: port.id, portCtx, state, prepared, workDir, enableKeys: enableKeySet, deps });
    const installed = prepared.map((it) => ({
      id: it.entry.id, name: it.entry.name, version: it.version.version, files: it.placements.length,
      dependency: it.entry.id !== id,
    }));
    return { ok: true, portId: port.id, installed, enabled: enableKeySet, warnings, scans, state: result.state };
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* ignorar */ }
  }
}

async function installLocalMod({ ctx, port, files, allowUnscanned = false, onProgress, deps = {} }) {
  const index = deps.indexData && deps.indexData.index ? deps.indexData.index : null;
  const portCtx = resolvePortContext(port, index, ctx);
  if (!portCtx.installed) throw new Error(portCtx.error || 'El port no está instalado.');
  const state = loadState(ctx, port.id);
  fs.mkdirSync(path.join(ctx.dataDir, 'mods'), { recursive: true });
  const workDir = fs.mkdtempSync(path.join(ctx.dataDir, 'mods', 'tmp-'));
  const emit = (p) => {
    if (typeof onProgress !== 'function') return;
    try { onProgress({ portId: port.id, id: 'local', name: 'Mod local', ...p }); } catch { /* ignorar */ }
  };
  try {
    const item = await prepareLocalItem({ ctx, portCtx, files, workDir, deps, emit, allowUnscanned });
    if (item.needsConfirm) return { ok: false, needsConfirm: true, reason: item.reason, message: item.message };
    const warnings = [];
    if (item.scan.status !== 'clean') warnings.push('Windows Defender no está disponible; el mod se instaló con tu confirmación y el filtro estático.');
    emit({ stage: 'install', percent: 100, message: 'Instalando archivos…' });
    const result = await applyPreparedItems({ ctx, portId: port.id, portCtx, state, prepared: [item], workDir, deps });
    return { ok: true, portId: port.id, installed: [{ id: item.entry.id, name: item.entry.name, version: '', files: item.placements.length, dependency: false }], warnings, scans: [{ id: item.entry.id, status: item.scan.status, detail: item.scan.detail }], state: result.state };
  } finally {
    try { fs.rmSync(workDir, { recursive: true, force: true }); } catch { /* ignorar */ }
  }
}

function dependentsOf(state, record) {
  const out = [];
  for (const rec of Object.values(state.mods)) {
    if (rec.key === record.key) continue;
    const reqs = Array.isArray(rec.requires) ? rec.requires : [];
    if (reqs.includes(record.id)) out.push(rec);
  }
  return out;
}

/** Planifica los renombrados para activar (off/disabled → activo) o desactivar un mod. */
function recordFilePlans(record, roots, enable) {
  const plans = [];
  const has = (p) => fs.existsSync(p);
  for (const f of record.files || []) {
    const active = resolveTokenPath({ root: f.root, rel: f.rel }, roots).full;
    const off = `${active}.off`;
    const disabled = `${active}.disabled`;
    if (enable) {
      if (has(active) && (has(off) || has(disabled))) {
        throw new Error(`No se puede activar ${record.name}: existen a la vez ${active} y una copia desactivada.`);
      }
      if (!has(active)) {
        if (has(off) && has(disabled)) throw new Error(`No se puede activar ${record.name}: existen ${off} y ${disabled}.`);
        const from = has(off) ? off : (has(disabled) ? disabled : '');
        if (from) plans.push({ from, to: active });
      }
    } else if (has(active)) {
      if (has(off) || has(disabled)) {
        throw new Error(`No se puede desactivar ${record.name}: ya existe una copia desactivada de ${path.basename(active)}.`);
      }
      plans.push({ from: active, to: off });
    }
  }
  return plans;
}

function rollbackFilePlans(moved) {
  for (const m of moved.slice().reverse()) {
    try {
      if (fs.existsSync(m.to) && !fs.existsSync(m.from)) fs.renameSync(m.to, m.from);
    } catch { /* ignorar */ }
  }
}

function applyFilePlans(plans) {
  const moved = [];
  try {
    for (const p of plans) {
      fs.renameSync(p.from, p.to);
      moved.push(p);
    }
  } catch (err) {
    rollbackFilePlans(moved);
    throw err;
  }
  return moved;
}

function validModKey(key) {
  if (typeof key !== 'string' || !/^[A-Za-z0-9._-]+$/.test(key)) return false;
  return key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function setModEnabled({ ctx, port, indexData, key, enabled }) {
  if (!validModKey(key)) throw new Error('Mod no válido.');
  const index = indexData && indexData.index ? indexData.index : null;
  const portCtx = resolvePortContext(port, index, ctx);
  if (!portCtx.installed) throw new Error(portCtx.error || 'El port no está instalado.');
  const state = loadState(ctx, port.id);
  const record = state.mods[key];
  if (!record) throw new Error('Ese mod no está instalado en este port.');
  const want = Boolean(enabled);
  const enabledDeps = [];
  if (want) {
    if (record.enabled) return { ok: true, changed: false, already: true };
    // Dependencias transitivas (A→B→C) y dependencias externas detectadas.
    const targets = [];
    const seen = new Set([key]);
    let external = null;
    const queue = [record];
    let head = 0;
    while (head < queue.length) {
      const rec = queue[head];
      head += 1;
      for (const depId of (rec.requires || [])) {
        if (seen.has(depId)) continue;
        seen.add(depId);
        const dep = validModKey(depId) ? state.mods[depId] : null;
        if (!dep) {
          if (!external) external = detectExternalMods(portCtx, state, index);
          const det = external.matchedByLibrary.get(depId);
          if (det && det.enabled) continue;
          if (det && !det.enabled) {
            throw new Error(`${rec.name} necesita ${det.name}, que está detectado pero desactivado. Actívalo primero.`);
          }
          throw new Error(`${rec.name} necesita ${depId}, que no está instalado. Instálalo o reinstala el mod.`);
        }
        if (!dep.enabled) targets.push(dep);
        queue.push(dep);
      }
    }
    targets.push(record);
    // Se validan todos los renombrados antes de tocar disco y se hace rollback
    // conjunto (dependencias incluidas) si algo falla, también al guardar.
    const plans = [];
    for (const rec of targets) plans.push(...recordFilePlans(rec, portCtx.roots, true));
    let moved = [];
    try {
      moved = applyFilePlans(plans);
      const now = nowIso();
      for (const rec of targets) {
        rec.enabled = true;
        rec.updatedAt = now;
      }
      saveState(ctx, port.id, state);
    } catch (err) {
      rollbackFilePlans(moved);
      throw err;
    }
    for (const rec of targets) if (rec !== record) enabledDeps.push(rec.name);
    return { ok: true, changed: true, moved: moved.length, enabledDeps, message: `${record.name} activado.` };
  }
  if (!record.enabled) return { ok: true, changed: false, already: true };
  const blocking = dependentsOf(state, record).filter((r) => r.enabled);
  if (blocking.length) {
    throw new Error(`No se puede desactivar ${record.name}: lo necesitan ${blocking.map((r) => r.name).join(', ')}. Desactiva o desinstala primero esos mods.`);
  }
  const moved = applyFilePlans(recordFilePlans(record, portCtx.roots, false));
  try {
    record.enabled = false;
    record.updatedAt = nowIso();
    saveState(ctx, port.id, state);
  } catch (err) {
    rollbackFilePlans(moved);
    throw err;
  }
  return { ok: true, changed: true, moved: moved.length, message: `${record.name} desactivado.` };
}

function uninstallMod({ ctx, port, indexData, key }) {
  if (!validModKey(key)) throw new Error('Mod no válido.');
  const index = indexData && indexData.index ? indexData.index : null;
  const portCtx = resolvePortContext(port, index, ctx);
  if (!portCtx.installed) throw new Error(portCtx.error || 'El port no está instalado.');
  const state = loadState(ctx, port.id);
  const record = state.mods[key];
  if (!record) throw new Error('Ese mod no está instalado en este port.');
  const blocking = dependentsOf(state, record).filter((r) => r.enabled);
  if (blocking.length) {
    throw new Error(`No se puede desinstalar ${record.name}: lo necesitan ${blocking.map((r) => r.name).join(', ')}. Desinstala primero esos mods.`);
  }
  // Desinstalación transaccional: primero se apartan los archivos a una carpeta
  // temporal; solo si todo se mueve y el estado se guarda se borran de verdad.
  // Si algo falla (archivo bloqueado, error de disco) se restaura todo.
  const txDir = path.join(ctx.dataDir || '', 'mods');
  let tx = '';
  const moved = [];
  try {
    fs.mkdirSync(txDir, { recursive: true });
    tx = fs.mkdtempSync(path.join(txDir, 'tmp-uninstall-'));
    let seq = 0;
    for (const f of record.files || []) {
      const base = resolveTokenPath({ root: f.root, rel: f.rel }, portCtx.roots);
      for (const variant of fileVariants(base.full)) {
        if (!fs.existsSync(variant)) continue;
        const dest = path.join(tx, `${seq}-${path.basename(variant)}`);
        seq += 1;
        fs.renameSync(variant, dest);
        moved.push({ from: variant, to: dest, base: base.full, root: base.base });
      }
    }
    delete state.mods[key];
    saveState(ctx, port.id, state);
  } catch (err) {
    for (const m of moved.slice().reverse()) {
      try {
        if (fs.existsSync(m.to) && !fs.existsSync(m.from)) {
          fs.mkdirSync(path.dirname(m.from), { recursive: true });
          fs.renameSync(m.to, m.from);
        }
      } catch { /* ignorar */ }
    }
    if (tx) { try { fs.rmSync(tx, { recursive: true, force: true }); } catch { /* ignorar */ } }
    throw new Error(`No se pudo desinstalar ${record.name}: ${err.message}`);
  }
  try { fs.rmSync(tx, { recursive: true, force: true }); } catch { /* se limpia luego */ }
  const pruned = new Set();
  for (const m of moved) {
    const dir = path.dirname(m.base);
    if (pruned.has(dir)) continue;
    pruned.add(dir);
    pruneEmptyDirs(dir, m.root);
  }
  return { ok: true, portId: port.id, key, name: record.name };
}

// ---------------------------------------------------------------------------
// Resúmenes para la interfaz
// ---------------------------------------------------------------------------

function portList(cfg, indexData, ctx) {
  const index = indexData && indexData.index ? indexData.index : null;
  const ports = [];
  for (const port of cfg.ports) {
    const pc = resolvePortContext(port, index, ctx);
    let mods = 0;
    let enabled = 0;
    let detectedCount = 0;
    if (pc.installed) {
      const st = loadState(ctx, port.id);
      const recs = Object.values(st.mods);
      const external = detectExternalMods(pc, st, index);
      detectedCount = external.groups.length;
      mods = recs.length + detectedCount;
      enabled = recs.filter((r) => r.enabled).length + external.groups.filter((g) => g.enabled).length;
    }
    ports.push({
      portId: port.id,
      name: port.name,
      catalogId: port.catalogId || port.id,
      icon: port.icon || '',
      monogram: port.monogram || '',
      colors: port.colors || [],
      installed: pc.installed,
      modsDir: pc.modsDir || '',
      buildId: pc.buildId || null,
      buildName: pc.buildName || '',
      generic: Boolean(pc.generic),
      nativeLoader: Boolean(pc.nativeLoader),
      modsCount: mods,
      enabledCount: enabled,
      detectedCount,
      warning: pc.installed ? (pc.generic ? 'Port sin carpeta de mods oficial' : '') : '',
    });
  }
  return ports;
}

function selectedPortState(cfg, indexData, ctx, portId) {
  const index = indexData && indexData.index ? indexData.index : null;
  const port = cfg.ports.find((p) => p.id === portId) || null;
  if (!port) return null;
  const pc = resolvePortContext(port, index, ctx);
  if (!pc.installed) return { portId: port.id, name: port.name, installed: false, error: pc.error || 'Port no instalado.' };
  const state = loadState(ctx, port.id);
  const installed = Object.values(state.mods).map((rec) => {
    const entry = index ? index.mods.find((m) => m.id === rec.id) : null;
    const latest = entry ? latestVersion(entry) : null;
    const totals = sumFiles(rec);
    return {
      key: rec.key, id: rec.id, source: rec.source, name: rec.name, author: rec.author || '',
      version: rec.version || '', kind: rec.kind || 'mod', enabled: Boolean(rec.enabled),
      requires: rec.requires || [], files: totals.files, bytes: totals.bytes,
      scan: rec.scan || null, installedAt: rec.installedAt || null, updatedAt: rec.updatedAt || null,
      latestVersion: latest ? latest.version : null,
      updateAvailable: Boolean(rec.source === 'community' && latest && compareVersions(latest.version, rec.version) > 0),
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const warnings = [];
  if (pc.generic) warnings.push('Este port no está en la biblioteca comunitaria: solo puedes añadir mods locales en su carpeta de mods.');
  if (pc.nativeLoader && pc.larpNoMods) warnings.push('Los mods nativos están desactivados en este port (LARP_NO_MODS=1). Actívalos en Opciones del port para que se carguen.');
  if (pc.nativeLoader && pc.extraModsDir) warnings.push(`LARP_MODS_DIR está configurado (${pc.extraModsDir}): los mods de esa carpeta extra se cargan antes que los de aquí.`);
  const external = detectExternalMods(pc, state, index);
  // Mods de otra instalación oficial (p. ej. C:\VODKA\mods) que no están en este port.
  let otherInstall = null;
  if ((port.catalogId === 'vodka' || port.id === 'vodka') && ctx.appData) {
    try {
      const lc = readJsonFile(path.join(ctx.appData, 'app.skuza.vodka', 'launcher-config.json'), null);
      const officialExe = lc && lc.paths && lc.paths.larpExe ? String(lc.paths.larpExe) : '';
      if (officialExe) {
        const officialMods = path.join(path.dirname(officialExe), 'mods');
        if (fs.existsSync(officialMods) && lowerPath(officialMods) !== lowerPath(pc.modsDir)) {
          const names = fs.readdirSync(officialMods, { withFileTypes: true })
            .filter((e) => e.isFile() && /\.(dll|asi)(\.off|\.disabled)?$/i.test(e.name))
            .map((e) => e.name.replace(/\.(off|disabled)$/i, ''));
          if (names.length) otherInstall = { dir: officialMods, mods: [...new Set(names)].sort() };
        }
      }
    } catch { /* ignorar */ }
  }
  return {
    portId: port.id, name: port.name, installed: true, exeDir: pc.exeDir, root: pc.root,
    modsDir: pc.modsDir, buildId: pc.buildId, buildName: pc.buildName, generic: pc.generic,
    nativeLoader: pc.nativeLoader, larpNoMods: pc.larpNoMods, warnings,
    installed, detected: external.groups, otherInstall,
  };
}

function overview({ cfg, ctx, indexData, portId }) {
  const index = indexData && indexData.index ? indexData.index : null;
  const ports = portList(cfg, indexData, ctx);
  const installedPorts = ports.filter((p) => p.installed);
  const requested = portId && installedPorts.some((p) => p.portId === portId) ? portId : null;
  const active = installedPorts.some((p) => p.portId === cfg.activePortId) ? cfg.activePortId : null;
  const selectedPortId = requested || active || (installedPorts[0] ? installedPorts[0].portId : null);
  return {
    ports,
    selectedPortId,
    selected: selectedPortId ? selectedPortState(cfg, indexData, ctx, selectedPortId) : null,
    index: {
      available: Boolean(index),
      fetchedAt: indexData ? indexData.fetchedAt : null,
      generated: index ? index.generated || null : null,
      stale: indexData ? Boolean(indexData.stale) : false,
      error: indexData ? indexData.error || '' : '',
      count: index ? index.mods.length : 0,
    },
    scan: scanStatus(),
  };
}

function library({ cfg, ctx, indexData, portId }) {
  const index = indexData && indexData.index ? indexData.index : null;
  if (!index) return { ok: false, mods: [], total: 0, error: (indexData && indexData.error) || 'La biblioteca comunitaria no está disponible.' };
  const port = cfg.ports.find((p) => p.id === portId) || null;
  const portCtx = port ? resolvePortContext(port, index, ctx) : { installed: false };
  const state = port && portCtx.installed ? loadState(ctx, port.id) : { mods: {} };
  const build = portCtx.installed ? portCtx.build : null;
  const external = port && portCtx.installed ? detectExternalMods(portCtx, state, index) : { matchedByLibrary: new Map() };
  // `builds` y el índice de mods se calculan una sola vez para toda la biblioteca.
  const builds = buildsOf(index);
  const modIndex = new Map(index.mods.map((m) => [m.id, m]));
  const mods = index.mods.map((entry) => compactMod(evaluateMod(entry, {
    indexData, portCtx: { build }, state, externalByLibrary: external.matchedByLibrary, builds, modIndex,
  })));
  const rank = { works: 0, likely: 1, untested: 2, made_for: 3, impossible: 4, broken: 5, unsupported_port: 6 };
  mods.sort((a, b) => {
    const ra = a.installable ? (rank[a.fit.fit] ?? 9) : 8;
    const rb = b.installable ? (rank[b.fit.fit] ?? 9) : 8;
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name, 'es');
  });
  return {
    ok: true, portId: port ? port.id : null, total: mods.length, mods,
    build: build ? { id: build.id, name: build.name } : null,
    fetchedAt: indexData.fetchedAt || null, stale: Boolean(indexData.stale), error: indexData.error || '',
  };
}

function detail({ cfg, ctx, indexData, portId, id }) {
  const index = indexData && indexData.index ? indexData.index : null;
  if (!index) throw new Error((indexData && indexData.error) || 'La biblioteca comunitaria no está disponible.');
  const entry = index.mods.find((m) => m.id === id);
  if (!entry) throw new Error('Ese mod no está en la biblioteca comunitaria.');
  const port = cfg.ports.find((p) => p.id === portId) || null;
  const portCtx = port ? resolvePortContext(port, index, ctx) : { installed: false };
  const state = port && portCtx.installed ? loadState(ctx, port.id) : { mods: {} };
  const external = port && portCtx.installed ? detectExternalMods(portCtx, state, index) : { matchedByLibrary: new Map() };
  const evaluation = evaluateMod(entry, { indexData, portCtx: { build: portCtx.installed ? portCtx.build : null }, state, externalByLibrary: external.matchedByLibrary });
  const { entry: e, version, fit, requires, blockedReason, installable, installed, updateAvailable } = evaluation;
  const asset = version && version.asset ? version.asset : {};
  return {
    ...compactMod(evaluation),
    license: e.license || '',
    description: pickText(e.description),
    howToUse: pickText(e.how_to_use),
    changelog: version ? pickText(version.changelog) : '',
    versionInfo: version ? { version: version.version, released: version.released || '', size: Number(asset.size) || 0, sha256: asset.sha256 || '' } : null,
    requires,
    installable, blockedReason: blockedReason || '',
    installed: installed ? { key: installed.key || '', version: installed.version || '', enabled: Boolean(installed.enabled), detected: Boolean(installed.detected) } : null,
    updateAvailable,
    security: {
      catalog: 'Catálogo comunitario curado y firmado (Ed25519)',
      hash: 'SHA-256 y tamaño verificados al descargar',
      defender: 'Se analiza con Windows Defender antes de instalar',
      noExecutables: installable ? 'Solo archivos de datos/plugins; nunca se ejecutan instaladores ni .exe' : 'No se puede instalar desde Paddock por seguridad',
    },
    fit,
  };
}

async function translateTexts({ ctx, texts, request }) {
  const translate = require('./translate');
  const out = {};
  const file = path.join(cacheDir(ctx), 'translations.json');
  const cache = readJsonFile(file, {}) || {};
  let dirty = false;
  // Agrupa todos los textos sin caché por idioma de origen para traducirlos en
  // lote (varias entradas por petición) en vez de una petición por texto.
  const groups = new Map();
  for (const [key, raw] of Object.entries(texts || {})) {
    const text = String(raw == null ? '' : raw).trim();
    if (!text) { out[key] = ''; continue; }
    if (text.length > 20000) { out[key] = text; continue; }
    const hash = crypto.createHash('sha256').update(text).digest('hex');
    if (typeof cache[hash] === 'string') { out[key] = cache[hash]; continue; }
    const from = translate.detectSourceLang(text);
    if (from === 'es' || translate.isProbablySpanish(text)) { out[key] = text; continue; }
    const { text: protectedText, tokens } = translate.protectInline(text);
    if (!/[A-Za-zÀ-ÿ]/.test(protectedText.replace(/\[\[\s*[CLTUV]\d+\s*\]\]/g, ' '))) { out[key] = text; continue; }
    let group = groups.get(from);
    if (!group) {
      group = { runs: [], entries: [] };
      groups.set(from, group);
    }
    const runIndex = group.runs.length;
    group.runs.push({ text: protectedText, tokens, original: text });
    group.entries.push({ key, text, hash, runIndex });
  }
  for (const [from, group] of groups) {
    try {
      const translated = await translate.translateRuns(group.runs, {
        from,
        to: 'es',
        request: request || translate.httpTranslateRequest,
      });
      for (const item of group.entries) {
        const value = typeof translated[item.runIndex] === 'string' && translated[item.runIndex].trim()
          ? translated[item.runIndex].trim()
          : item.text;
        // Solo se cachea una traducción real (no originales devueltos por error
        // ni textos que ya estaban en español).
        if (value !== item.text) {
          cache[item.hash] = value;
          dirty = true;
        }
        out[item.key] = value;
      }
    } catch {
      for (const item of group.entries) out[item.key] = item.text;
    }
  }
  if (dirty) {
    const keys = Object.keys(cache);
    if (keys.length > 1500) for (const k of keys.slice(0, keys.length - 1500)) delete cache[k];
    try { writeFileAtomic(file, JSON.stringify(cache)); } catch { /* ignorar */ }
  }
  return out;
}

module.exports = {
  OFFICIAL_INDEX_URL,
  OFFICIAL_PUBLIC_KEY,
  DEFAULT_BUILDS,
  PORT_BUILD_MAP,
  BLOCKED_EXT,
  verifyIndexSignature,
  ensureIndex,
  readIndexCache,
  resolvePortContext,
  planVersionPlacements,
  validateArchiveEntries,
  inspectZip,
  extractZip,
  runDefender,
  findDefender,
  scanStatus,
  staticScanFile,
  validatePeFile,
  compareVersions,
  latestVersion,
  versionSupport,
  fitVersion,
  loadState,
  saveState,
  forgetPort,
  overview,
  library,
  detail,
  installCommunityMod,
  installLocalMod,
  setModEnabled,
  uninstallMod,
  detectExternalMods,
  buildModSignatures,
  setExternalEnabled,
  adoptExternalMod,
  // utilidades para pruebas
  isSafeRelPath,
  globToRegExp,
  globBase,
  parseTokenPath,
  tokenString,
  resolveTokenPath,
  applyPreparedItems,
  translateTexts,
};
