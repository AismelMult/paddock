'use strict';

/**
 * Filtro de seguridad para descargas de ports del catálogo.
 *
 * Igual que con los mods, Paddock no se fía solo del SHA-256:
 *  - Inspecciona el ZIP antes de extraerlo (sin rutas que escapen de la carpeta,
 *    sin enlaces simbólicos, sin duplicados, sin bombas ZIP ni archivos del juego).
 *  - Extrae en una carpeta temporal comprobando que solo aparecen los archivos
 *    esperados.
 *  - Valida las cabeceras PE de ejecutables y bibliotecas (.exe, .dll, .asi...).
 *  - Analiza toda la carpeta con Windows Defender antes de copiarla al destino.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const LIMITS = {
  entries: 20000,
  fileBytes: 2 * 1024 * 1024 * 1024,
  extractedBytes: 8 * 1024 * 1024 * 1024,
  ratio: 250,
};

const PE_EXT = new Set(['exe', 'dll', 'asi', 'sys', 'cpl', 'scr', 'ocx', 'node']);

function extOf(name) {
  const base = String(name || '').split('/').pop().split('\\').pop();
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i + 1).toLowerCase() : '';
}

function sanitizeRelFromZip(name) {
  return String(name || '').replace(/\\/g, '/').replace(/^\.\//, '');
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

function isGameFile(filePath) {
  const name = String(filePath || '').split('/').pop().toLowerCase();
  return name.endsWith('.rpf') || name.startsWith('game_scarlett_master') || name.endsWith('.xvc')
    || name === 'appxmanifest.xml' || name === 'microsoftgame.config';
}

function lowerPath(p) {
  return path.resolve(p).toLowerCase();
}

function insideRoot(full, root) {
  const f = lowerPath(full);
  const r = lowerPath(root);
  return f === r || f.startsWith(r + path.sep);
}

/** Comprueba que un archivo tenga cabecera PE (MZ + PE\0\0) válida. */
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

// ---------------------------------------------------------------------------
// Windows Defender
// ---------------------------------------------------------------------------

function compareVersions(a, b) {
  const pa = String(a || '').split('.').map((x) => Number(x) || 0);
  const pb = String(b || '').split('.').map((x) => Number(x) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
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

function runDefender(targetPath, { exec = execFile, find = findDefender } = {}) {
  const mp = find();
  if (!mp) return Promise.resolve({ status: 'unavailable', detail: 'Windows Defender no está disponible en este equipo.' });
  return new Promise((resolve) => {
    exec(mp, ['-Scan', '-ScanType', '3', '-File', targetPath, '-DisableRemediation'], { windowsHide: true, timeout: 240000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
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
// ZIP: inspección, validación y extracción seguras
// ---------------------------------------------------------------------------

function psEncoded(script) {
  return Buffer.from(script, 'utf16le').toString('base64');
}

/** Limpia la salida de error de PowerShell (incluidos los registros CLIXML de progreso). */
function psErrorText(stderr, stdout) {
  const raw = `${String(stderr || '')}\n${String(stdout || '')}`;
  const parts = [...raw.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)]
    .map((m) => m[1].replace(/_x000D__x000A_/g, ' ').replace(/_x000A_/g, ' ').replace(/_x000D_/g, ' ').trim())
    .filter(Boolean);
  if (parts.length) return parts.join(' ').replace(/\s+/g, ' ').slice(0, 500);
  return raw.replace(/#< CLIXML[\s\S]*$/g, '').trim().split(/\r?\n/).slice(-3).join(' ').slice(0, 500);
}

function runPowerShell(script, extraEnv, timeoutMs = 180000) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', psEncoded(script)], {
      env: { ...process.env, ...extraEnv },
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 4 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      if (err) {
        const detail = psErrorText(stderr, stdout);
        reject(new Error(detail || err.message));
        return;
      }
      resolve({ stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

let uidCounter = 0;
function tempUid() {
  uidCounter += 1;
  return `${process.pid}-${Date.now()}-${uidCounter}`;
}

/** Lista las entradas del ZIP usando .NET (sin extraerlo). */
async function inspectZip(zipPath) {
  // El listado JSON va a la carpeta temporal (no junto al ZIP, que puede estar
  // en una carpeta sin permiso de escritura).
  const out = path.join(os.tmpdir(), `paddock-zip-list-${tempUid()}.json`);
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead($env:PADDOCK_ZIP)
try {
  if ($zip.Entries.Count -gt 30000) { throw 'el ZIP tiene demasiadas entradas' }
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
    await runPowerShell(script, { PADDOCK_ZIP: zipPath, PADDOCK_ZIP_OUT: out }, 120000);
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
 * Valida las entradas de un ZIP de port. Devuelve la lista de archivos
 * normalizada o lanza un error claro si hay algo sospechoso.
 */
function validatePortZip(entries, { label = 'el port', limits = {} } = {}) {
  const lim = { ...LIMITS, ...(limits || {}) };
  if (!Array.isArray(entries) || !entries.length) throw new Error('El ZIP está vacío.');
  if (entries.length > lim.entries) throw new Error('El ZIP tiene demasiados archivos.');
  const seen = new Set();
  const files = [];
  let total = 0;
  for (const e of entries) {
    const raw = sanitizeRelFromZip(e.path);
    if (e.link) throw new Error(`El ZIP contiene un enlace simbólico no permitido: ${raw}`);
    const clean = raw.replace(/\/+$/, '');
    if (!clean) continue;
    if (!isSafeRelPath(clean)) throw new Error(`El ZIP contiene una ruta no segura: ${raw}`);
    if (e.dir || raw.endsWith('/')) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) throw new Error(`El ZIP contiene un archivo duplicado: ${clean}`);
    seen.add(key);
    if (isGameFile(clean)) throw new Error(`El ZIP parece incluir un archivo del juego y no se permite: ${clean}`);
    const size = Number(e.size);
    const hasCompressed = e.compressed !== undefined && e.compressed !== null;
    const compressed = hasCompressed ? Number(e.compressed) : null;
    if (!Number.isFinite(size) || size < 0 || (hasCompressed && (!Number.isFinite(compressed) || compressed < 0))) {
      throw new Error(`El archivo ${clean} tiene un tamaño no válido en el ZIP.`);
    }
    if (size > lim.fileBytes) throw new Error(`El archivo ${clean} supera el tamaño máximo permitido.`);
    if (hasCompressed && size > 0 && compressed === 0) {
      throw new Error(`El archivo ${clean} parece una bomba ZIP (se comprime a 0 bytes).`);
    }
    if (hasCompressed && size > 64 * 1024 && compressed > 0 && size / compressed > lim.ratio) {
      throw new Error(`El archivo ${clean} parece una bomba ZIP (se descomprime demasiado).`);
    }
    total += size;
    if (total > lim.extractedBytes) throw new Error(`El ZIP descomprimido supera el límite de ${Math.round(lim.extractedBytes / (1024 * 1024 * 1024))} GB y no se permite.`);
    files.push({ path: clean, size });
  }
  if (!files.length) throw new Error('El ZIP no contiene archivos.');
  if (!files.some((f) => extOf(f.path) === 'exe')) {
    throw new Error(`El paquete de ${label} no contiene ningún ejecutable (.exe).`);
  }
  return files;
}

/** Extrae el ZIP en una carpeta temporal y comprueba que solo aparecen los archivos validados. */
async function extractZipSafe(zipPath, destDir, expectedEntries, { limits = {} } = {}) {
  const lim = { ...LIMITS, ...(limits || {}) };
  fs.mkdirSync(destDir, { recursive: true });
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::ExtractToDirectory($env:PADDOCK_ZIP, $env:PADDOCK_ZIP_DEST)
`;
  try {
    await runPowerShell(script, { PADDOCK_ZIP: zipPath, PADDOCK_ZIP_DEST: destDir }, 300000);
  } catch (err) {
    throw new Error(`No se pudo extraer el ZIP descargado: ${err.message}`);
  }
  const expected = new Map();
  let extractedTotal = 0;
  for (const e of expectedEntries || []) {
    if (!e || e.dir) continue;
    const rel = String(e.path || '').replace(/\\/g, '/').replace(/\/+$/, '');
    if (!rel) continue;
    if (!isSafeRelPath(rel)) throw new Error(`Entrada extraída no segura: ${rel}`);
    const full = path.join(destDir, ...rel.split('/'));
    if (!insideRoot(full, destDir)) throw new Error(`El ZIP intentó escribir fuera de la carpeta temporal: ${rel}`);
    let st;
    try { st = fs.lstatSync(full); } catch { throw new Error(`El ZIP no contenía el archivo esperado: ${rel}`); }
    if (!st.isFile() || st.isSymbolicLink()) throw new Error(`Archivo extraído no válido: ${rel}`);
    // Tamaño real extraído (la cabecera del ZIP puede mentir).
    if (st.size > lim.fileBytes) throw new Error(`El archivo extraído ${rel} supera el tamaño máximo permitido.`);
    extractedTotal += st.size;
    if (extractedTotal > lim.extractedBytes) throw new Error('El paquete descomprimido supera el tamaño máximo permitido.');
    expected.set(rel.toLowerCase(), full);
  }
  // Recorremos la carpeta extraída para detectar archivos inesperados o enlaces.
  const stack = [destDir];
  while (stack.length) {
    const dir = stack.pop();
    let list;
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const ent of list) {
      const full = path.join(dir, ent.name);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) throw new Error(`El ZIP ha creado un enlace no permitido: ${path.relative(destDir, full)}`);
      if (st.isDirectory()) { stack.push(full); continue; }
      const rel = path.relative(destDir, full).replace(/\\/g, '/').toLowerCase();
      if (!expected.has(rel)) throw new Error(`El ZIP ha creado un archivo inesperado: ${rel}`);
    }
  }
  return expected;
}

/**
 * Filtro estático sobre la carpeta ya extraída: sin enlaces, tamaños
 * razonables y cabecera PE válida en ejecutables y bibliotecas.
 */
function scanExtractedTree(rootDir, { limits = {} } = {}) {
  const lim = { ...LIMITS, ...(limits || {}) };
  const stack = [rootDir];
  const files = [];
  let total = 0;
  const binaries = [];
  while (stack.length) {
    const dir = stack.pop();
    let list;
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (err) {
      throw new Error(`No se pudo leer la carpeta extraída: ${err.message}`);
    }
    for (const ent of list) {
      const full = path.join(dir, ent.name);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) throw new Error(`El paquete contiene un enlace no permitido: ${path.relative(rootDir, full)}`);
      if (st.isDirectory()) { stack.push(full); continue; }
      if (!st.isFile()) throw new Error(`El paquete contiene un archivo especial no permitido: ${path.relative(rootDir, full)}`);
      const rel = path.relative(rootDir, full).replace(/\\/g, '/');
      if (st.size > lim.fileBytes) throw new Error(`El archivo ${rel} supera el tamaño máximo permitido.`);
      total += st.size;
      if (total > lim.extractedBytes) throw new Error('El paquete descomprimido supera el tamaño máximo permitido.');
      const ext = extOf(rel);
      if (PE_EXT.has(ext)) {
        if (!validatePeFile(full)) {
          throw new Error(`${rel} no es un binario Windows válido (cabecera PE incorrecta). Instalación cancelada por seguridad.`);
        }
        binaries.push(rel);
      }
      files.push({ path: rel, size: st.size });
    }
  }
  if (!files.length) throw new Error('El paquete no contiene archivos.');
  return { files, binaries, totalBytes: total };
}

module.exports = {
  LIMITS,
  PE_EXT,
  extOf,
  isSafeRelPath,
  isGameFile,
  sanitizeRelFromZip,
  validatePeFile,
  findDefender,
  scanStatus,
  runDefender,
  inspectZip,
  validatePortZip,
  extractZipSafe,
  scanExtractedTree,
  runPowerShell,
  insideRoot,
};
