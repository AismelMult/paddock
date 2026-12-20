'use strict';

/* ==========================================================================
   Paddock para Windows · interfaz (renderer)
   ========================================================================== */

const API = window.paddock;
let S = null;

/** Idioma activo de la interfaz ('en' por defecto, 'es' opcional). */
function uiLang() {
  return S && S.settings && S.settings.language === 'es' ? 'es' : 'en';
}
function uiLocale() {
  return uiLang() === 'es' ? 'es-ES' : 'en-US';
}
function t(text) {
  return window.PaddockI18n ? window.PaddockI18n.t(text) : String(text == null ? '' : text);
}

const UI = {
  view: 'home',
  keepScroll: false,
  previewSeq: 0,
  preview: null,
  previewTimer: null,
  editor: null,
  editorPreviewSeq: 0,
  editorPreviewTimer: null,
  modal: null,
  installing: new Set(),
  installProgress: {},
  installErrors: {},
  updatingAll: false,
  selectedRunId: null,
  logPortId: null,
  logTimer: null,
  logText: '',
  logPath: '',
  logSeq: 0,
  busy: new Set(),
  pendingStateRender: false,
  earlyState: null,
  pc: { options: null, results: null, fg: null, fgResults: null, seq: 0, error: null, tab: 'overview', sim: 'fps' },
  portwatch: { source: 'all', vendor: 'all' },
  history: { filter: 'all' },
  home: { playtimeAll: false },
  settings: { section: 'game' },
  ports: { tab: null },
  catalog: { query: '', filter: 'all' },
  updateNotes: null,
  saves: { data: null, loading: false, seq: 0, error: null, import: null, backups: null, tab: 'ports', filter: 'saves' },
  mods: {
    data: null, loading: false, error: null, portId: null,
    tab: 'installed', library: null, libraryFor: null, libLoading: false, libError: null,
    query: '', category: 'all', onlyCompatible: true,
    busy: null, detail: null, refreshBusy: false,
  },
};

/* --------------------------------------------------------------------------
   Iconos
   -------------------------------------------------------------------------- */
const ICONS = {
  home: '<path d="M3 10.8 12 3.2l9 7.6"/><path d="M5.2 9.4V20.8h13.6V9.4"/><path d="M9.6 20.8v-6.2h4.8v6.2"/>',
  grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5V8Z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7.2V12l3.2 2"/>',
  settings: '<path d="M4 6h9M17.5 6H20M4 12h2.5M10.5 12H20M4 18h7.5M16 18h4"/><circle cx="15.2" cy="6" r="2.2"/><circle cx="8.5" cy="12" r="2.2"/><circle cx="13.8" cy="18" r="2.2"/>',
  play: '<path d="M7 4.6v14.8L20 12 7 4.6Z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.4" fill="currentColor" stroke="none"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4.2l2 2.2H19a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/>',
  edit: '<path d="M4 20h4L18.6 9.4a2.2 2.2 0 0 0-3.1-3.1L4.8 17 4 20Z"/><path d="m13.8 7.9 3.1 3.1"/>',
  trash: '<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6.5 7l.9 12.2a1.6 1.6 0 0 0 1.6 1.5h6a1.6 1.6 0 0 0 1.6-1.5L17.5 7"/><path d="M10 11v5.5M14 11v5.5"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 5.3A9.6 9.6 0 0 1 12 5.2c5.2 0 8.6 4.6 9.6 6.8a1 1 0 0 1 0 .8 16 16 0 0 1-2.8 3.7"/><path d="M6.5 6.8C4.6 8 3.3 9.7 2.4 11.2a1 1 0 0 0 0 .8C3.4 14.2 6.8 18.8 12 18.8c1.5 0 2.9-.3 4.2-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M20 11.5A8 8 0 0 0 5.3 7.4M4 4v4h4"/><path d="M4 12.5a8 8 0 0 0 14.7 4.1M20 20v-4h-4"/>',
  download: '<path d="M12 4v11"/><path d="m7.6 11.4 4.4 4.4 4.4-4.4"/><path d="M5 20h14"/>',
  check: '<path d="m5 12.6 4.4 4.4L19 7.4"/>',
  alert: '<path d="M12 4 3 19.5h18L12 4Z"/><path d="M12 9.8v4.4"/><circle cx="12" cy="16.9" r=".6" fill="currentColor"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  external: '<path d="M14 4h6v6"/><path d="M20 4 11 13"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  terminal: '<path d="m5 7 5 5-5 5"/><path d="M12 17h7"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>',
  sparkles: '<path d="m12 3 1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3Z"/><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15Z"/>',
  gamepad: '<path d="M7.5 8h9a4 4 0 0 1 4 4v1a3 3 0 0 1-5.4 1.8L14.4 14H9.6l-1.1.8A3 3 0 0 1 3 13v-1a4 4 0 0 1 4.5-4Z"/><path d="M8 10.5v3M6.5 12h3"/><circle cx="15.6" cy="11" r=".7" fill="currentColor"/><circle cx="17.4" cy="13" r=".7" fill="currentColor"/>',
  shield: '<path d="M12 3 4.5 6v5.5c0 4.5 3.1 7.6 7.5 9.5 4.4-1.9 7.5-5 7.5-9.5V6L12 3Z"/><path d="m8.7 12 2.3 2.3 4.3-4.5"/>',
  data: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r=".7" fill="currentColor"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.3 0 2-.8 2-1.8 0-.9-.6-1.5-.6-2.3 0-1 .8-1.9 2.1-1.9H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8Z"/><circle cx="7.8" cy="11" r="1" fill="currentColor"/><circle cx="10.4" cy="7.4" r="1" fill="currentColor"/><circle cx="15" cy="7.8" r="1" fill="currentColor"/>',
  toggle: '<rect x="2.5" y="7" width="19" height="10" rx="5"/><circle cx="8" cy="12" r="3" fill="currentColor" stroke="none"/>',
  moon: '<path d="M20 14.2A8.2 8.2 0 0 1 9.8 4 8.2 8.2 0 1 0 20 14.2Z"/>',
  sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M4.2 4.2l1.6 1.6M18.2 18.2l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.2 19.8l1.6-1.6M18.2 5.8l1.6-1.6"/>',
  star: '<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9L3.5 9.7l5.9-.8L12 3.5Z"/>',
  file: '<path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h6"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0V4Z"/><path d="M8 5H5v2a3 3 0 0 0 3 3"/><path d="M16 5h3v2a3 3 0 0 1-3 3"/><path d="M12 13v4"/><path d="M8.5 20h7"/><path d="M10 17h4v3h-4z"/>',
  cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
  monitor: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M8.5 20h7M12 16.5V20"/>',
  bolt: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z"/>',
  ram: '<rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 17v3M12 17v3M17 17v3M7 11v2M11 11v2M15 11v2"/>',
  windows: '<rect x="3.5" y="3.5" width="7.5" height="7.5" rx="1"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="1"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="1"/><rect x="13" y="13" width="7.5" height="7.5" rx="1"/>',
  save: '<path d="M5 3.5h11l4 4v13H5v-17Z"/><path d="M8.5 3.5v5h6.5v-5"/><rect x="8" y="13" width="8" height="4.5" rx="1"/>',
  searchCheck: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m8 10.6 2 2 3.4-3.6"/><path d="m15.5 15.5 4 4"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4 4"/>',
  progress: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.6-3.3 3-5.2 6-5.2s5.4 1.9 6 5.2"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.6c1.6.7 2.7 2.4 3 4.9"/>',
  gauge: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="m12 17 4.2-5.6"/><circle cx="12" cy="17" r="1.2"/>',
  image: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m4 17 5-4.5 4 3.5 3-2.5 4 3.5"/>',
  keyboard: '<rect x="2.5" y="6" width="19" height="12" rx="2.2"/><path d="M6.5 9.5h1M10 9.5h1M13.5 9.5h1M17 9.5h1M7.5 12.8h9M6.5 15.8h11"/>',
};

function icon(name, cls = '') {
  const body = ICONS[name] || ICONS.info;
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/* --------------------------------------------------------------------------
   Utilidades
   -------------------------------------------------------------------------- */
function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[ch]));
}

async function api(channel, payload) {
  const res = await API.invoke(channel, payload);
  if (res && res.__error) {
    // Los errores del backend están en español: se traducen una sola vez en la
    // frontera IPC para que la UI en inglés los muestre en inglés.
    const message = window.PaddockI18n ? window.PaddockI18n.t(res.__error) : String(res.__error);
    throw new Error(message);
  }
  return res;
}

/** Ejecuta una acción async/sync de la interfaz y avisa con un toast si falla. */
function runSafe(fn) {
  try {
    const result = fn();
    if (result && typeof result.catch === 'function') {
      result.catch((err) => toastError((err && err.message) || String(err)));
    }
    return result;
  } catch (err) {
    toastError((err && err.message) || String(err));
    return null;
  }
}

function fmtDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ${sec % 60} s`;
  const hours = Math.floor(min / 60);
  return `${hours} h ${min % 60} min`;
}

function fmtClock(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const ss = sec % 60;
  return [h, m, ss].map((n) => String(n).padStart(2, '0')).join(':');
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(uiLocale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

function fmtBytes(n) {
  const num = Number(n) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / 1024 / 1024).toFixed(1)} MB`;
}

function fmtPlaytime(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (sec < 60) return sec > 0 ? `${sec} s` : '0 min';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${h} h ${rest} min` : `${h} h`;
}

function playtimeOf(portId) {
  const map = (S && S.stats && S.stats.playtime) || {};
  const raw = map[portId];
  return {
    seconds: raw ? Math.max(0, Number(raw.seconds) || 0) : 0,
    sessions: raw ? Math.max(0, Number(raw.sessions) || 0) : 0,
    lastPlayedAt: raw ? raw.lastPlayedAt || null : null,
  };
}

function playtimeLiveHtml(portId) {
  const run = S.activeRun;
  if (!run || run.portId !== portId) return '';
  return ` <span class="playtime-live" title="Sesión en curso">+ <span data-since="${esc(run.startedAt)}">00:00:00</span></span>`;
}

function playtimeBadge(p) {
  const pt = playtimeOf(p.id);
  const title = pt.sessions
    ? `${pt.sessions} ${pt.sessions === 1 ? 'sesión' : 'sesiones'}${pt.lastPlayedAt ? ` · última: ${fmtDate(pt.lastPlayedAt)}` : ''}`
    : 'Todavía no has jugado con este port';
  return `<span class="playtime-tag ${pt.seconds > 0 ? '' : 'zero'}" title="${esc(title)}">${icon('clock')} ${esc(fmtPlaytime(pt.seconds))}${playtimeLiveHtml(p.id)}</span>`;
}

function statusInfo(status) {
  switch (status) {
    case 'running': return { label: 'En ejecución', cls: 'ok', dot: 'live' };
    case 'finished': return { label: 'Terminada', cls: 'ok', dot: 'ok' };
    case 'stopped': return { label: 'Detenida', cls: 'warn', dot: 'warn' };
    case 'error': return { label: 'Error', cls: 'err', dot: 'err' };
    case 'interrupted': return { label: 'Interrumpida', cls: 'warn', dot: 'warn' };
    default: return { label: status || '—', cls: '', dot: '' };
  }
}

function portById(id) {
  return S.ports.find((p) => p.id === id) || null;
}

function portIconHtml(port, size = '') {
  const colorRe = /^#[0-9a-f]{3,8}$/i;
  const raw1 = (port.colors && port.colors[0]) || '#ff2d87';
  const raw2 = (port.colors && port.colors[1]) || '#ff8a3d';
  const c1 = colorRe.test(String(raw1)) ? raw1 : '#ff2d87';
  const c2 = colorRe.test(String(raw2)) ? raw2 : '#ff8a3d';
  const mono = esc(port.monogram || (port.name || '?').slice(0, 1).toUpperCase());
  const iconName = String(port.icon || '');
  if (/^[A-Za-z0-9][A-Za-z0-9._-]*\.(png|svg|webp)$/i.test(iconName) && !iconName.includes('..')) {
    return `<div class="mono-badge has-img ${size}" style="--c1:${esc(c1)};--c2:${esc(c2)}"><img class="port-icon-img" src="../assets/ports/${esc(iconName)}" alt="" draggable="false"><span class="mono-fallback">${mono}</span></div>`;
  }
  return `<div class="mono-badge ${size}" style="--c1:${esc(c1)};--c2:${esc(c2)}">${mono}</div>`;
}

function optionsSummary(o, short = false) {
  if (!o) return '';
  const labels = { dlss: 'DLSS', fsr: 'FSR', xess: 'XeSS', native: 'Nativo' };
  const q = { quality: 'Calidad', balanced: 'Equilibrado', performance: 'Rendimiento', ultra: 'Ultra rendimiento' };
  const parts = [o.console === 'series-s' ? 'Series S' : 'Series X'];
  parts.push(o.rt ? 'RT' : 'Sin RT');
  parts.push(o.upscaler === 'native' ? 'Nativo' : `${labels[o.upscaler] || o.upscaler}${short ? '' : ` ${q[o.quality] || ''}`}`);
  if (o.fg) parts.push(short ? 'FG' : 'Frame Generation');
  if (!short) parts.push(String(o.resolution || '').toUpperCase().replace('P', 'p'));
  return parts.join(' · ');
}

/** Estado por defecto del simulador de Frame Generation (apartado propio). */
function defaultFgState() {
  return { on: true, mode: 'auto', mult: '2x' };
}

/** Reinicia las estimaciones de Mi PC a la configuración recomendada. */
function resetPcEstimates() {
  UI.pc.results = null;
  UI.pc.fgResults = null;
  UI.pc.error = null;
  UI.pc.options = S && S.advisor && S.advisor.ready ? { ...S.advisor.recommended } : null;
  UI.pc.fg = defaultFgState();
}

function scoreTone(score) {
  return score >= 85 ? 'ok' : score >= 70 ? 'good' : score >= 55 ? 'warn' : 'bad';
}

function rankFor(portId) {
  if (!S.advisor || !S.advisor.ready) return null;
  return S.advisor.ranking.find((r) => r.portId === portId) || null;
}

/* --------------------------------------------------------------------------
   Factores del ranking para tu PC (desglose explicado)
   -------------------------------------------------------------------------- */
const FACTOR_LABELS = {
  rendimiento: 'Rendimiento',
  fidelidad: 'Fidelidad',
  estabilidad: 'Estabilidad',
  memoria: 'Memoria',
  probadores: 'Confianza',
  calidad: 'Calidad',
  compatibilidad: 'GPU',
};
const FACTOR_ICONS = {
  rendimiento: 'gauge',
  fidelidad: 'image',
  estabilidad: 'shield',
  memoria: 'ram',
  probadores: 'users',
  calidad: 'trophy',
  compatibilidad: 'cpu',
};

function factorChipsHtml(item, { icons = false } = {}) {
  const factors = item && Array.isArray(item.factors) ? item.factors : [];
  return factors.map((f) => {
    const available = f.available && f.score != null;
    const scoreText = available ? String(Math.round(f.score)) : '—';
    const title = `${f.label} (${f.weight} % de la nota): ${available ? `${scoreText}/100` : 'sin datos'} · ${f.value}. ${f.detail}`;
    return `<span class="rf-chip ${available ? '' : 'is-na'}${f.neutral ? ' is-neutral' : ''}" title="${esc(title)}">${icons ? icon(FACTOR_ICONS[f.key] || 'info') : ''}<span class="rf-name">${esc(FACTOR_LABELS[f.key] || f.label)}</span> <strong>${esc(scoreText)}</strong></span>`;
  }).join('');
}

function factorGridHtml(item) {
  const factors = item && Array.isArray(item.factors) ? item.factors : [];
  return `<div class="factor-grid">${factors.map((f) => {
    const available = f.available && f.score != null;
    const pct = available ? Math.max(0, Math.min(100, Math.round(f.score))) : 0;
    return `
      <div class="factor-item ${available ? '' : 'is-na'}${f.neutral ? ' is-neutral' : ''}" data-factor="${esc(f.key)}" title="${esc(f.detail)}">
        <div class="factor-head">
          <span class="factor-label">${icon(FACTOR_ICONS[f.key] || 'info')}${esc(f.label)}</span>
          <span class="factor-weight">${esc(String(f.weight))} %</span>
        </div>
        <div class="factor-value-row">
          <strong class="factor-score">${available ? Math.round(f.score) : '—'}<small>/100</small></strong>
          <span class="factor-value">${esc(f.value)}</span>
        </div>
        <div class="factor-bar"><i style="width:${pct}%"></i></div>
        <div class="factor-detail">${esc(f.detail)}</div>
      </div>`;
  }).join('')}</div>`;
}

/* --------------------------------------------------------------------------
   Actualizaciones de ports (versiones y notas de cada release)
   -------------------------------------------------------------------------- */
function updateOf(p) {
  return (p && p.update) || null;
}

function hasUpdate(p) {
  const u = updateOf(p);
  return Boolean(u && u.updateAvailable && u.latestVersion);
}

/** Versión instalada del port (detectada en la carpeta o registrada al instalar). */
function versionOfPort(p) {
  const u = updateOf(p);
  if (u && u.currentVersion) return u.currentVersion;
  if (p && p.installedVersion) return String(p.installedVersion).replace(/^v/i, '');
  return '';
}

function updateBadge(p, short = false) {
  if (!hasUpdate(p)) return '';
  const u = updateOf(p);
  return `<span class="badge update" title="Hay una versión nueva disponible">${icon('sparkles')} ${short ? `v${esc(u.latestVersion)}` : `Nueva versión v${esc(u.latestVersion)}`}</span>`;
}

function installBusy(portId) {
  return UI.installing.has(portId);
}

function canUpdatePort(p) {
  const u = updateOf(p);
  return Boolean(hasUpdate(p) && u && u.canAutoUpdate);
}

function updateButtonsHtml(p, { className = 'sm' } = {}) {
  if (!p || !p.installed) return '';
  const u = updateOf(p);
  if (!u) return '';
  const parts = [];
  const update = hasUpdate(p);
  const busy = installBusy(p.id);
  if (update && u.canAutoUpdate) {
    parts.push(`<button class="btn primary ${className} update-btn" data-action="update-port" data-id="${esc(p.id)}" ${busy ? 'disabled' : ''}>${icon('download')} ${busy ? 'Actualizando…' : 'Actualizar'}</button>`);
  } else if (update) {
    parts.push(`<button class="btn primary ${className} update-btn" data-action="show-update" data-id="${esc(p.id)}">${icon('file')} Ver novedades</button>`);
  }
  if (u.latestVersion) {
    const label = update && u.canAutoUpdate ? 'Novedades' : (update ? 'Detalles' : 'Novedades');
    const cls = update && !u.canAutoUpdate ? 'ghost' : (update ? '' : 'ghost');
    if (cls !== 'ghost' || !update) {
      parts.push(`<button class="btn ${cls} ${className}" data-action="show-update" data-id="${esc(p.id)}" title="Ver notas de ${esc(verLabel(u.latestVersion))}">${icon('file')} ${label}</button>`);
    }
  }
  return parts.join('');
}

function activeConsole() {
  return (S.consoles || []).find((c) => c.id === S.settings.console) || { id: 'series-s', name: 'Series S', tagline: 'Más FPS', desc: '' };
}

/* --------------------------------------------------------------------------
   Toasts, confirmaciones y modales
   -------------------------------------------------------------------------- */
function toast(message, type = 'info', ms = 3800, { raw = false } = {}) {
  const root = document.getElementById('toast-root');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const ico = type === 'ok' ? 'check' : type === 'err' ? 'alert' : 'info';
  // Los mensajes dinámicos (errores del backend, rutas…) no deben pasar por el
  // traductor automático del DOM, que podría traducir fragmentos sueltos.
  el.innerHTML = `${icon(ico)}<div${raw ? ' translate="no" data-i18n-skip' : ''}>${esc(message)}</div>`;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 260);
  }, ms);
}

/** Toast de error para textos dinámicos: traduce si hay plantilla y no deja que el DOM lo altere. */
function toastError(message, ms = 5200) {
  const raw = String(message == null ? '' : message);
  const translated = window.PaddockI18n ? window.PaddockI18n.t(raw) : raw;
  toast(translated, 'err', ms, { raw: true });
}

let modalFocusReturn = null;

/** Aísla el fondo (nav, vista, controles de ventana) mientras hay un modal abierto. */
function setModalBackgroundInert(inert) {
  const targets = [
    document.getElementById('app'),
    document.querySelector('.window-controls'),
    document.getElementById('install-dock'),
  ];
  for (const el of targets) {
    if (!el) continue;
    if (inert) {
      el.setAttribute('inert', '');
      el.setAttribute('aria-hidden', 'true');
    } else {
      el.removeAttribute('inert');
      el.removeAttribute('aria-hidden');
    }
  }
}

/** Selector estable para devolver el foco al mismo control tras repintar un modal. */
function modalFocusKey(el) {
  if (!el || el.nodeType !== 1) return '';
  const escAttr = (value) => {
    const s = String(value == null ? '' : value);
    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(s);
    return s.replace(/["\\]/g, '\\$&');
  };
  if (el.id) return `#${escAttr(el.id)}`;
  const attrs = ['data-modal-action', 'data-ed-action', 'data-id', 'data-tab', 'data-filter', 'data-category', 'data-action', 'data-section', 'data-language', 'data-pw-source', 'data-save-id'];
  const parts = [];
  for (const name of attrs) {
    if (el.hasAttribute(name)) parts.push(`[${name}="${escAttr(el.getAttribute(name))}"]`);
  }
  if (parts.length) return parts.join('');
  if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') {
    if (el.name) return `${el.tagName.toLowerCase()}[name="${escAttr(el.name)}"]`;
  }
  return '';
}

function openModal(html, meta = {}) {
  const root = document.getElementById('modal-root');
  const hadModal = Boolean(UI.modal);
  const activeBefore = document.activeElement;
  const focusKey = hadModal && activeBefore && root.contains(activeBefore) ? modalFocusKey(activeBefore) : '';
  if (!hadModal) {
    modalFocusReturn = activeBefore && activeBefore !== document.body ? activeBefore : null;
  }
  UI.modalSeq = (UI.modalSeq || 0) + 1;
  root.innerHTML = `<div class="modal-backdrop" data-modal-backdrop>${html}</div>`;
  UI.modal = { ...meta, token: UI.modalSeq };
  setModalBackgroundInert(true);
  const box = root.querySelector('.modal');
  if (box) {
    // Nombre accesible para lectores de pantalla a partir del primer encabezado.
    if (!box.hasAttribute('aria-label') && !box.hasAttribute('aria-labelledby')) {
      const heading = box.querySelector('h1, h2, h3, h4, [data-modal-title]');
      if (heading) {
        if (!heading.id) heading.id = `paddock-modal-title-${UI.modalSeq}`;
        box.setAttribute('aria-labelledby', heading.id);
      } else {
        box.setAttribute('aria-label', 'Paddock');
      }
    }
    if (!box.hasAttribute('tabindex')) box.setAttribute('tabindex', '-1');
    let restored = null;
    if (focusKey) {
      try { restored = root.querySelector(focusKey); } catch { restored = null; }
    }
    if (restored) {
      try { restored.focus({ preventScroll: true }); } catch { /* ignorar */ }
    } else if (!hadModal || !root.contains(document.activeElement)) {
      const focusable = box.querySelector('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [autofocus]');
      try { (focusable || box).focus({ preventScroll: true }); } catch { /* ignorar */ }
    }
  }
}
function closeModal() {
  const root = document.getElementById('modal-root');
  const wasOpen = Boolean(UI.modal);
  root.innerHTML = '';
  UI.modal = null;
  UI.editor = null;
  UI.updateNotes = null;
  // Invalida operaciones asíncronas pendientes de modales cerrados.
  UI.mods.detail = null;
  UI.saves.import = null;
  UI.saves.backups = null;
  setModalBackgroundInert(false);
  if (wasOpen && modalFocusReturn && document.contains(modalFocusReturn)) {
    try { modalFocusReturn.focus({ preventScroll: true }); } catch { /* ignorar */ }
  }
  modalFocusReturn = null;
}

function openConfirm({ title, message, confirmLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = false, onConfirm, onCancel }) {
  openModal(`
    <div class="modal" role="dialog" aria-modal="true">
      <div class="modal-head"><h3>${esc(title)}</h3></div>
      <div class="modal-body"><p class="confirm-msg">${message}</p></div>
      <div class="modal-foot">
        <button class="btn ghost" data-modal-action="close">${esc(cancelLabel)}</button>
        <button class="btn ${danger ? 'danger-solid' : 'primary'}" data-modal-action="confirm">${esc(confirmLabel)}</button>
      </div>
    </div>`, { type: 'confirm', onConfirm, onCancel });
}

/** ¿El editor de port tiene cambios sin guardar respecto a su estado inicial? */
function editorDirty() {
  const ed = UI.editor;
  if (!ed || !ed.initialPayload) return false;
  try {
    return JSON.stringify(editorPayload()) !== ed.initialPayload;
  } catch {
    return false;
  }
}

/** Cierra el modal actual respetando cancelaciones (confirmaciones con onCancel y editor con cambios). */
function modalCancel() {
  const meta = UI.modal;
  if (!meta) return;
  if (meta.type === 'confirm' && typeof meta.onCancel === 'function') {
    const ed = UI.editor;
    const cb = meta.onCancel;
    closeModal();
    if (ed) UI.editor = ed;
    try { const r = cb(); if (r && typeof r.catch === 'function') r.catch(() => {}); } catch { /* ignorar */ }
    return;
  }
  if (meta.type === 'editor' && editorDirty()) {
    openConfirm({
      title: '¿Descartar los cambios?',
      message: 'Hay cambios sin guardar en la configuración de este port. Si los descartas se perderán.',
      confirmLabel: 'Descartar cambios',
      danger: true,
      onConfirm: () => { closeModal(); },
      onCancel: () => { if (UI.editor) renderEditorModal(); },
    });
    return;
  }
  closeModal();
}

function openErrorModal({ title = 'No se pudo lanzar', errors = [], portId = null }) {
  const list = errors.map((e) => `<li>${esc(e)}</li>`).join('');
  openModal(`
    <div class="modal" role="dialog" aria-modal="true">
      <div class="modal-head">
        <div class="mono-badge sm" style="--c1:#fb7185;--c2:#f97316">!</div>
        <div><h3>${esc(title)}</h3><p>Revisa esto y vuelve a intentarlo:</p></div>
      </div>
      <div class="modal-body"><ul class="confirm-msg" style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px">${list}</ul></div>
      <div class="modal-foot">
        <button class="btn ghost" data-modal-action="close">Cerrar</button>
        ${portId ? `<button class="btn primary" data-modal-action="edit-port" data-id="${esc(portId)}">${icon('edit')} Editar este port</button>` : ''}
        <button class="btn" data-modal-action="go-settings">${icon('settings')} Ir a Ajustes</button>
      </div>
    </div>`, { type: 'error' });
}

/* --------------------------------------------------------------------------
   Tema
   -------------------------------------------------------------------------- */
function applyTheme() {
  if (!S) return;
  const lang = S.settings.language === 'es' ? 'es' : 'en';
  document.documentElement.dataset.theme = S.settings.theme;
  document.documentElement.dataset.accent = S.settings.accent;
  document.documentElement.lang = lang;
  if (window.PaddockI18n) window.PaddockI18n.setLanguage(lang);
}

/* Controles propios de la ventana (minimizar / maximizar / cerrar) */
const WIN_ICONS = {
  maximize: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><rect x="3.5" y="3.5" width="9" height="9" rx="1"/></svg>',
  restore: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true"><rect x="3.2" y="5" width="7.8" height="7.8" rx="1"/><path d="M5.5 5V3.8a1 1 0 0 1 1-1h5.8a1 1 0 0 1 1 1v5.8a1 1 0 0 1-1 1H11"/></svg>',
};

function updateWinMaxButton(maximized) {
  const btn = document.getElementById('win-max');
  if (!btn) return;
  btn.innerHTML = maximized ? WIN_ICONS.restore : WIN_ICONS.maximize;
  const label = maximized ? 'Restaurar' : 'Maximizar';
  btn.title = label;
  btn.setAttribute('aria-label', label);
}

function initWindowControls() {
  document.querySelectorAll('[data-win]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.dataset.win;
      try {
        if (action === 'minimize') {
          await api('window:minimize');
        } else if (action === 'maximize') {
          const res = await api('window:toggle-maximize');
          if (res && typeof res.maximized === 'boolean') updateWinMaxButton(res.maximized);
        } else if (action === 'close') {
          await api('window:close');
        }
      } catch {
        /* sin ventana que controlar */
      }
    });
  });
  api('window:is-maximized')
    .then((res) => updateWinMaxButton(Boolean(res && res.maximized)))
    .catch(() => {});
}

/* --------------------------------------------------------------------------
   Navegación y estructura
   -------------------------------------------------------------------------- */
function renderChrome() {
  document.querySelectorAll('.nav-item').forEach((el) => {
    const isActive = el.dataset.nav === UI.view;
    el.classList.toggle('active', isActive);
    if (isActive) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  updateGlobalInstallDock();
  const count = document.getElementById('nav-ports-count');
  if (count) count.textContent = String(S.ports.length);
  const runningDot = document.getElementById('nav-running-dot');
  if (runningDot) runningDot.hidden = !S.activeRun;

  const game = S.game;
  const active = S.activeRun || null;
  const side = document.getElementById('side-status');
  if (side) {
    if (active) {
      side.innerHTML = `
        <div class="side-card-row"><span class="dot live"></span>En ejecución</div>
        <div class="side-card-title" translate="no">${esc(active.portName)}</div>
        <div class="side-card-sub">${esc(game.name)} · <span data-since="${esc(active.startedAt)}">00:00:00</span></div>`;
    } else {
      const activePort = portById(S.activePortId);
      const consoleName = activeConsole().name;
      side.innerHTML = `
        <div class="side-card-row"><span class="dot ${game.exists ? 'ok' : 'warn'}"></span>${game.exists ? 'Juego detectado' : 'Juego sin configurar'}</div>
        <div class="side-card-title" translate="no">${esc(game.name)}</div>
        <div class="side-card-sub">${activePort && activePort.installed ? `${esc(activePort.name)} · Perfil ${esc(consoleName)}` : 'Sin port instalado · instala o ubica uno'}</div>`;
    }
  }
  const foot = document.getElementById('side-foot');
  if (foot) foot.textContent = `Paddock ${S.app.version} · Windows`;
}

function go(view) {
  if (!['home', 'ports', 'catalog', 'mods', 'pc', 'portwatch', 'saves', 'history', 'settings'].includes(view)) return;
  UI.view = view;
  UI.keepScroll = false;
  UI.pendingStateRender = false;
  stopLogPolling();
  if (view === 'pc') {
    // Al entrar en Mi PC se parte de las opciones recomendadas para este equipo.
    resetPcEstimates();
  }
  if (view === 'ports') {
    // Al entrar en Mis ports se muestran primero los instalados (o los pendientes si no hay).
    if (!UI.ports) UI.ports = { tab: null };
    UI.ports.tab = null;
  }
  if (view === 'saves') {
    // Al entrar en Partidas se vuelve a inspeccionar el disco (pueden haber cambiado).
    UI.saves.data = null;
    UI.saves.error = null;
  }
  if (view === 'mods') {
    // Al entrar en Mods se vuelve a leer el estado de los ports y la biblioteca.
    UI.mods.data = null;
    UI.mods.error = null;
    UI.mods.library = null;
    UI.mods.libraryFor = null;
    UI.mods.libError = null;
    UI.mods.detail = null;
    UI.mods.libLoading = false;
  }
  render();
  const main = document.getElementById('main');
  if (main) main.scrollTop = 0;
  if (view === 'history') startLogPolling();
}

/** Captura el campo enfocado de la vista para no perder foco/lo escrito al repintar. */
function captureActiveField(view) {
  const active = document.activeElement;
  if (!view || !active || !view.contains(active)) return null;
  if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) return null;
  if (active.type && ['checkbox', 'radio', 'button', 'submit', 'file'].includes(active.type)) return null;
  if (!active.id) return null;
  return {
    id: active.id,
    value: active.tagName === 'SELECT' ? null : active.value,
    start: typeof active.selectionStart === 'number' ? active.selectionStart : null,
    end: typeof active.selectionEnd === 'number' ? active.selectionEnd : null,
  };
}

/** Conserva todos los campos de texto del formulario Juego que tengan cambios sin guardar. */
function captureGameFields(view) {
  if (!view || UI.view !== 'settings') return [];
  const fields = [];
  view.querySelectorAll('[data-game-field]').forEach((el) => {
    if (el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA') return;
    const saved = S.game[el.dataset.gameField];
    if (el.value !== String(saved == null ? '' : saved)) {
      fields.push({ id: el.dataset.gameField, value: el.value });
    }
  });
  return fields;
}

function restoreGameFields(draft) {
  if (!Array.isArray(draft) || !draft.length) return;
  for (const item of draft) {
    const id = item.id === 'name' ? 'game-name' : item.id === 'folder' ? 'game-folder' : item.id === 'exe' ? 'game-exe' : item.id === 'extraArgs' ? 'game-extra' : '';
    const el = id ? document.getElementById(id) : null;
    if (el) el.value = item.value;
  }
}

function restoreActiveField(view, snap) {
  if (!view || !snap) return;
  const el = document.getElementById(snap.id);
  if (!el || !view.contains(el)) return;
  if (snap.value != null && 'value' in el && el.value !== snap.value) el.value = snap.value;
  try { el.focus({ preventScroll: true }); } catch { /* ignorar */ }
  if (snap.start != null && typeof el.setSelectionRange === 'function') {
    try { el.setSelectionRange(snap.start, snap.end == null ? snap.start : snap.end); } catch { /* algunos tipos no lo permiten */ }
  }
}

/** Captura el botón/pestaña enfocado dentro de la vista para conservarlo al repintar. */
function captureActiveControl(view) {
  const active = document.activeElement;
  if (!view || !active || !view.contains(active)) return '';
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName)) return '';
  return modalFocusKey(active);
}

function restoreActiveControl(view, key) {
  if (!view || !key) return;
  let el = null;
  try { el = view.querySelector(key); } catch { el = null; }
  if (!el) return;
  try { el.focus({ preventScroll: true }); } catch { /* ignorar */ }
}

/** ¿El usuario está escribiendo en un campo de la vista (no en un modal)? */
function isEditingInView() {
  const active = document.activeElement;
  if (!active || !active.closest || !active.closest('#view')) return false;
  if (active.tagName === 'TEXTAREA') return true;
  if (active.tagName === 'INPUT') {
    return !['checkbox', 'radio', 'button', 'submit', 'file'].includes(String(active.type || 'text').toLowerCase());
  }
  return false;
}

function render() {
  if (!S) return;
  applyTheme();
  renderChrome();
  const main = document.getElementById('main');
  const scrollTop = UI.keepScroll && main ? main.scrollTop : 0;
  const view = document.getElementById('view');
  const activeSnap = captureActiveField(view);
  const controlSnap = captureActiveControl(view);
  const gameDraft = UI.skipGameDraft ? [] : captureGameFields(view);
  UI.skipGameDraft = false;
  let html = '';
  switch (UI.view) {
    case 'ports': html = renderPorts(); break;
    case 'catalog': html = renderCatalog(); break;
    case 'mods': html = renderMods(); break;
    case 'pc': html = renderPc(); break;
    case 'portwatch': html = renderPortwatch(); break;
    case 'saves': html = renderSaves(); break;
    case 'history': html = renderHistory(); break;
    case 'settings': html = renderSettings(); break;
    default: html = renderHome();
  }
  view.innerHTML = html;
  restoreGameFields(gameDraft);
  if (main) main.scrollTop = scrollTop;
  UI.keepScroll = false;
  if (activeSnap) restoreActiveField(view, activeSnap);
  else restoreActiveControl(view, controlSnap);
  afterRender();
}

function afterRender() {
  if (UI.view === 'home') schedulePreview();
  if (UI.view === 'history') refreshLog();
  if (UI.view === 'pc') ensureEstimates();
  if (UI.view === 'saves') loadSavesOverview();
  if (UI.view === 'mods') ensureModsLoaded();
}

/* --------------------------------------------------------------------------
   Vista: Inicio
   -------------------------------------------------------------------------- */
function renderHero() {
  const g = S.game;
  const consoles = S.consoles || [];
  const current = activeConsole();
  const activePort = portById(S.activePortId);
  const run = S.activeRun;
  const playBlocked = activePort ? portPlayBlocked(activePort.id) : '';
  const canPlay = Boolean(activePort && activePort.installed && g.exists && !run && !playBlocked);

  const seg = consoles.map((c) => `
    <button class="seg-btn ${c.id === current.id ? 'active' : ''}" data-action="set-console" data-console="${esc(c.id)}">
      <strong>${esc(c.name)}</strong><span>${esc(c.tagline)}</span>
    </button>`).join('');

  let actions;
  if (run) {
    actions = `
      <div class="hero-running">
        <div>
          <div class="live-label"><span class="dot live"></span>En ejecución</div>
          <div class="live-port">${esc(run.portName)}</div>
        </div>
        <div class="live-time" data-since="${esc(run.startedAt)}">00:00:00</div>
        <button class="btn danger-solid" data-action="stop-run">${icon('stop')} Detener</button>
      </div>`;
  } else {
    actions = `
      <button class="btn primary btn-play" data-action="play" data-id="${esc(S.activePortId || '')}" ${canPlay ? '' : 'disabled'}>
        ${icon('play')} JUGAR
      </button>
      ${activePort
    ? `<button class="btn" style="background:rgba(8,10,24,.5);border-color:rgba(255,255,255,.18);color:#f1f5f9" data-action="edit-port" data-id="${esc(activePort.id)}">${icon('edit')} Configurar ${esc(activePort.name)}</button>`
    : `<button class="btn" style="background:rgba(8,10,24,.5);border-color:rgba(255,255,255,.18);color:#f1f5f9" data-action="go-catalog">${icon('download')} Instalar un port</button>`}`;
  }

  const hint = run
    ? 'Ciérralo cuando quieras desde aquí o desde la propia ventana del juego.'
    : (canPlay
      ? `Se lanzará ${esc(activePort.name)} con el perfil ${esc(current.name)} y el juego ${esc(g.name)}.`
      : (playBlocked === 'installing'
        ? `Espera a que termine la instalación o actualización de ${esc(activePort.name)} para poder lanzarlo.`
        : (playBlocked === 'mods'
          ? `Espera a que termine la operación de mods de ${esc(activePort.name)} para poder lanzarlo.`
          : (!g.exists
            ? 'Falta indicar dónde está el juego. Configúralo en Ajustes para poder jugar.'
            : (!activePort
              ? 'Todavía no tienes ningún port instalado. En las tarjetas de abajo puedes instalar uno, compilarlo o ubicar su carpeta.'
              : `${esc(activePort.name)} no está instalado: no se puede usar hasta que lo instales o ubiques su carpeta.`)))));

  return `
    <section class="hero">
      <div class="hero-art"></div>
      <div class="hero-content">
        <div class="hero-eyebrow">${icon('sparkles')} Tu launcher de ports para GTA VI</div>
        <h1 class="hero-title" translate="no">${esc(g.name)}</h1>
        <div class="hero-meta">
          <span class="meta-chip ${g.exists ? 'ok' : 'bad'}">${icon(g.exists ? 'check' : 'alert')} ${g.exists ? esc(g.exeName) : 'Ejecutable del juego sin configurar'}</span>
          ${g.folder ? `<span class="meta-chip path" title="${esc(g.folder)}" translate="no">${icon('folder')} ${esc(g.folder)}</span>` : ''}
        </div>
        <div class="hero-controls">
          <div class="segmented" role="group" aria-label="Perfil de consola">${seg}</div>
          <p class="hero-hint">${esc(current.desc)}</p>
        </div>
        <div class="hero-actions">${actions}</div>
        <p class="hero-hint" style="margin-top:0">${hint}</p>
      </div>
      ${activePort ? `
      <div class="hero-port">
        <div class="hero-port-label">PORT SELECCIONADO</div>
        <div class="hero-port-row">
          ${portIconHtml(activePort)}
          <div style="min-width:0">
            <div class="hero-port-name" translate="no">${esc(activePort.name)}</div>
            <div class="hero-port-sub">${esc(activePort.tagline || 'Port personalizado')}</div>
          </div>
        </div>
        <div class="status ${activePort.installed ? 'ok' : 'warn'}"><span class="dot ${activePort.installed ? 'ok' : 'warn'}"></span>${activePort.installed ? 'Instalado y listo' : 'No instalado: ubica su carpeta'}</div>
        <button class="btn sm" data-action="edit-port" data-id="${esc(activePort.id)}">${icon('edit')} Cambiar configuración</button>
      </div>` : ''}
    </section>`;
}

function portPlayBlocked(portId) {
  if (UI.installing && UI.installing.has(portId)) return 'installing';
  if (UI.mods && UI.mods.busy && UI.mods.busy.portId === portId) return 'mods';
  return '';
}

function playDisabledAttr(portId) {
  const reason = portPlayBlocked(portId);
  if (!reason) return '';
  const title = reason === 'installing' ? 'Espera a que termine la instalación o actualización' : 'Espera a que termine la operación de mods';
  return `disabled title="${title}"`;
}

/** Acción principal para un port que no está instalado. */
function missingPortAction(p, { small = true, installing = false } = {}) {
  const cls = `btn ${small ? 'sm' : ''} primary`;
  if (p.download) {
    return `<button class="${cls}" data-action="install-port" data-id="${esc(p.id)}" ${installing ? 'disabled' : ''}>${icon('download')} ${installing ? 'Instalando…' : 'Instalar'}</button>`;
  }
  if (p.build) {
    return `<button class="btn ${small ? 'sm' : ''}" data-action="show-build" data-id="${esc(p.id)}">${icon('terminal')} Cómo instalarlo</button>`;
  }
  return `<button class="btn ${small ? 'sm' : ''}" data-action="edit-port" data-id="${esc(p.id)}">${icon('folder')} Ubicar carpeta</button>`;
}

function renderPortCard(p) {
  const active = p.isActive;
  const installed = p.installed;
  const installing = UI.installing.has(p.id);
  const showProgress = installing || UI.installProgress[p.id] || UI.installErrors[p.id];
  const statusText = installed ? 'Instalado' : 'No instalado';
  const statusCls = installed ? 'ok' : 'warn';
  const upd = updateOf(p);
  const rootAttrs = `data-port-id="${esc(p.id)}" data-id="${esc(p.id)}"` + (installed
    ? ` title="Usar ${esc(p.name)} al pulsar Jugar"`
    : ` title="${esc(p.name)} no está instalado"`);
  const selectBtn = installed && !active
    ? `<button class="btn sm" data-action="select-port" data-id="${esc(p.id)}" title="Usar ${esc(p.name)} al pulsar Jugar">Usar</button>`
    : '';
  const notesBtn = installed && upd && upd.latestVersion
    ? `<button class="icon-btn" title="Ver novedades de v${esc(upd.latestVersion)}" aria-label="Ver novedades de v${esc(upd.latestVersion)}" data-action="show-update" data-id="${esc(p.id)}">${icon('file')}</button>`
    : '';
  const updateAction = installed && hasUpdate(p)
    ? (canUpdatePort(p)
      ? `<button class="btn sm update-btn" data-action="update-port" data-id="${esc(p.id)}" ${installing ? 'disabled' : ''}>${icon('download')} ${installing ? 'Actualizando…' : 'Actualizar'}</button>`
      : `<button class="btn sm update-btn" data-action="show-update" data-id="${esc(p.id)}">${icon('file')} Novedades</button>`)
    : '';
  return `
    <article class="port-card ${active ? 'active' : ''} ${hasUpdate(p) ? 'has-update' : ''} ${installed ? '' : 'missing'}" ${rootAttrs}>
      <div class="port-card-top">
        ${portIconHtml(p)}
        <div class="port-card-titles">
          <div class="port-name" translate="no">${esc(p.name)}</div>
          <div class="port-tagline">${esc(p.tagline || 'Port personalizado')}</div>
        </div>
        <div class="port-card-flags">
          ${active ? `<span class="badge active">${icon('check')} Activo</span>` : ''}
          ${hasUpdate(p) ? `<span class="badge update" title="Hay una versión nueva disponible">${icon('sparkles')} v${esc(upd.latestVersion)}</span>` : ''}
        </div>
      </div>
      <p class="port-desc">${esc(p.description || 'Sin descripción.')}</p>
      ${showProgress ? `<div class="card-install">${renderInstallBox(p.id)}</div>` : ''}
      <div class="port-card-foot">
        <span class="status ${statusCls}"><span class="dot"></span>${esc(statusText)}</span>
        ${playtimeBadge(p)}
        <span class="port-card-actions">
          ${selectBtn}
          ${updateAction}
          ${notesBtn}
          ${installed ? '' : missingPortAction(p, { small: true, installing })}
          <button class="btn sm" data-action="edit-port" data-id="${esc(p.id)}" title="Configuración de ${esc(p.name)}">${icon('edit')} Configuración</button>
        </span>
      </div>
    </article>`;
}

function renderBestBanner() {
  const adv = S.advisor;
  if (!adv || !adv.ready) {
    return `
      <div class="best-banner analyzing">
        <div class="best-left">
          <div class="best-kicker">${icon('cpu')} Analizando tu PC…</div>
          <div class="best-sub">Estamos detectando tu GPU, VRAM, CPU y pantalla para recomendarte el mejor port y estimar FPS.</div>
        </div>
      </div>`;
  }
  const best = adv.ranking[0];
  if (!best) return '';
  const port = portById(best.portId);
  if (!port) return '';
  const est = adv.bestEstimate;
  const rec = adv.recommended;
  const action = port.installed
    ? `<button class="btn primary sm" data-action="play" data-id="${esc(port.id)}" ${playDisabledAttr(port.id)}>${icon('play')} Jugar con ${esc(port.name)}</button>`
    : missingPortAction(port, { small: true, installing: UI.installing.has(port.id) });
  const scoreNote = `${best.score}/100 · media ponderada de ${best.factors ? best.factors.filter((f) => f.available && f.score != null).length : 0} factores con datos`;
  return `
    <div class="best-banner">
      <div class="best-left">
        <div class="best-kicker">${icon('trophy')} Mejor port para tu PC ahora mismo</div>
        <div class="best-main">
          ${portIconHtml(port, 'lg')}
          <div class="best-titles">
            <div class="best-name"><span translate="no">${esc(port.name)}</span> <span class="best-grade">${esc(best.grade)}</span></div>
            <div class="best-sub">${(best.reasons || []).slice(0, 2).map((r) => `<span>${esc(r)}</span>`).join(' · ')}</div>
          </div>
          <div class="best-score ${scoreTone(best.score)}" title="${esc(scoreNote)}"><strong>${best.score}</strong><small>/100</small></div>
        </div>
        ${best.factors ? `<div class="best-factors" aria-label="Desglose de la nota">${factorChipsHtml(best, { icons: true })}</div>` : ''}
      </div>
      <div class="best-right">
        <div class="best-fps">
          <span class="best-fps-value">${icon('bolt')} ≈ ${est ? est.fps : '—'} fps</span>
          <span class="best-fps-label">reales estimados sin Frame Generation · ${esc(optionsSummary(rec, true))}</span>
        </div>
        <div class="best-actions">
          ${action}
          <button class="btn sm" data-action="go-pc">${icon('cpu')} Ver ranking y desglose</button>
        </div>
      </div>
    </div>`;
}

function renderPreviewPanel() {
  return `
    <section class="card home-pv-card">
      <div class="home-card-head">
        <span class="home-card-ico">${icon('terminal')}</span>
        <div class="home-card-headtext">
          <div class="card-title">Así se lanzará</div>
          <p class="preview-hint">Esta es la orden exacta que ejecutará Paddock. Se actualiza al cambiar de port, de perfil o de configuración.</p>
        </div>
      </div>
      <div class="preview-box">
        <div class="preview-top">
          <span class="preview-label">Línea de comandos</span>
          <span class="spacer"></span>
          <button class="preview-copy" data-action="copy-preview">${icon('copy')} Copiar</button>
        </div>
        <div class="preview-cmd" id="pv-cmd">Calculando…</div>
        <div class="preview-env" id="pv-env" hidden></div>
        <div class="preview-errors" id="pv-errors" hidden></div>
        <div class="preview-meta" id="pv-meta"></div>
      </div>
    </section>`;
}

function verLabel(v) {
  const clean = String(v == null ? '' : v).replace(/^v/i, '');
  return clean ? `v${clean}` : '?';
}

function renderUpdatesNotice() {
  const ups = S.ports.filter((p) => p.installed && hasUpdate(p));
  if (!ups.length) return '';
  return `
    <div class="updates-banner" role="status">
      <span class="updates-banner-ico">${icon('sparkles')}</span>
      <div class="grow">
        <strong>${ups.length === 1 ? 'Hay una versión nueva disponible' : `Hay ${ups.length} versiones nuevas disponibles`}</strong>
        ${ups.filter(canUpdatePort).length > 1 ? `<button class="btn sm update-btn update-all-btn" data-action="update-all" ${ups.some((p) => installBusy(p.id)) ? 'disabled' : ''}>${icon('download')} Actualizar todo</button>` : ''}
        ${ups.map((p) => {
          const u = updateOf(p);
          const busy = installBusy(p.id);
          return `<div class="updates-banner-row">
            <span class="upd-name" translate="no">${esc(p.name)}</span>
            <span class="upd-ver">${esc(verLabel(u.currentVersion))} → ${esc(verLabel(u.latestVersion))}</span>
            ${u.canAutoUpdate
    ? `<button class="btn primary sm" data-action="update-port" data-id="${esc(p.id)}" ${busy ? 'disabled' : ''}>${icon('download')} ${busy ? 'Actualizando…' : 'Actualizar'}</button>`
    : ''}
            <button class="btn sm" data-action="show-update" data-id="${esc(p.id)}">${icon('file')} Ver novedades</button>
          </div>`;
        }).join('')}
      </div>
    </div>`;
}

function renderPlaytimeList() {
  const ports = S.ports.slice().sort((a, b) => {
    const da = playtimeOf(a.id);
    const db = playtimeOf(b.id);
    const d = (db.seconds + db.sessions * 60) - (da.seconds + da.sessions * 60);
    return d || a.name.localeCompare(b.name);
  });
  if (!ports.length) return '';
  const showAll = Boolean(UI.home && UI.home.playtimeAll);
  const isPlayed = (p) => {
    const pt = playtimeOf(p.id);
    return pt.seconds > 0 || pt.sessions > 0 || Boolean(S.activeRun && S.activeRun.portId === p.id);
  };
  const played = ports.filter(isPlayed);
  const hiddenCount = ports.length - played.length;
  const rows = ports.map((p) => {
    const pt = playtimeOf(p.id);
    const live = Boolean(S.activeRun && S.activeRun.portId === p.id);
    const hide = !showAll && !isPlayed(p);
    return `<div class="playtime-row ${pt.seconds > 0 || live ? '' : 'zero'}" ${hide ? 'hidden' : ''}>
      <span class="playtime-name" translate="no">${esc(p.name)}</span>
      <span class="playtime-sessions">${pt.sessions ? `${pt.sessions} ${pt.sessions === 1 ? 'sesión' : 'sesiones'}` : 'sin partidas'}</span>
      <span class="playtime-val">${esc(fmtPlaytime(pt.seconds))}${playtimeLiveHtml(p.id)}</span>
    </div>`;
  }).join('');
  return `
    <div class="playtime-block">
      <div class="playtime-head">
        <span class="playtime-title">${icon('clock')} Horas jugadas por port</span>
        <span class="playtime-count">${ports.length} ports</span>
        ${hiddenCount ? `<button type="button" class="link-btn playtime-toggle" data-action="home-toggle-playtime">${showAll ? 'Solo con horas' : `Ver todos (${ports.length})`}</button>` : ''}
      </div>
      ${(!played.length && !showAll) ? '<div class="playtime-empty">Todavía no has jugado a ningún port.</div>' : ''}
      <div class="playtime-list ${showAll || !hiddenCount ? 'is-expanded' : ''}">${rows}</div>
    </div>`;
}

function renderSummaryCard() {
  const st = S.stats;
  const recent = S.history.slice(0, 3);
  return `
    <div class="home-side">
      <section class="card home-sum-card">
        <div class="home-card-head">
          <span class="home-card-ico">${icon('star')}</span>
          <div class="home-card-headtext"><div class="card-title">Resumen</div><p class="preview-hint">Tu actividad con los ports.</p></div>
        </div>
        <div class="stat-grid home-stat-grid">
          <div class="stat"><div class="stat-value">${st.totalRuns}</div><div class="stat-label">Partidas lanzadas</div></div>
          <div class="stat"><div class="stat-value">${esc(st.totalLabel || '0 s')}</div><div class="stat-label">Tiempo jugado</div></div>
          <div class="stat stat-wide"><div class="stat-value">${esc(st.favoritePortName || '—')}</div><div class="stat-label">Port más usado</div></div>
        </div>
        ${renderPlaytimeList()}
      </section>
      <section class="card home-recent-card">
        <div class="home-card-head">
          <span class="home-card-ico">${icon('clock')}</span>
          <div class="home-card-headtext"><div class="card-title">Últimas partidas</div></div>
          ${recent.length ? `<button type="button" class="link-btn home-recent-all" data-action="go-history">Ver historial ${icon('arrowRight')}</button>` : ''}
        </div>
        ${recent.length ? `<div class="mini-sessions">${recent.map((h) => {
    const info = statusInfo(h.status);
    const dur = h.status === 'running' ? `<span data-since-live="1" data-since="${esc(h.startedAt)}">en curso</span>` : fmtDuration(h.durationSec || 0);
    return `<button type="button" class="mini-session" data-action="open-session" data-id="${esc(h.id)}" title="Ver esta sesión en el historial">
            <span class="dot ${info.dot}"></span>
            <span class="ms-port">${esc(h.portName)}</span>
            <span class="ms-meta">${esc(fmtDate(h.startedAt))} · ${h.status === 'running' ? dur : (info.cls === 'ok' ? dur : esc(info.label))}</span>
            <span class="ms-go">${icon('arrowRight')}</span>
          </button>`;
  }).join('')}</div>` : '<div class="home-empty-note">Todavía no has lanzado ninguna partida. ¡Elige un port y pulsa JUGAR!</div>'}
      </section>
    </div>`;
}

function renderHome() {
  const g = S.game;
  const ports = S.ports;
  const installed = ports.filter((p) => p.installed);
  const installedCards = installed.map(renderPortCard).join('');
  const catalogCount = S.catalog ? S.catalog.length : 0;

  return `
    ${renderHero()}
    ${!g.exists ? `
      <div class="hero-banner">
        <div class="banner-text">${icon('alert')}<span>No encontramos el ejecutable del juego. Indica la carpeta donde está instalado GTA VI (la que contiene <code class="mono">game\\game_scarlett_master.exe</code>).</span></div>
        <button class="btn primary sm" data-action="go-settings">${icon('settings')} Configurar el juego</button>
      </div>` : ''}

    ${renderBestBanner()}

    ${renderUpdatesNotice()}

    <div class="block home-ports-block">
      <div class="block-head home-block-head">
        <div class="home-block-title">
          <h2>Tus ports instalados</h2>
          <span class="home-count-pill">${installed.length ? `${installed.length} ${installed.length === 1 ? 'listo' : 'listos'} para jugar` : 'Todavía no hay ninguno instalado'}</span>
        </div>
        <span class="home-block-hint">${installed.length ? 'Pulsa una tarjeta para elegir el port activo' : 'Explora el catálogo o añade un port que ya tengas'}</span>
        <span class="spacer"></span>
        <div class="home-block-actions">
          <button class="btn ghost sm" data-action="go-catalog">${icon('box')} Explorar catálogo (${catalogCount})</button>
          <button class="btn ghost sm" data-action="detect-ports">${icon('refresh')} Buscar instalados</button>
        </div>
      </div>
      ${installed.length
    ? `<div class="port-grid home-installed-grid">${installedCards}
         <div class="port-card add-card" role="button" tabindex="0" data-action="add-port">
           <span class="plus-circle">${icon('plus')}</span>
           <strong>Añadir un port propio</strong>
           <span>¿Otro fork o tu propia build? Añádelo con su carpeta y ejecutable.</span>
         </div>
       </div>`
    : `<div class="empty-state home-empty">
         ${icon('download')}
         <strong>Instala tu primer port</strong>
         <span>En el catálogo tienes ${catalogCount} ports: descarga los que se instalan solos o añade una carpeta que ya tengas. Los ports que no estén instalados no aparecen aquí para no llenar Inicio de ruido.</span>
         <div class="head-actions" style="justify-content:center;margin-top:6px">
           <button class="btn primary" data-action="go-catalog">${icon('box')} Ir al catálogo</button>
           <button class="btn" data-action="add-port">${icon('plus')} Añadir port propio</button>
         </div>
       </div>`}
    </div>

    <div class="home-bottom">
      ${renderPreviewPanel()}
      ${renderSummaryCard()}
    </div>`;
}

function schedulePreview(delay = 60) {
  clearTimeout(UI.previewTimer);
  UI.previewTimer = setTimeout(refreshPreview, delay);
}

async function refreshPreview() {
  const portId = S.activePortId;
  const seq = ++UI.previewSeq;
  const cmdEl = document.getElementById('pv-cmd');
  if (!cmdEl) return;
  const activePort = portId ? portById(portId) : null;
  if (!portId || !activePort || !activePort.installed) {
    cmdEl.textContent = 'Instala o elige un port para ver la orden de lanzamiento.';
    for (const id of ['pv-env', 'pv-errors']) {
      const el = document.getElementById(id);
      if (el) { el.hidden = true; el.innerHTML = ''; }
    }
    const meta = document.getElementById('pv-meta');
    if (meta) meta.innerHTML = '';
    return;
  }
  let res;
  try {
    res = await api('launch:preview', { portId, console: S.settings.console });
  } catch (err) {
    res = { ok: false, errors: [err.message], commandLine: '', envOverrides: [] };
  }
  if (seq !== UI.previewSeq) return;
  UI.preview = res;
  paintPreview(res, {
    cmd: document.getElementById('pv-cmd'),
    env: document.getElementById('pv-env'),
    errors: document.getElementById('pv-errors'),
    meta: document.getElementById('pv-meta'),
  });
}

function paintPreview(res, els) {
  if (!els.cmd) return;
  if (res.commandLine) {
    const exe = res.exe || '';
    let prefix = '';
    if (exe && res.commandLine.startsWith(exe)) prefix = exe;
    else if (exe && res.commandLine.startsWith(`"${exe}"`)) prefix = `"${exe}"`;
    else if (exe && res.commandLine.startsWith(`'${exe}'`)) prefix = `'${exe}'`;
    if (prefix) {
      els.cmd.innerHTML = `<span class="tok-cmd">${esc(prefix)}</span>${esc(res.commandLine.slice(prefix.length))}`;
    } else {
      els.cmd.textContent = res.commandLine;
    }
  } else {
    els.cmd.textContent = 'Completa la configuración para ver la orden de lanzamiento.';
  }
  if (els.meta) {
    const parts = [];
    if (res.cwd) parts.push(`<span>cwd: ${esc(res.cwd)}</span>`);
    if (res.console) parts.push(`<span>perfil: ${esc(res.console)}</span>`);
    els.meta.innerHTML = parts.join('');
  }
  if (els.env) {
    const envs = (res.envOverrides || []).filter((e) => e.label !== 'paddock');
    if (envs.length) {
      els.env.hidden = false;
      els.env.innerHTML = `<div class="env-label">${esc(t('Variables de entorno'))}</div>${envs.map((e) => `<div>${esc(e.name)}=${esc(e.value)}</div>`).join('')}`;
    } else {
      els.env.hidden = true;
      els.env.innerHTML = '';
    }
  }
  if (els.errors) {
    if (res.errors && res.errors.length) {
      els.errors.hidden = false;
      els.errors.innerHTML = res.errors.map((e) => `<div>${icon('alert')} ${esc(e)}</div>`).join('');
    } else {
      els.errors.hidden = true;
      els.errors.innerHTML = '';
    }
  }
}

/* --------------------------------------------------------------------------
   Vista: Mis ports
   -------------------------------------------------------------------------- */
function renderPortRow(p) {
  const sortedPresets = p.presets || [];
  const sourceLabel = p.source === 'builtin' ? 'Catálogo' : p.source === 'imported' ? 'Importado' : 'Personalizado';
  const installed = p.installed;
  const installing = UI.installing.has(p.id);
  const showProgress = installing || UI.installProgress[p.id] || UI.installErrors[p.id];
  const rank = rankFor(p.id);
  const upd = updateOf(p);
  const ver = versionOfPort(p);
  const pt = playtimeOf(p.id);
  const checked = Boolean(upd && upd.checked);

  const presetsHtml = sortedPresets.length ? `
    <div class="port-row-presets">
      ${sortedPresets.map((preset) => `<span class="preset-chip">${icon('sparkles')} ${esc(preset.label)}${p.presetApplied === preset.label ? ' · aplicado' : ''}</span>`).join('')}
    </div>` : '';

  let updateBadgeHtml = '';
  if (hasUpdate(p)) updateBadgeHtml = `<span class="badge update">${icon('sparkles')} Nueva versión ${esc(verLabel(upd.latestVersion))}</span>`;
  else if (installed && checked && upd.ok && upd.latestVersion && upd.versionKnown) updateBadgeHtml = `<span class="badge ok" title="Comprobado con GitHub">${icon('check')} Al día</span>`;
  else if (installed && checked && !upd.ok && upd.error) updateBadgeHtml = `<span class="badge warn" title="${esc(upd.error)}">${icon('alert')} Sin comprobar</span>`;

  let updateInfo = '';
  if (installed && upd) {
    if (hasUpdate(p)) {
      const offline = !upd.ok ? ` · <span class="upd-err">sin conexión con GitHub ahora mismo: ${esc(upd.error || 'error')}</span>` : '';
      updateInfo = `<div class="port-row-update available">${icon('sparkles')} <span>Versión nueva <strong>${esc(verLabel(upd.latestVersion))}</strong>${upd.latestName ? ` · ${esc(upd.latestName)}` : ''}${upd.publishedAt ? ` · ${esc(fmtDate(upd.publishedAt))}` : ''}${offline}</span></div>`;
    } else if (checked && !upd.ok) {
      updateInfo = `<div class="port-row-update failed">${icon('alert')} <span>No se pudo comprobar en GitHub: ${esc(upd.error || 'error desconocido')}</span></div>`;
    } else if (upd.ok && upd.latestVersion) {
      updateInfo = `<div class="port-row-update ok">${icon('refresh')} <span>Última versión publicada: <strong>${esc(verLabel(upd.latestVersion))}</strong>${upd.versionKnown ? ' · estás al día' : ' · versión instalada desconocida (se puede reinstalar la última)'}${upd.publishedAt ? ` · ${esc(fmtDate(upd.publishedAt))}` : ''}</span></div>`;
    }
  }

  const playtimeLine = installed || pt.seconds > 0 ? `
    <div class="port-row-playtime" title="Tiempo total jugado con este port">
      ${icon('clock')} <span><strong>${esc(fmtPlaytime(pt.seconds))}</strong> jugadas${playtimeLiveHtml(p.id)} · ${pt.sessions ? `${pt.sessions} ${pt.sessions === 1 ? 'sesión' : 'sesiones'}` : 'sin partidas'}${pt.lastPlayedAt ? ` · última: ${esc(fmtDate(pt.lastPlayedAt))}` : ''}</span>
    </div>` : '';

  const actions = [
    installed ? `<button class="btn primary sm" data-action="play" data-id="${esc(p.id)}" ${playDisabledAttr(p.id)}>${icon('play')} Jugar</button>` : '',
    installed && !p.isActive ? `<button class="btn sm" data-action="select-port" data-id="${esc(p.id)}" title="Usar ${esc(p.name)} al pulsar Jugar">Usar</button>` : '',
    !installed ? missingPortAction(p, { small: true, installing }) : '',
    installed && hasUpdate(p) && upd.canAutoUpdate
      ? `<button class="btn update-btn sm" data-action="update-port" data-id="${esc(p.id)}" ${installing ? 'disabled' : ''}>${icon('download')} ${installing ? 'Actualizando…' : 'Actualizar'}</button>`
      : '',
    installed && hasUpdate(p) && upd.canAutoUpdate
      ? `<button class="btn ghost sm" data-action="show-update" data-id="${esc(p.id)}" title="Ver notas de ${esc(verLabel(upd.latestVersion))}">${icon('file')} Novedades</button>`
      : '',
    installed && hasUpdate(p) && !upd.canAutoUpdate
      ? `<button class="btn update-btn sm" data-action="show-update" data-id="${esc(p.id)}">${icon('file')} Novedades</button>`
      : '',
    installed && !hasUpdate(p) && upd && upd.latestVersion
      ? `<button class="btn ghost sm" data-action="show-update" data-id="${esc(p.id)}">${icon('file')} Novedades</button>`
      : '',
    installed || p.folder ? `<button class="btn sm" data-action="edit-port" data-id="${esc(p.id)}">${icon('edit')} Editar</button>` : '',
    installed ? `<button class="btn danger sm" data-action="uninstall-port" data-id="${esc(p.id)}" ${installing ? 'disabled' : ''} title="${isManagedPortFolder(p.folder) ? `Desinstalar ${esc(p.name)} de este PC` : 'Este port está en una carpeta externa a Paddock'}">${icon('trash')} Desinstalar</button>` : '',
  ].filter(Boolean).join('');

  return `
    <div class="port-row ${p.isActive ? 'active' : ''} ${hasUpdate(p) ? 'has-update' : ''}">
      ${portIconHtml(p, 'lg')}
      <div class="port-row-main">
        <div class="port-row-head">
          <span class="port-row-name" translate="no">${esc(p.name)}</span>
          ${p.isActive ? `<span class="badge active">${icon('check')} Activo</span>` : ''}
          <span class="badge">${esc(sourceLabel)}</span>
          ${installed ? '' : '<span class="badge warn">No instalado</span>'}
          ${rank ? `<span class="badge ${rank.rank === 1 ? 'best' : 'info'}" title="Puesto ${rank.rank} para tu PC · nota ${rank.score}/100"><span>${icon('trophy')} ${rank.rank === 1 ? 'Mejor para tu PC' : `Puesto ${rank.rank} para tu PC`} · ${rank.score}/100</span></span>` : ''}
          ${ver ? `<span class="badge ok" title="Versión instalada">${esc(verLabel(ver))}</span>` : ''}
          ${updateBadgeHtml}
          ${p.presetApplied ? `<span class="badge ok">${icon('sparkles')} ${esc(p.presetApplied)}</span>` : ''}
        </div>
        <div class="port-row-tagline">${esc(p.tagline || 'Port personalizado')}</div>
        <p class="port-row-desc">${esc(p.description || 'Sin descripción.')}</p>
        <div class="port-row-path">
          <span><span class="k">Carpeta</span> ${p.folder ? `<span translate="no">${esc(p.folder)}</span>` : esc(t('sin indicar'))}</span>
          <span><span class="k">Ejecutable</span> ${p.exe ? `<span translate="no">${esc(p.exe)}</span>` : esc(t('sin indicar'))}</span>
        </div>
        ${playtimeLine}
        ${updateInfo}
        ${showProgress ? `<div class="row-install">${renderInstallBox(p.id)}</div>` : ''}
        ${presetsHtml}
      </div>
      <div class="port-row-side">
        <span class="status ${installed ? 'ok' : 'warn'}"><span class="dot"></span>${installed ? 'Instalado' : 'No instalado'}</span>
        <div class="port-row-actions">${actions}</div>
        <div class="port-row-actions">
          ${installed ? `<button class="icon-btn" title="Abrir la carpeta del port" aria-label="Abrir la carpeta del port" data-action="open-folder" data-id="${esc(p.id)}">${icon('folder')}</button>` : ''}
          ${p.guiPath ? `<button class="btn ghost sm" title="Abrir el lanzador propio de ${esc(p.name)}" data-action="open-gui" data-id="${esc(p.id)}">${icon('external')} Su lanzador</button>` : ''}
          ${p.repo ? `<button class="icon-btn" title="Abrir la web del proyecto" aria-label="Abrir la web del proyecto" data-action="open-repo" data-url="${esc(p.repo)}">${icon('external')}</button>` : ''}
          ${p.source === 'builtin'
    ? `<button class="icon-btn" title="Restablecer ${esc(p.name)} a los valores del catálogo" aria-label="Restablecer ${esc(p.name)} a los valores del catálogo" data-action="restore-port" data-id="${esc(p.id)}">${icon('refresh')}</button>
             <button class="icon-btn danger" title="Ocultar de mis ports (puedes volver a añadirlo desde Catálogo)" aria-label="Ocultar de mis ports (puedes volver a añadirlo desde Catálogo)" data-action="delete-port" data-id="${esc(p.id)}">${icon('eyeOff')}</button>`
    : `<button class="icon-btn danger" title="Eliminar este port de la lista" aria-label="Eliminar este port de la lista" data-action="delete-port" data-id="${esc(p.id)}">${icon('trash')}</button>`}
        </div>
      </div>
    </div>`;
}

function renderUpdatesBar() {
  const installed = S.ports.filter((p) => p.installed);
  if (!installed.length) return '';
  const ups = S.updates || {};
  const checking = Boolean(ups.checking);
  const withUpd = installed.filter(hasUpdate);
  const checked = installed.filter((p) => { const u = updateOf(p); return u && u.checked; });
  const okChecked = checked.filter((p) => updateOf(p).ok);
  const failed = checked.filter((p) => !updateOf(p).ok);
  const last = ups.checkedAt ? fmtDate(ups.checkedAt) : '';
  if (checking) {
    return `<div class="updates-bar checking" id="updates-bar"><span class="spin-ico">${icon('refresh')}</span><div class="grow"><strong>Buscando actualizaciones…</strong><span>Consultando GitHub para ${installed.length} port${installed.length === 1 ? '' : 's'} instalado${installed.length === 1 ? '' : 's'}.</span></div></div>`;
  }
  if (withUpd.length) {
    const autoCount = withUpd.filter(canUpdatePort).length;
    const busyAll = withUpd.some((p) => installBusy(p.id));
    return `<div class="updates-bar has-updates" id="updates-bar">${icon('sparkles')}<div class="grow"><strong>${withUpd.length === 1 ? 'Hay 1 actualización disponible' : `Hay ${withUpd.length} actualizaciones disponibles`}</strong><span>${withUpd.map((p) => `${esc(p.name)} ${esc(verLabel(updateOf(p).currentVersion))} → ${esc(verLabel(updateOf(p).latestVersion))}`).join(' · ')}${failed.length ? ` · ${failed.length} sin comprobar` : ''}</span></div>${autoCount > 1 ? `<button class="btn primary sm" data-action="update-all" ${busyAll ? 'disabled' : ''}>${icon('download')} ${busyAll ? 'Actualizando…' : 'Actualizar todo'}</button>` : ''}${last ? `<span class="updates-when">Comprobado: ${esc(last)}</span>` : ''}</div>`;
  }
  if (okChecked.length) {
    return `<div class="updates-bar ok" id="updates-bar">${icon('check')}<div class="grow"><strong>Todos los ports comprobados están al día</strong><span>${failed.length ? `${failed.length} port${failed.length === 1 ? '' : 's'} no se pudo comprobar: ${esc(failed.map((p) => `${p.name} (${updateOf(p).error})`).join(' · '))}` : 'Paddock vuelve a buscar versiones nuevas cada vez que inicias la aplicación.'}</span></div>${last ? `<span class="updates-when">Comprobado: ${esc(last)}</span>` : ''}</div>`;
  }
  if (checked.length) {
    return `<div class="updates-bar warn" id="updates-bar">${icon('alert')}<div class="grow"><strong>No se pudieron comprobar las versiones</strong><span>${esc(failed.map((p) => `${p.name}: ${updateOf(p).error}`).join(' · '))}</span></div>${last ? `<span class="updates-when">Comprobado: ${esc(last)}</span>` : ''}</div>`;
  }
  return `<div class="updates-bar" id="updates-bar">${icon('refresh')}<div class="grow"><strong>Aún no se han comprobado las versiones</strong><span>Pulsa «Buscar actualizaciones» para consultar GitHub. La búsqueda automática al iniciar se puede activar o desactivar en Ajustes.</span></div></div>`;
}

function renderPortRowCompact(p) {
  const installed = p.installed;
  const installing = UI.installing.has(p.id);
  const showProgress = installing || UI.installProgress[p.id] || UI.installErrors[p.id];
  const rank = rankFor(p.id);
  const sourceLabel = p.source === 'builtin' ? 'Catálogo' : p.source === 'imported' ? 'Importado' : 'Personalizado';
  return `
    <div class="port-row compact ${hasUpdate(p) ? 'has-update' : ''}">
      ${portIconHtml(p, 'sm')}
      <div class="port-row-main">
        <div class="port-row-head">
          <span class="port-row-name" translate="no">${esc(p.name)}</span>
          ${rank ? `<span class="badge info" title="Puesto ${rank.rank} para tu PC · nota ${rank.score}/100">${icon('trophy')} Nº ${rank.rank} · ${rank.score}/100</span>` : ''}
          <span class="badge">${esc(sourceLabel)}</span>
          ${installed ? '' : '<span class="badge warn">No instalado</span>'}
        </div>
        <div class="port-row-tagline">${esc(p.tagline || 'Port personalizado')}${p.folder ? ` · <span class="mono" translate="no">${esc(p.folder)}</span>` : ''}</div>
        ${showProgress ? `<div class="row-install">${renderInstallBox(p.id)}</div>` : ''}
      </div>
      <div class="port-row-side">
        <div class="port-row-actions">
          ${missingPortAction(p, { small: true, installing })}
          <button class="btn sm" data-action="edit-port" data-id="${esc(p.id)}">${icon('edit')} Configurar</button>
          ${p.source === 'builtin'
    ? `<button class="icon-btn" title="Ocultar de mis ports (puedes volver a añadirlo desde Catálogo)" aria-label="Ocultar de mis ports (puedes volver a añadirlo desde Catálogo)" data-action="delete-port" data-id="${esc(p.id)}">${icon('eyeOff')}</button>`
    : `<button class="icon-btn danger" title="Eliminar este port de la lista" aria-label="Eliminar este port de la lista" data-action="delete-port" data-id="${esc(p.id)}">${icon('trash')}</button>`}
        </div>
      </div>
    </div>`;
}

function renderPorts() {
  const installed = S.ports.filter((p) => p.installed);
  const pending = S.ports.filter((p) => !p.installed);
  const tab = (UI.ports && UI.ports.tab) || (installed.length ? 'installed' : 'pending');
  const checking = Boolean(S.updates && S.updates.checking);
  const tabs = [
    { id: 'installed', label: 'Instalados', count: installed.length, icon: 'check' },
    { id: 'pending', label: 'Sin instalar', count: pending.length, icon: 'download' },
    { id: 'all', label: 'Todos', count: S.ports.length, icon: 'grid' },
  ];
  const showInstalled = tab === 'installed' || tab === 'all';
  const showPending = tab === 'pending' || tab === 'all';
  return `
    <div class="page-head">
      <div>
        <div class="page-kicker">Tus ports y su mantenimiento</div>
        <h1 class="page-title">Mis ports</h1>
        <p class="page-sub">Aquí gestionas los ports que estás usando: elegir cuál se lanza, ver horas jugadas, versiones y novedades, actualizar, abrir su carpeta o cambiar su configuración. Para <strong>descubrir o instalar</strong> ports nuevos, usa el <button class="link-btn" data-action="go-catalog">Catálogo</button>.</p>
      </div>
      <div class="head-actions">
        <button class="btn" data-action="check-updates" ${checking ? 'disabled' : ''}>${icon('refresh')} ${checking ? 'Comprobando…' : 'Buscar actualizaciones'}</button>
        <button class="btn" data-action="detect-ports">${icon('refresh')} Buscar instalados</button>
        <button class="btn primary" data-action="add-port">${icon('plus')} Añadir port</button>
      </div>
    </div>

    ${renderUpdatesBar()}

    <div class="lib-tabs" role="tablist" aria-label="Filtrar ports">
      ${tabs.map((t) => `<button class="lib-tab ${tab === t.id ? 'active' : ''}" role="tab" aria-selected="${tab === t.id ? 'true' : 'false'}" data-action="ports-tab" data-tab="${t.id}">${icon(t.icon)} ${esc(t.label)} <span class="lib-tab-count">${t.count}</span></button>`).join('')}
      <span class="lib-tabs-hint">${tab === 'installed' ? 'Solo los ports instalados se pueden elegir con «Usar» o lanzar con «Jugar».' : tab === 'pending' ? 'Añadidos o disponibles que aún no están instalados: instálalos, ubica su carpeta o compílalos.' : 'Instalados primero y, debajo, los que aún no están instalados.'}</span>
    </div>

    ${showInstalled ? (installed.length
    ? `<div class="port-list">${installed.map(renderPortRow).join('')}</div>`
    : `<div class="empty-state">${icon('box')}<strong>No tienes ningún port instalado</strong><span>Instala uno desde el <button class="link-btn" data-action="go-catalog">Catálogo</button> o añade una carpeta que ya tengas con «Añadir port».</span><div class="head-actions" style="justify-content:center;margin-top:6px"><button class="btn primary" data-action="go-catalog">${icon('box')} Ir al catálogo</button><button class="btn" data-action="add-port">${icon('plus')} Añadir port</button></div></div>`) : ''}

    ${showPending ? (pending.length
    ? `<div class="lib-subhead"><h2>Sin instalar</h2><span class="count">${pending.length} ports añadidos o del catálogo que todavía no están instalados</span></div>
       <div class="port-list compact-list">${pending.map(renderPortRowCompact).join('')}</div>`
    : (showInstalled && tab === 'all' ? '' : `<div class="empty-state">${icon('check')}<strong>Todo instalado</strong><span>No queda ningún port pendiente en tu lista.</span></div>`)) : ''}

    <div class="callout" style="margin-top:18px;margin-bottom:0">
      ${icon('info')}
      <div><strong>¿Otro port?</strong> Pulsa «Añadir port» y rellena su carpeta y su ejecutable. En los argumentos puedes usar <code class="mono">{gameExe}</code>, <code class="mono">{gameDir}</code>, <code class="mono">{portDir}</code> y <code class="mono">{console}</code>: Paddock los sustituye solos al lanzar. Los ports ocultos o sin instalar no se pueden usar hasta que los instales, compiles o ubiques su carpeta.</div>
    </div>`;
}

/* --------------------------------------------------------------------------
   Vista: Catálogo
   -------------------------------------------------------------------------- */
function renderInstallBox(portId) {
  const progress = UI.installProgress[portId];
  const error = UI.installErrors[portId];
  if (error) {
    return `<div class="progress error" id="install-${esc(portId)}"><div class="progress-text"><span>${esc(error)}</span></div></div>`;
  }
  if (!progress) return `<div class="progress" id="install-${esc(portId)}" hidden></div>`;
  const phase = progress.phase || '';
  const indeterminate = ['start', 'meta', 'verify', 'inspect', 'scan', 'extract', 'runtimes'].includes(phase);
  const percent = Math.max(0, Math.min(100, Number(progress.percent) || 0));
  const detail = phase === 'download' && progress.total
    ? `${fmtBytes(progress.received)} / ${fmtBytes(progress.total)}`
    : '';
  return `
    <div class="progress ${indeterminate ? 'indeterminate' : ''}" id="install-${esc(portId)}">
      <div class="progress-track"><div class="progress-fill" style="width:${indeterminate ? 38 : percent}%"></div></div>
      <div class="progress-text"><span data-install-msg>${esc(progress.message || 'Instalando…')}${detail ? ` · ${detail}` : ''}</span><span class="pct" data-install-pct>${phase === 'download' ? `${percent}%` : ''}</span></div>
    </div>`;
}

/**
 * Barra flotante de instalación global: se actualiza con cada evento de
 * progreso y permanece visible en cualquier apartado mientras haya descargas,
 * instalaciones o actualizaciones en marcha.
 */
function updateGlobalInstallDock() {
  const dock = document.getElementById('install-dock');
  if (!dock) return;
  const ids = UI.installing && UI.installing.size ? [...UI.installing] : [];
  if (!ids.length) {
    if (!dock.hidden) {
      dock.hidden = true;
      dock.innerHTML = '';
    }
    document.body.classList.remove('has-install-dock');
    return;
  }
  const items = ids.map((id) => {
    const entry = (S && S.catalog ? S.catalog.find((e) => e.id === id) : null) || null;
    const port = typeof portById === 'function' ? portById(id) : null;
    const name = (entry && entry.name) || (port && port.name) || id;
    const iconPort = entry || port || { name, monogram: name.slice(0, 1).toUpperCase(), colors: ['#ff2d87', '#ff8a3d'] };
    const prog = UI.installProgress[id] || { phase: 'start', message: 'Iniciando instalación…', percent: 0 };
    const phase = prog.phase || '';
    const isDownload = phase === 'download';
    const percent = Math.max(0, Math.min(100, Number(prog.percent) || 0));
    const detail = isDownload && prog.total ? `${fmtBytes(prog.received || 0)} / ${fmtBytes(prog.total)}` : '';
    const badge = isDownload ? `${percent}%` : (phase === 'scan' ? 'Analizando…' : phase === 'runtimes' ? 'Componentes…' : phase === 'extract' ? 'Instalando…' : '');
    return `
      <div class="dock-item" data-dock-port="${esc(id)}">
        ${portIconHtml(iconPort, 'sm')}
        <div class="dock-main">
          <div class="dock-head"><strong class="dock-name">${esc(name)}</strong><span class="dock-pct">${esc(badge)}</span></div>
          <div class="dock-msg">${esc(prog.message || 'Instalando…')}${detail ? ` · ${detail}` : ''}</div>
          <div class="dock-bar ${isDownload ? '' : 'indeterminate'}"><i style="width:${isDownload ? Math.max(2, percent) : 38}%"></i></div>
        </div>
      </div>`;
  }).join('');
  dock.innerHTML = `
    <div class="dock-inner">
      <div class="dock-title">${icon('download')}<span>Instalando${ids.length > 1 ? ` (${ids.length})` : ''}</span><span class="dock-hint">Puedes cambiar de apartado: sigue en marcha</span></div>
      <div class="dock-items">${items}</div>
    </div>`;
  if (dock.hidden) dock.hidden = false;
  document.body.classList.add('has-install-dock');
}

/** ¿La carpeta del port está dentro de la carpeta de ports de Paddock? */
function isManagedPortFolder(folder) {
  if (!folder || !S || !S.app || !S.app.portsDir) return false;
  const norm = (value) => String(value || '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
  const root = norm(S.app.portsDir);
  const target = norm(folder);
  return Boolean(root && target && target.startsWith(`${root}\\`) && target.length > root.length + 1);
}

function catalogOrderedEntries() {
  const byId = new Map((S.catalog || []).map((e) => [e.id, e]));
  const out = [];
  const order = (S.advisor && S.advisor.ready && Array.isArray(S.advisor.ranking)) ? S.advisor.ranking.map((r) => r.portId) : [];
  for (const id of order) {
    const entry = byId.get(id);
    if (entry) { out.push(entry); byId.delete(id); }
  }
  for (const entry of (S.catalog || [])) if (byId.has(entry.id)) out.push(entry);
  return out;
}

function catalogMatches(entry, port, query, filter) {
  if (filter === 'download' && !entry.download) return false;
  if (filter === 'manual' && entry.download) return false;
  if (filter === 'installed' && !(port && port.installed)) return false;
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  const haystack = `${entry.name} ${entry.tagline || ''} ${entry.description || ''} ${entry.repo || ''} ${entry.notes || ''}`.toLowerCase();
  return q.split(/\s+/).every((token) => haystack.includes(token));
}

function filteredCatalogEntries() {
  const st = UI.catalog || { query: '', filter: 'all' };
  const filter = ['all', 'download', 'manual', 'installed'].includes(st.filter) ? st.filter : 'all';
  return catalogOrderedEntries().filter((entry) => catalogMatches(entry, portById(entry.id), st.query, filter));
}

function renderCatalogRow(entry) {
  const port = portById(entry.id);
  const present = Boolean(port);
  const installed = Boolean(port && port.installed);
  const isInstalling = UI.installing.has(entry.id);
  const rank = rankFor(entry.id);
  const recFps = S.advisor && S.advisor.ready && S.advisor.recommendedFps ? S.advisor.recommendedFps[entry.id] : null;
  const pw = ((S.portwatch && S.portwatch.entries) || []).find((e) => e.portId === entry.id);
  const kind = entry.download
    ? `<span class="cat-kind download">${icon('download')} Instalación automática</span>`
    : entry.build
      ? `<span class="cat-kind build">${icon('terminal')} Compilar</span>`
      : `<span class="cat-kind manual">${icon('folder')} Manual</span>`;
  const badges = [];
  if (rank) badges.push(`<span class="badge ${rank.rank === 1 ? 'best' : 'info'}" title="Puesto ${rank.rank} para tu PC · nota ${rank.score}/100">${rank.rank === 1 ? `${icon('trophy')} Mejor para tu PC` : `${icon('trophy')} Nº ${rank.rank} para tu PC · ${rank.score}`}</span>`);
  if (installed) badges.push(`<span class="badge ok">${icon('check')} Instalado</span>`);
  else if (present) badges.push('<span class="badge">En Mis ports</span>');
  if (installed && versionOfPort(port)) badges.push(`<span class="badge ok" title="Versión instalada">${esc(verLabel(versionOfPort(port)))}</span>`);
  if (port && hasUpdate(port)) badges.push(`<span class="badge update" title="Hay una versión nueva disponible">${icon('sparkles')} Nueva versión ${esc(verLabel(updateOf(port).latestVersion))}</span>`);

  let primary = '';
  let extraAction = '';
  if (installed) primary = `<button class="btn primary sm" data-action="play" data-id="${esc(entry.id)}" ${playDisabledAttr(entry.id)}>${icon('play')} Jugar</button>`;
  else if (entry.download) primary = `<button class="btn primary sm" data-action="install-port" data-id="${esc(entry.id)}" ${isInstalling ? 'disabled' : ''}>${icon('download')} ${esc(isInstalling ? 'Instalando…' : (entry.download.label || 'Instalar'))}</button>`;
  else if (entry.build) {
    primary = `<button class="btn sm" data-action="show-build" data-id="${esc(entry.id)}">${icon('terminal')} Cómo instalarlo</button>`;
    if (!present) extraAction = `<button class="btn primary sm" data-action="add-catalog" data-id="${esc(entry.id)}">${icon('plus')} Añadir a Mis ports</button>`;
  } else if (present) primary = `<button class="btn sm" data-action="edit-port" data-id="${esc(entry.id)}">${icon('folder')} Ubicar carpeta</button>`;
  else primary = `<button class="btn primary sm" data-action="add-catalog" data-id="${esc(entry.id)}">${icon('plus')} Añadir a Mis ports</button>`;

  return `
    <div class="catalog-card catalog-row ${installed ? 'is-installed' : ''}" data-catalog-id="${esc(entry.id)}">
      ${portIconHtml(entry)}
      <div class="cat-row-main">
        <div class="cat-row-title">
          <span class="catalog-name" translate="no">${esc(entry.name)}</span>
          <span class="catalog-tagline">${esc(entry.tagline || '')}</span>
        </div>
        <div class="catalog-badges">${badges.join('')}${kind}</div>
        <p class="cat-row-desc">${esc(entry.description || '')}</p>
        <div class="cat-row-meta">
          ${recFps != null ? `<span class="cat-meta-item" title="FPS reales estimados con la configuración recomendada, sin Frame Generation">${icon('bolt')} ≈ ${recFps} fps reales</span>` : ''}
          ${pw && pw.score != null ? `<span class="cat-meta-item" title="Dato de PortWatch para este port">${icon('progress')} ${pw.source === 'lab' ? 'PortWatch Lab' : esc(pw.scoreKind || 'PortWatch VI')}: ${pwFmt(pw.score)} %</span>` : ''}
          ${entry.ownGui ? `<span class="cat-meta-item">${icon('monitor')} Launcher propio</span>` : ''}
          ${entry.repo ? `<button class="link-btn" data-action="open-repo" data-url="${esc(entry.repo)}">${icon('external')} ${esc(entry.repo.replace(/^https?:\/\//, ''))}</button>` : ''}
        </div>
      </div>
      <div class="cat-row-side">
        <div class="cat-row-actions">
          ${primary}
          ${extraAction}
          ${installed && hasUpdate(port) && canUpdatePort(port) ? `<button class="btn sm update-btn" data-action="update-port" data-id="${esc(entry.id)}" ${isInstalling ? 'disabled' : ''}>${icon('download')} ${isInstalling ? 'Actualizando…' : 'Actualizar'}</button>` : ''}
          ${installed ? `<button class="btn danger sm" data-action="uninstall-port" data-id="${esc(entry.id)}" ${isInstalling ? 'disabled' : ''} title="${isManagedPortFolder(port.folder) ? `Desinstalar ${esc(entry.name)} de este PC` : 'Este port está en una carpeta externa a Paddock'}">${icon('trash')} Desinstalar</button>` : ''}
          <button class="btn ghost sm" data-action="catalog-detail" data-id="${esc(entry.id)}">${icon('info')} Ficha</button>
        </div>
        ${(isInstalling || UI.installProgress[entry.id] || UI.installErrors[entry.id])
    ? `<div class="row-install">${renderInstallBox(entry.id)}</div>`
    : `<div class="progress" id="install-${esc(entry.id)}" hidden></div>`}
      </div>
    </div>`;
}

function renderCatalogList() {
  const list = filteredCatalogEntries();
  if (!list.length) {
    return `<div class="empty-state">${icon('searchCheck')}<strong>Sin resultados</strong><span>No hay ningún port que coincida con la búsqueda o el filtro. Prueba con otra palabra o pulsa «Todos».</span></div>`;
  }
  return list.map(renderCatalogRow).join('');
}

function updateCatalogDom() {
  const box = document.getElementById('catalog-list');
  if (box) box.innerHTML = renderCatalogList();
  const count = document.getElementById('catalog-count');
  if (count) count.textContent = `${filteredCatalogEntries().length} de ${S.catalog.length} ports`;
}

function openCatalogDetail(catalogId) {
  const entry = S.catalog.find((e) => e.id === catalogId);
  if (!entry) return;
  const port = portById(catalogId);
  const present = Boolean(port);
  const installed = Boolean(port && port.installed);
  const rank = rankFor(catalogId);
  const recFps = S.advisor && S.advisor.ready && S.advisor.recommendedFps ? S.advisor.recommendedFps[catalogId] : null;
  const pw = ((S.portwatch && S.portwatch.entries) || []).find((e) => e.portId === catalogId);
  const badges = [];
  if (rank) badges.push(`<span class="badge ${rank.rank === 1 ? 'best' : 'info'}">${icon('trophy')} Puesto ${rank.rank} para tu PC · ${rank.score}/100</span>`);
  if (installed) badges.push(`<span class="badge ok">${icon('check')} Instalado</span>`);
  else if (present) badges.push('<span class="badge">En Mis ports</span>');
  if (entry.download) badges.push(`<span class="badge info">${icon('shield')} Descarga verificada y analizada</span>`);
  else if (entry.build) badges.push(`<span class="badge">${icon('terminal')} Se compila desde el repositorio</span>`);
  else badges.push(`<span class="badge">${icon('folder')} Configuración manual</span>`);
  const primary = installed
    ? `<button class="btn primary" data-action="play" data-id="${esc(entry.id)}" ${playDisabledAttr(entry.id)}>${icon('play')} Jugar</button>`
    : entry.download
      ? `<button class="btn primary" data-action="install-port" data-id="${esc(entry.id)}">${icon('download')} ${esc(entry.download.label || 'Instalar')}</button>`
      : entry.build
        ? `<button class="btn" data-action="show-build" data-id="${esc(entry.id)}">${icon('terminal')} Cómo instalarlo</button>`
        : present
          ? `<button class="btn" data-action="edit-port" data-id="${esc(entry.id)}">${icon('folder')} Ubicar carpeta</button>`
          : `<button class="btn primary" data-action="add-catalog" data-id="${esc(entry.id)}">${icon('plus')} Añadir a Mis ports</button>`;
  const pwBlock = pw && pw.source !== 'none' ? `
    <div class="cat-detail-section">
      <div class="mini-head">${icon('progress')} En PortWatch ${pw.source === 'lab' ? 'Lab' : 'VI'}</div>
      <div class="cat-detail-stats">
        <span><strong>${pwFmt(pw.score)} %</strong> nota</span>
        ${pw.fps != null ? `<span><strong>${pwFmt(pw.fps)} FPS</strong> referencia</span>` : ''}
        ${pw.render != null ? `<span><strong>${Math.round(pw.render * 100)} %</strong> fidelidad</span>` : ''}
        ${pw.crashesPerHour != null ? `<span><strong>${pwFmt(pw.crashesPerHour, 2)}/h</strong> fallos</span>` : ''}
        ${pw.testers != null ? `<span><strong>${esc(Number(pw.testers).toLocaleString(uiLocale()))}</strong> probadores</span>` : ''}
        ${pw.vramGb != null ? `<span><strong>${pwFmt(pw.vramGb)} GB</strong> VRAM</span>` : ''}
        ${pw.ramGb != null ? `<span><strong>${pwFmt(pw.ramGb)} GB</strong> RAM</span>` : ''}
      </div>
    </div>` : '';
  openModal(`
    <div class="modal cat-detail-modal" role="dialog" aria-modal="true">
      <div class="modal-head">
        ${portIconHtml(entry, 'lg')}
        <div><h3 translate="no">${esc(entry.name)}</h3><p>${esc(entry.tagline || '')}</p></div>
      </div>
      <div class="modal-body cat-detail-body">
        <div class="catalog-badges">${badges.join('')}</div>
        <p class="cat-detail-desc">${esc(entry.description || '')}</p>
        ${pwBlock}
        ${entry.notes ? `<div class="cat-detail-section"><div class="mini-head">${icon('info')} Notas</div><p>${esc(entry.notes)}</p></div>` : ''}
        ${entry.download ? `<div class="cat-detail-section cat-detail-sec"><div class="mini-head">${icon('shield')} Seguridad de la descarga</div><p>Se descarga el último release oficial de GitHub y se comprueba su <strong>SHA-256</strong> publicado. Antes de instalar se inspecciona el ZIP (sin rutas inseguras, enlaces ni bombas), se validan las cabeceras PE de ejecutables y bibliotecas y se analiza todo con <strong>Windows Defender</strong>. Si Defender detecta una amenaza se cancela; si no está disponible se pide confirmación. Se guarda en <code class="mono">ports\\${esc(entry.id)}</code>.</p></div>` : ''}
        ${entry.optionsNote ? `<div class="cat-detail-section"><div class="mini-head">${icon('settings')} Configuración</div><p>${esc(entry.optionsNote)}</p></div>` : ''}
        <div class="cat-detail-meta">
          ${entry.repo ? `<button class="link-btn" data-action="open-repo" data-url="${esc(entry.repo)}">${icon('external')} ${esc(entry.repo.replace(/^https?:\/\//, ''))}</button>` : ''}
          ${entry.license ? `<span>${esc(entry.license)}</span>` : ''}
          ${entry.ownGui ? `<span>${icon('monitor')} Tiene su propia ventana</span>` : ''}
          ${recFps != null ? `<span>${icon('bolt')} ≈ ${recFps} fps reales en tu PC (sin FG)</span>` : ''}
        </div>
      </div>
      <div class="modal-foot">
        <button class="btn ghost" data-modal-action="close">Cerrar</button>
        ${entry.build && !present ? `<button type="button" class="btn primary" data-action="add-catalog" data-id="${esc(entry.id)}">${icon('plus')} Añadir a Mis ports</button>` : ''}
        ${installed ? `<button class="btn danger" data-action="uninstall-port" data-id="${esc(entry.id)}">${icon('trash')} Desinstalar</button>` : ''}
        ${present ? `<button class="btn" data-action="edit-port" data-id="${esc(entry.id)}">${icon('edit')} Configurar</button>` : ''}
        ${primary}
      </div>
    </div>`, { type: 'catalog' });
}

function renderCatalog() {
  const st = UI.catalog || { query: '', filter: 'all' };
  const all = S.catalog || [];
  const installedCount = all.filter((e) => { const p = portById(e.id); return p && p.installed; }).length;
  const filters = [
    { id: 'all', label: 'Todos', count: all.length },
    { id: 'download', label: 'Instalación automática', count: all.filter((e) => e.download).length },
    { id: 'manual', label: 'Manuales', count: all.filter((e) => !e.download).length },
    { id: 'installed', label: 'Instalados', count: installedCount },
  ];
  const list = filteredCatalogEntries();
  return `
    <div class="page-head">
      <div>
        <div class="page-kicker">Catálogo de ports para GTA VI</div>
        <h1 class="page-title">Catálogo</h1>
        <p class="page-sub">Descubre e instala ports. Los que ya tienes instalados se gestionan en <button class="link-btn" data-action="go-ports">Mis ports</button>. Están ordenados por la nota que obtienen en tu PC; pulsa «Ficha» para ver la descripción completa, notas y seguridad de la descarga.</p>
      </div>
      <div class="head-actions">
        <button class="btn" data-action="go-ports">${icon('grid')} Ir a Mis ports (${installedCount} instalados)</button>
      </div>
    </div>
    <div class="cat-toolbar">
      <div class="cat-search">
        <span class="cat-search-ico">${icon('searchCheck')}</span>
        <input class="input" id="catalog-search" type="search" placeholder="Buscar port por nombre, repo o descripción…" value="${esc(st.query || '')}" autocomplete="off" aria-label="Buscar en el catálogo">
      </div>
      <div class="cat-filters">
        ${filters.map((f) => `<button class="pw-pill ${st.filter === f.id ? 'active' : ''}" data-action="catalog-filter" data-filter="${f.id}" aria-pressed="${st.filter === f.id ? 'true' : 'false'}">${esc(f.label)}<span class="pw-pill-count">${f.count}</span></button>`).join('')}
      </div>
      <span class="cat-count" id="catalog-count">${list.length} de ${all.length} ports</span>
    </div>
    <div class="catalog-list" id="catalog-list">${renderCatalogList()}</div>
    <div class="callout" style="margin-top:20px;margin-bottom:0">
      ${icon('shield')}
      <div><strong>Sin archivos de juego.</strong> Paddock no incluye ni descarga el juego: solo lanza los ports con tu copia legal. Las descargas automáticas se verifican con SHA-256, se revisan (ZIP y cabeceras PE) y se analizan con Windows Defender antes de instalar.</div>
    </div>`;
}

/* --------------------------------------------------------------------------
   Vista: Progreso de los ports (datos de PortWatch)
   -------------------------------------------------------------------------- */
const PW_STAGES = [
  { key: 'loads', label: 'Exe en marcha' },
  { key: 'boots', label: 'Primer frame' },
  { key: 'menu', label: 'Menú principal' },
  { key: 'world', label: 'En el mundo' },
  { key: 'playable', label: 'Jugable' },
];
const PW_REACHED = {
  groundwork: 'Preparación',
  loads: 'Exe en marcha',
  boots: 'Primer frame',
  menu: 'Menú principal',
  world: 'En el mundo',
  playable: 'Jugable',
  complete: 'Completo',
};
const PW_VENDOR_LABEL = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel' };

function pwFmt(n, digits = 1) {
  if (n == null || n === '' || !Number.isFinite(Number(n))) return '—';
  const factor = 10 ** digits;
  const v = Math.round(Number(n) * factor) / factor;
  return uiLang() === 'es' ? String(v).replace('.', ',') : String(v);
}

function pwCrash(n) {
  return pwFmt(n, 2);
}

function pwDateLabel(pw) {
  const fallback = (pw && pw.label) || '';
  const iso = pw && pw.updated;
  if (!iso) return fallback || '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return fallback || String(iso);
  try {
    return date.toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return fallback || String(iso);
  }
}

function pwVendorList(entry) {
  const out = [];
  for (const name of Object.keys((entry && entry.byVendor) || {})) {
    const key = String(name).toLowerCase();
    if (!out.includes(key)) out.push(key);
  }
  for (const name of (entry && entry.vendors) || []) {
    const key = String(name).toLowerCase();
    if (!out.includes(key)) out.push(key);
  }
  return out.sort((a, b) => {
    const order = ['nvidia', 'amd', 'intel'];
    return (order.indexOf(a) < 0 ? 9 : order.indexOf(a)) - (order.indexOf(b) < 0 ? 9 : order.indexOf(b));
  });
}

function pwOsList(entry) {
  const out = [];
  for (const name of Object.keys((entry && entry.byOs) || {})) {
    const key = String(name).toLowerCase();
    if (!out.includes(key)) out.push(key);
  }
  if (!out.includes('windows')) out.unshift('windows');
  return out;
}

function pwTagsHtml(entry) {
  const parts = [];
  for (const os of pwOsList(entry)) {
    parts.push(`<span class="pw-tag os">${icon(os === 'linux' ? 'terminal' : 'monitor')}${os === 'linux' ? 'Linux' : 'Windows'}</span>`);
  }
  for (const v of pwVendorList(entry)) {
    parts.push(`<span class="pw-tag ${esc(v)}">${esc(PW_VENDOR_LABEL[v] || v.toUpperCase())}</span>`);
  }
  if (entry.tag) parts.push(`<span class="pw-tag status">${esc(entry.tag)}</span>`);
  return parts.join('');
}

function pwLadderHtml(entry) {
  const stages = entry.stages || {};
  const share = entry.worksShare != null ? ` Confirmado en el ${Math.round(entry.worksShare * 100)} % de los PC probados.` : '';
  return `<div class="pw-ladder">${PW_STAGES.map((s) => {
    const v = Number(stages[s.key]) || 0;
    const cls = v >= 1 ? 'is-on' : v > 0 ? 'is-partial' : '';
    const pct = Math.max(0, Math.min(100, Math.round(v * 100)));
    const tip = `${s.label}: ${pct} %${v >= 1 ? ' (superado)' : v > 0 ? ' (parcial)' : ''}.${v >= 1 ? share : ''}`;
    return `<div class="pw-stage ${cls}" title="${esc(tip)}"><div class="pw-stage-bar"><i style="width:${pct}%"></i></div><span class="pw-stage-label"><span class="pw-stage-dot"></span>${esc(s.label)}</span></div>`;
  }).join('')}</div>`;
}

function pwNeedText(n) {
  const k = Number(n) || 0;
  if (k <= 0) return 'Sin datos';
  return k === 1 ? 'Falta 1 informe' : `Faltan ${k} informes`;
}

function pwMemoryText(entry) {
  const parts = [];
  const at = entry.memoryAtLeast || {};
  if (entry.vramGb != null) parts.push(`${at.vram ? 'más de ' : ''}${pwFmt(entry.vramGb)} GB de vídeo`);
  if (entry.ramGb != null) parts.push(`${at.ram ? 'más de ' : ''}${pwFmt(entry.ramGb)} GB de RAM`);
  return parts.join(' | ');
}

function pwTracksHtml(entry) {
  const lab = entry.source === 'lab';
  const vi = entry.source === 'vi';
  const need = entry.need || {};
  const tracks = entry.tracks || {};
  const locked = lab && !entry.playable;
  let perfVal = '—';
  let renderVal = '—';
  let memVal = '—';
  if (lab && !locked) {
    perfVal = entry.fps != null ? `${pwFmt(entry.fps)} FPS` : pwNeedText(need.perf);
    renderVal = entry.render != null ? `${Math.round(entry.render * 100)} %` : pwNeedText(need.render);
    memVal = pwMemoryText(entry) || pwNeedText(need.memory);
  } else if (vi) {
    perfVal = entry.fps != null ? `${pwFmt(entry.fps)} FPS` : '—';
    memVal = pwMemoryText(entry) || '—';
  }
  const fill = (n) => `${Math.round(Math.max(0, Math.min(1, Number(n) || 0)) * 100)}%`;
  const perfFill = locked ? 0 : (tracks.perf || 0);
  const renderFill = locked ? 0 : (vi ? 0 : (tracks.render != null ? tracks.render : (tracks.renderCounted || 0)));
  const memFill = locked ? 0 : (tracks.memory || 0);
  const lockTitle = 'Los tres apartados empiezan cuando varios probadores confirman que es jugable.';
  const rows = [
    {
      key: 'perf', iconName: 'gauge', label: 'Tasa de fotogramas', val: perfVal, fill: perfFill,
      tip: locked ? lockTitle : 'Media de FPS en un PC de referencia (RTX 4070 / Ryzen 7 7700X) a 1440p reescalado a 4K, sin Frame Generation. 30 fps llenan la barra.',
    },
    {
      key: 'render', iconName: 'image', label: 'Fidelidad gráfica', val: renderVal, fill: renderFill,
      tip: locked ? lockTitle : (vi ? 'PortWatch VI no publica fidelidad gráfica de este port.' : 'Cómo de cerca está la imagen de la versión de Xbox Series X. Cuenta al completo a partir de 20 fps y proporcionalmente menos por debajo.'),
    },
    {
      key: 'memory', iconName: 'ram', label: 'Uso de memoria', val: memVal, fill: memFill,
      tip: locked ? lockTitle : 'Memoria de vídeo (60 %) y RAM (40 %) que necesita el port frente a lo que suelen tener los PCs de juego.',
    },
  ];
  return `<div class="pw-tracks ${locked ? 'is-locked' : ''}">${rows.map((r) => `
    <div class="pw-track ${locked ? 'is-locked' : ''}" title="${esc(r.tip)}">
      <div class="pw-track-head">
        <span class="pw-track-label">${icon(r.iconName)}${esc(r.label)}</span>
        <span class="pw-track-val">${esc(r.val)}</span>
      </div>
      <div class="pw-track-bar"><i style="width:${fill(r.fill)}"></i></div>
    </div>`).join('')}</div>`;
}

function pwSingleBarHtml(entry) {
  const pct = Math.max(0, Math.min(100, Number(entry.score) || 0));
  const label = entry.scoreKind === 'BuildWatch' ? 'Puntuación en BuildWatch' : 'Puntuación en PortWatch VI';
  return `
    <div class="pw-singlebar">
      <div class="pw-track-head">
        <span class="pw-track-label">${icon('progress')}${esc(label)}</span>
        <span class="pw-track-val">${esc(pwFmt(entry.score))} %</span>
      </div>
      <div class="pw-track-bar"><i style="width:${pct}%"></i></div>
    </div>`;
}

function renderPortwatchCard(entry) {
  const c = (S.catalog || []).find((x) => x.id === entry.portId) || {
    id: entry.portId, name: entry.name, monogram: entry.monogram, icon: entry.icon, colors: entry.colors, repo: entry.repo,
  };
  const lab = entry.source === 'lab';
  const vi = entry.source === 'vi';
  const scoreText = entry.score != null ? pwFmt(entry.score) : '—';
  const scoreLabel = lab ? (PW_REACHED[entry.reached] || 'Jugable') : vi ? entry.scoreKind : 'Sin datos';
  const crash = entry.crashesPerHour;
  const crashCls = crash == null ? '' : crash < 0.5 ? 'ok' : crash < 1.5 ? 'warn' : 'bad';
  const repoText = String(entry.repo || '').replace(/^https?:\/\//, '');
  let body = '';
  if (lab) body = `${pwLadderHtml(entry)}${pwTracksHtml(entry)}`;
  else if (vi) body = `${pwSingleBarHtml(entry)}${entry.note ? `<p class="pw-note">${icon('info')}<span>${esc(entry.note)}</span></p>` : ''}${pwTracksHtml(entry)}`;
  else body = `<div class="pw-nodata">${icon('info')}<span>${esc(entry.note || 'PortWatch no tiene datos de este port.')}</span></div>`;
  const sourceText = lab ? 'PortWatch Lab · RT activado' : vi ? 'PortWatch VI' : 'Sin datos en PortWatch';
  const top = entry.rank != null && entry.rank <= 3;
  return `
    <article class="pwx-card ${esc(entry.source)}${top ? ' is-top' : ''}" data-port="${esc(entry.portId)}">
      <div class="pwx-rank">${entry.rank != null ? entry.rank : ''}</div>
      <div class="pwx-main">
        <div class="pwx-head">
          <div class="pwx-who">
            ${portIconHtml(c)}
            <div class="pwx-who-text">
              <h3 class="pwx-name" translate="no">${esc(entry.name)}</h3>
              <div class="pwx-repo">${esc(repoText || 'PortWatch')}</div>
            </div>
          </div>
          <div class="pwx-head-tags">${pwTagsHtml(entry)}</div>
          <div class="pwx-score-box">
            <div class="pwx-score">${esc(scoreText)}${entry.score != null ? '<span>%</span>' : ''}</div>
            <div class="pwx-score-label">${esc(scoreLabel)}</div>
          </div>
        </div>
        <div class="pwx-meta">
          <div class="pwx-chips">
            ${entry.secondaryScore ? `<span class="pw-chip" title="Puntuación de ${esc(entry.secondaryScore.kind)}">${esc(entry.secondaryScore.kind)} ${esc(pwFmt(entry.secondaryScore.score))} %</span>` : ''}
            ${entry.testers != null ? `<span class="pw-chip" title="Probadores que han enviado informes">${icon('users')}${esc(Number(entry.testers).toLocaleString(uiLocale()))}</span>` : ''}
            ${crash != null ? `<span class="pw-chip crash ${crashCls}" title="Fallos por hora">${icon('bolt')}${esc(pwCrash(crash))}/h</span>` : ''}
            <span class="pwx-source"><span class="dot ${lab ? 'live' : ''}"></span>${esc(sourceText)}</span>
          </div>
          <div class="pwx-links">
            ${entry.repo ? `<button class="link-btn" data-action="open-repo" data-url="${esc(entry.repo)}">${icon('external')} Repositorio</button>` : ''}
            ${entry.url ? `<button class="btn sm" data-action="open-repo" data-url="${esc(entry.url)}">${icon('external')} Ver ficha en PortWatch</button>` : ''}
          </div>
        </div>
        <div class="pwx-body">${body}</div>
      </div>
    </article>`;
}

function renderPortwatch() {
  const pw = S.portwatch || { entries: [] };
  const entries = pw.entries || [];
  const st = UI.portwatch || { source: 'all', vendor: 'all' };
  const sourceLabels = { all: 'Todos', lab: 'PortWatch Lab', vi: 'PortWatch VI', none: 'Sin datos' };
  const sources = ['all', 'lab', 'vi', 'none'];
  const vendors = ['all', 'nvidia', 'amd', 'intel'];
  const countBySource = (v) => (v === 'all' ? entries.length : entries.filter((e) => e.source === v).length);
  const countByVendor = (v) => (v === 'all' ? entries.length : entries.filter((e) => pwVendorList(e).includes(v)).length);
  const visible = entries.filter((e) => (st.source === 'all' || e.source === st.source) && (st.vendor === 'all' || pwVendorList(e).includes(st.vendor)));
  const live = Boolean(pw.live);
  const loading = Boolean(pw.loading);
  const dateLabel = pwDateLabel(pw);
  const updatedTitle = pw.fetchedAt ? `Consultado el ${fmtDate(pw.fetchedAt)}` : '';
  const groups = [
    { key: 'lab', icon: 'gauge', title: 'PortWatch Lab', note: 'Clasificación principal por avance: etapas superadas y notas de rendimiento, fidelidad y memoria.' },
    { key: 'vi', icon: 'searchCheck', title: 'PortWatch VI', note: 'Ports que Lab aún no puntúa o que están retirados o archivados; datos del seguimiento de PortWatch VI.' },
    { key: 'none', icon: 'info', title: 'Sin datos en PortWatch', note: 'Estos ports todavía no aparecen en los rankings de PortWatch.' },
  ].filter((g) => st.source === 'all' || g.key === st.source);
  let sections = '';
  for (const g of groups) {
    const list = visible.filter((e) => e.source === g.key);
    if (!list.length) continue;
    sections += `
      <section class="pwx-section">
        <div class="pwx-section-head">
          <div class="pwx-section-title-wrap">
            <span class="pwx-section-ico">${icon(g.icon)}</span>
            <h2 class="pwx-section-title">${esc(g.title)}</h2>
            <span class="pwx-section-count">${list.length}</span>
          </div>
          <p class="pwx-section-note">${esc(g.note)}</p>
        </div>
        <div class="pwx-list">${list.map(renderPortwatchCard).join('')}</div>
      </section>`;
  }
  if (!visible.length) {
    sections = `<div class="empty-state pwx-empty">${icon('search')}<strong>No hay ports con esos filtros.</strong><span>Prueba con «Todos» para ver los ${entries.length} ports.</span><button class="btn sm" data-action="pw-reset-filters">${icon('refresh')} Quitar filtros</button></div>`;
  }
  const top = entries.filter((e) => e.score != null).slice().sort((a, b) => b.score - a.score)[0];
  const stats = [
    { icon: 'grid', value: entries.length, label: 'Ports analizados', sub: 'Ranking de PortWatch' },
    { icon: 'gauge', value: countBySource('lab'), label: 'PortWatch Lab', sub: 'Clasificación por avance' },
    { icon: 'searchCheck', value: countBySource('vi'), label: 'PortWatch VI', sub: 'Seguimiento y retirados' },
    { icon: 'info', value: countBySource('none'), label: 'Sin datos', sub: 'Aún sin analizar' },
    ...(top ? [{ icon: 'trophy', value: top.name, label: 'Líder actual', sub: `${pwFmt(top.score)} % · ${PW_REACHED[top.reached] || 'Jugable'}`, top: true }] : []),
  ];
  const statsHtml = `<div class="pwx-stats">${stats.map((s) => `
    <div class="pwx-stat ${s.top ? 'is-top' : ''}">
      <span class="pwx-stat-ico">${icon(s.icon)}</span>
      <div class="pwx-stat-body">
        <div class="pwx-stat-value ${s.top ? 'is-name' : ''}">${esc(String(s.value))}</div>
        <div class="pwx-stat-label">${esc(s.label)}</div>
        <div class="pwx-stat-sub">${esc(s.sub)}</div>
      </div>
    </div>`).join('')}</div>`;
  const navItems = [
    { key: 'all', icon: 'grid', title: 'Todos los ports', note: 'Ranking completo' },
    { key: 'lab', icon: 'gauge', title: 'PortWatch Lab', note: 'Avance por etapas' },
    { key: 'vi', icon: 'searchCheck', title: 'PortWatch VI', note: 'Seguimiento y retirados' },
    { key: 'none', icon: 'info', title: 'Sin datos', note: 'Todavía sin analizar' },
  ];
  const side = `<aside class="pwx-side">
    <nav class="pwx-nav" aria-label="Origen de los datos">
      <div class="pwx-nav-label">Origen</div>
      ${navItems.map((n) => `<button type="button" class="pwx-nav-item ${st.source === n.key ? 'active' : ''}" data-action="pw-filter" data-group="source" data-value="${n.key}" aria-pressed="${st.source === n.key}">
        <span class="pwx-nav-ico">${icon(n.icon)}</span>
        <span class="pwx-nav-text"><strong>${esc(n.title)}</strong><span>${esc(n.note)}</span></span>
        <span class="pwx-nav-count">${countBySource(n.key)}</span>
      </button>`).join('')}
    </nav>
    <div class="pwx-side-card">
      <div class="pwx-side-card-ico">${icon('cpu')}</div>
      <strong>¿Cuál te conviene?</strong>
      <span>El ranking de Mi PC cruza estos datos con tus FPS estimados.</span>
      <button class="btn sm" data-action="go-pc">${icon('cpu')} Ver mi ranking</button>
    </div>
  </aside>`;
  const toolbar = `<div class="pwx-toolbar card">
    <div class="pwx-gpu">
      <span class="pwx-filter-label">GPU</span>
      ${vendors.map((v) => `<button type="button" class="pw-pill ${st.vendor === v ? 'active' : ''}" data-action="pw-filter" data-group="vendor" data-value="${v}" aria-pressed="${st.vendor === v ? 'true' : 'false'}">${v === 'all' ? 'Todas' : esc(PW_VENDOR_LABEL[v])}<span class="pw-pill-count">${countByVendor(v)}</span></button>`).join('')}
    </div>
    <div class="pwx-toolbar-right">
      <span class="pwx-result-count">${visible.length} de ${entries.length} ports</span>
      <span class="pw-updated-text ${loading ? 'is-loading' : ''}"${updatedTitle ? ` title="${esc(updatedTitle)}"` : ''}>
        <span class="dot ${loading || live ? 'live' : 'warn'}"></span>
        ${loading ? 'Recargando datos de PortWatch…' : live ? `Datos en directo · actualizado el ${esc(dateLabel)}` : `Instantánea del ${esc(dateLabel)}`}
      </span>
      <button type="button" class="btn sm pw-refresh-btn" data-action="pw-refresh" title="Recargar datos de PortWatch" ${loading ? 'disabled' : ''}>
        ${icon('refresh', loading ? 'pw-spin' : '')} ${loading ? 'Recargando…' : 'Recargar'}
      </button>
    </div>
  </div>
  ${pw.error ? `<div class="pw-refresh-error" role="status">${icon('alert')}<span>${esc(pw.error)}</span></div>` : ''}`;
  const aboutSource = live
    ? `Datos en directo consultados el ${dateLabel}; fuentes:`
    : `Instantánea del ${dateLabel}; los datos en vivo están en`;
  const about = `
    <div class="callout pwx-about">
      ${icon('info')}
      <div><strong>Datos de PortWatch.</strong> ${esc(pw.rules || '')} <strong>PortWatch Lab</strong> puntúa el avance por etapas (0-30 para llegar a «Jugable») y el resto valora tasa de fotogramas, fidelidad gráfica y uso de memoria. <strong>PortWatch VI</strong> <span>aporta la referencia de los ports que Lab aún no puntúa o están retirados.</span> <span>${esc(aboutSource)}</span>
        <button class="link-btn" data-action="open-repo" data-url="${esc((pw.links && pw.links.lab) || 'https://portwatch-vi.xyz/')}">portwatch-vi.xyz</button> y
        <button class="link-btn" data-action="open-repo" data-url="${esc((pw.links && pw.links.vi) || 'https://portwatchvi.org/builds')}">portwatchvi.org</button>.
      </div>
    </div>`;
  return `
    <div class="pw-view pwx-view">
      <div class="page-head pwx-page-head">
        <div>
          <div class="page-kicker">PortWatch · avance de la comunidad</div>
          <h1 class="page-title">Progreso de los ports</h1>
          <p class="page-sub">Cómo de lejos llega cada port y cómo rinde según los probadores de PortWatch: etapas superadas (desde «Exe en marcha» hasta «Jugable»), tasa de fotogramas, fidelidad gráfica y uso de memoria. Los indicadores se miden sin Frame Generation, con trazado de rayos activado y a 1440p reescalado a 4K. Esta es la <strong>clasificación de PortWatch</strong> con su propia fórmula; la recomendación para tu PC (que combina estos datos con tus FPS estimados) está en <button class="link-btn" data-action="go-pc">Mi PC</button>.</p>
        </div>
      </div>
      ${statsHtml}
      <div class="pwx-shell">
        ${side}
        <div class="pwx-content">
          ${toolbar}
          ${sections}
          ${about}
        </div>
      </div>
    </div>`;
}

function openBuildModal(catalogId) {
  const entry = S.catalog.find((e) => e.id === catalogId);
  if (!entry || !entry.build) return;
  const commands = [
    entry.build.gitUrl ? `git clone ${entry.build.gitUrl}` : '',
    ...(entry.build.commands || []),
  ].filter(Boolean);
  const port = portById(catalogId);
  const exeHint = (port && port.exe) || '';
  openModal(`
    <div class="modal" role="dialog" aria-modal="true">
      <div class="modal-head">
        ${portIconHtml(entry, 'sm')}
        <div><h3>${esc(entry.name)} · Cómo instalarlo</h3><p>Se compila desde su repositorio</p></div>
      </div>
      <div class="modal-body">
        <p class="field-hint" style="margin:0">1. Instala los requisitos: <strong>Git</strong>, <strong>Visual Studio Build Tools</strong> (con la carga de trabajo «Desarrollo para el escritorio con C++») y <strong>Rust</strong> (rustup).</p>
        <p class="field-hint" style="margin:0">2. Abre PowerShell en la carpeta donde quieras guardar el proyecto y ejecuta:</p>
        <pre class="build-steps">${esc(commands.join('\n'))}</pre>
        <p class="field-hint" style="margin:0">3. Cuando termine la compilación, en Paddock pulsa «Añadir a mis ports» (si aún no está), abre «Editar» y elige la carpeta del proyecto. El ejecutable esperado es <code class="mono">${esc(exeHint || 'el indicado por el proyecto')}</code>; si tu build usa otro nombre, selecciónalo con «Examinar».</p>
      </div>
      <div class="modal-foot">
        <button class="btn ghost" data-modal-action="close">Cerrar</button>
        ${!port ? `<button class="btn primary" data-action="add-catalog" data-id="${esc(entry.id)}">${icon('plus')} Añadir a Mis ports</button>` : ''}
        ${entry.repo ? `<button class="btn" data-action="open-repo" data-url="${esc(entry.repo)}">${icon('external')} Abrir repositorio</button>` : ''}
        <button class="btn" data-modal-action="copy-build" data-text="${esc(commands.join('\n'))}">${icon('copy')} Copiar comandos</button>
      </div>
    </div>`, { type: 'build' });
}

async function startInstall(catalogId, { update = false, allowUnscanned = false } = {}) {
  if (UI.installing.has(catalogId)) return;
  if (!UI.installPending) UI.installPending = new Set();
  if (UI.installPending.has(catalogId)) return;
  UI.installPending.add(catalogId);
  try {
    if (!allowUnscanned) {
      // Antes de descargar, comprobamos si hay antivirus disponible. Si no lo hay,
      // pedimos confirmación explícita (el SHA-256 se verifica igualmente).
      let status = null;
      try { status = await api('security:scanStatus'); } catch { status = null; }
      if (status && status.defender === false) {
        const entry = S.catalog.find((e) => e.id === catalogId);
        const name = entry ? entry.name : catalogId;
        UI.installPending.delete(catalogId);
        openConfirm({
          title: 'Windows Defender no está disponible',
          message: `<p>No se ha encontrado Windows Defender en este equipo, así que no se puede analizar ${esc(name)} en busca de virus. La descarga se comprobará igualmente con su <strong>SHA-256 oficial</strong>, la estructura del paquete y la cabecera PE de sus ejecutables.</p>
            <p>¿Quieres instalar${update ? '/actualizar' : ''} ${esc(name)} de todas formas bajo tu responsabilidad?</p>`,
          confirmLabel: 'Instalar de todas formas',
          danger: true,
          onConfirm: async () => { await startInstall(catalogId, { update, allowUnscanned: true }); },
        });
        return;
      }
    }
  } finally {
    UI.installPending.delete(catalogId);
  }
  if (UI.installing.has(catalogId)) return;
  UI.installing.add(catalogId);
  delete UI.installErrors[catalogId];
  UI.installProgress[catalogId] = { phase: 'start', percent: 0, message: update ? 'Iniciando actualización…' : 'Iniciando descarga…' };
  UI.keepScroll = true;
  render();
  try {
    const res = await api('catalog:install', { id: catalogId, allowUnscanned: Boolean(allowUnscanned) });
    UI.installing.delete(catalogId);
    delete UI.installProgress[catalogId];
    const entry = S.catalog.find((e) => e.id === catalogId);
    const name = entry ? entry.name : catalogId;
    const ver = res.result && res.result.version ? res.result.version : '';
    const scan = res.result && res.result.scan ? res.result.scan : null;
    const scanned = Boolean(scan && scan.defender === 'clean');
    const suffix = scanned
      ? 'verificado (SHA-256) y analizado con Windows Defender'
      : 'verificado (SHA-256); Windows Defender no estaba disponible para analizarlo';
    toast((update ? `${name} actualizado a ${ver} y ${suffix}.` : `${name} ${ver} instalado, ${suffix}.`).replace(/\s+/g, ' '), 'ok', 6000);
    S = await api('app:getState');
    UI.keepScroll = true;
    render();
  } catch (err) {
    UI.installing.delete(catalogId);
    delete UI.installProgress[catalogId];
    UI.installErrors[catalogId] = err.message;
    UI.keepScroll = true;
    render();
    toast(err.message, 'err', 6000);
  }
}

/* --------------------------------------------------------------------------
   Actualizaciones: notas de la versión (Markdown saneado) y modal
   -------------------------------------------------------------------------- */
function inlineMarkdown(raw) {
  let out = esc(String(raw == null ? '' : raw));
  const tokens = [];
  const stash = (html) => {
    tokens.push(html);
    return `\u0000${tokens.length - 1}\u0000`;
  };
  out = out.replace(/`([^`]+)`/g, (_, code) => stash(`<code>${code}</code>`));
  // Los enlaces se apartan antes de aplicar énfasis: así los _ o * de una URL
  // no se convierten en <em>/<strong> dentro del atributo data-url.
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => (
    stash(`<button type="button" class="notes-link" data-action="open-repo" data-url="${url}">${label}</button>`)
  ));
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/__([^_]+)__/g, '<strong>$1</strong>');
  out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  out = out.replace(/(^|[^\w_])_([^_\n]+)_(?![\w_])/g, '$1<em>$2</em>');
  out = out.replace(/~~([^~]+)~~/g, '<s>$1</s>');
  out = out.replace(/\u0000(\d+)\u0000/g, (_, idx) => tokens[Number(idx)]);
  return out;
}

/** Convierte las notas de un release (Markdown) en HTML seguro para la app. */
function renderReleaseNotes(markdown) {
  const text = String(markdown || '').replace(/\r\n?/g, '\n');
  if (!text.trim()) return '<p class="notes-empty">Esta versión no incluye notas de cambios.</p>';
  const lines = text.split('\n');
  const out = [];
  const lists = [];
  const closeLists = (toIndent = -1) => {
    while (lists.length && lists[lists.length - 1].indent > toIndent) out.push(`</${lists.pop().tag}>`);
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (/^\s*```/.test(line)) {
      closeLists();
      i += 1;
      const code = [];
      while (i < lines.length && !/^\s*```/.test(lines[i])) { code.push(lines[i]); i += 1; }
      if (i < lines.length) i += 1;
      out.push(`<pre class="notes-code"><code>${esc(code.join('\n'))}</code></pre>`);
      continue;
    }
    if (!trimmed) { closeLists(); i += 1; continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) { closeLists(); out.push('<hr>'); i += 1; continue; }
    const heading = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (heading) {
      closeLists();
      const level = Math.min(4, heading[1].length + 1);
      out.push(`<h${level} class="notes-h">${inlineMarkdown(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }
    if (/^>\s?/.test(trimmed)) {
      closeLists();
      const quote = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quote.push(inlineMarkdown(lines[i].replace(/^\s*>\s?/, '')));
        i += 1;
      }
      out.push(`<blockquote class="notes-quote">${quote.join('<br>')}</blockquote>`);
      continue;
    }
    const item = line.match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
    if (item) {
      const indent = Math.floor(item[1].replace(/\t/g, '  ').length / 2);
      const tag = /\d/.test(item[2]) ? 'ol' : 'ul';
      closeLists(indent);
      const top = lists[lists.length - 1];
      if (!top || top.indent < indent) {
        lists.push({ tag, indent });
        out.push(`<${tag} class="notes-list">`);
      } else if (top.tag !== tag) {
        out.push(`</${lists.pop().tag}>`);
        lists.push({ tag, indent });
        out.push(`<${tag} class="notes-list">`);
      }
      out.push(`<li>${inlineMarkdown(item[3])}</li>`);
      i += 1;
      continue;
    }
    closeLists();
    const para = [trimmed];
    i += 1;
    while (i < lines.length && lines[i].trim()
      && !/^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|>|```)/.test(lines[i])
      && !/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(lines[i])) {
      para.push(lines[i].trim());
      i += 1;
    }
    out.push(`<p>${para.map(inlineMarkdown).join('<br>')}</p>`);
  }
  closeLists();
  return `<div class="release-notes" translate="no">${out.join('')}</div>`;
}

function renderUpdateNotesArea() {
  const st = UI.updateNotes;
  if (!st) return '';
  const info = st.info || {};
  const showTranslated = Boolean(st.hasTranslation && !st.showOriginal);
  const body = showTranslated ? renderReleaseNotes(st.notesEs) : renderReleaseNotes(info.notes);
  let status = '';
  if (st.loading) {
    status = `<div class="notes-status loading"><span class="spin-ico">${icon('refresh')}</span><span>Traduciendo las novedades al español…</span></div>`;
  } else if (st.error) {
    status = `<div class="notes-status warn">${icon('alert')}<span>No se pudieron traducir automáticamente: ${esc(st.error)} Se muestran las notas originales.</span><button type="button" class="btn sm" data-action="update-notes-retry">${icon('refresh')} Reintentar</button></div>`;
  } else if (st.hasTranslation) {
    status = `<div class="notes-status ok">${icon('check')}<span>${st.showOriginal ? 'Mostrando las notas originales.' : 'Notas traducidas automáticamente al español (pueden contener imprecisiones).'}</span><button type="button" class="btn sm" data-action="${st.showOriginal ? 'update-notes-translated' : 'update-notes-original'}">${icon('file')} ${st.showOriginal ? 'Ver en español' : 'Ver original'}</button></div>`;
  } else if (st.skipped) {
    status = `<div class="notes-status">${icon('info')}<span>Las notas ya están en español.</span></div>`;
  }
  return `${status}<div class="release-notes-wrap">${body}</div>`;
}

function refreshUpdateNotesDom() {
  const area = document.getElementById('update-notes-area');
  if (area) area.innerHTML = renderUpdateNotesArea();
}

async function translateOpenNotes(portId) {
  const st = UI.updateNotes;
  if (!st || st.portId !== portId || st.loading) return;
  if (st.hasTranslation || st.skipped) return;
  st.loading = true;
  st.error = '';
  refreshUpdateNotesDom();
  let res;
  try {
    res = await api('updates:translate', { portId, lang: 'es' });
  } catch (err) {
    res = { ok: false, __error: err.message };
  }
  if (!UI.updateNotes || UI.updateNotes !== st) return; // se cerró el modal o cambió de port
  st.loading = false;
  if (res && res.ok) {
    if (res.translated && res.notes) {
      st.hasTranslation = true;
      st.notesEs = res.notes;
      st.showOriginal = false;
      st.error = '';
      if (st.info) st.info.translatedNotes = res.notes;
    } else if (res.skipped) {
      st.skipped = true;
    } else {
      st.error = 'el traductor no devolvió texto';
    }
  } else {
    st.error = (res && (res.__error || res.error)) || 'no se pudo conectar con el traductor';
  }
  refreshUpdateNotesDom();
}

function openUpdateModal(info) {
  const port = portById(info.portId);
  const iconPort = port || { name: info.portName, monogram: String(info.portName || '?').slice(0, 1).toUpperCase(), colors: ['#ff2d87', '#ff8a3d'] };
  const sourceTag = info.source === 'tag' ? 'etiqueta de GitHub' : (info.source === 'release' ? 'release de GitHub' : '');
  const published = info.publishedAt ? fmtDate(info.publishedAt) : '';
  const hasLatest = Boolean(info.latestVersion);
  const canInstall = Boolean(hasLatest && info.canAutoUpdate && (info.updateAvailable || !info.versionKnown));
  const statusText = info.updateAvailable
    ? 'Hay una versión nueva disponible.'
    : (info.versionKnown ? 'Ya tienes la última versión instalada.' : 'No se pudo detectar la versión instalada; puedes instalar la última publicada.');
  openModal(`
    <div class="modal update-modal" role="dialog" aria-modal="true">
      <div class="modal-head update-head">
        ${portIconHtml(iconPort)}
        <div class="grow" style="min-width:0">
          <h3>Novedades de ${esc(info.portName)}</h3>
          <p>${esc(info.latestName || (hasLatest ? `Versión ${verLabel(info.latestVersion)}` : 'Última versión'))}${published ? ` · publicada el ${esc(published)}` : ''}${sourceTag ? ` · ${esc(sourceTag)}` : ''}</p>
        </div>
        <button type="button" class="icon-btn" data-modal-action="close" title="Cerrar (Esc)" aria-label="Cerrar (Esc)">${icon('x')}</button>
      </div>
      <div class="modal-body update-body">
        <div class="update-versions">
          <div class="update-ver ${info.updateAvailable ? 'old' : ''}">
            <span class="update-ver-k">Instalada</span>
            <strong>${info.versionKnown ? esc(verLabel(info.currentVersion)) : 'Desconocida'}</strong>
            <small>${info.versionKnown ? (info.currentSource === 'local' ? 'detectada en la carpeta del port' : 'según el registro de instalación') : 'no se pudo detectar en la carpeta'}</small>
          </div>
          <div class="update-arrow">${icon('arrowRight')}</div>
          <div class="update-ver ${info.updateAvailable ? 'new' : 'same'}">
            <span class="update-ver-k">Última publicada</span>
            <strong>${esc(hasLatest ? verLabel(info.latestVersion) : '—')}</strong>
            <small>${info.updateAvailable ? 'actualización disponible' : (info.versionKnown ? 'estás al día' : 'puedes instalar esta versión')}</small>
          </div>
        </div>
        ${!info.ok && info.error ? `<div class="update-note warn">${icon('alert')} <span>No se pudo consultar GitHub: ${esc(info.error)}${hasLatest ? ' Se muestran los últimos datos guardados.' : ''}</span></div>` : ''}
        ${info.canAutoUpdate
    ? `<div class="update-note">${icon('download')} <span>${statusText} Paddock descarga el release oficial, comprueba su SHA-256 y lo instala en <code class="mono">${esc(((S.app && S.app.portsDir) || 'ports') + '\\' + info.portId)}</code>. Tus partidas y ajustes no se tocan.</span></div>`
    : `<div class="update-note">${icon('info')} <span>${statusText} Este port no tiene descarga oficial automática: si hay una versión nueva, tendrás que actualizarlo desde su repositorio o compilarlo de nuevo.</span></div>`}
        <div id="update-notes-area">${renderUpdateNotesArea()}</div>
      </div>
      <div class="modal-foot">
        <button class="btn ghost" data-modal-action="close">Cerrar</button>
        ${info.htmlUrl ? `<button class="btn" data-action="open-repo" data-url="${esc(info.htmlUrl)}">${icon('external')} Ver en GitHub</button>` : ''}
        ${canInstall ? `<button class="btn primary" data-action="update-port" data-id="${esc(info.portId)}">${icon('download')} ${info.updateAvailable ? `Actualizar a ${esc(verLabel(info.latestVersion))}` : `Instalar la última (${esc(verLabel(info.latestVersion))})`}</button>` : ''}
      </div>
    </div>`, { type: 'update', portId: info.portId });
}

async function openUpdateNotes(portId) {
  try {
    const info = await api('updates:notes', { portId });
    UI.updateNotes = {
      portId,
      info,
      notesEs: info.translatedNotes || '',
      hasTranslation: Boolean(info.translatedNotes),
      // En inglés se muestran las notas originales (la traducción al español
      // solo se pide desde la interfaz en español o si el usuario la elige).
      showOriginal: uiLang() === 'en',
      loading: false,
      skipped: false,
      error: '',
    };
    openUpdateModal(info);
    if (uiLang() === 'es' && info.notes && String(info.notes).trim() && !info.translatedNotes) {
      translateOpenNotes(portId);
    }
  } catch (err) {
    toast(err.message, 'err', 5200);
  }
}

async function runUpdateBatch(targets, { allowUnscanned = false } = {}) {
  for (const target of targets) {
    await startInstall(target.id, { update: true, allowUnscanned });
  }
}

async function updateAllPorts() {
  if (UI.updatingAll) return;
  const targets = S.ports.filter((p) => p.installed && hasUpdate(p) && canUpdatePort(p) && !installBusy(p.id)).map((p) => ({ id: p.id, name: p.name }));
  if (!targets.length) return;
  let status = null;
  try { status = await api('security:scanStatus'); } catch { status = null; }
  if (status && status.defender === false) {
    // Una sola confirmación para todo el lote (antes se abría un confirm por
    // port y solo quedaba el del último).
    const names = targets.map((t) => esc(t.name)).join(', ');
    openConfirm({
      title: 'Windows Defender no está disponible',
      message: `<p>No se ha encontrado Windows Defender en este equipo, así que no se pueden analizar estos ports antes de actualizarlos: <strong>${names}</strong>.</p>
        <p>Las descargas se comprobarán igualmente con su <strong>SHA-256 oficial</strong>, la estructura del paquete y la cabecera PE de sus ejecutables.</p>
        <p>¿Quieres actualizarlos de todas formas bajo tu responsabilidad?</p>`,
      confirmLabel: 'Actualizar de todas formas',
      danger: true,
      onConfirm: async () => {
        UI.updatingAll = true;
        try { await runUpdateBatch(targets, { allowUnscanned: true }); } finally { UI.updatingAll = false; }
      },
    });
    return;
  }
  UI.updatingAll = true;
  try {
    await runUpdateBatch(targets, { allowUnscanned: false });
  } finally {
    UI.updatingAll = false;
  }
}

async function runUpdateCheck() {
  if (S.updates && S.updates.checking) return;
  if (UI.busy.has('updates')) return;
  UI.busy.add('updates');
  try {
    const res = await api('updates:check');
    S = await api('app:getState');
    UI.keepScroll = true;
    render();
    if (res && res.ok) {
      const n = res.available ? res.available.length : 0;
      const failedN = res.failed ? res.failed.length : 0;
      if (n > 0) {
        toast(`${n} actualización${n === 1 ? '' : 'es'} disponible${n === 1 ? '' : 's'}: ${res.available.map((a) => a.name).join(', ')}.`, 'ok', 5200);
      } else if (failedN > 0) {
        toast(`No se pudieron comprobar ${failedN} port${failedN === 1 ? '' : 's'}: ${res.failed.map((f) => `${f.name} (${f.error})`).join(' · ')}`, 'info', 5600);
      } else {
        toast('Todos los ports instalados están al día.', 'ok', 3400);
      }
    }
  } catch (err) {
    toast(err.message, 'err', 5200);
  } finally {
    UI.busy.delete('updates');
  }
}

/* --------------------------------------------------------------------------
   Vista: Mi PC (hardware, ranking en directo y estimación de FPS)
   -------------------------------------------------------------------------- */
const QUALITY_LABEL = { quality: 'Calidad', balanced: 'Equilibrado', performance: 'Rendimiento', ultra: 'Ultra rendimiento' };
const UPSCALER_NAME = { native: 'Nativo', dlss: 'DLSS', fsr: 'FSR', xess: 'XeSS' };

function hwCard(iconName, label, value, sub, chips = []) {
  return `
    <div class="hw-card">
      <div class="hw-ico">${icon(iconName)}</div>
      <div class="hw-body">
        <div class="hw-label">${esc(label)}</div>
        <div class="hw-value">${esc(value)}</div>
        <div class="hw-sub">${sub}</div>
        ${chips.length ? `<div class="hw-chips">${chips.map((c) => `<span class="badge ${c.cls || ''}">${esc(c.text)}</span>`).join('')}</div>` : ''}
      </div>
    </div>`;
}

function renderHardwareCards(hw) {
  const gpu = hw.gpu;
  const vendorName = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', other: 'Otra' }[gpu.vendor] || 'Otra';
  const gpuChips = [{ text: vendorName, cls: 'info' }];
  if (gpu.rayTracing) gpuChips.push({ text: 'Ray Tracing', cls: 'ok' });
  if (gpu.dlssFg) gpuChips.push({ text: 'DLSS FG', cls: 'ok' });
  if (gpu.mfg) gpuChips.push({ text: 'Multi Frame Gen', cls: 'ok' });
  if (gpu.fsrFg) gpuChips.push({ text: 'FSR FG', cls: 'ok' });
  if (gpu.xessFg) gpuChips.push({ text: 'XeSS FG', cls: 'ok' });
  if (gpu.laptop) gpuChips.push({ text: 'Portátil', cls: '' });
  const cards = [
    hwCard('monitor', 'Tarjeta gráfica', gpu.name, `${gpu.vramGb ? `${gpu.vramGb} GB de VRAM` : 'VRAM no detectada'} · driver ${esc(gpu.driverPretty || t('desconocido'))}`, gpuChips),
    hwCard('cpu', 'Procesador', hw.cpu.name, `${hw.cpu.cores} núcleos · ${hw.cpu.threads} hilos${hw.cpu.maxClockMhz ? ` · ${(hw.cpu.maxClockMhz / 1000).toFixed(1)} GHz` : ''}`),
    hwCard('ram', 'Memoria RAM', `${hw.ramGb} GB`, 'Memoria del sistema'),
    hwCard('gamepad', 'Pantalla principal', `${hw.display.width} × ${hw.display.height} · ${hw.display.refresh} Hz`, `Escalado del sistema: ${Math.round((hw.display.scaleFactor || 1) * 100)}%`),
  ];
  if (hw.disk) {
    cards.push(hwCard('data', 'Disco del juego', `${hw.disk.freeGb} GB libres`, `Unidad ${esc(hw.disk.root)} · ${hw.disk.totalGb} GB en total`));
  }
  cards.push(hwCard('windows', 'Sistema operativo', hw.os.caption || 'Windows', `Versión ${esc(hw.os.version || '')} · compilación ${esc(hw.os.build || '')}`));
  return `<div class="hw-grid">${cards.join('')}</div>`;
}

function renderConfigChips(o) {
  if (!o) return '';
  const chips = [
    o.console === 'series-s' ? 'Perfil Series S' : 'Perfil Series X',
    o.rt ? 'Ray Tracing activado' : 'Sin Ray Tracing',
    o.upscaler === 'native' ? 'Resolución nativa' : `${UPSCALER_NAME[o.upscaler]} ${QUALITY_LABEL[o.quality] || ''}`,
    'Sin Frame Generation (FPS reales)',
    `Salida ${String(o.resolution || '').replace('k', 'K')}`,
  ];
  return chips.map((c) => `<span class="rec-chip">${esc(c.trim())}</span>`).join('');
}

function renderPcBestCard(adv) {
  const best = adv.ranking[0];
  const port = best && portById(best.portId);
  if (!best || !port) return '';
  const est = adv.bestEstimate;
  const rec = adv.recommended;
  const action = port.installed
    ? `${!port.isActive ? `<button class="btn sm" data-action="select-port" data-id="${esc(port.id)}">${icon('check')} Usar este port</button>` : ''}
       <button class="btn primary" data-action="play" data-id="${esc(port.id)}">${icon('play')} Jugar con ${esc(port.name)}</button>`
    : missingPortAction(port, { small: false, installing: UI.installing.has(port.id) });
  const counted = best.factors ? best.factors.filter((f) => f.available && f.score != null) : [];
  return `
    <section class="best-card best-card-wide">
      <div class="best-card-head">
        ${portIconHtml(port, 'lg')}
        <div class="grow">
          <div class="best-card-kicker">${icon('trophy')} Nº 1 · ${esc(best.grade)}</div>
          <div class="best-card-name" translate="no">${esc(port.name)}</div>
          <div class="best-card-tag">${esc(port.tagline || 'Port personalizado')}</div>
        </div>
        <div class="score-dial ${scoreTone(best.score)}" title="Nota conjunta para tu equipo"><strong>${best.score}</strong><span>/100</span></div>
      </div>
      <div class="score-bar"><div class="score-bar-fill ${scoreTone(best.score)}" style="width:${Math.max(0, Math.min(100, best.score))}%"></div></div>
      <div class="best-card-cols">
        <div>
          <div class="mini-head">${icon('check')} Por qué es el mejor para tu PC</div>
          <ul class="reason-list">${best.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
        </div>
        ${best.cautions.length ? `
        <div>
          <div class="mini-head warn">${icon('alert')} A tener en cuenta</div>
          <ul class="reason-list cautions">${best.cautions.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
        </div>` : ''}
      </div>
      ${best.factors ? `
      <div class="best-factors-block">
        <div class="mini-head">${icon('progress')} Desglose de la nota <span class="mini-note">media ponderada de ${counted.length} factores con datos · los factores sin dato no cuentan y se marcan «sin datos»</span></div>
        ${factorGridHtml(best)}
      </div>` : ''}
      <div class="best-rec">
        <div class="best-rec-label">Configuración recomendada para tu PC ${est ? `· ≈ ${est.fps} fps reales sin Frame Generation` : ''}</div>
        <div class="best-rec-chips">${renderConfigChips(rec)}</div>
      </div>
      <div class="best-card-foot">
        ${action}
        <button class="btn sm" data-action="edit-port" data-id="${esc(port.id)}">${icon('edit')} Editar</button>
      </div>
    </section>`;
}

function renderRanking(adv) {
  return `
    <div class="rank-list">
      ${adv.ranking.map((item) => {
    const p = portById(item.portId);
    if (!p) return '';
    return `
          <div class="rank-item ${item.rank === 1 ? 'top' : ''}" data-rank-port="${esc(item.portId)}">
            <div class="rank-num">${item.rank}</div>
            ${portIconHtml(p, 'sm')}
            <div class="rank-main">
              <div class="rank-name">
                <span>${esc(p.name)}</span>
                ${item.rank === 1 ? `<span class="badge best">${icon('trophy')} Nº 1</span>` : ''}
                ${item.installed ? '<span class="badge ok">Instalado</span>' : ''}
              </div>
              <div class="rank-bar"><div class="rank-bar-fill ${scoreTone(item.score)}" style="width:${Math.max(0, Math.min(100, item.score))}%"></div></div>
              <div class="rank-factors">${factorChipsHtml(item)}</div>
              <div class="rank-meta"><span>${esc(item.grade)}</span> · <span>${esc(item.reasons[0] || '')}</span>${item.cautions[0] ? ` · <span class="rank-warn">${esc(item.cautions[0])}</span>` : ''}</div>
            </div>
            <div class="rank-side">
              <div class="rank-score">${item.score}<small>/100</small></div>
              <div class="rank-fps" title="FPS reales estimados sin Frame Generation con la configuración recomendada">${icon('bolt')} ≈ ${item.fps != null ? item.fps : '—'} fps reales</div>
            </div>
          </div>`;
  }).join('')}
    </div>`;
}

function renderFpsResults() {
  if (UI.pc.error) {
    return `<div class="fps-loading" style="color:var(--err)">${icon('alert')} ${esc(UI.pc.error)}</div>`;
  }
  if (!UI.pc.results) {
    return `<div class="fps-loading">${icon('bolt')} Calculando estimaciones con tu ${esc((S.hardware && S.hardware.gpu && S.hardware.gpu.name) || 'GPU')}…</div>`;
  }
  const results = UI.pc.results;
  const max = Math.max(1, ...results.map((r) => r.fps));
  const order = (S.advisor && S.advisor.ranking ? S.advisor.ranking.map((r) => r.portId) : results.map((r) => r.portId));
  const rows = order.map((portId) => {
    const est = results.find((r) => r.portId === portId);
    const port = portById(portId);
    if (!est || !port) return '';
    const eff = est.effective;
    const tags = [
      eff.console === 'series-s' ? 'Series S' : 'Series X',
      eff.rt ? 'RT' : 'Sin RT',
      eff.upscaler === 'native' ? 'Nativo' : `${UPSCALER_NAME[eff.upscaler]} ${QUALITY_LABEL[eff.quality] || ''}`,
      eff.fg ? 'Frame Generation' : null,
      eff.resolution === '1080p' ? '1080p' : eff.resolution === '4k' ? '4K' : null,
    ].filter(Boolean);
    const rank = rankFor(portId);
    return `
      <div class="fps-row ${rank && rank.rank === 1 ? 'top' : ''}">
        <div class="fps-port">
          ${portIconHtml(port, 'sm')}
          <div class="fps-port-text">
            <div class="fps-name"><span translate="no">${esc(port.name)}</span> ${!port.installed ? '<span class="fps-uninstalled">no instalado</span>' : ''}</div>
            <div class="fps-tags">${tags.map((t) => `<span>${esc(t.trim())}</span>`).join('')}</div>
          </div>
        </div>
        <div class="fps-bar-wrap">
          <div class="fps-bar"><div class="fps-bar-fill" style="width:${Math.max(4, Math.round((est.fps / max) * 100))}%"></div></div>
          ${est.notes.length ? `<div class="fps-note">${icon('info')} ${esc(est.notes[0])}</div>` : ''}
        </div>
        <div class="fps-value">
          <strong>${est.fps}</strong><span>fps reales</span>
          <small>sin Frame Generation</small>
        </div>
      </div>`;
  }).join('');
  return `<div class="fps-list">${rows}</div>`;
}

function renderFpsEstimator() {
  const hw = S.hardware;
  const o = UI.pc.options || S.advisor.recommended;
  const opt = (value, label, current) => `<option value="${esc(value)}" ${String(current) === String(value) ? 'selected' : ''}>${esc(label)}</option>`;
  return `
    <section class="card fps-card">
      <div class="fps-head">
        <div>
          <div class="card-title">${icon('bolt')} Estimación de FPS reales <span class="fps-card-tag">sin Frame Generation</span></div>
          <p class="preview-hint">Fotogramas renderizados de verdad con tu ${esc(hw.gpu.name)}. Cambia el perfil de consola, el RT, la resolución, el reescalado o la calidad y se recalcula al momento para todos los ports. Son cifras orientativas, no un benchmark real.</p>
        </div>
        <div class="fps-presets">
          <button class="btn sm" data-action="fps-preset" data-preset="recommended">${icon('sparkles')} Recomendado para mi PC</button>
          <button class="btn sm" data-action="fps-preset" data-preset="quality" title="Series X, RT activado, máxima calidad de reescalado, sin Frame Generation">Máxima calidad</button>
          <button class="btn sm" data-action="fps-preset" data-preset="performance" title="Series S, sin RT, 1080p, reescalado en Rendimiento, sin Frame Generation">Máximo rendimiento</button>
          <button class="btn sm" data-action="fps-preset" data-preset="nort" title="Quita el trazado de rayos manteniendo el resto de opciones">Sin RT</button>
        </div>
      </div>
      <div class="fps-controls">
        <div class="field">
          <label class="field-label" for="fps-console">Perfil de consola</label>
          <select class="select sm" id="fps-console" data-pc-control="console">
            ${opt('series-x', 'Series X · más calidad', o.console)}
            ${opt('series-s', 'Series S · más FPS', o.console)}
          </select>
        </div>
        <div class="field">
          <label class="field-label" for="fps-rt">Trazado de rayos (RT)</label>
          <select class="select sm" id="fps-rt" data-pc-control="rt">
            ${opt('false', 'Sin RT · más FPS', o.rt)}
            ${opt('true', 'Con RT · más calidad', o.rt)}
          </select>
        </div>
        <div class="field">
          <label class="field-label" for="fps-res">Resolución de salida</label>
          <select class="select sm" id="fps-res" data-pc-control="resolution">
            ${opt('1080p', '1080p', o.resolution)}
            ${opt('1440p', '1440p', o.resolution)}
            ${opt('4k', '4K', o.resolution)}
          </select>
        </div>
        <div class="field">
          <label class="field-label" for="fps-up">Reescalado</label>
          <select class="select sm" id="fps-up" data-pc-control="upscaler">
            ${opt('native', 'Nativo (sin reescalar)', o.upscaler)}
            ${opt('dlss', 'DLSS (NVIDIA RTX)', o.upscaler)}
            ${opt('fsr', 'FSR (cualquier GPU)', o.upscaler)}
            ${opt('xess', 'XeSS', o.upscaler)}
          </select>
        </div>
        <div class="field">
          <label class="field-label" for="fps-q">Calidad del reescalado</label>
          <select class="select sm" id="fps-q" data-pc-control="quality">
            ${opt('quality', 'Calidad', o.quality)}
            ${opt('balanced', 'Equilibrado', o.quality)}
            ${opt('performance', 'Rendimiento', o.quality)}
            ${opt('ultra', 'Ultra rendimiento', o.quality)}
          </select>
        </div>
      </div>
      <div class="field-hint" id="fps-status">Estimación orientativa de fotogramas reales (sin Frame Generation): se recalcula al cambiar cualquier opción. No es un benchmark real; los FPS varían según la escena, los drivers y la versión del port.</div>
      <div id="fps-results">${renderFpsResults()}</div>
    </section>`;
}

/* --------------------------------------------------------------------------
   Frame Generation (apartado propio, separado de los FPS reales)
   -------------------------------------------------------------------------- */
const FG_MODE_LABELS = { auto: 'Automática', dlss: 'DLSS FG', fsr: 'FSR FG', xess: 'XeSS FG' };

function gpuFgSummary(gpu) {
  if (!gpu) return '';
  const name = `Tu ${gpu.name || 'GPU'}`;
  const parts = [];
  if (gpu.vendor === 'nvidia') {
    if (gpu.dlssFg && gpu.mfg) parts.push('DLSS FG 2x/3x/4x (Multi Frame Generation)');
    else if (gpu.dlssFg) parts.push('DLSS FG 2x');
    else if (gpu.rayTracing) parts.push('DLSS FG 2x en ports compatibles con MFG Unlocker');
  }
  if (gpu.fsrFg) parts.push('FSR FG 2x');
  if (gpu.vendor === 'intel' && gpu.xessFg) parts.push('XeSS FG 2x');
  if (!parts.length) return `${name} no admite Frame Generation: solo se pueden estimar los FPS reales sin FG.`;
  return `${name} admite: ${parts.join(' · ')}.`;
}

function renderFgSummary() {
  const on = UI.pc.fg && UI.pc.fg.on !== false;
  const fg = UI.pc.fgResults;
  const base = UI.pc.results || [];
  if (!fg || !fg.length) return '';
  if (!on) {
    return `<span class="badge info">${icon('info')} Frame Generation desactivado: se muestran los FPS reales (sin fotogramas generados)</span>`;
  }
  const active = fg.filter((r) => r.effective && r.effective.fg && r.fgFps != null);
  if (!active.length) {
    return `<span class="badge warn">${icon('alert')} Frame Generation no disponible con esta configuración en ningún port</span>`;
  }
  const order = S.advisor && S.advisor.ranking ? S.advisor.ranking.map((r) => r.portId) : fg.map((r) => r.portId);
  const first = order.map((id) => fg.find((r) => r.portId === id)).find((r) => r && r.effective && r.effective.fg && r.fgFps != null);
  const baseEst = first ? base.find((r) => r.portId === first.portId) : null;
  const gain = baseEst && baseEst.fps ? Math.round(((first.fgFps - baseEst.fps) / baseEst.fps) * 100) : 0;
  const port = first ? portById(first.portId) : null;
  return `<span class="badge ok">${icon('check')} ${active.length} de ${fg.length} ports con Frame Generation</span>
    ${first ? `<span class="badge">${esc(port ? port.name : first.portId)}: ${baseEst ? baseEst.fps : first.rawFps} fps reales → ${first.fgFps} fps mostrados (+${gain}%)</span>` : ''}`;
}

function renderFgResults() {
  if (UI.pc.error) {
    return `<div class="fps-loading" style="color:var(--err)">${icon('alert')} ${esc(UI.pc.error)}</div>`;
  }
  const fg = UI.pc.fgResults;
  if (!fg) {
    return `<div class="fps-loading">${icon('sparkles')} Simulando Frame Generation con tu ${esc((S.hardware && S.hardware.gpu && S.hardware.gpu.name) || 'GPU')}…</div>`;
  }
  const on = UI.pc.fg && UI.pc.fg.on !== false;
  const max = Math.max(1, ...fg.map((r) => (r.fgFps != null ? r.fgFps : r.fps)));
  const order = S.advisor && S.advisor.ranking ? S.advisor.ranking.map((r) => r.portId) : fg.map((r) => r.portId);
  const rows = order.map((portId) => {
    const est = fg.find((r) => r.portId === portId);
    const port = portById(portId);
    if (!est || !port) return '';
    const eff = est.effective || {};
    const hasFg = Boolean(eff.fg && est.fgFps != null);
    const shown = hasFg ? est.fgFps : est.fps;
    const raw = hasFg ? est.rawFps : est.fps;
    const tags = [
      hasFg ? `<span class="fg-tag">${esc(est.fgLabel || 'Frame Generation')}</span>` : '<span class="fg-tag off">Sin FG</span>',
      `<span>${eff.console === 'series-s' ? 'Series S' : 'Series X'}</span>`,
      `<span>${eff.rt ? 'RT' : 'Sin RT'}</span>`,
      eff.upscaler === 'native' ? '<span>Nativo</span>' : `<span>${esc(UPSCALER_NAME[eff.upscaler] || eff.upscaler)} ${esc(QUALITY_LABEL[eff.quality] || '')}</span>`,
      `<span>${eff.resolution === '1080p' ? '1080p' : eff.resolution === '4k' ? '4K' : '1440p'}</span>`,
    ];
    const rank = rankFor(portId);
    const realPct = Math.max(2, Math.round((raw / max) * 100));
    const genPct = hasFg ? Math.max(0, Math.round((shown / max) * 100) - realPct) : 0;
    const notes = est.notes || [];
    // En filas con FG la primera nota es siempre el resumen "Con X: …"; solo
    // mostramos debajo avisos extra (p. ej. si MFG 3x/4x cae a 2x). Si el port
    // no tiene FG, priorizamos el aviso de Frame Generation sobre otros.
    const fgNote = notes.find((n) => /Frame Generation|Multi Frame|\bFG\b/.test(n));
    const note = hasFg ? (notes.find((n) => !/^Con .+: \d+ fps reales/.test(n)) || '') : (fgNote || notes[0] || '');
    const value = hasFg
      ? `<strong class="shown">${shown}</strong><span>fps mostrados</span><small>${raw} fps reales en pantalla</small>`
      : `<strong>${est.fps}</strong><span>fps reales</span><small>${on ? 'sin FG (no disponible)' : 'Frame Generation desactivado'}</small>`;
    return `
      <div class="fps-row fg-row ${hasFg ? 'has-fg' : 'na'} ${rank && rank.rank === 1 ? 'top' : ''}">
        <div class="fps-port">
          ${portIconHtml(port, 'sm')}
          <div class="fps-port-text">
            <div class="fps-name"><span translate="no">${esc(port.name)}</span> ${!port.installed ? '<span class="fps-uninstalled">no instalado</span>' : ''}</div>
            <div class="fps-tags">${tags.join('')}</div>
          </div>
        </div>
        <div class="fps-bar-wrap">
          <div class="fps-bar fg-bar">
            <div class="fg-bar-real" style="width:${realPct}%"></div>
            ${genPct > 0 ? `<div class="fg-bar-gen" style="left:${realPct}%;width:${genPct}%"></div>` : ''}
          </div>
          ${note ? `<div class="fps-note">${icon('info')} ${esc(note)}</div>` : ''}
        </div>
        <div class="fps-value">${value}</div>
      </div>`;
  }).join('');
  return `<div class="fps-list">${rows}</div>
    <div class="fg-legend">
      <span><i class="real"></i>Fotogramas reales</span>
      <span><i class="gen"></i>Fotogramas generados (no reducen la latencia)</span>
    </div>`;
}

function renderFgSection() {
  const hw = S.hardware;
  const gpu = (hw && hw.gpu) || {};
  const st = UI.pc.fg || defaultFgState();
  const on = st.on !== false;
  const mode = st.mode || 'auto';
  const mult = st.mult || '2x';
  const canMfg = Boolean(gpu.mfg);
  const modeAvail = {
    auto: true,
    dlss: gpu.vendor === 'nvidia' && Boolean(gpu.dlssFg || gpu.rayTracing),
    fsr: Boolean(gpu.fsrFg),
    xess: gpu.vendor === 'intel' && Boolean(gpu.xessFg),
  };
  const modes = [['auto', 'Automática'], ['dlss', 'DLSS FG'], ['fsr', 'FSR FG'], ['xess', 'XeSS FG']];
  const modeBtn = (id, label) => `<button type="button" class="fg-chip ${mode === id ? 'active' : ''}" data-action="fg-mode" data-mode="${id}" aria-pressed="${mode === id}"><span class="fg-dot ${modeAvail[id] ? 'ok' : 'no'}"></span>${esc(label)}</button>`;
  const multBtn = (id, label) => {
    const disabled = id !== '2x' && !canMfg;
    return `<button type="button" class="fg-chip ${mult === id ? 'active' : ''}" data-action="fg-mult" data-mult="${id}" aria-pressed="${mult === id}" ${disabled ? 'disabled title="Multi Frame Generation solo está disponible en RTX 50"' : ''}>${esc(label)}</button>`;
  };
  return `
    <section class="card fg-card">
      <div class="fps-head fg-head">
        <div>
          <div class="card-title">${icon('sparkles')} Frame Generation: cómo funcionaría</div>
          <p class="preview-hint">Apartado aparte para simular el Frame Generation con la misma configuración de arriba. Actívalo o quítalo, elige tecnología y multiplicador, y compara los FPS mostrados con los que se renderizan de verdad. Los fotogramas generados dan fluidez, pero no son rendimiento real ni reducen la latencia.</p>
        </div>
        <div class="fg-switch-row">
          <button type="button" class="fg-switch ${on ? 'on' : ''}" id="fg-on" role="switch" aria-checked="${on}" data-action="fg-toggle" title="${on ? 'Quitar Frame Generation' : 'Activar Frame Generation'}"><span class="fg-switch-dot"></span></button>
          <span class="fg-switch-state ${on ? '' : 'off'}">${on ? 'Frame Generation activado' : 'Frame Generation desactivado'}</span>
        </div>
      </div>
      <div class="fg-controls ${on ? '' : 'fg-off'}">
        <div class="fg-group">
          <div class="fg-group-label">${icon('toggle')} Tecnología</div>
          <div class="fg-chips">${modes.map(([id, label]) => modeBtn(id, label)).join('')}</div>
        </div>
        <div class="fg-group">
          <div class="fg-group-label">${icon('sparkles')} Fotogramas por fotograma real</div>
          <div class="fg-chips">${multBtn('2x', '2x · un fotograma generado')}${multBtn('3x', '3x · MFG')}${multBtn('4x', '4x · MFG')}</div>
        </div>
        <div class="fg-gpu-line">${esc(gpuFgSummary(gpu))}${canMfg ? '' : ' El Multi Frame Generation (3x/4x) solo está disponible en RTX 50; el resto de casos usa 2x.'}</div>
      </div>
      <div class="fg-summary" id="fg-summary">${renderFgSummary()}</div>
      <div id="fg-results">${renderFgResults()}</div>
      <div class="field-hint" id="fg-status">El Frame Generation añade un ~7% de coste de renderizado y no reduce la latencia: los FPS mostrados no equivalen a rendimiento real. Cifras orientativas según tu GPU y la versión de cada port.</div>
    </section>`;
}

const PC_TABS = [
  { id: 'overview', icon: 'cpu', label: 'Resumen', hint: 'Tu equipo y el mejor port' },
  { id: 'ranking', icon: 'trophy', label: 'Ranking', hint: 'Todos los ports por nota' },
  { id: 'sim', icon: 'bolt', label: 'Simulador FPS', hint: 'FPS reales y Frame Generation' },
  { id: 'help', icon: 'info', label: 'Cómo se calcula', hint: 'Factores, pesos y fórmula' },
];

function selectPcTab(tab) {
  if (!PC_TABS.some((item) => item.id === tab)) return;
  UI.pc.tab = tab;
  const page = document.querySelector('.pc-page');
  if (!page) return;
  page.querySelectorAll('[data-action="pc-tab"]').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-current', active ? 'true' : 'false');
  });
  page.querySelectorAll('[data-pc-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.pcPanel !== tab;
  });
  const main = document.getElementById('main');
  if (main) main.scrollTop = 0;
}

function selectPcSim(sim) {
  if (!['fps', 'fg'].includes(sim)) return;
  UI.pc.sim = sim;
  const page = document.querySelector('.pc-page');
  if (!page) return;
  page.querySelectorAll('[data-action="pc-sim"]').forEach((btn) => {
    const active = btn.dataset.sim === sim;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  page.querySelectorAll('[data-pc-sim-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.pcSimPanel !== sim;
  });
  const main = document.getElementById('main');
  if (main) main.scrollTop = 0;
}

function renderPc() {
  const hw = S.hardware;
  const adv = S.advisor;
  const detectedLabel = hw && hw.detectedAt
    ? new Date(hw.detectedAt).toLocaleString(uiLocale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    : '';
  const head = `
    <div class="page-head">
      <div>
        <div class="page-kicker">Análisis del equipo</div>
        <h1 class="page-title">Mi PC</h1>
        <p class="page-sub">Tu hardware, el ranking de ports para tu PC y un simulador de FPS. El Frame Generation se simula aparte y no entra en la nota.</p>
      </div>
      <div class="head-actions">
        ${adv && adv.ready ? `<span class="badge ok"><span class="dot live"></span> Ranking en directo</span>` : ''}
        <button type="button" class="btn" data-action="go-portwatch">${icon('progress')} Progreso en PortWatch</button>
        <button type="button" class="btn" data-action="refresh-hardware">${icon('refresh')} Volver a analizar</button>
      </div>
    </div>`;

  if (!hw || !hw.detected || !adv || !adv.ready) {
    return `<div class="pc-page">${head}
      <div class="empty-state pc-analyzing">
        ${icon('cpu')}
        <strong>Analizando tu PC…</strong>
        <span>Estamos consultando tu tarjeta gráfica, VRAM, procesador, memoria y pantalla. En unos segundos aparecerá aquí el ranking de ports y la estimación de FPS.</span>
        <button type="button" class="btn sm" data-action="refresh-hardware" style="margin-top:8px">${icon('refresh')} Analizar ahora</button>
      </div></div>`;
  }

  const tab = PC_TABS.some((item) => item.id === UI.pc.tab) ? UI.pc.tab : 'overview';
  const sim = UI.pc.sim === 'fg' ? 'fg' : 'fps';
  const tabs = PC_TABS.map((item) => `
    <button type="button" class="view-tab${tab === item.id ? ' active' : ''}" data-action="pc-tab" data-tab="${item.id}" aria-current="${tab === item.id ? 'true' : 'false'}">
      <span class="view-tab-ico">${icon(item.icon)}</span>
      <span class="view-tab-text"><strong>${esc(item.label)}</strong><span>${esc(item.hint)}</span></span>
    </button>`).join('');
  const panelAttrs = (id) => `class="pc-panel" data-pc-panel="${id}"${tab === id ? '' : ' hidden'}`;
  const factorHelp = [
    { key: 'rendimiento', name: 'Rendimiento', weight: '32 %', desc: 'FPS reales estimados en tu PC con la configuración recomendada, sin Frame Generation. 60 fps equivalen a 100; 48 fps puntúan más que 41.' },
    { key: 'fidelidad', name: 'Fidelidad gráfica', weight: '16 %', desc: 'Porcentaje de avance gráfico que mide PortWatch Lab. Si todavía no hay datos, el factor queda como «sin datos» y no cuenta.' },
    { key: 'estabilidad', name: 'Estabilidad', weight: '12 %', desc: 'Fallos por hora según PortWatch: 0 fallos/h equivalen a 100 y 2 o más a 0.' },
    { key: 'memoria', name: 'Uso de memoria', weight: '13 %', desc: '60 % de eficiencia según PortWatch + 40 % de encaje en la VRAM de tu GPU.' },
    { key: 'probadores', name: 'Confianza', weight: '7 %', desc: 'Escala logarítmica según cuántos probadores han enviado informes (el máximo se alcanza a partir de ~400).' },
    { key: 'calidad', name: 'Calidad PortWatch', weight: '15 %', desc: 'Nota de PortWatch Lab o, si no está disponible, de PortWatch VI / BuildWatch.' },
    { key: 'compatibilidad', name: 'Compatibilidad GPU', weight: '5 %', desc: 'Si tu GPU está entre las soportadas por el port.' },
  ];

  return `<div class="pc-page">
    ${head}
    <nav class="view-tabs" aria-label="Secciones de Mi PC">${tabs}</nav>

    <section ${panelAttrs('overview')}>
      <div class="block-head pc-first-head">
        <h2>Tus componentes</h2>
        <span class="count">Analizado el ${esc(detectedLabel)} · se actualiza al volver a analizar</span>
      </div>
      ${renderHardwareCards(hw)}
      <div class="block-head pc-block-gap">
        <h2>Mejor port para tu PC</h2>
        <span class="count">nota conjunta de rendimiento, fidelidad, estabilidad, memoria, probadores, calidad y compatibilidad</span>
      </div>
      ${renderPcBestCard(adv)}
    </section>

    <section ${panelAttrs('ranking')}>
      <div class="pc-panel-head">
        <div>
          <h2>Ranking completo</h2>
          <p>${adv.ranking.length} ports ordenados por nota para tu PC. Pasa el ratón por cada factor para ver su peso y explicación.</p>
        </div>
      </div>
      <div class="pc-panel-note">${icon('info')} <span>Los FPS de la lista son con la configuración recomendada (${esc(optionsSummary(adv.recommended, true))}). En la pestaña Simulador FPS puedes probar otros ajustes.</span></div>
      <div class="card rank-card">${renderRanking(adv)}</div>
    </section>

    <section ${panelAttrs('sim')}>
      <div class="sim-tabs">
        <button type="button" class="sim-tab${sim === 'fps' ? ' active' : ''}" data-action="pc-sim" data-sim="fps" aria-pressed="${sim === 'fps' ? 'true' : 'false'}">
          <span class="sim-tab-ico">${icon('bolt')}</span>
          <span class="sim-tab-text"><strong>FPS reales</strong><small>Sin Frame Generation</small></span>
        </button>
        <button type="button" class="sim-tab${sim === 'fg' ? ' active' : ''}" data-action="pc-sim" data-sim="fg" aria-pressed="${sim === 'fg' ? 'true' : 'false'}">
          <span class="sim-tab-ico">${icon('sparkles')}</span>
          <span class="sim-tab-text"><strong>Frame Generation</strong><small>FPS mostrados simulados</small></span>
        </button>
      </div>
      <div class="pc-sim-panel" data-pc-sim-panel="fps"${sim === 'fps' ? '' : ' hidden'}>${renderFpsEstimator()}</div>
      <div class="pc-sim-panel" data-pc-sim-panel="fg"${sim === 'fg' ? '' : ' hidden'}>${renderFgSection()}</div>
    </section>

    <section ${panelAttrs('help')}>
      <div class="pc-help-hero">
        <span class="pc-help-ico">${icon('info')}</span>
        <div>
          <h2>Cómo se calcula la nota</h2>
          <p>La nota conjunta es una media ponderada de 7 factores. Cada uno vale entre 0 y 100 y pesa distinto según lo que más afecta a la experiencia de juego en tu PC.</p>
        </div>
      </div>
      <div class="pc-help-grid">
        ${factorHelp.map((f) => `
          <div class="pc-help-factor">
            <div class="pc-help-factor-head">
              <span class="pc-help-factor-ico">${icon(FACTOR_ICONS[f.key] || 'info')}</span>
              <strong>${esc(f.name)}</strong>
              <span class="badge info">${esc(f.weight)}</span>
            </div>
            <p>${esc(f.desc)}</p>
          </div>`).join('')}
      </div>
      <div class="pc-help-notes">
        <div class="callout">
          ${icon('alert')}
          <div><strong>Factores sin dato.</strong> No cuentan en la media y se marcan como «sin datos». En ports sin datos de PortWatch se usan valores neutros (memoria 80, calidad 60) para no inflarlos ni hundirlos.</div>
        </div>
        <div class="callout">
          ${icon('check')}
          <div><strong>Estar instalado no suma puntos.</strong> Solo desempata entre ports con la misma nota.</div>
        </div>
        <div class="callout">
          ${icon('sparkles')}
          <div><strong>Frame Generation.</strong> No entra en la nota: es una simulación aparte que añade fotogramas mostrados a partir de los FPS reales, con su coste de renderizado.</div>
        </div>
      </div>
    </section>
  </div>`;
}

function ensureEstimates(force = false) {
  if (UI.view !== 'pc' || !S.advisor || !S.advisor.ready) return;
  if (!UI.pc.options) UI.pc.options = { ...S.advisor.recommended };
  if (!UI.pc.fg) UI.pc.fg = defaultFgState();
  if (!UI.pc.results || !UI.pc.fgResults || force) fetchEstimates();
}

async function fetchEstimates() {
  if (!S.advisor || !S.advisor.ready) return;
  const seq = ++UI.pc.seq;
  const status = document.getElementById('fps-status');
  if (status) status.textContent = 'Recalculando estimaciones…';
  const fgState = UI.pc.fg || defaultFgState();
  try {
    const res = await api('advisor:estimate', {
      ...UI.pc.options,
      fg: fgState.on,
      fgMode: fgState.mode,
      fgMult: fgState.mult,
    });
    if (seq !== UI.pc.seq) return;
    if (!res.ready) {
      UI.pc.results = null;
      UI.pc.fgResults = null;
      UI.pc.error = 'Todavía no se ha analizado el hardware.';
    } else {
      UI.pc.results = res.results;
      UI.pc.fgResults = res.fg ? res.fg.results : null;
      UI.pc.error = null;
    }
  } catch (err) {
    if (seq !== UI.pc.seq) return;
    UI.pc.results = null;
    UI.pc.fgResults = null;
    UI.pc.error = err.message;
  }
  updatePcResultsDom();
}

function updatePcResultsDom() {
  const box = document.getElementById('fps-results');
  if (box) box.innerHTML = renderFpsResults();
  const fgBox = document.getElementById('fg-results');
  if (fgBox) fgBox.innerHTML = renderFgResults();
  const fgSummary = document.getElementById('fg-summary');
  if (fgSummary) fgSummary.innerHTML = renderFgSummary();
  const status = document.getElementById('fps-status');
  if (status) {
    status.innerHTML = UI.pc.error
      ? `<span style="color:var(--err)">${esc(UI.pc.error)}</span>`
      : 'Estimación orientativa de fotogramas reales (sin Frame Generation): se recalcula al cambiar cualquier opción. No es un benchmark real; los FPS varían según la escena, los drivers y la versión del port.';
  }
}

function fpsPresetOptions(name) {
  const adv = S.advisor;
  const hw = S.hardware;
  if (!adv || !adv.ready || !hw) return null;
  const rec = adv.recommended;
  const gpu = hw.gpu;
  const clean = (o) => ({ console: o.console, rt: Boolean(o.rt), upscaler: o.upscaler, quality: o.quality, resolution: o.resolution });
  if (name === 'recommended') return clean(rec);
  if (name === 'quality') {
    return { console: 'series-x', rt: Boolean(gpu.rayTracing), upscaler: rec.upscaler, quality: 'quality', resolution: rec.resolution };
  }
  if (name === 'performance') {
    return { console: 'series-s', rt: false, upscaler: rec.upscaler, quality: 'performance', resolution: '1080p' };
  }
  if (name === 'nort') return { ...clean(UI.pc.options || rec), rt: false };
  return clean(rec);
}

/* --------------------------------------------------------------------------
   Vista: Partidas (saves de los ports)
   -------------------------------------------------------------------------- */
function savePortIcon(p, size = '') {
  return portIconHtml({
    icon: p.icon,
    monogram: p.monogram || (p.name || '?').slice(0, 1).toUpperCase(),
    colors: p.colors || ['#ff2d87', '#ff8a3d'],
    name: p.name,
  }, size);
}

async function loadSavesOverview(force = false) {
  if (UI.saves.data && !force) return true;
  UI.saves.loading = true;
  const seq = ++UI.saves.seq;
  let ok = false;
  try {
    const res = await api('saves:overview');
    if (seq !== UI.saves.seq) return false;
    UI.saves.data = res;
    UI.saves.error = null;
    ok = true;
  } catch (err) {
    if (seq !== UI.saves.seq) return false;
    UI.saves.error = err.message;
    ok = false;
  } finally {
    if (seq === UI.saves.seq) UI.saves.loading = false;
  }
  if (seq !== UI.saves.seq) return false;
  if (UI.view === 'saves') {
    UI.keepScroll = true;
    render();
  }
  return ok;
}

function saveSourceBadge(kind) {
  if (kind === 'port') return '<span class="badge info">Port</span>';
  if (kind === 'backup') return '<span class="badge warn">Copia</span>';
  return '<span class="badge ok">Detectado</span>';
}

const SAVES_TABS = [
  { id: 'ports', icon: 'save', label: 'Por port', hint: 'Gestiona tus partidas' },
  { id: 'backups', icon: 'shield', label: 'Copias', hint: 'Crea y restaura copias' },
  { id: 'sources', icon: 'searchCheck', label: 'Orígenes', hint: 'Dónde se encontraron' },
];
const SAVES_FILTERS = ['saves', 'installed', 'all'];

function saveCardMatches(p, filter) {
  if (filter === 'all') return true;
  if (filter === 'installed') return Boolean(p.installed);
  return Number(p.files) > 0;
}

function selectSavesTab(tab) {
  if (!SAVES_TABS.some((item) => item.id === tab)) return;
  UI.saves.tab = tab;
  const page = document.querySelector('.saves-page');
  if (!page) return;
  page.querySelectorAll('[data-action="saves-tab"]').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-current', active ? 'true' : 'false');
  });
  page.querySelectorAll('[data-saves-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.savesPanel !== tab;
  });
  const main = document.getElementById('main');
  if (main) main.scrollTop = 0;
  if (tab === 'ports') applySavesFilter();
}

function selectSavesFilter(filter) {
  if (!SAVES_FILTERS.includes(filter)) return;
  UI.saves.filter = filter;
  applySavesFilter();
}

function applySavesFilter() {
  const filter = SAVES_FILTERS.includes(UI.saves.filter) ? UI.saves.filter : 'saves';
  const page = document.querySelector('.saves-page');
  if (!page) return;
  page.querySelectorAll('[data-action="saves-filter"]').forEach((btn) => {
    const active = btn.dataset.filter === filter;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  let shown = 0;
  let total = 0;
  page.querySelectorAll('.save-card').forEach((card) => {
    total += 1;
    const match = filter === 'all' ? true : filter === 'installed' ? card.dataset.installed === '1' : card.dataset.hasSaves === '1';
    card.hidden = !match;
    if (match) shown += 1;
  });
  const count = document.getElementById('saves-count');
  if (count) count.textContent = `${shown} de ${total} ports`;
  const empty = document.getElementById('saves-filter-empty');
  if (empty) empty.hidden = shown > 0;
}

function renderSaves() {
  const data = UI.saves.data;
  const head = `
    <div class="page-head">
      <div>
        <div class="page-kicker">Tus partidas</div>
        <h1 class="page-title">Partidas</h1>
        <p class="page-sub">Mueve tus partidas entre ports, guarda copias de seguridad y mantenlas a salvo. Paddock nunca reemplaza una partida sin guardar antes una copia.</p>
      </div>
      <div class="head-actions">
        <button type="button" class="btn" data-action="saves-refresh">${icon('refresh')} Actualizar</button>
      </div>
    </div>`;

  if (!data) {
    if (UI.saves.error) {
      return `<div class="saves-page">${head}<div class="empty-state">${icon('alert')}<strong>No se pudieron leer las partidas</strong><span>${esc(UI.saves.error)}</span><button type="button" class="btn sm" data-action="saves-refresh" style="margin-top:8px">${icon('refresh')} Reintentar</button></div></div>`;
    }
    return `<div class="saves-page">${head}<div class="empty-state pc-analyzing">${icon('save')}<strong>Buscando partidas en tus ports…</strong><span>Revisando las carpetas de datos de cada port y las ubicaciones conocidas (VODKA, LarpCity, Victory, Darner y copias de seguridad).</span></div></div>`;
  }

  const sources = data.sources || [];
  const ports = data.ports || [];
  const tab = SAVES_TABS.some((item) => item.id === UI.saves.tab) ? UI.saves.tab : 'ports';
  const filter = SAVES_FILTERS.includes(UI.saves.filter) ? UI.saves.filter : 'saves';
  const withSaves = ports.filter((p) => Number(p.files) > 0).length;
  const installedCount = ports.filter((p) => p.installed).length;
  const totalBackups = ports.reduce((sum, p) => sum + (Number(p.backupsCount) || 0), 0);
  const visibleCount = ports.filter((p) => saveCardMatches(p, filter)).length;
  const locked = Boolean(S.activeRun);
  const errorBanner = UI.saves.error
    ? `<div class="callout">${icon('alert')}<div><strong>No se pudieron actualizar las partidas.</strong> ${esc(UI.saves.error)}</div></div>`
    : '';
  const lockedBanner = locked
    ? `<div class="callout">${icon('alert')}<div><strong>Partida en curso (${esc(S.activeRun.portName)}).</strong> Cierra el juego antes de importar, restaurar, reparar o borrar partidas. Las copias de seguridad guardadas se pueden consultar y eliminar.</div></div>`
    : '';
  const tabsHtml = SAVES_TABS.map((item) => `
    <button type="button" class="view-tab${tab === item.id ? ' active' : ''}" data-action="saves-tab" data-tab="${item.id}" aria-current="${tab === item.id ? 'true' : 'false'}">
      <span class="view-tab-ico">${icon(item.icon)}</span>
      <span class="view-tab-text"><strong>${esc(item.label)}</strong><span>${esc(item.hint)}</span></span>
    </button>`).join('');
  const panelAttrs = (id) => `class="sv-panel" data-saves-panel="${id}"${tab === id ? '' : ' hidden'}`;

  const cards = ports.map((p) => {
    const misplaced = Boolean(p.needsRepair && p.files > 0);
    const stats = p.files > 0
      ? `<span class="status ${misplaced ? 'warn' : 'ok'}"><span class="dot ${misplaced ? 'warn' : 'ok'}"></span>${misplaced ? 'Partidas en una carpeta que VODKA no lee' : `${p.slots} ranura${p.slots === 1 ? '' : 's'} · ${p.files} archivos · ${fmtBytes(p.bytes)}${p.newest ? ` · ${esc(fmtDate(p.newest))}` : ''}`}</span>`
      : `<span class="status warn"><span class="dot warn"></span>Sin partidas todavía</span>`;
    const noInstall = p.installed ? '' : 'disabled';
    const hintInstall = p.installed ? 'Elige de dónde importar la partida' : 'Instala o ubica el port primero';
    const canBackup = p.files > 0 && p.installed;
    const hiddenAttr = saveCardMatches(p, filter) ? '' : ' hidden';
    return `
      <div class="save-card ${p.files > 0 ? 'has-saves' : ''}" data-save-card="${esc(p.portId)}" data-has-saves="${p.files > 0 ? '1' : '0'}" data-installed="${p.installed ? '1' : '0'}"${hiddenAttr}>
        <div class="save-card-top">
          ${savePortIcon(p, 'lg')}
          <div class="save-main">
            <div class="save-head">
              <span class="save-name" translate="no">${esc(p.name)}</span>
              ${p.installed ? '' : '<span class="badge warn">No instalado</span>'}
              ${p.isOverride ? '<span class="badge info">Carpeta personalizada</span>' : ''}
              ${p.backupsCount ? `<span class="badge">${p.backupsCount} copia${p.backupsCount === 1 ? '' : 's'}</span>` : ''}
              ${misplaced ? '<span class="badge warn">Revisar ubicación</span>' : ''}
            </div>
            ${stats}
            <div class="save-path" title="${esc(p.savesDir)}">${icon('folder')}<span>${esc(p.savesDir || '-')}</span></div>
            ${misplaced ? `<p class="save-note" style="color:var(--warn)">${icon('alert')} <span>Las partidas están en una subcarpeta que VODKA no lee, por eso el juego no las carga. Pulsa «Reparar ubicación»: se guarda una copia y se colocan donde el juego las busca.</span></p>` : ''}
            ${p.saveNote ? `<p class="save-note">${icon('info')} <span>${esc(p.saveNote)}</span></p>` : ''}
          </div>
        </div>
        <div class="save-actions">
          <button type="button" class="btn primary sm" data-action="saves-import-open" data-id="${esc(p.portId)}" ${noInstall || locked ? 'disabled' : ''} title="${locked ? 'Cierra el juego antes de importar partidas' : hintInstall}">${icon('download')} Importar partida…</button>
          ${misplaced ? `<button type="button" class="btn sm" data-action="saves-repair" data-id="${esc(p.portId)}" ${locked ? 'disabled' : ''} title="${locked ? 'Cierra el juego antes de reparar partidas' : 'Recolocar las partidas en la carpeta que lee VODKA (guarda una copia antes)'}">${icon('refresh')} Reparar ubicación</button>` : ''}
          <button type="button" class="btn sm" data-action="saves-backup" data-id="${esc(p.portId)}" ${canBackup && !locked ? '' : 'disabled'} title="${locked ? 'Cierra el juego antes de copiar partidas' : 'Guardar una copia de seguridad de las partidas de este port'}">${icon('shield')} Crear copia</button>
          <button type="button" class="btn sm" data-action="saves-backups-open" data-id="${esc(p.portId)}" ${p.backupsCount > 0 ? '' : 'disabled'} title="Ver y restaurar copias de seguridad">${icon('clock')} Copias (${p.backupsCount})</button>
          <button type="button" class="btn sm ghost" data-action="saves-open-folder" data-id="${esc(p.portId)}" ${noInstall} title="Abrir la carpeta de partidas">${icon('folder')} Abrir carpeta</button>
          <span class="sv-actions-spacer"></span>
          <button type="button" class="btn sm ghost sv-danger" data-action="saves-clear" data-id="${esc(p.portId)}" ${canBackup && !locked ? '' : 'disabled'} title="${locked ? 'Cierra el juego antes de borrar partidas' : 'Borrar las partidas de este port (se guarda copia antes)'}">${icon('trash')} Borrar partidas</button>
        </div>
      </div>`;
  }).join('');

  const backupPorts = ports.filter((p) => Number(p.backupsCount) > 0);
  const backupRows = backupPorts.map((p) => {
    const count = Number(p.backupsCount) || 0;
    const canBackup = p.files > 0 && p.installed && !locked;
    return `
      <div class="sv-backup-card">
        ${savePortIcon(p, 'sm')}
        <div class="sv-backup-main">
          <div class="save-head">
            <span class="save-name">${esc(p.name)}</span>
            <span class="badge warn">${count} copia${count === 1 ? '' : 's'}</span>
            ${p.installed ? '' : '<span class="badge warn">No instalado</span>'}
          </div>
          <div class="sv-backup-meta">${p.files > 0 ? `${p.slots} ranura${p.slots === 1 ? '' : 's'} · ${p.files} archivos · ${fmtBytes(p.bytes)}` : 'Sin partidas actualmente'}</div>
        </div>
        <div class="sv-backup-actions">
          <button type="button" class="btn sm" data-action="saves-backups-open" data-id="${esc(p.portId)}">${icon('clock')} Ver copias</button>
          <button type="button" class="btn sm" data-action="saves-backup" data-id="${esc(p.portId)}" ${canBackup ? '' : 'disabled'} title="${!p.installed ? 'Instala o ubica el port primero' : (p.files > 0 ? 'Guardar una copia de seguridad de las partidas de este port' : 'Este port no tiene partidas que copiar todavía.')}">${icon('shield')} Crear copia</button>
        </div>
      </div>`;
  }).join('');

  const sourcesList = sources.length
    ? `<div class="card saves-sources-card">
        <div class="save-source-list">
          ${sources.map((src) => `
            <div class="save-source-item">
              ${saveSourceBadge(src.kind)}
              <div class="grow">
                <div class="save-source-label" translate="no">${esc(src.label)}</div>
                <div class="save-source-meta">${src.detail ? `<span>${esc(src.detail)}</span> · ` : ''}${src.slots} ranura${src.slots === 1 ? '' : 's'} · ${src.files} archivos · ${fmtBytes(src.bytes)}${src.newest ? ` · ${esc(fmtDate(src.newest))}` : ''}</div>
              </div>
            </div>`).join('')}
        </div>
      </div>`
    : `<div class="callout">
        ${icon('info')}
        <div><strong>Todavía no se han encontrado partidas.</strong> Cuando juegues con VODKA (o con cualquier otro port) aparecerán aquí. También puedes pulsar «Importar partida…» en un port y elegir a mano una carpeta o una copia de seguridad.</div>
      </div>`;

  return `<div class="saves-page">
    ${head}
    <div class="sv-stats">
      <span class="sv-stat">${icon('save')} <strong>${withSaves}</strong> <span>${withSaves === 1 ? 'port con partidas' : 'ports con partidas'}</span></span>
      <span class="sv-stat">${icon('shield')} <strong>${totalBackups}</strong> <span>${totalBackups === 1 ? 'copia guardada' : 'copias guardadas'}</span></span>
      <span class="sv-stat">${icon('searchCheck')} <strong>${sources.length}</strong> <span>${sources.length === 1 ? 'origen detectado' : 'orígenes detectados'}</span></span>
    </div>
    ${errorBanner}
    ${lockedBanner}
    <nav class="view-tabs" aria-label="Secciones de Partidas">${tabsHtml}</nav>

    <section ${panelAttrs('ports')}>
      <div class="sv-toolbar">
        <span class="sv-toolbar-label">Mostrar</span>
        <button type="button" class="sv-chip${filter === 'saves' ? ' active' : ''}" data-action="saves-filter" data-filter="saves" aria-pressed="${filter === 'saves' ? 'true' : 'false'}">Con partidas <span>${withSaves}</span></button>
        <button type="button" class="sv-chip${filter === 'installed' ? ' active' : ''}" data-action="saves-filter" data-filter="installed" aria-pressed="${filter === 'installed' ? 'true' : 'false'}">Instalados <span>${installedCount}</span></button>
        <button type="button" class="sv-chip${filter === 'all' ? ' active' : ''}" data-action="saves-filter" data-filter="all" aria-pressed="${filter === 'all' ? 'true' : 'false'}">Todos <span>${ports.length}</span></button>
        <span class="sv-toolbar-count" id="saves-count">${visibleCount} de ${ports.length} ports</span>
      </div>
      <div class="empty-soft sv-empty" id="saves-filter-empty"${visibleCount > 0 ? ' hidden' : ''}>${icon('info')}<div><strong>No hay ports que coincidan con este filtro.</strong><span>Prueba con «Instalados» o «Todos».</span></div></div>
      <div class="save-list">${cards}</div>
    </section>

    <section ${panelAttrs('backups')}>
      <div class="sv-panel-head">
        <div>
          <h2>Copias de seguridad</h2>
          <p>Paddock guarda una copia antes de importar, restaurar o borrar partidas. También puedes crear una cuando quieras.</p>
        </div>
      </div>
      ${backupRows ? `<div class="sv-backup-list">${backupRows}</div>` : `<div class="empty-state">${icon('shield')}<strong>No hay copias todavía.</strong><span>Puedes crear una desde cualquier port o se crean solas antes de importar, restaurar o borrar partidas.</span></div>`}
    </section>

    <section ${panelAttrs('sources')}>
      <div class="sv-panel-head">
        <div>
          <h2>Orígenes detectados</h2>
          <p>Paddock ha encontrado partidas aquí. Al pulsar «Importar partida…» en cualquier port puedes elegir cualquiera de estos orígenes.</p>
        </div>
        ${sources.length ? `<span class="badge">${sources.length}</span>` : ''}
      </div>
      ${sourcesList}
    </section>
  </div>`;
}

function importSourcesFor(target) {
  const data = UI.saves.data;
  if (!data) return [];
  const targetKey = String(target.savesDir || '').toLowerCase();
  return (data.sources || []).filter((s) => String(s.savesDir || '').toLowerCase() !== targetKey);
}

function openImportModal(portId) {
  if (S.activeRun) { toast('Cierra el juego antes de importar partidas.', 'err', 4200); return; }
  const data = UI.saves.data;
  const target = data && data.ports.find((p) => p.portId === portId);
  if (!target) return;
  const sources = importSourcesFor(target);
  UI.saves.import = { portId, sources, selectedId: sources.length ? sources[0].id : null, custom: null, busy: false };
  renderImportModal();
}

function currentImportSource() {
  const st = UI.saves.import;
  if (!st) return null;
  if (st.selectedId === 'custom' && st.custom) return st.custom;
  return st.sources.find((s) => s.id === st.selectedId) || null;
}

function renderImportModal() {
  const st = UI.saves.import;
  if (!st) return;
  const target = UI.saves.data.ports.find((p) => p.portId === st.portId);
  if (!target) return;
  const selected = currentImportSource();
  const sourceRow = (src, id) => `
    <button type="button" class="import-source ${id === st.selectedId ? 'active' : ''}" data-modal-action="import-select" data-id="${esc(id)}">
      <span class="import-radio">${id === st.selectedId ? '<span class="dot-active"></span>' : ''}</span>
      <span class="grow import-source-body">
        <span class="import-source-top">${saveSourceBadge(src.kind || 'external')}<strong${id === 'custom' ? '' : ' translate="no"'}>${esc(src.label)}</strong></span>
        <span class="import-source-detail">${src.detail ? `<span>${esc(src.detail)}</span> · ` : ''}${src.slots} ranura${src.slots === 1 ? '' : 's'} · ${src.files} archivos · ${fmtBytes(src.bytes)}${src.newest ? ` · ${esc(fmtDate(src.newest))}` : ''}</span>
        <code class="import-source-path">${esc(src.savesDir || src.path || '')}</code>
      </span>
    </button>`;
  const customRow = st.custom ? sourceRow(st.custom, 'custom') : '';
  const body = `
    <div class="import-dest ${target.files > 0 ? 'warn' : ''}">
      ${icon(target.files > 0 ? 'alert' : 'check')}
      <div>
        <strong>${target.files > 0 ? `${esc(target.name)} ya tiene ${target.slots} ranura${target.slots === 1 ? '' : 's'} (${target.files} archivos).` : `${esc(target.name)} no tiene partidas todavía.`}</strong>
        <span>${target.files > 0 ? 'Antes de reemplazarlas se guardará una copia de seguridad automática de sus partidas actuales.' : 'La partida se copiará en su carpeta de partidas.'}</span>
        <code>${esc(target.savesDir)}</code>
      </div>
    </div>
    <div class="field-label" style="margin-top:2px">Elige de dónde coger la partida</div>
    ${st.sources.length || st.custom
    ? `<div class="import-source-list">${st.sources.map((s) => sourceRow(s, s.id)).join('')}${customRow}</div>`
    : `<div class="empty-soft">${icon('info')}<div><strong>No hay orígenes detectados automáticamente.</strong><span>Usa «Elegir carpeta o copia de seguridad…» para buscar tus partidas a mano (por ejemplo, una copia en Documentos\\VODKA-Backups).</span></div></div>`}
    <div class="import-browse-row">
      <button type="button" class="btn sm" data-modal-action="import-browse">${icon('folder')} Elegir carpeta o copia de seguridad…</button>
      <span class="field-hint">Puedes elegir la carpeta del juego, su carpeta <code>data</code>, <code>7952987A</code>, <code>saves</code> o una copia de seguridad: Paddock busca las partidas dentro. Si el destino es VODKA, las deja en la carpeta exacta que lee el juego.</span>
    </div>`;
  openModal(`
    <div class="modal wide import-modal" role="dialog" aria-modal="true">
      <div class="modal-head">
        ${savePortIcon(target, 'sm')}
        <div class="grow"><h3>Importar partida en ${esc(target.name)}</h3><p>Elige qué partida quieres meter en este port</p></div>
        <button type="button" class="icon-btn" data-modal-action="close" title="Cerrar (Esc)" aria-label="Cerrar (Esc)">${icon('x')}</button>
      </div>
      <div class="modal-body">${body}</div>
      <div class="modal-foot">
        <span class="import-selected">${selected ? `${icon('check')} <span${selected.id === 'custom' ? '' : ' translate="no"'}>${esc(selected.label)}</span>` : 'Selecciona un origen'}</span>
        <button type="button" class="btn ghost" data-modal-action="close">Cancelar</button>
        <button type="button" class="btn primary" data-modal-action="import-confirm" ${selected && !st.busy ? '' : 'disabled'}>${icon('download')} ${st.busy ? 'Importando…' : 'Importar partida'}</button>
      </div>
    </div>`, { type: 'import' });
}

async function openBackupsModal(portId) {
  const data = UI.saves.data;
  const target = data && data.ports.find((p) => p.portId === portId);
  if (!target) return;
  const startSeq = UI.modalSeq || 0;
  let res;
  try {
    res = await api('saves:backups', { portId });
  } catch (err) {
    toast(err.message, 'err');
    return;
  }
  // Si mientras se pedían las copias se abrió otro modal o se cambió de vista,
  // no se pisa lo que esté viendo el usuario.
  if ((UI.modalSeq || 0) !== startSeq || UI.view !== 'saves') return;
  UI.saves.backups = { portId, items: res.backups || [] };
  renderBackupsModal();
}

function renderBackupsModal() {
  const st = UI.saves.backups;
  if (!st) return;
  const target = UI.saves.data.ports.find((p) => p.portId === st.portId);
  if (!target) return;
  const locked = Boolean(S.activeRun);
  const rows = st.items.map((b) => `
    <div class="backup-row">
      <div class="backup-ico">${icon(String(b.id).startsWith('auto-') ? 'shield' : 'save')}</div>
      <div class="grow">
        <div class="backup-title">${esc(b.note || 'Copia de seguridad')}</div>
        <div class="backup-meta">${b.createdAt ? esc(fmtDate(b.createdAt)) : ''} · ${b.slots} ranura${b.slots === 1 ? '' : 's'} · ${b.files} archivos · ${fmtBytes(b.bytes)}</div>
      </div>
      <button type="button" class="btn sm" data-modal-action="backup-restore" data-id="${esc(b.id)}" ${locked ? 'disabled' : ''} title="${locked ? 'Cierra el juego antes de restaurar partidas' : ''}">${icon('refresh')} Restaurar</button>
      <button type="button" class="icon-btn danger" data-modal-action="backup-delete" data-id="${esc(b.id)}" title="Eliminar esta copia" aria-label="Eliminar esta copia">${icon('trash')}</button>
    </div>`).join('');
  openModal(`
    <div class="modal wide" role="dialog" aria-modal="true">
      <div class="modal-head">
        ${savePortIcon(target, 'sm')}
        <div class="grow"><h3>Copias de seguridad de ${esc(target.name)}</h3><p>Se guardan en %APPDATA%\\paddock\\save-backups\\${esc(target.portId)}</p></div>
        <button type="button" class="icon-btn" data-modal-action="close" title="Cerrar (Esc)" aria-label="Cerrar (Esc)">${icon('x')}</button>
      </div>
      <div class="modal-body">
        <div class="ed-note">${icon('info')}<div>Al restaurar una copia, Paddock guarda antes una copia automática de las partidas actuales del port, por si quieres volver atrás. Se conservan hasta 10 copias por port.${locked ? ' <strong>Cierra el juego para restaurar o crear copias nuevas.</strong>' : ''}</div></div>
        ${st.items.length ? `<div class="backup-list">${rows}</div>` : `<div class="empty-soft">${icon('shield')}<div><strong>No hay copias todavía.</strong><span>Puedes crear una con «Hacer copia ahora»; también se crean solas al importar, restaurar o borrar partidas.</span></div></div>`}
      </div>
      <div class="modal-foot">
        <button type="button" class="btn sm" data-modal-action="backup-now" ${locked ? 'disabled' : ''} title="${locked ? 'Cierra el juego antes de copiar partidas' : ''}">${icon('shield')} Hacer copia ahora</button>
        <span style="flex:1"></span>
        <button type="button" class="btn ghost" data-modal-action="close">Cerrar</button>
      </div>
    </div>`, { type: 'backups' });
}

/* --------------------------------------------------------------------------
   Vista: Historial
   -------------------------------------------------------------------------- */
const HISTORY_FILTERS = [
  { id: 'all', label: 'Todas' },
  { id: 'finished', label: 'Terminadas' },
  { id: 'stopped', label: 'Detenidas' },
  { id: 'running', label: 'En curso' },
  { id: 'error', label: 'Con error' },
];
const HISTORY_FILTER_MATCH = {
  all: () => true,
  finished: (h) => h.status === 'finished',
  stopped: (h) => h.status === 'stopped' || h.status === 'interrupted',
  running: (h) => h.status === 'running',
  error: (h) => h.status === 'error',
};

function renderHistory() {
  const st = S.stats;
  const history = S.history;
  if (!UI.history || !HISTORY_FILTER_MATCH[UI.history.filter]) UI.history = { filter: 'all' };
  const filter = UI.history.filter;
  const counts = {};
  for (const f of HISTORY_FILTERS) counts[f.id] = history.filter(HISTORY_FILTER_MATCH[f.id]).length;
  const stillExists = (id) => Boolean(id) && history.some((h) => h.id === id);
  const selectedId = stillExists(UI.selectedRunId)
    ? UI.selectedRunId
    : ((S.activeRun && S.activeRun.runId) || (history[0] && history[0].id) || null);
  UI.selectedRunId = selectedId;
  const selected = history.find((h) => h.id === selectedId) || null;
  const selectedPort = selected ? portById(selected.portId) : null;
  const selectedInfo = selected ? statusInfo(selected.status) : null;
  const logPort = selected
    ? (selectedPort || { id: selected.portId, name: selected.portName || selected.portId || 'Port' })
    : portById(S.activePortId);
  const logPortId = logPort ? logPort.id : '';
  const filtered = history.filter(HISTORY_FILTER_MATCH[filter]);

  const rows = filtered.map((h) => {
    const info = statusInfo(h.status);
    const port = portById(h.portId);
    const iconHtml = port
      ? portIconHtml(port, 'sm')
      : `<div class="mono-badge sm">${esc((h.portName || '?').slice(0, 1).toUpperCase())}</div>`;
    const dur = h.status === 'running'
      ? `<span data-since="${esc(h.startedAt)}">00:00:00</span>`
      : fmtDuration(h.durationSec || 0);
    const badgeCls = info.cls === 'ok' ? 'ok' : info.cls === 'err' ? 'err' : info.cls === 'warn' ? 'warn' : '';
    return `
      <button type="button" class="session-row ${h.id === selectedId ? 'selected' : ''}" data-action="select-session" data-id="${esc(h.id)}" aria-pressed="${h.id === selectedId}">
        ${iconHtml}
        <div class="session-main">
          <div class="session-port">${esc(h.portName)} <span class="badge ${badgeCls}">${esc(info.label)}</span></div>
          <div class="session-meta">
            <span>${icon('clock')} ${esc(fmtDate(h.startedAt))}</span>
            ${h.exitCode != null ? `<span>código de salida: ${esc(h.exitCode)}</span>` : ''}
          </div>
        </div>
        <div class="session-side">
          <span class="session-duration">${dur}</span>
          <span class="session-view">Ver registro</span>
        </div>
      </button>`;
  }).join('');

  const emptyFiltered = history.length && !filtered.length
    ? `<div class="hist-filter-empty">${icon('search')}<strong>No hay sesiones con este filtro.</strong><span>Prueba con «Todas» para ver el historial completo.</span><button type="button" class="btn sm" data-action="history-filter" data-filter="all">Ver todas</button></div>`
    : '';

  const logMeta = selected ? `
    <div class="hist-log-meta">
      <span class="badge ${selectedInfo.cls === 'ok' ? 'ok' : selectedInfo.cls === 'err' ? 'err' : selectedInfo.cls === 'warn' ? 'warn' : ''}"><span class="dot ${esc(selectedInfo.dot)}"></span>${esc(selectedInfo.label)}</span>
      <span class="hist-log-meta-item">${icon('clock')} ${esc(fmtDate(selected.startedAt))}</span>
      <span class="hist-log-meta-item">${selected.status === 'running' ? `<span data-since="${esc(selected.startedAt)}">00:00:00</span>` : esc(fmtDuration(selected.durationSec || 0))}</span>
      ${selected.exitCode != null ? `<span class="hist-log-meta-item">código de salida: ${esc(selected.exitCode)}</span>` : ''}
    </div>` : '';

  return `
    <div class="hist-page">
      <div class="page-head">
        <div>
          <div class="page-kicker">Sesiones de juego</div>
          <h1 class="page-title">Historial</h1>
          <p class="page-sub">Cada vez que pulsas Jugar se guarda la sesión: port, duración, estado y su registro. El registro se actualiza en vivo mientras juegas.</p>
        </div>
        <div class="head-actions">
          ${history.length ? `<button class="btn danger" data-action="clear-history">${icon('trash')} Borrar historial</button>` : ''}
        </div>
      </div>

      <div class="hist-stats">
        <div class="hist-stat">
          <span class="hist-stat-ico">${icon('clock')}</span>
          <div class="hist-stat-body"><div class="hist-stat-value">${st.totalRuns}</div><div class="hist-stat-label">Sesiones</div></div>
        </div>
        <div class="hist-stat">
          <span class="hist-stat-ico">${icon('gauge')}</span>
          <div class="hist-stat-body"><div class="hist-stat-value">${esc(st.totalLabel || '0 s')}</div><div class="hist-stat-label">Tiempo total jugado</div></div>
        </div>
        <div class="hist-stat">
          <span class="hist-stat-ico">${icon('star')}</span>
          <div class="hist-stat-body"><div class="hist-stat-value is-name">${esc(st.favoritePortName || '—')}</div><div class="hist-stat-label">Port favorito</div></div>
        </div>
        <div class="hist-stat">
          <span class="hist-stat-ico">${icon('refresh')}</span>
          <div class="hist-stat-body"><div class="hist-stat-value is-date">${st.lastSession ? esc(fmtDate(st.lastSession.startedAt)) : '—'}</div><div class="hist-stat-label">Última sesión</div></div>
        </div>
      </div>

      <div class="hist-layout">
        <section class="card hist-list-card">
          <div class="hist-list-head">
            <div class="hist-list-title">
              <span class="hist-list-ico">${icon('clock')}</span>
              <div><h2>Sesiones</h2><p>${history.length ? `${history.length} sesiones guardadas` : 'Sin sesiones todavía'}</p></div>
            </div>
            ${history.length ? `<span class="hist-count-pill">${filtered.length} de ${history.length}</span>` : ''}
          </div>
          ${history.length ? `<div class="hist-filters" role="tablist" aria-label="Filtrar sesiones">
            ${HISTORY_FILTERS.map((f) => `<button type="button" class="hist-filter ${filter === f.id ? 'active' : ''}" data-action="history-filter" data-filter="${f.id}" role="tab" aria-selected="${filter === f.id}">${esc(f.label)}<span>${counts[f.id] || 0}</span></button>`).join('')}
          </div>` : ''}
          ${filtered.length
    ? `<div class="session-list">${rows}</div>`
    : (emptyFiltered || `<div class="empty-state">${icon('clock')}<strong>Aún no hay sesiones</strong><span>Cuando lances un port desde Inicio o Mis ports aparecerá aquí con su duración y su registro.</span></div>`)}
        </section>
        <section class="log-panel card hist-log-card">
          <div class="log-head">
            <div class="hist-log-ico">${icon('terminal')}</div>
            <div class="grow" style="min-width:0">
              <div class="log-head-title">Registro de ${esc(logPort ? logPort.name : '—')}</div>
              <div class="path" id="log-path">${logPortId ? `${esc(S.app.logsDir)}\\${esc(logPortId)}\\launch.log` : 'Sin port seleccionado'}</div>
            </div>
            <div class="log-actions">
              <button class="icon-btn" title="Copiar registro" aria-label="Copiar registro" data-action="copy-log">${icon('copy')}</button>
              <button class="icon-btn" title="Actualizar ahora" aria-label="Actualizar ahora" data-action="refresh-log">${icon('refresh')}</button>
              <button class="icon-btn" title="Abrir carpeta de registros" aria-label="Abrir carpeta de registros" data-action="open-log-folder">${icon('folder')}</button>
            </div>
          </div>
          ${logMeta}
          <pre class="log-view" id="log-view"><span class="log-empty">${esc(logPortId ? t('Cargando registro…') : t('Lanza un port para ver aquí su registro.'))}</span></pre>
        </section>
      </div>
    </div>`;
}

function startLogPolling() {
  stopLogPolling();
  refreshLog();
  UI.logTimer = setInterval(refreshLog, 1300);
}
function stopLogPolling() {
  if (UI.logTimer) clearInterval(UI.logTimer);
  UI.logTimer = null;
}

async function refreshLog() {
  if (UI.view !== 'history') return false;
  const seq = ++UI.logSeq;
  const selectedRunId = UI.selectedRunId;
  const selected = S.history.find((h) => h.id === selectedRunId) || null;
  const portId = selected ? selected.portId : S.activePortId;
  const el = document.getElementById('log-view');
  if (!portId) {
    UI.logText = '';
    UI.logPath = '';
    const pathEl = document.getElementById('log-path');
    if (pathEl) pathEl.textContent = t('Sin port seleccionado');
    if (el) {
      el.innerHTML = `<span class="log-empty">${esc(t('Lanza un port para ver aquí su registro.'))}</span>`;
      el.dataset.loaded = '1';
    }
    return false;
  }
  let res;
  try {
    res = await api('logs:get', { portId, maxBytes: 128 * 1024 });
  } catch (err) {
    if (seq === UI.logSeq && UI.view === 'history' && UI.selectedRunId === selectedRunId) {
      const target = document.getElementById('log-view');
      if (target) {
        target.innerHTML = `<span class="log-empty">${esc(t('No se pudo cargar el registro. Se reintentará automáticamente.'))}</span>`;
        target.dataset.loaded = '0';
      }
    }
    return false;
  }
  // Descarta respuestas antiguas si cambió la sesión seleccionada o la vista.
  if (seq !== UI.logSeq || UI.view !== 'history' || UI.selectedRunId !== selectedRunId) return false;
  const target = document.getElementById('log-view');
  if (!target) return false;
  const wasNearBottom = target.scrollHeight - target.scrollTop - target.clientHeight < 60;
  const text = res.exists ? res.text : '';
  UI.logText = text;
  UI.logPath = res.path || '';
  if (target.dataset.loaded !== '1' || target.textContent !== (text || '')) {
    if (text) {
      target.textContent = text;
      target.dataset.loaded = '1';
    } else {
      target.innerHTML = `<span class="log-empty">${esc(t('Todavía no hay registro para este port. Se creará en cuanto lo lances.'))}</span>`;
      target.dataset.loaded = '1';
    }
    if (wasNearBottom) target.scrollTop = target.scrollHeight;
  }
  const pathEl = document.getElementById('log-path');
  if (pathEl && res.path) pathEl.textContent = res.path;
  return true;
}

/* --------------------------------------------------------------------------
   Vista: Ajustes
   -------------------------------------------------------------------------- */
/* --------------------------------------------------------------------------
   Vista: Ajustes (navegación por secciones y panel único)
   -------------------------------------------------------------------------- */
const SETTINGS_SECTIONS = [
  { id: 'game', icon: 'gamepad', label: 'Juego y consola', hint: 'Ubicación del juego y perfil por defecto' },
  { id: 'appearance', icon: 'palette', label: 'Apariencia e idioma', hint: 'Tema, color de acento e idioma' },
  { id: 'launch', icon: 'play', label: 'Al lanzar el juego', hint: 'Qué hace Paddock al iniciar una partida' },
  { id: 'updates', icon: 'refresh', label: 'Actualizaciones', hint: 'Comprobación de versiones nuevas' },
  { id: 'data', icon: 'data', label: 'Datos y diagnóstico', hint: 'Carpetas, informes y copia de seguridad' },
  { id: 'about', icon: 'info', label: 'Acerca de', hint: 'Versión, licencia y proyecto' },
  { id: 'reset', icon: 'alert', label: 'Restablecer', hint: 'Volver a la configuración de fábrica', danger: true },
];

function selectSettingsSection(section) {
  if (!SETTINGS_SECTIONS.some((item) => item.id === section)) return;
  UI.settings.section = section;
  const page = document.querySelector('.settings-page');
  if (!page) return;
  page.querySelectorAll('[data-action="settings-section"]').forEach((btn) => {
    const active = btn.dataset.section === section;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-current', active ? 'true' : 'false');
  });
  page.querySelectorAll('[data-settings-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.settingsPanel !== section;
  });
  const main = document.getElementById('main');
  if (main) main.scrollTop = 0;
}

function renderSettings() {
  const g = S.game;
  const s = S.settings;
  const section = SETTINGS_SECTIONS.some((item) => item.id === UI.settings.section) ? UI.settings.section : 'game';
  const accents = [
    { id: 'vice', label: 'Vice', c1: '#ff2d87', c2: '#ff8a3d' },
    { id: 'ocean', label: 'Océano', c1: '#22d3ee', c2: '#3b82f6' },
    { id: 'violet', label: 'Violeta', c1: '#a855f7', c2: '#ec4899' },
    { id: 'lime', label: 'Lima', c1: '#a3e635', c2: '#10b981' },
  ];
  const toggle = (key, title, desc, ico = 'toggle') => `
    <div class="st-toggle-row">
      <span class="st-toggle-ico">${icon(ico)}</span>
      <div class="st-toggle-text"><strong>${esc(title)}</strong><span>${esc(desc)}</span></div>
      <button type="button" class="switch ${s[key] ? 'on' : ''}" role="switch" aria-checked="${s[key] ? 'true' : 'false'}" aria-label="${esc(title)}" data-action="toggle-setting" data-key="${esc(key)}"></button>
    </div>`;
  const consoles = (S.consoles || []).map((c) => `
    <button type="button" class="st-console-opt ${s.console === c.id ? 'active' : ''}" data-action="set-console" data-console="${esc(c.id)}" aria-pressed="${s.console === c.id ? 'true' : 'false'}">
      <span class="st-radio"></span>
      <span class="st-console-text">
        <strong>${esc(c.name)}</strong>
        <span class="st-console-tag">${esc(c.tagline || '')}</span>
        <span class="st-console-desc">${esc(c.desc || '')}</span>
      </span>
    </button>`).join('');
  const updChecked = S.updates && S.updates.checkedAt;
  const updChecking = Boolean(S.updates && S.updates.checking);
  const panelAttrs = (id) => `class="st-card${id === 'reset' ? ' st-danger-card' : ''}" id="st-sec-${id}" data-settings-panel="${id}"${section === id ? '' : ' hidden'}`;
  const nav = SETTINGS_SECTIONS.map((item) => `${item.id === 'reset' ? '<div class="st-nav-sep" aria-hidden="true"></div>' : ''}
      <button type="button" class="st-nav-item${item.danger ? ' danger' : ''}${section === item.id ? ' active' : ''}" data-action="settings-section" data-section="${item.id}" aria-current="${section === item.id ? 'true' : 'false'}">
        <span class="st-nav-ico">${icon(item.icon)}</span>
        <span class="st-nav-text"><strong>${esc(item.label)}</strong><span>${esc(item.hint)}</span></span>
      </button>`).join('');

  const openBtn = (which, title) => `<button type="button" class="btn sm ghost" data-action="open-path" data-which="${which}" title="${esc(title)}">${icon('folder')} Abrir</button>`;
  const pathRow = (ico, label, path, which, title) => `
    <div class="st-path">
      <span class="st-path-ico">${icon(ico)}</span>
      <div class="st-path-text"><strong>${esc(label)}</strong><span title="${esc(path)}">${esc(path)}</span></div>
      ${openBtn(which, title)}
    </div>`;
  const toolRow = (ico, title, desc, action, button, extra = '') => `
    <div class="st-tool">
      <span class="st-tool-ico">${icon(ico)}</span>
      <div class="st-tool-text"><strong>${esc(title)}</strong><span>${esc(desc)}</span></div>
      <button type="button" class="btn sm" data-action="${action}"${extra}>${icon(ico)} ${esc(button)}</button>
    </div>`;

  return `
    <div class="settings-page">
      <div class="page-head settings-head">
        <div>
          <div class="page-kicker">Configuración</div>
          <h1 class="page-title">Ajustes</h1>
          <p class="page-sub">Elige una sección para cambiar cómo funciona Paddock. Los cambios se guardan solos.</p>
        </div>
      </div>

      <div class="st-shell">
        <nav class="st-nav" aria-label="Secciones de ajustes">
          ${nav}
        </nav>

        <div class="st-panes">
          <section ${panelAttrs('game')} aria-labelledby="st-tab-game">
            <div class="st-head">
              <span class="st-ico">${icon('gamepad')}</span>
              <div class="st-head-text"><h3 id="st-tab-game">Juego y consola</h3><p>Dónde está tu copia del juego y con qué perfil de consola se lanzan los ports.</p></div>
              <span class="badge ${g.exists ? 'ok' : 'warn'} st-status">${icon(g.exists ? 'check' : 'alert')} ${g.exists ? 'Juego detectado' : 'Falta configurar'}</span>
            </div>
            <div class="st-block">
              <div class="st-block-head">
                <h4>Ubicación del juego</h4>
                <p>Paddock usa estos datos en todos los ports. Si el ejecutable cambia de sitio, vuelve a detectarlo o elígelo a mano.</p>
              </div>
              ${g.exists
    ? `<div class="st-game-found"><span class="dot ok"></span><div><strong>${esc(g.exeName || (g.exe || '').split(/[\\/]/).pop())}</strong><span title="${esc(g.exe || '')}">${esc(g.folder || '')}</span></div></div>`
    : `<div class="st-game-missing">${icon('alert')}<span>No encontramos <code class="mono">game\\game_scarlett_master.exe</code>. Elige la carpeta que contiene la carpeta <code class="mono">game</code> o pulsa «Detectar automáticamente».</span></div>`}
              <div class="st-form-grid">
                <div class="field">
                  <label class="field-label" for="game-name">Nombre del juego</label>
                  <input class="input" id="game-name" data-game-field="name" value="${esc(g.name)}" placeholder="Grand Theft Auto VI">
                </div>
                <div class="field">
                  <label class="field-label" for="game-extra">Argumentos extra <span class="opt">opcional · para todos los ports</span></label>
                  <input class="input mono" id="game-extra" data-game-field="extraArgs" value="${esc(g.extraArgs || '')}" placeholder="p. ej. --foo bar">
                </div>
                <div class="field st-span-2">
                  <label class="field-label" for="game-folder">Carpeta del juego <span class="opt">la que contiene la carpeta game\\</span></label>
                  <div class="field-row">
                    <input class="input mono" id="game-folder" data-game-field="folder" value="${esc(g.folder || '')}" placeholder="D:\\Games\\Grand Theft Auto VI">
                    <button type="button" class="btn sm" data-action="browse-game-folder">${icon('folder')} Examinar…</button>
                  </div>
                </div>
                <div class="field st-span-2">
                  <label class="field-label" for="game-exe">Ejecutable del juego <span class="opt">se detecta solo al elegir la carpeta</span></label>
                  <div class="field-row">
                    <input class="input mono" id="game-exe" data-game-field="exe" value="${esc(g.exe || '')}" placeholder="…\\game\\game_scarlett_master.exe">
                    <button type="button" class="btn sm" data-action="browse-game-exe">${icon('file')} Examinar…</button>
                  </div>
                  <p class="field-hint">${g.exists ? `Detectado: <code class="mono">${esc(g.exe)}</code>` : 'Todavía no se ha detectado un ejecutable válido.'}${g.runnersPath ? ` · <code class="mono">runners.json</code> encontrado en <code class="mono">${esc(g.runnersPath)}</code>` : ''}</p>
                </div>
              </div>
              <div class="st-actions">
                <button type="button" class="btn primary" data-action="save-game">${icon('check')} Guardar cambios</button>
                <button type="button" class="btn" data-action="auto-detect-game">${icon('refresh')} Detectar automáticamente</button>
                ${g.exists ? `<button type="button" class="btn ghost" data-action="reveal-path" data-path="${esc(g.exe)}">${icon('folder')} Ver ejecutable</button>` : ''}
              </div>
            </div>
            <div class="st-block">
              <div class="st-block-head">
                <h4>Perfil de consola por defecto</h4>
                <p>Con qué perfil se lanzan los ports. También puedes cambiarlo al vuelo desde Inicio.</p>
              </div>
              <div class="st-console-options">${consoles}</div>
            </div>
          </section>

          <section ${panelAttrs('appearance')} aria-labelledby="st-tab-appearance">
            <div class="st-head">
              <span class="st-ico">${icon('palette')}</span>
              <div class="st-head-text"><h3 id="st-tab-appearance">Apariencia e idioma</h3><p>Elige cómo se ve Paddock y en qué idioma quieres usarlo.</p></div>
            </div>
            <div class="st-block">
              <div class="st-block-head">
                <h4>Tema de la interfaz</h4>
                <p>Cambia entre la interfaz oscura y la clara.</p>
              </div>
              <div class="st-theme-grid">
                <button type="button" class="st-theme-opt ${s.theme === 'dark' ? 'active' : ''}" data-action="set-theme" data-theme="dark" aria-pressed="${s.theme === 'dark' ? 'true' : 'false'}">
                  <span class="st-theme-preview st-preview-dark"><i></i><i></i><i></i></span>
                  <span class="st-theme-text"><strong>${icon('moon')} Oscuro</strong><span>Más cómodo con poca luz</span></span>
                  <span class="st-check">${icon('check')}</span>
                </button>
                <button type="button" class="st-theme-opt ${s.theme === 'light' ? 'active' : ''}" data-action="set-theme" data-theme="light" aria-pressed="${s.theme === 'light' ? 'true' : 'false'}">
                  <span class="st-theme-preview st-preview-light"><i></i><i></i><i></i></span>
                  <span class="st-theme-text"><strong>${icon('sun')} Claro</strong><span>Más luminoso y limpio</span></span>
                  <span class="st-check">${icon('check')}</span>
                </button>
              </div>
            </div>
            <div class="st-block">
              <div class="st-block-head">
                <h4>Color de acento</h4>
                <p>Tiñe botones, indicadores y resaltados.</p>
              </div>
              <div class="st-accent-grid">
                ${accents.map((a) => `<button type="button" class="st-accent-opt ${s.accent === a.id ? 'active' : ''}" style="--c1:${a.c1};--c2:${a.c2}" data-action="set-accent" data-accent="${a.id}" aria-pressed="${s.accent === a.id ? 'true' : 'false'}"><span class="st-accent-swatch"></span><span class="st-accent-name">${esc(a.label)}</span><span class="st-check">${icon('check')}</span></button>`).join('')}
              </div>
            </div>
            <div class="st-block">
              <div class="st-block-head">
                <h4>Idioma</h4>
                <p>Se aplica a toda la aplicación al instante.</p>
              </div>
              <div class="st-theme-grid">
                <button type="button" class="st-theme-opt st-lang-opt ${s.language !== 'es' ? 'active' : ''}" data-action="set-language" data-language="en" aria-pressed="${s.language !== 'es' ? 'true' : 'false'}">
                  <span class="st-lang-code" translate="no">EN</span>
                  <span class="st-theme-text"><strong translate="no">English</strong><span>Interfaz en inglés (por defecto)</span></span>
                  <span class="st-check">${icon('check')}</span>
                </button>
                <button type="button" class="st-theme-opt st-lang-opt ${s.language === 'es' ? 'active' : ''}" data-action="set-language" data-language="es" aria-pressed="${s.language === 'es' ? 'true' : 'false'}">
                  <span class="st-lang-code" translate="no">ES</span>
                  <span class="st-theme-text"><strong translate="no">Español</strong><span>Interfaz en español</span></span>
                  <span class="st-check">${icon('check')}</span>
                </button>
              </div>
            </div>
          </section>

          <section ${panelAttrs('launch')} aria-labelledby="st-tab-launch">
            <div class="st-head">
              <span class="st-ico">${icon('play')}</span>
              <div class="st-head-text"><h3 id="st-tab-launch">Al lanzar el juego</h3><p>Qué hace la ventana de Paddock cuando empieza una partida.</p></div>
            </div>
            <div class="st-toggle-list">
              ${toggle('minimizeOnLaunch', 'Minimizar Paddock al lanzar', 'La ventana se minimiza cuando el juego arranca. El juego queda en primer plano y puedes volver a Paddock desde la barra de tareas.', 'monitor')}
              ${toggle('confirmLaunch', 'Confirmar antes de lanzar', 'Muestra la orden exacta que se va a ejecutar y pide confirmación antes de iniciar la partida.', 'shield')}
              ${toggle('closeOnLaunch', 'Cerrar Paddock al lanzar', 'Cierra esta ventana cuando el juego arranca (el juego sigue funcionando). Útil si no quieres nada abierto detrás.', 'x')}
            </div>
          </section>

          <section ${panelAttrs('updates')} aria-labelledby="st-tab-updates">
            <div class="st-head">
              <span class="st-ico">${icon('refresh')}</span>
              <div class="st-head-text"><h3 id="st-tab-updates">Actualizaciones</h3><p>Paddock consulta GitHub para ver si tus ports instalados tienen versiones nuevas. Nunca descarga nada sin que pulses «Actualizar».</p></div>
            </div>
            <div class="st-toggle-list">
              ${toggle('autoCheckUpdates', 'Buscar actualizaciones al iniciar', 'Al abrir Paddock se consulta en segundo plano si hay versiones nuevas de tus ports instalados. Se puede desactivar si prefieres hacerlo a mano.', 'refresh')}
              <div class="st-toggle-row st-check-row">
                <span class="st-toggle-ico">${icon('clock')}</span>
                <div class="st-toggle-text"><strong>Última comprobación</strong><span>${updChecked ? esc(fmtDate(S.updates.checkedAt)) : 'Todavía no se han comprobado las versiones.'}</span></div>
                <button type="button" class="btn sm" data-action="check-updates" ${updChecking ? 'disabled' : ''}>${icon('refresh')} ${updChecking ? 'Comprobando…' : 'Buscar ahora'}</button>
              </div>
            </div>
          </section>

          <section ${panelAttrs('data')} aria-labelledby="st-tab-data">
            <div class="st-head">
              <span class="st-ico">${icon('data')}</span>
              <div class="st-head-text"><h3 id="st-tab-data">Datos y diagnóstico</h3><p>Dónde guarda Paddock la configuración, los registros y los ports descargados, y herramientas de soporte y copia de seguridad.</p></div>
            </div>
            <div class="st-block">
              <div class="st-block-head">
                <h4>Carpetas de Paddock</h4>
                <p>Abre cualquiera de estas carpetas en el Explorador de Windows.</p>
              </div>
              <div class="st-paths">
                ${pathRow('settings', 'Configuración de Paddock', S.app.configPath, 'data', 'Abrir carpeta de datos')}
                ${pathRow('file', 'Registros', S.app.logsDir, 'logs', 'Abrir carpeta de registros')}
                ${pathRow('box', 'Ports descargados', S.app.portsDir, 'ports', 'Abrir carpeta de ports')}
              </div>
            </div>
            <div class="st-block">
              <div class="st-block-head">
                <h4>Herramientas y copia de seguridad</h4>
                <p>Informes de soporte, ports del juego y copias de la configuración.</p>
              </div>
              <div class="st-tools">
                ${toolRow('file', 'Informe de diagnóstico', 'Reúne hardware, ports e historial con tus rutas personales ocultas para compartirlo si pides ayuda.', 'export-report', 'Exportar informe')}
                ${toolRow('box', 'Ports de runners.json', 'Importa los ports definidos en Data\\runners.json de tu juego que aún no estén en tu lista.', 'import-runners', 'Importar ports')}
                ${toolRow('save', 'Copia de seguridad de la configuración', 'Guarda tus ajustes, ports e historial en un archivo JSON para restaurarlos en este u otro PC.', 'export-config', 'Exportar configuración')}
                ${toolRow('download', 'Restaurar una configuración', 'Reemplaza tus ajustes, ports e historial por los del archivo elegido. No toca tus partidas ni ports descargados.', 'import-config', 'Importar configuración…')}
              </div>
            </div>
          </section>

          <section ${panelAttrs('about')} aria-labelledby="st-tab-about">
            <div class="st-head">
              <span class="st-ico">${icon('info')}</span>
              <div class="st-head-text"><h3 id="st-tab-about">Acerca de Paddock</h3><p>Versión instalada, licencia y enlaces del proyecto.</p></div>
            </div>
            <div class="st-about">
              <div class="brand-mark st-about-logo"><img src="../assets/icon.svg" width="56" height="56" alt=""></div>
              <div>
                <div class="st-about-title">Paddock <span class="badge">v${esc(S.app.version)}</span></div>
                <p class="st-about-sub">Tu lanzador de ports para GTA VI · Windows x64 · GPL-3.0-or-later</p>
                <p class="st-about-text">Paddock organiza, instala, actualiza y lanza ports de GTA VI con tu copia legal del juego. No incluye ni descarga archivos del juego, claves ni binarios de terceros: cada port pertenece a su proyecto y tiene su propia licencia.</p>
              </div>
            </div>
            <div class="st-block">
              <div class="st-paths">
                ${pathRow('data', 'Carpeta de datos', S.app.dataDir, 'data', 'Abrir carpeta de datos')}
              </div>
            </div>
            <div class="st-actions">
              <button type="button" class="btn" data-action="open-repo" data-url="https://github.com/AismelMult/paddock">${icon('external')} Repositorio en GitHub</button>
              <button type="button" class="btn" data-action="open-repo" data-url="https://github.com/AismelMult/paddock/releases/latest">${icon('download')} Última versión publicada</button>
            </div>
          </section>

          <section ${panelAttrs('reset')} aria-labelledby="st-tab-reset">
            <div class="st-head">
              <span class="st-ico">${icon('alert')}</span>
              <div class="st-head-text"><h3 id="st-tab-reset">Restablecer Paddock</h3><p>Vuelve a la configuración de fábrica de la aplicación.</p></div>
            </div>
            <div class="st-danger-box">
              <div class="st-danger-col">
                <h4>Se borra</h4>
                <ul>
                  <li>La configuración y las preferencias</li>
                  <li>Los ports personalizados</li>
                  <li>El historial de sesiones y el tiempo jugado</li>
                </ul>
              </div>
              <div class="st-danger-col st-danger-keep">
                <h4>Se conserva</h4>
                <ul>
                  <li>Tus ports descargados en disco</li>
                  <li>Tus partidas y copias de seguridad</li>
                  <li>Los archivos del juego</li>
                </ul>
              </div>
            </div>
            <div class="st-actions">
              <button type="button" class="btn danger" data-action="reset-app">${icon('refresh')} Restablecer todo…</button>
              <span class="field-hint">Se pedirá confirmación antes de borrar nada.</span>
            </div>
          </section>
        </div>
      </div>
    </div>`;
}

/* --------------------------------------------------------------------------
   Editor de port (modal con pestañas, opciones propias y vista previa en vivo)
   -------------------------------------------------------------------------- */
const EDITOR_TABS = [
  { id: 'general', label: 'General', icon: 'edit', hint: 'Identidad, ficha y notas del port' },
  { id: 'launch', label: 'Lanzamiento', icon: 'play', hint: 'Carpeta, ejecutable, argumentos y perfil' },
  { id: 'options', label: 'Opciones del port', icon: 'settings', hint: 'Ajustes propios y presets recomendados' },
  { id: 'env', label: 'Variables de entorno', icon: 'terminal', hint: 'Variables que se pasan solo a este port' },
  { id: 'controls', label: 'Controles', icon: 'keyboard', hint: 'Teclas de teclado y ratón (bindings.ini)', keybindsOnly: true },
  { id: 'advanced', label: 'Avanzado', icon: 'shield', hint: 'Ejecución, ficha técnica y acciones' },
];

function editorTabsFor(ed) {
  const supported = Boolean(ed && ed.keybinds && ed.keybinds.supported);
  return EDITOR_TABS.filter((t) => !t.keybindsOnly || supported);
}

/* Acciones de bindings.ini (mismas claves que VODKA y sus forks LARP). */
const KEYBIND_ACTION_ORDER = [
  'MoveUp', 'MoveDown', 'MoveLeft', 'MoveRight', 'Sprint',
  'RT', 'LT', 'A', 'B', 'X', 'Y', 'LB', 'RB', 'LS', 'RS',
  'Menu', 'View', 'DpadUp', 'DpadDown', 'DpadLeft', 'DpadRight',
  'Headlights', 'QuickThrow', 'SwitchShoulder', 'Dive', 'VehicleAim',
  'Horn', 'Handbrake', 'AircraftYawLeft', 'AircraftYawRight',
  'AircraftPitchForward', 'AircraftPitchBack', 'AircraftGear',
  'Focus', 'RightStickMouse',
  'LookUp', 'LookDown', 'LookLeft', 'LookRight',
];
const KEYBIND_SINGLE_ACTIONS = [
  'Headlights', 'QuickThrow', 'SwitchShoulder', 'Dive', 'VehicleAim',
  'Horn', 'Handbrake', 'AircraftYawLeft', 'AircraftYawRight', 'AircraftGear',
  'RightStickMouse',
];
const KEYBIND_GROUPS = [
  {
    id: 'move', icon: 'gamepad', title: 'Movimiento y cámara',
    desc: 'Moverse a pie, correr y controlar la cámara y los minijuegos con el ratón o el teclado.',
    actions: [
      { id: 'MoveUp', label: 'Avanzar / Acelerar', desc: 'Avanzar a pie (stick izquierdo arriba) y acelerar en vehículos si la conducción con teclado está activada.' },
      { id: 'MoveDown', label: 'Retroceder / Frenar', desc: 'Retroceder a pie (stick izquierdo abajo) y frenar o dar marcha atrás en vehículos.' },
      { id: 'MoveLeft', label: 'Izquierda', desc: 'Moverse o girar a la izquierda (stick izquierdo izquierda).' },
      { id: 'MoveRight', label: 'Derecha', desc: 'Moverse o girar a la derecha (stick izquierdo derecha).' },
      { id: 'Sprint', label: 'Sprint automático (opcional)', desc: 'Tecla dedicada opcional para correr mientras te mueves; usa el modo de sprint configurado en VODKA.' },
      { id: 'LookUp', label: 'Stick derecho arriba', desc: 'Stick derecho hacia arriba en minijuegos (por ejemplo, forzar cerraduras).' },
      { id: 'LookDown', label: 'Stick derecho abajo', desc: 'Stick derecho hacia abajo en minijuegos.' },
      { id: 'LookLeft', label: 'Stick derecho izquierda', desc: 'Stick derecho hacia la izquierda en minijuegos.' },
      { id: 'LookRight', label: 'Stick derecho derecha', desc: 'Stick derecho hacia la derecha en minijuegos.' },
      { id: 'RightStickMouse', label: 'Ratón → stick derecho', desc: 'Mantén esta tecla para mover el stick derecho con el ratón (minijuegos, cerraduras, pesca).' },
    ],
  },
  {
    id: 'pad', icon: 'toggle', title: 'Botones del mando',
    desc: 'Equivalencias de los botones de Xbox/PlayStation en el teclado y el ratón. Puedes poner varias teclas en la misma acción.',
    actions: [
      { id: 'A', label: 'A · Correr / Confirmar', desc: 'Botón A: correr, nadar más rápido y confirmar en los menús.' },
      { id: 'B', label: 'B · Recargar / Cancelar', desc: 'Botón B: recargar y volver o cancelar.' },
      { id: 'X', label: 'X · Saltar / Cuerpo a cuerpo', desc: 'Botón X: saltar, trepar, salto desde barca y ataque cuerpo a cuerpo.' },
      { id: 'Y', label: 'Y · Entrar / Salir del vehículo', desc: 'Botón Y: subir y bajar de vehículos.' },
      { id: 'LB', label: 'LB · Rueda de armas', desc: 'Botón LB: abrir la rueda de armas o cargamento.' },
      { id: 'RB', label: 'RB · Cubrirse / Disparar en coche', desc: 'Botón RB: cubrirse a pie y disparar desde el vehículo.' },
      { id: 'LS', label: 'LS · Agacharse / Engranaje', desc: 'Botón LS: agacharse a pie; en vehículos se usa para inclinarse.' },
      { id: 'RS', label: 'RS · Mirar atrás', desc: 'Botón RS: mirar hacia atrás.' },
      { id: 'RT', label: 'RT · Disparar / Gatillo derecho', desc: 'Gatillo derecho: disparar. Con U y O puedes simular presión parcial en minijuegos.' },
      { id: 'LT', label: 'LT · Apuntar / Gatillo izquierdo', desc: 'Gatillo izquierdo: apuntar.' },
      { id: 'Focus', label: 'Focus / Especial', desc: 'Botones LS + RS a la vez: activar el modo especial.' },
      { id: 'DpadUp', label: 'D-Pad arriba', desc: 'D-Pad arriba: sacar el teléfono.' },
      { id: 'DpadDown', label: 'D-Pad abajo', desc: 'D-Pad abajo: pulsación larga para navegación rápida; Espacio alterna cámaras.' },
      { id: 'DpadLeft', label: 'D-Pad izquierda', desc: 'D-Pad izquierda: menú del vehículo.' },
      { id: 'DpadRight', label: 'D-Pad derecha / Interactuar', desc: 'D-Pad derecha: interactuar con el contexto o el compañero.' },
      { id: 'Menu', label: 'Pausa / Menú', desc: 'Botón de pausa: abrir el menú de pausa.' },
      { id: 'View', label: 'Mapa / Vista', desc: 'Botón Vista: abrir el mapa.' },
    ],
  },
  {
    id: 'vehicle', icon: 'bolt', title: 'Vehículos y aeronaves',
    desc: 'Conducción con teclado, freno de mano, claxon, aviones y acciones nativas del vehículo.',
    actions: [
      { id: 'Horn', label: 'Claxon', desc: 'Toca el claxon mientras conduces.' },
      { id: 'Handbrake', label: 'Freno de mano', desc: 'Freno de mano en coches con la conducción por teclado activada.' },
      { id: 'VehicleAim', label: 'Apuntar desde el vehículo', desc: 'Apuntar desde coche o barca (drive-by) sin frenar ni abrir la rueda de armas.' },
      { id: 'AircraftYawLeft', label: 'Guiñada a la izquierda (avión)', desc: 'Girar la cola del avión a la izquierda con la conducción por teclado.' },
      { id: 'AircraftYawRight', label: 'Guiñada a la derecha (avión)', desc: 'Girar la cola del avión a la derecha con la conducción por teclado.' },
      { id: 'AircraftPitchForward', label: 'Cabecear hacia abajo (avión)', desc: 'Bajar el morro del avión. Asigna las dos direcciones de cabeceo para usar Avanzar/Retroceder como acelerador.' },
      { id: 'AircraftPitchBack', label: 'Cabecear hacia arriba (avión)', desc: 'Subir el morro del avión.' },
      { id: 'AircraftGear', label: 'Tren de aterrizaje (avión)', desc: 'Desplegar o guardar el tren de aterrizaje mientras pilotas.' },
    ],
  },
  {
    id: 'native', icon: 'sparkles', title: 'Acciones nativas',
    desc: 'Atajos directos del juego para coche, combate y natación. Estas acciones solo admiten una tecla cada una.',
    actions: [
      { id: 'Headlights', label: 'Faros del coche', desc: 'Encender o apagar los faros en coches sin agacharse.' },
      { id: 'QuickThrow', label: 'Lanzamiento rápido / Detonar', desc: 'Lanzar un objeto mientras apuntas o detonar explosivos.' },
      { id: 'SwitchShoulder', label: 'Cambiar de hombro', desc: 'Cambiar el hombro de la cámara al apuntar a pie.' },
      { id: 'Dive', label: 'Bucear / Zambullirse', desc: 'Bucear bajo el agua mientras nadas.' },
    ],
  },
];
const KEYBIND_ACTION_META = {};
for (const group of KEYBIND_GROUPS) {
  for (const action of group.actions) KEYBIND_ACTION_META[action.id] = action;
}

function keybindCloneKeys(source) {
  const out = {};
  for (const action of KEYBIND_ACTION_ORDER) {
    const list = source && Array.isArray(source[action]) ? source[action] : [];
    out[action] = list.map((k) => String(k));
  }
  return out;
}

function keybindKeysSignature(keys) {
  return JSON.stringify(KEYBIND_ACTION_ORDER.map((action) => [action, (keys && keys[action]) || []]));
}

function keybindIsSingle(action) {
  return KEYBIND_SINGLE_ACTIONS.includes(action);
}

function keybindDirty() {
  const ed = UI.editor;
  const kb = ed && ed.keybinds;
  if (!kb || !kb.supported || !kb.installed || kb.error) return false;
  if (!kb.originalKeys) return true;
  return keybindKeysSignature(kb.keys) !== keybindKeysSignature(kb.originalKeys);
}

const KEY_DISPLAY = {
  Mouse1: 'Clic izquierdo', Mouse2: 'Clic derecho', Mouse3: 'Clic central',
  Mouse4: 'Botón 4', Mouse5: 'Botón 5', WheelUp: 'Rueda arriba', WheelDown: 'Rueda abajo',
  Backspace: 'Retroceso', Enter: 'Intro', Shift: 'Mayús', LShift: 'Mayús izq.', RShift: 'Mayús der.',
  Ctrl: 'Ctrl', LCtrl: 'Ctrl izq.', RCtrl: 'Ctrl der.', Alt: 'Alt', LAlt: 'Alt izq.', RAlt: 'Alt der.',
  CapsLock: 'Bloq Mayús', Esc: 'Esc', Space: 'Espacio', PageUp: 'Re Pág', PageDown: 'Av Pág',
  End: 'Fin', Home: 'Inicio', Insert: 'Insert', Delete: 'Supr',
  Left: '←', Up: '↑', Right: '→', Down: '↓',
  '0xBA': ';', '0xBB': '=', '0xBC': ',', '0xBD': '-', '0xBE': '.', '0xBF': '/',
  '0xC0': '`', '0xDB': '[', '0xDC': '\\', '0xDD': ']', '0xDE': "'",
};
function keybindDisplayKey(key) {
  return KEY_DISPLAY[key] || key;
}

function keybindTokenFromEvent(event) {
  const code = String(event.code || '');
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^Numpad[0-9]$/.test(code)) return `Num${code.slice(6)}`;
  const named = {
    Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Backspace: 'Backspace', Tab: 'Tab',
    ShiftLeft: 'Shift', ShiftRight: 'RShift', ControlLeft: 'Ctrl', ControlRight: 'RCtrl',
    AltLeft: 'Alt', AltRight: 'RAlt', CapsLock: 'CapsLock',
    ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down',
    PageUp: 'PageUp', PageDown: 'PageDown', Home: 'Home', End: 'End', Insert: 'Insert', Delete: 'Delete',
  };
  if (named[code]) return named[code];
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  const punct = {
    Semicolon: '0xBA', Equal: '0xBB', Comma: '0xBC', Minus: '0xBD', Period: '0xBE', Slash: '0xBF',
    Backquote: '0xC0', BracketLeft: '0xDB', Backslash: '0xDC', BracketRight: '0xDD', Quote: '0xDE',
  };
  return punct[code] || '';
}

function keybindApplyCapture(action, token) {
  const ed = UI.editor;
  const kb = ed && ed.keybinds;
  if (!kb || !KEYBIND_ACTION_META[action]) return;
  const cur = Array.isArray(kb.keys[action]) ? kb.keys[action] : [];
  if (keybindIsSingle(action)) {
    kb.keys[action] = [token];
  } else if (!cur.some((k) => k.toLowerCase() === token.toLowerCase())) {
    kb.keys[action] = [...cur, token];
  }
  kb.capture = null;
  refreshEditorBody();
}

function handleKeybindCaptureKey(event) {
  const kb = UI.editor && UI.editor.keybinds;
  const capture = kb && kb.capture;
  if (!capture) return false;
  event.preventDefault();
  event.stopPropagation();
  if (event.repeat) return true;
  if (event.key === 'Escape') {
    kb.capture = null;
    refreshEditorBody();
    return true;
  }
  const token = keybindTokenFromEvent(event);
  if (!token) {
    toast('Tecla no compatible. Prueba con una letra, un número, F1-F12 o un botón del ratón.', 'err', 3600);
    return true;
  }
  keybindApplyCapture(capture.action, token);
  return true;
}

/* --------------------------------------------------------------------------
   Vista: Mods (instalados + biblioteca comunitaria + seguridad)
   -------------------------------------------------------------------------- */
const MOD_CATEGORY_LABELS = {
  gameplay: 'Jugabilidad', vehicles: 'Vehículos', menus: 'Menús', music: 'Música',
  tools: 'Herramientas', camera: 'Cámara', coop: 'Cooperativo', characters: 'Personajes',
};

// Traducciones al español de los resúmenes de la biblioteca comunitaria.
// Se piden en lote una sola vez y se reutilizan al filtrar y repintar las fichas.
const MOD_LIB_TRANSLATIONS = {
  map: new Map(),
  attempted: new Set(),
  loading: false,
  queued: false,
  failed: false,
  retryAfter: 0,
};

function modSummaryText(m) {
  const raw = m && typeof m.summary === 'string' ? m.summary : '';
  if (!raw || uiLang() !== 'es') return raw;
  return MOD_LIB_TRANSLATIONS.map.get(raw) || raw;
}

function modSummaryDisplay(m) {
  const raw = m && typeof m.summary === 'string' ? m.summary.trim() : '';
  if (!raw) return { text: '', pending: false };
  if (uiLang() !== 'es') return { text: raw, pending: false };
  if (MOD_LIB_TRANSLATIONS.map.has(raw)) return { text: MOD_LIB_TRANSLATIONS.map.get(raw), pending: false };
  if (MOD_LIB_TRANSLATIONS.failed) return { text: raw, pending: false };
  return { text: '', pending: true };
}

async function ensureModsLibraryTranslations() {
  if (uiLang() !== 'es') return;
  const st = UI.mods;
  if (!st || st.tab !== 'library' || !st.library || !Array.isArray(st.library.mods)) return;
  if (MOD_LIB_TRANSLATIONS.loading) {
    MOD_LIB_TRANSLATIONS.queued = true;
    return;
  }
  if (Date.now() < MOD_LIB_TRANSLATIONS.retryAfter) return;
  const missing = [];
  for (const m of st.library.mods) {
    const raw = m && typeof m.summary === 'string' ? m.summary.trim() : '';
    if (!raw) continue;
    if (MOD_LIB_TRANSLATIONS.map.has(raw) || MOD_LIB_TRANSLATIONS.attempted.has(raw)) continue;
    if (!missing.includes(raw)) missing.push(raw);
  }
  if (!missing.length) return;
  MOD_LIB_TRANSLATIONS.loading = true;
  MOD_LIB_TRANSLATIONS.failed = false;
  for (const raw of missing) MOD_LIB_TRANSLATIONS.attempted.add(raw);
  const texts = {};
  missing.forEach((raw, i) => { texts[`s${i}`] = raw; });
  try {
    const res = await api('mods:translate', { texts });
    const tr = (res && res.texts) || {};
    missing.forEach((raw, i) => {
      const val = tr[`s${i}`];
      MOD_LIB_TRANSLATIONS.map.set(raw, typeof val === 'string' && val.trim() ? val : raw);
    });
    MOD_LIB_TRANSLATIONS.retryAfter = 0;
  } catch {
    // Fallo temporal del traductor: se muestra el original y se podrá reintentar.
    for (const raw of missing) MOD_LIB_TRANSLATIONS.attempted.delete(raw);
    MOD_LIB_TRANSLATIONS.failed = true;
    MOD_LIB_TRANSLATIONS.retryAfter = Date.now() + 30000;
  } finally {
    MOD_LIB_TRANSLATIONS.loading = false;
    if (UI.mods && UI.mods.tab === 'library' && UI.mods.library) updateModsLibraryDom();
    if (MOD_LIB_TRANSLATIONS.queued) {
      MOD_LIB_TRANSLATIONS.queued = false;
      ensureModsLibraryTranslations();
    }
  }
}

function modPortIcon(p, size = '') {
  return savePortIcon(p, size);
}

function modFitShort(fit) {
  const info = fit && fit.fit ? fit.fit : 'untested';
  if (info === 'works') return { tone: 'ok', label: 'Funciona aquí', title: 'Funciona en este port (comprobado por la comunidad).' };
  if (info === 'likely') return { tone: 'ok', label: 'Probable aquí', title: fit.via ? `Probable en este port: funciona en ${fit.via}, de la misma familia.` : 'Probable en este port: funciona en un port de la misma familia.' };
  if (info === 'made_for') return { tone: 'warn', label: 'Otra familia', title: `Hecho para ${(fit.builds || []).join(' / ') || 'otra familia de ports'}: puede funcionar, pero no está pensado para este port.` };
  if (info === 'broken') return { tone: 'err', label: 'No funciona', title: 'La biblioteca indica que no funciona en este port.' };
  if (info === 'impossible') return { tone: 'err', label: 'No instalable', title: fit.reason || 'No se puede instalar en este port.' };
  if (info === 'unsupported_port') return { tone: 'err', label: 'No disponible', title: 'Este port no está en la biblioteca comunitaria.' };
  return { tone: 'info', label: 'Sin probar', title: 'Sin probar en este port: puede funcionar, pero la biblioteca aún no tiene pruebas aquí.' };
}

function modFitBadge(fit) {
  const info = modFitShort(fit);
  return `<span class="badge ${info.tone} mod-fit-badge" title="${esc(info.title)}">${icon('shield')} ${esc(info.label)}</span>`;
}

function modFitWarning(fit) {
  if (!fit) return '';
  if (fit.fit === 'untested') return 'Sin probar en este port: puede funcionar, pero la biblioteca aún no tiene pruebas en él.';
  if (fit.fit === 'likely') return `Probable en este port: funciona en ${fit.via || 'un port de la misma familia'}, pero aún no hay pruebas directas aquí.`;
  if (fit.fit === 'made_for') return `Hecho para ${(fit.builds || []).join(' / ') || 'otra familia de ports'}: puede funcionar, pero no está pensado para este port.`;
  return '';
}

function modInstalledFromState() {
  const st = UI.mods;
  return (st.data && st.data.selected && st.data.selected.installed) || [];
}
function modModFromLibrary(id) {
  const st = UI.mods;
  if (st.detail && st.detail.data && st.detail.data.id === id) return st.detail.data;
  return st.library && st.library.mods ? st.library.mods.find((m) => m.id === id) || null : null;
}

async function loadModsState(force = false, portId = null) {
  const st = UI.mods;
  if (st.data && !force && !portId) return;
  const requestedPort = portId || st.portId || null;
  const seq = (st.stateSeq || 0) + 1;
  st.stateSeq = seq;
  st.loading = true;
  st.error = null;
  if (UI.view === 'mods') { UI.keepScroll = true; render(); }
  try {
    const res = await api('mods:state', { portId: requestedPort || undefined });
    if (seq !== st.stateSeq) return;
    st.data = res;
    const prevPort = st.portId;
    const selected = res.selectedPortId || null;
    st.portId = selected;
    if (st.libraryFor && st.libraryFor !== selected) {
      st.library = null;
      st.libraryFor = null;
      st.libError = null;
    }
    if (selected !== prevPort) {
      st.query = '';
      st.category = 'all';
    }
  } catch (err) {
    if (seq !== st.stateSeq) return;
    st.error = err && err.message ? err.message : 'No se pudieron cargar los mods.';
  } finally {
    if (seq === st.stateSeq) {
      st.loading = false;
      if (UI.view === 'mods') { UI.keepScroll = true; render(); }
    }
  }
}

async function loadModsLibrary(force = false) {
  const st = UI.mods;
  const requestedPort = st.portId;
  if (!requestedPort) return;
  if (!force && st.libraryFor === requestedPort && st.library) return;
  if (st.libLoading && st.libFor === requestedPort) return;
  const seq = (st.libSeq || 0) + 1;
  st.libSeq = seq;
  st.libFor = requestedPort;
  st.libLoading = true;
  st.libError = null;
  if (UI.view === 'mods') { UI.keepScroll = true; render(); }
  try {
    const res = await api('mods:library', { portId: requestedPort });
    // Descarta respuestas de otro port si el usuario cambió de selección.
    if (seq !== st.libSeq || st.portId !== requestedPort) return;
    if (!res || res.ok === false) {
      st.libError = (res && res.error) || 'No se pudo cargar la biblioteca comunitaria.';
      st.library = null;
      st.libraryFor = null;
    } else {
      st.library = res;
      st.libraryFor = requestedPort;
    }
  } catch (err) {
    if (seq !== st.libSeq || st.portId !== requestedPort) return;
    st.libError = err && err.message ? err.message : 'No se pudo cargar la biblioteca comunitaria.';
    st.library = null;
    st.libraryFor = null;
  } finally {
    if (seq === st.libSeq && st.portId === requestedPort) {
      st.libLoading = false;
      if (UI.view === 'mods') { UI.keepScroll = true; render(); }
    }
  }
}

function ensureModsLoaded() {
  const st = UI.mods;
  if (st.loading) return;
  if (!st.data) { loadModsState(true); return; }
  // La biblioteca se carga también en «Instalados» para nombres de dependencias y actualizaciones.
  if (st.portId && !st.libLoading && st.library === null && !st.libError) {
    loadModsLibrary(true);
  }
}

async function reloadModsAfterChange(portId) {
  // Si el usuario cambió de port mientras se instalaba, se recarga el port
  // que está viendo ahora para no devolverle la selección anterior.
  const target = UI.mods.portId || portId || null;
  await loadModsState(true, target);
  if (UI.mods.tab === 'library' || UI.mods.library) await loadModsLibrary(true);
}

async function selectModsPort(portId) {
  const st = UI.mods;
  if (!portId || st.portId === portId) return;
  st.portId = portId;
  st.data = null;
  st.library = null;
  st.libraryFor = null;
  st.libError = null;
  st.libLoading = false;
  st.libSeq = (st.libSeq || 0) + 1;
  st.query = '';
  st.category = 'all';
  await loadModsState(true, portId);
}

async function refreshModsIndex() {
  const st = UI.mods;
  if (st.refreshBusy) return;
  st.refreshBusy = true;
  UI.keepScroll = true;
  render();
  try {
    const res = await api('mods:refreshIndex');
    if (res.ok) toast(`Biblioteca comunitaria actualizada: ${res.count} mods verificados con firma.`, 'ok', 4200);
    else toast(res.error || 'No se pudo actualizar la biblioteca comunitaria.', 'err', 5600);
  } catch (err) {
    toast(err.message || 'No se pudo actualizar la biblioteca comunitaria.', 'err', 5600);
  } finally {
    st.refreshBusy = false;
    st.library = null;
    st.libraryFor = null;
    st.libError = null;
    await loadModsState(true, st.portId);
    if (st.tab === 'library') await loadModsLibrary(true);
  }
}

function modsBusyHtml() {
  const b = UI.mods.busy;
  if (!b) return '';
  const pct = Number.isFinite(b.percent) ? Math.max(0, Math.min(100, b.percent)) : null;
  return `<div class="mods-busy" id="mods-busy">
    <div class="mods-busy-head">${icon('download')} <strong>${esc(b.title || 'Trabajando…')}</strong>
      <span data-mods-busy-text>${esc(b.message || '')}${pct != null ? ` · ${pct}%` : ''}</span>
    </div>
    <div class="mods-progress"><span style="width:${pct == null ? 30 : pct}%"></span></div>
  </div>`;
}

function modsIndexStatusHtml(index, scan) {
  const parts = [];
  if (index && index.available) {
    parts.push(`<span class="status ok"><span class="dot ok"></span>Biblioteca firmada y verificada · ${index.count} mods${index.fetchedAt ? ` · ${esc(fmtDate(index.fetchedAt))}` : ''}</span>`);
    if (index.stale) parts.push(`<span class="status warn"><span class="dot warn"></span>Sin conexión: mostrando la última biblioteca guardada${index.error ? ` (${esc(index.error)})` : ''}</span>`);
  } else {
    parts.push(`<span class="status warn"><span class="dot warn"></span>Biblioteca comunitaria no disponible${index && index.error ? `: ${esc(index.error)}` : ''}</span>`);
  }
  if (scan && scan.defender) parts.push(`<span class="status ok"><span class="dot ok"></span>${esc(scan.defenderLabel || 'Windows Defender disponible')}</span>`);
  else parts.push(`<span class="status warn"><span class="dot warn"></span>Windows Defender no disponible: los mods locales pedirán confirmación extra</span>`);
  return `<div class="mods-status-row">${parts.join('')}</div>`;
}

function filteredLibraryMods() {
  const st = UI.mods;
  const lib = st.library;
  if (!lib || !Array.isArray(lib.mods)) return [];
  const q = String(st.query || '').trim().toLowerCase();
  return lib.mods.filter((m) => {
    if (st.category !== 'all' && !(m.categories || []).includes(st.category)) return false;
    if (st.onlyCompatible) {
      if (!m.installable) return false;
      if (!['works', 'likely', 'untested'].includes(m.fit && m.fit.fit)) return false;
    }
    if (q) {
      const cats = (m.categories || []).map((c) => MOD_CATEGORY_LABELS[c] || c).join(' ');
      const hay = `${m.name} ${m.author} ${m.summary || ''} ${modSummaryText(m)} ${cats} ${m.id}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function libCountText(list, lib) {
  const total = (lib && (lib.total || (lib.mods || []).length)) || 0;
  const bits = [`Mostrando ${list.length} de ${total} mods`];
  if (lib && lib.fetchedAt) bits.push(`biblioteca del ${fmtDate(lib.fetchedAt)}`);
  return bits.join(' · ');
}

function modLibraryCardHtml(m) {
  const lib = UI.mods.library || {};
  const catLabels = (m.categories || []).map((c) => MOD_CATEGORY_LABELS[c] || c);
  const installed = m.installed;
  const upToDate = installed && !m.updateAvailable;
  let action;
  if (upToDate) {
    const label = installed.detected
      ? `Detectado${installed.version ? ` v${esc(installed.version)}` : ''}${installed.enabled === false ? ' (desactivado)' : ''}`
      : `Instalado${installed.version ? ` v${esc(installed.version)}` : ''}${installed.enabled === false ? ' (desactivado)' : ''}`;
    const tip = installed.detected ? 'Instalado fuera de Paddock: ábrelo en «Detalles» para adoptarlo.' : '';
    action = `<span class="badge ok" ${tip ? `title="${esc(tip)}"` : ''}>${icon('check')} ${esc(label)}</span>`;
  } else {
    const disabled = !m.installable || Boolean(S.activeRun);
    const title = !m.installable ? (m.blockedReason || 'No disponible') : (S.activeRun ? 'Cierra el juego para instalar mods' : '');
    action = `<button class="btn primary sm" data-action="mods-install-open" data-id="${esc(m.id)}" ${disabled ? 'disabled' : ''} title="${esc(title)}">${icon('download')} ${m.updateAvailable ? `Actualizar a v${esc(m.version)}` : 'Instalar'}</button>`;
  }
  const reqs = (m.requires || []).length
    ? `<div class="mod-card-reqs">Requiere: ${m.requires.map((r) => `<span class="chip">${esc(r.name)}${r.installed ? ' · ya instalado' : ''}</span>`).join(' ')}</div>`
    : '';
  const blocked = !m.installable && m.blockedReason ? `<div class="mod-card-blocked" translate="no">${icon('alert')} <span>${esc(m.blockedReason)}</span></div>` : '';
  const sum = modSummaryDisplay(m);
  const summary = sum.pending
    ? 'Traduciendo…'
    : (sum.text ? (sum.text.length > 170 ? `${sum.text.slice(0, 167)}…` : sum.text) : 'Sin descripción.');
  return `<article class="mod-card ${m.installable ? '' : 'is-blocked'}" data-mod-id="${esc(m.id)}">
    <div class="mod-card-head">
      <div class="mod-card-title"><strong translate="no">${esc(m.name)}</strong><span class="mod-card-author">por ${esc(m.author || t('Anónimo'))}</span></div>
      ${modFitBadge(m.fit)}
    </div>
    <div class="mod-card-badges">
      <span class="badge">${m.kind === 'framework' ? 'Framework' : 'Mod'}</span>
      ${catLabels.map((c) => `<span class="badge info">${esc(c)}</span>`).join('')}
      ${m.version ? `<span class="badge">v${esc(m.version)}</span>` : ''}
    </div>
    <p class="mod-card-summary${sum.pending ? ' is-translating' : ''}" translate="no">${esc(summary)}</p>
    ${reqs}${blocked}
    <div class="mod-card-foot">
      <span class="mod-card-size">${m.size ? fmtBytes(m.size) : ''}</span>
      <div class="mod-card-actions">
        <button class="btn ghost sm" data-action="mods-detail" data-id="${esc(m.id)}">${icon('info')} Detalles</button>
        ${action}
      </div>
    </div>
  </article>`;
}

function updateModsLibraryDom() {
  const st = UI.mods;
  const host = document.getElementById('mods-library-list');
  if (!host) return;
  const list = filteredLibraryMods();
  host.innerHTML = list.length
    ? list.map(modLibraryCardHtml).join('')
    : `<div class="empty-soft mods-lib-empty">${icon('info')}<div><strong>No hay mods con esos filtros.</strong><span>Prueba con otra búsqueda, otra categoría o desactiva «Solo compatibles».</span></div></div>`;
  const count = document.getElementById('mods-lib-count');
  if (count) count.textContent = libCountText(list, st.library);
}

function renderModsInstalled(sel) {
  const st = UI.mods;
  const items = sel.installed || [];
  const detected = sel.detected || [];
  const locked = Boolean(S.activeRun);
  let html = '';
  if (!items.length && !detected.length) {
    html += `<div class="empty-state mods-empty">
      ${icon('box')}
      <strong>Aún no hay mods en ${esc(sel.name)}</strong>
      <span>Añade un mod desde tu PC (un ZIP o archivos .dll/.asi) o explora la biblioteca comunitaria y pulsa «Instalar». Todo pasa por el filtro de seguridad.</span>
      <div class="mods-empty-actions">
        <button class="btn primary" data-action="mods-add-local" data-id="${esc(sel.portId)}" ${locked ? 'disabled' : ''}>${icon('plus')} Añadir mod desde tu PC</button>
        <button class="btn" data-action="mods-tab" data-tab="library">${icon('sparkles')} Explorar biblioteca</button>
      </div>
    </div>`;
  }
  if (items.length) {
    html += `<div class="mods-list">${items.map((rec) => {
      const libMod = modModFromLibrary(rec.id);
      const scanBadge = rec.scan && rec.scan.defender === 'clean'
        ? `<span class="badge ok">${icon('shield')} Defender: limpio</span>`
        : rec.scan && rec.scan.catalog === 'detected'
          ? `<span class="badge info">${icon('shield')} Adoptado</span>`
          : rec.source === 'community'
            ? `<span class="badge info">${icon('shield')} Catálogo firmado</span>`
            : `<span class="badge warn">${icon('alert')} Sin análisis de Defender</span>`;
      const sourceBadge = rec.source === 'community' ? '<span class="badge info">Comunidad</span>' : '<span class="badge">Local</span>';
      const depText = (rec.requires || []).length
        ? ` · Requiere: ${rec.requires.map((id) => {
          const m = UI.mods.library && UI.mods.library.mods ? UI.mods.library.mods.find((x) => x.id === id) : null;
          return esc(m ? m.name : id);
        }).join(', ')}`
        : '';
      const versionBadge = rec.version ? `<span class="badge">v${esc(rec.version)}</span>` : '';
      const updateBtn = rec.updateAvailable && rec.source === 'community'
        ? `<button class="btn primary sm" data-action="mods-install-open" data-id="${esc(rec.id)}" ${locked ? 'disabled' : ''}>${icon('download')} Actualizar${libMod && libMod.version ? ` a v${esc(libMod.version)}` : ''}</button>`
        : '';
      return `<div class="mod-item ${rec.enabled ? '' : 'is-off'}">
        <div class="mod-item-main">
          <div class="mod-item-top"><strong translate="no">${esc(rec.name)}</strong>${versionBadge}${sourceBadge}${scanBadge}${rec.enabled ? '' : '<span class="badge warn">Desactivado</span>'}</div>
          <div class="mod-item-meta">${rec.author ? `${esc(rec.author)} · ` : ''}${rec.files} archivo${rec.files === 1 ? '' : 's'} · ${fmtBytes(rec.bytes)}${depText}</div>
        </div>
        <div class="mod-item-actions">
          ${updateBtn}
          <button class="switch ${rec.enabled ? 'on' : ''}" data-action="mods-toggle" data-key="${esc(rec.key)}" title="${rec.enabled ? 'Desactivar' : 'Activar'} (se aplica al próximo lanzamiento)" aria-label="${rec.enabled ? 'Desactivar' : 'Activar'} ${esc(rec.name)}" ${locked ? 'disabled' : ''}></button>
          <button class="icon-btn danger" data-action="mods-uninstall" data-key="${esc(rec.key)}" title="Desinstalar ${esc(rec.name)}" aria-label="Desinstalar ${esc(rec.name)}" ${locked ? 'disabled' : ''}>${icon('trash')}</button>
        </div>
      </div>`;
    }).join('')}</div>`;
  }
  if (detected.length) {
    html += `<div class="mods-loose mods-detected">
      <div class="mods-subhead">${icon('searchCheck')} <span>Detectados en el port</span><span class="badge">${detected.length}</span></div>
      <p class="mods-hint">Ya estaban en las carpetas de ${esc(sel.name)} (instalados a mano o con otro lanzador) y Paddock los reconoce. Puedes activarlos o desactivarlos; si son de la biblioteca, pulsa <strong>Adoptar</strong> para poder actualizarlos y desinstalarlos desde aquí.</p>
      ${detected.map((g) => {
        const badges = [];
        if (g.matched) badges.push(`<span class="badge info">${icon('star')} Biblioteca</span><span class="badge">v${esc(g.version || '?')}</span>`);
        else badges.push('<span class="badge">Externo</span>');
        if (g.canAdopt) badges.push('<span class="badge ok">Detectado</span>');
        if (!g.enabled) badges.push('<span class="badge warn">Desactivado</span>');
        else if (g.partial) badges.push('<span class="badge warn">Parcialmente desactivado</span>');
        const adoptBtn = g.canAdopt && g.libraryId
          ? `<button class="btn sm" data-action="mods-adopt" data-id="${esc(g.libraryId)}" ${locked ? 'disabled' : ''} title="Pasar este mod a la gestión de Paddock para actualizarlo o desinstalarlo">${icon('check')} Adoptar</button>`
          : '';
        return `<div class="mod-item detected-item ${g.enabled ? '' : 'is-off'}">
          <div class="mod-item-main">
            <div class="mod-item-top"><strong translate="no">${esc(g.name)}</strong>${badges.join('')}</div>
            <div class="mod-item-meta">${g.author ? `${esc(g.author)} · ` : ''}${g.files.length} archivo${g.files.length === 1 ? '' : 's'} · ${fmtBytes(g.bytes || 0)}${g.matched ? '' : ' · instalado fuera de Paddock'}</div>
          </div>
          <div class="mod-item-actions">
            ${adoptBtn}
            <button class="switch ${g.enabled ? 'on' : ''}" data-action="mods-toggle-external" data-key="${esc(g.key)}" title="${g.enabled ? 'Desactivar' : 'Activar'} (se aplica al próximo lanzamiento)" aria-label="${g.enabled ? 'Desactivar' : 'Activar'} ${esc(g.name)}" ${locked ? 'disabled' : ''}></button>
          </div>
        </div>`;
      }).join('')}
    </div>`;
  }
  return html;
}

function renderModsLibrary(sel) {
  const st = UI.mods;
  const locked = Boolean(S.activeRun);
  let notice = '';
  if (sel.generic) {
    notice = `<div class="callout mods-callout">${icon('info')}<div><strong>Biblioteca comunitaria no disponible para ${esc(sel.name)}.</strong><span>Este port no usa una carpeta de mods reconocida por la biblioteca. Aún puedes añadir mods locales con «Añadir mod», pero solo se instalarán en su carpeta de mods.</span></div></div>`;
  }
  if (st.libLoading && !st.library) {
    return `${notice}<div class="empty-state mods-empty">${icon('refresh')}<strong>Cargando biblioteca comunitaria…</strong><span>Comprobando la firma del catálogo y preparando los mods.</span></div>`;
  }
  if (st.libError && !st.library) {
    return `${notice}<div class="empty-state mods-empty">${icon('alert')}<strong>No se pudo cargar la biblioteca</strong><span>${esc(st.libError)}</span><div class="mods-empty-actions"><button class="btn primary" data-action="mods-reload-library">${icon('refresh')} Reintentar</button><button class="btn" data-action="mods-refresh-index">${icon('download')} Actualizar biblioteca</button></div></div>`;
  }
  if (!st.library) {
    return `${notice}<div class="empty-state mods-empty">${icon('sparkles')}<strong>Biblioteca comunitaria</strong><span>Pulsa «Actualizar biblioteca» para descargar el catálogo firmado de la comunidad.</span></div>`;
  }
  const lib = st.library;
  const list = filteredLibraryMods();
  ensureModsLibraryTranslations();
  const cats = ['all', ...Object.keys(MOD_CATEGORY_LABELS)];
  const count = (cat) => {
    const base = (lib.mods || []).filter((m) => {
      if (st.onlyCompatible) {
        if (!m.installable) return false;
        if (!['works', 'likely', 'untested'].includes(m.fit && m.fit.fit)) return false;
      }
      return true;
    });
    return cat === 'all' ? base.length : base.filter((m) => (m.categories || []).includes(cat)).length;
  };
  return `${notice}
    <div class="mods-lib-toolbar">
      <div class="mods-search">${icon('searchCheck')}<input id="mods-search" type="search" placeholder="Buscar mods por nombre, autor o categoría…" value="${esc(st.query)}" autocomplete="off" spellcheck="false" aria-label="Buscar mods"></div>
      <button class="choice ${st.onlyCompatible ? 'active' : ''}" data-action="mods-toggle-compat" title="Ocultar los mods que no funcionan o no se pueden instalar en este port">${icon('shield')} Solo compatibles con ${esc(sel.name)}</button>
    </div>
    <div class="mods-cats">${cats.map((cat) => `<button class="mods-chip ${st.category === cat ? 'active' : ''}" data-action="mods-filter-cat" data-cat="${esc(cat)}">${esc(cat === 'all' ? 'Todas' : (MOD_CATEGORY_LABELS[cat] || cat))} <span>${count(cat)}</span></button>`).join('')}</div>
    <div class="mods-lib-count" id="mods-lib-count">${esc(libCountText(list, lib))}</div>
    <div class="mods-grid" id="mods-library-list">${list.length ? list.map(modLibraryCardHtml).join('') : `<div class="empty-soft mods-lib-empty">${icon('info')}<div><strong>No hay mods con esos filtros.</strong><span>Prueba con otra búsqueda, otra categoría o desactiva «Solo compatibles».</span></div></div>`}</div>`;
}

function renderModsSecurity(sel, idx, scan, active = false) {
  const security = `<section class="mods-security">
    <div class="mods-security-icon">${icon('shield')}</div>
    <div class="grow">
      <div class="mods-security-title">Filtro de seguridad activo <span class="badge ok">${icon('check')} Protegido</span></div>
      <div class="mods-security-list">
        <span>${icon('check')} Catálogo curado y <strong>firmado</strong> por la comunidad</span>
        <span>${icon('check')} <strong>SHA-256 y tamaño</strong> verificados en cada descarga</span>
        <span>${icon('check')} <strong>Windows Defender</strong> analiza antes de instalar</span>
        <span>${icon('check')} Sin instalar ni ejecutar <strong>.exe</strong>, scripts ni instaladores</span>
      </div>
    </div>
  </section>`;
  return `<div class="mods-security-panel" data-mods-panel="security" data-mods-tab="security" ${active ? '' : 'hidden'}>
    ${security}
    <section class="card mods-sec-card">
      <div class="mods-sec-head">${icon('gauge')}<div><h2>Estado de la biblioteca y del análisis</h2><p>Comprobación en tiempo real de las fuentes firmadas y del antivirus antes de instalar.</p></div></div>
      ${modsIndexStatusHtml(idx, scan)}
    </section>
  </div>`;
}

function renderMods() {
  const st = UI.mods;
  const head = `<div class="page-head mods-page-head">
    <div>
      <div class="page-kicker">Personalización</div>
      <h1 class="page-title">Mods</h1>
      <p class="page-sub">Añade mods a tus ports de forma fácil y segura: locales o de la biblioteca comunitaria, con firma verificada, SHA-256 y análisis antivirus antes de instalar.</p>
    </div>
    <div class="head-actions">
      <button class="btn" data-action="mods-refresh-index" ${st.refreshBusy ? 'disabled' : ''}>${icon('refresh')} ${st.refreshBusy ? 'Actualizando…' : 'Actualizar biblioteca'}</button>
    </div>
  </div>`;
  if (!st.data) {
    if (st.error) {
      return `${head}<div class="empty-state">${icon('alert')}<strong>No se pudieron cargar los mods</strong><span>${esc(st.error)}</span><button class="btn sm" data-action="mods-retry" style="margin-top:8px">${icon('refresh')} Reintentar</button></div>`;
    }
    return `${head}<div class="empty-state pc-analyzing">${icon('box')}<strong>Preparando Mods…</strong><span>Leyendo la carpeta de mods de tus ports y el catálogo comunitario firmado.</span></div>`;
  }
  const data = st.data;
  const ports = data.ports || [];
  const sel = data.selected;
  const idx = data.index || {};
  const scan = data.scan || {};
  const installedPorts = ports.filter((p) => p.installed);
  if (!sel || !installedPorts.length) {
    return `${head}
      <div class="empty-state mods-empty">
        ${icon('box')}
        <strong>No tienes ningún port instalado todavía</strong>
        <span>Instala o ubica un port en «Mis ports» para poder añadirle mods.</span>
        <div class="mods-empty-actions"><button class="btn primary" data-action="go-catalog">${icon('grid')} Ir al catálogo</button></div>
      </div>`;
  }
  const tab = ['installed', 'library', 'security'].includes(st.tab) ? st.tab : 'installed';
  const totalInstalled = (sel.installed || []).length + (sel.detected || []).length;
  const libCount = idx.available ? Number(idx.count) || 0 : 0;
  const tabs = `<div class="view-tabs mods-view-tabs" role="tablist" aria-label="Secciones de Mods">
    <button type="button" class="view-tab ${tab === 'installed' ? 'active' : ''}" data-action="mods-tab" data-tab="installed" role="tab" aria-selected="${tab === 'installed'}">
      <span class="view-tab-ico">${icon('box')}</span>
      <span class="view-tab-text"><strong>Instalados</strong><span>Mods de tus ports</span></span>
      <span class="view-tab-count">${totalInstalled}</span>
    </button>
    <button type="button" class="view-tab ${tab === 'library' ? 'active' : ''}" data-action="mods-tab" data-tab="library" role="tab" aria-selected="${tab === 'library'}">
      <span class="view-tab-ico">${icon('sparkles')}</span>
      <span class="view-tab-text"><strong>Biblioteca comunitaria</strong><span>Catálogo firmado</span></span>
      ${idx.available ? `<span class="view-tab-count">${libCount}</span>` : ''}
    </button>
    <button type="button" class="view-tab ${tab === 'security' ? 'active' : ''}" data-action="mods-tab" data-tab="security" role="tab" aria-selected="${tab === 'security'}">
      <span class="view-tab-ico">${icon('shield')}</span>
      <span class="view-tab-text"><strong>Seguridad</strong><span>Filtro y estado</span></span>
    </button>
  </div>`;
  const portPicker = tab === 'security' ? '' : `
    <div class="mods-port-bar">
      <span class="mods-port-bar-label">Port seleccionado</span>
      <div class="mods-ports mods-port-picker">
        ${installedPorts.map((p) => {
    const active = p.portId === sel.portId;
    const meta = p.modsCount ? `${p.modsCount} mod${p.modsCount === 1 ? '' : 's'} · ${p.enabledCount} activo${p.enabledCount === 1 ? '' : 's'}` : 'Sin mods todavía';
    return `<button type="button" class="mods-port ${active ? 'active' : ''}" data-action="mods-select-port" data-id="${esc(p.portId)}" aria-pressed="${active}">
            ${modPortIcon(p, 'sm')}
            <span class="mods-port-info"><strong translate="no">${esc(p.name)}</strong><span>${esc(meta)}</span></span>
            ${active ? `<span class="mods-port-check">${icon('check')}</span>` : ''}
          </button>`;
  }).join('')}
      </div>
    </div>`;
  const selPort = ports.find((p) => p.portId === sel.portId) || { portId: sel.portId, name: sel.name, colors: ['#ff2d87', '#ff8a3d'], monogram: (sel.name || '?').slice(0, 1) };
  const lockedBanner = S.activeRun ? `<div class="mods-warn">${icon('alert')} <span>Hay una partida en ejecución (${esc(S.activeRun.portName || 'port')}): cierra el juego para instalar, activar o desactivar mods.</span></div>` : '';
  const warnings = (sel.warnings || []).map((w) => `<div class="mods-warn">${icon('alert')} <span>${esc(w)}</span></div>`).join('');
  const otherInstall = sel.otherInstall
    ? `<div class="mods-warn info"><span class="mods-warn-ico">${icon('info')}</span><span>También hay mods en otra instalación de VODKA (<code>${esc(sel.otherInstall.dir)}</code>): <strong>${esc(sel.otherInstall.mods.join(', '))}</strong>. No están cargados en este port; si quieres usarlos aquí, añádelos con «Añadir mod».</span></div>`
    : '';
  const portBadge = sel.generic ? '<span class="badge warn">Mods locales</span>' : `<span class="badge info">${esc(sel.buildName || sel.buildId || 'Port')}</span>`;
  const installedPanel = `
    <section class="card mods-panel mods-panel-redesign" data-mods-panel="installed" ${tab !== 'installed' ? 'hidden' : ''}>
      <div class="mods-panel-head">
        ${modPortIcon(selPort, 'lg')}
        <div class="grow">
          <div class="mods-panel-title"><h2 translate="no">${esc(sel.name)}</h2>${portBadge}${sel.nativeLoader ? '<span class="badge ok">Carga nativa .dll/.asi</span>' : ''}</div>
          <div class="save-path" title="${esc(sel.modsDir)}">${icon('folder')}<span>${esc(sel.modsDir)}</span></div>
        </div>
        <div class="mods-panel-actions">
          <button class="btn sm" data-action="mods-open-folder" data-id="${esc(sel.portId)}">${icon('folder')} Abrir carpeta</button>
          <button class="btn primary sm" data-action="mods-add-local" data-id="${esc(sel.portId)}" ${S.activeRun ? 'disabled' : ''} title="${S.activeRun ? 'Cierra el juego para añadir mods' : 'Añadir un ZIP o archivos .dll/.asi desde tu PC'}">${icon('plus')} Añadir mod</button>
        </div>
      </div>
      ${lockedBanner}${warnings}${otherInstall}
      <div class="mods-panel-body mods-installed-body">${renderModsInstalled(sel)}</div>
    </section>`;
  const libraryPanel = `
    <section class="card mods-panel mods-panel-redesign mods-lib-panel" data-mods-panel="library" data-mods-tab="library" ${tab !== 'library' ? 'hidden' : ''}>
      <div class="mods-panel-body">${renderModsLibrary(sel)}</div>
    </section>`;
  const securityPanel = renderModsSecurity(sel, idx, scan, tab === 'security');
  return `${head}
    ${tabs}
    ${modsBusyHtml()}
    ${portPicker}
    ${installedPanel}
    ${libraryPanel}
    ${securityPanel}
    <p class="mods-footnote">${icon('info')} <span>Los mods nuevos o desactivados se aplican al <strong>próximo lanzamiento</strong> del port. Si el juego no arranca tras instalar un mod, desactívalo desde aquí y vuelve a intentarlo. La biblioteca comunitaria y los análisis antivirus reducen riesgos, pero ningún filtro es infalible: instala solo mods de fuentes de confianza.</span></p>`;
}

function renderModDetailModal() {
  const d = UI.mods.detail;
  if (!d) return;
  const port = UI.mods.data && UI.mods.data.ports.find((p) => p.portId === UI.mods.portId);
  const portName = port ? port.name : 'el port';
  const closeBtn = `<button type="button" class="icon-btn" data-modal-action="close" title="Cerrar (Esc)" aria-label="Cerrar (Esc)">${icon('x')}</button>`;
  if (d.loading) {
    openModal(`<div class="modal wide" role="dialog" aria-modal="true">
      <div class="modal-head"><div class="mono-badge sm" style="--c1:#22d3ee;--c2:#3b82f6">…</div><div class="grow"><h3>Cargando mod…</h3></div>${closeBtn}</div>
      <div class="modal-body"><div class="empty-soft">${icon('refresh')}<div><strong>Buscando en la biblioteca comunitaria…</strong></div></div></div>
    </div>`, { type: 'mod-detail' });
    return;
  }
  if (d.error || !d.data) {
    openModal(`<div class="modal" role="dialog" aria-modal="true">
      <div class="modal-head"><div class="mono-badge sm" style="--c1:#fb7185;--c2:#f97316">!</div><div class="grow"><h3>No se pudo abrir el mod</h3></div>${closeBtn}</div>
      <div class="modal-body"><p class="confirm-msg">${esc(d.error || 'Error desconocido.')}</p></div>
      <div class="modal-foot"><button class="btn ghost" data-modal-action="close">Cerrar</button></div>
    </div>`, { type: 'mod-detail' });
    return;
  }
  const m = d.data;
  const tr = (uiLang() === 'es' && d.translated) || {};
  const lead = tr.summary || m.summary || '';
  const desc = tr.description || m.description || '';
  const how = tr.howToUse || m.howToUse || '';
  const changes = tr.changelog || m.changelog || '';
  const catLabels = (m.categories || []).map((c) => MOD_CATEGORY_LABELS[c] || c);
  const translatingBadge = d.translating && uiLang() === 'es' ? '<span class="badge info">Traduciendo al español…</span>' : '';
  const blocked = !m.installable ? `<div class="mod-detail-callout warn">${icon('alert')} <span>${m.blockedReason ? `<span translate="no">${esc(m.blockedReason)}</span>` : esc(t('No disponible para este port.'))}</span></div>` : '';
  const fitNote = modFitWarning(m.fit);
  const reqHtml = (m.requires || []).length ? `<div class="mod-detail-sec"><h4>${icon('box')} Qué necesita</h4><div class="mod-detail-reqs">${m.requires.map((r) => {
    const status = !r.found ? '<span class="badge err">No está en la biblioteca</span>'
      : !r.ok ? '<span class="badge err">No disponible</span>'
      : r.installed ? `<span class="badge ok">${icon('check')} Ya instalado${r.enabled === false ? ' (desactivado)' : ''}</span>`
      : '<span class="badge info">Se instalará como dependencia</span>';
    return `<div class="mod-detail-req"><strong translate="no">${esc(r.name)}</strong>${r.min ? `<span class="mod-detail-req-min">v${esc(r.min)} o superior</span>` : ''}${status}</div>`;
  }).join('')}</div></div>` : '';
  const detectedInstalled = Boolean(m.installed && m.installed.detected);
  const installedText = m.installed ? `${detectedInstalled ? 'Detectado' : 'Instalado'}${m.installed.version ? ` v${m.installed.version}` : ''}${m.installed.enabled === false ? ' (desactivado)' : ''}` : '';
  const upToDate = Boolean(m.installed && !m.updateAvailable);
  const canInstall = Boolean(m.installable) && !S.activeRun && !upToDate && !detectedInstalled;
  const installLabel = detectedInstalled ? 'Detectado en el port' : m.updateAvailable ? `Actualizar a v${m.version}` : (upToDate ? 'Ya instalado' : `Instalar en ${portName}`);
  const installHint = S.activeRun ? 'Cierra el juego para instalar mods.' : (m.installable ? '' : (m.blockedReason || 'No disponible.'));
  const securityRows = [m.security.catalog, m.security.hash, m.security.defender, m.security.noExecutables].filter(Boolean);
  const homepage = m.homepage || '';
  const body = `
    <div class="mod-detail-top">
      ${modFitBadge(m.fit)}
      ${m.version ? `<span class="badge">v${esc(m.version)}</span>` : ''}
      ${catLabels.map((c) => `<span class="badge info">${esc(c)}</span>`).join('')}
      <span class="badge">${m.kind === 'framework' ? 'Framework' : 'Mod'}</span>
      ${installedText ? `<span class="badge ok">${icon('check')} ${esc(installedText)}</span>` : ''}
      ${translatingBadge}
    </div>
    ${lead ? `<p class="mod-detail-lead" translate="no">${esc(lead)}</p>` : ''}
    ${blocked}
    ${detectedInstalled ? `<div class="mod-detail-callout">${icon('info')} <span>Este mod ya está instalado en <strong>${esc(portName)}</strong> fuera de Paddock. Pulsa <strong>Adoptar</strong> para gestionarlo desde aquí (actualizar, desactivar o desinstalar) sin mover archivos.</span></div>` : ''}
    ${fitNote ? `<div class="mod-detail-callout">${icon('info')} <span>${esc(fitNote)}</span></div>` : ''}
    ${desc && desc !== lead ? `<div class="mod-detail-sec"><h4>${icon('file')} Descripción</h4><div class="mod-detail-text" translate="no">${esc(desc)}</div></div>` : ''}
    ${how ? `<div class="mod-detail-sec"><h4>${icon('play')} Cómo se usa</h4><div class="mod-detail-text" translate="no">${esc(how)}</div></div>` : ''}
    ${changes ? `<div class="mod-detail-sec"><h4>${icon('sparkles')} Novedades de esta versión</h4><div class="mod-detail-text mod-detail-changelog" translate="no">${esc(changes)}</div></div>` : ''}
    ${reqHtml}
    <div class="mod-detail-sec mod-detail-sec-box">
      <h4>${icon('shield')} Seguridad y procedencia</h4>
      <div class="mod-detail-security">
        ${securityRows.map((row) => `<div>${icon('check')} <span>${esc(row)}</span></div>`).join('')}
        ${m.versionInfo && m.versionInfo.sha256 ? `<div class="mod-detail-hash">${icon('data')} <span>SHA-256: <code title="${esc(m.versionInfo.sha256)}">${esc(String(m.versionInfo.sha256).slice(0, 24))}…</code> · ${fmtBytes(Number(m.versionInfo.size) || 0)}</span></div>` : ''}
        ${m.author ? `<div>${icon('star')} <span>Autor: <strong translate="no">${esc(m.author)}</strong>${m.license ? ` · Licencia: ${esc(m.license)}` : ''}</span></div>` : ''}
      </div>
    </div>`;
  openModal(`<div class="modal wide mod-detail-modal" role="dialog" aria-modal="true">
    <div class="modal-head">
      <div class="mono-badge sm" style="--c1:#a855f7;--c2:#ec4899">${esc((m.name || '?').slice(0, 1).toUpperCase())}</div>
      <div class="grow"><h3 translate="no">${esc(m.name)}</h3><p>por ${esc(m.author || t('Anónimo'))} · ${m.kind === 'framework' ? 'Framework' : 'Mod comunitario'}</p></div>
      ${closeBtn}
    </div>
    <div class="modal-body">${body}</div>
    <div class="modal-foot">
      ${homepage && /^https:\/\//i.test(homepage) ? `<button class="btn ghost sm" data-modal-action="mod-open-home" data-url="${esc(homepage)}">${icon('external')} Ver en GitHub</button>` : ''}
      <span style="flex:1"></span>
      <button type="button" class="btn ghost" data-modal-action="close">Cerrar</button>
      ${detectedInstalled
        ? `<button type="button" class="btn primary" data-modal-action="mod-adopt" data-id="${esc(m.id)}" ${S.activeRun ? 'disabled' : ''} title="${S.activeRun ? 'Cierra el juego para adoptar mods' : 'Pasar este mod a la gestión de Paddock'}">${icon('check')} Adoptar</button>`
        : `<button type="button" class="btn primary" data-modal-action="mod-install" data-id="${esc(m.id)}" ${canInstall ? '' : 'disabled'} title="${esc(installHint)}">${icon('download')} ${esc(installLabel)}</button>`}
    </div>
  </div>`, { type: 'mod-detail' });
}

async function openModDetail(portId, id) {
  UI.mods.detail = { id, loading: true, data: null, error: null, translated: null, translating: false };
  renderModDetailModal();
  try {
    const res = await api('mods:detail', { portId, id });
    const cur = UI.mods.detail;
    if (!cur || cur.id !== id || UI.mods.detail !== cur || !UI.modal || UI.modal.type !== 'mod-detail') return;
    cur.data = res.mod;
    cur.loading = false;
    const texts = {
      summary: res.mod.summary || '', description: res.mod.description || '',
      howToUse: res.mod.howToUse || '', changelog: res.mod.changelog || '',
    };
    cur.translating = uiLang() === 'es' && Boolean(texts.summary || texts.description || texts.howToUse || texts.changelog);
    renderModDetailModal();
    if (cur.translating) {
      try {
        const tr = await api('mods:translate', { texts });
        if (UI.mods.detail === cur && cur.id === id && UI.modal && UI.modal.type === 'mod-detail') {
          cur.translated = (tr && tr.texts) || {};
          cur.translating = false;
          renderModDetailModal();
        }
      } catch {
        if (UI.mods.detail === cur && cur.id === id && UI.modal && UI.modal.type === 'mod-detail') {
          cur.translating = false;
          renderModDetailModal();
        }
      }
    }
  } catch (err) {
    const cur = UI.mods.detail;
    if (!cur || cur.id !== id || UI.mods.detail !== cur || !UI.modal || UI.modal.type !== 'mod-detail') return;
    cur.loading = false;
    cur.error = err && err.message ? err.message : 'No se pudo cargar el mod.';
    renderModDetailModal();
  }
}

function openModInstallConfirm(portId, id) {
  const st = UI.mods;
  const port = st.data && st.data.ports.find((p) => p.portId === portId);
  const mod = modModFromLibrary(id);
  if (!port || !mod) {
    toast('No se encontró el mod en la biblioteca. Actualiza la biblioteca e inténtalo de nuevo.', 'err', 4800);
    return;
  }
  if (!mod.installable) {
    toast(mod.blockedReason || 'Este mod no se puede instalar en este port.', 'err', 5200);
    return;
  }
  if (S.activeRun) {
    toast('Cierra el juego antes de instalar mods.', 'err', 4200);
    return;
  }
  const deps = (mod.requires || []);
  const depsHtml = deps.length
    ? `<p><strong>Qué se instalará además:</strong></p><ul class="mod-confirm-list">${deps.map((r) => `<li>${esc(r.name)} ${r.installed ? '<span class="badge ok">ya instalado</span>' : '<span class="badge info">se instalará como dependencia</span>'}</li>`).join('')}</ul>`
    : '';
  const fitNote = modFitWarning(mod.fit);
  const fitHtml = fitNote ? `<p class="mod-detail-callout">${icon('info')} <span>${esc(fitNote)}</span></p>` : '';
  const up = mod.updateAvailable;
  openConfirm({
    title: up ? `¿Actualizar ${mod.name}?` : `¿Instalar ${mod.name} en ${port.name}?`,
    message: `
      <p>Se ${up ? `actualizará a la versión <strong>v${esc(mod.version)}</strong>` : `instalará <strong>${esc(mod.name)}${mod.version ? ` v${esc(mod.version)}` : ''}</strong>`} en <strong>${esc(port.name)}</strong>${mod.size ? ` (${fmtBytes(mod.size)})` : ''}.</p>
      ${fitHtml}
      ${depsHtml}
      <p class="mod-confirm-sec">${icon('shield')} <span>Antes de tocar el port se verifican <strong>SHA-256 y tamaño</strong>, se revisan los archivos y se analiza con <strong>Windows Defender</strong>. Nunca se ejecuta nada descargado.</span></p>`,
    confirmLabel: up ? 'Actualizar ahora' : 'Instalar mod',
    onConfirm: async () => { await installCommunityFromUi(portId, id); },
  });
}

async function installCommunityFromUi(portId, id) {
  const st = UI.mods;
  if (st.busy) return;
  const port = st.data && st.data.ports.find((p) => p.portId === portId);
  const mod = modModFromLibrary(id);
  st.busy = { kind: 'install', id, portId, title: `Instalando ${mod ? mod.name : 'mod'}`, message: 'Preparando la descarga…', percent: null };
  UI.keepScroll = true;
  render();
  try {
    const res = await api('mods:install', { portId, id });
    const names = (res.installed || []).map((x) => `${x.name}${x.version ? ` v${x.version}` : ''}${x.dependency ? ' (dependencia)' : ''}`).join(', ');
    const warn = res.warnings && res.warnings.length ? ` ${res.warnings[0]}` : '';
    toast(`Instalado en ${port ? port.name : 'el port'}: ${names || 'mod'}.${warn}`, 'ok', 6400);
  } catch (err) {
    toast(err && err.message ? err.message : 'No se pudo instalar el mod.', 'err', 6800);
  } finally {
    st.busy = null;
    await reloadModsAfterChange(portId);
  }
}

async function addLocalModFromUi(portId) {
  const st = UI.mods;
  if (st.busy || S.activeRun) return;
  let picked;
  try {
    picked = await api('mods:pickLocal');
  } catch (err) {
    toast(err.message || 'No se pudo abrir el selector de archivos.', 'err', 4800);
    return;
  }
  if (!picked || picked.canceled || !picked.files || !picked.files.length) return;
  const port = st.data && st.data.ports.find((p) => p.portId === portId);
  const sel = st.data && st.data.selected;
  const names = picked.files.map((f) => String(f).split(/[\\/]/).pop()).join(', ');
  const nativeNote = sel && sel.nativeLoader
    ? `En ${port ? port.name : 'este port'}, los .dll/.asi nativos se cargan desde su carpeta de mods. Si el ZIP trae plugins de VISE, mejor instálalo desde la Biblioteca comunitaria.`
    : 'Los archivos se copiarán a la carpeta de mods del port.';
  openConfirm({
    title: `¿Añadir mod local a ${port ? port.name : 'el port'}?`,
    message: `<p>Archivos elegidos: <strong>${esc(names)}</strong>.</p>
      <p>${esc(nativeNote)}</p>
      <p class="mod-confirm-sec">${icon('shield')} <span>Se aplicará el filtro de seguridad: sin <strong>.exe/.bat/.cmd/.ps1/.js</strong> ni scripts peligrosos, cabecera PE válida en .dll/.asi y análisis con <strong>Windows Defender</strong>.</span></p>`,
    confirmLabel: 'Analizar e instalar',
    onConfirm: async () => { await installLocalFromUi(portId, picked.files, false); },
  });
}

async function installLocalFromUi(portId, files, allowUnscanned) {
  const st = UI.mods;
  if (st.busy) return;
  const port = st.data && st.data.ports.find((p) => p.portId === portId);
  st.busy = { kind: 'local', id: 'local', portId, title: 'Analizando e instalando mod local', message: 'Preparando archivos…', percent: null };
  UI.keepScroll = true;
  render();
  let needsConfirm = null;
  try {
    const res = await api('mods:installLocal', { portId, files, allowUnscanned: Boolean(allowUnscanned) });
    if (res && res.needsConfirm && res.reason === 'defender-unavailable') {
      needsConfirm = res;
    } else {
      const first = res && res.installed && res.installed[0];
      const warn = res && res.warnings && res.warnings.length ? ` ${res.warnings[0]}` : '';
      toast(`Mod local "${first ? first.name : ''}" instalado en ${port ? port.name : 'el port'}${first ? ` (${first.files} archivo${first.files === 1 ? '' : 's'})` : ''}. Se aplicará al próximo lanzamiento.${warn}`, 'ok', 6000);
    }
  } catch (err) {
    toast(err && err.message ? err.message : 'No se pudo instalar el mod local.', 'err', 6800);
  } finally {
    st.busy = null;
    await loadModsState(true, portId);
  }
  if (needsConfirm) {
    openConfirm({
      title: 'Windows Defender no está disponible',
      message: `<p>No se pudo analizar el mod con Windows Defender (${esc(needsConfirm.message || t('no disponible'))}). El filtro estático sí se ha aplicado, pero sin antivirus no se puede garantizar al 100% que el archivo esté limpio.</p>
        <p>¿Quieres instalarlo de todas formas bajo tu responsabilidad?</p>`,
      confirmLabel: 'Instalar de todas formas',
      danger: true,
      onConfirm: async () => { await installLocalFromUi(portId, files, true); },
    });
  }
}

async function toggleModFromUi(key, enabled) {
  const st = UI.mods;
  if (st.busy) return;
  if (S.activeRun) { toast('Cierra el juego antes de activar o desactivar mods.', 'err', 4200); return; }
  try {
    const res = await api('mods:setEnabled', { portId: st.portId, key, enabled });
    toast(res.message || (enabled ? 'Mod activado.' : 'Mod desactivado.'), 'ok', 3800);
  } catch (err) {
    toast(err.message || 'No se pudo cambiar el estado del mod.', 'err', 5600);
  }
  await reloadModsAfterChange(st.portId);
}

async function toggleExternalFromUi(key, enabled) {
  const st = UI.mods;
  if (st.busy) return;
  if (S.activeRun) { toast('Cierra el juego antes de activar o desactivar mods.', 'err', 4200); return; }
  try {
    const res = await api('mods:toggleExternal', { portId: st.portId, key, enabled });
    toast(res && res.changed ? `${res.name || 'Mod'} ${enabled ? 'activado' : 'desactivado (archivos renombrados a .off)'}.` : 'No había cambios que aplicar.', 'ok', 3600);
  } catch (err) {
    toast(err.message || 'No se pudo cambiar el estado del mod.', 'err', 5400);
  }
  await reloadModsAfterChange(st.portId);
}

async function adoptLibraryModFromUi(id) {
  const st = UI.mods;
  if (st.busy) return;
  if (S.activeRun) { toast('Cierra el juego antes de adoptar mods.', 'err', 4200); return; }
  st.busy = { kind: 'adopt', id, portId: st.portId, title: 'Adoptando mod detectado', message: 'Registrando archivos…', percent: null };
  UI.keepScroll = true;
  render();
  try {
    const res = await api('mods:adopt', { portId: st.portId, id });
    toast(`"${res.name}"${res.version ? ` v${res.version}` : ''} adoptado: ya puedes actualizarlo, desactivarlo o desinstalarlo desde Paddock.`, 'ok', 5600);
  } catch (err) {
    toast(err.message || 'No se pudo adoptar el mod.', 'err', 5800);
  } finally {
    st.busy = null;
    await reloadModsAfterChange(st.portId);
  }
}

function confirmUninstallMod(key) {
  const st = UI.mods;
  const portId = st.portId;
  const rec = modInstalledFromState().find((x) => x.key === key);
  if (!rec) return;
  if (S.activeRun) { toast('Cierra el juego antes de desinstalar mods.', 'err', 4200); return; }
  openConfirm({
    title: `¿Desinstalar ${rec.name}?`,
    message: `<p>Se borrarán <strong>${rec.files} archivo${rec.files === 1 ? '' : 's'}</strong> (${fmtBytes(rec.bytes)}) de <strong>${rec.source === 'community' ? 'la carpeta del port' : 'la carpeta de mods'}</strong>.${rec.requires && rec.requires.length ? ' Los mods que dependan de él deben desinstalarse o desactivarse antes.' : ''}</p><p>Si más adelante lo quieres de vuelta, tendrás que instalarlo otra vez.</p>`,
    confirmLabel: 'Desinstalar',
    danger: true,
    onConfirm: async () => {
      try {
        const res = await api('mods:uninstall', { portId, key });
        toast(`Mod "${res.name || rec.name}" desinstalado.`, 'ok', 4200);
      } catch (err) {
        toast(err.message || 'No se pudo desinstalar el mod.', 'err', 6000);
      }
      await reloadModsAfterChange(portId);
    },
  });
}

const EDITOR_SECTION_HELP = {
  general: {
    icon: 'edit',
    title: 'Identidad y notas',
    desc: 'Define cómo aparece el port en Paddock: nombre, textos, enlace al proyecto y notas de uso. Los campos marcados como opcionales puedes dejarlos vacíos.',
  },
  launch: {
    icon: 'play',
    title: 'Lanzamiento',
    desc: 'Indica dónde estarán la carpeta y el ejecutable, la plantilla de argumentos y cómo recibe el perfil Series S / Series X. La orden final aparece a la derecha en tiempo real.',
  },
  options: {
    icon: 'settings',
    title: 'Opciones del port',
    desc: 'Los presets recomendados rellenan varias variables a la vez. Más abajo puedes afinar cada ajuste; pasa el cursor por uno para ver qué hace y qué variable usa.',
  },
  env: {
    icon: 'terminal',
    title: 'Variables de entorno',
    desc: 'Estas variables se pasan solo a este port al lanzarlo, además de las del sistema. Admiten marcadores como {portDir} o {gameExe} y variables de Windows como %APPDATA%.',
  },
  controls: {
    icon: 'keyboard',
    title: 'Controles',
    desc: 'Las teclas se leen y guardan en bindings.ini. Pulsa una tecla o botón del ratón para asignarlo; las acciones que admiten varias teclas se muestran separadas por comas.',
  },
  advanced: {
    icon: 'shield',
    title: 'Avanzado',
    desc: 'Ajustes poco frecuentes de ejecución, datos de solo lectura del port y acciones sobre esta configuración.',
  },
};

function renderEditorInspectorHelp(tabId) {
  const help = EDITOR_SECTION_HELP[tabId] || EDITOR_SECTION_HELP.general;
  return `<span class="ed-insp-help-ico">${icon(help.icon)}</span><div class="ed-insp-help-text"><strong>${esc(help.title)}</strong><p>${esc(help.desc)}</p></div>`;
}

function setEditorInspectorHelp(title, desc, meta = '', iconName = 'info') {
  const box = document.getElementById('ed-insp-help-body');
  if (!box) return;
  const key = `custom:${iconName}:${title}:${desc}:${meta}`;
  if (box.dataset.helpKey === key) return;
  box.dataset.helpKey = key;
  box.innerHTML = `<span class="ed-insp-help-ico">${icon(iconName)}</span><div class="ed-insp-help-text"><strong>${esc(title)}</strong><p>${esc(desc)}</p>${meta ? `<span class="ed-insp-help-meta">${esc(meta)}</span>` : ''}</div>`;
}

function resetEditorInspectorHelp() {
  const ed = UI.editor;
  const box = document.getElementById('ed-insp-help-body');
  if (!ed || !box) return;
  const key = `default:${ed.activeTab}`;
  if (box.dataset.helpKey === key) return;
  box.dataset.helpKey = key;
  box.innerHTML = renderEditorInspectorHelp(ed.activeTab);
}

function updateEditorInspectorHelpFrom(el) {
  if (!el) return;
  const title = el.dataset.edHelpTitle || '';
  if (!title) {
    resetEditorInspectorHelp();
    return;
  }
  setEditorInspectorHelp(title, el.dataset.edHelpDesc || '', el.dataset.edHelpMeta || '', el.dataset.edHelpIcon || 'info');
}

function renderEditorStats() {
  const ed = UI.editor;
  if (!ed) return '';
  const envCount = Object.keys(ed.env).length;
  const changed = ed.options.filter((o) => optionModified(o, ed.env)).length;
  return `<div class="ed-insp-head"><span class="ed-insp-ico">${icon('gauge')}</span><div><strong>Resumen del port</strong><span>Datos de esta configuración</span></div></div>
    <dl class="ed-insp-stat-grid">
      <div><dt>Opciones</dt><dd>${ed.options.length}</dd></div>
      <div class="${changed ? 'is-warn' : ''}"><dt>Modificadas</dt><dd>${changed}</dd></div>
      <div><dt>Variables</dt><dd>${envCount}</dd></div>
      <div><dt>Presets</dt><dd>${ed.presets.length}</dd></div>
    </dl>`;
}

function updateEditorStatsDom() {
  const el = document.getElementById('ed-insp-stats');
  if (el && UI.editor) el.innerHTML = renderEditorStats();
}

function updateEditorDirtyIndicator() {
  const el = document.getElementById('ed-dirty-state');
  const ed = UI.editor;
  if (!el || !ed) return;
  const dirty = editorDirty();
  el.classList.toggle('is-dirty', dirty);
  el.innerHTML = dirty
    ? `${icon('edit')}<span>Cambios sin guardar</span>`
    : `${icon('check')}<span>Sin cambios</span>`;
}

function edSectionHead(iconName, title, desc, extra = '') {
  return `<div class="ed-section-head">
    <span class="ed-section-ico">${icon(iconName)}</span>
    <div class="ed-section-headtext">
      <h4>${esc(title)}${extra}</h4>
      ${desc ? `<p>${esc(desc)}</p>` : ''}
    </div>
  </div>`;
}

function editorStateFromPort(port) {
  return {
    portId: port ? port.id : null,
    isNew: !port,
    source: port ? port.source : 'custom',
    activeTab: 'general',
    form: {
      name: port ? port.name : '',
      tagline: port ? (port.tagline || '') : '',
      description: port ? (port.description || '') : '',
      folder: port ? (port.folder || '') : '',
      exe: port ? (port.exe || '') : '',
      args: port ? (port.args || '') : 'run "{gameExe}" --execute --console {console}',
      consoleMode: port ? (port.consoleMode || 'arg') : 'arg',
      consoleEnv: port ? (port.consoleEnv || '') : '',
      presetArgs: port ? (port.presetArgs || '') : '',
      presetApplied: port ? (port.presetApplied || '') : '',
      repo: port ? (port.repo || '') : '',
      notes: port ? (port.notes || '') : '',
      workDir: port ? (port.workDir || '') : '',
      saveDir: port ? (port.saveDir || '') : '',
      monogram: port ? (port.monogram || '') : '',
    },
    env: { ...(port && port.env ? port.env : {}) },
    options: [],
    optionsNote: '',
    presets: port ? (port.presets || []) : [],
    envSuggestions: [],
    optQuery: '',
    optOnlyModified: false,
    original: port || null,
  };
}

function keybindsStateFromMeta(meta) {
  if (!meta || !meta.supported) return { supported: false };
  const defaults = keybindCloneKeys(meta.defaults || {});
  const installed = Boolean(meta.installed);
  const hasBindings = installed && meta.bindings && typeof meta.bindings === 'object';
  const keys = hasBindings ? keybindCloneKeys(meta.bindings.keys) : defaults;
  const error = meta.error || null;
  return {
    supported: true,
    installed,
    path: meta.path || '',
    exists: Boolean(meta.exists),
    digest: meta.digest == null ? null : meta.digest,
    error,
    warnings: Array.isArray(meta.warnings) ? meta.warnings : [],
    defaults,
    keys,
    originalKeys: installed && !error && hasBindings ? keybindCloneKeys(keys) : null,
    enabled: hasBindings ? meta.bindings.enabled !== false : true,
    truekeys: Boolean(meta.truekeys),
    capture: null,
  };
}

async function openPortEditor(portId) {
  const port = portId ? portById(portId) : null;
  if (portId && !port) {
    toast('Ese port no está en tu lista.', 'err');
    return;
  }
  // Las opciones del catálogo (pesadas) se piden bajo demanda al abrir el editor.
  let meta = { options: [], optionsNote: '', envSuggestions: [], keybinds: { supported: false } };
  if (port) {
    try {
      meta = await api('ports:editorMeta', { id: port.id });
    } catch (err) {
      toast(err.message || 'No se pudieron cargar las opciones del port.', 'err', 4200);
    }
  }
  UI.editor = editorStateFromPort(port);
  UI.editor.options = meta.options || [];
  UI.editor.optionsNote = meta.optionsNote || '';
  UI.editor.envSuggestions = meta.envSuggestions || [];
  UI.editor.keybinds = keybindsStateFromMeta(meta.keybinds);
  UI.editor.initialPayload = JSON.stringify(editorPayload());
  UI.editorPreview = null;
  UI.editorPreviewSeq += 1;
  renderEditorModal();
  scheduleEditorPreview(40);
  setTimeout(() => {
    const target = document.querySelector('#ed-body input:not([type="hidden"]), #ed-body select, #ed-body textarea');
    if (target) target.focus();
  }, 90);
}

function editorPayload() {
  const ed = UI.editor;
  const f = ed.form;
  const payload = {
    name: f.name.trim(),
    tagline: f.tagline.trim(),
    description: f.description.trim(),
    folder: f.folder.trim(),
    exe: f.exe.trim(),
    args: f.args,
    consoleMode: f.consoleMode,
    consoleEnv: f.consoleEnv.trim(),
    env: { ...ed.env },
    presetArgs: f.presetArgs,
    presetApplied: f.presetApplied,
    repo: f.repo.trim(),
    notes: f.notes,
    workDir: f.workDir.trim(),
    saveDir: f.saveDir.trim(),
    monogram: (f.monogram || '').trim(),
  };
  if (ed.portId) payload.id = ed.portId;
  else payload.source = 'custom';
  const kb = ed.keybinds;
  const needsRepair = Boolean(kb && kb.supported && kb.installed && !kb.error && kb.warnings && kb.warnings.length);
  if (needsRepair || keybindDirty()) {
    payload.keybinds = {
      keys: keybindCloneKeys(kb.keys),
      expectedDigest: kb.digest == null ? null : kb.digest,
      expectedPath: kb.path || '',
    };
  }
  return payload;
}

function renderEditorModal() {
  const ed = UI.editor;
  if (!ed) return;
  const port = ed.portId ? portById(ed.portId) : null;
  const rank = port ? rankFor(port.id) : null;
  const title = ed.isNew ? 'Añadir un port' : (port ? port.name : 'Configuración');
  const overline = ed.isNew ? 'Nuevo port personalizado' : 'Configuración del port';
  const sub = ed.isNew
    ? 'Rellena cómo se llama, cómo se lanza y, si quieres, sus opciones. Todo se puede cambiar después.'
    : 'Ajusta todo lo que ofrece este port: lanzamiento, opciones propias, variables de entorno y más.';
  const envCount = Object.keys(ed.env).length;
  const modifiedCount = ed.options.filter((o) => optionModified(o, ed.env)).length;
  const tabsList = editorTabsFor(ed);
  const active = tabsList.find((t) => t.id === ed.activeTab) || tabsList[0];
  const activeIndex = Math.max(0, tabsList.findIndex((t) => t.id === active.id));
  const pad = (n) => String(n).padStart(2, '0');
  const nav = tabsList.map((t) => {
    const isActive = ed.activeTab === t.id;
    const count = t.id === 'env' ? envCount : (t.id === 'options' ? ed.options.length : 0);
    return `
      <button type="button" class="ed-tab ed-nav-item ${isActive ? 'active' : ''}" data-ed-action="tab" data-tab="${t.id}" role="tab" aria-selected="${isActive}" aria-controls="ed-body" title="${esc(t.hint)}">
        <span class="ed-nav-ico">${icon(t.icon)}</span>
        <span class="ed-nav-text"><strong>${esc(t.label)}</strong></span>
        ${t.id === 'env'
    ? `<span class="ed-nav-count" data-ed-env-count ${count ? '' : 'hidden'}>${count || 0}</span>`
    : (t.id === 'options' && count ? `<span class="ed-nav-count" data-ed-opt-count ${modifiedCount ? 'hidden' : ''}>${count}</span>` : '')}
        ${t.id === 'options' ? `<span class="ed-nav-mod" data-ed-opt-mod ${modifiedCount ? '' : 'hidden'}>${modifiedCount || ''}</span>` : ''}
      </button>`;
  }).join('');
  const headerIcon = port ? portIconHtml(port, 'sm') : `<div class="mono-badge sm" style="--c1:var(--a1);--c2:var(--a2)">+</div>`;
  const headerPills = ed.isNew
    ? `<span class="ed-head-pill info">${icon('plus')} Nuevo</span>`
    : `${port && port.installed
      ? `<span class="ed-head-pill ok">${icon('check')} Instalado</span>`
      : `<span class="ed-head-pill warn">${icon('alert')} No instalado</span>`}
       ${rank ? `<span class="ed-head-pill rank" title="Posición en el ranking de Mi PC">${icon('trophy')} Nº ${rank.rank} · ${rank.score}/100</span>` : ''}`;
  openModal(`
    <div class="modal editor-modal ed-v2" role="dialog" aria-modal="true">
      <header class="ed-head">
        <div class="ed-head-main">
          ${headerIcon}
          <div class="ed-head-text">
            <div class="ed-overline">${esc(overline)}</div>
            <h3${ed.isNew ? '' : ' translate="no"'}>${esc(title)}</h3>
            <p>${esc(sub)}</p>
          </div>
        </div>
        <div class="ed-head-side">
          <div class="ed-head-pills">${headerPills}</div>
          <button type="button" class="ed-close" data-modal-action="close" title="Cerrar (Esc)" aria-label="Cerrar">${icon('x')}</button>
        </div>
      </header>
      <nav class="ed-nav" role="tablist" aria-label="Secciones de la configuración">
        ${nav}
      </nav>
      <div class="ed-shell">
        <main class="ed-content">
          <div class="ed-pane-head">
            <span class="ed-pane-ico" id="ed-pane-ico">${icon(active.icon)}</span>
            <div class="ed-pane-title">
              <span class="ed-pane-step" id="ed-pane-step">${pad(activeIndex + 1)} / ${pad(tabsList.length)}</span>
              <h4 id="ed-pane-title">${esc(active.label)}</h4>
              <p id="ed-pane-desc">${esc(active.hint)}</p>
            </div>
          </div>
          <div class="ed-body" id="ed-body">${renderEditorTab()}</div>
        </main>
        <aside class="ed-inspector" aria-label="Resumen y vista previa">
          <section class="ed-insp-panel ed-insp-preview">
            <div class="ed-insp-head">
              <span class="ed-insp-ico">${icon('terminal')}</span>
              <div><strong>Vista previa en vivo</strong><span>Orden exacta que se ejecutará</span></div>
            </div>
            <div class="ed-pv-state" id="ed-pv-state"></div>
            <div class="preview-cmd ed-pv-cmd" id="ed-pv-cmd">Calculando…</div>
            <div class="preview-errors" id="ed-pv-errors" hidden></div>
            <button type="button" class="btn sm ed-pv-copy" data-action="copy-preview">${icon('copy')} Copiar orden</button>
          </section>
          <section class="ed-insp-panel ed-insp-help" id="ed-insp-help">
            <div class="ed-insp-help-body" id="ed-insp-help-body">${renderEditorInspectorHelp(active.id)}</div>
          </section>
          <section class="ed-insp-panel ed-insp-stats-panel">
            <div id="ed-insp-stats">${renderEditorStats()}</div>
          </section>
          <div class="ed-insp-foot">${icon('info')}<span>Los cambios se aplican al guardar.</span></div>
        </aside>
      </div>
      <footer class="ed-foot">
        <div class="ed-foot-left">
          <span class="ed-dirty-state" id="ed-dirty-state"></span>
          ${!ed.isNew && ed.source === 'builtin' ? `<button type="button" class="btn ghost sm" data-ed-action="restore">${icon('refresh')} Restablecer valores del catálogo</button>` : ''}
        </div>
        <div class="ed-foot-buttons">
          <button type="button" class="btn ghost" data-modal-action="close">Cancelar</button>
          <button type="button" class="btn primary" id="ed-save" data-ed-action="save">${icon('check')} ${ed.isNew ? 'Añadir port' : 'Guardar cambios'}</button>
        </div>
      </footer>
    </div>`, { type: 'editor' });
  updateEditorDirtyIndicator();
}

function refreshEditorBody({ keepScroll = true } = {}) {
  const body = document.getElementById('ed-body');
  if (!body || !UI.editor) return;
  const scroll = keepScroll ? body.scrollTop : 0;
  body.innerHTML = renderEditorTab();
  body.scrollTop = scroll;
  document.querySelectorAll('.ed-nav-item').forEach((el) => {
    const active = el.dataset.tab === UI.editor.activeTab;
    el.classList.toggle('active', active);
    el.setAttribute('aria-selected', String(active));
  });
  const envCountEl = document.querySelector('[data-ed-env-count]');
  if (envCountEl) {
    const n = Object.keys(UI.editor.env).length;
    envCountEl.textContent = String(n);
    envCountEl.hidden = n === 0;
  }
  const modCountEl = document.querySelector('[data-ed-opt-mod]');
  const changedOpts = UI.editor.options.filter((o) => optionModified(o, UI.editor.env)).length;
  if (modCountEl) {
    modCountEl.textContent = String(changedOpts);
    modCountEl.hidden = changedOpts === 0;
  }
  const optCountEl = document.querySelector('[data-ed-opt-count]');
  if (optCountEl) optCountEl.hidden = changedOpts > 0 || !UI.editor.options.length;
  const tab = editorTabsFor(UI.editor).find((t) => t.id === UI.editor.activeTab)
    || editorTabsFor(UI.editor)[0];
  const paneTitle = document.getElementById('ed-pane-title');
  if (paneTitle) paneTitle.textContent = tab.label;
  const paneDesc = document.getElementById('ed-pane-desc');
  if (paneDesc) paneDesc.textContent = tab.hint;
  const paneIco = document.getElementById('ed-pane-ico');
  if (paneIco) paneIco.innerHTML = icon(tab.icon);
  const tabs = editorTabsFor(UI.editor);
  const activeIdx = Math.max(0, tabs.findIndex((t) => t.id === tab.id));
  const stepEl = document.getElementById('ed-pane-step');
  if (stepEl) {
    const pad = (n) => String(n).padStart(2, '0');
    stepEl.textContent = `${pad(activeIdx + 1)} / ${pad(tabs.length)}`;
  }
  resetEditorInspectorHelp();
  updateEditorStatsDom();
  updateEditorDirtyIndicator();
  applyOptionsFilter();
}

function applyOptionsFilter() {
  const ed = UI.editor;
  if (!ed || ed.activeTab !== 'options') return;
  const q = String(ed.optQuery || '').trim().toLowerCase();
  const only = Boolean(ed.optOnlyModified);
  document.querySelectorAll('#ed-body .opt-group').forEach((group) => {
    if (group.dataset.group === 'presets') {
      let visibleCards = 0;
      group.querySelectorAll('.preset-card').forEach((card) => {
        const show = !q || String(card.dataset.search || '').includes(q);
        card.hidden = !show;
        if (show) visibleCards += 1;
      });
      group.hidden = only || visibleCards === 0;
      return;
    }
    let visible = 0;
    group.querySelectorAll('.opt-row').forEach((row) => {
      const show = (!q || String(row.dataset.search || '').includes(q)) && (!only || row.dataset.modified === '1');
      row.hidden = !show;
      if (show) visible += 1;
    });
    group.hidden = visible === 0;
  });
  const empty = document.getElementById('ed-opt-empty');
  if (empty) {
    const anyVisible = [...document.querySelectorAll('#ed-body .opt-group')].some((g) => !g.hidden);
    empty.hidden = anyVisible;
  }
}

function setEditorTab(tab) {
  if (!UI.editor) return;
  const valid = editorTabsFor(UI.editor).some((t) => t.id === tab);
  UI.editor.activeTab = valid ? tab : 'general';
  if (UI.editor.keybinds) UI.editor.keybinds.capture = null;
  refreshEditorBody({ keepScroll: false });
  const body = document.getElementById('ed-body');
  if (body) body.scrollTop = 0;
}

function renderEditorTab() {
  const ed = UI.editor;
  if (!ed) return '';
  switch (ed.activeTab) {
    case 'launch': return renderEditorLaunch();
    case 'options': return renderEditorOptions();
    case 'env': return renderEditorEnv();
    case 'controls': return renderEditorControls();
    case 'advanced': return renderEditorAdvanced();
    default: return renderEditorGeneral();
  }
}

/* --- Pestaña: General ------------------------------------------------------ */
function renderEditorGeneral() {
  const ed = UI.editor;
  const f = ed.form;
  const port = ed.portId ? portById(ed.portId) : null;
  const rank = port ? rankFor(port.id) : null;
  const statusHtml = port ? `
    <div class="ed-status ${port.installed ? 'ok' : 'warn'}">
      <div class="ed-status-ico">${icon(port.installed ? 'check' : 'alert')}</div>
      <div class="grow">
        <div class="ed-status-title">${port.installed ? 'Instalado y listo para usar' : 'Todavía no está instalado'}</div>
        <div class="ed-status-sub">${port.installed
    ? `Carpeta: <code>${esc(port.folder)}</code> · Ejecutable: <code>${esc(port.exePath || port.exe)}</code>`
    : (port.download ? 'Puedes descargarlo e instalarlo desde el Catálogo o desde su tarjeta en Inicio.' : (port.build ? 'Requiere compilarlo tú; cuando lo tengas, indica su carpeta y ejecutable en «Lanzamiento».' : 'Indica su carpeta y su ejecutable en la pestaña «Lanzamiento» para poder usarlo.'))}</div>
      </div>
      ${rank ? `<span class="badge best" title="Posición en el ranking de Mi PC">${icon('trophy')} Nº ${rank.rank} · ${rank.score}/100 en tu PC</span>` : ''}
    </div>` : `
    <div class="ed-status info">
      <div class="ed-status-ico">${icon('plus')}</div>
      <div class="grow"><div class="ed-status-title">Nuevo port personalizado</div><div class="ed-status-sub">Puede ser otro fork, una build propia o cualquier ejecutable que acepte la ruta del juego. Solo necesitas su nombre, su carpeta y su ejecutable.</div></div>
    </div>`;

  return `
    ${statusHtml}
    <section class="ed-section">
      ${edSectionHead('edit', 'Identidad', 'El nombre y los textos con los que aparecerá en el launcher.')}
      <div class="editor-grid">
        <div class="field ed-field" data-ed-help-title="Nombre del port" data-ed-help-desc="El nombre principal que verás en Inicio, Mis ports, el Catálogo y los avisos." data-ed-help-icon="edit">
          <label class="field-label" for="ed-name">Nombre del port</label>
          <input class="input" id="ed-name" data-ed-field="name" value="${esc(f.name)}" placeholder="p. ej. Mi port de GTA VI" maxlength="60">
        </div>
        <div class="field ed-field" data-ed-help-title="Descripción corta" data-ed-help-desc="Una frase breve que resume el port debajo del nombre, por ejemplo su enfoque o su ventaja principal." data-ed-help-icon="edit">
          <label class="field-label" for="ed-tagline">Descripción corta <span class="opt">opcional</span></label>
          <input class="input" id="ed-tagline" data-ed-field="tagline" value="${esc(f.tagline)}" placeholder="p. ej. Rápido y ligero" maxlength="90">
        </div>
        <div class="field ed-field span-2" data-ed-help-title="Descripción" data-ed-help-desc="Explica con tus palabras qué es este port y qué ofrece. Se muestra en su tarjeta y en Mis ports." data-ed-help-icon="file">
          <label class="field-label" for="ed-desc">Descripción <span class="opt">opcional</span></label>
          <textarea class="textarea" id="ed-desc" data-ed-field="description" rows="3" placeholder="Qué es y qué ofrece este port">${esc(f.description)}</textarea>
        </div>
      </div>
    </section>
    <section class="ed-section">
      ${edSectionHead('file', 'Ficha y notas', 'Enlace al proyecto y apuntes que quieras tener a mano sobre este port.')}
      <div class="editor-grid">
        <div class="field ed-field span-2" data-ed-help-title="Web o repositorio" data-ed-help-desc="Enlace al proyecto oficial, repositorio o página desde la que sigues este port. Paddock lo abrirá en tu navegador." data-ed-help-icon="external">
          <label class="field-label" for="ed-repo">Web o repositorio <span class="opt">opcional</span></label>
          <input class="input mono" id="ed-repo" data-ed-field="repo" value="${esc(f.repo)}" placeholder="https://github.com/usuario/proyecto" spellcheck="false">
        </div>
        <div class="field ed-field span-2" data-ed-help-title="Notas y consejos del port" data-ed-help-desc="Apuntes para ti: requisitos, primer arranque, consejos o incidencias conocidas. Se muestran como guía dentro de Paddock." data-ed-help-icon="file">
          <label class="field-label" for="ed-notes">Notas y consejos del port <span class="opt">se muestran como guía</span></label>
          <textarea class="textarea" id="ed-notes" data-ed-field="notes" rows="5" placeholder="Requisitos, primer arranque, consejos…">${esc(f.notes)}</textarea>
        </div>
      </div>
    </section>
    <div class="ed-next">
      ${icon('arrowRight')}
      <div class="grow"><strong>Siguiente paso:</strong> en <strong>Lanzamiento</strong> indicas la carpeta, el ejecutable, los argumentos y cómo se elige el perfil Series S/X. En <strong>Opciones del port</strong> ajustas lo que ofrece este port.</div>
      <button type="button" class="btn sm" data-ed-action="tab" data-tab="launch">Ir a Lanzamiento ${icon('arrowRight')}</button>
    </div>`;
}

/* --- Pestaña: Lanzamiento -------------------------------------------------- */
function renderEditorLaunch() {
  const ed = UI.editor;
  const f = ed.form;
  const modes = [
    { id: 'arg', icon: 'terminal', title: 'Argumento --console', desc: 'Paddock añade --console series-s o --console series-x. Si tu plantilla ya incluye {console}, se sustituye ahí; si no, se añade al final.' },
    { id: 'env', icon: 'data', title: 'Variable de entorno', desc: 'Paddock define una variable con el perfil elegido (por ejemplo XCL_DEVICE_TYPE=series-s o series-x). Ideal para ports que no usan --console.' },
    { id: 'none', icon: 'x', title: 'No usar', desc: 'El port no usa el selector Series S/X (por ejemplo, porque tiene su propia ventana y sus propios ajustes).' },
  ];
  const placeholders = S.placeholders || [];
  return `
    <section class="ed-section">
      ${edSectionHead('folder', 'Ejecutable y carpeta', 'Dónde está instalado el port y qué archivo se ejecuta al pulsar Jugar.')}
      <div class="ed-stack">
        <div class="field ed-field" data-ed-help-title="Carpeta del port" data-ed-help-desc="La carpeta donde están los archivos del port. Al elegirla con Examinar, Paddock intenta detectar el ejecutable automáticamente." data-ed-help-icon="folder">
          <label class="field-label" for="ed-folder">Carpeta del port <span class="opt">donde está instalado</span></label>
          <div class="field-row ed-control-row">
            <input class="input mono" id="ed-folder" data-ed-field="folder" value="${esc(f.folder)}" placeholder="C:\\VODKA  ·  D:\\paddock\\ports\\vodka" spellcheck="false">
            <button type="button" class="btn sm" data-ed-action="browse-folder">${icon('folder')} Examinar…</button>
          </div>
        </div>
        <div class="field ed-field" data-ed-help-title="Ejecutable" data-ed-help-desc="El archivo que se lanza, relativo a la carpeta del port o con ruta absoluta. Si tu build usa otro nombre, selecciónalo con Examinar." data-ed-help-icon="file">
          <label class="field-label" for="ed-exe">Ejecutable <span class="opt">relativo a la carpeta del port o ruta absoluta</span></label>
          <div class="field-row ed-control-row">
            <input class="input mono" id="ed-exe" data-ed-field="exe" value="${esc(f.exe)}" placeholder="vodka.exe  ·  bin\\larp.exe  ·  target\\release\\victory.exe" spellcheck="false">
            <button type="button" class="btn sm" data-ed-action="browse-exe">${icon('file')} Examinar…</button>
          </div>
          <p class="field-hint">Si eliges la carpeta con «Examinar…», Paddock busca el ejecutable por ti. Si tu build usa otro nombre, selecciónalo con «Examinar…» del ejecutable.</p>
        </div>
      </div>
    </section>

    <section class="ed-section">
      ${edSectionHead('terminal', 'Argumentos de lanzamiento', 'Es la plantilla que se pasa al ejecutable. Usa comillas dobles para los argumentos con espacios.')}
      <div class="field ed-field" data-ed-help-title="Argumentos de lanzamiento" data-ed-help-desc="Esta plantilla se envía al ejecutable al pulsar Jugar. Puedes insertar marcadores con un clic; Paddock los sustituye por sus valores reales." data-ed-help-icon="terminal">
        <div class="ed-code-field">
          <textarea class="textarea mono" id="ed-args" data-ed-field="args" rows="3" spellcheck="false" placeholder='run "{gameExe}" --execute --console {console}'>${esc(f.args)}</textarea>
          <div class="token-row">
            ${placeholders.map((ph) => `<button type="button" class="token-chip" title="${esc(ph.desc)} · clic para insertar" data-ed-action="insert-token" data-token="${esc(ph.token)}">${esc(ph.token)}</button>`).join('')}
          </div>
        </div>
        <p class="field-hint">Haz clic en un marcador para insertarlo donde tengas el cursor. Al lanzar se sustituyen así:</p>
        <div class="ph-table">
          ${placeholders.map((ph) => `<div class="ph-row"><code>${esc(ph.token)}</code><span>${esc(ph.desc)}</span></div>`).join('')}
        </div>
      </div>
      ${f.presetArgs ? `
        <div class="preset-args">
          ${icon('terminal')}
          <span>Argumentos añadidos por el preset <strong>${esc(f.presetApplied || '')}</strong>: <code>${esc(f.presetArgs)}</code></span>
          <button type="button" class="btn ghost sm" data-ed-action="clear-preset-args">Quitar</button>
        </div>` : ''}
    </section>

    <section class="ed-section">
      ${edSectionHead('gamepad', 'Perfil de consola (Series S / Series X)', 'Así le dice Paddock a este port si estás usando el perfil Series S o Series X. El perfil activo se cambia en Inicio o desde Mi PC.')}
      <div class="console-modes">
        ${modes.map((m) => `
          <button type="button" class="console-mode ${f.consoleMode === m.id ? 'active' : ''}" data-ed-action="console-mode" data-mode="${m.id}" data-ed-help-title="${esc(m.title)}" data-ed-help-desc="${esc(m.desc)}" data-ed-help-meta="Perfil de consola · ${esc(m.title)}" data-ed-help-icon="gamepad">
            <span class="cm-ico">${icon(m.icon)}</span>
            <span class="cm-text"><strong>${esc(m.title)}</strong><span>${esc(m.desc)}</span></span>
            <span class="cm-check">${f.consoleMode === m.id ? icon('check') : ''}</span>
          </button>`).join('')}
      </div>
      ${f.consoleMode === 'env' ? `
        <div class="field ed-field ed-console-env" data-ed-help-title="Nombre de la variable de consola" data-ed-help-desc="Paddock escribirá esta variable de entorno con el valor series-s o series-x al lanzar el port." data-ed-help-icon="data">
          <label class="field-label" for="ed-console-env">Nombre de la variable de consola</label>
          <input class="input mono" id="ed-console-env" data-ed-field="consoleEnv" value="${esc(f.consoleEnv)}" placeholder="XCL_DEVICE_TYPE" spellcheck="false">
          <p class="field-hint">Paddock escribirá <code>${esc(f.consoleEnv || 'NOMBRE')}=series-s</code> o <code>${esc(f.consoleEnv || 'NOMBRE')}=series-x</code> al lanzar.</p>
        </div>` : ''}
    </section>`;
}

/* --- Pestaña: Opciones del port -------------------------------------------- */
function optionId(opt) {
  return opt.key || (opt.keys || []).join('+');
}

function optionModified(opt, env) {
  const keys = opt.type === 'mapping' ? (opt.keys || []) : [opt.key];
  return keys.some((k) => Object.prototype.hasOwnProperty.call(env, k));
}

function optionMappingValue(opt, env) {
  const keys = opt.keys || [];
  const norm = (v) => String(v == null ? '' : v);
  const found = (opt.choices || []).find(([, , pairs]) => keys.every((k) => norm(env[k]) === norm((pairs || {})[k])));
  return found ? String(found[0]) : '__custom__';
}

function optionIsOn(opt, env) {
  const has = Object.prototype.hasOwnProperty.call(env, opt.key);
  if (!has) return Boolean(opt.default);
  const val = String(env[opt.key]).trim().toLowerCase();
  const off = String(opt.offValue || '0').toLowerCase();
  return !(val === off || val === '0' || val === 'false' || val === 'off' || val === 'no');
}

function renderOptionControl(opt, env) {
  const id = optionId(opt);
  const has = optionModified(opt, env);
  const key = esc(id);
  const resetBtn = `<button type="button" class="icon-btn opt-reset" title="Volver al valor por defecto (quitar ${esc(id)})" aria-label="Volver al valor por defecto (quitar ${esc(id)})" data-ed-action="opt-reset" data-key="${key}" ${has ? '' : 'hidden'}>${icon('refresh')}</button>`;
  if (opt.type === 'toggle') {
    const on = optionIsOn(opt, env);
    return `<div class="opt-control">${resetBtn}<button type="button" class="switch ${on ? 'on' : ''}" role="switch" aria-checked="${on}" aria-label="${esc(opt.label)}" data-ed-action="opt-toggle" data-key="${key}"></button><span class="opt-state">${on ? 'Sí' : 'No'}</span></div>`;
  }
  if (opt.type === 'select') {
    const cur = Object.prototype.hasOwnProperty.call(env, opt.key) ? String(env[opt.key]) : '';
    const choices = (opt.choices || []).map(([v, l]) => [String(v), l]);
    if (!choices.some(([v]) => v === cur)) choices.push([cur, `${cur} (valor actual personalizado)`]);
    return `<div class="opt-control">${resetBtn}<select class="select sm opt-select" data-opt-select="${key}" aria-label="${esc(opt.label)}">${choices.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
  }
  if (opt.type === 'mapping') {
    const cur = optionMappingValue(opt, env);
    const choices = (opt.choices || []).map(([v, l]) => [String(v), l]);
    if (!choices.some(([v]) => v === cur)) {
      const actual = (opt.keys || []).map((k) => `${k}=${env[k] === undefined ? '∅' : env[k] || '∅'}`).join(', ');
      choices.push([cur, `Valores actuales personalizados (${actual})`]);
    }
    return `<div class="opt-control">${resetBtn}<select class="select sm opt-select" data-opt-select="${key}" aria-label="${esc(opt.label)}">${choices.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
  }
  if (opt.type === 'path') {
    return `<div class="opt-control">${resetBtn}<input class="input sm mono opt-input" data-opt-input="${key}" value="${esc(has ? env[opt.key] : '')}" placeholder="${esc(opt.placeholder || '')}" spellcheck="false" aria-label="${esc(opt.label)}"><button type="button" class="btn sm" data-ed-action="opt-browse" data-key="${key}" title="Elegir carpeta">${icon('folder')}</button></div>`;
  }
  return `<div class="opt-control">${resetBtn}<input class="input sm ${opt.type === 'number' ? '' : 'mono'} opt-input" data-opt-input="${key}" type="${opt.type === 'number' ? 'number' : 'text'}" value="${esc(has ? env[opt.key] : '')}" placeholder="${esc(opt.placeholder || '')}" spellcheck="false" aria-label="${esc(opt.label)}"></div>`;
}

function renderOptionRow(opt, env) {
  const id = optionId(opt);
  const has = optionModified(opt, env);
  const envNames = opt.type === 'mapping' ? (opt.keys || []) : [opt.key];
  const search = `${opt.label || ''} ${envNames.join(' ')} ${opt.desc || ''}`.toLowerCase();
  return `
    <div class="opt-row" data-opt-row="${esc(id)}" data-modified="${has ? '1' : '0'}" data-search="${esc(search)}" data-ed-help-title="${esc(opt.label)}" data-ed-help-desc="${esc(opt.desc || '')}" data-ed-help-meta="${esc(envNames.join(' · '))}${has ? ` · ${t('modificada')}` : ''}" data-ed-help-icon="settings">
      <div class="opt-info">
        <div class="opt-label">${esc(opt.label)} ${envNames.map((n) => `<code class="opt-key" title="${esc(t('Variable de entorno que usa esta opción'))}">${esc(n)}</code>`).join('')}${has ? '<span class="opt-chip">modificada</span>' : ''}</div>
        <div class="opt-desc">${esc(opt.desc || '')}</div>
      </div>
      ${renderOptionControl(opt, env)}
    </div>`;
}

function renderPresetsSection() {
  const ed = UI.editor;
  const appliedLabel = ed.form.presetApplied;
  return `
    <section class="opt-group ed-preset-group" data-group="presets">
      <div class="opt-group-head">
        <span class="opt-group-ico">${icon('sparkles')}</span>
        <div class="opt-group-headtext">
          <div class="opt-group-title">Presets recomendados</div>
          <p class="field-hint">Configuraciones que recomienda el autor del port. Al aplicar uno se rellenan sus variables de entorno y sus argumentos; después puedes ajustar cualquier valor a mano.</p>
        </div>
      </div>
      <div class="preset-cards">
        ${ed.presets.map((preset, index) => {
    const applied = Boolean(appliedLabel) && appliedLabel === (preset.label || preset.id);
    const docs = Array.isArray(preset.envDocs) && preset.envDocs.length
      ? preset.envDocs
      : Object.entries(preset.env || {}).map(([name, value]) => ({ name, value, desc: '' }));
    const presetName = preset.label || preset.id;
    const helpDesc = preset.summary || `Preset "${presetName}" con ${docs.length} ${docs.length === 1 ? 'ajuste' : 'ajustes'}.`;
    const helpTitle = `Preset ${presetName}`;
    return `
            <article class="preset-card ${applied ? 'applied' : ''}" data-search="${esc(`${preset.label || preset.id} ${preset.summary || ''} preset ${docs.map((d) => `${d.name} ${d.desc || ''}`).join(' ')}`.toLowerCase())}" data-ed-help-title="${esc(helpTitle)}" data-ed-help-desc="${esc(helpDesc)}" data-ed-help-meta="${esc(`${docs.length} ${docs.length === 1 ? 'ajuste' : 'ajustes'}${applied ? ' · aplicado' : ''}`)}" data-ed-help-icon="sparkles">
              <div class="preset-visual" aria-hidden="true">
                <span class="preset-num">${String(index + 1).padStart(2, '0')}</span>
                <span class="preset-visual-ico">${icon('sparkles')}</span>
              </div>
              <div class="preset-body">
                <div class="preset-card-head">
                  <div class="grow">
                    <div class="preset-title">${esc(presetName)} ${applied ? `<span class="badge ok">${icon('check')} Aplicado</span>` : ''}</div>
                    <div class="preset-summary">${esc(preset.summary || '')}</div>
                  </div>
                  <div class="preset-actions">
                    ${applied ? `<button type="button" class="btn sm" data-ed-action="clear-preset">Quitar</button>` : ''}
                    <button type="button" class="btn ${applied ? '' : 'primary'} sm" data-ed-action="apply-preset" data-index="${index}">${icon('sparkles')} ${applied ? 'Volver a aplicar' : 'Aplicar preset'}</button>
                  </div>
                </div>
                ${preset.args ? `<div class="preset-args">${icon('terminal')}<span>Añade el argumento <code>${esc(preset.args)}</code> a la orden de lanzamiento.</span></div>` : ''}
                ${docs.length ? `
                  <details class="preset-details" ${applied ? 'open' : ''}>
                    <summary>Ver qué cambia (${docs.length} ${docs.length === 1 ? 'ajuste' : 'ajustes'})</summary>
                    <div class="preset-doc-list">
                      ${docs.map((d) => `<div class="preset-doc"><code>${esc(d.name)}=${esc(d.value)}</code>${d.desc ? `<span>${esc(d.desc)}</span>` : ''}</div>`).join('')}
                    </div>
                  </details>` : ''}
              </div>
            </article>`;
  }).join('')}
      </div>
    </section>`;
}

function renderEditorOptions() {
  const ed = UI.editor;
  const groups = S.optionGroups || [];
  const modifiedCount = ed.options.filter((o) => optionModified(o, ed.env)).length;
  const total = ed.options.length;
  let out = '';
  if (ed.optionsNote) {
    out += `<div class="ed-note">${icon('info')}<div>${esc(ed.optionsNote)}</div></div>`;
  }
  if (ed.options.length) {
    const bridgeSource = ed.original || portById(ed.portId || '') || { id: ed.portId };
    const bridgeKey = String(bridgeSource.catalogId || bridgeSource.id || ed.portId || '').toLowerCase();
    const bridgeOptions = bridgeKey === 'smoothlarp' || bridgeKey === 'vodka' || bridgeKey === 'larp'
      || bridgeKey.startsWith('vodka-') || bridgeKey.startsWith('larp-');
    const optionHint = bridgeOptions
      ? 'Lo que cambies aquí se guarda en la configuración del port: las opciones que admite su <strong>settings.ini</strong> van a ese archivo para que puedas cambiarlas en caliente con el menú <strong>F10</strong> (y lo que cambies en F10 se sincroniza con Paddock) y las de arranque como <strong>variables de entorno</strong>.'
      : 'Lo que cambies aquí se guarda como <strong>variables de entorno del port</strong> y solo se aplica al lanzarlo.';
    out += `<div class="ed-hint-row">${icon('sparkles')}<span>${optionHint} El botón <span class="opt-reset-inline">${icon('refresh')}</span> devuelve una opción a su valor por defecto (quita la variable).</span></div>`;
    out += `
      <div class="opt-toolbar">
        <div class="opt-search">
          ${icon('search')}
          <input class="input sm" id="ed-opt-search" type="search" placeholder="Buscar ajuste: nombre, variable (LARP_…) o para qué sirve…" value="${esc(ed.optQuery || '')}" autocomplete="off" spellcheck="false">
        </div>
        <div class="opt-toolbar-actions">
          <button type="button" class="choice ${ed.optOnlyModified ? 'active' : ''}" data-ed-action="opt-only-modified" data-on="${ed.optOnlyModified ? '0' : '1'}" aria-pressed="${ed.optOnlyModified ? 'true' : 'false'}" title="Mostrar solo los ajustes que has cambiado">${icon('check')} Solo modificados${modifiedCount ? ` (${modifiedCount})` : ''}</button>
          ${modifiedCount ? `<button type="button" class="btn ghost sm" data-ed-action="opt-reset-all">${icon('refresh')} Restablecer todos</button>` : ''}
        </div>
        <span class="opt-count">${total} ajustes · ${modifiedCount} modificado${modifiedCount === 1 ? '' : 's'}</span>
      </div>`;
  }
  if (ed.presets.length) out += renderPresetsSection();
  for (const g of groups) {
    const items = ed.options.filter((o) => (o.group || 'avanzado') === g.id);
    if (!items.length) continue;
    const modified = items.filter((o) => optionModified(o, ed.env)).length;
    out += `
      <section class="opt-group" data-group="${esc(g.id)}">
        <div class="opt-group-head">
          <span class="opt-group-ico">${icon(g.icon || 'settings')}</span>
          <div class="opt-group-headtext">
            <div class="opt-group-title">${esc(g.label)} ${modified ? `<span class="badge info">${modified} modificada${modified === 1 ? '' : 's'}</span>` : ''}</div>
            <p class="field-hint">${esc(g.desc || '')}</p>
          </div>
        </div>
        <div class="opt-list">${items.map((o) => renderOptionRow(o, ed.env)).join('')}</div>
      </section>`;
  }
  if (ed.options.length) {
    out += `<div class="empty-soft" id="ed-opt-empty" hidden>${icon('search')}<div><strong>Ningún ajuste coincide con la búsqueda.</strong><span>Prueba con otra palabra o desactiva «Solo modificados».</span></div></div>`;
  }
  if (!ed.options.length && !ed.presets.length) {
    out += `
      <div class="empty-soft">
        ${icon('info')}
        <div><strong>Este port no tiene opciones propias documentadas en Paddock.</strong><span>Si el port acepta variables de entorno o argumentos especiales, puedes añadirlos a mano en la pestaña «Variables de entorno» (o en los argumentos de «Lanzamiento»).</span></div>
      </div>`;
  }
  out += `
    <div class="ed-next">
      ${icon('arrowRight')}
      <div class="grow">¿Quieres añadir, quitar o afinar variables a mano? Están todas, con su valor actual, en <strong>Variables de entorno</strong>.</div>
      <button type="button" class="btn sm" data-ed-action="tab" data-tab="env">Ver variables de entorno ${icon('arrowRight')}</button>
    </div>`;
  return out;
}

/* --- Pestaña: Variables de entorno ----------------------------------------- */
function renderEditorEnv() {
  const ed = UI.editor;
  const entries = Object.entries(ed.env);
  const optionKeys = new Set(ed.options.flatMap((o) => (o.type === 'mapping' ? (o.keys || []) : [o.key])).filter(Boolean));
  const suggestions = (ed.envSuggestions || []).filter((s) => !optionKeys.has(s.name) && !Object.prototype.hasOwnProperty.call(ed.env, s.name));
  return `
    <div class="ed-note">${icon('info')}<div>Las variables de entorno se pasan <strong>solo a este port</strong> cuando lo lanzas, además de las del sistema. Admiten marcadores (<code>{portDir}</code>, <code>{gameExe}</code>…) y variables de Windows (<code>%APPDATA%</code>).</div></div>
    <section class="ed-section">
      ${edSectionHead('terminal', 'Variables del port', 'Cada fila es NOMBRE = valor. Las opciones de la pestaña «Opciones del port» y los presets se reflejan aquí automáticamente (y al revés).', ` <span class="badge">${entries.length}</span>`)}
      <div class="ed-env-panel">
        <div class="env-head" aria-hidden="true"><span>Nombre</span><span>Valor</span><span></span></div>
        <div class="env-rows" id="ed-env-rows">
          ${entries.length ? entries.map(([k, v]) => envRowHtml(k, v)).join('') : '<div class="env-empty">No hay variables definidas. Añade una con el botón de abajo o usa una sugerencia.</div>'}
        </div>
      </div>
      <div class="ed-env-actions">
        <button type="button" class="btn sm" data-ed-action="add-env">${icon('plus')} Añadir variable</button>
      </div>
      ${suggestions.length ? `
        <div class="suggest-block">
          <div class="ed-subhead"><strong>Sugerencias del port</strong><span>Haz clic en una para añadirla con su valor de ejemplo</span></div>
          <div class="suggest-row">
            ${suggestions.map((sug) => `<button type="button" class="suggest-chip" title="${esc(sug.desc || '')}" data-ed-action="add-suggestion" data-name="${esc(sug.name)}" data-value="${esc(sug.example || '')}">＋ <code>${esc(sug.name)}</code>${sug.example ? ` = ${esc(sug.example)}` : ''}</button>`).join('')}
          </div>
          ${suggestions.some((s) => s.desc) ? `<div class="suggest-docs">${suggestions.filter((s) => s.desc).map((s) => `<div><code>${esc(s.name)}</code><span>${esc(s.desc)}</span></div>`).join('')}</div>` : ''}
        </div>` : ''}
    </section>`;
}

/* --- Pestaña: Controles (bindings.ini de VODKA/LARP) ---------------------- */
function renderEditorControls() {
  const ed = UI.editor;
  const kb = ed && ed.keybinds;
  if (!kb || !kb.supported) return '';
  const port = ed.portId ? portById(ed.portId) : null;
  if (!kb.installed) {
    return `
      <div class="empty-soft kb-empty">
        ${icon('keyboard')}
        <div><strong>Este port aún no está instalado.</strong><span>Instálalo o ubica su carpeta en «Lanzamiento» para editar sus teclas y guardarlas en bindings.ini.</span></div>
      </div>
      <div class="ed-next">
        ${icon('arrowRight')}
        <div class="grow"><strong>Siguiente paso:</strong> indica la carpeta y el ejecutable del port para poder leer y guardar sus controles.</div>
        <button type="button" class="btn sm" data-ed-action="tab" data-tab="launch">Ir a Lanzamiento ${icon('arrowRight')}</button>
      </div>`;
  }
  const pathRow = `
    <div class="kb-filebar">
      <span class="kb-filebar-ico">${icon('keyboard')}</span>
      <div class="grow">
        <div class="kb-filebar-title">
          <strong>Controles de teclado y ratón</strong>
          <span class="kb-filebar-port">${esc(port ? port.name : '')}</span>
          ${kb.exists
    ? `<span class="badge ok">${icon('check')} Archivo detectado</span>`
    : `<span class="badge info">${icon('file')} Se creará al guardar</span>`}
          ${kb.truekeys
    ? `<span class="badge info">${icon('keyboard')} TrueKeys activo</span>`
    : kb.enabled === false ? `<span class="badge warn">${icon('alert')} Desactivados en bindings.ini</span>` : ''}
        </div>
        <div class="kb-filebar-path" title="${esc(kb.path)}">${icon('folder')}<code>${esc(kb.path)}</code></div>
      </div>
    </div>`;
  if (kb.error) {
    return `
      ${pathRow}
      <div class="kb-error">
        ${icon('alert')}
        <div>
          <strong>No se pudo leer bindings.ini</strong>
          <p>${esc(kb.error)}</p>
          <p>Puedes restablecer los controles por defecto y guardar para reparar el archivo; se conservarán los ajustes que ya estuvieran en él.</p>
        </div>
      </div>
      <div class="kb-actions">
        <span class="kb-actions-note">${icon('info')} Los cambios se guardan al pulsar «Guardar cambios».</span>
        <button type="button" class="btn sm" data-ed-action="kb-reset">${icon('refresh')} Restablecer controles por defecto</button>
      </div>`;
  }
  const warnings = (kb.warnings || []).map((w) => `<div class="kb-warning">${icon('alert')}<span>${esc(w)}</span></div>`).join('');
  const truekeysNote = kb.truekeys
    ? `<div class="kb-warning">${icon('alert')}<span>TrueKeys está activo y controla el teclado y el ratón: las teclas de bindings.ini no se usan mientras siga instalado. Elige tus teclas en truekeys.ini (truekeys.exe); las armas 1-6 y el resto de ajustes de VODKA siguen funcionando.</span></div>`
    : '';
  const disabledNote = kb.enabled === false && !kb.truekeys
    ? `<div class="kb-warning">${icon('alert')}<span>El ratón y el teclado están desactivados en bindings.ini (Enabled = 0). Actívalos en VODKA o cambia Enabled a 1 para que estos controles se usen.</span></div>`
    : '';
  const groups = KEYBIND_GROUPS.map((group) => {
    const rows = group.actions.map((action) => {
      const keys = Array.isArray(kb.keys[action.id]) ? kb.keys[action.id] : [];
      const single = keybindIsSingle(action.id);
      const capturing = Boolean(kb.capture && kb.capture.action === action.id);
      const chips = keys.map((key) => `<span class="kb-key"><kbd>${esc(keybindDisplayKey(key))}</kbd><button type="button" class="kb-key-x" data-ed-action="kb-remove" data-action-name="${action.id}" data-key="${esc(key)}" title="Quitar tecla" aria-label="Quitar tecla">${icon('x')}</button></span>`).join('');
      const addLabel = single ? (keys.length ? 'Cambiar' : 'Asignar') : 'Añadir tecla';
      const addIcon = single && keys.length ? 'refresh' : 'plus';
      const captureHint = single && keys.length ? 'Pulsa una tecla nueva…' : 'Pulsa una tecla o botón del ratón…';
      return `
        <div class="kb-row ${capturing ? 'is-capturing' : ''} ${single ? 'is-single' : ''}" data-kb-action="${action.id}" data-ed-help-title="${esc(action.label)}" data-ed-help-desc="${esc(action.desc)}" data-ed-help-meta="${esc(`bindings.ini · ${action.id}`)}" data-ed-help-icon="keyboard">
          <div class="kb-info">
            <div class="kb-label">
              <strong>${esc(action.label)}</strong>
              <code class="opt-key" title="${esc(t('Nombre de la acción en bindings.ini'))}">${action.id}</code>
              ${single ? '<span class="kb-single" title="Esta acción solo admite una tecla">1 tecla</span>' : ''}
            </div>
            <div class="kb-desc">${esc(action.desc)}</div>
          </div>
          <div class="kb-control">
            <div class="kb-keys">${chips || '<span class="kb-unbound">Sin asignar</span>'}</div>
            ${capturing
    ? `<div class="kb-capturing"><span class="kb-rec"></span><span class="kb-capturing-text">${esc(captureHint)}</span><button type="button" class="link-btn kb-cancel" data-ed-action="kb-cancel">Cancelar</button></div>`
    : `<button type="button" class="btn sm kb-add" data-ed-action="kb-capture" data-action-name="${action.id}">${icon(addIcon)} ${esc(addLabel)}</button>`}
          </div>
        </div>`;
    }).join('');
    return `
      <section class="kb-group">
        <div class="kb-group-head">
          <span class="kb-group-ico">${icon(group.icon)}</span>
          <div><h4>${esc(group.title)}</h4><p>${esc(group.desc)}</p></div>
        </div>
        <div class="kb-list">${rows}</div>
      </section>`;
  }).join('');
  return `
    ${pathRow}
    <div class="ed-note">${icon('info')}<div>Estos controles se leen y guardan en bindings.ini, el mismo archivo que usa el menú F10 → Controls del juego. Si cambias las teclas en VODKA o con F10, al volver a abrir esta configuración verás los valores actuales. Pulsa una tecla o botón del ratón para asignarlo; las acciones que admiten varias teclas se muestran separadas por comas.</div></div>
    ${truekeysNote}${disabledNote}${warnings}
    ${groups}
    <div class="kb-actions">
      <span class="kb-actions-note">${icon('info')} Los cambios se guardan al pulsar «Guardar cambios».</span>
      <button type="button" class="btn ghost sm" data-ed-action="kb-reset">${icon('refresh')} Restablecer controles por defecto</button>
    </div>`;
}

/* --- Pestaña: Avanzado ----------------------------------------------------- */
function renderEditorAdvanced() {
  const ed = UI.editor;
  const port = ed.portId ? portById(ed.portId) : null;
  return `
    <section class="ed-section">
      ${edSectionHead('monitor', 'Ejecución', 'Ajustes poco frecuentes del lanzamiento.')}
      <div class="ed-stack">
        <div class="field ed-field" data-ed-help-title="Directorio de trabajo" data-ed-help-desc="Desde qué carpeta se ejecuta el port. La mayoría usa la suya propia; algunos esperan ejecutarse desde la carpeta del juego ({gameDir})." data-ed-help-icon="folder">
          <label class="field-label" for="ed-workdir">Directorio de trabajo <span class="opt">opcional · por defecto, la carpeta del port</span></label>
          <div class="field-row ed-control-row">
            <input class="input mono" id="ed-workdir" data-ed-field="workDir" value="${esc(ed.form.workDir)}" placeholder="{portDir}  ·  {gameDir}  ·  C:\\ruta" spellcheck="false">
            <button type="button" class="btn sm" data-ed-action="browse-workdir">${icon('folder')} Examinar…</button>
          </div>
          <p class="field-hint">Desde qué carpeta se ejecuta el port. La mayoría usa la suya propia; algunos esperan ejecutarse desde la carpeta del juego (<code>{gameDir}</code>).</p>
        </div>
        <div class="field ed-field" data-ed-help-title="Carpeta de partidas" data-ed-help-desc="Déjala vacía para que Paddock detecte la carpeta de partidas del port. Si tu port guarda las partidas en otro sitio, indica aquí su carpeta saves." data-ed-help-icon="save">
          <label class="field-label" for="ed-savedir">Carpeta de partidas <span class="opt">opcional · por defecto se detecta sola</span></label>
          <div class="field-row ed-control-row">
            <input class="input mono" id="ed-savedir" data-ed-field="saveDir" value="${esc(ed.form.saveDir)}" placeholder="Automático (p. ej. …\\data\\7952987A\\saves)" spellcheck="false">
            <button type="button" class="btn sm" data-ed-action="browse-savedir">${icon('folder')} Examinar…</button>
          </div>
          <p class="field-hint">Déjalo vacío para que Paddock use la carpeta de partidas del port (se muestra en la pestaña «Partidas»). Si tu port guarda las partidas en otro sitio, indica aquí su carpeta <code>saves</code>.</p>
        </div>
        <div class="field ed-field" data-ed-help-title="Monograma" data-ed-help-desc="Una o dos letras que se usan como icono de reserva si el port no tiene una imagen propia." data-ed-help-icon="edit">
          <label class="field-label" for="ed-mono">Monograma <span class="opt">1-2 letras · solo si no tiene icono</span></label>
          <input class="input" id="ed-mono" data-ed-field="monogram" value="${esc(ed.form.monogram)}" maxlength="2" placeholder="P">
        </div>
      </div>
    </section>
    <section class="ed-section">
      ${edSectionHead('file', 'Ficha técnica', 'Datos internos del port (solo lectura).')}
      <div class="kv-grid ed-kv-grid">
        <div><span>Identificador</span><code>${esc(ed.portId || '(se genera al guardar)')}</code></div>
        <div><span>Origen</span><code>${ed.source === 'builtin' ? t('Catálogo de Paddock') : ed.source === 'imported' ? t('Importado de runners.json') : t('Personalizado')}</code></div>
        <div><span>Opciones propias</span><code>${ed.options.length}</code></div>
        <div><span>Presets disponibles</span><code>${ed.presets.length}</code></div>
        ${port ? `<div><span>Tiempo jugado</span><code>${esc(fmtPlaytime(playtimeOf(port.id).seconds))} · ${playtimeOf(port.id).sessions} ${playtimeOf(port.id).sessions === 1 ? 'sesión' : 'sesiones'}</code></div>` : ''}
        ${port && versionOfPort(port) ? `<div><span>Versión instalada</span><code>${esc(verLabel(versionOfPort(port)))}</code></div>` : ''}
      </div>
    </section>
    ${!ed.isNew && port ? `
      <section class="ed-section danger-zone">
        ${edSectionHead('alert', 'Acciones sobre este port', 'Ninguna de estas acciones borra archivos de tu disco.')}
        <div class="ed-danger-actions">
          ${port.installed ? `<button type="button" class="btn sm" data-ed-action="close-and" data-action="open-folder" data-id="${esc(port.id)}">${icon('folder')} Abrir su carpeta</button>` : ''}
          ${port.guiPath ? `<button type="button" class="btn sm" data-ed-action="close-and" data-action="open-gui" data-id="${esc(port.id)}">${icon('external')} Abrir su lanzador propio</button>` : ''}
          ${ed.source === 'builtin' ? `<button type="button" class="btn sm" data-ed-action="restore">${icon('refresh')} Restablecer valores del catálogo</button>` : ''}
          <button type="button" class="btn sm danger" data-ed-action="close-and" data-action="delete-port" data-id="${esc(port.id)}">${icon(ed.source === 'builtin' ? 'eyeOff' : 'trash')} ${ed.source === 'builtin' ? 'Ocultar de mis ports' : 'Eliminar port'}</button>
        </div>
      </section>` : ''}`;
}

/* --- Estado, vista previa y guardado -------------------------------------- */
function envRowHtml(name = '', value = '') {
  return `
    <div class="env-row" data-env-key="${esc(name)}">
      <input class="input sm env-name" placeholder="NOMBRE" value="${esc(name)}" spellcheck="false" data-env-name aria-label="Nombre de la variable">
      <input class="input sm env-value" placeholder="valor" value="${esc(value)}" spellcheck="false" data-env-value aria-label="Valor de ${esc(name)}">
      <button type="button" class="icon-btn danger" title="Quitar variable" aria-label="Quitar variable" data-ed-action="remove-env" data-key="${esc(name)}">${icon('x')}</button>
    </div>`;
}

function scheduleEditorPreview(delay = 120) {
  clearTimeout(UI.editorPreviewTimer);
  UI.editorPreviewTimer = setTimeout(refreshEditorPreview, delay);
}

async function refreshEditorPreview() {
  if (!UI.editor) return;
  const seq = ++UI.editorPreviewSeq;
  let res;
  try {
    res = await api('launch:preview', { portId: UI.editor.portId, port: editorPayload(), console: S.settings.console });
  } catch (err) {
    res = { ok: false, errors: [err.message], commandLine: '', envOverrides: [] };
  }
  if (seq !== UI.editorPreviewSeq || !UI.editor) return;
  UI.editorPreview = res;
  const cmdEl = document.getElementById('ed-pv-cmd');
  const errEl = document.getElementById('ed-pv-errors');
  const stateEl = document.getElementById('ed-pv-state');
  if (cmdEl) paintPreview(res, { cmd: cmdEl, env: null, errors: errEl, meta: null });
  if (stateEl) {
    const n = Object.keys(UI.editor.env).length;
    stateEl.innerHTML = res.ok
      ? `<span class="pv-ok">${icon('check')} Listo para lanzar</span><span class="pv-dim">${n} variable${n === 1 ? '' : 's'} de entorno</span>`
      : `<span class="pv-bad">${icon('alert')} Revisa los avisos de abajo</span>`;
  }
  updateEditorDirtyIndicator();
  updateEditorStatsDom();
}

function applyPreset(index) {
  const ed = UI.editor;
  const preset = ed && ed.presets[index];
  if (!preset) return;
  const prev = ed.presets.find((p) => (p.label || p.id) === ed.form.presetApplied);
  if (prev && prev.env) {
    for (const key of Object.keys(prev.env)) {
      if (!(key in (preset.env || {}))) delete ed.env[key];
    }
  }
  for (const [key, value] of Object.entries(preset.env || {})) ed.env[key] = String(value);
  ed.form.presetArgs = preset.args || '';
  ed.form.presetApplied = preset.label || preset.id || '';
  refreshEditorBody();
  scheduleEditorPreview(20);
  toast(`Preset «${preset.label || preset.id}» aplicado. Puedes revisar sus variables en «Variables de entorno» y afinar lo que quieras.`, 'info', 4200);
}

function clearPreset() {
  const ed = UI.editor;
  if (!ed) return;
  const cur = ed.presets.find((p) => (p.label || p.id) === ed.form.presetApplied);
  if (cur && cur.env) {
    for (const key of Object.keys(cur.env)) delete ed.env[key];
  }
  ed.form.presetArgs = '';
  ed.form.presetApplied = '';
  refreshEditorBody();
  scheduleEditorPreview(20);
  toast('Preset quitado: se han eliminado sus variables y sus argumentos.', 'info', 3200);
}

async function saveEditor() {
  const ed = UI.editor;
  if (!ed) return;
  const payload = editorPayload();
  if (!payload.name) {
    toast('Ponle un nombre al port.', 'err');
    setEditorTab('general');
    const el = document.getElementById('ed-name');
    if (el) el.focus();
    return;
  }
  if (payload.consoleMode === 'env' && !payload.consoleEnv) {
    toast('Indica el nombre de la variable de consola (por ejemplo XCL_DEVICE_TYPE) o elige otro modo.', 'err', 4600);
    setEditorTab('launch');
    const el = document.getElementById('ed-console-env');
    if (el) el.focus();
    return;
  }
  const btn = document.getElementById('ed-save');
  if (btn) btn.disabled = true;
  try {
    const res = await api('ports:save', payload);
    const wasNew = ed.isNew;
    closeModal();
    toast(wasNew ? `Port «${res.port.name}» añadido.` : `Cambios de «${res.port.name}» guardados.`, 'ok');
    S = await api('app:getState');
    UI.keepScroll = true;
    render();
  } catch (err) {
    if (btn) btn.disabled = false;
    toast(err.message, 'err', 5600);
  }
}

function insertToken(token) {
  const area = document.getElementById('ed-args');
  if (!area || !UI.editor) return;
  const start = area.selectionStart != null ? area.selectionStart : area.value.length;
  const end = area.selectionEnd != null ? area.selectionEnd : area.value.length;
  const before = area.value.slice(0, start);
  const after = area.value.slice(end);
  const needsSpace = before.length > 0 && !/\s$/.test(before);
  const insert = `${needsSpace ? ' ' : ''}${token}`;
  area.value = before + insert + after;
  UI.editor.form.args = area.value;
  const pos = (before + insert).length;
  area.focus();
  area.setSelectionRange(pos, pos);
  scheduleEditorPreview(20);
}

function toggleOptionResetButton(key) {
  const ed = UI.editor;
  if (!ed) return;
  const opt = (ed.options || []).find((o) => optionId(o) === key);
  const has = opt ? optionModified(opt, ed.env) : Object.prototype.hasOwnProperty.call(ed.env, key);
  const btn = document.querySelector(`[data-ed-action="opt-reset"][data-key="${key}"]`);
  if (btn) btn.hidden = !has;
  const row = document.querySelector(`[data-opt-row="${key}"]`);
  if (row) {
    row.dataset.modified = has ? '1' : '0';
    const chip = row.querySelector('.opt-chip');
    if (has && !chip) {
      const label = row.querySelector('.opt-label');
      if (label) label.insertAdjacentHTML('beforeend', '<span class="opt-chip">modificada</span>');
    } else if (!has && chip) {
      chip.remove();
    }
  }
  updateEditorDirtyIndicator();
  updateEditorStatsDom();
}

function updateEditorFieldDom(id, value) {
  const el = document.getElementById(id);
  if (el) el.value = value;
}

/* --------------------------------------------------------------------------
   Lanzar y detener
   -------------------------------------------------------------------------- */
async function playPort(portId) {
  if (S.activeRun) {
    toast(`Ya hay una partida en ejecución (${S.activeRun.portName}). Deténla antes de lanzar otro port.`, 'err');
    return;
  }
  const port = portById(portId);
  if (!port) return;
  if (!port.installed) {
    toast(`${port.name} no está instalado todavía. Instálalo, compílalo o ubica su carpeta antes de jugar.`, 'err', 4600);
    return;
  }
  const blocked = portPlayBlocked(port.id);
  if (blocked === 'installing') {
    toast(`Espera a que termine la instalación o actualización de ${port.name}.`, 'err', 4200);
    return;
  }
  if (blocked === 'mods') {
    toast(`Espera a que termine la operación de mods de ${port.name}.`, 'err', 4200);
    return;
  }
  // Si el port no es el activo, lo activamos para que el estado quede coherente.
  if (S.activePortId !== portId) {
    try {
      await api('ports:setActive', { id: portId });
      S = await api('app:getState');
    } catch (err) {
      toast(err.message, 'err');
      return;
    }
  }
  if (S.settings.confirmLaunch) {
    let preview;
    try {
      preview = await api('launch:preview', { portId, console: S.settings.console });
    } catch (err) {
      preview = { ok: false, errors: [err.message] };
    }
    if (!preview.ok) {
      openErrorModal({ errors: preview.errors, portId });
      return;
    }
    openConfirm({
      title: `¿Lanzar ${port.name}?`,
      message: `<strong>Perfil:</strong> ${esc(activeConsole().name)}<br><strong>Juego:</strong> ${esc(S.game.name)}<br><br><code class="mono" style="font-size:11.5px;word-break:break-all">${esc(preview.commandLine)}</code>`,
      confirmLabel: 'Lanzar ahora',
      onConfirm: () => doLaunch(portId),
    });
    return;
  }
  doLaunch(portId);
}

async function doLaunch(portId) {
  if (UI.busy.has('launch')) return;
  UI.busy.add('launch');
  try {
    const res = await api('launch:start', { portId });
    if (!res.ok) {
      openErrorModal({ errors: res.errors, portId });
      return;
    }
    toast(`Lanzando ${res.run.portName}…`, 'ok');
    S = await api('app:getState');
    UI.keepScroll = true;
    render();
  } catch (err) {
    toast(err.message, 'err', 6000);
  } finally {
    UI.busy.delete('launch');
  }
}

function askStopRun() {
  const run = S.activeRun;
  if (!run) return;
  openConfirm({
    title: `¿Detener ${run.portName}?`,
    message: 'Se cerrará el proceso del juego y todos sus procesos hijos. La sesión quedará guardada en el historial como detenida.',
    confirmLabel: 'Detener partida',
    danger: true,
    onConfirm: async () => {
      closeModal();
      try {
        await api('launch:stop');
        toast('Deteniendo la partida…', 'info');
      } catch (err) {
        toast(err.message, 'err');
      }
    },
  });
}

/* --------------------------------------------------------------------------
   Acciones (delegación de eventos)
   -------------------------------------------------------------------------- */
async function handleAction(action, el, event) {
  const id = el.dataset.id || '';
  switch (action) {
    case 'mods-select-port':
      await selectModsPort(id);
      break;
    case 'mods-tab': {
      const tab = el.dataset.tab;
      UI.mods.tab = ['installed', 'library', 'security'].includes(tab) ? tab : 'installed';
      if (UI.mods.tab === 'library' && !UI.mods.library && !UI.mods.libLoading && !UI.mods.libError) loadModsLibrary(true);
      UI.keepScroll = true;
      render();
      break;
    }
    case 'mods-retry':
      UI.mods.data = null;
      UI.mods.error = null;
      await loadModsState(true, UI.mods.portId);
      break;
    case 'mods-refresh-index':
      await refreshModsIndex();
      break;
    case 'mods-reload-library':
      UI.mods.libError = null;
      UI.mods.library = null;
      await loadModsLibrary(true);
      break;
    case 'mods-filter-cat':
      UI.mods.category = el.dataset.cat || 'all';
      UI.keepScroll = true;
      render();
      break;
    case 'mods-toggle-compat':
      UI.mods.onlyCompatible = !UI.mods.onlyCompatible;
      UI.keepScroll = true;
      render();
      break;
    case 'mods-detail':
      await openModDetail(UI.mods.portId, id);
      break;
    case 'mods-install-open':
      openModInstallConfirm(UI.mods.portId, id);
      break;
    case 'mods-add-local':
      await addLocalModFromUi(id || UI.mods.portId);
      break;
    case 'mods-toggle': {
      const key = el.dataset.key || '';
      const rec = modInstalledFromState().find((x) => x.key === key);
      if (rec) await toggleModFromUi(key, !rec.enabled);
      break;
    }
    case 'mods-toggle-external': {
      const key = el.dataset.key || '';
      const sel = UI.mods.data && UI.mods.data.selected;
      const g = sel && (sel.detected || []).find((x) => x.key === key);
      if (g) await toggleExternalFromUi(key, !g.enabled);
      break;
    }
    case 'mods-adopt':
      await adoptLibraryModFromUi(id);
      break;
    case 'mods-uninstall':
      confirmUninstallMod(el.dataset.key || '');
      break;
    case 'mods-open-folder':
      try {
        await api('mods:openFolder', { portId: id || UI.mods.portId });
      } catch (err) {
        toast(err.message || 'No se pudo abrir la carpeta de mods.', 'err', 4800);
      }
      break;
    case 'select-port': {
      if (S.activePortId === id) return;
      try {
        await api('ports:setActive', { id });
      } catch (err) { toast(err.message, 'err'); }
      break;
    }
    case 'set-console': {
      const consoleId = el.dataset.console;
      if (S.settings.console === consoleId) break;
      S.settings.console = consoleId;
      try { await api('settings:save', { console: consoleId }); } catch (err) { toast(err.message, 'err'); }
      // La vista se refresca con el evento de estado; adelantamos el héroe para que responda al instante.
      break;
    }
    case 'go-settings':
      closeModal();
      go('settings');
      break;
    case 'go-catalog':
      go('catalog');
      break;
    case 'go-history':
      go('history');
      break;
    case 'open-session':
      UI.selectedRunId = id;
      UI.history.filter = 'all';
      go('history');
      break;
    case 'home-toggle-playtime':
      UI.home.playtimeAll = !UI.home.playtimeAll;
      UI.keepScroll = true;
      render();
      break;
    case 'go-ports':
      go('ports');
      break;
    case 'go-pc':
      go('pc');
      break;
    case 'go-portwatch':
      go('portwatch');
      break;
    case 'ports-tab': {
      if (!UI.ports) UI.ports = { tab: null };
      UI.ports.tab = ['installed', 'pending', 'all'].includes(el.dataset.tab) ? el.dataset.tab : 'installed';
      UI.keepScroll = true;
      render();
      break;
    }
    case 'catalog-filter': {
      if (!UI.catalog) UI.catalog = { query: '', filter: 'all' };
      UI.catalog.filter = ['all', 'download', 'manual', 'installed'].includes(el.dataset.filter) ? el.dataset.filter : 'all';
      UI.keepScroll = true;
      render();
      break;
    }
    case 'catalog-detail':
      openCatalogDetail(id);
      break;
    case 'pw-filter': {
      const group = el.dataset.group === 'vendor' ? 'vendor' : 'source';
      const value = el.dataset.value || 'all';
      if (!UI.portwatch) UI.portwatch = { source: 'all', vendor: 'all' };
      UI.portwatch[group] = value;
      UI.keepScroll = true;
      render();
      break;
    }
    case 'pw-reset-filters':
      UI.portwatch = { source: 'all', vendor: 'all' };
      UI.keepScroll = true;
      render();
      break;
    case 'pw-refresh': {
      if (S.portwatch && S.portwatch.loading) break;
      if (S.portwatch) S.portwatch = { ...S.portwatch, loading: true, error: '' };
      UI.keepScroll = true;
      render();
      try {
        const res = await api('portwatch:refresh');
        if (res && res.ok) toast('Datos de PortWatch actualizados.', 'ok', 2200);
        else toast((res && res.error) || (S.portwatch && S.portwatch.error) || 'No se pudo actualizar PortWatch.', 'err', 4200);
      } catch (err) {
        if (S.portwatch) S.portwatch = { ...S.portwatch, loading: false, error: (err && err.message) || 'No se pudo actualizar PortWatch.' };
        toast((err && err.message) || 'No se pudo actualizar PortWatch.', 'err', 4200);
      }
      if (UI.view === 'portwatch') {
        UI.keepScroll = true;
        render();
      }
      break;
    }
    case 'saves-tab':
      selectSavesTab(el.dataset.tab || 'ports');
      break;
    case 'saves-filter':
      selectSavesFilter(el.dataset.filter || 'saves');
      break;
    case 'saves-refresh': {
      const ok = await loadSavesOverview(true);
      if (ok) toast('Partidas actualizadas.', 'info', 1600);
      else toast(UI.saves.error || 'No se pudieron actualizar las partidas.', 'err', 4200);
      break;
    }
    case 'saves-import-open':
      openImportModal(id);
      break;
    case 'saves-repair': {
      if (S.activeRun) { toast('Cierra el juego antes de reparar partidas.', 'err', 4200); break; }
      try {
        const res = await api('saves:repair', { portId: id });
        if (res.nothing) {
          toast('Las partidas ya estaban en la carpeta correcta.', 'info', 3200);
        } else {
          toast(`Partidas recolocadas en la carpeta que lee VODKA: ${res.slots} ranura${res.slots === 1 ? '' : 's'} y ${res.files} archivos listos.${res.backup ? ' Se guardó una copia de las anteriores.' : ''}`, 'ok', 6200);
        }
        await loadSavesOverview(true);
      } catch (err) {
        toast(err.message, 'err', 5600);
      }
      break;
    }
    case 'saves-backup': {
      if (S.activeRun) { toast('Cierra el juego antes de copiar partidas.', 'err', 4200); break; }
      try {
        const res = await api('saves:backup', { portId: id });
        const p = UI.saves.data && UI.saves.data.ports.find((x) => x.portId === id);
        toast(`Copia de seguridad de ${p ? p.name : 'el port'} creada (${res.backup.slots} ranura${res.backup.slots === 1 ? '' : 's'}).`, 'ok', 4200);
        await loadSavesOverview(true);
      } catch (err) {
        toast(err.message, 'err', 4600);
      }
      break;
    }
    case 'saves-backups-open':
      await openBackupsModal(id);
      break;
    case 'saves-open-folder':
      try {
        await api('saves:openFolder', { portId: id });
        await loadSavesOverview(true);
      } catch (err) {
        toast(err.message, 'err', 4600);
      }
      break;
    case 'saves-clear': {
      if (S.activeRun) { toast('Cierra el juego antes de borrar partidas.', 'err', 4200); break; }
      const p = UI.saves.data && UI.saves.data.ports.find((x) => x.portId === id);
      openConfirm({
        title: `¿Borrar las partidas de ${p ? p.name : 'este port'}?`,
        message: 'Se borrarán las partidas de este port. Antes se guardará una copia de seguridad automática que podrás restaurar cuando quieras desde «Copias».',
        confirmLabel: 'Borrar partidas',
        danger: true,
        onConfirm: async () => {
          closeModal();
          try {
            const res = await api('saves:clear', { portId: id });
            toast(res.nothing ? 'Ese port no tenía partidas.' : `Partidas de ${p ? p.name : 'el port'} borradas. Puedes recuperarlas desde «Copias».`, 'ok', 5200);
            await loadSavesOverview(true);
          } catch (err) {
            toast(err.message, 'err', 5200);
          }
        },
      });
      break;
    }
    case 'pc-tab':
      selectPcTab(el.dataset.tab || 'overview');
      break;
    case 'pc-sim':
      selectPcSim(el.dataset.sim || 'fps');
      break;
    case 'refresh-hardware': {
      if (UI.busy.has('hw')) break;
      UI.busy.add('hw');
      try {
        const res = await api('hardware:refresh');
        S = await api('app:getState');
        resetPcEstimates();
        UI.keepScroll = true;
        render();
        if (S.hardware && S.hardware.gpu && S.hardware.gpu.vramGb) toast(`Equipo analizado: ${S.hardware.gpu.name} · ${S.hardware.gpu.vramGb} GB de VRAM.`, 'ok', 4200);
        else if (S.hardware && S.hardware.gpu) toast(`Equipo analizado: ${S.hardware.gpu.name}.`, 'ok', 4200);
        else toast('No se pudo analizar el hardware. Se muestran los últimos datos disponibles.', 'err', 4600);
      } catch (err) {
        toast(err.message, 'err');
      } finally {
        UI.busy.delete('hw');
      }
      break;
    }
    case 'fps-preset': {
      const opts = fpsPresetOptions(el.dataset.preset);
      if (!opts) break;
      UI.pc.options = opts;
      UI.pc.results = null;
      UI.pc.fgResults = null;
      UI.keepScroll = true;
      render();
      break;
    }
    case 'fg-toggle': {
      if (!UI.pc.fg) UI.pc.fg = defaultFgState();
      UI.pc.fg.on = !UI.pc.fg.on;
      UI.pc.fgResults = null;
      UI.pc.error = null;
      UI.keepScroll = true;
      render();
      break;
    }
    case 'fg-mode': {
      if (!UI.pc.fg) UI.pc.fg = defaultFgState();
      UI.pc.fg.mode = el.dataset.mode || 'auto';
      UI.pc.fgResults = null;
      UI.pc.error = null;
      UI.keepScroll = true;
      render();
      break;
    }
    case 'fg-mult': {
      if (el.disabled) break;
      if (!UI.pc.fg) UI.pc.fg = defaultFgState();
      UI.pc.fg.mult = el.dataset.mult || '2x';
      UI.pc.fgResults = null;
      UI.pc.error = null;
      UI.keepScroll = true;
      render();
      break;
    }
    case 'play':
      if (UI.modal) closeModal();
      playPort(id || S.activePortId);
      break;
    case 'stop-run':
      askStopRun();
      break;
    case 'edit-port':
      closeModal();
      openPortEditor(id);
      break;
    case 'add-port':
      UI.editor = null;
      openPortEditor(null);
      break;
    case 'delete-port': {
      const p = portById(id);
      if (!p) break;
      const isBuiltin = p.source === 'builtin';
      openConfirm({
        title: isBuiltin ? `¿Ocultar ${p.name}?` : `¿Eliminar ${p.name}?`,
        message: isBuiltin
          ? 'Dejará de aparecer en «Mis ports» y en Inicio. No se borra nada del disco y puedes volver a añadirlo desde Catálogo.'
          : 'Se quitará de tu lista de ports. No se borra ningún archivo de tu disco.',
        confirmLabel: isBuiltin ? 'Ocultar' : 'Eliminar',
        danger: true,
        onConfirm: async () => {
          closeModal();
          try {
            await api('ports:delete', { id });
            toast(isBuiltin ? `${p.name} ocultado.` : `${p.name} eliminado de la lista.`, 'ok');
            S = await api('app:getState');
            UI.keepScroll = true;
            render();
          } catch (err) { toast(err.message, 'err'); }
        },
      });
      break;
    }
    case 'restore-port': {
      const p = portById(id);
      if (!p) break;
      openConfirm({
        title: `¿Restablecer ${p.name}?`,
        message: 'Se recuperan la carpeta detectada, el ejecutable, los argumentos y las variables de entorno originales del catálogo.',
        confirmLabel: 'Restablecer',
        onConfirm: async () => {
          closeModal();
          try {
            await api('ports:restore', { id });
            toast(`${p.name} restablecido.`, 'ok');
            S = await api('app:getState');
            UI.keepScroll = true;
            render();
          } catch (err) { toast(err.message, 'err'); }
        },
      });
      break;
    }
    case 'detect-ports': {
      if (UI.busy.has('detect')) break;
      UI.busy.add('detect');
      try {
        const res = await api('ports:detect');
        if (res.found && res.found.length) toast(`Ports detectados: ${res.found.join(', ')}.`, 'ok');
        else toast('No se encontraron ports instalados en las carpetas habituales. Puedes indicar la carpeta a mano en «Editar».', 'info', 4500);
        S = await api('app:getState');
        UI.keepScroll = true;
        render();
      } catch (err) { toast(err.message, 'err'); }
      finally { UI.busy.delete('detect'); }
      break;
    }
    case 'open-folder':
      try { await api('ports:openFolder', { id }); } catch (err) { toast(err.message, 'err'); }
      break;
    case 'open-gui':
      try { await api('ports:openOwnLauncher', { id }); } catch (err) { toast(err.message, 'err'); }
      break;
    case 'open-repo':
      try { await api('shell:openExternal', { url: el.dataset.url }); } catch (err) { toast(err.message, 'err'); }
      break;
    case 'add-catalog':
      try {
        await api('ports:addFromCatalog', { id });
        const entry = S.catalog.find((c) => c.id === id);
        toast(`${entry ? entry.name : id} añadido a «Mis ports».`, 'ok');
        if (UI.modal) closeModal();
        S = await api('app:getState');
        UI.keepScroll = true;
        render();
      } catch (err) { toast(err.message, 'err'); }
      break;
    case 'install-port':
      if (UI.modal) closeModal();
      startInstall(id);
      break;
    case 'update-port':
      if (UI.modal) closeModal();
      startInstall(id, { update: true });
      break;
    case 'uninstall-port': {
      const p = portById(id);
      if (!p) break;
      if (S.activeRun) {
        toast('Cierra la partida antes de desinstalar un port.', 'err', 4200);
        break;
      }
      if (UI.installing.has(id)) {
        toast('Espera a que termine la instalación o actualización antes de desinstalar el port.', 'err', 4200);
        break;
      }
      if (!p.installed) {
        toast(`${p.name} no está instalado.`, 'info', 3200);
        break;
      }
      if (UI.modal) closeModal();
      if (!isManagedPortFolder(p.folder)) {
        openConfirm({
          title: `${p.name} está en una carpeta externa`,
          message: `<p>Paddock solo desinstala automáticamente los ports que ha descargado en su propia carpeta. Este port está instalado en <code class="mono">${esc(p.folder || '')}</code>.</p><p>Para desinstalarlo, abre esa carpeta y borra o ejecuta el desinstalador del port. Los archivos del juego no se tocan.</p>`,
          confirmLabel: 'Abrir carpeta',
          cancelLabel: 'Cerrar',
          onConfirm: async () => {
            try { await api('ports:openFolder', { id }); } catch (err) { toast(err.message, 'err', 4200); }
          },
        });
        break;
      }
      openConfirm({
        title: `¿Desinstalar ${p.name}?`,
        message: `<p>Se borrarán los archivos instalados del port de <strong>${esc(p.folder || '')}</strong> y dejará de aparecer como instalado. Podrás volver a instalarlo desde el Catálogo cuando quieras.</p><p>Si el port guarda partidas dentro de esa carpeta, se hará una <strong>copia automática</strong> en «Copias» antes de borrar. Los archivos del juego y el resto de tus carpetas no se tocan.</p>`,
        confirmLabel: 'Desinstalar',
        cancelLabel: 'Cancelar',
        danger: true,
        onConfirm: async () => {
          closeModal();
          try {
            const res = await api('ports:uninstall', { id });
            S = await api('app:getState');
            UI.keepScroll = true;
            render();
            toast(`${p.name} desinstalado.${res && res.backup ? ' Se guardó una copia de tus partidas en «Copias».' : ''}`, 'ok', 5200);
          } catch (err) {
            toast(err.message, 'err', 5600);
          }
        },
      });
      break;
    }
    case 'update-all':
      updateAllPorts();
      break;
    case 'show-update':
      openUpdateNotes(id);
      break;
    case 'update-notes-original':
      if (UI.updateNotes && UI.updateNotes.hasTranslation) {
        UI.updateNotes.showOriginal = true;
        refreshUpdateNotesDom();
      }
      break;
    case 'update-notes-translated':
      if (UI.updateNotes && UI.updateNotes.hasTranslation) {
        UI.updateNotes.showOriginal = false;
        refreshUpdateNotesDom();
      }
      break;
    case 'update-notes-retry':
      if (UI.updateNotes && !UI.updateNotes.loading) translateOpenNotes(UI.updateNotes.portId);
      break;
    case 'check-updates':
      runUpdateCheck();
      break;
    case 'show-build':
      openBuildModal(id);
      break;
    case 'copy-preview': {
      const inEditor = UI.modal && UI.modal.type === 'editor';
      const res = inEditor ? UI.editorPreview : UI.preview;
      const text = res && res.commandLine ? res.commandLine : '';
      if (!text) { toast('No hay ningún comando que copiar todavía.', 'info'); break; }
      try { await navigator.clipboard.writeText(text); toast('Comando copiado al portapapeles.', 'ok'); } catch { toast('No se pudo copiar.', 'err'); }
      break;
    }
    case 'copy-log': {
      if (!UI.logText) { toast('El registro está vacío.', 'info'); break; }
      try { await navigator.clipboard.writeText(UI.logText); toast('Registro copiado al portapapeles.', 'ok'); } catch { toast('No se pudo copiar.', 'err'); }
      break;
    }
    case 'refresh-log': {
      const ok = await refreshLog();
      if (ok) toast('Registro actualizado.', 'info', 1800);
      break;
    }
    case 'open-log-folder':
      try { await api('app:openPath', { which: 'logs' }); } catch (err) { toast(err.message, 'err'); }
      break;
    case 'select-session':
      UI.selectedRunId = id;
      UI.keepScroll = true;
      render();
      break;
    case 'history-filter': {
      const f = el.dataset.filter || 'all';
      UI.history.filter = HISTORY_FILTER_MATCH[f] ? f : 'all';
      UI.keepScroll = true;
      render();
      break;
    }
    case 'clear-history':
      openConfirm({
        title: '¿Borrar el historial?',
        message: 'Se borrarán todas las sesiones guardadas (no así los archivos de registro). Esta acción no se puede deshacer.',
        confirmLabel: 'Borrar historial',
        danger: true,
        onConfirm: async () => {
          closeModal();
          try {
            await api('history:clear');
            UI.selectedRunId = null;
            S = await api('app:getState');
            UI.keepScroll = true;
            render();
            toast('Historial borrado.', 'ok');
          } catch (err) { toast(err.message, 'err'); }
        },
      });
      break;
    case 'save-game': {
      const payload = {
        name: (document.getElementById('game-name') || {}).value || '',
        folder: ((document.getElementById('game-folder') || {}).value || '').trim(),
        exe: ((document.getElementById('game-exe') || {}).value || '').trim(),
        extraArgs: (document.getElementById('game-extra') || {}).value || '',
      };
      try {
        await api('game:save', payload);
        S = await api('app:getState');
        UI.keepScroll = true;
        UI.skipGameDraft = true;
        render();
        toast('Datos del juego guardados.', 'ok');
      } catch (err) { toast(err.message, 'err', 5000); }
      break;
    }
    case 'browse-game-folder':
      try {
        const res = await api('dialog:gameFolder');
        if (!res.canceled) {
          const folderEl = document.getElementById('game-folder');
          const exeEl = document.getElementById('game-exe');
          if (folderEl) folderEl.value = res.folder;
          if (exeEl && res.exe) exeEl.value = res.exe;
          toast(res.exe ? 'Carpeta seleccionada y ejecutable detectado. Pulsa «Guardar cambios».' : 'Carpeta seleccionada. No se detectó el ejecutable: elígelo con «Examinar…».', res.exe ? 'ok' : 'info', 4200);
        }
      } catch (err) { toast(err.message, 'err'); }
      break;
    case 'browse-game-exe':
      try {
        const res = await api('dialog:gameExe');
        if (!res.canceled) {
          const folderEl = document.getElementById('game-folder');
          const exeEl = document.getElementById('game-exe');
          if (folderEl) folderEl.value = res.folder;
          if (exeEl) exeEl.value = res.exe;
          toast('Ejecutable seleccionado. Pulsa «Guardar cambios».', 'ok');
        }
      } catch (err) { toast(err.message, 'err'); }
      break;
    case 'auto-detect-game':
      try {
        const res = await api('detect:game');
        if (res.installations && res.installations.length) {
          const hit = res.installations[0];
          await api('game:save', { folder: hit.folder, exe: hit.exe, name: hit.name });
          S = await api('app:getState');
          UI.keepScroll = true;
          UI.skipGameDraft = true;
          render();
          toast(`Juego detectado en ${hit.folder}`, 'ok', 4200);
        } else {
          toast('No se encontró ninguna instalación en las carpetas habituales. Usa «Examinar…» para indicarla a mano.', 'info', 5200);
        }
      } catch (err) { toast(err.message, 'err'); }
      break;
    case 'reveal-path':
      try { await api('app:reveal', { target: el.dataset.path || '' }); } catch (err) { toast(err.message, 'err'); }
      break;
    case 'settings-section':
      selectSettingsSection(el.dataset.section || 'game');
      break;
    case 'set-theme':
      try { await api('settings:save', { theme: el.dataset.theme }); } catch (err) { toast(err.message, 'err'); }
      break;
    case 'set-accent':
      try { await api('settings:save', { accent: el.dataset.accent }); } catch (err) { toast(err.message, 'err'); }
      break;
    case 'set-language': {
      const language = el.dataset.language === 'es' ? 'es' : 'en';
      if (S.settings.language === language) break;
      try {
        await api('settings:save', { language });
        // Recarga limpia: la interfaz se vuelve a generar en el idioma elegido.
        location.reload();
      } catch (err) { toast(err.message, 'err'); }
      break;
    }
    case 'toggle-setting': {
      const key = el.dataset.key;
      try {
        await api('settings:save', { [key]: !S.settings[key] });
      } catch (err) { toast(err.message, 'err'); }
      break;
    }
    case 'open-path':
      try { await api('app:openPath', { which: el.dataset.which }); } catch (err) { toast(err.message, 'err'); }
      break;
    case 'export-report':
      try {
        const res = await api('app:exportReport');
        toast(`Informe guardado en ${res.path}`, 'ok', 5200);
      } catch (err) { toast(err.message, 'err'); }
      break;
    case 'export-config':
      try {
        const res = await api('config:export');
        if (res && res.ok && !res.canceled) toast(`Configuración exportada en ${res.path}`, 'ok', 5200);
      } catch (err) { toast(err.message, 'err', 5200); }
      break;
    case 'import-config':
      openConfirm({
        title: '¿Importar una configuración?',
        message: 'Se reemplazarán tus ajustes, ports, biblioteca de juegos e historial por los del archivo elegido. Tus archivos del juego, ports descargados y partidas no se tocan. La configuración actual se conserva como copia de seguridad.',
        confirmLabel: 'Elegir archivo e importar',
        danger: true,
        onConfirm: async () => {
          closeModal();
          try {
            const res = await api('config:import');
            if (res && res.canceled) return;
            S = await api('app:getState');
            UI.keepScroll = true;
            render();
            toast(`Configuración importada: ${res.ports} ports.`, 'ok', 4800);
          } catch (err) { toast(err.message, 'err', 5200); }
        },
      });
      break;
    case 'import-runners':
      try {
        const res = await api('runners:import');
        if (!res.file) {
          toast('No se encontró Data\\runners.json en la carpeta del juego.', 'err', 4800);
        } else if (res.added.length) {
          toast(`Ports importados: ${res.added.join(', ')}.`, 'ok', 5200);
        } else {
          toast(`No hay ports nuevos: los ${res.total} de runners.json ya están en tu lista.`, 'info', 4800);
        }
        S = await api('app:getState');
        UI.keepScroll = true;
        render();
      } catch (err) { toast(err.message, 'err'); }
      break;
    case 'reset-app':
      openConfirm({
        title: '¿Restablecer Paddock?',
        message: 'Se borran la configuración, los ports personalizados y el historial, y se vuelve al estado inicial. Los ports descargados en disco no se borran.',
        confirmLabel: 'Restablecer todo',
        danger: true,
        onConfirm: async () => {
          closeModal();
          try {
            await api('app:reset');
            UI.selectedRunId = null;
            S = await api('app:getState');
            toast('Paddock restablecido.', 'ok');
            go('home');
          } catch (err) { toast(err.message, 'err'); }
        },
      });
      break;
    default:
      break;
  }
}

async function handleEditorAction(action, el) {
  const ed = UI.editor;
  if (!ed) return;
  const data = el.dataset || {};
  switch (action) {
    case 'tab':
      setEditorTab(data.tab || 'general');
      break;
    case 'kb-capture': {
      const kb = ed.keybinds;
      if (!kb || !kb.supported || !kb.installed || kb.error) break;
      const action = data.actionName || '';
      if (!KEYBIND_ACTION_META[action]) break;
      kb.capture = { action };
      refreshEditorBody();
      requestAnimationFrame(() => {
        const row = document.querySelector(`.kb-row[data-kb-action="${action}"]`);
        if (row && row.scrollIntoView) row.scrollIntoView({ block: 'nearest' });
      });
      break;
    }
    case 'kb-cancel': {
      const kb = ed.keybinds;
      if (kb) kb.capture = null;
      refreshEditorBody();
      break;
    }
    case 'kb-remove': {
      const kb = ed.keybinds;
      const action = data.actionName || '';
      const key = String(data.key || '').toLowerCase();
      if (!kb || !KEYBIND_ACTION_META[action]) break;
      kb.keys[action] = (kb.keys[action] || []).filter((k) => String(k).toLowerCase() !== key);
      refreshEditorBody();
      break;
    }
    case 'kb-reset': {
      const kb = ed.keybinds;
      if (!kb || !kb.defaults) break;
      kb.keys = keybindCloneKeys(kb.defaults);
      kb.error = null;
      kb.capture = null;
      kb.warnings = [];
      refreshEditorBody();
      toast('Controles restablecidos a los valores por defecto. Pulsa «Guardar cambios» para aplicarlos.', 'info', 3600);
      break;
    }
    case 'insert-token':
      insertToken(data.token || '');
      break;
    case 'console-mode': {
      ed.form.consoleMode = data.mode || 'arg';
      refreshEditorBody();
      scheduleEditorPreview(20);
      if (ed.form.consoleMode === 'env') {
        const input = document.getElementById('ed-console-env');
        if (input) input.focus();
      }
      break;
    }
    case 'browse-folder': {
      try {
        const res = await api('dialog:portFolder', { portId: ed.portId });
        if (!res.canceled) {
          ed.form.folder = res.folder;
          ed.form.exe = res.found ? (res.exe || '') : '';
          updateEditorFieldDom('ed-folder', ed.form.folder);
          updateEditorFieldDom('ed-exe', ed.form.exe);
          scheduleEditorPreview(30);
          toast(res.found ? 'Carpeta seleccionada y ejecutable detectado.' : 'Carpeta seleccionada. No se reconoció el ejecutable: elígelo con «Examinar…».', res.found ? 'ok' : 'info', 3600);
        }
      } catch (err) { toast(err.message, 'err'); }
      break;
    }
    case 'browse-exe': {
      try {
        const res = await api('dialog:portExe', { folder: ed.form.folder });
        if (!res.canceled) {
          ed.form.exe = res.exe;
          updateEditorFieldDom('ed-exe', res.exe);
          scheduleEditorPreview(30);
        }
      } catch (err) { toast(err.message, 'err'); }
      break;
    }
    case 'browse-workdir': {
      try {
        const res = await api('dialog:pickFolder', { title: t('Elige el directorio de trabajo del port'), defaultPath: ed.form.workDir || ed.form.folder || S.app.portsDir });
        if (!res.canceled) {
          ed.form.workDir = res.path;
          updateEditorFieldDom('ed-workdir', res.path);
          scheduleEditorPreview(30);
        }
      } catch (err) { toast(err.message, 'err'); }
      break;
    }
    case 'browse-savedir': {
      try {
        const res = await api('dialog:pickFolder', { title: t('Elige la carpeta de partidas del port (la que contiene 7952987A\\saves o los archivos SARC…)'), defaultPath: ed.form.saveDir || ed.form.folder || S.app.dataDir });
        if (!res.canceled) {
          ed.form.saveDir = res.path;
          updateEditorFieldDom('ed-savedir', res.path);
        }
      } catch (err) { toast(err.message, 'err'); }
      break;
    }
    case 'add-env': {
      let name = 'NUEVA_VARIABLE';
      let n = 2;
      while (Object.prototype.hasOwnProperty.call(ed.env, name)) {
        name = `NUEVA_VARIABLE_${n}`;
        n += 1;
      }
      ed.env[name] = '';
      refreshEditorBody();
      const rows = document.querySelectorAll('#ed-env-rows .env-row');
      const last = rows[rows.length - 1];
      if (last) {
        const input = last.querySelector('[data-env-name]');
        if (input) { input.focus(); input.select(); }
      }
      break;
    }
    case 'remove-env': {
      const key = data.key;
      if (key !== undefined) {
        delete ed.env[key];
        refreshEditorBody();
        scheduleEditorPreview(20);
      }
      break;
    }
    case 'add-suggestion': {
      const name = data.name || '';
      const value = data.value || '';
      if (name && !Object.prototype.hasOwnProperty.call(ed.env, name)) ed.env[name] = value;
      refreshEditorBody();
      scheduleEditorPreview(20);
      toast(`Variable ${name} añadida. Ajusta su valor a tu gusto.`, 'info', 3000);
      break;
    }
    case 'opt-only-modified': {
      ed.optOnlyModified = data.on === '1';
      refreshEditorBody();
      break;
    }
    case 'opt-reset-all': {
      let removed = 0;
      for (const opt of ed.options) {
        const keys = opt.type === 'mapping' ? (opt.keys || []) : [opt.key];
        for (const k of keys) {
          if (Object.prototype.hasOwnProperty.call(ed.env, k)) {
            delete ed.env[k];
            removed += 1;
          }
        }
      }
      refreshEditorBody();
      scheduleEditorPreview(20);
      if (removed) toast(`Se han restablecido ${removed} variable${removed === 1 ? '' : 's'} de las opciones del port.`, 'info', 3200);
      break;
    }
    case 'opt-toggle': {
      const key = data.key;
      const opt = ed.options.find((o) => optionId(o) === key);
      if (!opt) break;
      if (optionIsOn(opt, ed.env)) ed.env[key] = String(opt.offValue != null ? opt.offValue : '0');
      else ed.env[key] = String(opt.onValue != null ? opt.onValue : '1');
      refreshEditorBody();
      scheduleEditorPreview(20);
      break;
    }
    case 'opt-reset': {
      const key = data.key;
      if (key !== undefined) {
        const opt = ed.options.find((o) => optionId(o) === key);
        const keys = opt && opt.type === 'mapping' ? (opt.keys || []) : [key];
        for (const k of keys) delete ed.env[k];
        refreshEditorBody();
        scheduleEditorPreview(20);
      }
      break;
    }
    case 'opt-browse': {
      const key = data.key;
      try {
        const current = ed.env[key] || '';
        const res = await api('dialog:pickFolder', { title: t('Elige una carpeta'), defaultPath: current || ed.form.folder || S.app.portsDir });
        if (!res.canceled) {
          ed.env[key] = res.path;
          refreshEditorBody();
          scheduleEditorPreview(20);
        }
      } catch (err) { toast(err.message, 'err'); }
      break;
    }
    case 'apply-preset':
      applyPreset(Number(data.index));
      break;
    case 'clear-preset':
      clearPreset();
      break;
    case 'clear-preset-args':
      ed.form.presetArgs = '';
      ed.form.presetApplied = '';
      refreshEditorBody();
      scheduleEditorPreview(20);
      break;
    case 'restore': {
      const id = ed.portId;
      closeModal();
      if (id) handleAction('restore-port', { dataset: { id } });
      break;
    }
    case 'close-and': {
      const actionName = data.action;
      const id = data.id;
      closeModal();
      if (actionName) handleAction(actionName, { dataset: { id: id || '' } });
      break;
    }
    case 'save':
      saveEditor();
      break;
    default:
      break;
  }
}

async function handleModalAction(action, el) {
  switch (action) {
    case 'close':
      modalCancel();
      break;
    case 'confirm': {
      const cb = UI.modal && UI.modal.onConfirm;
      // El modal se cierra siempre antes de ejecutar la confirmación: si no,
      // acciones como «Lanzar ahora» dejaban el diálogo abierto encima del juego.
      closeModal();
      if (cb) {
        try {
          await cb();
        } catch (err) {
          toastError((err && err.message) || String(err));
        }
      }
      break;
    }
    case 'edit-port':
      closeModal();
      openPortEditor(el.dataset.id);
      break;
    case 'go-settings':
      closeModal();
      go('settings');
      break;
    case 'mod-open-home': {
      const url = el.dataset.url || '';
      if (/^https:\/\//i.test(url)) {
        try { await api('shell:openExternal', { url }); } catch (err) { toast(err.message || 'No se pudo abrir el enlace.', 'err', 4200); }
      }
      break;
    }
    case 'mod-install': {
      const modId = el.dataset.id || '';
      const portId = UI.mods.portId;
      closeModal();
      openModInstallConfirm(portId, modId);
      break;
    }
    case 'mod-adopt': {
      const modId = el.dataset.id || '';
      closeModal();
      await adoptLibraryModFromUi(modId);
      break;
    }
    case 'copy-build': {
      try {
        await navigator.clipboard.writeText(el.dataset.text || '');
        toast('Comandos copiados al portapapeles.', 'ok');
      } catch { toast('No se pudo copiar.', 'err'); }
      break;
    }
    case 'import-select': {
      const st = UI.saves.import;
      if (st) {
        st.selectedId = el.dataset.id;
        renderImportModal();
      }
      break;
    }
    case 'import-browse': {
      const st = UI.saves.import;
      if (!st) break;
      try {
        const res = await api('dialog:pickFolder', { title: t('Elige la carpeta con tus partidas (o una copia de seguridad)'), defaultPath: S.game.folder || S.app.home });
        if (!res.canceled) {
          const info = await api('saves:inspectSource', { path: res.path });
          if (info.ok) {
            st.custom = {
              id: 'custom', kind: 'external', label: 'Carpeta elegida', detail: res.path,
              savesDir: info.path, slots: info.slots, files: info.files, bytes: info.bytes, newest: info.newest,
            };
            st.selectedId = 'custom';
            renderImportModal();
          } else {
            toast(info.error || 'No se encontraron partidas en esa carpeta.', 'err', 4600);
          }
        }
      } catch (err) {
        toast(err.message, 'err', 4600);
      }
      break;
    }
    case 'import-confirm': {
      const st = UI.saves.import;
      const src = currentImportSource();
      if (!st || !src || st.busy) break;
      if (S.activeRun) { toast('Cierra el juego antes de importar partidas.', 'err', 4200); break; }
      st.busy = true;
      renderImportModal();
      try {
        const target = UI.saves.data.ports.find((p) => p.portId === st.portId);
        const res = await api('saves:import', { portId: st.portId, sourcePath: src.savesDir || src.path, sourceLabel: src.label || '' });
        // Solo se cierra si el modal de importación sigue siendo el actual.
        if (UI.saves.import === st) UI.saves.import = null;
        if (UI.modal && UI.modal.type === 'import') closeModal();
        toast(`Partida importada en ${target ? target.name : 'el port'}: ${res.slots} ranura${res.slots === 1 ? '' : 's'} y ${res.files} archivos.${res.backup ? ' Se guardó una copia de las partidas anteriores.' : ''}`, 'ok', 5400);
        await loadSavesOverview(true);
      } catch (err) {
        if (UI.saves.import !== st) break;
        st.busy = false;
        renderImportModal();
        toast(err.message, 'err', 5600);
      }
      break;
    }
    case 'backup-restore': {
      const st = UI.saves.backups;
      if (!st) break;
      if (S.activeRun) { toast('Cierra el juego antes de restaurar partidas.', 'err', 4200); break; }
      const backupId = el.dataset.id;
      const target = UI.saves.data.ports.find((p) => p.portId === st.portId);
      const src = st.items.find((b) => b.id === backupId);
      openConfirm({
        title: '¿Restaurar esta copia de seguridad?',
        message: `Se copiarán las partidas de <strong>${esc((src && src.note) || backupId)}</strong> (${src ? src.slots : 0} ranuras, ${src ? src.files : 0} archivos) en <strong>${esc(target ? target.name : 'el port')}</strong>.${target && target.files ? ' Antes se guardará una copia automática de las partidas actuales.' : ''}`,
        confirmLabel: 'Restaurar copia',
        onConfirm: async () => {
          closeModal();
          try {
            const res = await api('saves:restore', { portId: st.portId, backupId });
            toast(`Partidas restauradas en ${target ? target.name : 'el port'}: ${res.slots} ranura${res.slots === 1 ? '' : 's'} y ${res.files} archivos.`, 'ok', 5200);
            await loadSavesOverview(true);
          } catch (err) {
            toast(err.message, 'err', 5200);
          }
        },
      });
      break;
    }
    case 'backup-delete': {
      const st = UI.saves.backups;
      if (!st) break;
      const backupId = el.dataset.id;
      const target = UI.saves.data.ports.find((p) => p.portId === st.portId);
      openConfirm({
        title: '¿Eliminar esta copia de seguridad?',
        message: `Se borrará la copia <strong>${esc(backupId)}</strong> de ${esc(target ? target.name : 'el port')}. Las partidas actuales del port no se tocan.`,
        confirmLabel: 'Eliminar copia',
        danger: true,
        onConfirm: async () => {
          closeModal();
          try {
            await api('saves:deleteBackup', { portId: st.portId, backupId });
            toast('Copia eliminada.', 'ok');
            await loadSavesOverview(true);
            await openBackupsModal(st.portId);
          } catch (err) {
            toast(err.message, 'err', 4600);
          }
        },
      });
      break;
    }
    case 'backup-now': {
      const st = UI.saves.backups;
      if (!st) break;
      if (S.activeRun) { toast('Cierra el juego antes de copiar partidas.', 'err', 4200); break; }
      try {
        const res = await api('saves:backup', { portId: st.portId });
        toast(`Copia de seguridad creada (${res.backup.slots} ranura${res.backup.slots === 1 ? '' : 's'}).`, 'ok', 3600);
        await loadSavesOverview(true);
        await openBackupsModal(st.portId);
      } catch (err) {
        toast(err.message, 'err', 4600);
      }
      break;
    }
    default:
      break;
  }
}

/* --------------------------------------------------------------------------
   Eventos
   -------------------------------------------------------------------------- */
// Ayuda contextual del inspector del editor de configuración al pasar el
// cursor o enfocar un ajuste, campo, preset o control.
document.addEventListener('pointerover', (event) => {
  if (!UI.editor) return;
  const target = event.target instanceof Element ? event.target.closest('[data-ed-help-title]') : null;
  if (target) {
    updateEditorInspectorHelpFrom(target);
    return;
  }
  if (event.target instanceof Element && event.target.closest('#ed-insp-help')) return;
  resetEditorInspectorHelp();
});

document.addEventListener('focusin', (event) => {
  if (!UI.editor) return;
  const target = event.target instanceof Element ? event.target.closest('[data-ed-help-title]') : null;
  if (target) updateEditorInspectorHelpFrom(target);
});

// Si había un repintado pendiente mientras se escribía, se aplica al salir del campo.
document.addEventListener('focusout', () => {
  if (!UI.pendingStateRender) return;
  setTimeout(() => {
    if (!UI.pendingStateRender || isEditingInView()) return;
    UI.pendingStateRender = false;
    UI.keepScroll = true;
    render();
  }, 180);
});

// Captura de botones del ratón (Mouse1..Mouse5) mientras se asigna una tecla.
document.addEventListener('mousedown', (event) => {
  const kb = UI.editor && UI.editor.keybinds;
  const capture = kb && kb.capture;
  if (!capture) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  // Los botones de la interfaz (Cancelar, chips, pestañas, cabecera, pie) y el fondo del modal siguen funcionando con normalidad.
  if (target.matches('[data-modal-backdrop]')) return;
  if (target.closest('button, a, input, select, textarea, [data-action], [data-ed-action], [data-modal-action]')) return;
  const map = ['Mouse1', 'Mouse3', 'Mouse2', 'Mouse4', 'Mouse5'];
  const token = map[event.button];
  if (!token) return;
  event.preventDefault();
  event.stopPropagation();
  keybindApplyCapture(capture.action, token);
}, true);

document.addEventListener('click', (event) => {
  const modalBackdrop = event.target.closest('[data-modal-backdrop]');
  if (modalBackdrop && event.target === modalBackdrop) {
    modalCancel();
    return;
  }
  const modalActionEl = event.target.closest('[data-modal-action]');
  if (modalActionEl) {
    event.preventDefault();
    runSafe(() => handleModalAction(modalActionEl.dataset.modalAction, modalActionEl));
    return;
  }
  const edActionEl = event.target.closest('[data-ed-action]');
  if (edActionEl) {
    event.preventDefault();
    runSafe(() => handleEditorAction(edActionEl.dataset.edAction, edActionEl));
    return;
  }
  const navEl = event.target.closest('[data-nav]');
  if (navEl) {
    runSafe(() => go(navEl.dataset.nav));
    return;
  }
  const actionEl = event.target.closest('[data-action]');
  if (actionEl) {
    event.preventDefault();
    runSafe(() => handleAction(actionEl.dataset.action, actionEl, event));
  }
});

const NAV_SHORTCUTS = ['home', 'ports', 'catalog', 'mods', 'pc', 'portwatch', 'saves', 'history', 'settings'];

document.addEventListener('keydown', (event) => {
  // Captura de teclas para la pestaña Controles del editor de ports.
  if (UI.editor && UI.editor.keybinds && UI.editor.keybinds.capture) {
    handleKeybindCaptureKey(event);
    return;
  }
  // Atajos: Ctrl+1..9 salta entre secciones; Ctrl+F enfoca la búsqueda.
  const mod = event.ctrlKey || event.metaKey;
  if (mod && !event.altKey && !event.shiftKey && /^[1-9]$/.test(event.key)) {
    event.preventDefault();
    if (UI.modal) {
      modalCancel();
      // Si sigue habiendo un modal (p. ej. confirmar descarte de cambios sin
      // guardar), no se navega: el usuario debe decidir primero.
      if (UI.modal) return;
    }
    go(NAV_SHORTCUTS[Number(event.key) - 1]);
    return;
  }
  if (mod && !event.altKey && (event.key === 'f' || event.key === 'F')) {
    if (UI.modal) {
      const modalSearch = document.querySelector('#modal-root input[type="search"], #modal-root input[id*="search"]');
      if (modalSearch) { event.preventDefault(); modalSearch.focus(); if (modalSearch.select) modalSearch.select(); }
      return;
    }
    event.preventDefault();
    if (UI.view !== 'catalog') go('catalog');
    const search = document.getElementById('catalog-search');
    if (search) { search.focus(); if (search.select) search.select(); }
    return;
  }
  if (event.key === 'Escape') {
    if (UI.modal) {
      event.preventDefault();
      modalCancel();
      return;
    }
  }
  if (event.key === 'Tab' && UI.modal) {
    const root = document.getElementById('modal-root');
    const items = root
      ? [...root.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((el) => el.offsetParent !== null || el === document.activeElement)
      : [];
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !root.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !root.contains(active))) {
      event.preventDefault();
      first.focus();
    }
    return;
  }
  if (!UI.modal && (event.key === 'Enter' || event.key === ' ') && event.target && event.target.matches && event.target.matches('[role="button"][data-action]')) {
    event.preventDefault();
    event.target.click();
  }
});

document.addEventListener('input', (event) => {
  const target = event.target;
  if (target && target.id === 'catalog-search') {
    if (!UI.catalog) UI.catalog = { query: '', filter: 'all' };
    UI.catalog.query = target.value;
    updateCatalogDom();
    return;
  }
  if (target && target.id === 'mods-search') {
    UI.mods.query = target.value;
    updateModsLibraryDom();
    return;
  }
  if (!UI.editor) return;
  if (target.id === 'ed-opt-search') {
    UI.editor.optQuery = target.value;
    applyOptionsFilter();
    return;
  }
  const field = target.closest('[data-ed-field]');
  if (field) {
    UI.editor.form[field.dataset.edField] = field.value;
    updateEditorDirtyIndicator();
    updateEditorStatsDom();
    scheduleEditorPreview(180);
    return;
  }
  const optInput = target.closest('[data-opt-input]');
  if (optInput) {
    const key = optInput.dataset.optInput;
    if (optInput.value === '') delete UI.editor.env[key];
    else UI.editor.env[key] = optInput.value;
    toggleOptionResetButton(key);
    updateEditorDirtyIndicator();
    updateEditorStatsDom();
    scheduleEditorPreview(180);
    return;
  }
  const envValue = target.closest('[data-env-value]');
  if (envValue) {
    const row = envValue.closest('.env-row');
    if (row) {
      UI.editor.env[row.dataset.envKey] = envValue.value;
      updateEditorDirtyIndicator();
      scheduleEditorPreview(180);
    }
  }
});

document.addEventListener('change', (event) => {
  const target = event.target;
  const pcControl = target.closest('[data-pc-control]');
  if (pcControl) {
    if (!S.advisor || !S.advisor.ready) return;
    if (!UI.pc.options) UI.pc.options = { ...S.advisor.recommended };
    const key = pcControl.dataset.pcControl;
    UI.pc.options[key] = key === 'rt' ? pcControl.value === 'true' : pcControl.value;
    UI.pc.results = null;
    UI.pc.fgResults = null;
    UI.pc.error = null;
    fetchEstimates();
    return;
  }
  if (!UI.editor) return;
  const optSelect = target.closest('[data-opt-select]');
  if (optSelect) {
    const key = optSelect.dataset.optSelect;
    const opt = UI.editor.options.find((o) => optionId(o) === key);
    if (opt && opt.type === 'mapping') {
      for (const envKey of (opt.keys || [])) delete UI.editor.env[envKey];
      const choice = (opt.choices || []).find(([v]) => String(v) === optSelect.value);
      if (choice && choice[2]) {
        for (const [envKey, envVal] of Object.entries(choice[2])) UI.editor.env[envKey] = envVal;
      }
    } else if (optSelect.value === '') {
      delete UI.editor.env[key];
    } else {
      UI.editor.env[key] = optSelect.value;
    }
    // Repinta el cuerpo para actualizar botón de reset, chip, contadores y
    // filtro «Solo modificados» (también en opciones con varias variables).
    refreshEditorBody();
    scheduleEditorPreview(30);
    return;
  }
  const envName = target.closest('[data-env-name]');
  if (envName) {
    const row = envName.closest('.env-row');
    const ed = UI.editor;
    if (!row) return;
    const oldKey = row.dataset.envKey;
    const newKey = envName.value.trim();
    if (!newKey || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(newKey)) {
      toast('Nombre de variable inválido: usa letras, números y guion bajo, y no empieces por un número.', 'err', 4200);
      envName.value = oldKey;
      return;
    }
    if (newKey !== oldKey) {
      if (Object.prototype.hasOwnProperty.call(ed.env, newKey)) {
        toast(`Ya existe una variable llamada ${newKey}.`, 'err');
        envName.value = oldKey;
        return;
      }
      const val = row.querySelector('[data-env-value]').value;
      const rebuilt = {};
      for (const [k, v] of Object.entries(ed.env)) {
        if (k === oldKey) rebuilt[newKey] = val;
        else rebuilt[k] = v;
      }
      ed.env = rebuilt;
      // Actualiza solo esta fila (no se reconstruye el cuerpo: si el clic iba
      // a un botón del cuerpo, el primer clic se perdería).
      row.dataset.envKey = newKey;
      const removeBtn = row.querySelector('[data-ed-action="remove-env"]');
      if (removeBtn) removeBtn.dataset.key = newKey;
      const valInput = row.querySelector('[data-env-value]');
      if (valInput) valInput.setAttribute('aria-label', `Valor de ${newKey}`);
      scheduleEditorPreview(30);
    }
  }
});

// Si la imagen real de un port no carga, se muestra su monograma de reserva.
document.addEventListener('error', (event) => {
  const target = event.target;
  if (target && target.tagName === 'IMG' && target.classList.contains('port-icon-img')) {
    const box = target.closest('.mono-badge');
    if (box) box.classList.add('img-failed');
  }
}, true);

API.onEvent((ev) => {
  if (!ev || typeof ev !== 'object') return;
  if (ev.type === 'mods:progress') {
    const b = UI.mods && UI.mods.busy;
    if (b) {
      if (ev.message) b.message = `${ev.name && ev.name !== b.title ? `${ev.name} · ` : ''}${ev.message}`;
      if (Number.isFinite(ev.percent)) b.percent = ev.percent;
      const box = document.getElementById('mods-busy');
      if (box) {
        const txt = box.querySelector('[data-mods-busy-text]');
        if (txt) txt.textContent = `${b.message || ''}${b.percent != null ? ` · ${b.percent}%` : ''}`;
        const bar = box.querySelector('.mods-progress span');
        if (bar) bar.style.width = `${b.percent == null ? 30 : Math.max(0, Math.min(100, b.percent))}%`;
      }
    }
    return;
  }
  if (ev.type === 'state') {
    if (!S) {
      // El estado real puede llegar antes de que termine el primer getState:
      // se guarda para que init() no lo pise con el estado optimista.
      UI.earlyState = ev.state;
      return;
    }
    S = ev.state;
    if (isEditingInView()) {
      // No repintar mientras el usuario escribe (perdería el foco o lo tecleado).
      UI.pendingStateRender = true;
      return;
    }
    UI.keepScroll = true;
    render();
    return;
  }
  if (ev.type === 'window:state') {
    updateWinMaxButton(Boolean(ev.maximized));
    return;
  }
  if (ev.type === 'portwatch:state') {
    if (!S || !ev.portwatch) return;
    S.portwatch = ev.portwatch;
    if (UI.view === 'portwatch') {
      if (isEditingInView()) {
        UI.pendingStateRender = true;
      } else {
        UI.keepScroll = true;
        render();
      }
    }
    return;
  }
  if (ev.type === 'updates:state') {
    if (!S) return;
    S.updates = { ...(S.updates || {}), ...(ev.updates || {}) };
    if (ev.ports) {
      for (const [id, upd] of Object.entries(ev.ports)) {
        const p = portById(id);
        if (p) p.update = upd;
      }
    }
    if (['home', 'ports', 'catalog'].includes(UI.view)) {
      if (isEditingInView()) {
        UI.pendingStateRender = true;
      } else {
        UI.keepScroll = true;
        render();
      }
    }
    return;
  }
  if (ev.type === 'install:progress') {
    const { portId, phase, message, percent, received, total } = ev;
    if (!portId || !UI.installing.has(portId)) return;
    if (phase === 'error') {
      UI.installErrors[portId] = message || 'Error durante la instalación.';
      delete UI.installProgress[portId];
    } else {
      UI.installProgress[portId] = { phase, message, percent, received, total };
    }
    const box = document.getElementById(`install-${portId}`);
    if (box) {
      const wrapper = box.parentElement;
      if (wrapper) {
        const tmp = document.createElement('div');
        tmp.innerHTML = renderInstallBox(portId);
        const fresh = tmp.firstElementChild;
        if (fresh) box.replaceWith(fresh);
      }
    }
    updateGlobalInstallDock();
    return;
  }
  if (ev.type === 'run:ended') {
    const entry = ev.entry || {};
    const info = statusInfo(entry.status);
    toast(`Sesión de ${entry.portName || 'el juego'} ${info.label.toLowerCase()} · ${fmtDuration(entry.durationSec || 0)}`, entry.status === 'error' ? 'err' : 'ok', 5000);
    if (UI.view === 'history') refreshLog();
  }
});

/* --------------------------------------------------------------------------
   Reloj de sesiones en curso + arranque
   -------------------------------------------------------------------------- */
function tickClocks() {
  const now = Date.now();
  document.querySelectorAll('[data-since]').forEach((el) => {
    const start = Date.parse(el.dataset.since);
    if (Number.isNaN(start)) return;
    el.textContent = fmtClock((now - start) / 1000);
  });
}

async function init() {
  if (API.trace) API.trace('init.begin');
  initWindowControls();
  document.querySelectorAll('[data-icon]').forEach((el) => {
    el.innerHTML = icon(el.dataset.icon);
  });
  try {
    const loaded = await api('app:getState');
    S = UI.earlyState || loaded;
    UI.earlyState = null;
  } catch (err) {
    if (UI.earlyState) {
      S = UI.earlyState;
      UI.earlyState = null;
    } else {
      const view = document.getElementById('view');
      view.innerHTML = `<div class="empty-state">${icon('alert')}<strong>No se pudo iniciar Paddock</strong><span>${esc(err.message)}</span></div>`;
      if (window.PaddockI18n) {
        window.PaddockI18n.setLanguage('en');
        window.PaddockI18n.localizeTree(view);
      }
      return;
    }
  }
  if (API.trace) API.trace('init.state_loaded');
  applyTheme();
  renderChrome();
  render();
  if (API.trace) API.trace('init.first_render');
  if (UI.view === 'history') startLogPolling();
  setInterval(tickClocks, 1000);
  tickClocks();
}

init();
