'use strict';

/**
 * Comprobación de versiones nuevas de los ports instalados.
 *
 * - Los ports con descarga oficial (VODKA, Leila) se pueden actualizar desde
 *   Paddock: se consulta su último release de GitHub, se compara con la versión
 *   instalada y se muestran las notas de la versión.
 * - Los demás ports con repositorio de GitHub se consultan solo a título
 *   informativo (no hay descarga oficial que Paddock pueda verificar).
 * - El resultado se cachea en `updates-cache.json` (con el ETag de GitHub para
 *   que las consultas condicionales no gasten cuota de la API).
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readJsonFile, writeJsonAtomic, nowIso } = require('./util');
const translate = require('./translate');

const CACHE_FILE = 'updates-cache.json';
const CACHE_VERSION = 1;
const MAX_NOTES = 24000;

function cleanTag(value) {
  return String(value == null ? '' : value).trim()
    .replace(/^refs\/tags\//i, '')
    .replace(/^v(?=\d)/i, '');
}

/** ¿El texto contiene algún número de versión? (evita comparar tags como «nightly»). */
function hasVersionNumber(value) {
  return /\d+\.\d+/.test(cleanTag(value));
}

function versionParts(tag) {
  const raw = cleanTag(tag);
  const match = raw.match(/(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?/);
  if (!match) return { nums: [0, 0, 0], pre: '' };
  const nums = match[1].split('.').map((part) => Number(part) || 0);
  while (nums.length < 3) nums.push(0);
  return { nums, pre: match[2] || '' };
}

/** Compara dos versiones tipo `v1.2.3` o `1.2.3-rc.1`. Devuelve -1, 0 o 1. */
function compareVersions(a, b) {
  const ca = cleanTag(a);
  const cb = cleanTag(b);
  if (!ca && !cb) return 0;
  if (!ca) return -1;
  if (!cb) return 1;
  const pa = versionParts(ca);
  const pb = versionParts(cb);
  const len = Math.max(pa.nums.length, pb.nums.length, 3);
  for (let i = 0; i < len; i += 1) {
    const diff = (pa.nums[i] || 0) - (pb.nums[i] || 0);
    if (diff) return diff > 0 ? 1 : -1;
  }
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1; // una versión estable es más nueva que una preliminar
  if (!pb.pre) return -1;
  const p = pa.pre.localeCompare(pb.pre, 'en', { numeric: true });
  return p === 0 ? 0 : (p > 0 ? 1 : -1);
}

const localVersionCache = new Map();

function readHead(file, bytes = 16 * 1024) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(bytes);
    const read = fs.readSync(fd, buf, 0, bytes, 0);
    return buf.subarray(0, read).toString('utf8').replace(/^\uFEFF/, '');
  } catch {
    return '';
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignorar */ }
    }
  }
}

/**
 * Intenta leer la versión instalada de la propia carpeta del port.
 * VODKA y LarpCity incluyen CHANGELOG.md con `## 0.7.6` como primera versión.
 * Solo se lee el principio del archivo y se cachea por fecha/tamaño.
 */
function readLocalVersion(folder) {
  if (!folder) return null;
  let entries;
  try {
    entries = fs.readdirSync(folder);
  } catch {
    return null;
  }
  const byLower = new Map(entries.map((name) => [name.toLowerCase(), name]));
  for (const candidate of ['changelog.md', 'changelog', 'version', 'version.txt']) {
    const name = byLower.get(candidate);
    if (!name) continue;
    try {
      const file = path.join(folder, name);
      const stat = fs.statSync(file);
      if (!stat.isFile()) continue;
      const cacheKey = file.toLowerCase();
      const cached = localVersionCache.get(cacheKey);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
        if (cached.version) return cached.version;
        continue;
      }
      const text = readHead(file);
      let m = text.match(/^\s*##\s+\[?v?(\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?)\]?(?=\s|$)/m);
      if (!m && candidate.startsWith('version')) {
        m = text.match(/^\s*v?(\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?)\s*$/m);
      }
      const version = m ? cleanTag(m[1]) : null;
      localVersionCache.set(cacheKey, { mtimeMs: stat.mtimeMs, size: stat.size, version });
      if (version) return version;
    } catch {
      /* probamos con el siguiente */
    }
  }
  return null;
}

/** Versión instalada detectada (carpeta del port) o registrada al instalar. */
function detectVersion(port, { local = true } = {}) {
  if (!port) return { version: null, source: null };
  // La versión registrada al instalar/actualizar con Paddock tiene prioridad:
  // el CHANGELOG.md local puede ir por detrás (o por delante) del tag real y
  // provocar actualizaciones fantasma o nunca detectadas.
  const stored = cleanTag(port.installedVersion || '');
  if (stored) return { version: stored, source: 'registro' };
  if (!local) return { version: null, source: null };
  const localVersion = readLocalVersion(port.folder);
  if (localVersion) return { version: localVersion, source: 'local' };
  return { version: null, source: null };
}

/** Extrae `owner/repo` de una entrada del catálogo (descarga, build o web). */
function githubSlug(entry) {
  if (!entry) return null;
  const candidates = [
    entry.download && entry.download.repo,
    entry.build && entry.build.gitUrl,
    entry.repo,
  ];
  for (const candidate of candidates) {
    const text = String(candidate || '').trim();
    if (!text) continue;
    let m = text.match(/^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/);
    if (m) return `${m[1]}/${m[2].replace(/\.git$/i, '')}`;
    m = text.match(/github\.com[/:]([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/i);
    if (m) return `${m[1]}/${m[2]}`;
  }
  return null;
}

/** ¿Paddock puede descargar e instalar por sí mismo la última versión? */
function canAutoUpdate(entry) {
  const download = entry && entry.download;
  if (!download || !download.repo || !(download.asset || download.assetPattern)) return false;
  return !download.kind || ['github-zip', 'github-file'].includes(download.kind);
}

function friendlyError(error) {
  const msg = String(error && error.message ? error.message : (error || ''));
  if (/HTTP 403|rate limit|API rate/i.test(msg)) return 'GitHub ha limitado las consultas por ahora; inténtalo de nuevo en unos minutos.';
  if (/HTTP 451/.test(msg)) return 'El repositorio no está disponible en GitHub (bloqueado, por ejemplo por DMCA).';
  if (/HTTP 404/.test(msg)) return 'No se encontró el repositorio en GitHub.';
  if (/HTTP 5\d\d/.test(msg)) return 'GitHub no responde correctamente ahora mismo.';
  if (/HTTP 401/.test(msg)) return 'GitHub rechazó la consulta.';
  if (/tiempo de espera|timeout|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|socket hang up|network/i.test(msg)) return 'Sin conexión con GitHub.';
  return msg || 'No se pudo consultar GitHub.';
}

function defaultCache() {
  return { version: CACHE_VERSION, checkedAt: null, entries: {} };
}

function cachePath(dataDir) {
  return path.join(dataDir, CACHE_FILE);
}

function loadCache(dataDir) {
  const doc = readJsonFile(cachePath(dataDir), null);
  if (!doc || typeof doc !== 'object' || !doc.entries || typeof doc.entries !== 'object') return defaultCache();
  const entries = {};
  for (const [portId, entry] of Object.entries(doc.entries)) {
    if (!portId || portId === '__proto__' || portId === 'constructor' || portId === 'prototype') continue;
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) entries[portId] = entry;
  }
  return {
    version: CACHE_VERSION,
    checkedAt: doc.checkedAt || null,
    entries,
  };
}

function saveCache(dataDir, cache) {
  const out = {
    version: CACHE_VERSION,
    checkedAt: (cache && cache.checkedAt) || null,
    entries: (cache && cache.entries) || {},
  };
  try {
    writeJsonAtomic(cachePath(dataDir), out);
  } catch {
    /* la caché es best-effort: no debe romper la app */
  }
  return out;
}

/**
 * Consulta la última versión de un port y la compara con la instalada.
 * `fetchRelease(repo, { etag })` y `fetchTag(repo)` se inyectan para poder
 * probar el módulo sin red.
 */
async function checkPort({ port, entry, cached = null, fetchRelease, fetchTag }) {
  const checkedAt = nowIso();
  const repo = githubSlug(entry);
  const auto = canAutoUpdate(entry);
  const det = detectVersion(port);
  const result = {
    portId: port.id,
    repo: repo || '',
    checkedAt,
    ok: false,
    error: '',
    currentVersion: det.version || null,
    currentSource: det.source || null,
    latestVersion: '',
    latestTag: '',
    latestName: '',
    notes: '',
    htmlUrl: '',
    publishedAt: null,
    source: '',
    etag: '',
    canAutoUpdate: auto,
    updateAvailable: false,
    translations: cached && cached.translations && typeof cached.translations === 'object' ? cached.translations : {},
  };
  if (!repo) {
    result.error = 'Este port no tiene un repositorio de GitHub que se pueda consultar.';
    return result;
  }

  const keepCached = () => {
    if (!cached || !cached.latestVersion) return;
    result.latestVersion = cleanTag(cached.latestVersion);
    result.latestTag = String(cached.latestTag || cached.latestVersion || '');
    result.latestName = String(cached.latestName || '');
    result.notes = String(cached.notes || '');
    result.htmlUrl = String(cached.htmlUrl || '');
    result.publishedAt = cached.publishedAt || null;
    result.source = cached.source || 'release';
    result.etag = String(cached.etag || '');
  };

  let release = null;
  let lastError = null;
  try {
    if (typeof fetchRelease !== 'function') throw new Error('No se puede consultar GitHub.');
    const relOpts = { etag: cached && cached.etag ? cached.etag : '' };
    if (entry && entry.download && entry.download.prerelease) relOpts.prerelease = true;
    let rel = await fetchRelease(repo, relOpts);
    if (rel && rel.notModified) {
      if (cached && cached.latestVersion) {
        rel = {
          tag: cached.latestTag || `v${cleanTag(cached.latestVersion)}`,
          name: cached.latestName || '',
          htmlUrl: cached.htmlUrl || '',
          publishedAt: cached.publishedAt || null,
          notes: cached.notes || '',
          source: cached.source || 'release',
          etag: cached.etag || rel.etag || '',
        };
      } else {
        rel = await fetchRelease(repo, { ...relOpts });
      }
    }
    if (!rel || !rel.tag) throw new Error('GitHub no devolvió ninguna versión publicada.');
    release = rel;
  } catch (err) {
    lastError = err;
    // Repositorios sin "releases" pero con etiquetas: usamos la última etiqueta.
    if (typeof fetchTag === 'function' && /HTTP 404/.test(String(err && err.message))) {
      try {
        const tag = await fetchTag(repo);
        if (tag && tag.tag) {
          release = {
            tag: tag.tag,
            name: '',
            htmlUrl: tag.htmlUrl || `https://github.com/${repo}/tags`,
            publishedAt: null,
            notes: '',
            source: 'tag',
            etag: '',
          };
          lastError = null;
        } else {
          lastError = new Error('El repositorio no tiene releases ni etiquetas publicadas.');
        }
      } catch (errTag) {
        lastError = errTag;
      }
    }
  }

  if (!release) {
    keepCached();
    result.error = friendlyError(lastError);
    result.updateAvailable = Boolean(result.latestVersion && result.currentVersion
      && hasVersionNumber(result.latestTag || result.latestVersion) && hasVersionNumber(result.currentVersion)
      && compareVersions(result.latestTag || result.latestVersion, result.currentVersion) > 0);
    return result;
  }

  result.ok = true;
  result.latestTag = String(release.tag || '');
  result.latestVersion = cleanTag(result.latestTag);
  result.latestName = String(release.name || '');
  result.notes = String(release.notes || '').slice(0, MAX_NOTES);
  result.htmlUrl = String(release.htmlUrl || `https://github.com/${repo}/releases`);
  result.publishedAt = release.publishedAt || null;
  result.source = release.source || 'release';
  result.etag = String(release.etag || (cached && cached.etag) || '');
  result.updateAvailable = Boolean(
    result.latestVersion
    && result.currentVersion
    && hasVersionNumber(result.latestTag || result.latestVersion) && hasVersionNumber(result.currentVersion)
    && compareVersions(result.latestTag || result.latestVersion, result.currentVersion) > 0
  );
  return result;
}

/** Comprueba todos los targets y actualiza la caché (sin escribir a disco). */
async function checkAll({ targets = [], cache, fetchRelease, fetchTag }) {
  const activeCache = cache || defaultCache();
  if (!activeCache.entries || typeof activeCache.entries !== 'object') activeCache.entries = {};
  const checkedAt = nowIso();
  // Como máximo 4 consultas a la vez (evita el límite secundario de GitHub si
  // hay muchos ports instalados).
  const results = new Array(targets.length).fill(null);
  let next = 0;
  const worker = async () => {
    while (next < targets.length) {
      const idx = next;
      next += 1;
      const target = targets[idx];
      const id = target && target.port && target.port.id;
      if (!id) continue;
      const cached = activeCache.entries[id] || null;
      const before = JSON.stringify(cached);
      const result = await checkPort({
        port: target.port,
        entry: target.entry || null,
        cached,
        fetchRelease,
        fetchTag,
      });
      // Si la entrada cambió mientras se consultaba (instalación, traducción o
      // desinstalación), no se pisa con el resultado antiguo.
      if (JSON.stringify(activeCache.entries[id] || null) === before) {
        activeCache.entries[id] = result;
      }
      results[idx] = result;
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, targets.length) }, () => worker()));
  activeCache.checkedAt = checkedAt;
  return results.filter(Boolean);
}

/**
 * Marca en la caché que un port se acaba de instalar/actualizar a `version`.
 * Guarda también los datos del release recién instalado (nombre, notas, fecha,
 * enlace) para que las novedades estén disponibles sin otra consulta.
 */
function markInstalled(cache, portId, version, releaseInfo = {}) {
  const activeCache = cache || defaultCache();
  if (!activeCache.entries || typeof activeCache.entries !== 'object') activeCache.entries = {};
  const prev = activeCache.entries[portId] || {};
  const v = cleanTag(version);
  const info = releaseInfo && typeof releaseInfo === 'object' ? releaseInfo : {};
  const prevNotes = String(prev.notes || '');
  const hasInfo = (key) => Object.prototype.hasOwnProperty.call(info, key);
  const notes = hasInfo('notes') ? String(info.notes || '') : prevNotes;
  const nextNotes = notes ? notes.slice(0, MAX_NOTES) : '';
  const next = {
    ...prev,
    portId,
    checkedAt: nowIso(),
    ok: true,
    error: '',
    currentVersion: v || prev.currentVersion || null,
    currentSource: 'registro',
    updateAvailable: false,
    latestTag: String(info.tag || (v ? `v${v}` : '') || prev.latestTag || ''),
    latestVersion: cleanTag(info.tag || v || prev.latestVersion || ''),
    latestName: String(hasInfo('name') ? (info.name || '') : (prev.latestName || '')),
    htmlUrl: String(hasInfo('htmlUrl') ? (info.htmlUrl || '') : (prev.htmlUrl || '')),
    publishedAt: hasInfo('publishedAt') ? (info.publishedAt || null) : (prev.publishedAt || null),
    notes: nextNotes,
    // Las traducciones solo se conservan si las notas no han cambiado.
    translations: nextNotes === prevNotes && prev.translations && typeof prev.translations === 'object' ? prev.translations : {},
    source: 'release',
  };
  if (v && hasVersionNumber(v) && next.latestVersion && hasVersionNumber(next.latestVersion)) {
    const latest = next.latestTag || next.latestVersion || '';
    next.updateAvailable = compareVersions(latest, v) > 0;
  }
  activeCache.entries[portId] = next;
  return next;
}

/**
 * Datos públicos de actualización de un port (sin las notas, que se piden
 * aparte al abrir el modal para no engordar `app:getState`).
 */
function publicUpdate(port, entry, cached = null, { installed = true, skipDisk = false } = {}) {
  const repo = githubSlug(entry);
  const auto = canAutoUpdate(entry);
  const base = {
    repo: repo || '',
    canAutoUpdate: auto,
    currentVersion: null,
    currentSource: null,
    versionKnown: false,
    checked: false,
    ok: false,
    updateAvailable: false,
    latestVersion: '',
    latestTag: '',
    latestName: '',
    htmlUrl: '',
    publishedAt: null,
    source: '',
    checkedAt: null,
    error: '',
    notesAvailable: false,
  };
  if (!installed || !port) return base;
  const det = detectVersion(port, { local: !skipDisk });
  const out = {
    ...base,
    currentVersion: det.version || null,
    currentSource: det.source || null,
    versionKnown: Boolean(det.version),
  };
  if (!cached || typeof cached !== 'object') return out;
  out.checked = true;
  out.checkedAt = cached.checkedAt || null;
  out.ok = Boolean(cached.ok);
  out.error = cached.error ? String(cached.error) : '';
  out.latestTag = String(cached.latestTag || '');
  out.latestVersion = cleanTag(cached.latestVersion || cached.latestTag || '');
  out.latestName = String(cached.latestName || '');
  out.htmlUrl = String(cached.htmlUrl || '');
  out.publishedAt = cached.publishedAt || null;
  out.source = cached.source || '';
  out.notesAvailable = Boolean(cached.notes);
  if (cached.repo) out.repo = String(cached.repo);
  // Si ya se conocía una versión más nueva, se sigue marcando aunque la última
  // comprobación haya fallado (p. ej. sin conexión): el aviso guardado es útil.
  out.updateAvailable = Boolean(
    out.latestVersion
    && out.currentVersion
    && hasVersionNumber(out.latestTag || out.latestVersion) && hasVersionNumber(out.currentVersion)
    && compareVersions(out.latestTag || out.latestVersion, out.currentVersion) > 0
  );
  return out;
}

/** Huella de las notas para saber si una traducción guardada sigue siendo válida. */
function hashNotes(text) {
  return crypto.createHash('sha1').update(String(text || ''), 'utf8').digest('hex');
}

/** Entrada completa (con notas y traducción cacheada si existe) para el modal de novedades. */
function releaseDetails(port, entry, cached, { lang = 'es' } = {}) {
  if (!cached || typeof cached !== 'object') return null;
  const meta = publicUpdate(port, entry, cached, { installed: true });
  const notes = String(cached.notes || '');
  const hash = hashNotes(notes);
  const saved = cached.translations && cached.translations[lang];
  const valid = saved && typeof saved === 'object' && saved.hash === hash && saved.notes ? saved : null;
  return {
    ...meta,
    notes,
    notesHash: hash,
    translatedNotes: valid ? String(valid.notes) : '',
    translation: valid ? { lang, at: valid.at || null, provider: valid.provider || '' } : null,
    source: cached.source || 'release',
    publishedAt: cached.publishedAt || null,
  };
}

/**
 * Devuelve las notas traducidas al idioma pedido, usando la caché si sigue
 * siendo válida o traduciéndolas ahora mismo. Lanza un Error con mensaje claro
 * si el traductor falla.
 */
async function ensureTranslation(cache, portId, lang = 'es', { translator = translate.translateMarkdown, from } = {}) {
  const activeCache = cache || defaultCache();
  const entry = activeCache.entries && activeCache.entries[portId];
  if (!entry || !entry.notes || !String(entry.notes).trim()) {
    return { notes: '', translated: false, skipped: true, cached: false, notesHash: '' };
  }
  const notes = String(entry.notes);
  const hash = hashNotes(notes);
  const saved = entry.translations && entry.translations[lang];
  if (saved && typeof saved === 'object' && saved.hash === hash && saved.notes) {
    return { notes: String(saved.notes), translated: true, skipped: false, cached: true, notesHash: hash, provider: saved.provider || '' };
  }
  const res = await translator(notes, { ...(from ? { from } : {}), to: lang });
  if (!res || !res.translated || res.skipped || !res.notes) {
    return { notes, translated: false, skipped: true, cached: false, notesHash: hash };
  }
  // La caché puede haber sido recargada/reemplazada durante la traducción:
  // se relee la entrada fresca y se comprueba que las notas siguen siendo las mismas.
  const fresh = activeCache.entries && activeCache.entries[portId];
  if (!fresh || String(fresh.notes || '') !== notes) {
    throw new Error('Las notas de la versión cambiaron mientras se traducían. Inténtalo de nuevo.');
  }
  const translations = { ...(fresh.translations && typeof fresh.translations === 'object' ? fresh.translations : {}) };
  const provider = res.provider || 'google';
  translations[lang] = { hash, notes: String(res.notes), at: nowIso(), provider };
  fresh.translations = translations;
  return { notes: String(res.notes), translated: true, skipped: false, cached: false, notesHash: hash, provider };
}

module.exports = {
  CACHE_FILE,
  CACHE_VERSION,
  MAX_NOTES,
  cleanTag,
  versionParts,
  compareVersions,
  hashNotes,
  readLocalVersion,
  detectVersion,
  githubSlug,
  canAutoUpdate,
  friendlyError,
  defaultCache,
  cachePath,
  loadCache,
  saveCache,
  checkPort,
  checkAll,
  markInstalled,
  publicUpdate,
  releaseDetails,
  ensureTranslation,
};
