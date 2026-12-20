'use strict';

const fs = require('fs');
const path = require('path');

/** Expande %VAR% (estilo Windows) y ~ al inicio. Las variables desconocidas se dejan tal cual. */
function expandVars(text, extra = {}) {
  if (text == null) return '';
  let out = String(text).trim();
  if ((out.startsWith('"') && out.endsWith('"')) || (out.startsWith("'") && out.endsWith("'"))) {
    out = out.slice(1, -1);
  }
  if (out === '~') return require('os').homedir();
  if (out.startsWith('~/') || out.startsWith('~\\')) out = path.join(require('os').homedir(), out.slice(2));
  const lookup = (name) => {
    const key = String(name).toUpperCase();
    for (const [k, v] of Object.entries(extra)) {
      if (k.toUpperCase() === key) return v;
    }
    const envKey = Object.keys(process.env).find((k) => k.toUpperCase() === key);
    return envKey ? process.env[envKey] : undefined;
  };
  out = out.replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, (match, name) => {
    const v = lookup(name);
    return v === undefined ? match : v;
  });
  return out;
}

/**
 * Divide una plantilla de argumentos en tokens respetando comillas dobles.
 * Las comillas se eliminan del token resultante (estilo Windows).
 */
function tokenizeArgs(template) {
  const tokens = [];
  if (!template) return tokens;
  let current = '';
  let inQuotes = false;
  let hasToken = false;
  for (let i = 0; i < template.length; i += 1) {
    const ch = template[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      hasToken = true;
      continue;
    }
    if (!inQuotes && /\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }
    current += ch;
    hasToken = true;
  }
  if (hasToken) tokens.push(current);
  return tokens;
}

/** Cita un argumento para mostrarlo o pasarlo a cmd.exe. */
function quoteArg(arg) {
  const s = String(arg);
  if (s === '') return '""';
  if (!/[\s"&|<>^]/.test(s)) return s;
  return `"${s.replace(/"/g, '\\"')}"`;
}

function formatCommandLine(exe, args) {
  return [exe, ...(args || [])].map(quoteArg).join(' ');
}

function nowIso() {
  return new Date().toISOString();
}

function slugify(text) {
  const normalized = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const slug = normalized.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  return slug || 'port';
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function fileExists(p) {
  try {
    return !!p && fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function dirExists(p) {
  try {
    return !!p && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function readJsonFile(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

let atomicUid = 0;

/**
 * Escritura atómica de texto o Buffer: archivo temporal en la misma carpeta +
 * rename con reintentos breves ante bloqueos de antivirus/indexador en Windows.
 */
function writeTextAtomic(file, text, { encoding = 'utf8' } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  atomicUid += 1;
  const tmp = `${file}.${process.pid}.${Date.now()}.${atomicUid}.tmp`;
  try {
    fs.writeFileSync(tmp, text, encoding);
    let lastErr = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        fs.renameSync(tmp, file);
        return;
      } catch (err) {
        lastErr = err;
        if (!['EPERM', 'EACCES', 'EBUSY'].includes(err && err.code) || attempt === 3) break;
        // En Windows el antivirus/indexador puede bloquear el rename un
        // instante; se reintenta brevemente en vez de perder el guardado.
        const until = Date.now() + 25 * (attempt + 1);
        while (Date.now() < until) { /* espera breve */ }
      }
    }
    throw lastErr;
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignorar */ }
    throw err;
  }
}

/**
 * Escritura atómica de JSON. `pretty` (por defecto true) indenta el JSON; la
 * configuración principal usa JSON compacto para ocupar menos y escribirse antes.
 */
function writeJsonAtomic(file, data, { pretty = true } = {}) {
  writeTextAtomic(file, `${JSON.stringify(data, null, pretty ? 2 : 0)}\n`, { encoding: 'utf8' });
}

/**
 * Lee un cuerpo HTTP completo con tope de bytes (Content-Length y streaming).
 * Evita que una respuesta enorme agote el heap del proceso principal.
 */
async function readBodyLimited(res, maxBytes, { label = 'La respuesta' } = {}) {
  const limit = Math.max(1, Number(maxBytes) || 0);
  const declared = Number(res && res.headers && res.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) {
    try { res.destroy(); } catch { /* ignorar */ }
    throw new Error(`${label} supera el tamaño máximo permitido.`);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of res) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > limit) {
      try { res.destroy(); } catch { /* ignorar */ }
      throw new Error(`${label} supera el tamaño máximo permitido.`);
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ${sec % 60} s`;
  const hours = Math.floor(min / 60);
  return `${hours} h ${min % 60} min`;
}

module.exports = {
  expandVars,
  tokenizeArgs,
  quoteArg,
  formatCommandLine,
  nowIso,
  slugify,
  deepClone,
  fileExists,
  dirExists,
  readJsonFile,
  writeTextAtomic,
  writeJsonAtomic,
  readBodyLimited,
  formatDuration,
};
