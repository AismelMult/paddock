'use strict';

/**
 * Detección de hardware para Windows (CPU, GPU, VRAM, RAM, pantalla y disco) y
 * estimación de la "clase" de GPU para ordenar ports y estimar FPS.
 * La parte de GPU es un conjunto de funciones puras (fáciles de probar); la
 * detección real usa PowerShell CIM + registro de Windows.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { nowIso } = require('./util');

// Rendimiento relativo aproximado (1.0 ≈ RTX 4070 / RX 7800 XT) usado solo
// para estimaciones orientativas.
const NVIDIA_RTX = {
  5090: 2.05, 5080: 1.72, '5070TI': 1.5, 5070: 1.3, '5060TI': 1.08, 5060: 0.94, 5050: 0.78,
  4090: 1.95, '4080SUPER': 1.64, 4080: 1.6, '4070TISUPER': 1.45, '4070TI': 1.4, '4070SUPER': 1.32, 4070: 1.15, '4060TI': 1.0, 4060: 0.86, 4050: 0.64,
  '3090TI': 1.5, 3090: 1.42, '3080TI': 1.36, 3080: 1.24, '3070TI': 1.08, 3070: 0.98, '3060TI': 0.9, 3060: 0.72, 3050: 0.5,
  '2080TI': 1.05, '2080SUPER': 0.98, 2080: 0.92, '2070SUPER': 0.86, 2070: 0.8, '2060SUPER': 0.74, 2060: 0.65,
};
const NVIDIA_GTX = {
  '1660TI': 0.56, '1660SUPER': 0.55, 1660: 0.5, '1650SUPER': 0.45, 1650: 0.4, 1080: 0.58, '1080TI': 0.72, '1070TI': 0.52, 1070: 0.48, 1060: 0.36, '1050TI': 0.24, 1050: 0.2,
};
const AMD_RX = {
  '9070XT': 1.36, 9070: 1.2, '9060XT': 0.95,
  '7900XTX': 1.55, '7900XT': 1.38, '7800XT': 1.14, '7700XT': 0.98, '7600XT': 0.8, 7600: 0.72,
  '6950XT': 1.0, '6900XT': 0.97, '6800XT': 1.0, 6800: 0.92, '6750XT': 0.86, '6700XT': 0.82, '6650XT': 0.66, '6600XT': 0.62, 6600: 0.55, '6500XT': 0.38,
  '5700XT': 0.62, 5700: 0.58, '5600XT': 0.48, '5500XT': 0.4,
};
const INTEL_ARC = { B580: 0.82, B570: 0.72, A770: 0.68, A750: 0.6, A580: 0.58, A380: 0.35 };

const VRAM_FALLBACK = {
  '5070TI': 16, 5070: 12, 5080: 16, 5090: 32, '5060TI': 8, 5060: 8, 5050: 8,
  4090: 24, '4080SUPER': 16, 4080: 16, '4070TISUPER': 16, '4070TI': 12, '4070SUPER': 12, 4070: 12, '4060TI': 8, 4060: 8, 4050: 6,
  '3090TI': 24, 3090: 24, '3080TI': 12, 3080: 10, '3070TI': 8, 3070: 8, '3060TI': 8, 3060: 12, 3050: 8,
  '2080TI': 11, '2080SUPER': 8, 2080: 8, '2070SUPER': 8, 2070: 8, '2060SUPER': 8, 2060: 6,
  '1660TI': 6, '1660SUPER': 6, 1660: 6, '1650SUPER': 4, 1650: 4, 1080: 8, '1080TI': 11, 1070: 8, 1060: 6, '1050TI': 4,
  '9070XT': 16, 9070: 16, '9060XT': 16, '7900XTX': 24, '7900XT': 20, '7800XT': 16, '7700XT': 12, '7600XT': 16, 7600: 8,
  '6950XT': 16, '6900XT': 16, '6800XT': 16, 6800: 16, '6750XT': 12, '6700XT': 12, '6650XT': 8, '6600XT': 8, 6600: 8, '6500XT': 4,
  '5700XT': 8, 5700: 8, '5600XT': 6, '5500XT': 8,
  B580: 12, B570: 10, A770: 16, A750: 8, A580: 8, A380: 6,
};

function gpuVendor(name) {
  const n = String(name || '').toLowerCase();
  if (/nvidia|geforce|rtx|gtx|quadro|tesla/.test(n)) return 'nvidia';
  if (/amd|radeon|\brx\b|firepro/.test(n)) return 'amd';
  if (/intel|arc\b|iris|uhd|hd graphics/.test(n)) return 'intel';
  return 'other';
}

function makePerfKey(digits, suffix) {
  return `${digits}${(suffix || '').replace(/\s+/g, '').toUpperCase()}`;
}

function parseNvidia(upper) {
  const rtx = upper.match(/RTX\s*(?:PRO\s*)?(\d{4})\s*(TI\s*SUPER|SUPER|TI)?/);
  if (rtx) {
    const digits = rtx[1];
    const suffix = (rtx[2] || '').replace(/\s+/g, '').toUpperCase();
    let perf = NVIDIA_RTX[makePerfKey(digits, suffix)];
    if (perf === undefined) {
      perf = NVIDIA_RTX[digits];
      if (perf !== undefined && suffix === 'TI') perf *= 1.08;
      else if (perf !== undefined && suffix === 'SUPER') perf *= 1.04;
    }
    if (perf === undefined) {
      const series = Number(digits.slice(0, 2));
      perf = series >= 50 ? 1.1 : series === 40 ? 0.95 : series === 30 ? 0.8 : 0.65;
    }
    const series = Number(digits.slice(0, 2));
    return {
      kind: 'nvidia-rtx', key: makePerfKey(digits, suffix), digits, series, perf,
      rayTracing: true, dlssFg: series >= 40, mfg: series >= 50, fsrFg: true, xessFg: false,
    };
  }
  const gtx = upper.match(/GTX\s*(\d{4})\s*(TI\s*SUPER|SUPER|TI)?/);
  if (gtx) {
    const digits = gtx[1];
    const key = makePerfKey(digits, gtx[2]);
    const perf = NVIDIA_GTX[key] !== undefined ? NVIDIA_GTX[key] : (NVIDIA_GTX[digits] !== undefined ? NVIDIA_GTX[digits] : 0.35);
    return { kind: 'nvidia-gtx', key, perf, rayTracing: false, dlssFg: false, mfg: false, fsrFg: false, xessFg: false };
  }
  return { kind: 'nvidia-other', key: '', perf: 0.4, rayTracing: false, dlssFg: false, mfg: false, fsrFg: false, xessFg: false };
}

function parseAmd(upper) {
  const rx = upper.match(/RX\s*(\d{4})\s*(XTX|XT)?/);
  if (rx) {
    const digits = rx[1];
    const suffix = (rx[2] || '').toUpperCase();
    const key = `${digits}${suffix}`;
    let perf = AMD_RX[key];
    if (perf === undefined) perf = AMD_RX[digits];
    if (perf === undefined) {
      const gen = Number(digits[0]);
      perf = gen >= 9 ? 0.9 : gen === 7 ? 0.75 : gen === 6 ? 0.62 : 0.45;
    }
    const gen = Number(digits[0]);
    return {
      kind: 'amd-rx', key, digits, series: gen, perf,
      rayTracing: gen >= 6, dlssFg: false, mfg: false, fsrFg: gen >= 6, xessFg: false,
    };
  }
  if (/RADEON.*(VEGA|VII)/.test(upper)) {
    return { kind: 'amd-other', key: '', perf: 0.45, rayTracing: false, dlssFg: false, mfg: false, fsrFg: false, xessFg: false };
  }
  return { kind: 'amd-other', key: '', perf: 0.4, rayTracing: false, dlssFg: false, mfg: false, fsrFg: false, xessFg: false };
}

function parseIntel(upper) {
  const arc = upper.match(/ARC(?:\s*\(TM\)|™)?\s*(?:PRO\s*)?(A|B)(\d{3})\b/);
  if (arc) {
    const key = `${arc[1]}${arc[2]}`;
    const perf = INTEL_ARC[key] !== undefined ? INTEL_ARC[key] : 0.5;
    return { kind: 'intel-arc', key, perf, rayTracing: true, dlssFg: false, mfg: false, fsrFg: true, xessFg: true };
  }
  return { kind: 'intel-igpu', key: '', perf: 0.2, rayTracing: false, dlssFg: false, mfg: false, fsrFg: false, xessFg: false };
}

function prettyDriver(vendor, raw) {
  const parts = String(raw || '').split('.').map((p) => p.trim()).filter(Boolean);
  if (vendor === 'nvidia' && parts.length >= 4) {
    const digits = `${parts[2]}${parts[3]}`.replace(/\D/g, '');
    if (digits.length >= 5) {
      const last5 = digits.slice(-5);
      return `${last5.slice(0, 3)}.${last5.slice(3)}`;
    }
  }
  return raw || 'desconocido';
}

/**
 * Convierte el nombre y la VRAM (en bytes, 0 si se desconoce) en un perfil de GPU.
 */
function parseGpu(name, vramBytes = 0, driver = '') {
  const upper = String(name || '').toUpperCase();
  const vendor = gpuVendor(name);
  const laptop = /LAPTOP|MAX-Q|NOTEBOOK|MOBILE/.test(upper);
  let spec;
  if (vendor === 'nvidia') spec = parseNvidia(upper);
  else if (vendor === 'amd') spec = parseAmd(upper);
  else if (vendor === 'intel') spec = parseIntel(upper);
  else spec = { kind: 'other', key: '', perf: 0.6, rayTracing: false, dlssFg: false, mfg: false, fsrFg: false, xessFg: false };

  let perfFactor = spec.perf;
  if (laptop) perfFactor *= 0.82;
  perfFactor = Math.round(perfFactor * 100) / 100;

  let vramGb = 0;
  const bytes = Number(vramBytes) || 0;
  if (bytes > 1024 * 1024 * 1024) vramGb = Math.round(bytes / (1024 ** 3));
  if (!vramGb && spec.key && VRAM_FALLBACK[spec.key]) vramGb = VRAM_FALLBACK[spec.key];
  // Si no hay dato ni modelo conocido se deja 0 (desconocida) en vez de
  // inventar 8 GB, que decidía mal el perfil de consola y los avisos de VRAM.

  return {
    name: String(name || 'GPU desconocida').replace(/\s+/g, ' ').trim(),
    vendor,
    vramGb,
    perfFactor,
    kind: spec.kind,
    key: spec.key || '',
    series: spec.series || null,
    laptop,
    rayTracing: Boolean(spec.rayTracing),
    dlssFg: Boolean(spec.dlssFg),
    mfg: Boolean(spec.mfg),
    fsrFg: Boolean(spec.fsrFg),
    xessFg: Boolean(spec.xessFg),
    driver: String(driver || ''),
    driverPretty: prettyDriver(vendor, driver),
  };
}

const PS_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1 Name, NumberOfCores, NumberOfLogicalProcessors, MaxClockSpeed
$os = Get-CimInstance Win32_OperatingSystem | Select-Object -First 1 Caption, Version, BuildNumber
$ram = (Get-CimInstance Win32_ComputerSystem | Select-Object -First 1).TotalPhysicalMemory
$reg = @(Get-ChildItem 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}' -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty $_.PSPath -ErrorAction SilentlyContinue } | Where-Object { $_.DriverDesc })
$gpus = @(Get-CimInstance Win32_VideoController | Where-Object { $_.Name -and $_.Name -notmatch 'Basic Display|Remote|Parsec|Virtual|Meta|Oculus|VMware|Hyper-V|Citrix' } | ForEach-Object {
  $name = $_.Name
  $vram = [int64]0
  if ($_.AdapterRAM) { try { $vram = [int64]$_.AdapterRAM } catch {} }
  $match = $reg | Where-Object { $_.DriverDesc -and ($_.DriverDesc -eq $name -or $name -like ($_.DriverDesc + '*') -or $_.DriverDesc -like ($name + '*')) } | Select-Object -First 1
  if ($match) {
    $qw = $match.'HardwareInformation.qwMemorySize'
    $ms = $match.'HardwareInformation.MemorySize'
    if ($qw) { try { $vram = [int64]$qw } catch {} }
    elseif ($ms -is [byte[]] -and $ms.Length -ge 4) { $vram = [int64][BitConverter]::ToUInt32($ms, 0) }
    elseif ($ms) { try { $vram = [int64]$ms } catch {} }
  }
  [pscustomobject]@{ name = $name; driver = $_.DriverVersion; vram = $vram; hres = $_.CurrentHorizontalResolution; vres = $_.CurrentVerticalResolution; refresh = $_.CurrentRefreshRate }
})
[pscustomobject]@{ cpu = $cpu; os = $os; ram = $ram; gpus = $gpus } | ConvertTo-Json -Depth 6 -Compress
`;

function execFileP(file, args, options) {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (err, stdout, stderr) => {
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

function diskInfo(root) {
  try {
    const stat = fs.statfsSync(root);
    const total = Number(stat.blocks) * Number(stat.bsize);
    const free = Number(stat.bavail) * Number(stat.bsize);
    return {
      root,
      freeGb: Math.round((free / (1024 ** 3)) * 10) / 10,
      totalGb: Math.round((total / (1024 ** 3)) * 10) / 10,
    };
  } catch {
    return null;
  }
}

/**
 * Detecta el hardware del equipo. `display` es opcional ({width,height,refresh,scaleFactor})
 * y suele venir de Electron (screen.getPrimaryDisplay()).
 */
async function detectHardware({ display = null, gameFolder = '' } = {}) {
  let raw;
  try {
    const { stdout } = await execFileP(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT],
      { timeout: 30000, windowsHide: true, maxBuffer: 8 << 20 }
    );
    const text = String(stdout || '').replace(/^\uFEFF/, '').trim();
    raw = JSON.parse(text);
  } catch (err) {
    return { detected: false, error: (err && err.message) || 'No se pudo consultar el hardware', detectedAt: nowIso() };
  }

  const gpuListRaw = Array.isArray(raw.gpus) ? raw.gpus : (raw.gpus ? [raw.gpus] : []);
  const gpus = gpuListRaw.map((g) => parseGpu(g.name, Number(g.vram) || 0, g.driver));
  // GPU principal: la dedicada más potente (NVIDIA/AMD por delante de Intel).
  const rankVendor = { nvidia: 3, amd: 3, intel: 1, other: 0 };
  gpus.sort((a, b) => (rankVendor[b.vendor] - rankVendor[a.vendor]) || (b.perfFactor - a.perfFactor) || (b.vramGb - a.vramGb));
  const gpu = gpus[0] || parseGpu('GPU desconocida', 0, '');

  const primary = gpus[0] && gpuListRaw.find((g) => g.name === gpu.name);
  const displayInfo = {
    width: Number(display && display.width) || Number(primary && primary.hres) || 1920,
    height: Number(display && display.height) || Number(primary && primary.vres) || 1080,
    refresh: Math.round(Number(display && display.refresh) || Number(primary && primary.refresh) || 60),
    scaleFactor: Number(display && display.scaleFactor) || 1,
  };
  const diskRoot = gameFolder ? path.parse(path.resolve(gameFolder)).root : path.parse(process.cwd()).root;
  const cpuRaw = raw.cpu || {};
  return {
    detected: true,
    detectedAt: nowIso(),
    os: {
      caption: String((raw.os && raw.os.Caption) || `Windows ${os.release()}`).trim(),
      version: String((raw.os && raw.os.Version) || os.release()),
      build: String((raw.os && raw.os.BuildNumber) || ''),
    },
    cpu: {
      name: String(cpuRaw.Name || os.cpus()[0] && os.cpus()[0].model || 'CPU desconocida').replace(/\s+/g, ' ').trim(),
      cores: Number(cpuRaw.NumberOfCores) || os.cpus().length,
      threads: Number(cpuRaw.NumberOfLogicalProcessors) || os.cpus().length,
      maxClockMhz: Number(cpuRaw.MaxClockSpeed) || 0,
    },
    ramGb: Math.round((Number(raw.ram) / (1024 ** 3)) * 10) / 10 || Math.round((os.totalmem() / (1024 ** 3)) * 10) / 10,
    gpu,
    gpus,
    display: displayInfo,
    disk: diskInfo(diskRoot),
  };
}

module.exports = { gpuVendor, parseGpu, prettyDriver, detectHardware, diskInfo, PS_SCRIPT };
