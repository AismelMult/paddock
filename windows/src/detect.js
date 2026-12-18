'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { CATALOG_BY_ID, paletteFor } = require('./catalog');
const { expandVars, fileExists, dirExists, slugify } = require('./util');
const { portsDir: defaultPortsDir, isValidPortId } = require('./config');

const LAUNCHER_HINTS = ['launcher', 'redist', 'setup', 'unins', 'vcredist', 'dxsetup', 'crash'];

function context(appRoot) {
  return {
    home: os.homedir(),
    portsDir: defaultPortsDir(appRoot),
    localAppData: process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
    programFiles: process.env.ProgramFiles || 'C:\\Program Files',
  };
}

function exeCandidatesFor(port) {
  const list = [];
  if (port.exe) list.push(port.exe);
  for (const c of port.exeCandidates || []) list.push(c);
  const cat = port.catalogId && CATALOG_BY_ID[port.catalogId];
  if (cat) {
    if (cat.exe) list.push(cat.exe);
    for (const c of cat.exeCandidates || []) list.push(c);
  }
  const seen = new Set();
  return list.filter((c) => {
    const key = String(c).toLowerCase();
    if (!c || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Busca un ejecutable válido para el port dentro de una carpeta. Devuelve {full, rel} o null. */
function resolveExeInFolder(folder, port) {
  if (!folder) return null;
  for (const candidate of exeCandidatesFor(port)) {
    const full = path.isAbsolute(candidate) ? candidate : path.join(folder, candidate);
    if (fileExists(full)) {
      let rel = candidate;
      const relative = path.relative(folder, full);
      if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) rel = relative;
      else rel = full;
      return { full, rel };
    }
  }
  return null;
}

function candidateFolders(port, ctx) {
  const list = [];
  if (port.folder) list.push(port.folder);
  // Si el usuario tiene una carpeta configurada y existe, se respeta: no se
  // busca en otras ubicaciones conocidas (evita revertir una carpeta editada
  // a mano que todavía no contiene el ejecutable).
  if (port.folder && dirExists(port.folder)) return list;
  const tokens = {
    '{portsDir}': ctx.portsDir || '',
    '{localAppData}': ctx.localAppData || '',
    '{programFiles}': ctx.programFiles || '',
    '{home}': ctx.home || '',
  };
  for (const template of port.folderCandidates || []) {
    let expanded = expandVars(template, {
      portsDir: ctx.portsDir,
      localAppData: ctx.localAppData,
      programFiles: ctx.programFiles,
      home: ctx.home,
    });
    for (const [token, value] of Object.entries(tokens)) expanded = expanded.split(token).join(value);
    if (!expanded) continue;
    list.push(expanded);
    // Algunos paquetes traen una subcarpeta con el nombre del port (p. ej. Larp\bin\larp.exe).
    const nested = path.join(expanded, 'Larp');
    if (dirExists(nested)) list.push(nested);
  }
  const seen = new Set();
  return list.filter((f) => {
    const key = path.resolve(f).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Adivina un ejecutable razonable dentro de una carpeta (el más grande que no sea lanzador). */
function guessExeInFolder(folder) {
  if (!folder || !dirExists(folder)) return null;
  let entries;
  try {
    entries = fs.readdirSync(folder, { withFileTypes: true });
  } catch {
    return null;
  }
  const exes = entries
    .filter((e) => e.isFile() && /\.(exe|bat|cmd)$/i.test(e.name))
    .map((e) => e.name)
    .filter((name) => !LAUNCHER_HINTS.some((h) => name.toLowerCase().includes(h)))
    .map((name) => {
      let size = 0;
      try { size = fs.statSync(path.join(folder, name)).size; } catch { /* ignorar */ }
      return { name, size };
    })
    .sort((a, b) => b.size - a.size);
  if (!exes.length) return null;
  return { full: path.join(folder, exes[0].name), rel: exes[0].name };
}

/**
 * Detecta si un port está instalado. Si lo encuentra en una carpeta candidata,
 * actualiza port.folder y port.exe. Devuelve {installed, folder, exe, changed}.
 */
function detectPort(port, ctx) {
  for (const folder of candidateFolders(port, ctx)) {
    if (!dirExists(folder)) continue;
    const found = resolveExeInFolder(folder, port);
    if (!found) continue;
    let changed = false;
    if (port.folder !== folder) {
      port.folder = folder;
      changed = true;
    }
    if (port.exe !== found.rel) {
      port.exe = found.rel;
      changed = true;
    }
    return { installed: true, folder, exe: found.full, rel: found.rel, changed };
  }
  // La carpeta configurada existe pero el ejecutable no: puede que el usuario
  // haya elegido otro nombre; no marcamos instalado.
  return { installed: false, folder: port.folder || '', exe: null, rel: null, changed: false };
}

function detectAllPorts(cfg, ctx) {
  let changed = false;
  const results = {};
  for (const port of cfg.ports) {
    const result = detectPort(port, ctx);
    if (result.changed) changed = true;
    results[port.id] = result;
  }
  if (changed) {
    // Si el port activo no está instalado y otro sí, activar el primero instalado.
    const active = results[cfg.activePortId];
    if (!active || !active.installed) {
      const firstInstalled = cfg.ports.find((p) => results[p.id] && results[p.id].installed);
      if (firstInstalled) {
        cfg.activePortId = firstInstalled.id;
        changed = true;
      }
    }
  }
  return { results, changed };
}

function prettyGameName(folder) {
  const base = path.basename(folder).replace(/[_]+/g, ' ').trim();
  return base || 'Juego';
}

function scoreExe(name) {
  const lower = name.toLowerCase();
  const launcher = LAUNCHER_HINTS.some((h) => lower.includes(h));
  const master = lower.includes('master') || lower.includes('game_scarlett') || lower.includes('gta');
  const size = (() => {
    try {
      return fs.statSync(name).size;
    } catch {
      return 0;
    }
  })();
  return [launcher ? 0 : 1, master ? 1 : 0, size];
}

function pickGameExeInDir(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const exes = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.exe'))
    .map((e) => path.join(dir, e.name))
    .filter((p) => !LAUNCHER_HINTS.some((h) => path.basename(p).toLowerCase().includes(h)));
  if (!exes.length) return null;
  const scored = exes.map((p) => ({ p, score: scoreExe(p) }));
  scored.sort((a, b) => (b.score[0] - a.score[0]) || (b.score[1] - a.score[1]) || (b.score[2] - a.score[2]));
  return scored[0].p;
}

/** Busca el ejecutable del juego dentro de una carpeta raíz del juego. */
function inspectGameFolder(folder) {
  if (!dirExists(folder)) return null;
  for (const candidate of [
    path.join(folder, 'game', 'game_scarlett_master.exe'),
    path.join(folder, 'game_scarlett_master.exe'),
  ]) {
    if (fileExists(candidate)) {
      return { folder: path.resolve(folder), exe: path.resolve(candidate), name: prettyGameName(folder) };
    }
  }
  const gameDir = path.join(folder, 'game');
  if (dirExists(gameDir)) {
    const exe = pickGameExeInDir(gameDir);
    if (exe) return { folder: path.resolve(folder), exe: path.resolve(exe), name: prettyGameName(folder) };
  }
  const top = pickGameExeInDir(folder);
  if (top && /scarlett|gta|grand theft|master/i.test(path.basename(top))) {
    return { folder: path.resolve(folder), exe: path.resolve(top), name: prettyGameName(folder) };
  }
  return null;
}

function driveLetters() {
  const letters = [];
  for (const ch of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
    try {
      if (fs.existsSync(`${ch}:\\`)) letters.push(ch);
    } catch {
      /* unidad no disponible */
    }
  }
  return letters;
}

/** Busca instalaciones del juego en las carpetas habituales de todas las unidades. */
function findGameInstallations() {
  const found = new Map();
  const tryFolder = (folder) => {
    if (!folder || found.size > 8) return;
    const key = path.resolve(folder).toLowerCase();
    if (found.has(key)) return;
    const hit = inspectGameFolder(folder);
    if (hit) found.set(key, hit);
  };
  for (const letter of driveLetters()) {
    const root = `${letter}:\\`;
    const common = ['Games', 'Juegos', 'Game', 'GTA', 'Juegos PC', 'Paddock Games'];
    for (const name of common) tryFolder(path.join(root, name));
    // Nivel superior: solo carpetas con nombres relacionados.
    let entries = [];
    try {
      entries = fs.readdirSync(root, { withFileTypes: true });
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (/game|gta|juego|grand|theft|leonida|rockstar/i.test(entry.name)) {
        const top = path.join(root, entry.name);
        tryFolder(top);
        // Un nivel más (p. ej. D:\Games\Grand Theft Auto VI ya entra por el bucle siguiente, pero por si acaso).
        let kids = [];
        try {
          kids = fs.readdirSync(top, { withFileTypes: true });
        } catch {
          kids = [];
        }
        for (const kid of kids) {
          if (kid.isDirectory()) tryFolder(path.join(top, kid.name));
        }
      }
    }
    for (const name of common) {
      const base = path.join(root, name);
      let kids = [];
      try {
        kids = fs.readdirSync(base, { withFileTypes: true });
      } catch {
        kids = [];
      }
      for (const kid of kids) {
        if (kid.isDirectory()) tryFolder(path.join(base, kid.name));
      }
    }
  }
  return [...found.values()];
}

function detectGame(cfg) {
  if (cfg.game && cfg.game.exe && fileExists(cfg.game.exe)) {
    return { found: true, changed: false, folder: cfg.game.folder || path.dirname(path.dirname(cfg.game.exe)), exe: cfg.game.exe };
  }
  const installations = findGameInstallations();
  if (installations.length) {
    const hit = installations[0];
    const changed = cfg.game.exe !== hit.exe || cfg.game.folder !== hit.folder;
    cfg.game.folder = hit.folder;
    cfg.game.exe = hit.exe;
    if (!cfg.game.name || cfg.game.name === 'Grand Theft Auto VI') cfg.game.name = hit.name;
    return { found: true, changed, ...hit };
  }
  return { found: false, changed: false };
}

/**
 * Lee la configuración del lanzador oficial de VODKA (%APPDATA%\app.skuza.vodka\
 * launcher-config.json) para reutilizar sus carpetas de datos/caché (partidas,
 * ajustes y shaders) y su perfil de consola cuando se lanza vodka.exe desde Paddock.
 */
function readVodkaLauncherConfig(appData = process.env.APPDATA) {
  if (!appData) return null;
  const file = path.join(appData, 'app.skuza.vodka', 'launcher-config.json');
  if (!fileExists(file)) return null;
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!doc || typeof doc !== 'object') return null;
    const paths = doc.paths && typeof doc.paths === 'object' ? doc.paths : {};
    const launch = doc.launch && typeof doc.launch === 'object' ? doc.launch : {};
    const pick = (value) => (typeof value === 'string' ? value.trim() : '');
    return {
      file,
      dataDir: pick(paths.dataDir),
      cacheDir: pick(paths.cacheDir),
      console: ['series-s', 'series-x'].includes(launch.console) ? launch.console : '',
      resolution: pick(launch.resolution),
      skipIntro: Boolean(launch.skipIntro),
      ultrawide: Boolean(launch.ultrawide),
    };
  } catch {
    return null;
  }
}

function runnersJsonPath(gameFolder) {
  if (!gameFolder) return null;
  const candidates = [
    path.join(gameFolder, 'Data', 'runners.json'),
    path.join(gameFolder, 'data', 'runners.json'),
    path.join(path.dirname(gameFolder), 'Data', 'runners.json'),
  ];
  return candidates.find((p) => fileExists(p)) || null;
}

function readRunnersJson(gameFolder) {
  const file = runnersJsonPath(gameFolder);
  if (!file) return [];
  try {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(doc) ? doc.filter((r) => r && typeof r === 'object' && r.id) : [];
  } catch {
    return [];
  }
}

/** Convierte una entrada de runners.json (AmericasLauncher) en un port de Paddock. */
function runnerToPort(runner, cfg) {
  const idBase = slugify(String(runner.id || runner.name || 'port'));
  let id = idBase;
  let n = 2;
  const taken = new Set(cfg.ports.map((p) => p.id));
  if (CATALOG_BY_ID[id] || taken.has(id) || !isValidPortId(id)) {
    // No pisar un port existente (los del catálogo ya están modelados a mano).
    if (CATALOG_BY_ID[id] || taken.has(id)) return null;
    while (taken.has(id) || !isValidPortId(id)) {
      id = `${idBase}-${n}`;
      n += 1;
    }
  }
  const name = String(runner.name || id).trim();
  let args = String(runner.launchArgs || '').trim();
  args = args.replace(/\{gameFolder\}/g, '{gameDir}');
  let consoleMode = 'arg';
  const isXcl = /xcl/i.test(id) || /XCL_DEVICE_TYPE/.test(JSON.stringify(runner.recommended || {}));
  if (isXcl) consoleMode = 'env';
  const presets = [];
  const rec = runner.recommended && typeof runner.recommended === 'object' ? runner.recommended : {};
  for (const [key, value] of Object.entries(rec)) {
    if (!value || typeof value !== 'object') continue;
    const env = {};
    if (Array.isArray(value.env)) {
      for (const item of value.env) {
        if (item && item.name) env[String(item.name)] = item.value == null ? '' : String(item.value);
      }
    }
    const labels = { both: 'Recomendado', amd: 'AMD', nvidia: 'NVIDIA' };
    presets.push({
      id: key,
      label: labels[key] || key,
      summary: String(value.summary || ''),
      args: String(value.args || ''),
      env,
    });
  }
  if (isXcl && !presets.length) {
    presets.push({
      id: 'both',
      label: 'Recomendado',
      summary: 'Sin ajustes especiales: el selector Series S/X rellena XCL_DEVICE_TYPE.',
      env: {},
    });
  }
  const palette = paletteFor(id);
  return {
    id,
    name,
    source: 'imported',
    catalogId: null,
    tagline: 'Importado de runners.json',
    description: [runner.notes, runner.gitUrl ? `Repo: ${runner.gitUrl}` : ''].filter(Boolean).join(' · ') || 'Port definido en el runners.json de tu juego.',
    monogram: name.slice(0, 2).replace(/[^A-Za-z0-9]/g, '').slice(0, 1).toUpperCase() || 'P',
    colors: palette,
    folder: '',
    exe: String(runner.exe || ''),
    exeCandidates: runner.exe ? [String(runner.exe)] : [],
    args,
    presetArgs: '',
    consoleMode,
    consoleEnv: isXcl ? 'XCL_DEVICE_TYPE' : '',
    env: {},
    presets,
    presetApplied: '',
    repo: String(runner.gitUrl || ''),
    notes: String(runner.notes || '') + (Array.isArray(runner.buildCommands) && runner.buildCommands.length
      ? `\n\nCompilación:\n${runner.buildCommands.join('\n')}`
      : ''),
    envSuggestions: [],
    download: null,
    build: Array.isArray(runner.buildCommands) && runner.buildCommands.length
      ? { gitUrl: String(runner.gitUrl || ''), commands: runner.buildCommands.map(String) }
      : null,
    guiExe: '',
    ownGui: false,
    license: '',
  };
}

/** Importa ports nuevos definidos en Data\\runners.json del juego. */
function importRunnersJson(cfg, gameFolder) {
  const runners = readRunnersJson(gameFolder);
  const added = [];
  for (const runner of runners) {
    const port = runnerToPort(runner, cfg);
    if (!port) continue;
    // Los "Custom Runner N" sin repositorio son marcadores vacíos: no aportan nada.
    if (/^custom runner/i.test(port.name) && !port.repo) continue;
    // Entradas sin ejecutable ni argumentos (solo una nota) tampoco se pueden lanzar.
    if (!String(runner.exe || '').trim() && !String(runner.launchArgs || '').trim()) continue;
    cfg.ports.push(port);
    added.push(port.name);
  }
  return { added, total: runners.length, file: runnersJsonPath(gameFolder) };
}

module.exports = {
  context,
  exeCandidatesFor,
  resolveExeInFolder,
  guessExeInFolder,
  detectPort,
  detectAllPorts,
  findGameInstallations,
  inspectGameFolder,
  detectGame,
  readVodkaLauncherConfig,
  runnersJsonPath,
  readRunnersJson,
  runnerToPort,
  importRunnersJson,
};
