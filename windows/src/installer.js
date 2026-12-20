'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const security = require('./security');
const { readBodyLimited } = require('./util');

const MAX_JSON_BYTES = 16 * 1024 * 1024;
const MAX_TEXT_BYTES = 8 * 1024 * 1024;

const USER_AGENT = `Paddock-Launcher-Windows/${require('../package.json').version}`;
// La base de la API se puede cambiar con PADDOCK_GITHUB_API para pruebas locales.
function githubApiBase() {
  return String(process.env.PADDOCK_GITHUB_API || 'https://api.github.com').replace(/\/+$/, '');
}

function request(url, { headers = {}, redirects = 5, timeoutMs = 30000, allow = [] } = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(url);
    } catch (err) {
      reject(new Error(`URL inválida: ${url}`));
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      reject(new Error(`Protocolo no permitido: ${parsed.protocol}`));
      return;
    }
    const client = parsed.protocol === 'http:' ? http : https;
    const req = client.get(parsed, { headers: { 'User-Agent': USER_AGENT, Accept: '*/*', ...headers } }, (res) => {
      const status = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        res.resume();
        if (redirects <= 0) {
          reject(new Error('Demasiadas redirecciones'));
          return;
        }
        let next;
        try {
          next = new URL(res.headers.location, parsed);
        } catch {
          reject(new Error('El servidor devolvió una redirección no válida.'));
          return;
        }
        // No permitir bajar de HTTPS a HTTP (salvo el servidor local de pruebas).
        const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(next.hostname);
        if (parsed.protocol === 'https:' && next.protocol === 'http:' && !loopback) {
          reject(new Error('El servidor intentó redirigir a una conexión no segura (HTTP).'));
          return;
        }
        // No reenviar cabeceras sensibles a otro dominio.
        const nextHeaders = next.host === parsed.host ? headers : {};
        request(next.toString(), { headers: nextHeaders, redirects: redirects - 1, timeoutMs, allow }).then(resolve, reject);
        return;
      }
      if ((status < 200 || status >= 300) && !allow.includes(status)) {
        res.resume();
        reject(new Error(`HTTP ${status} al pedir ${parsed.host}${parsed.pathname}`));
        return;
      }
      resolve(res);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Tiempo de espera agotado')));
    req.on('error', reject);
  });
}

async function fetchJson(url) {
  const res = await request(url, { headers: { Accept: 'application/vnd.github+json' }, timeoutMs: 20000 });
  const body = await readBodyLimited(res, MAX_JSON_BYTES, { label: 'La respuesta de GitHub' });
  return JSON.parse(body.toString('utf8'));
}

async function fetchText(url) {
  const res = await request(url, { timeoutMs: 20000 });
  const body = await readBodyLimited(res, MAX_TEXT_BYTES, { label: 'La respuesta de GitHub' });
  return body.toString('utf8');
}

async function getLatestRelease(repo, { prerelease = false } = {}) {
  if (prerelease) {
    // Repositorios que solo publican versiones de desarrollo (pre-release):
    // /releases/latest devuelve 404, así que tomamos la primera de la lista.
    const list = await fetchJson(`${githubApiBase()}/repos/${repo}/releases?per_page=5`);
    const first = (Array.isArray(list) ? list : []).find((r) => r && !r.draft);
    if (!first) throw new Error('GitHub no devolvió ninguna versión publicada.');
    return releaseFromApi(first);
  }
  const doc = await fetchJson(`${githubApiBase()}/repos/${repo}/releases/latest`);
  return releaseFromApi(doc);
}

function releaseFromApi(doc) {
  const assets = Array.isArray(doc && doc.assets) ? doc.assets : [];
  return {
    tag: String((doc && doc.tag_name) || ''),
    name: String((doc && doc.name) || (doc && doc.tag_name) || ''),
    htmlUrl: String((doc && doc.html_url) || ''),
    publishedAt: (doc && doc.published_at) || null,
    notes: String((doc && doc.body) || ''),
    source: 'release',
    assets: assets.map((a) => ({
      name: String((a && a.name) || ''),
      size: Number((a && a.size) || 0),
      digest: a && a.digest ? String(a.digest) : '',
      url: String((a && a.browser_download_url) || ''),
    })),
  };
}

/**
 * Último release con soporte de ETag: si nada cambió desde la última consulta
 * GitHub responde 304 y no consume cuota de la API.
 */
async function fetchLatestRelease(repo, { etag = '', prerelease = false } = {}) {
  const headers = { Accept: 'application/vnd.github+json' };
  if (etag) headers['If-None-Match'] = etag;
  const url = prerelease
    ? `${githubApiBase()}/repos/${repo}/releases?per_page=1`
    : `${githubApiBase()}/repos/${repo}/releases/latest`;
  const res = await request(url, {
    headers,
    timeoutMs: 15000,
    allow: [304],
  });
  const nextEtag = res.headers && res.headers.etag ? String(res.headers.etag) : '';
  if (res.statusCode === 304) {
    res.resume();
    return { notModified: true, etag: nextEtag || etag };
  }
  const chunks = [];
  for await (const chunk of res) chunks.push(chunk);
  let doc;
  try {
    doc = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('GitHub devolvió una respuesta que no se pudo leer.');
  }
  if (Array.isArray(doc)) {
    doc = doc.find((r) => r && !r.draft) || null;
    if (!doc) throw new Error(`HTTP 404 al pedir ${repo}: no hay versiones publicadas.`);
  }
  return { ...releaseFromApi(doc), etag: nextEtag, notModified: false };
}

/** Última etiqueta del repositorio (para repos sin "releases" publicados). */
async function fetchLatestTag(repo) {
  const doc = await fetchJson(`${githubApiBase()}/repos/${repo}/tags?per_page=1`);
  const first = Array.isArray(doc) ? doc[0] : null;
  if (!first || !first.name) return null;
  return {
    tag: String(first.name),
    htmlUrl: `https://github.com/${repo}/releases`,
    source: 'tag',
  };
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function downloadFile(url, dest, onProgress) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  const res = await request(url, { timeoutMs: 30000 });
  const rawTotal = Number(res.headers['content-length'] || 0);
  const encoded = Boolean(res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity');
  const total = encoded ? 0 : rawTotal;
  const out = fs.createWriteStream(part);
  let received = 0;
  let lastEmit = 0;
  const emitProgress = (data) => {
    if (!onProgress) return;
    try { onProgress(data); } catch { /* la interfaz nunca debe romper la descarga */ }
  };
  try {
    await new Promise((resolve, reject) => {
      let settled = false;
      const fail = (err) => {
        if (settled) return;
        settled = true;
        try { out.destroy(); } catch { /* ignorar */ }
        try { res.destroy(); } catch { /* ignorar */ }
        reject(err);
      };
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      res.on('data', (chunk) => {
        received += chunk.length;
        const now = Date.now();
        if (now - lastEmit > 120 || (total && received === total)) {
          lastEmit = now;
          emitProgress({ received, total });
        }
      });
      res.on('aborted', () => fail(new Error('La descarga se interrumpió antes de terminar.')));
      res.on('error', fail);
      out.on('error', fail);
      out.on('finish', done);
      res.pipe(out);
    });
    if (total && received !== total) {
      throw new Error(`La descarga quedó incompleta (${received} de ${total} bytes).`);
    }
  } catch (err) {
    try { fs.rmSync(part, { force: true }); } catch { /* ignorar */ }
    throw err;
  }
  try {
    fs.renameSync(part, dest);
  } catch (err) {
    try { fs.rmSync(part, { force: true }); } catch { /* ignorar */ }
    throw err;
  }
  emitProgress({ received, total: total || received });
  return { bytes: received, total: total || received };
}

function parseSums(text, assetName) {
  for (const line of String(text).split(/\r?\n/)) {
    const match = line.trim().match(/^([0-9a-fA-F]{64})\s+\*?(.+)$/);
    if (match && match[2].trim() === assetName) return match[1].toLowerCase();
  }
  return '';
}

function compilePattern(pattern, label) {
  try {
    return new RegExp(String(pattern), 'i');
  } catch {
    throw new Error(`El patrón de ${label} no es válido.`);
  }
}

/**
 * Elige el archivo del release que corresponde a un port. Admite un nombre
 * fijo (`asset`/`sumsAsset`) o una expresión regular (`assetPattern`/
 * `sumsPattern`) para proyectos que incluyen la versión en el nombre.
 */
function pickAsset(release, download) {
  const assets = Array.isArray(release && release.assets) ? release.assets : [];
  if (download.asset) {
    return assets.find((a) => a.name.toLowerCase() === String(download.asset).toLowerCase()) || null;
  }
  if (download.assetPattern) {
    const re = compilePattern(download.assetPattern, 'archivo de descarga');
    const hits = assets.filter((a) => re.test(a.name));
    if (hits.length > 1) {
      // Preferimos el primero que no sea diagnóstico ni código fuente.
      const preferred = hits.find((a) => !/diagnostic|source|symbols?|\.pdb$/i.test(a.name));
      return preferred || hits[0];
    }
    return hits[0] || null;
  }
  return null;
}

function pickSumsAsset(release, download) {
  const assets = Array.isArray(release && release.assets) ? release.assets : [];
  if (download.sumsAsset) {
    return assets.find((a) => a.name.toLowerCase() === String(download.sumsAsset).toLowerCase()) || null;
  }
  if (download.sumsPattern) {
    const re = compilePattern(download.sumsPattern, 'archivo de sumas SHA-256');
    return assets.find((a) => re.test(a.name)) || null;
  }
  return null;
}

/**
 * Busca un SHA-256 publicado en las notas Markdown del release (p. ej. Leila).
 * Si se pasa `assetName`, primero busca el hash en el mismo bloque que nombra
 * ese archivo (evita coger el hash de otro asset del release).
 */
function parseNotesSha256(notes, assetName = '') {
  const text = String(notes || '');
  const nearby = (slice) => {
    const m = slice.match(/sha-?256[^0-9a-fA-F]{0,120}([0-9a-fA-F]{64})/i)
      || slice.match(/([0-9a-fA-F]{64})[^0-9a-fA-F]{0,80}sha-?256/i);
    return m ? m[1].toLowerCase() : '';
  };
  const segments = [];
  const name = String(assetName || '').trim();
  if (name) {
    // Se busca en la misma línea del asset (y la siguiente, por si el hash va
    // en una línea aparte) para no coger el hash de otro asset del release.
    const lines = text.split(/\r?\n/);
    const lowerName = name.toLowerCase();
    for (let i = 0; i < lines.length; i += 1) {
      if (!lines[i].toLowerCase().includes(lowerName)) continue;
      const hit = nearby(lines[i]) || nearby(lines[i + 1] || '');
      if (hit) return hit;
    }
  }
  const patterns = [
    /SHA-?256[^0-9a-fA-F]{0,160}([0-9a-fA-F]{64})/i,
    /([0-9a-fA-F]{64})[^0-9a-fA-F]{0,60}SHA-?256/i,
  ];
  for (const re of patterns) {
    const match = text.match(re);
    if (match) return match[1].toLowerCase();
  }
  return '';
}

function execFileAsync(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, timeout: 300000, ...options }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

/** Copia archivos que falten de una instalación anterior (runtimes) sin sobrescribir nada. */
function copyMissingFromSeed(seedFrom, destination, runtimes) {
  if (!seedFrom || !destination || !runtimes || typeof runtimes !== 'object') return 0;
  const srcRoot = path.resolve(seedFrom);
  const dstRoot = path.resolve(destination);
  if (srcRoot.toLowerCase() === dstRoot.toLowerCase()) return 0;
  let copied = 0;
  const copyFileIfMissing = (src, dst) => {
    try {
      if (!fs.existsSync(src) || fs.existsSync(dst)) return;
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      copied += 1;
    } catch {
      /* si falla, el script oficial lo descargará */
    }
  };
  const walk = (srcDir, dstDir, depth = 0) => {
    if (depth > 4) return;
    let entries;
    try {
      entries = fs.readdirSync(srcDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const src = path.join(srcDir, entry.name);
      const dst = path.join(dstDir, entry.name);
      if (entry.isDirectory()) walk(src, dst, depth + 1);
      else if (entry.isFile()) copyFileIfMissing(src, dst);
    }
  };
  for (const dir of Array.isArray(runtimes.dirs) ? runtimes.dirs : []) {
    if (!dir || /[\\/]/.test(dir) || dir === '..') continue;
    walk(path.join(srcRoot, dir), path.join(dstRoot, dir));
  }
  for (const file of Array.isArray(runtimes.files) ? runtimes.files : []) {
    if (!file || /[\\/]/.test(file) || file === '..') continue;
    copyFileIfMissing(path.join(srcRoot, file), path.join(dstRoot, file));
  }
  return copied;
}

/**
 * Ejecuta el script oficial de runtimes (p. ej. scripts/get-runtimes.ps1 de VODKA)
 * mostrando su salida línea a línea. Lanza un Error claro si falla.
 */
function runRuntimesScript(scriptPath, { destination, components = '', timeoutMs = 900000, onLine = null } = {}) {
  return new Promise((resolve, reject) => {
    const comps = Array.isArray(components) ? components.join(',') : String(components || '');
    const args = [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', scriptPath, '-Destination', destination,
    ];
    if (comps) args.push('-Components', comps);
    let child;
    try {
      child = spawn('powershell.exe', args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      reject(new Error(`No se pudo iniciar la instalación de componentes: ${err.message}`));
      return;
    }
    const outLines = [];
    const errLines = [];
    let pendingOut = '';
    let pendingErr = '';
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      // En Windows child.kill() no mata los procesos hijos del script (descargas,
      // Expand-Archive…): se termina el árbol completo con taskkill.
      if (child.pid) {
        try { execFile('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {}); } catch { /* ignorar */ }
      }
      try { child.kill(); } catch { /* ignorar */ }
      reject(new Error('La instalación de componentes tardó demasiado y se canceló. Comprueba tu conexión e inténtalo de nuevo.'));
    }, timeoutMs);
    const emit = (data, stream) => {
      const target = stream === 'err' ? errLines : outLines;
      let pending = (stream === 'err' ? pendingErr : pendingOut) + String(data || '');
      const parts = pending.split(/\r?\n/);
      pending = parts.pop() || '';
      if (stream === 'err') pendingErr = pending; else pendingOut = pending;
      for (const raw of parts) {
        const line = raw.trim();
        if (!line) continue;
        target.push(line);
        if (target.length > 60) target.shift();
        if (onLine) {
          try { onLine(line, stream); } catch { /* la salida nunca debe romper la instalación */ }
        }
      }
    };
    child.stdout.on('data', (chunk) => emit(chunk.toString('utf8'), 'out'));
    child.stderr.on('data', (chunk) => emit(chunk.toString('utf8'), 'err'));
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`No se pudo iniciar la instalación de componentes: ${err.message}`));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      for (const [pending, stream] of [[pendingOut, 'out'], [pendingErr, 'err']]) {
        const line = pending.trim();
        if (line) {
          (stream === 'err' ? errLines : outLines).push(line);
          if (onLine) {
            try { onLine(line, stream); } catch { /* ignorar */ }
          }
        }
      }
      if (code === 0) {
        resolve({ ok: true, lines: outLines });
        return;
      }
      const tail = [...errLines, ...outLines].filter(Boolean).slice(-3).join(' ').slice(0, 320);
      const detail = code == null ? 'proceso interrumpido' : `código ${code}`;
      reject(new Error(`No se pudieron instalar los componentes necesarios${tail ? `: ${tail}` : ` (${detail})`}`));
    });
  });
}

function findFileRecursive(folder, name, depth = 2) {
  const target = name.toLowerCase();
  let entries;
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return null;
  }
  for (const entry of entries) {
    if (entry.isFile() && entry.name.toLowerCase() === target) return path.join(folder, entry.name);
  }
  if (depth <= 0) return null;
  for (const entry of entries) {
    if (entry.isDirectory() && !entry.name.startsWith('.')) {
      const hit = findFileRecursive(path.join(folder, entry.name), name, depth - 1);
      if (hit) return hit;
    }
  }
  return null;
}

/**
 * Descarga e instala un port del catálogo en targetDir, verificando su SHA-256.
 * @param {object} port port con .download
 * @param {object} options { targetDir, downloadsDir, onProgress }
 * @returns {Promise<{folder, exe, version, sha256, asset, log}>}
 */
async function installCatalogPort(port, { targetDir, downloadsDir, onProgress, seedFrom = '', allowUnscanned = false, scanDefender = null, assertCanCommit = null } = {}) {
  const download = port.download;
  if (!download || !download.repo || !(download.asset || download.assetPattern)) {
    throw new Error(`${port.name} no tiene una descarga oficial configurada.`);
  }
  if (!['github-zip', 'github-file'].includes(download.kind)) {
    throw new Error(`Tipo de descarga no soportado: ${download.kind}`);
  }
  const emit = (phase, data = {}) => {
    if (onProgress) onProgress({ portId: port.id, phase, ...data });
  };
  emit('meta', { message: 'Consultando la última versión en GitHub…' });
  const release = await getLatestRelease(download.repo, { prerelease: Boolean(download.prerelease) });
  if (!release.tag) throw new Error('GitHub no devolvió ninguna versión publicada.');
  const asset = pickAsset(release, download);
  if (!asset) {
    throw new Error(`La última versión (${release.tag}) no incluye ${download.asset || 'el archivo esperado'}.`);
  }
  const assetName = String(asset.name || '');
  if (!assetName || assetName !== path.basename(assetName) || /[<>:"|?*\u0000-\u001f]/.test(assetName) || assetName === '.' || assetName === '..') {
    throw new Error(`Nombre de archivo no válido en la release: ${asset.name}`);
  }

  let expected = '';
  const sumsAsset = pickSumsAsset(release, download);
  if (sumsAsset) {
    emit('meta', { message: `Descargando ${sumsAsset.name}…` });
    const sums = await fetchText(sumsAsset.url);
    expected = parseSums(sums, asset.name);
  }
  if (!expected && asset.digest && asset.digest.startsWith('sha256:')) {
    expected = asset.digest.slice('sha256:'.length).trim().toLowerCase();
  }
  if (!expected) expected = parseNotesSha256(release.notes, asset.name);
  if (!expected) {
    throw new Error('No se pudo obtener un SHA-256 publicado para verificar la descarga. Instalación cancelada por seguridad.');
  }

  fs.mkdirSync(downloadsDir, { recursive: true });
  // Nombre temporal propio: el nombre remoto del asset solo se usa como
  // metadato (y para conservar una extensión segura), nunca como ruta.
  const safeExt = (() => {
    const ext = path.extname(assetName).toLowerCase();
    if (/^\.[a-z0-9]{1,8}$/.test(ext)) return ext;
    return download.kind === 'github-zip' ? '.zip' : '.bin';
  })();
  const tempFile = path.join(downloadsDir, `paddock-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${safeExt}`);
  emit('download', { message: `Descargando ${asset.name}…`, received: 0, total: asset.size, percent: 0 });
  await downloadFile(asset.url, tempFile, ({ received, total }) => {
    emit('download', {
      message: `Descargando ${asset.name}…`,
      received,
      total: total || asset.size,
      percent: total ? Math.round((received / total) * 100) : 0,
    });
  });

  emit('verify', { message: 'Comprobando SHA-256…' });
  const digest = await sha256File(tempFile);
  if (digest !== expected.toLowerCase()) {
    try { fs.unlinkSync(tempFile); } catch { /* ignorar */ }
    throw new Error(`El SHA-256 no coincide con el publicado (esperado ${expected.slice(0, 12)}…, obtenido ${digest.slice(0, 12)}…). Descarga descartada.`);
  }

  emit('inspect', { message: 'Comprobando la estructura del paquete…' });
  // Se extrae primero en una carpeta temporal, se valida su contenido y se
  // analiza con Windows Defender; solo entonces se copia al destino.
  const staging = path.join(path.dirname(targetDir), `.paddock-staging-${path.basename(targetDir)}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  fs.rmSync(staging, { recursive: true, force: true });
  fs.mkdirSync(staging, { recursive: true });
  let stagedFile = '';
  let installRoot = staging;
  let folderRel = '';
  let relExe = download.exeAfter || '';
  let scan = { status: 'unavailable', detail: 'No se analizó la descarga.' };
  let copiedToTarget = false;
  try {
    if (download.kind === 'github-zip') {
      const entries = await security.inspectZip(tempFile);
      // Las entradas normalizadas (sin `./`, etc.) son las que debe tener la
      // carpeta extraída; se pasan a extractZipSafe para su comprobación final.
      const files = security.validatePortZip(entries, { label: port.name });
      await security.extractZipSafe(tempFile, staging, files);
    } else {
      const filename = download.filename || path.basename(asset.name);
      if (!filename || filename !== path.basename(filename) || filename === '.' || filename === '..' || /[<>:"|?*\u0000-\u001f]/.test(filename)) {
        throw new Error(`Nombre de archivo no válido: ${filename}`);
      }
      fs.copyFileSync(tempFile, path.join(staging, filename));
    }
    if (download.exeAfter) {
      // exeAfter puede ser solo el nombre (vodka.exe) o una ruta relativa
      // (bin\larp.exe, bin\kestrel-next.exe). Primero probamos la ruta exacta y,
      // si el ZIP trae una carpeta raíz (larp-more-better-vX/…), buscamos por nombre.
      const parts = String(download.exeAfter).split(/[\\/]+/).filter(Boolean);
      if (parts.some((p) => p === '.' || p === '..')) {
        throw new Error(`Ruta de ejecutable no válida: ${download.exeAfter}`);
      }
      const direct = parts.length ? path.join(staging, ...parts) : '';
      let exeStaged = '';
      try { if (direct && fs.statSync(direct).isFile()) exeStaged = direct; } catch { /* buscamos por nombre */ }
      if (!exeStaged) {
        exeStaged = findFileRecursive(staging, parts[parts.length - 1] || download.exeAfter, 4) || '';
      }
      if (!exeStaged) {
        throw new Error(`Se descargó ${asset.name}, pero no se encontró ${download.exeAfter} dentro.`);
      }
      if (!security.validatePeFile(exeStaged)) {
        throw new Error(`${download.exeAfter} no parece un ejecutable Windows válido. Instalación cancelada por seguridad.`);
      }
      stagedFile = path.relative(staging, exeStaged);
    }
    // Zips con una única carpeta raíz (p. ej. Larp\bin\larp.exe): la carpeta
    // del port es esa subcarpeta y el ejecutable queda relativo a ella. Se
    // decide sobre `staging` (solo el paquete nuevo), nunca sobre el destino.
    if (download.kind === 'github-zip' && stagedFile) {
      const topEntries = fs.readdirSync(staging, { withFileTypes: true }).filter((e) => !e.name.startsWith('.'));
      if (topEntries.length === 1 && topEntries[0].isDirectory()) {
        const rootDir = path.join(staging, topEntries[0].name);
        const full = path.join(staging, stagedFile);
        const relToRoot = path.relative(rootDir, full);
        if (relToRoot && !relToRoot.startsWith('..') && !path.isAbsolute(relToRoot)) {
          installRoot = rootDir;
          folderRel = topEntries[0].name;
          relExe = relToRoot;
        }
      }
    }
    // Runtimes reutilizados de la instalación anterior: se copian ANTES del
    // filtro estático y del análisis de Defender para que pasen ambos controles.
    if (download.runtimes && download.runtimes.script && seedFrom && process.env.PADDOCK_NO_RUNTIME_SEED !== '1') {
      const seeded = copyMissingFromSeed(seedFrom, installRoot, download.runtimes);
      if (seeded > 0) {
        emit('runtimes', { message: `Reutilizando ${seeded} archivo${seeded === 1 ? '' : 's'} de componentes de la instalación anterior…` });
      }
    }
    // Filtro estático: tamaños, enlaces y cabeceras PE de .exe/.dll/.asi…
    emit('inspect', { message: 'Revisando ejecutables y bibliotecas…' });
    security.scanExtractedTree(staging);
    // Análisis antivirus con Windows Defender antes de tocar la carpeta destino.
    emit('scan', { message: 'Analizando con Windows Defender…' });
    const scanner = typeof scanDefender === 'function' ? scanDefender : security.runDefender;
    const scanRes = await scanner(staging);
    scan = {
      status: scanRes && scanRes.status ? String(scanRes.status) : 'unavailable',
      detail: (scanRes && scanRes.detail) || '',
    };
    if (scan.status === 'threat') {
      throw new Error(`Windows Defender ha detectado una amenaza en ${port.name}: ${scan.detail || 'amenaza detectada'}. Instalación cancelada.`);
    }
    if (scan.status !== 'clean' && !allowUnscanned) {
      const err = new Error(`Windows Defender no está disponible para analizar ${port.name}: ${scan.detail || 'no disponible'}. Instalación cancelada por seguridad.`);
      err.code = 'DEFENDER_UNAVAILABLE';
      throw err;
    }
    // Componentes que no vienen en el ZIP (VODKA: Direct3D 12 Agility SDK, DLSS,
    // FSR, Streamline, MFG-Unlocker, XeSS, SDL3): el propio paquete trae el
    // script oficial que los descarga y verifica con SHA-256 y firma Authenticode.
    // Se ejecuta en staging para que un fallo no deje el destino a medias.
    if (download.runtimes && download.runtimes.script) {
      const rt = download.runtimes;
      const scriptCandidates = [path.join(installRoot, rt.script), path.join(staging, rt.script)];
      const scriptFile = scriptCandidates.find((file) => { try { return fs.statSync(file).isFile(); } catch { return false; } });
      if (!scriptFile) {
        throw new Error(`El paquete de ${port.name} no incluye ${rt.script}, necesario para instalar sus componentes (Direct3D 12, DLSS…).`);
      }
      emit('runtimes', { message: `Instalando componentes de ${port.name} (Direct3D 12, DLSS, FSR, Streamline, SDL3…). Puede tardar unos minutos.` });
      await runRuntimesScript(scriptFile, {
        destination: installRoot,
        components: rt.components || '',
        timeoutMs: 900000,
        onLine: (line) => {
          const downloading = line.match(/^Downloading (.+)\.\.\.$/i);
          if (downloading) emit('runtimes', { message: `Descargando ${downloading[1]}…` });
          else if (/already verified/i.test(line)) emit('runtimes', { message: 'Comprobando componentes ya instalados…' });
          else if (/^Verified runtime files/i.test(line) || /^Verified /i.test(line)) emit('runtimes', { message: 'Componentes verificados.' });
        },
      });
    }
    // Última comprobación antes de tocar el destino (p. ej. que no se haya
    // lanzado el port mientras se descargaba).
    if (typeof assertCanCommit === 'function') await assertCanCommit();
    emit('extract', { message: 'Instalando archivos…' });
    // Sustitución atómica: se aparta la instalación anterior y se coloca la
    // nueva carpeta completa; si el renombrado falla se restaura la anterior.
    fs.mkdirSync(path.dirname(targetDir), { recursive: true });
    const oldDir = path.join(path.dirname(targetDir), `.paddock-old-${path.basename(targetDir)}-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    let movedOld = false;
    try {
      if (fs.existsSync(targetDir)) {
        fs.renameSync(targetDir, oldDir);
        movedOld = true;
      }
      fs.renameSync(staging, targetDir);
      copiedToTarget = true;
    } catch (err) {
      if (movedOld) {
        try { fs.renameSync(oldDir, targetDir); } catch { /* la copia anterior sigue en oldDir */ }
      }
      throw err;
    }
    if (movedOld) {
      try { fs.rmSync(oldDir, { recursive: true, force: true }); } catch { /* se limpia en la próxima instalación */ }
    }
  } finally {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch { /* ignorar */ }
    if (!copiedToTarget) {
      try { fs.unlinkSync(tempFile); } catch { /* ignorar */ }
    }
  }
  try { fs.unlinkSync(tempFile); } catch { /* la caché de descargas se puede borrar */ }
  const scanRecord = {
    defender: scan.status === 'clean' ? 'clean' : 'unavailable',
    detail: scan.detail || (scan.status === 'clean' ? 'Windows Defender no encontró amenazas.' : 'Windows Defender no disponible.'),
    engine: 'Windows Defender',
    at: new Date().toISOString(),
  };

  const folder = folderRel ? path.join(targetDir, folderRel) : targetDir;
  emit('done', { message: `${port.name} ${release.tag} instalado.`, percent: 100 });
  return {
    folder,
    exe: relExe,
    version: release.tag,
    sha256: digest,
    asset: asset.name,
    installedAt: new Date().toISOString(),
    releaseTag: release.tag,
    releaseName: release.name || '',
    releaseNotes: release.notes || '',
    releaseUrl: release.htmlUrl || '',
    publishedAt: release.publishedAt || null,
    scan: scanRecord,
  };
}

module.exports = {
  request,
  fetchJson,
  fetchText,
  getLatestRelease,
  fetchLatestRelease,
  fetchLatestTag,
  releaseFromApi,
  sha256File,
  downloadFile,
  parseSums,
  parseNotesSha256,
  pickAsset,
  pickSumsAsset,
  findFileRecursive,
  copyMissingFromSeed,
  runRuntimesScript,
  installCatalogPort,
};
