'use strict';

/**
 * Asesor de ports: ordena los ports según el hardware del equipo y estima FPS.
 *
 * Las estimaciones principales son SIEMPRE de fotogramas reales (sin Frame
 * Generation). El Frame Generation se simula aparte: añade fotogramas
 * mostrados, no rendimiento real. Calibración de referencia: benchmark público
 * de VODKA v0.4.0 (RTX 3070 8 GB + Ryzen 5 7600, perfil Series S, 1080p,
 * DLSS Calidad, RT activado, FG desactivado → ~40 fps de mediana global).
 */

const { CATALOG, CATALOG_BY_ID } = require('./catalog');
const portwatch = require('./portwatch');

const DEFAULT_WIN = {
  perf: { nvidia: 1.0, amd: 1.0, intel: 1.0 },
  baseFps: 21,
  vendors: ['nvidia', 'amd', 'intel'],
  vramMin: 8,
  vramRec: 12,
  rt: false,
  rtCost: 1,
  upscalers: ['dlss', 'fsr', 'xess'],
  frameGen: ['dlssfg', 'fsrfg', 'xessfg'],
  mfgLegacy: false,
  maturity: 0.6,
  ease: 0.7,
  highlights: [],
  cautions: [],
};

const VENDOR_LABEL = { nvidia: 'NVIDIA', amd: 'AMD', intel: 'Intel', other: 'tu GPU' };
const UPSCALER_LABEL = { native: 'Nativo', dlss: 'DLSS', fsr: 'FSR', xess: 'XeSS' };
const FG_LABEL = { dlssfg: 'DLSS Frame Generation', fsrfg: 'FSR Frame Generation', xessfg: 'XeSS Frame Generation' };
// Ganancia del reescalado sobre la resolución nativa (más conservadora que el
// cociente teórico de píxeles).
const UPSCALE_FACTORS = { quality: 1.3, balanced: 1.42, performance: 1.56, ultra: 1.7 };
const CONSOLE_FACTORS = { 'series-s': 1.3, 'series-x': 1.0 };
const RES_FACTORS = { '1080p': 1.32, '1440p': 1.0, '4k': 0.56 };
// Fotogramas mostrados por fotograma real según el multiplicador de FG.
const FG_FACTORS = { '2x': 1.85, '3x': 2.55, '4x': 3.1 };
// Coste de renderizado de activar Frame Generation (aprox. 7% menos de base).
const FG_COST = 0.93;
const MAX_BASE_FPS = 27; // techo de referencia del catálogo (CGBJ)
const FG_MODES = ['auto', 'dlss', 'fsr', 'xess'];
const FG_MULTS = ['2x', '3x', '4x'];

/**
 * Pesos del ranking para tu PC (suman 100). La nota final es la media
 * ponderada de los factores con datos; los que no tienen dato (p. ej.
 * fidelidad de un port que PortWatch Lab aún no mide) no cuentan y se marcan
 * como «sin datos» en el desglose. Estar instalado no suma puntos: solo
 * desempata.
 */
const RANK_WEIGHTS = {
  rendimiento: 32,
  fidelidad: 16,
  estabilidad: 12,
  memoria: 13,
  probadores: 7,
  calidad: 15,
  compatibilidad: 5,
};
const RANK_TARGET_FPS = 60; // 60 fps reales equivalen a 100 en rendimiento
const RANK_TESTER_REF = 400; // confianza máxima a partir de ~400 probadores
const RANK_CRASH_ZERO_AT = 2; // 2 fallos/hora equivalen a 0 en estabilidad
const RANK_NEUTRAL_NO_DATA = { memoria: 80, calidad: 60 };

function winProfile(port) {
  const cat = port && port.catalogId ? CATALOG_BY_ID[port.catalogId] : null;
  const raw = (port && port.win) || (cat && cat.win);
  if (!raw) return { ...DEFAULT_WIN, generic: true };
  const merged = {
    ...DEFAULT_WIN,
    ...raw,
    perf: { ...DEFAULT_WIN.perf, ...(raw.perf || {}) },
    generic: false,
  };
  // Un `win` personalizado con tipos raros no debe romper el ranking (NaN /
  // TypeError en .includes): se sanean los campos que se usan.
  if (!Number.isFinite(Number(merged.baseFps)) || Number(merged.baseFps) <= 0) merged.baseFps = DEFAULT_WIN.baseFps;
  else merged.baseFps = Number(merged.baseFps);
  for (const key of ['vendors', 'upscalers', 'frameGen']) {
    if (!Array.isArray(merged[key])) merged[key] = DEFAULT_WIN[key];
  }
  for (const vendor of ['nvidia', 'amd', 'intel']) {
    if (!Number.isFinite(Number(merged.perf[vendor]))) merged.perf[vendor] = DEFAULT_WIN.perf[vendor];
  }
  return merged;
}

/** Factor de CPU según hilos lógicos (los ports también limitan por CPU). */
function cpuFactor(hw) {
  const cpu = hw && hw.cpu;
  if (!cpu || !cpu.threads) return 1;
  const threads = Number(cpu.threads) || 8;
  if (threads >= 28) return 1.12;
  if (threads >= 24) return 1.09;
  if (threads >= 20) return 1.06;
  if (threads >= 16) return 1.02;
  if (threads >= 12) return 0.95;
  if (threads >= 8) return 0.88;
  return 0.8;
}

function gradeLabel(score) {
  if (score >= 85) return 'Excelente opción';
  if (score >= 70) return 'Muy buena opción';
  if (score >= 55) return 'Opción válida';
  return 'Último recurso';
}

/** Opciones recomendadas para este equipo (sin Frame Generation: FPS reales). */
function recommendOptions(hw) {
  const gpu = (hw && hw.gpu) || {};
  const vram = Number(gpu.vramGb) || 0;
  const vendor = gpu.vendor || 'other';
  const display = (hw && hw.display) || { width: 2560, height: 1440 };
  const longSide = Math.max(Number(display.width) || 0, Number(display.height) || 0);
  const resolution = longSide >= 3000 ? '4k' : longSide >= 2000 ? '1440p' : '1080p';
  const consoleId = vram >= 12 ? 'series-x' : 'series-s';
  let upscaler = 'native';
  if (vendor === 'nvidia') upscaler = gpu.rayTracing ? 'dlss' : 'fsr';
  else if (vendor === 'amd') upscaler = 'fsr';
  else if (vendor === 'intel') upscaler = 'xess';
  const quality = vram >= 12 ? 'quality' : 'balanced';
  return {
    console: consoleId,
    rt: Boolean(gpu.rayTracing && vram >= 10),
    upscaler,
    quality,
    resolution,
    fg: false,
    fgMode: 'auto',
    fgMult: '2x',
  };
}

/** ¿Puede este port usar Frame Generation con esta GPU? */
function frameGenSupport(win, gpu, vendor) {
  const dlss = vendor === 'nvidia'
    && win.frameGen.includes('dlssfg')
    && (Boolean(gpu.dlssFg) || (Boolean(gpu.rayTracing) && Boolean(win.mfgLegacy)));
  const fsr = win.frameGen.includes('fsrfg') && Boolean(gpu.fsrFg);
  const xess = vendor === 'intel' && win.frameGen.includes('xessfg') && Boolean(gpu.xessFg);
  return { dlss, fsr, xess, any: dlss || fsr || xess, mfg: Boolean(dlss && gpu.mfg) };
}

/** Motivo por el que un port no tiene ningún Frame Generation disponible. */
function fgUnavailableReason(win, gpu) {
  if (!win.frameGen || !win.frameGen.length) return 'Este port no soporta Frame Generation.';
  const gpuHasAny = Boolean((gpu.dlssFg || gpu.fsrFg || gpu.xessFg) || (gpu.rayTracing && win.mfgLegacy));
  if (!gpuHasAny) return 'Tu GPU no admite Frame Generation en este port.';
  return 'Frame Generation no está disponible con este port y tu GPU.';
}

/**
 * Resuelve el Frame Generation efectivo para un port y una GPU.
 * @returns {{type: string|null, label: string, mult: number, factor: number, notes: string[]}}
 */
function resolveFrameGen(win, gpu, vendor, fgMode = 'auto', fgMult = '2x') {
  const notes = [];
  const support = frameGenSupport(win, gpu, vendor);
  let mode = FG_MODES.includes(fgMode) ? fgMode : 'auto';
  let mult = FG_MULTS.includes(fgMult) ? fgMult : '2x';
  if (mode === 'auto') {
    if (support.dlss) mode = 'dlss';
    else if (support.fsr) mode = 'fsr';
    else if (support.xess) mode = 'xess';
    else return { type: null, label: '', mult: 2, factor: 1, notes: [fgUnavailableReason(win, gpu)] };
  } else if (!support[mode]) {
    const wanted = mode === 'dlss' ? 'DLSS Frame Generation' : mode === 'fsr' ? 'FSR Frame Generation' : 'XeSS Frame Generation';
    const why = mode === 'dlss' && vendor !== 'nvidia' ? 'requiere una GPU NVIDIA RTX'
      : mode === 'xess' && vendor !== 'intel' ? 'requiere una GPU Intel'
        : mode === 'dlss' && !win.frameGen.includes('dlssfg') ? 'este port no lo soporta'
          : mode === 'fsr' && !win.frameGen.includes('fsrfg') ? 'este port no lo soporta'
            : mode === 'xess' && !win.frameGen.includes('xessfg') ? 'este port no lo soporta'
              : mode === 'dlss' && gpu.rayTracing && win.mfgLegacy ? 'tu GPU no lo admite'
                : 'tu GPU no lo admite';
    return { type: null, label: '', mult: 2, factor: 1, notes: [`${wanted} no está disponible: ${why}.`] };
  }
  if (mode === 'dlss') {
    if (mult !== '2x' && !gpu.mfg) {
      notes.push(`Multi Frame Generation ${mult} solo está disponible en RTX 50; se estima DLSS FG 2x.`);
      mult = '2x';
    }
    const n = Number(mult[0]) || 2;
    return { type: 'dlssfg', label: n > 2 ? `DLSS MFG ${n}x` : 'DLSS FG 2x', mult: n, factor: FG_FACTORS[`${n}x`] || FG_FACTORS['2x'], notes };
  }
  if (mode === 'fsr') {
    if (mult !== '2x') notes.push('FSR Frame Generation solo genera 2x; se estima 2x.');
    return { type: 'fsrfg', label: 'FSR FG 2x', mult: 2, factor: 1.78, notes };
  }
  if (mult !== '2x') notes.push('XeSS Frame Generation solo genera 2x; se estima 2x.');
  return { type: 'xessfg', label: 'XeSS FG 2x', mult: 2, factor: 1.72, notes };
}

/**
 * Estima los FPS de un port con las opciones dadas.
 * Si `options.fg` es falso (por defecto), `fps` son fotogramas reales sin Frame
 * Generation. Si es verdadero, `rawFps` sigue siendo el rendimiento real y
 * `fps`/`fgFps` son los fotogramas mostrados con FG.
 */
function estimateFps(port, hw, options = {}) {
  const gpu = (hw && hw.gpu) || { vendor: 'other', perfFactor: 1, vramGb: 0, rayTracing: false, dlssFg: false, mfg: false, fsrFg: false, xessFg: false };
  const win = winProfile(port);
  const vendor = gpu.vendor || 'other';
  const notes = [];
  const opts = {
    console: options.console === 'series-s' ? 'series-s' : 'series-x',
    rt: Boolean(options.rt),
    upscaler: ['native', 'dlss', 'fsr', 'xess'].includes(options.upscaler) ? options.upscaler : 'native',
    quality: ['quality', 'balanced', 'performance', 'ultra'].includes(options.quality) ? options.quality : 'quality',
    resolution: ['1080p', '1440p', '4k'].includes(options.resolution) ? options.resolution : '1440p',
    fg: Boolean(options.fg),
    fgMode: FG_MODES.includes(options.fgMode) ? options.fgMode : 'auto',
    fgMult: FG_MULTS.includes(options.fgMult) ? options.fgMult : '2x',
  };

  const vendorPerf = win.perf[vendor] !== undefined ? win.perf[vendor] : 0.8;
  if (!win.vendors.includes(vendor) && !win.generic) {
    notes.push(`No está optimizado para ${VENDOR_LABEL[vendor] || 'tu GPU'}: puede funcionar, pero rinde menos.`);
  }

  // Trazado de rayos
  let rtEffective = false;
  let rtFactor = 1;
  if (opts.rt) {
    if (win.rt && gpu.rayTracing) {
      rtEffective = true;
      rtFactor = win.rtCost || 0.72;
    } else if (!gpu.rayTracing) {
      notes.push('Tu GPU no tiene trazado de rayos por hardware: se estima sin RT.');
    } else {
      notes.push(`${port.name} no ofrece trazado de rayos: se estima sin RT.`);
    }
  }

  // Reescalado
  let upscalerEffective = 'native';
  let upFactor = 1;
  if (opts.upscaler !== 'native') {
    const label = UPSCALER_LABEL[opts.upscaler];
    const portSupports = win.upscalers.includes(opts.upscaler);
    const gpuSupports = opts.upscaler === 'dlss'
      ? (vendor === 'nvidia' && Boolean(gpu.rayTracing))
      : opts.upscaler === 'fsr' ? vendor !== 'other' : opts.upscaler === 'xess' ? (vendor === 'intel' || vendor === 'amd' || vendor === 'nvidia') : false;
    if (portSupports && gpuSupports) {
      upscalerEffective = opts.upscaler;
      upFactor = UPSCALE_FACTORS[opts.quality];
    } else if (!portSupports) {
      notes.push(`${port.name} no soporta ${label}: se estima a resolución nativa.`);
    } else {
      notes.push(`${label} no está disponible en tu GPU: se estima a resolución nativa.`);
    }
  }

  // Frame Generation (solo si se pide expresamente)
  let fg = null;
  if (opts.fg) {
    fg = resolveFrameGen(win, gpu, vendor, opts.fgMode, opts.fgMult);
    for (const n of fg.notes) notes.push(n);
    if (!fg.type) fg = null;
  }

  const raw = win.baseFps
    * (Number(gpu.perfFactor) || 1)
    * vendorPerf
    * CONSOLE_FACTORS[opts.console]
    * rtFactor
    * upFactor
    * RES_FACTORS[opts.resolution]
    * cpuFactor(hw)
    * (fg ? FG_COST : 1);
  const rawFps = Math.max(1, Math.round(raw));
  const fgFps = fg ? Math.max(rawFps, Math.round(rawFps * fg.factor)) : null;
  if (fg) {
    notes.unshift(`Con ${fg.label}: ${rawFps} fps reales → ${fgFps} fps mostrados (el FG añade un ~7% de coste de renderizado). Los fotogramas generados dan fluidez, pero no reducen la latencia ni aumentan el rendimiento real.`);
  }

  return {
    portId: port.id,
    fps: fg ? fgFps : rawFps,
    rawFps,
    fgFps,
    fgLabel: fg ? fg.label : null,
    fgMult: fg ? fg.mult : null,
    notes,
    effective: {
      console: opts.console,
      rt: rtEffective,
      upscaler: upscalerEffective,
      quality: opts.quality,
      resolution: opts.resolution,
      fg: fg ? fg.type : null,
      fgLabel: fg ? fg.label : null,
      fgMult: fg ? fg.mult : null,
    },
  };
}

const QUALITY_LABEL = { quality: 'Calidad', balanced: 'Equilibrado', performance: 'Rendimiento', ultra: 'Ultra rendimiento' };

function round1(v) {
  return Math.round(Number(v) * 10) / 10;
}

/** Número con decimales en formato español (coma) y sin ceros sobrantes. */
function fmtDec(v, digits = 1) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  const f = 10 ** digits;
  return String(Math.round(n * f) / f).replace('.', ',');
}

function describeOptions(o) {
  const parts = [o.console === 'series-s' ? 'Series S' : 'Series X', o.rt ? 'RT' : 'Sin RT'];
  if (o.upscaler && o.upscaler !== 'native') parts.push(`${UPSCALER_LABEL[o.upscaler] || o.upscaler} ${QUALITY_LABEL[o.quality] || ''}`.trim());
  else parts.push('Nativo');
  if (o.resolution) parts.push(o.resolution === '4k' ? '4K' : o.resolution);
  return parts.join(' · ');
}

/** Encaje del uso de VRAM del port en la VRAM de tu GPU (0-100). */
function fitVramScore(neededGb, userGb) {
  const need = Number(neededGb) || 0;
  const have = Number(userGb) || 0;
  if (!(need > 0) || !(have > 0)) return null;
  if (need <= have * 0.75) return 100;
  if (need <= have) return 80;
  return Math.max(0, 40 - (need - have) * 15);
}

/** Estabilidad a partir de fallos por hora: 0/h = 100; 2 o más/h = 0. */
function stabilityScore(crashPerHour) {
  if (crashPerHour == null || !Number.isFinite(Number(crashPerHour))) return null;
  return Math.min(100, Math.max(0, 100 - (Number(crashPerHour) / RANK_CRASH_ZERO_AT) * 100));
}

/** Confianza según probadores: escala logarítmica hasta ~400 probadores. */
function testersScore(testers) {
  if (testers == null || !Number.isFinite(Number(testers))) return null;
  const n = Math.max(0, Number(testers));
  return Math.min(100, (Math.log10(1 + n) / Math.log10(1 + RANK_TESTER_REF)) * 100);
}

let portwatchMapPromise = null;
function portwatchIndex() {
  if (!portwatchMapPromise) {
    portwatchMapPromise = new Map();
    for (const entry of portwatch.buildPortwatchState(CATALOG).entries) portwatchMapPromise.set(entry.portId, entry);
  }
  return portwatchMapPromise;
}

/**
 * Evalúa un port para el hardware dado combinando rendimiento real estimado,
 * fidelidad gráfica, estabilidad (fallos/hora), uso de memoria, confianza
 * (probadores), calidad PortWatch y compatibilidad con la GPU.
 */
function evaluatePort(port, hw, rec, pwMap) {
  const gpu = hw.gpu;
  const vendor = gpu.vendor || 'other';
  const vram = Number(gpu.vramGb) || 0;
  const win = winProfile(port);
  const generic = Boolean(win.generic);
  const est = estimateFps(port, hw, rec);
  const fps = est.rawFps;
  const key = port.catalogId || port.id;
  const pwEntry = pwMap.get(key) || null;
  const hasPw = Boolean(pwEntry && pwEntry.source !== 'none');
  // Un port genérico (personalizado, sin perfil `win`) no está «entre las GPUs
  // objetivo»: DEFAULT_WIN.vendors incluye a todos solo como comodín.
  const explicit = !generic && win.vendors.includes(vendor);

  // 1) Rendimiento: FPS reales estimados en tu PC (60 fps = 100).
  const perfScore = Math.min(100, (fps / RANK_TARGET_FPS) * 100);

  // 2) Fidelidad gráfica (PortWatch Lab; si no hay dato, no cuenta).
  const fidelity = pwEntry && pwEntry.render != null ? Number(pwEntry.render) * 100 : null;

  // 3) Estabilidad: fallos por hora (PortWatch Lab / VI).
  const crash = pwEntry && pwEntry.crashesPerHour != null ? Number(pwEntry.crashesPerHour) : null;
  const stability = stabilityScore(crash);

  // 4) Memoria: eficiencia (60 %) + encaje en tu VRAM (40 %). Sin datos: neutro 80.
  let memScore;
  let memNeutral = false;
  let memValue = 'Sin datos';
  let memDetail = '';
  let eff = null;
  let fit = null;
  let needVram = null;
  if (hasPw) {
    // PortWatch publica tracks.memory = 0 cuando aún no hay mediciones de
    // memoria (need.memory > 0): eso es «sin datos», no una eficiencia de 0/100.
    const rawMemory = pwEntry.tracks ? Number(pwEntry.tracks.memory) : NaN;
    const memoryMeasured = Number.isFinite(rawMemory) && rawMemory > 0;
    eff = memoryMeasured ? rawMemory * 100 : null;
    needVram = pwEntry.vramGb != null ? Number(pwEntry.vramGb) : (Number(win.vramRec) || 0);
    fit = fitVramScore(needVram, vram);
    memNeutral = eff == null;
    if (eff != null && fit != null) memScore = 0.6 * eff + 0.4 * fit;
    else if (eff != null) memScore = eff;
    else if (fit != null) memScore = 0.6 * RANK_NEUTRAL_NO_DATA.memoria + 0.4 * fit;
    else memScore = RANK_NEUTRAL_NO_DATA.memoria;
    memValue = pwEntry.vramGb != null
      ? `${fmtDec(pwEntry.vramGb, 1)} GB de VRAM${pwEntry.ramGb != null ? ` · ${fmtDec(pwEntry.ramGb, 1)} GB de RAM` : ''}`
      : (needVram ? `~${fmtDec(needVram, 1)} GB de VRAM (estimado)` : 'Sin datos');
    memDetail = `${eff != null ? `Eficiencia ${Math.round(eff)}/100 (cuanto menos memoria usa, mejor)` : 'Eficiencia sin datos (se usa un valor neutro 80)'}${fit != null ? ` + encaje en tus ${vram} GB de VRAM: ${Math.round(fit)}/100` : ''}.`;
  } else {
    memScore = RANK_NEUTRAL_NO_DATA.memoria;
    memNeutral = true;
    memDetail = 'PortWatch no publica el uso de memoria de este port: se usa un valor neutro (80) para no inflarlo ni hundirlo.';
  }

  // 5) Confianza: cantidad de probadores (escala logarítmica; sin dato, no cuenta).
  const testers = pwEntry && pwEntry.testers != null ? Number(pwEntry.testers) : null;
  const trust = testersScore(testers);

  // 6) Calidad: nota de PortWatch Lab o, si no hay, de PortWatch VI / BuildWatch.
  let qualityScore;
  let qualityNeutral = false;
  let qualityValue = 'Sin datos';
  let qualityKind = '';
  if (pwEntry && pwEntry.source === 'lab' && pwEntry.score != null) {
    qualityScore = Number(pwEntry.score);
    qualityKind = 'PortWatch Lab';
    qualityValue = `${fmtDec(qualityScore, 1)}/100 (PortWatch Lab)`;
  } else if (pwEntry && pwEntry.source === 'vi' && pwEntry.score != null) {
    qualityScore = Number(pwEntry.score);
    qualityKind = pwEntry.scoreKind || 'PortWatch VI';
    qualityValue = `${fmtDec(qualityScore, 1)}/100 (${qualityKind})`;
  } else {
    qualityScore = RANK_NEUTRAL_NO_DATA.calidad;
    qualityNeutral = true;
  }

  // 7) Compatibilidad con tu GPU.
  const compatScore = explicit ? 100 : (generic ? 70 : 55);
  const compatValue = explicit ? 'Compatible' : (generic ? 'Genérico' : 'No optimizado');

  const factors = [
    {
      key: 'rendimiento', label: 'Rendimiento', weight: RANK_WEIGHTS.rendimiento,
      score: round1(perfScore), available: true,
      value: `${fps} fps`,
      detail: `FPS reales estimados en tu PC con la configuración recomendada (${describeOptions(rec)}), sin Frame Generation. 60 fps equivalen a 100.`,
    },
    {
      key: 'fidelidad', label: 'Fidelidad gráfica', weight: RANK_WEIGHTS.fidelidad,
      score: fidelity != null ? round1(fidelity) : null, available: fidelity != null,
      value: fidelity != null ? `${Math.round(fidelity)} %` : 'Sin datos',
      detail: fidelity != null
        ? 'Cómo de cerca queda la imagen de la versión de Xbox Series X según PortWatch Lab.'
        : (hasPw ? 'PortWatch aún no mide la fidelidad gráfica de este port; no cuenta en la nota.' : 'Sin datos de PortWatch; no cuenta en la nota.'),
    },
    {
      key: 'estabilidad', label: 'Estabilidad', weight: RANK_WEIGHTS.estabilidad,
      score: stability != null ? round1(stability) : null, available: stability != null,
      value: crash != null ? `${fmtDec(crash, 2)} fallos/h` : 'Sin datos',
      detail: crash != null
        ? `Fallos por hora según PortWatch: con ${fmtDec(crash, 2)}/h, la estabilidad es ${Math.round(stability)}/100 (0 fallos/h = 100; 2 o más = 0).`
        : 'Sin datos de fallos por hora; no cuenta en la nota.',
    },
    {
      key: 'memoria', label: 'Uso de memoria', weight: RANK_WEIGHTS.memoria,
      score: round1(memScore), available: true, neutral: memNeutral,
      value: memValue, detail: memDetail,
    },
    {
      key: 'probadores', label: 'Confianza', weight: RANK_WEIGHTS.probadores,
      score: trust != null ? round1(trust) : null, available: trust != null,
      value: testers != null ? `${testers.toLocaleString('es-ES')} probadores` : 'Sin datos',
      detail: testers != null
        ? `Confianza según probadores: ${testers.toLocaleString('es-ES')} personas han enviado informes (máximo a partir de ~${RANK_TESTER_REF}).`
        : 'PortWatch no publica el número de probadores de este port; no cuenta en la nota.',
    },
    {
      key: 'calidad', label: 'Calidad PortWatch', weight: RANK_WEIGHTS.calidad,
      score: round1(qualityScore), available: true, neutral: qualityNeutral,
      value: qualityValue,
      detail: qualityNeutral
        ? 'Sin nota de PortWatch para este port: se usa un valor neutro (60) para no inflarlo ni hundirlo.'
        : `Nota global de ${qualityValue}.`,
    },
    {
      key: 'compatibilidad', label: 'Compatibilidad GPU', weight: RANK_WEIGHTS.compatibilidad,
      score: compatScore, available: true,
      value: compatValue,
      detail: explicit
        ? `${gpu.name} está entre las GPUs objetivo del port.`
        : `${gpu.name} no está entre las GPUs objetivo del port: el rendimiento estimado ya descuenta ese menor rendimiento.`,
    },
  ];

  let sum = 0;
  let weightSum = 0;
  for (const f of factors) {
    if (!f.available || f.score == null) continue;
    sum += f.score * f.weight;
    weightSum += f.weight;
  }
  const scoreExact = weightSum ? sum / weightSum : 0;
  const factorByKey = Object.fromEntries(factors.map((f) => [f.key, f]));

  // Frases de «por qué» ordenadas por aportación (puntuación × peso).
  const strengthText = {
    rendimiento: `≈ ${fps} fps reales estimados en tu PC (${describeOptions(rec)}, sin Frame Generation).`,
    fidelidad: `Fidelidad gráfica del ${Math.round(fidelity || 0)} % según PortWatch Lab.`,
    estabilidad: crash != null && crash <= 0.25 ? `Muy estable: solo ${fmtDec(crash, 2)} fallos por hora.` : `Estabilidad: ${fmtDec(crash, 2)} fallos por hora.`,
    memoria: memNeutral ? '' : `Uso de memoria contenido: ${memValue}${eff != null ? ` (eficiencia ${Math.round(eff)}/100)` : ''}.`,
    probadores: `Muy contrastado: ${testers != null ? testers.toLocaleString('es-ES') : 0} probadores en PortWatch.`,
    calidad: qualityNeutral ? '' : `Buena nota en ${qualityKind}: ${fmtDec(qualityScore, 1)}/100.`,
    compatibilidad: explicit ? `Compatible con tu ${gpu.name}.` : '',
  };
  const strengths = factors
    .filter((f) => f.available && f.score != null && !f.neutral && strengthText[f.key] && f.score >= 65)
    .sort((a, b) => (b.score * b.weight) - (a.score * a.weight))
    .map((f) => strengthText[f.key])
    .filter(Boolean);
  const merits = [];
  for (const s of strengths) if (!merits.includes(s)) merits.push(s);
  if (port.installed) merits.push(`Ya está instalado en ${port.folder || 'tu equipo'} (estar instalado no suma puntos; solo desempata).`);
  else if (port.download) merits.push('Se puede instalar desde Paddock con un clic.');
  else if (port.build) merits.push('Requiere compilarlo tú (Git + Visual Studio Build Tools + Rust).');

  const cautions = [];
  if (factorByKey.fidelidad && !factorByKey.fidelidad.available) cautions.push(hasPw ? 'PortWatch Lab aún no mide la fidelidad gráfica de este port.' : 'Sin datos de fidelidad gráfica en PortWatch para este port.');
  if (trust == null) cautions.push(hasPw ? 'PortWatch no publica cuántos probadores tiene este port.' : 'Sin datos de la comunidad en PortWatch: su nota es menos fiable.');
  if (stability == null) cautions.push('Sin datos de fallos por hora en PortWatch para este port.');
  if (memNeutral) cautions.push('El uso de memoria no tiene datos en PortWatch (se usa un valor neutro).');
  if (qualityNeutral) cautions.push('Sin nota de PortWatch para este port (se usa un valor neutro).');
  if (!explicit) cautions.push(`No está optimizado para tu ${gpu.name}: el rendimiento estimado ya lo descuenta.`);
  if (needVram != null && vram > 0 && needVram > vram) cautions.push(`Este port usa ~${fmtDec(needVram, 1)} GB de VRAM y tu GPU tiene ${vram} GB: puede ir justo o tirar de memoria del sistema.`);
  else if (vram > 0 && vram < win.vramMin) cautions.push(`Tu GPU tiene ${vram} GB de VRAM y este port pide al menos ${win.vramMin} GB.`);
  if (crash != null && crash >= 0.5) cautions.push(`Tiene ${fmtDec(crash, 2)} fallos por hora: menos estable que otros ports.`);
  if (eff != null && eff < 70) cautions.push(`Uso de memoria alto (${memValue}): penaliza en equipos con menos VRAM.`);
  if (!hasPw && !generic) cautions.push('PortWatch no tiene datos de la comunidad de este port: la nota es menos fiable.');
  for (const c of (win.cautions || [])) if (!cautions.includes(c)) cautions.push(c);

  return {
    portId: port.id,
    name: port.name,
    score: Math.round(scoreExact),
    scoreExact: round1(scoreExact),
    grade: gradeLabel(scoreExact),
    fps,
    baseFps: win.baseFps,
    installed: Boolean(port.installed),
    factors,
    parts: Object.fromEntries(factors.map((f) => [f.key, f.score])),
    reasons: merits.slice(0, 5),
    cautions: cautions.slice(0, 5),
  };
}

/**
 * Ordena los ports para el hardware dado combinando todos los factores
 * (rendimiento, fidelidad, estabilidad, memoria, probadores, calidad
 * PortWatch y compatibilidad). Devuelve la nota 0-100 y el desglose explicado.
 */
function rankPorts(ports, hw) {
  if (!hw || !hw.detected || !hw.gpu) return { ready: false, ranking: [], bestPortId: null };
  const gpu = hw.gpu;
  const vendor = gpu.vendor || 'other';
  const vram = Number(gpu.vramGb) || 0;
  const recommended = recommendOptions(hw);
  const pwMap = portwatchIndex();
  const ranking = ports.map((port) => evaluatePort(port, hw, recommended, pwMap));

  ranking.sort((a, b) => (b.scoreExact - a.scoreExact) || (Number(b.installed) - Number(a.installed)) || (b.fps - a.fps) || a.name.localeCompare(b.name));
  ranking.forEach((item, index) => { item.rank = index + 1; });

  // Destacar al que más FPS reales da en este PC (si hay más de un port).
  if (ranking.length > 1) {
    const maxFps = Math.max(...ranking.map((r) => r.fps));
    const topFps = ranking.filter((r) => r.fps === maxFps);
    for (const item of topFps) {
      const line = `Es el port que más FPS reales da en tu PC: ≈ ${item.fps} fps estimados.`;
      item.reasons = [line, ...item.reasons.filter((r) => r !== line && !/^≈ \d+ fps reales/.test(r))].slice(0, 5);
    }
  }

  const best = ranking[0] || null;
  if (best) best.grade = 'La mejor opción para tu equipo';
  return {
    ready: true,
    gpu: { name: gpu.name, vendor, vramGb: vram, perfFactor: gpu.perfFactor },
    recommended,
    weights: RANK_WEIGHTS,
    targetFps: RANK_TARGET_FPS,
    ranking,
    bestPortId: best ? best.portId : null,
  };
}

function estimateAll(ports, hw, options) {
  return ports.map((port) => estimateFps(port, hw, options));
}

module.exports = {
  DEFAULT_WIN,
  VENDOR_LABEL,
  UPSCALER_LABEL,
  FG_LABEL,
  UPSCALE_FACTORS,
  CONSOLE_FACTORS,
  RES_FACTORS,
  FG_FACTORS,
  FG_COST,
  FG_MODES,
  FG_MULTS,
  MAX_BASE_FPS,
  RANK_WEIGHTS,
  RANK_TARGET_FPS,
  RANK_TESTER_REF,
  RANK_CRASH_ZERO_AT,
  RANK_NEUTRAL_NO_DATA,
  QUALITY_LABEL,
  fitVramScore,
  stabilityScore,
  testersScore,
  describeOptions,
  winProfile,
  cpuFactor,
  gradeLabel,
  recommendOptions,
  frameGenSupport,
  fgUnavailableReason,
  resolveFrameGen,
  estimateFps,
  estimateAll,
  rankPorts,
};
