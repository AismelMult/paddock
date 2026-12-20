'use strict';

/**
 * Traducción automática de las notas de versión al idioma de la interfaz
 * (español). Usa el endpoint público tipo diccionario de Google
 * (`clients5.google.com/translate_a/t?client=dict-chrome-ex`), sin clave.
 *
 * - Solo se envía texto: la estructura Markdown (títulos, listas, tablas,
 *   bloques de código, enlaces, código en línea, variables de entorno…) se
 *   protege con marcadores para reconstruirla intacta.
 * - Si las notas ya están en español no se traduce nada.
 * - La petición de red se inyecta (`request`) para poder probar sin conexión.
 */

const http = require('http');
const https = require('https');
const { readBodyLimited } = require('./util');

const MAX_CHUNK = 1100;
const MAX_RUNS_PER_CHUNK = 18;
const USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const ES_WORDS = new Set([
  'el', 'la', 'los', 'las', 'de', 'que', 'y', 'en', 'un', 'una', 'para', 'con', 'por', 'del', 'se', 'al',
  'es', 'son', 'como', 'más', 'pero', 'sus', 'esta', 'este', 'estos', 'estas', 'entre', 'sobre', 'también',
  'puede', 'pueden', 'desde', 'hasta', 'sin', 'muy', 'lo', 'le', 'les', 'o', 'u', 'ni', 'ya', 'cuando',
  'donde', 'todo', 'todos', 'toda', 'todas', 'cada', 'otro', 'otra', 'solo', 'según', 'usa', 'usar',
  'reinicia', 'novedades', 'notas', 'mejora', 'mejoras', 'arreglo', 'arreglos', 'corrige', 'correcciones',
  'mantén', 'mantenga', 'conserva', 'nueva', 'nuevo', 'versión', 'hacia', 'durante', 'ahora', 'sí', 'no',
  'su', 'tu', 'mi', 'nos', 'te', 'me', 'hay', 'fue', 'ser', 'está', 'están', 'tiene', 'tienen', 'hacer',
  'aunque', 'mientras', 'porque', 'poco', 'mucho', 'mejor', 'peor', 'antes', 'después', 'luego', 'aquí',
  'allí', 'esto', 'eso', 'esos', 'esas', 'cual', 'quien', 'quienes', 'cuanto', 'cuanta', 'cuantos', 'cuantas',
  'añade', 'añadido', 'elimina', 'evita', 'usando', 'gracias', 'caché', 'rendimiento',
]);
const EN_WORDS = new Set([
  'the', 'and', 'of', 'to', 'in', 'is', 'for', 'with', 'on', 'that', 'by', 'this', 'from', 'are', 'be',
  'as', 'at', 'or', 'an', 'it', 'not', 'you', 'your', 'can', 'will', 'has', 'have', 'was', 'were', 'which',
  'when', 'if', 'more', 'use', 'using', 'into', 'than', 'then', 'also', 'only', 'may', 'should', 'must',
  'all', 'any', 'but', 'its', 'their', 'there', 'these', 'those', 'such', 'per', 'via', 'keep', 'fixes',
  'fix', 'fixed', 'add', 'adds', 'added', 'new', 'upgrade', 'upgrading', 'preserves', 'preserve', 'support',
  'even', 'crash', 'show', 'fail', 'start', 'off', 'thanks', 'improved', 'improvements', 'performance',
  'results', 'verified', 'summary', 'notes', 'changes', 'restart', 'issue', 'issues', 'bug', 'bugs', 'while',
  'without', 'every', 'each', 'other', 'another', 'same', 'still', 'now', 'after', 'before', 'over', 'under',
  'about', 'between', 'through', 'during', 'against', 'because', 'been', 'being', 'does', 'did', 'doing',
  'your', 'yours', 'ours', 'theirs', 'them', 'they', 'we', 'our', 'us', 'who', 'what', 'where', 'why', 'how',
]);

function translateEndpoint() {
  return String(process.env.PADDOCK_TRANSLATE_ENDPOINT || 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex');
}

/** Petición real al traductor (GET). Devuelve el texto traducido. */
function httpTranslateRequest({ text, from = 'en', to = 'es', timeoutMs = 15000 }) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      const base = translateEndpoint();
      const sep = base.includes('?') ? '&' : '?';
      url = new URL(`${base}${sep}sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&q=${encodeURIComponent(text)}`);
    } catch {
      reject(new Error('La dirección del traductor no es válida.'));
      return;
    }
    const client = url.protocol === 'http:' ? http : https;
    const req = client.get(url, { headers: { 'User-Agent': USER_AGENT, Accept: '*/*' } }, (res) => {
      const status = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status)) {
        res.resume();
        reject(new Error('El traductor redirigió la petición de forma inesperada.'));
        return;
      }
      readBodyLimited(res, 2 * 1024 * 1024, { label: 'La respuesta del traductor' }).then((buf) => {
        const body = buf.toString('utf8');
        if (status === 429) {
          reject(new Error('El traductor ha limitado las peticiones por ahora; inténtalo de nuevo en unos minutos.'));
          return;
        }
        if (status < 200 || status >= 300) {
          reject(new Error(`El traductor respondió con un error (HTTP ${status}).`));
          return;
        }
        try {
          const doc = JSON.parse(body);
          let out = '';
          if (Array.isArray(doc)) out = doc.map((part) => (typeof part === 'string' ? part : '')).join('');
          else if (typeof doc === 'string') out = doc;
          else if (doc && typeof doc.text === 'string') out = doc.text;
          else if (doc && typeof doc.translatedText === 'string') out = doc.translatedText;
          else if (body.trim()) out = body;
          resolve(out);
        } catch {
          reject(new Error('El traductor devolvió una respuesta que no se pudo leer.'));
        }
      }, (err) => {
        const msg = String((err && err.message) || '');
        reject(/supera el tamaño máximo/i.test(msg) ? err : new Error('Sin conexión con el servicio de traducción.'));
      });
    });
    req.on('error', (err) => {
      const msg = String((err && err.message) || '');
      reject(new Error(/tardó demasiado/i.test(msg) ? msg : 'Sin conexión con el servicio de traducción.'));
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('El traductor tardó demasiado en responder.')));
  });
}

function languageScores(text) {
  const tokens = String(text || '').toLowerCase().match(/[a-záéíóúüñ]+/g) || [];
  let es = 0;
  let en = 0;
  for (const token of tokens) {
    if (ES_WORDS.has(token)) es += 1;
    if (EN_WORDS.has(token)) en += 1;
  }
  return { es, en };
}

/** Heurística sencilla: ¿las notas ya están escritas en español? */
function isProbablySpanish(text) {
  const { es, en } = languageScores(text);
  return es >= 2 && es > en * 1.25;
}

/** Idioma de origen probable para el traductor ('en' si parece inglés; si no, automático). */
function detectSourceLang(text) {
  const { es, en } = languageScores(text);
  if (isProbablySpanish(text)) return 'es';
  return en >= 1 && en >= es ? 'en' : 'auto';
}

const TOKEN_RE = /\[\[\s*([CLTUV])(\d+)\s*\]\]/g;

/** Protege código, enlaces, URLs, etiquetas HTML, variables y @usuarios con marcadores. */
function protectInline(text) {
  let src = String(text == null ? '' : text);
  const tokens = {};
  const store = (type, matched) => {
    let i = 0;
    while (Object.prototype.hasOwnProperty.call(tokens, `${type}${i}`)) i += 1;
    const key = `${type}${i}`;
    tokens[key] = matched;
    return `[[${key}]]`;
  };
  // Enlaces e imágenes Markdown completos (se conserva su texto y su URL tal cual).
  src = src.replace(/!?\[[^\]]*\]\([^)\s]+(?:\s+"[^"]*")?\)/g, (m) => store('L', m));
  // Código en línea (`...`) antes que cualquier otra cosa.
  src = src.replace(/(`+)([\s\S]*?)\1/g, (m) => store('C', m));
  // Etiquetas HTML sueltas.
  src = src.replace(/<\/?[A-Za-z][^>]*>/g, (m) => store('T', m));
  // URLs sueltas.
  src = src.replace(/https?:\/\/[^\s)\]>]+/g, (m) => store('U', m));
  // Variables de entorno / constantes (LARP_DATA_DIR, VSH5_BLOB…), marcadores y @usuarios.
  src = src.replace(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g, (m) => store('V', m));
  src = src.replace(/\{[A-Za-z_][A-Za-z0-9_]*\}/g, (m) => store('V', m));
  src = src.replace(/%[A-Za-z_][A-Za-z0-9_]*%/g, (m) => store('V', m));
  src = src.replace(/(^|[\s(])@[A-Za-z0-9_-]{2,}/g, (m, pre) => `${pre}${store('V', m.slice(pre.length))}`);
  return { text: src, tokens };
}

function restoreTokens(text, tokens) {
  return String(text || '').replace(TOKEN_RE, (match, type, num) => {
    const key = `${type}${num}`;
    return Object.prototype.hasOwnProperty.call(tokens, key) ? tokens[key] : match;
  });
}

function tokenSet(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(TOKEN_RE)) out.add(`${m[1]}${m[2]}`);
  return out;
}

function hasAllTokens(protectedText, translatedText) {
  const need = tokenSet(protectedText);
  if (!need.size) return true;
  const got = tokenSet(translatedText);
  for (const key of need) if (!got.has(key)) return false;
  return true;
}

/** Trocea la respuesta por marcadores [[R#]] y devuelve { índice: texto }. */
function parseRunResponse(raw, indices) {
  const text = String(raw || '');
  const allowed = new Set(indices.map(String));
  const matches = [...text.matchAll(/\[\[\s*R(\d+)\s*\]\]/g)];
  const out = {};
  for (let k = 0; k < matches.length; k += 1) {
    const id = matches[k][1];
    if (!allowed.has(id)) continue;
    const start = matches[k].index + matches[k][0].length;
    const end = k + 1 < matches.length ? matches[k + 1].index : text.length;
    const seg = text.slice(start, end).replace(/^\s+|\s+$/g, '');
    if (seg) out[Number(id)] = seg;
  }
  return out;
}

/**
 * Divide un run largo en segmentos <= maxLen por espacios (sin perder ni un
 * carácter: la concatenación de before + text + after reproduce el original).
 * Los textos normales devuelven un único segmento sin cambios.
 */
function segmentRunText(text, maxLen) {
  const source = String(text || '');
  if (source.length <= maxLen) return [{ text: source, before: '', after: '' }];
  const tokens = source.match(/\s+|\S+/g) || [];
  const segments = [];
  let cur = '';
  let before = '';
  let ws = '';
  const flush = () => {
    if (!cur) return;
    segments.push({ text: cur, before, after: '' });
    cur = '';
    before = '';
  };
  for (const tok of tokens) {
    if (/^\s+$/.test(tok)) { ws += tok; continue; }
    if (!cur) {
      before = ws;
      ws = '';
      let word = tok;
      while (word.length > maxLen) {
        segments.push({ text: word.slice(0, maxLen), before, after: '' });
        before = '';
        word = word.slice(maxLen);
      }
      cur = word;
      continue;
    }
    const candidate = cur + ws + tok;
    if (candidate.length > maxLen) {
      // No cabe: se cierra el segmento actual y los espacios pasan al siguiente.
      flush();
      before = ws;
      ws = '';
      let word = tok;
      while (word.length > maxLen) {
        segments.push({ text: word.slice(0, maxLen), before, after: '' });
        before = '';
        word = word.slice(maxLen);
      }
      cur = word;
    } else {
      cur = candidate;
      ws = '';
    }
  }
  flush();
  if (ws) {
    if (segments.length) segments[segments.length - 1].after += ws;
    else segments.push({ text: '', before: '', after: ws });
  }
  return segments.length ? segments : [{ text: '', before: '', after: '' }];
}

async function translateRuns(runs, { from = 'en', to = 'es', request }) {
  if (!runs.length) return [];
  // Cada run se divide en unidades (normalmente 1; los párrafos muy largos, en
  // varios trozos para no mandar URLs gigantes al traductor). Cada unidad se
  // numera de forma global para los marcadores [[R#]].
  const maxUnit = Math.max(200, MAX_CHUNK - 32);
  const units = [];
  const runPieces = runs.map((run, runIndex) => segmentRunText(run.text, maxUnit).map((piece) => {
    if (!piece.text || !piece.text.trim()) return { piece, unitId: -1 };
    const unitId = units.length;
    units.push({ unitId, runIndex, text: piece.text });
    return { piece, unitId };
  }));
  if (!units.length) return runs.map((r) => r.original);

  const chunks = [];
  let cur = [];
  let curLen = 0;
  for (const unit of units) {
    const pieceLen = unit.text.length + 14;
    if (cur.length && (cur.length >= MAX_RUNS_PER_CHUNK || curLen + pieceLen > MAX_CHUNK)) {
      chunks.push(cur);
      cur = [];
      curLen = 0;
    }
    cur.push(unit.unitId);
    curLen += pieceLen;
  }
  if (cur.length) chunks.push(cur);

  const translated = new Array(units.length).fill(null);
  let firstError = null;
  let succeeded = 0;
  let attempted = 0;
  const worker = async (indices) => {
    const payload = indices.map((ui) => `[[R${ui}]] ${units[ui].text}`).join('\n');
    attempted += 1;
    let raw;
    try {
      raw = await request({ text: payload, from, to });
    } catch (err) {
      // Un bloque que falle (429, timeout, red) no tira las traducciones de los
      // demás: sus fragmentos se quedan en el original.
      if (!firstError) firstError = err;
      return;
    }
    succeeded += 1;
    const map = parseRunResponse(raw, indices);
    for (const ui of indices) {
      const unit = units[ui];
      const seg = map[ui];
      if (!seg) continue; // sin respuesta para este fragmento: se deja el original
      if (!hasAllTokens(unit.text, seg)) continue; // perdió código/enlaces: mejor el original
      const restored = restoreTokens(seg.trim(), runs[unit.runIndex].tokens);
      if (restored) translated[ui] = restored;
    }
  };

  // Dos peticiones en paralelo como máximo para ir rápido sin saturar el servicio.
  let next = 0;
  const workers = Array.from({ length: Math.min(2, chunks.length) }, async () => {
    while (next < chunks.length) {
      const idx = next;
      next += 1;
      await worker(chunks[idx]);
    }
  });
  await Promise.all(workers);
  // Si absolutamente todas las peticiones fallaron, se propaga el error para
  // que la interfaz muestre «no se pudo traducir» en vez de fingir que el
  // texto ya estaba en español.
  if (attempted > 0 && succeeded === 0 && firstError) throw firstError;

  return runs.map((run, ri) => runPieces[ri].map(({ piece, unitId }) => {
    const tr = unitId >= 0 ? translated[unitId] : null;
    // Si la unidad no se tradujo se reconstruye con sus tokens restaurados.
    const body = tr != null ? tr : restoreTokens(piece.text, run.tokens);
    return `${piece.before || ''}${body}${piece.after || ''}`;
  }).join(''));
}

/**
 * Traduce unas notas Markdown conservando su estructura.
 * @returns {Promise<{notes: string, translated: boolean, skipped?: boolean}>}
 */
async function translateMarkdown(markdown, { from, to = 'es', request = httpTranslateRequest } = {}) {
  const source = String(markdown == null ? '' : markdown).replace(/\r\n?/g, '\n');
  if (!source.trim()) return { notes: source, translated: false, skipped: true };
  if (to === 'es' && isProbablySpanish(source)) return { notes: source, translated: false, skipped: true };

  const lines = source.split('\n');
  const plans = [];
  const runs = [];
  let inFence = false;
  let fenceChar = '';

  const addRun = (rawText) => {
    const { text, tokens } = protectInline(rawText);
    const words = text.replace(/\[\[\s*[CLTUV]\d+\s*\]\]/g, ' ').match(/[A-Za-zÀ-ÿ]/g);
    if (!words) return null;
    const idx = runs.length;
    runs.push({ text, tokens, original: rawText });
    return idx;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fence = line.match(/^\s*(```+|~~~+)/);
    if (fence) {
      if (!inFence) {
        inFence = true;
        fenceChar = fence[1][0];
      } else if (fence[1][0] === fenceChar) {
        inFence = false;
      }
      plans.push({ type: 'raw', text: line });
      continue;
    }
    if (inFence) { plans.push({ type: 'raw', text: line }); continue; }
    if (!line.trim()) { plans.push({ type: 'raw', text: line }); continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { plans.push({ type: 'raw', text: line }); continue; }
    if (/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line)) { plans.push({ type: 'raw', text: line }); continue; }

    // Fila de tabla Markdown: se traduce el texto de cada celda y se conservan los |
    if (line.includes('|') && (line.trim().startsWith('|') || (line.match(/\|/g) || []).length >= 2)) {
      const cells = line.split('|').map((cell) => {
        const m = cell.match(/^(\s*)(.*?)(\s*)$/);
        const content = m[2];
        if (!content || /^:?-{2,}:?$/.test(content)) return { raw: cell };
        const run = addRun(content);
        if (run == null) return { raw: cell };
        return { lead: m[1], trail: m[3], run };
      });
      if (cells.some((c) => c.run != null)) {
        plans.push({ type: 'table', cells });
        continue;
      }
    }

    let prefix = '';
    let content = line;
    let m;
    if ((m = line.match(/^(\s{0,3}#{1,6}\s+)(.*)$/))) { prefix = m[1]; content = m[2]; }
    else if ((m = line.match(/^((?:\s*>\s?)+)(.*)$/))) { prefix = m[1]; content = m[2]; }
    else if ((m = line.match(/^(\s*(?:[-*+]|\d+[.)])\s+)(.*)$/))) { prefix = m[1]; content = m[2]; }
    else if ((m = line.match(/^(\s*)(\S[\s\S]*)$/))) { prefix = m[1]; content = m[2]; }
    const run = addRun(content.trim());
    if (run == null) plans.push({ type: 'raw', text: line });
    else plans.push({ type: 'line', prefix, run, suffix: '' });
  }

  if (!runs.length) return { notes: source, translated: false, skipped: true };
  const translatedRuns = await translateRuns(runs, {
    from: from || detectSourceLang(source),
    to,
    request,
  });
  const rebuilt = plans.map((p) => {
    if (p.type === 'raw') return p.text;
    if (p.type === 'line') return `${p.prefix}${translatedRuns[p.run]}${p.suffix || ''}`;
    return p.cells.map((c) => (c.run != null ? `${c.lead}${translatedRuns[c.run]}${c.trail}` : c.raw)).join('|');
  }).join('\n');
  const changed = rebuilt !== source;
  return { notes: rebuilt, translated: changed, skipped: !changed };
}

module.exports = {
  MAX_CHUNK,
  MAX_RUNS_PER_CHUNK,
  translateEndpoint,
  httpTranslateRequest,
  languageScores,
  isProbablySpanish,
  detectSourceLang,
  protectInline,
  restoreTokens,
  hasAllTokens,
  parseRunResponse,
  segmentRunText,
  translateRuns,
  translateMarkdown,
};
