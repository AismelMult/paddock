'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');

const { tokenizeArgs, formatCommandLine, expandVars, quoteArg, writeTextAtomic, readBodyLimited } = require('../src/util');
const { catalogPort, CATALOG } = require('../src/catalog');
const configModule = require('../src/config');
const detect = require('../src/detect');
const { buildLaunchSpec, createRunnerManager } = require('../src/launcher');
const installer = require('../src/installer');

function tempDir(prefix = 'paddock-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function touch(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, 'x');
}

// ---- Utilidades para pruebas de mods (ZIP mínimo y PE falso) ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function makeZip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(String(content));
    const nameBuf = Buffer.from(name.replace(/\\/g, '/'), 'utf8');
    const comp = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(8, 8);
    lh.writeUInt32LE(0, 10); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26); lh.writeUInt16LE(0, 28);
    parts.push(lh, nameBuf, comp);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0, 8);
    ch.writeUInt16LE(8, 10); ch.writeUInt32LE(0, 12); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nameBuf.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32);
    ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36); ch.writeUInt32LE(0, 38); ch.writeUInt32LE(offset, 42);
    central.push(ch, nameBuf);
    offset += lh.length + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const count = Object.keys(files).length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6); eocd.writeUInt16LE(count, 8);
  eocd.writeUInt16LE(count, 10); eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(offset, 16); eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...parts, cd, eocd]);
}
function fakePe(size = 128) {
  const b = Buffer.alloc(size);
  b[0] = 0x4d; b[1] = 0x5a;
  b.writeUInt32LE(0x40, 0x3c);
  b[0x40] = 0x50; b[0x41] = 0x45; b[0x42] = 0; b[0x43] = 0;
  return b;
}
function sha256Buf(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}
function writeZip(file, files) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const buf = makeZip(files);
  fs.writeFileSync(file, buf);
  return { path: file, sha256: sha256Buf(buf), size: buf.length };
}


test('tokenizeArgs respeta comillas y espacios', () => {
  assert.deepEqual(tokenizeArgs('run "C:\\Games\\GTA VI\\game.exe" --execute --console {console}'), [
    'run', 'C:\\Games\\GTA VI\\game.exe', '--execute', '--console', '{console}',
  ]);
  assert.deepEqual(tokenizeArgs('   '), []);
  assert.deepEqual(tokenizeArgs('--foo="bar baz" x'), ['--foo=bar baz', 'x']);
  assert.deepEqual(tokenizeArgs('a  "b c"  d'), ['a', 'b c', 'd']);
});

test('expandVars expande %VARS% y ~', () => {
  assert.equal(expandVars('%LOCALAPPDATA%\\VODKA', { LOCALAPPDATA: 'C:\\L' }), 'C:\\L\\VODKA');
  assert.equal(expandVars('{portsDir}\\vodka', { portsDir: 'D:\\paddock\\ports' }).includes('{portsDir}'), true);
  assert.equal(expandVars('"C:\\con espacios\\x"'), 'C:\\con espacios\\x');
});

test('formatCommandLine cita argumentos con espacios', () => {
  assert.equal(quoteArg('C:\\a b\\c.exe'), '"C:\\a b\\c.exe"');
  const line = formatCommandLine('C:\\VODKA\\vodka.exe', ['run', 'D:\\Games\\Grand Theft Auto VI\\game\\game_scarlett_master.exe', '--execute']);
  assert.equal(line, 'C:\\VODKA\\vodka.exe run "D:\\Games\\Grand Theft Auto VI\\game\\game_scarlett_master.exe" --execute');
});

test('buildLaunchSpec para VODKA: comando, consola y variables', () => {
  const root = tempDir();
  const portDir = path.join(root, 'VODKA');
  touch(path.join(portDir, 'vodka.exe'));
  const gameRoot = path.join(root, 'Grand Theft Auto VI');
  const gameExe = path.join(gameRoot, 'game', 'game_scarlett_master.exe');
  touch(gameExe);
  const port = catalogPort('vodka');
  port.folder = portDir;
  const spec = buildLaunchSpec({
    port,
    game: { exe: gameExe, extraArgs: '--foo "bar baz"', env: { EXTRA: '1' } },
    settings: { console: 'series-x' },
    ctx: { portsDir: path.join(root, 'ports') },
    runId: 'rabc',
  });
  assert.equal(spec.ok, true, spec.errors.join('; '));
  assert.equal(spec.exe, path.join(portDir, 'vodka.exe'));
  assert.deepEqual(spec.args, ['run', gameExe, '--execute', '--console', 'series-x', '--foo', 'bar baz']);
  assert.equal(spec.cwd, portDir);
  assert.equal(spec.env.PADDOCK_RUNNER, 'vodka');
  assert.equal(spec.env.PADDOCK_TREE, 'rabc');
  assert.equal(spec.env.EXTRA, '1');
  assert.equal(spec.envOverrides.find((e) => e.name === 'PADDOCK_RUNNER').value, 'vodka');
});

test('buildLaunchSpec: consola por variable de entorno (XCL) sin argumento --console', () => {
  const root = tempDir();
  const portDir = path.join(root, 'xcl');
  touch(path.join(portDir, 'target', 'release', 'xcl.exe'));
  const gameExe = path.join(root, 'GTA', 'game', 'game_scarlett_master.exe');
  touch(gameExe);
  const port = catalogPort('xcl');
  port.folder = portDir;
  const spec = buildLaunchSpec({
    port,
    game: { exe: gameExe, extraArgs: '', env: {} },
    settings: { console: 'series-s' },
    ctx: { portsDir: path.join(root, 'ports') },
  });
  assert.equal(spec.ok, true, spec.errors.join('; '));
  assert.deepEqual(spec.args, ['run', path.dirname(gameExe)]);
  assert.equal(spec.env.XCL_DEVICE_TYPE, 'series-s');
  assert.equal(spec.envOverrides.some((e) => e.name === 'XCL_DEVICE_TYPE' && e.label === 'consola'), true);
});

test('buildLaunchSpec: modo arg sin {console} añade --console al final', () => {
  const root = tempDir();
  const portDir = path.join(root, 'port');
  touch(path.join(portDir, 'run.exe'));
  const gameExe = path.join(root, 'GTA', 'game', 'game_scarlett_master.exe');
  touch(gameExe);
  const port = configModule.normalizePort({
    id: 'mio', name: 'Mío', folder: portDir, exe: 'run.exe', args: 'run "{gameExe}" --execute', consoleMode: 'arg',
  });
  const spec = buildLaunchSpec({ port, game: { exe: gameExe, extraArgs: '', env: {} }, settings: { console: 'series-s' }, ctx: { portsDir: root } });
  assert.equal(spec.ok, true);
  assert.deepEqual(spec.args, ['run', gameExe, '--execute', '--console', 'series-s']);
});

test('buildLaunchSpec: expande variables con marcadores y presetArgs', () => {
  const root = tempDir();
  const portDir = path.join(root, 'larp', 'Larp');
  touch(path.join(portDir, 'bin', 'larp.exe'));
  const gameExe = path.join(root, 'GTA', 'game', 'game_scarlett_master.exe');
  touch(gameExe);
  const port = catalogPort('larp');
  port.folder = portDir;
  port.presetArgs = '--rt';
  port.env.LARP_RESOLUTION = '2560x1440';
  const spec = buildLaunchSpec({ port, game: { exe: gameExe, extraArgs: '', env: {} }, settings: { console: 'series-s' }, ctx: { portsDir: root } });
  assert.equal(spec.ok, true, spec.errors.join('; '));
  assert.equal(spec.exe, path.join(portDir, 'bin', 'larp.exe'));
  assert.equal(spec.env.LARP_DATA_DIR, path.join(portDir, 'data'));
  assert.equal(spec.env.LARP_RESOLUTION, '2560x1440');
  assert.deepEqual(spec.args.slice(-1), ['--rt']);
});

test('buildLaunchSpec: workDir admite marcadores y cae a la carpeta del port si no existe', () => {
  const root = tempDir();
  const portDir = path.join(root, 'VODKA');
  touch(path.join(portDir, 'vodka.exe'));
  const gameExe = path.join(root, 'GTA', 'game', 'game_scarlett_master.exe');
  touch(gameExe);
  const port = catalogPort('vodka');
  port.folder = portDir;
  const base = { port, game: { exe: gameExe, extraArgs: '', env: {} }, settings: { console: 'series-s' }, ctx: { portsDir: root } };
  // Sin workDir: se usa la carpeta del port.
  assert.equal(buildLaunchSpec(base).cwd, portDir);
  // Con workDir y marcador {gameDir}: se usa esa carpeta.
  const withWd = buildLaunchSpec({ ...base, port: { ...port, workDir: '{gameDir}' } });
  assert.equal(withWd.cwd, path.dirname(gameExe));
  // Si la carpeta de workDir no existe, se vuelve a la carpeta del port.
  const badWd = buildLaunchSpec({ ...base, port: { ...port, workDir: path.join(root, 'no-existe') } });
  assert.equal(badWd.cwd, portDir);
});

test('buildLaunchSpec: errores claros si falta ejecutable o juego', () => {
  const root = tempDir();
  const port = catalogPort('vodka');
  port.folder = path.join(root, 'no-existe');
  const spec = buildLaunchSpec({ port, game: { exe: '', extraArgs: '', env: {} }, settings: {}, ctx: { portsDir: root } });
  assert.equal(spec.ok, false);
  assert.match(spec.errors.join(' '), /ejecutable de VODKA/);
  assert.match(spec.errors.join(' '), /ejecutable del juego/);
});

test('buildLaunchSpec: un port con lanzador propio (Leila) no exige el juego en la plantilla', () => {
  const root = tempDir();
  const portDir = path.join(root, 'leila');
  touch(path.join(portDir, 'Leila.exe'));
  const port = catalogPort('leila');
  port.folder = portDir;
  const spec = buildLaunchSpec({ port, game: { exe: '', extraArgs: '', env: {} }, settings: {}, ctx: { portsDir: root } });
  assert.equal(spec.ok, true, spec.errors.join('; '));
  assert.deepEqual(spec.args, []);
});

test('normalizeConfig: catálogo completo, ocultar/restaurar y puerto activo válido', () => {
  const cfg = configModule.normalizeConfig(null);
  assert.equal(cfg.ports.length, CATALOG.length);
  assert.ok(cfg.ports.some((p) => p.id === 'vodka'));
  // Sin instalaciones detectadas todavía no hay port activo (se elige al detectar).
  assert.equal(cfg.activePortId, null);
  const hidden = configModule.normalizeConfig({ ...cfg, hiddenBuiltins: ['darner'], activePortId: 'vodka' });
  assert.equal(hidden.ports.some((p) => p.id === 'darner'), false);
  assert.equal(hidden.activePortId, null);
  // Los perfiles `win` de ports del catálogo se refrescan desde catalog.js aunque
  // config.json conserve una copia antigua (p. ej. baseFps de versiones previas).
  const stale = configModule.normalizeConfig({ ...cfg, ports: cfg.ports.map((p) => (p.id === 'vodka' ? { ...p, win: { ...p.win, baseFps: 64 } } : p)) });
  assert.equal(stale.ports.find((p) => p.id === 'vodka').win.baseFps, catalogPort('vodka').win.baseFps);
  // Un port personalizado sin catálogo conserva su propio perfil si lo trae.
  const customWin = configModule.normalizeConfig({ ports: [{ id: 'custom-win', name: 'Custom', source: 'custom', exe: 'x.exe', folder: '', win: { baseFps: 33 } }], hiddenBuiltins: CATALOG.map((c) => c.id) });
  assert.equal(customWin.ports.find((p) => p.id === 'custom-win').win.baseFps, 33);
  // Un port no instalado no puede quedar como activo: sin instalados, queda vacío.
  const notInstalled = configModule.normalizeConfig({ ports: [{ id: 'mio', name: 'Mío', source: 'custom', exe: 'x.exe', folder: '' }], activePortId: 'mio', hiddenBuiltins: CATALOG.map((c) => c.id) });
  assert.equal(notInstalled.activePortId, null);
  // Si hay uno instalado, se elige ese aunque el activo guardado no lo esté.
  const root = tempDir();
  touch(path.join(root, 'port', 'x.exe'));
  const withInstalled = configModule.normalizeConfig({
    ports: [{ id: 'otro', name: 'Otro', source: 'custom', exe: 'x.exe', folder: path.join(root, 'no') }, { id: 'mio', name: 'Mío', source: 'custom', exe: 'x.exe', folder: path.join(root, 'port') }],
    activePortId: 'otro',
    hiddenBuiltins: CATALOG.map((c) => c.id),
  });
  assert.equal(withInstalled.activePortId, 'mio');
});

test('parseGpu reconoce NVIDIA RTX 5070 Ti, AMD RX 7800 XT, Intel e iGPU', () => {
  const { parseGpu, gpuVendor, prettyDriver } = require('../src/hardware');
  const nv = parseGpu('NVIDIA GeForce RTX 5070 Ti', 17094934528, '32.0.16.2147');
  assert.equal(nv.vendor, 'nvidia');
  assert.equal(nv.vramGb, 16);
  assert.equal(nv.perfFactor, 1.5);
  assert.equal(nv.rayTracing, true);
  assert.equal(nv.dlssFg, true);
  assert.equal(nv.mfg, true);
  assert.equal(nv.driverPretty, '621.47');

  const amd = parseGpu('AMD Radeon RX 7800 XT', 16 * 1024 ** 3, '31.0.24033.1003');
  assert.equal(amd.vendor, 'amd');
  assert.equal(amd.vramGb, 16);
  assert.equal(amd.rayTracing, true);
  assert.equal(amd.fsrFg, true);
  assert.equal(amd.dlssFg, false);
  assert.equal(amd.perfFactor, 1.14);
  assert.equal(amd.driverPretty, '31.0.24033.1003');

  const arc = parseGpu('Intel(R) Arc(TM) B580 Graphics', 12 * 1024 ** 3, '');
  assert.equal(arc.vendor, 'intel');
  assert.equal(arc.kind, 'intel-arc');
  assert.equal(arc.xessFg, true);
  assert.equal(arc.rayTracing, true);

  const igpu = parseGpu('Intel(R) UHD Graphics 770', 0, '');
  assert.equal(igpu.vendor, 'intel');
  assert.equal(igpu.kind, 'intel-igpu');
  assert.equal(igpu.rayTracing, false);
  assert.equal(igpu.vramGb, 0);

  const laptop = parseGpu('NVIDIA GeForce RTX 4060 Laptop GPU', 8 * 1024 ** 3, '');
  assert.equal(laptop.laptop, true);
  assert.ok(Math.abs(laptop.perfFactor - 0.71) < 0.011);
  assert.equal(gpuVendor('Radeon RX 7600'), 'amd');
  assert.equal(prettyDriver('nvidia', '32.0.15.6094'), '560.94');
});

test('rankPorts: nota conjunta con FPS, fidelidad, estabilidad, memoria, probadores y calidad; Larp More Better por delante de VODKA', () => {
  const advisor = require('../src/advisor');
  const hw = {
    detected: true,
    gpu: { name: 'NVIDIA GeForce RTX 5070 Ti', vendor: 'nvidia', vramGb: 16, perfFactor: 1.5, rayTracing: true, dlssFg: true, mfg: true, fsrFg: true, xessFg: false },
    display: { width: 2560, height: 1440 },
  };
  const ports = CATALOG.map((entry) => {
    const p = catalogPort(entry.id);
    p.installed = entry.id === 'vodka';
    p.folder = entry.id === 'vodka' ? 'C:\\VODKA' : '';
    return p;
  });
  const result = advisor.rankPorts(ports, hw);
  assert.equal(result.ready, true);
  assert.equal(result.bestPortId, 'larp-more-better');
  assert.equal(result.ranking[0].grade, 'La mejor opción para tu equipo');
  assert.ok(result.ranking[0].score >= 80 && result.ranking[0].score <= 95, `puntuación ${result.ranking[0].score}`);
  assert.equal(result.ranking.length, ports.length);
  // Los pesos suman 100 y están todos los factores en el desglose.
  const weights = result.weights;
  assert.equal(Object.values(weights).reduce((a, b) => a + b, 0), 100);
  const best = result.ranking[0];
  assert.equal(best.portId, 'larp-more-better');
  assert.ok(best.fps > result.ranking.find((r) => r.portId === 'vodka').fps, 'Larp More Better da más FPS estimados que VODKA');
  assert.equal(best.factors.length, 7);
  for (const f of best.factors) {
    assert.ok(f.key && f.label && f.weight > 0, `factor ${f.key}`);
    assert.ok(typeof f.detail === 'string' && f.detail.length > 10);
  }
  // Sin dato de fidelidad/probadores en Larp More Better: no cuentan y se marcan como no disponibles.
  const bestFid = best.factors.find((f) => f.key === 'fidelidad');
  const bestProb = best.factors.find((f) => f.key === 'probadores');
  assert.equal(bestFid.available, false);
  assert.equal(bestProb.available, false);
  assert.ok(best.cautions.some((c) => /fidelidad/i.test(c)));
  assert.ok(best.reasons.some((r) => /más FPS reales/.test(r)));
  assert.ok(best.reasons.some((r) => /BuildWatch/.test(r)));
  // VODKA: instalada no suma puntos (solo desempata), pero sí cuenta fidelidad, probadores y estabilidad.
  const vodka = result.ranking.find((r) => r.portId === 'vodka');
  assert.ok(vodka.rank >= 2, 'VODKA no es la primera solo por estar instalada');
  const vf = Object.fromEntries(vodka.factors.map((f) => [f.key, f]));
  assert.equal(vf.fidelidad.available, true);
  assert.equal(vf.fidelidad.score, 87);
  assert.equal(vf.estabilidad.available, true);
  assert.ok(vf.estabilidad.score >= 90, `estabilidad ${vf.estabilidad.score}`);
  assert.equal(vf.probadores.available, true);
  assert.equal(vf.probadores.score, 100, '625 probadores dan la confianza máxima');
  assert.equal(vf.calidad.score, 92.7);
  assert.equal(vf.rendimiento.value, `${vodka.fps} fps`);
  // Puertos sin datos de PortWatch usan valores neutros razonables (no quedan arriba).
  const leila = result.ranking.find((r) => r.portId === 'leila');
  assert.ok(leila.factors.find((f) => f.key === 'calidad').neutral === true);
  assert.ok(leila.cautions.some((c) => /sin datos/i.test(c)));
  assert.ok(result.ranking.findIndex((r) => r.portId === 'leila') > 5, 'Leila no destaca sin datos comunitarios');
  // Vesper (solo AMD) y VODKA RDNA no destacan en NVIDIA.
  assert.ok(result.ranking.findIndex((r) => r.portId === 'vesper') > 10);
  assert.ok(result.ranking.findIndex((r) => r.portId === 'vodka-rdna') > 10);
  assert.equal(result.recommended.console, 'series-x');
  assert.equal(result.recommended.rt, true);
  assert.equal(result.recommended.upscaler, 'dlss');
  assert.equal(result.recommended.resolution, '1440p');
  assert.equal(result.recommended.fg, false);
  // CGBJ (afinado para NVIDIA) puntúa peor en AMD que en NVIDIA.
  const hwAmd = { ...hw, gpu: { ...hw.gpu, name: 'AMD Radeon RX 7800 XT', vendor: 'amd', perfFactor: 1.14, dlssFg: false, mfg: false } };
  const amdRank = advisor.rankPorts(ports, hwAmd);
  const cgbjNv = result.ranking.find((r) => r.portId === 'cgbj').score;
  const cgbjAmd = amdRank.ranking.find((r) => r.portId === 'cgbj').score;
  assert.ok(cgbjAmd < cgbjNv, `CGBJ NVIDIA ${cgbjNv} vs AMD ${cgbjAmd}`);
  assert.equal(amdRank.recommended.upscaler, 'fsr');
  // En AMD los ports Radeon (larp-amd, vesper, vodka-rdna) suben posiciones.
  assert.ok(amdRank.ranking.findIndex((r) => r.portId === 'vesper') < result.ranking.findIndex((r) => r.portId === 'vesper'));
  // Con 8 GB y pantalla 1080p el perfil recomendado baja a Series S y RT off.
  const hwSmall = { detected: true, gpu: { ...hwAmd.gpu, name: 'AMD Radeon RX 7600', vramGb: 8, perfFactor: 0.72, rayTracing: true }, display: { width: 1920, height: 1080 } };
  const smallRec = advisor.recommendOptions(hwSmall);
  assert.equal(smallRec.console, 'series-s');
  assert.equal(smallRec.rt, false);
  assert.equal(smallRec.resolution, '1080p');
  const smallRank = advisor.rankPorts(ports, hwSmall);
  const justcitySmall = smallRank.ranking.find((r) => r.portId === 'justcity');
  assert.ok(justcitySmall.factors.find((f) => f.key === 'memoria').score < 60, 'con 8 GB de VRAM la memoria de JustCity penaliza');
  assert.equal(advisor.rankPorts(ports, null).ready, false);
  // Fórmulas auxiliares
  assert.equal(advisor.fitVramScore(9, 16), 100);
  assert.equal(advisor.fitVramScore(14, 16), 80);
  assert.equal(advisor.fitVramScore(20, 16), 0);
  assert.equal(advisor.stabilityScore(0), 100);
  assert.equal(advisor.stabilityScore(1), 50);
  assert.equal(advisor.stabilityScore(2), 0);
  assert.equal(advisor.testersScore(400), 100);
  assert.ok(advisor.testersScore(25) < 60 && advisor.testersScore(25) > 50);
});

test('estimateFps: FPS reales sin Frame Generation, y simulación de FG aparte (2x, MFG, FSR, XeSS)', () => {
  const advisor = require('../src/advisor');
  const hw = {
    detected: true,
    gpu: { name: 'NVIDIA GeForce RTX 5070 Ti', vendor: 'nvidia', vramGb: 16, perfFactor: 1.5, rayTracing: true, dlssFg: true, mfg: true, fsrFg: true, xessFg: false },
    display: { width: 2560, height: 1440 },
  };
  const vodka = catalogPort('vodka');
  // Referencia: VODKA calibra ~40 fps en RTX 3070 (Series S, 1080p, DLSS Calidad, RT, sin FG).
  const ref3070 = {
    detected: true,
    gpu: { name: 'NVIDIA GeForce RTX 3070', vendor: 'nvidia', vramGb: 8, perfFactor: 1, rayTracing: true, dlssFg: false, mfg: false, fsrFg: true, xessFg: false },
    cpu: { threads: 12 },
  };
  const refEst = advisor.estimateFps(vodka, ref3070, { console: 'series-s', rt: true, upscaler: 'dlss', quality: 'quality', resolution: '1080p', fg: false });
  assert.ok(refEst.fps >= 38 && refEst.fps <= 42, `referencia RTX 3070: ${refEst.fps} fps`);
  assert.equal(advisor.cpuFactor({ cpu: { threads: 12 } }), 0.95);
  assert.equal(advisor.cpuFactor({}), 1);

  // Sin Frame Generation: fotogramas reales.
  const base = advisor.estimateFps(vodka, hw, { console: 'series-x', rt: false, upscaler: 'native', resolution: '1440p', fg: false });
  assert.equal(base.fps, 39); // 26 × 1.5
  assert.equal(base.effective.rt, false);
  assert.equal(base.fgFps, null);
  assert.equal(base.rawFps, 39);
  // Pedir FG (false) u omitirlo da exactamente la misma estimación base.
  assert.equal(advisor.estimateFps(vodka, hw, { console: 'series-x', rt: false, upscaler: 'native', resolution: '1440p' }).fps, base.fps);

  const rt = advisor.estimateFps(vodka, hw, { console: 'series-x', rt: true, upscaler: 'dlss', quality: 'quality', resolution: '1440p', fg: false });
  assert.equal(rt.effective.rt, true);
  assert.equal(rt.effective.upscaler, 'dlss');
  assert.equal(rt.fps, 37); // 39 × 0.72 × 1.3 = 36,5 → 37
  assert.ok(rt.fps < base.fps, 'RT + DLSS Calidad debe dar menos que nativo sin RT en la estimación');

  const dlss = advisor.estimateFps(vodka, hw, { console: 'series-x', rt: false, upscaler: 'dlss', quality: 'quality', resolution: '1440p', fg: false });
  assert.equal(dlss.effective.upscaler, 'dlss');
  assert.equal(dlss.fps, 51);
  assert.ok(dlss.fps > base.fps);

  // Con Frame Generation: los FPS mostrados suben, pero los reales bajan un poco por el coste del FG.
  const fg = advisor.estimateFps(vodka, hw, { console: 'series-x', rt: false, upscaler: 'dlss', quality: 'quality', resolution: '1440p', fg: true });
  assert.equal(fg.effective.fg, 'dlssfg');
  assert.equal(fg.fgMult, 2);
  assert.equal(fg.rawFps, 47); // 51 × 0.93 de coste del FG
  assert.equal(fg.fps, 87); // 47 × 1.85
  assert.equal(fg.fgFps, fg.fps);
  assert.ok(fg.rawFps < dlss.fps, 'activar FG reduce ligeramente los FPS reales');
  assert.ok(fg.fps > fg.rawFps * 1.5, `${fg.fps} vs ${fg.rawFps}`);
  assert.ok(/^Con DLSS FG 2x/.test(fg.notes[0]) && /no reducen la latencia/.test(fg.notes[0]));

  // Multi Frame Generation 3x/4x solo en RTX 50.
  const mfg4 = advisor.estimateFps(vodka, hw, { console: 'series-x', rt: false, upscaler: 'dlss', quality: 'quality', resolution: '1440p', fg: true, fgMode: 'dlss', fgMult: '4x' });
  assert.equal(mfg4.effective.fg, 'dlssfg');
  assert.equal(mfg4.fgMult, 4);
  assert.equal(mfg4.fgLabel, 'DLSS MFG 4x');
  assert.equal(mfg4.fps, 146); // 47 × 3.1
  assert.ok(mfg4.fps > fg.fps * 1.25, 'MFG 4x supera claramente a FG 2x');
  const rtx4070 = { ...hw, gpu: { ...hw.gpu, name: 'NVIDIA GeForce RTX 4070', dlssFg: true, mfg: false } };
  const noMfg = advisor.estimateFps(vodka, rtx4070, { console: 'series-x', rt: false, upscaler: 'dlss', quality: 'quality', resolution: '1440p', fg: true, fgMode: 'dlss', fgMult: '4x' });
  assert.equal(noMfg.fgMult, 2);
  assert.ok(noMfg.notes.some((n) => /solo está disponible en RTX 50/.test(n)));
  // RTX 30 sin DLSS FG nativo: VODKA lo admite por mfgLegacy (MFG Unlocker) solo a 2x.
  const rtx3060 = { ...hw, gpu: { ...hw.gpu, name: 'NVIDIA GeForce RTX 3060', rayTracing: true, dlssFg: false, mfg: false } };
  const legacy = advisor.frameGenSupport(advisor.winProfile(vodka), rtx3060.gpu, 'nvidia');
  assert.equal(legacy.dlss, true);
  assert.equal(legacy.mfg, false);
  assert.equal(advisor.estimateFps(vodka, rtx3060, { console: 'series-x', rt: false, upscaler: 'native', resolution: '1440p', fg: true }).effective.fg, 'dlssfg');

  // FSR FG y XeSS FG solo generan 2x; XeSS FG exige GPU Intel.
  const fsr3 = advisor.estimateFps(vodka, hw, { console: 'series-x', rt: false, upscaler: 'dlss', quality: 'quality', resolution: '1440p', fg: true, fgMode: 'fsr', fgMult: '3x' });
  assert.equal(fsr3.effective.fg, 'fsrfg');
  assert.equal(fsr3.fgMult, 2);
  assert.equal(fsr3.fgLabel, 'FSR FG 2x');
  assert.ok(fsr3.notes.some((n) => /solo genera 2x/.test(n)));
  const xessOnNvidia = advisor.estimateFps(vodka, hw, { console: 'series-x', rt: false, upscaler: 'dlss', quality: 'quality', resolution: '1440p', fg: true, fgMode: 'xess' });
  assert.equal(xessOnNvidia.effective.fg, null);
  assert.equal(xessOnNvidia.fgFps, null);
  assert.ok(xessOnNvidia.notes.some((n) => /XeSS Frame Generation no está disponible: requiere una GPU Intel/.test(n)));
  const hwIntel = { ...hw, gpu: { name: 'Intel Arc B580', vendor: 'intel', vramGb: 12, perfFactor: 0.9, rayTracing: true, dlssFg: false, mfg: false, fsrFg: true, xessFg: true } };
  const xess = advisor.estimateFps(vodka, hwIntel, { console: 'series-x', rt: false, upscaler: 'native', resolution: '1440p', fg: true, fgMode: 'xess' });
  assert.equal(xess.effective.fg, 'xessfg');
  assert.equal(xess.fgLabel, 'XeSS FG 2x');
  assert.ok(xess.fps > xess.rawFps * 1.5);

  const seriesS = advisor.estimateFps(vodka, hw, { console: 'series-s', rt: false, upscaler: 'native', resolution: '1440p', fg: false });
  assert.equal(seriesS.fps, 51);
  assert.ok(seriesS.fps > base.fps);

  const uhd = advisor.estimateFps(vodka, hw, { console: 'series-x', rt: false, upscaler: 'native', resolution: '1080p', fg: false });
  const uhd4k = advisor.estimateFps(vodka, hw, { console: 'series-x', rt: false, upscaler: 'native', resolution: '4k', fg: false });
  assert.ok(uhd.fps > base.fps && uhd4k.fps < base.fps);

  // XCL no soporta RT, DLSS ni FG: se avisa y se estima sin esas opciones.
  const xcl = catalogPort('xcl');
  const xclEst = advisor.estimateFps(xcl, hw, { console: 'series-x', rt: true, upscaler: 'dlss', resolution: '1440p', fg: true });
  assert.equal(xclEst.effective.rt, false);
  assert.equal(xclEst.effective.upscaler, 'native');
  assert.equal(xclEst.effective.fg, null);
  assert.equal(xclEst.fps, xclEst.rawFps);
  assert.ok(xclEst.notes.some((n) => /no ofrece trazado de rayos/.test(n)));
  assert.ok(xclEst.notes.some((n) => /no soporta DLSS/.test(n)));
  assert.ok(xclEst.notes.some((n) => /Este port no soporta Frame Generation/.test(n)));

  // En una GPU AMD, DLSS no está disponible y se avisa; el FG automático usa FSR.
  const hwAmd = { ...hw, gpu: { ...hw.gpu, name: 'AMD Radeon RX 7800 XT', vendor: 'amd', perfFactor: 1.14, dlssFg: false, mfg: false } };
  const amdEst = advisor.estimateFps(vodka, hwAmd, { console: 'series-x', rt: false, upscaler: 'dlss', resolution: '1440p', fg: true });
  assert.equal(amdEst.effective.upscaler, 'native');
  assert.equal(amdEst.effective.fg, 'fsrfg');
  assert.ok(amdEst.notes.some((n) => /DLSS no está disponible en tu GPU/.test(n)));
  const dlssOnAmd = advisor.estimateFps(vodka, hwAmd, { console: 'series-x', rt: false, upscaler: 'native', resolution: '1440p', fg: true, fgMode: 'dlss' });
  assert.equal(dlssOnAmd.effective.fg, null);
  assert.ok(dlssOnAmd.notes.some((n) => /DLSS Frame Generation no está disponible: requiere una GPU NVIDIA RTX/.test(n)));
});

test('guessExeInFolder elige el ejecutable principal y descarta lanzadores/setup', () => {
  const folder = tempDir();
  fs.writeFileSync(path.join(folder, 'app.exe'), Buffer.alloc(300));
  fs.writeFileSync(path.join(folder, 'setup.exe'), Buffer.alloc(5000));
  fs.writeFileSync(path.join(folder, 'leeme.txt'), 'no es un ejecutable');
  assert.deepEqual(detect.guessExeInFolder(folder), { full: path.join(folder, 'app.exe'), rel: 'app.exe' });
  assert.equal(detect.guessExeInFolder(tempDir()), null);
  assert.equal(detect.guessExeInFolder(''), null);
  // Si solo hay lanzadores, no se inventa uno
  const onlyLaunchers = tempDir();
  fs.writeFileSync(path.join(onlyLaunchers, 'uninstall.exe'), Buffer.alloc(50));
  fs.writeFileSync(path.join(onlyLaunchers, 'launcher.exe'), Buffer.alloc(50));
  assert.equal(detect.guessExeInFolder(onlyLaunchers), null);
});

test('detectPort encuentra VODKA en una carpeta candidata y actualiza la carpeta', () => {  const root = tempDir();
  const previous = process.env.PADDOCK_DATA_DIR;
  process.env.PADDOCK_DATA_DIR = root;
  try {
    const ctx = detect.context(path.join(root, 'app'));
    touch(path.join(ctx.portsDir, 'vodka', 'vodka.exe'));
    const port = catalogPort('vodka');
    const result = detect.detectPort(port, ctx);
    assert.equal(result.installed, true);
    assert.equal(port.folder, path.join(ctx.portsDir, 'vodka'));
    assert.equal(port.exe, 'vodka.exe');
  } finally {
    if (previous === undefined) delete process.env.PADDOCK_DATA_DIR;
    else process.env.PADDOCK_DATA_DIR = previous;
  }
});

test('detectPort encuentra un paquete Larp con subcarpeta Larp\\bin\\larp.exe', () => {
  const root = tempDir();
  const previous = process.env.PADDOCK_DATA_DIR;
  process.env.PADDOCK_DATA_DIR = root;
  try {
    const ctx = detect.context(path.join(root, 'app'));
    const inner = path.join(ctx.portsDir, 'larp', 'Larp');
    touch(path.join(inner, 'bin', 'larp.exe'));
    const port = catalogPort('larp');
    const result = detect.detectPort(port, ctx);
    assert.equal(result.installed, true);
    assert.equal(port.folder, inner);
    assert.equal(port.exe, path.join('bin', 'larp.exe'));
  } finally {
    if (previous === undefined) delete process.env.PADDOCK_DATA_DIR;
    else process.env.PADDOCK_DATA_DIR = previous;
  }
});

test('inspectGameFolder reconoce game\\game_scarlett_master.exe', () => {
  const root = tempDir();
  const gameRoot = path.join(root, 'Grand Theft Auto VI');
  const exe = path.join(gameRoot, 'game', 'game_scarlett_master.exe');
  touch(exe);
  touch(path.join(gameRoot, 'game', 'unins000.exe'));
  const hit = detect.inspectGameFolder(gameRoot);
  assert.ok(hit);
  assert.equal(hit.exe, exe);
  assert.equal(hit.folder, gameRoot);
});

test('runnerToPort convierte una entrada de runners.json', () => {
  const cfg = configModule.normalizeConfig(null);
  const runner = {
    id: 'nuevo',
    name: 'Nuevo Port',
    gitUrl: 'https://github.com/x/nuevo.git',
    exe: 'target\\release\\victory.exe',
    launchArgs: 'run "{gameFolder}" --execute',
    notes: 'Notas',
    recommended: {
      amd: { summary: 'Para AMD', args: '--rt', env: [{ name: 'VICTORY_A', value: '1' }] },
    },
  };
  const port = detect.runnerToPort(runner, cfg);
  assert.ok(port);
  assert.equal(port.id, 'nuevo');
  assert.equal(port.args, 'run "{gameDir}" --execute');
  assert.equal(port.consoleMode, 'arg');
  assert.equal(port.source, 'imported');
  assert.equal(port.presets[0].id, 'amd');
  assert.equal(port.presets[0].env.VICTORY_A, '1');
  // Un id que ya existe en el catálogo no se duplica.
  assert.equal(detect.runnerToPort({ ...runner, id: 'xcl' }, cfg), null);
});

test('importRunnersJson añade solo ports nuevos y omite los personalizados vacíos', () => {
  const root = tempDir();
  const gameRoot = path.join(root, 'GTA');
  touch(path.join(gameRoot, 'game', 'game_scarlett_master.exe'));
  fs.mkdirSync(path.join(gameRoot, 'Data'), { recursive: true });
  fs.writeFileSync(path.join(gameRoot, 'Data', 'runners.json'), JSON.stringify([
    { id: 'custom', name: 'Custom Runner 1', gitUrl: '', exe: 'target\\release\\victory.exe', launchArgs: 'run "{gameExe}" --execute', recommended: {} },
    { id: 'xcl', name: 'XCL', exe: 'xcl.exe', launchArgs: 'run "{gameFolder}"' },
    { id: 'nuevo', name: 'Nuevo', gitUrl: 'https://x', exe: 'a.exe', launchArgs: 'run "{gameExe}" --execute', notes: 'n', recommended: {} },
  ]));
  const cfg = configModule.normalizeConfig(null);
  const result = detect.importRunnersJson(cfg, gameRoot);
  assert.deepEqual(result.added, ['Nuevo']);
  assert.ok(cfg.ports.some((p) => p.id === 'nuevo'));
});

test('readVodkaLauncherConfig lee dataDir, cacheDir, consola y resolución del lanzador', () => {
  const root = tempDir();
  assert.equal(detect.readVodkaLauncherConfig(root), null);
  const dir = path.join(root, 'app.skuza.vodka');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'launcher-config.json'), JSON.stringify({
    paths: { dataDir: 'C:\\Datos', cacheDir: 'C:\\Cache' },
    launch: { console: 'series-x', resolution: '2560x1440', skipIntro: true },
  }));
  const info = detect.readVodkaLauncherConfig(root);
  assert.ok(info);
  assert.equal(info.dataDir, 'C:\\Datos');
  assert.equal(info.cacheDir, 'C:\\Cache');
  assert.equal(info.console, 'series-x');
  assert.equal(info.resolution, '2560x1440');
  assert.equal(info.skipIntro, true);
});

test('saves: resuelve la carpeta de partidas, cuenta ranuras SARC y localiza orígenes', () => {
  const saves = require('../src/saves');
  const root = tempDir();
  const vodkaDir = path.join(root, 'VODKA');
  const larpDir = path.join(root, 'Larp');
  fs.mkdirSync(vodkaDir, { recursive: true });
  fs.mkdirSync(path.join(larpDir, 'bin'), { recursive: true });
  const vodkaData = path.join(root, 'appdata', 'app.skuza.vodka', 'data');
  const savesDir = path.join(vodkaData, '7952987A', 'saves');
  touch(path.join(savesDir, '0009000000000001', '0009000000000001', 'guid', 'SARC0000~abc', 'v6', '0'));
  touch(path.join(savesDir, '0009000000000001', '0009000000000001', 'guid', 'SARC0015~def', 'v1', '0'));
  touch(path.join(savesDir, '0009000000000001', '0009000000000001', 'guid', 'Player~123', 'v2', '0'));
  const ctx = { dataDir: path.join(root, 'paddock-data'), portsDir: path.join(root, 'ports'), appData: path.join(root, 'appdata'), localAppData: path.join(root, 'localappdata') };
  const cfg = { game: { exe: '' }, ports: [
    { id: 'vodka', name: 'VODKA', catalogId: 'vodka', folder: vodkaDir, env: { LARP_DATA_DIR: vodkaData } },
    { id: 'larp', name: 'larp', catalogId: 'larp', folder: larpDir, env: {} },
    { id: 'suelto', name: 'Suelto', catalogId: null, folder: path.join(root, 'no-existe'), env: {}, saveDir: path.join(root, 'mis-partidas') },
  ] };

  const locVodka = saves.resolveSaveLocation(cfg.ports[0], ctx, cfg);
  assert.equal(locVodka.savesDir, savesDir);
  assert.equal(locVodka.exists, true);
  const info = saves.inspectSaves(savesDir);
  assert.equal(info.slots, 2);
  assert.deepEqual(info.slotNames, ['SARC0000', 'SARC0015']);
  assert.equal(info.files, 3);

  const locLarp = saves.resolveSaveLocation(cfg.ports[1], ctx, cfg);
  assert.equal(locLarp.dataDir, path.join(larpDir, 'data'));
  assert.equal(locLarp.savesDir, path.join(larpDir, 'data', '7952987A', 'saves'));
  assert.equal(locLarp.exists, false);

  const locOverride = saves.resolveSaveLocation(cfg.ports[2], ctx, cfg);
  assert.equal(locOverride.isOverride, true);
  assert.equal(locOverride.savesDir, path.join(root, 'mis-partidas'));

  // Localizar partidas dentro de una carpeta cualquiera (data, 7952987A, saves o una copia).
  for (const candidate of [vodkaData, path.join(vodkaData, '7952987A'), savesDir]) {
    const found = saves.locateSavesRoot(candidate);
    assert.ok(found, `debería encontrar partidas en ${candidate}`);
    assert.equal(found.savesRoot, savesDir);
    assert.equal(found.slots, 2);
  }
  const backupRoot = path.join(root, 'backup');
  touch(path.join(backupRoot, 'saves', 'guid', 'SARC0001~zzz', 'v1', '0'));
  assert.equal(saves.locateSavesRoot(backupRoot).savesRoot, path.join(backupRoot, 'saves'));
  assert.equal(saves.locateSavesRoot(path.join(root, 'no-existe')), null);

  const ov = saves.overview({ cfg, ctx });
  assert.equal(ov.ports.length, 3);
  assert.equal(ov.ports[0].slots, 2);
  assert.ok(ov.sources.some((s) => s.id === 'port:vodka' && s.kind === 'port'));
  assert.ok(!ov.sources.some((s) => s.id === 'port:larp'));
});

test('saves: importar con copia automática, restaurar, copia manual, borrar y errores', () => {
  const saves = require('../src/saves');
  const root = tempDir();
  const vodkaDir = path.join(root, 'VODKA');
  const larpDir = path.join(root, 'Larp');
  fs.mkdirSync(vodkaDir, { recursive: true });
  fs.mkdirSync(path.join(larpDir, 'bin'), { recursive: true });
  const vodkaData = path.join(root, 'appdata', 'vodka', 'data');
  const srcSaves = path.join(vodkaData, '7952987A', 'saves');
  touch(path.join(srcSaves, 'g', 'SARC0000~a', 'v1', '0'));
  touch(path.join(srcSaves, 'g', 'SARC0001~b', 'v1', '0'));
  touch(path.join(srcSaves, 'g', 'Player~p', 'v1', '0'));
  const ctx = { dataDir: path.join(root, 'paddock-data'), portsDir: path.join(root, 'ports'), appData: path.join(root, 'appdata'), localAppData: path.join(root, 'localappdata') };
  const cfg = { game: { exe: '' }, ports: [
    { id: 'vodka', name: 'VODKA', catalogId: 'vodka', folder: vodkaDir, env: { LARP_DATA_DIR: vodkaData } },
    { id: 'larp', name: 'larp', catalogId: 'larp', folder: larpDir, env: {} },
    { id: 'leila', name: 'Leila', catalogId: 'leila', folder: path.join(root, 'no-existe'), env: {} },
  ] };

  // Un port no instalado no se puede tocar.
  assert.throws(() => saves.importSaves({ cfg, ctx, portId: 'leila', sourcePath: srcSaves }), /no está instalado/);

  // Importar en larp (vacío): no hay copia previa.
  const first = saves.importSaves({ cfg, ctx, portId: 'larp', sourcePath: srcSaves, sourceLabel: 'VODKA' });
  assert.equal(first.ok, true);
  assert.equal(first.backup, null);
  assert.equal(first.slots, 2);
  assert.equal(first.files, 3);
  const larpSaves = path.join(larpDir, 'data', '7952987A', 'saves');
  assert.equal(first.targetSavesDir, larpSaves);
  assert.equal(saves.inspectSaves(larpSaves).files, 3);

  // Cambiar las partidas de larp y volver a importar: se guarda copia automática.
  touch(path.join(larpSaves, 'extra.txt'));
  assert.equal(saves.inspectSaves(larpSaves).files, 4);
  const second = saves.importSaves({ cfg, ctx, portId: 'larp', sourcePath: path.join(vodkaData, '7952987A'), sourceLabel: 'VODKA' });
  assert.ok(second.backup && second.backup.id.startsWith('auto-'));
  assert.equal(saves.inspectSaves(larpSaves).files, 3);
  assert.ok(!fs.existsSync(path.join(larpSaves, 'extra.txt')));

  // Restaurar la copia automática devuelve el archivo extra (y antes guarda otra copia).
  const restored = saves.restoreBackup({ cfg, ctx, portId: 'larp', backupId: second.backup.id });
  assert.ok(restored.autoBackup);
  assert.equal(saves.inspectSaves(larpSaves).files, 4);
  assert.ok(fs.existsSync(path.join(larpSaves, 'extra.txt')));

  // Copia manual, listado y borrado de copia.
  const manual = saves.backupPortSaves({ cfg, ctx, portId: 'larp', note: 'antes del parche' });
  assert.ok(manual.backup.id.startsWith('2'));
  const list = saves.listBackups(ctx, 'larp');
  assert.ok(list.length >= 3);
  assert.equal(list[0].note, 'antes del parche');
  saves.deleteBackup({ ctx, portId: 'larp', backupId: manual.backup.id });
  assert.ok(!saves.listBackups(ctx, 'larp').some((b) => b.id === manual.backup.id));

  // Borrar partidas: guarda copia y deja la carpeta sin archivos.
  const cleared = saves.clearPortSaves({ cfg, ctx, portId: 'larp' });
  assert.ok(cleared.backup);
  assert.equal(saves.inspectSaves(larpSaves).files, 0);

  // Importar desde la misma carpeta del port es un error claro.
  assert.throws(() => saves.importSaves({ cfg, ctx, portId: 'vodka', sourcePath: srcSaves }), /misma carpeta/);
  // Restaurar una copia inexistente.
  assert.throws(() => saves.restoreBackup({ cfg, ctx, portId: 'larp', backupId: 'no-existe' }), /ya no existe/);
});

test('saves: recoloca partidas de VODKA en la ruta que lee el juego', () => {
  const saves = require('../src/saves');
  const root = tempDir();
  const flat = path.join(root, 'flat');
  touch(path.join(flat, '00000000-0000-0000-0000-00007952987a', 'SARC0000~f3a9b4e1a0576c96', 'v5', '0'));
  touch(path.join(flat, '00000000-0000-0000-0000-00007952987a', 'SARC0000~f3a9b4e1a0576c96', 'v5', 'manifest'));
  touch(path.join(flat, '00000000-0000-0000-0000-00007952987a', 'Player~333dc56ddffd8ea0', 'v43', '0'));
  touch(path.join(flat, '00000000-0000-0000-0000-00007952987a', 'Player~333dc56ddffd8ea0', 'v43', 'manifest'));
  // Un contenedor antiguo sin version (SARC0099) se conserva al recolocar.
  touch(path.join(flat, '00000000-0000-0000-0000-00007952987a', 'SARC0099', 'save'));
  // Archivos y carpetas ajenos a las partidas VODKA no se pierden al recolocar.
  fs.writeFileSync(path.join(flat, 'notas.txt'), 'mis notas');
  touch(path.join(flat, 'otro-titulo', 'dato.bin'));
  assert.equal(saves.analyzeVodkaLayout(flat).needsRepair, true);
  const res = saves.normalizeVodkaTree(flat);
  assert.equal(res.changed, true);
  assert.equal(res.containers, 2);
  assert.equal(fs.readFileSync(path.join(flat, 'notas.txt'), 'utf8'), 'mis notas');
  assert.ok(fs.existsSync(path.join(flat, 'otro-titulo', 'dato.bin')));
  assert.ok(fs.existsSync(path.join(flat, '0009000000000001', '00000000-0000-0000-0000-00007952987a', 'SARC0000~f3a9b4e1a0576c96', 'v5', '0')));
  assert.ok(fs.existsSync(path.join(flat, '0009000000000001', '00000000-0000-0000-0000-00007952987a', 'Player~333dc56ddffd8ea0', 'v43', '0')));
  assert.ok(fs.existsSync(path.join(flat, '0009000000000001', '00000000-0000-0000-0000-00007952987a', 'SARC0099', 'save')));
  assert.equal(saves.analyzeVodkaLayout(flat).needsRepair, false);
  // Segunda pasada: ya es valido y no cambia nada.
  assert.equal(saves.normalizeVodkaTree(flat).changed, false);

  // Nivel de mas (perfil duplicado): lo sube a la ruta canonica sin dejar copias.
  const extra = path.join(root, 'extra');
  touch(path.join(extra, '0009000000000001', '0009000000000001', '00000000-0000-0000-0000-00007952987a', 'SARC0000~f3a9b4e1a0576c96', 'v2', '0'));
  touch(path.join(extra, '0009000000000001', '0009000000000001', '00000000-0000-0000-0000-00007952987a', 'SARC0000~f3a9b4e1a0576c96', 'v2', 'manifest'));
  const res2 = saves.normalizeVodkaTree(extra);
  assert.equal(res2.changed, true);
  assert.ok(fs.existsSync(path.join(extra, '0009000000000001', '00000000-0000-0000-0000-00007952987a', 'SARC0000~f3a9b4e1a0576c96', 'v2', '0')));
  assert.ok(!fs.existsSync(path.join(extra, '0009000000000001', '0009000000000001')));
});

test('saves: importar y restaurar en VODKA deja las partidas en la ruta canonica', () => {
  const saves = require('../src/saves');
  const root = tempDir();
  const vodkaDir = path.join(root, 'VODKA');
  fs.mkdirSync(vodkaDir, { recursive: true });
  const ctx = { dataDir: path.join(root, 'paddock-data'), portsDir: path.join(root, 'ports'), appData: path.join(root, 'appdata'), localAppData: path.join(root, 'localappdata') };
  const cfg = { game: { exe: '' }, ports: [
    { id: 'vodka', name: 'VODKA', catalogId: 'vodka', folder: vodkaDir, env: { LARP_DATA_DIR: path.join(root, 'vodka-data') } },
  ] };
  const live = path.join(root, 'vodka-data', '7952987A', 'saves');
  const container = 'SARC0000~f3a9b4e1a0576c96';
  const other = 'SARC0015~f3ad35e1a05a7da0';
  // Partidas actuales mal ubicadas (planas).
  touch(path.join(live, '00000000-0000-0000-0000-00007952987a', container, 'v1', '0'));
  touch(path.join(live, '00000000-0000-0000-0000-00007952987a', container, 'v1', 'manifest'));
  touch(path.join(live, '00000000-0000-0000-0000-00007952987a', other, 'v1', '0'));
  touch(path.join(live, '00000000-0000-0000-0000-00007952987a', other, 'v1', 'manifest'));
  assert.equal(saves.overview({ cfg, ctx }).ports[0].needsRepair, true);

  // Origen con un nivel de mas (perfil duplicado).
  const source = path.join(root, 'backup');
  const srcTree = path.join(source, '0009000000000001', '0009000000000001', '00000000-0000-0000-0000-00007952987a');
  touch(path.join(srcTree, container, 'v3', '0'));
  touch(path.join(srcTree, container, 'v3', 'manifest'));
  touch(path.join(srcTree, 'Player~333dc56ddffd8ea0', 'v9', '0'));
  touch(path.join(srcTree, 'Player~333dc56ddffd8ea0', 'v9', 'manifest'));

  const res = saves.importSaves({ cfg, ctx, portId: 'vodka', sourcePath: source, sourceLabel: 'copia' });
  assert.equal(res.slots, 1);
  assert.equal(res.files, 4);
  assert.ok(res.backup && res.backup.id.startsWith('auto-'));
  const canonical = path.join(live, '0009000000000001', '00000000-0000-0000-0000-00007952987a');
  assert.ok(fs.existsSync(path.join(canonical, container, 'v3', '0')));
  assert.ok(fs.existsSync(path.join(canonical, 'Player~333dc56ddffd8ea0', 'v9', '0')));
  assert.ok(!fs.existsSync(path.join(live, '0009000000000001', '0009000000000001')));
  assert.ok(!fs.existsSync(path.join(live, '00000000-0000-0000-0000-00007952987a')));
  const ov = saves.overview({ cfg, ctx });
  assert.equal(ov.ports[0].needsRepair, false);
  assert.equal(ov.ports[0].slots, 1);

  // Restaurar la copia automatica (arbol plano antiguo) vuelve a dejar la ruta canonica.
  const restored = saves.restoreBackup({ cfg, ctx, portId: 'vodka', backupId: res.backup.id });
  assert.equal(restored.slots, 2);
  assert.ok(fs.existsSync(path.join(canonical, container, 'v1', '0')));
  assert.ok(fs.existsSync(path.join(canonical, other, 'v1', '0')));
  assert.equal(saves.overview({ cfg, ctx }).ports[0].needsRepair, false);
});

test('saves: repairPortSaves recoloca partidas mal ubicadas y guarda copia automatica', () => {
  const saves = require('../src/saves');
  const root = tempDir();
  const vodkaDir = path.join(root, 'VODKA');
  fs.mkdirSync(vodkaDir, { recursive: true });
  const ctx = { dataDir: path.join(root, 'paddock-data'), portsDir: path.join(root, 'ports'), appData: path.join(root, 'appdata'), localAppData: path.join(root, 'localappdata') };
  const cfg = { game: { exe: '' }, ports: [
    { id: 'vodka', name: 'VODKA', catalogId: 'vodka', folder: vodkaDir, env: { LARP_DATA_DIR: path.join(root, 'vodka-data') } },
  ] };
  const live = path.join(root, 'vodka-data', '7952987A', 'saves');
  const container = 'SARC0000~f3a9b4e1a0576c96';
  touch(path.join(live, '00000000-0000-0000-0000-00007952987a', container, 'v7', '0'));
  touch(path.join(live, '00000000-0000-0000-0000-00007952987a', container, 'v7', 'manifest'));
  assert.equal(saves.overview({ cfg, ctx }).ports[0].needsRepair, true);

  const rep = saves.repairPortSaves({ cfg, ctx, portId: 'vodka' });
  assert.ok(rep.backup && rep.backup.id.startsWith('auto-'));
  assert.equal(rep.backup.note, 'Antes de reparar la ubicación de las partidas');
  assert.equal(rep.slots, 1);
  assert.equal(rep.files, 2);
  const canonical = path.join(live, '0009000000000001', '00000000-0000-0000-0000-00007952987a', container, 'v7', '0');
  assert.ok(fs.existsSync(canonical));
  assert.equal(saves.overview({ cfg, ctx }).ports[0].needsRepair, false);
  // Ya colocada: no vuelve a tocar ni a crear copias.
  const again = saves.repairPortSaves({ cfg, ctx, portId: 'vodka' });
  assert.equal(again.nothing, true);
  assert.equal(saves.listBackups(ctx, 'vodka').length, 1);
});

test('preload: permite todos los canales IPC que registra main.js', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'src', 'main.js'), 'utf8');
  const preload = fs.readFileSync(path.join(__dirname, '..', 'preload.js'), 'utf8');
  const allowed = new Set([...preload.matchAll(/'([A-Za-z]+:[A-Za-z-]+)'/g)].map((m) => m[1]));
  const channels = new Set([...main.matchAll(/handle\('([^']+)'/g)].map((m) => m[1]));
  assert.deepEqual([...channels].filter((c) => !allowed.has(c)), []);
});

test('larp-settings: tabla de equivalencias completa y reversible', () => {
  const ls = require('../src/larp-settings');
  const expected = [
    'LARP_DISPLAY_MODE', 'LARP_HDR', 'LARP_HDR_PAPER_WHITE', 'LARP_FRAME_RATE', 'LARP_UPSCALER',
    'LARP_UPSCALER_SCALE', 'LARP_SHARPENING', 'LARP_SHARPENER', 'LARP_RR', 'LARP_FRAME_GENERATION',
    'LARP_FRAME_GENERATOR', 'LARP_REFLEX', 'LARP_FRAME_WARP_MAX_DEG', 'LARP_TEXTURE_DETAIL',
    'LARP_DEPTH_OF_FIELD', 'LARP_FIRST_PERSON', 'LARP_VIGNETTE', 'LARP_AIM_VIGNETTE', 'LARP_DARK_EDGES',
    'LARP_HEAT_HAZE', 'LARP_DRAW_SCALE', 'LARP_CROWD_DENSITY', 'LARP_TRAFFIC_DENSITY', 'LARP_PANEL_SCALE',
  ];
  assert.deepEqual(Object.keys(ls.BRIDGE).sort(), expected.slice().sort());
  for (const [envKey, def] of Object.entries(ls.BRIDGE)) {
    assert.ok(def.ini && def.pairs.length, `${envKey} tiene clave ini y valores`);
    for (const [envVal, iniVal] of def.pairs) {
      assert.equal(ls.findPairByEnv(def, envVal.toUpperCase())[1], iniVal, `${envKey}=${envVal}`);
      assert.equal(ls.findPairByIni(def, iniVal.toUpperCase())[0], envVal, `${def.ini}=${iniVal}`);
    }
  }
  assert.equal(ls.findPairByEnv(ls.BRIDGE.LARP_FRAME_RATE, '120'), null);
  assert.equal(ls.findPairByIni(ls.BRIDGE.LARP_UPSCALER_SCALE, '0.6666667')[0], '0.6667');
  assert.equal(ls.findPairByIni(ls.BRIDGE.LARP_HDR, '1.0')[0], '1');
  assert.equal(ls.planLaunch({ port: { id: 'mandy', catalogId: 'mandy', env: {} }, spec: { ok: true, env: {} } }).applies, false);
  const missing = ls.planLaunch({
    port: { id: 'vodka', catalogId: 'vodka', folder: path.join(os.tmpdir(), 'paddock-no-existe-vodka'), env: {} },
    spec: { ok: true, env: { LOCALAPPDATA: path.join(os.tmpdir(), 'paddock-no-existe-localappdata') } },
  });
  assert.equal(missing.applies, false, 'sin carpeta de datos no se activa el puente');
});

test('larp-settings: applyIniChanges conserva comentarios, BOM y CRLF y añade claves en [picture]', () => {
  const { applyIniChanges, readIniValue } = require('../src/larp-settings');
  const before = '\uFEFF; cabecera\r\n[picture]\r\nframe_rate = 30 ; límite\r\nupscaler = fsr\r\n\r\n[untested]\r\ngamma = 1\r\n';
  const after = applyIniChanges(before, { upscaler: 'dlss', ray_reconstruction: 'on', frame_rate: '60' });
  assert.ok(after.startsWith('\uFEFF'));
  assert.ok(after.includes('\r\n'));
  assert.ok(after.endsWith('\r\n'));
  assert.equal(readIniValue(after, 'frame_rate'), '60');
  assert.ok(after.includes('frame_rate = 60 ; límite'), 'conserva el comentario en línea');
  assert.equal(readIniValue(after, 'upscaler'), 'dlss');
  assert.equal(readIniValue(after, 'ray_reconstruction'), 'on');
  assert.equal(readIniValue(after, 'gamma'), '1');
  assert.ok(after.indexOf('ray_reconstruction = on') < after.indexOf('[untested]'), 'la clave nueva va dentro de [picture]');
  assert.ok(after.includes('; cabecera'));
  const fromEmpty = applyIniChanges('', { hdr: 'on' });
  assert.equal(fromEmpty, '[picture]\nhdr = on\n');
  assert.equal(readIniValue(fromEmpty, 'hdr'), 'on');
  const noSection = applyIniChanges('; solo comentario\n', { hdr: 'on' });
  assert.ok(noSection.includes('[picture]\nhdr = on'));
});

test('larp-settings: sincroniza Paddock -> settings.ini, F10 en caliente -> Paddock y vuelta', () => {
  const ls = require('../src/larp-settings');
  const { buildLaunchSpec } = require('../src/launcher');
  const root = tempDir();
  const dataDir = path.join(root, 'vodka-data');
  const settingsDir = path.join(dataDir, '7952987A');
  fs.mkdirSync(settingsDir, { recursive: true });
  const iniPath = path.join(settingsDir, 'settings.ini');
  fs.writeFileSync(iniPath, '; ajustes\n[picture]\nframe_rate = 30 ; tope\nupscaler = fsr\nvignette = off\n', 'utf8');
  const portDir = path.join(root, 'VODKA');
  const gameDir = path.join(root, 'game');
  fs.mkdirSync(portDir, { recursive: true });
  fs.mkdirSync(gameDir, { recursive: true });
  touch(path.join(portDir, 'vodka.exe'));
  touch(path.join(gameDir, 'game_scarlett_master.exe'));
  const port = {
    id: 'vodka', catalogId: 'vodka', name: 'VODKA', folder: portDir, exe: 'vodka.exe',
    args: 'run "{gameExe}" --execute --console {console}', consoleMode: 'arg',
    env: {
      LARP_DATA_DIR: dataDir, LARP_RESOLUTION: '2560x1440',
      LARP_UPSCALER: 'dlss', LARP_RR: 'on', LARP_VIGNETTE: '0',
      LARP_TEXTURE_DETAIL: '2', LARP_UPSCALER_SCALE: '0.77',
      LARP_WEATHER_FIX: '1', LARP_FRAME_RATE: '120', LARP_RAIN_FIX: '1',
    },
    larpSynced: {},
  };
  const game = { exe: path.join(gameDir, 'game_scarlett_master.exe'), extraArgs: '', env: {} };
  const settings = { console: 'series-x' };
  const ctx = { portsDir: root };
  const spec1 = buildLaunchSpec({ port, game, settings, ctx });
  assert.equal(spec1.ok, true);
  const plan1 = ls.planLaunch({ port, spec: spec1 });
  assert.equal(plan1.applies, true);
  assert.equal(plan1.settingsPath, iniPath);
  for (const k of ['LARP_UPSCALER', 'LARP_RR', 'LARP_VIGNETTE', 'LARP_TEXTURE_DETAIL', 'LARP_UPSCALER_SCALE']) {
    assert.ok(plan1.dropEnv.includes(k), `dropEnv incluye ${k}`);
  }
  assert.ok(!plan1.dropEnv.includes('LARP_FRAME_RATE'), '120 fps no cabe en settings.ini: sigue por entorno');
  assert.ok(!plan1.dropEnv.includes('LARP_RESOLUTION'));
  assert.ok(!plan1.dropEnv.includes('LARP_WEATHER_FIX'));
  assert.ok(!plan1.dropEnv.includes('LARP_RAIN_FIX'));
  assert.ok(!plan1.dropEnv.includes('LARP_DATA_DIR'));
  // Primera sincronización: upscaler=fsr ya estaba en settings.ini (F10) y se
  // adopta en Paddock; lo que falta en el ini se escribe desde Paddock.
  assert.equal(plan1.iniChanges.upscaler, undefined);
  assert.equal(plan1.iniChanges.ray_reconstruction, 'on');
  assert.equal(plan1.iniChanges.vignette, undefined);
  assert.equal(plan1.iniChanges.texture_detail, '2 levels down');
  assert.equal(plan1.iniChanges.upscaler_mode, 'ultra quality');
  assert.equal(plan1.iniChanges.frame_rate, undefined, '120 fps no cabe en settings.ini: sigue por entorno');
  assert.deepEqual(plan1.envUpdates, { LARP_UPSCALER: 'fsr' });
  assert.deepEqual(port.larpSynced, {}, 'planificar no muta la config');
  const applied1 = ls.applyPlan({ port, plan: plan1 });
  assert.equal(applied1.ok, true);
  assert.equal(applied1.written, true);
  assert.equal(applied1.changedConfig, true);
  let ini = fs.readFileSync(iniPath, 'utf8');
  assert.ok(ini.includes('; ajustes'));
  assert.equal(ls.readIniValue(ini, 'upscaler'), 'fsr');
  assert.equal(ls.readIniValue(ini, 'ray_reconstruction'), 'on');
  assert.equal(ls.readIniValue(ini, 'vignette'), 'off');
  assert.equal(ls.readIniValue(ini, 'texture_detail'), '2 levels down');
  assert.equal(ls.readIniValue(ini, 'upscaler_mode'), 'ultra quality');
  assert.equal(ls.readIniValue(ini, 'frame_rate'), '30');
  assert.equal(port.env.LARP_UPSCALER, 'fsr');
  assert.equal(port.larpSynced.LARP_UPSCALER, 'fsr');
  assert.equal(port.larpSynced.LARP_RR, 'on');
  assert.equal(port.larpSynced.LARP_VIGNETTE, '0');
  assert.equal(port.larpSynced.LARP_TEXTURE_DETAIL, '2');
  assert.equal(port.larpSynced.LARP_FRAME_RATE, undefined);

  // Lanzamiento real: las opciones puenteadas ya no se pasan como entorno.
  const spec2 = buildLaunchSpec({ port, game, settings, ctx, omitEnv: plan1.dropEnv });
  assert.equal(spec2.ok, true);
  for (const k of ['LARP_UPSCALER', 'LARP_RR', 'LARP_VIGNETTE', 'LARP_TEXTURE_DETAIL', 'LARP_UPSCALER_SCALE']) {
    assert.equal(spec2.env[k], undefined, `${k} no se pasa al proceso`);
  }
  assert.equal(spec2.env.LARP_RESOLUTION, '2560x1440');
  assert.equal(spec2.env.LARP_WEATHER_FIX, '1');
  assert.equal(spec2.env.LARP_RAIN_FIX, '1');
  assert.equal(spec2.env.LARP_FRAME_RATE, '120', 'los FPS fuera de settings.ini siguen por entorno');
  assert.ok(!spec2.envOverrides.some((e) => e.name === 'LARP_UPSCALER'));

  // Sin cambios: no reescribe ni toca la config.
  const plan2 = ls.planLaunch({ port, spec: spec2 });
  assert.equal(plan2.applies, true);
  assert.deepEqual(plan2.iniChanges, {});
  assert.deepEqual(plan2.envUpdates, {});
  assert.equal(plan2.changedConfig, false);
  const applied2 = ls.applyPlan({ port, plan: plan2 });
  assert.equal(applied2.written, false);
  assert.equal(applied2.changedConfig, false);

  // F10 cambia en caliente: gana F10 y Paddock se actualiza.
  ini = ini
    .replace('upscaler = fsr', 'upscaler = dlss')
    .replace('ray_reconstruction = on', 'ray_reconstruction = off')
    .replace('vignette = off', 'vignette = on')
    .replace('texture_detail = 2 levels down', 'texture_detail = full')
    .replace('upscaler_mode = ultra quality', 'upscaler_mode = 0.58');
  fs.writeFileSync(iniPath, ini, 'utf8');
  const plan3 = ls.planLaunch({ port, spec: spec2 });
  assert.deepEqual(plan3.iniChanges, {});
  assert.deepEqual(plan3.envUpdates, {
    LARP_UPSCALER: 'dlss', LARP_RR: 'off', LARP_VIGNETTE: '1',
    LARP_TEXTURE_DETAIL: null, LARP_UPSCALER_SCALE: '0.58',
  });
  const applied3 = ls.applyPlan({ port, plan: plan3 });
  assert.equal(applied3.ok, true);
  assert.equal(applied3.written, false);
  assert.equal(applied3.changedConfig, true);
  assert.equal(port.env.LARP_UPSCALER, 'dlss');
  assert.equal(port.env.LARP_RR, 'off');
  assert.equal(port.env.LARP_VIGNETTE, '1');
  assert.equal(Object.prototype.hasOwnProperty.call(port.env, 'LARP_TEXTURE_DETAIL'), false);
  assert.equal(port.env.LARP_UPSCALER_SCALE, '0.58');

  // Paddock cambia el upscaler: gana Paddock y se escribe en el ini.
  port.env.LARP_UPSCALER = 'xess';
  const plan4 = ls.planLaunch({ port, spec: spec2 });
  assert.equal(plan4.iniChanges.upscaler, 'xess');
  assert.deepEqual(plan4.envUpdates, {});
  const applied4 = ls.applyPlan({ port, plan: plan4 });
  assert.equal(applied4.ok, true);
  assert.equal(ls.readIniValue(fs.readFileSync(iniPath, 'utf8'), 'upscaler'), 'xess');
});

test('larp-settings: la primera sincronizacion respeta lo cambiado con F10 (nitidez 0.6)', () => {
  const ls = require('../src/larp-settings');
  const root = tempDir();
  const dataDir = path.join(root, 'vodka-data');
  const settingsDir = path.join(dataDir, '7952987A');
  fs.mkdirSync(settingsDir, { recursive: true });
  const iniPath = path.join(settingsDir, 'settings.ini');
  fs.writeFileSync(iniPath, '[picture]\nupscaler_sharpening = 0.6\n', 'utf8');
  const spec = { ok: true, env: { LARP_DATA_DIR: dataDir } };
  // Caso real: Paddock tenía nitidez 1, pero en el juego se cambió a 0.6 con F10.
  const port = {
    id: 'vodka', catalogId: 'vodka',
    env: { LARP_DATA_DIR: dataDir, LARP_SHARPENING: '1' },
    larpSynced: {},
  };
  const plan = ls.planLaunch({ port, spec });
  assert.equal(plan.applies, true);
  assert.deepEqual(plan.iniChanges, {}, 'no pisa el 0.6 del juego');
  assert.deepEqual(plan.envUpdates, { LARP_SHARPENING: '0.6' });
  assert.ok(plan.dropEnv.includes('LARP_SHARPENING'));
  const applied = ls.applyPlan({ port, plan });
  assert.equal(applied.ok, true);
  assert.equal(applied.written, false);
  assert.equal(applied.changedConfig, true);
  assert.equal(port.env.LARP_SHARPENING, '0.6');
  assert.equal(port.larpSynced.LARP_SHARPENING, '0.6');
  assert.equal(ls.readIniValue(fs.readFileSync(iniPath, 'utf8'), 'upscaler_sharpening'), '0.6');
  // El siguiente lanzamiento ya no cambia nada y quita la variable del entorno.
  const plan2 = ls.planLaunch({ port, spec });
  assert.deepEqual(plan2.iniChanges, {});
  assert.deepEqual(plan2.envUpdates, {});
  assert.equal(plan2.changedConfig, false);
  assert.ok(plan2.dropEnv.includes('LARP_SHARPENING'));
  // pullFromIni (al arrancar Paddock o al cerrar el juego) también adopta el valor.
  const port2 = { id: 'vodka', catalogId: 'vodka', env: { LARP_DATA_DIR: dataDir, LARP_SHARPENING: '1' }, larpSynced: {} };
  const pulled = ls.pullFromIni({ port: port2, dataDir });
  assert.equal(pulled.changedConfig, true);
  assert.equal(port2.env.LARP_SHARPENING, '0.6');
  assert.equal(port2.larpSynced.LARP_SHARPENING, '0.6');
});

test('larp-settings: pullFromIni trae cambios de F10 sin pisar los de Paddock', () => {
  const ls = require('../src/larp-settings');
  const root = tempDir();
  const dataDir = path.join(root, 'vodka-data');
  const settingsDir = path.join(dataDir, '7952987A');
  fs.mkdirSync(settingsDir, { recursive: true });
  const iniPath = path.join(settingsDir, 'settings.ini');
  fs.writeFileSync(iniPath, '[picture]\nupscaler = fsr\nvignette = on\nray_reconstruction = on\n', 'utf8');
  const port = {
    id: 'vodka', catalogId: 'vodka',
    env: { LARP_DATA_DIR: dataDir, LARP_UPSCALER: 'dlss', LARP_VIGNETTE: '0', LARP_RR: 'off' },
    larpSynced: { LARP_UPSCALER: 'dlss', LARP_VIGNETTE: '0', LARP_RR: 'on' },
  };
  const before = fs.readFileSync(iniPath, 'utf8');
  const res = ls.pullFromIni({ port, dataDir });
  assert.equal(res.changedConfig, true);
  assert.equal(port.env.LARP_UPSCALER, 'fsr', 'F10: dlss -> fsr se refleja en Paddock');
  assert.equal(port.env.LARP_VIGNETTE, '1', 'F10: off -> on se refleja en Paddock');
  assert.equal(port.env.LARP_RR, 'off', 'el cambio de Paddock no se pisa');
  assert.equal(port.larpSynced.LARP_RR, 'on', 'el snapshot de RR sigue pendiente para el próximo lanzamiento');
  assert.equal(fs.readFileSync(iniPath, 'utf8'), before, 'pullFromIni no escribe settings.ini');
});

function modFixtureSetup() {
  const root = tempDir();
  const ctx = { dataDir: path.join(root, 'paddock-data'), localAppData: path.join(root, 'localappdata') };
  const portDir = path.join(root, 'vodka');
  fs.mkdirSync(portDir, { recursive: true });
  fs.writeFileSync(path.join(portDir, 'vodka.exe'), fakePe());
  const port = { id: 'vodka', catalogId: 'vodka', name: 'VODKA', folder: portDir, exe: 'vodka.exe', env: {} };
  const cfg = { activePortId: 'vodka', game: { exe: '' }, ports: [port] };
  return { root, ctx, portDir, port, cfg };
}
function downloadMap(map) {
  return async (url, dest) => {
    const src = map[url];
    if (!src) throw new Error(`URL de prueba sin archivo: ${url}`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  };
}
const cleanScan = async () => ({ status: 'clean', detail: 'Windows Defender no encontró amenazas.' });

test('keybinds: lee y escribe bindings.ini de VODKA con varias teclas, alias y lineas extra', () => {
  const kb = require('../src/keybinds');
  const raw = [
    '# comentario de usuario',
    '[Controls]',
    'Sensitivity = 0.2',
    'AimSensitivity = 0.002',
    'Prompts = keys',
    'NativeAim = 0',
    'KeyboardDriving = off',
    'VehicleAutoCenter = never',
    'Horn = P, Q',
    'YawLeft = Z',
    'AircraftYawLeft = Y',
    'A = Shift, Comma',
    'quick_throw = Grave',
    'Focus = CapsLock',
    'SprintMode = click',
    'UnknownKey = 42',
    '',
  ].join('\n');
  const { bindings, extras, warnings } = kb.parse(raw);
  assert.equal(bindings.sensitivity, 0.2);
  assert.equal(bindings.aimSensitivity, 0.002);
  assert.equal(bindings.prompts, 'keys');
  assert.equal(bindings.nativeAim, false);
  assert.equal(bindings.keyboardDriving, false);
  assert.equal(bindings.vehicleAutoCenter, 'off');
  assert.equal(bindings.sprintMode, 'click');
  assert.deepEqual(bindings.keys.A, ['Shift', '0xBC']);
  assert.deepEqual(bindings.keys.QuickThrow, ['0xC0']);
  assert.deepEqual(bindings.keys.AircraftYawLeft, ['Y'], 'la ultima asignacion de una accion de una tecla gana');
  assert.deepEqual(bindings.keys.Horn, ['P'], 'en acciones de una tecla se usa la primera');
  assert.ok(warnings.some((w) => /Horn/.test(w)), 'avisa de teclas extra en Horn');
  assert.ok(extras.some((l) => l === '[Controls]'));
  assert.ok(extras.some((l) => l === 'UnknownKey = 42'));
  const text = kb.formatIni(bindings, extras);
  assert.ok(text.includes('Enabled = 1'));
  assert.ok(text.includes('A = Shift, 0xBC'));
  assert.ok(text.includes('Horn = P'));
  assert.ok(text.includes('QuickThrow = 0xC0'));
  assert.ok(text.includes('[Controls]\nUnknownKey = 42'));
  const again = kb.parse(text);
  assert.deepEqual(again.bindings, bindings);
  assert.throws(
    () => kb.validateAndNormalizeBindings({ ...kb.defaultBindings(), keys: { ...kb.defaultBindings().keys, Headlights: ['H', 'J'] } }),
    /solo admite una tecla/,
    'las acciones de una tecla no pueden guardar varias',
  );
});

test('keybinds: rescata el bindings.ini.new pendiente cuando VODKA no pudo renombrarlo', () => {
  const kb = require('../src/keybinds');
  const root = tempDir();
  const dir = path.join(root, 'VODKA');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'bindings.ini');
  const tmp = `${file}.new`;
  const base = '# comentario\nEnabled = 1\nSensitivity = 0.135\nAimSensitivity = 0.0015\n';
  const pending = base.replace('AimSensitivity = 0.0015', 'AimSensitivity = 0.001');
  fs.writeFileSync(file, base, 'utf8');
  const old = new Date(Date.now() - 5000);
  fs.utimesSync(file, old, old);
  fs.writeFileSync(tmp, pending, 'utf8');
  const waiting = kb.repairPendingBindings(file, { minAgeMs: 60000 });
  assert.equal(waiting.applied, false);
  assert.equal(waiting.waiting, true);
  assert.equal(fs.existsSync(tmp), true);
  const applied = kb.repairPendingBindings(file, { minAgeMs: 0 });
  assert.equal(applied.applied, true);
  assert.equal(fs.existsSync(tmp), false);
  assert.equal(fs.readFileSync(file, 'utf8'), pending);
  // Un .new inválido no se aplica ni pisa el bindings.ini válido.
  fs.writeFileSync(tmp, 'Enabled = 1\nAimSensitivity = no-es-numero\n', 'utf8');
  const invalid = kb.repairPendingBindings(file, { minAgeMs: 0 });
  assert.equal(invalid.applied, false);
  assert.equal(invalid.pending, true);
  assert.equal(fs.readFileSync(file, 'utf8'), pending);
  // Un .new más viejo que el bindings.ini real se descarta sin pisarlo.
  fs.writeFileSync(file, base, 'utf8');
  const future = new Date(Date.now() + 5000);
  fs.utimesSync(file, future, future);
  fs.writeFileSync(tmp, pending, 'utf8');
  const stale = kb.repairPendingBindings(file, { minAgeMs: 0 });
  assert.equal(stale.applied, false);
  assert.equal(stale.stale, true);
  assert.equal(fs.existsSync(tmp), false);
  assert.equal(fs.readFileSync(file, 'utf8'), base);
});

test('keybinds: resuelve, lee y guarda el bindings.ini del port con control de cambios externos', () => {
  const kb = require('../src/keybinds');
  const root = tempDir();
  const portDir = path.join(root, 'VODKA');
  const dataDir = path.join(root, 'data');
  fs.mkdirSync(portDir, { recursive: true });
  fs.mkdirSync(dataDir, { recursive: true });
  touch(path.join(portDir, 'vodka.exe'));
  const game = { exe: path.join(root, 'game', 'game_scarlett_master.exe') };
  const ctx = { portsDir: root };
  const port = {
    id: 'vodka', catalogId: 'vodka', name: 'VODKA', folder: portDir, exe: 'vodka.exe',
    env: { LARP_DATA_DIR: dataDir },
  };
  const file = path.join(portDir, 'bindings.ini');
  // Sin archivo: se muestran los valores por defecto y se crea al guardar.
  const first = kb.infoForPort({ port, game, ctx });
  assert.equal(first.supported, true);
  assert.equal(first.installed, true);
  assert.equal(first.path, file);
  assert.equal(first.exists, false);
  assert.equal(first.error, null);
  assert.deepEqual(first.bindings.keys.A, ['Shift', 'Enter']);
  const created = kb.writeForPort({
    port, game, ctx,
    payload: { expectedDigest: null, keys: { A: ['Shift', 'Enter', 'Z'], Headlights: ['J'] } },
  });
  assert.equal(created.ok, true);
  const saved = fs.readFileSync(file, 'utf8');
  assert.ok(saved.includes('A = Shift, Enter, Z'));
  assert.ok(saved.includes('Headlights = J'));
  const second = kb.infoForPort({ port, game, ctx });
  assert.equal(second.exists, true);
  assert.deepEqual(second.bindings.keys.A, ['Shift', 'Enter', 'Z']);
  assert.deepEqual(second.bindings.keys.Headlights, ['J']);
  // Un cambio externo (VODKA/F10) invalida el guardado con el digest antiguo.
  fs.writeFileSync(file, saved.replace('A = Shift, Enter, Z', 'A = Q'), 'utf8');
  assert.throws(
    () => kb.writeForPort({ port, game, ctx, payload: { expectedDigest: second.digest, keys: { A: ['P'] } } }),
    /ha cambiado fuera de Paddock/,
  );
  assert.ok(fs.readFileSync(file, 'utf8').includes('A = Q'), 'no pisa el cambio externo');
  // Al reabrir se lee lo que ha escrito VODKA.
  const afterExternal = kb.infoForPort({ port, game, ctx });
  assert.deepEqual(afterExternal.bindings.keys.A, ['Q']);
  // Si el ejecutable no tiene bindings.ini pero datos sí, se usa el de datos.
  fs.rmSync(file);
  const dataIni = path.join(dataDir, 'bindings.ini');
  fs.writeFileSync(dataIni, 'A = Enter\n', 'utf8');
  const fromData = kb.infoForPort({ port, game, ctx });
  assert.equal(fromData.path, dataIni);
  assert.deepEqual(fromData.bindings.keys.A, ['Enter']);
  // LARP_MNK_BINDINGS existente tiene prioridad.
  const explicit = path.join(root, 'mis-binds.ini');
  fs.writeFileSync(explicit, 'A = P\n', 'utf8');
  const portExplicit = { ...port, env: { ...port.env, LARP_MNK_BINDINGS: explicit } };
  const fromExplicit = kb.infoForPort({ port: portExplicit, game, ctx });
  assert.equal(fromExplicit.path, explicit);
  assert.deepEqual(fromExplicit.bindings.keys.A, ['P']);
  // Archivo dañado: se informa del error y al guardar se repara conservando Enabled.
  fs.writeFileSync(explicit, 'Enabled = 0\nA = NotAKey\n', 'utf8');
  const broken = kb.infoForPort({ port: portExplicit, game, ctx });
  assert.ok(/línea 2/.test(broken.error || ''), `error con linea: ${broken.error}`);
  kb.writeForPort({ port: portExplicit, game, ctx, payload: { expectedDigest: broken.digest, keys: {} } });
  const repaired = fs.readFileSync(explicit, 'utf8');
  assert.ok(repaired.includes('Enabled = 0'), 'conserva Enabled = 0');
  assert.ok(repaired.includes('A = Shift, Enter'), 'vuelve a los valores por defecto');
  assert.equal(kb.parse(repaired).bindings.enabled, false);
  // TrueKeys junto al ejecutable del juego se detecta para avisar en el editor.
  const truekeysFile = path.join(path.dirname(game.exe), 'truekeys.ini');
  fs.mkdirSync(path.dirname(truekeysFile), { recursive: true });
  fs.writeFileSync(truekeysFile, '[options]\nvodka = on\n', 'utf8');
  assert.equal(kb.infoForPort({ port, game, ctx }).truekeys, path.resolve(truekeysFile));
  fs.rmSync(truekeysFile);
  assert.equal(kb.infoForPort({ port, game, ctx }).truekeys, '');
});

test('mods: firma Ed25519 del indice, cache verificada y rechazo de indice manipulado', async () => {
  const mods = require('../src/mods');
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubB64 = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('base64');
  const body = Buffer.from(JSON.stringify({ schema: 1, generated: '2026-12-17T00:00:00Z', builds: mods.DEFAULT_BUILDS, mods: [] }));
  const sig = crypto.sign(null, body, privateKey).toString('base64');
  assert.equal(mods.verifyIndexSignature(body, sig, pubB64), true);
  const tampered = Buffer.from(body);
  tampered[tampered.length - 2] ^= 1;
  assert.equal(mods.verifyIndexSignature(tampered, sig, pubB64), false);
  assert.equal(mods.verifyIndexSignature(body, sig, mods.OFFICIAL_PUBLIC_KEY), false);
  assert.equal(mods.verifyIndexSignature(body, 'no-es-firma', pubB64), false);

  const ctx = { dataDir: tempDir(), localAppData: '' };
  const old = { url: process.env.PADDOCK_MODS_INDEX_URL, key: process.env.PADDOCK_MODS_PUBKEY };
  try {
    process.env.PADDOCK_MODS_INDEX_URL = 'http://127.0.0.1:59999/index.json';
    process.env.PADDOCK_MODS_PUBKEY = pubB64;
    const fakeRequest = async (url) => ({
      async *[Symbol.asyncIterator]() { yield Buffer.from(url.endsWith('.sig') ? sig : body); },
    });
    const res = await mods.ensureIndex(ctx, { force: true, request: fakeRequest });
    assert.equal(res.error, '');
    assert.equal(res.stale, false);
    assert.equal(res.index.schema, 1);
    assert.equal(res.index.mods.length, 0);
    const cached = mods.readIndexCache(ctx);
    assert.ok(cached && cached.index && cached.index.schema === 1);
    // Si el archivo cacheado se manipula, la firma ya no vale y se ignora.
    fs.writeFileSync(path.join(ctx.dataDir, 'mods-cache', 'index.json'), Buffer.concat([body, Buffer.from(' ')]));
    assert.equal(mods.readIndexCache(ctx), null);
    // Si la red falla y hay caché válida, se devuelve la caché como stale.
    fs.writeFileSync(path.join(ctx.dataDir, 'mods-cache', 'index.json'), body);
    const failing = async () => { throw new Error('sin conexión'); };
    const stale = await mods.ensureIndex(ctx, { force: true, request: failing });
    assert.equal(stale.stale, true);
    assert.ok(stale.index && stale.index.schema === 1);
    assert.match(stale.error, /sin conexión/);
    // Si la firma no coincide, no se guarda y no hay caché.
    const ctx2 = { dataDir: tempDir(), localAppData: '' };
    const badSig = async (url) => ({
      async *[Symbol.asyncIterator]() { yield Buffer.from(url.endsWith('.sig') ? Buffer.from('x'.repeat(64)).toString('base64') : body); },
    });
    const bad = await mods.ensureIndex(ctx2, { force: true, request: badSig });
    assert.equal(bad.index, null);
    assert.match(bad.error, /firma/i);
  } finally {
    if (old.url === undefined) delete process.env.PADDOCK_MODS_INDEX_URL; else process.env.PADDOCK_MODS_INDEX_URL = old.url;
    if (old.key === undefined) delete process.env.PADDOCK_MODS_PUBKEY; else process.env.PADDOCK_MODS_PUBKEY = old.key;
    fs.rmSync(ctx.dataDir, { recursive: true, force: true });
  }
});

test('mods: reglas de instalacion, compatibilidad por build y filtro de archivos peligrosos', () => {
  const mods = require('../src/mods');
  const builds = mods.DEFAULT_BUILDS;
  const vodka = builds.find((b) => b.id === 'vodka');
  const larp = builds.find((b) => b.id === 'larpcity');
  const darner = builds.find((b) => b.id === 'darner');

  // Glob y rutas de destino
  const files = [
    { path: 'Demo/plugins/hello.asi' }, { path: 'Demo/plugins/readme.txt' },
    { path: 'Demo/plugins/sub/extra.ini' }, { path: 'Demo/plugins/bad.exe' },
  ];
  const placements = mods.planVersionPlacements({
    install: [
      { from: 'Demo/plugins/**', to: '{exe}/plugins/' },
      { from: 'Demo/plugins/readme.txt', to: '{mods}/Docs/README.txt' },
    ],
  }, files);
  const rels = placements.map((p) => `${p.root}:${p.rel}`).sort();
  assert.deepEqual(rels, [
    'exe:plugins/hello.asi', 'exe:plugins/readme.txt', 'exe:plugins/sub/extra.ini', 'mods:Docs/README.txt',
  ]);
  assert.equal(placements.some((p) => /bad\.exe$/i.test(p.from)), false, 'los .exe de un glob se omiten');
  assert.throws(() => mods.planVersionPlacements({ install: [{ from: 'Demo/plugins/bad.exe', to: '{exe}/plugins/' }] }, files), /bloqueado/);
  assert.throws(() => mods.planVersionPlacements({ install: [{ from: 'x/**', to: '{mods}/../fuera/' }] }, files), /no permitida|no válida/);
  assert.throws(() => mods.planVersionPlacements({ install: [{ from: 'Demo/plugins/*.asi', to: '{mods}/file.asi' }] }, files), /carpeta/);
  assert.throws(() => mods.planVersionPlacements({ install: [{ from: 'no-existe/**', to: '{mods}/' }] }, files), /no está dentro/);
  assert.throws(() => mods.planVersionPlacements({ install: [{ from: 'a.asi', to: '{mods}/a.asi', program: true }] }, files), /no lo permite/);
  assert.equal(mods.tokenString({ root: 'mods', rel: 'Demo/x.ini' }), '{mods}/Demo/x.ini');

  // Compatibilidad
  const v = (over) => ({ version: '1.0.0', install: [{ from: 'a.asi', to: '{mods}/a.asi' }], builds: {}, ...over });
  assert.equal(mods.fitVersion(v({ builds: { vodka: 'works' } }), vodka, builds).fit, 'works');
  assert.equal(mods.fitVersion(v({ builds: { vodka: 'untested' } }), vodka, builds).fit, 'untested');
  assert.equal(mods.fitVersion(v({ builds: { vodka: 'broken' } }), vodka, builds).fit, 'broken');
  const via = mods.fitVersion(v({ builds: { larpcity: 'works' } }), vodka, builds);
  assert.equal(via.fit, 'likely');
  assert.equal(via.via, 'LarpCity');
  const madeFor = mods.fitVersion(v({ builds: { darner: 'untested' } }), vodka, builds);
  assert.equal(madeFor.fit, 'made_for');
  assert.deepEqual(madeFor.builds, ['Darner']);
  const impossible = mods.fitVersion(v({ builds: { darner: 'works' }, install: [{ from: 'a.asi', to: '{exe}/plugins/a.asi' }] }), darner, builds);
  assert.equal(impossible.fit, 'impossible');

  // Filas de instalación no permitidas
  assert.equal(mods.versionSupport(v({ install: [] })).ok, false);
  assert.equal(mods.versionSupport(v({ installer: { run: 'x' } })).ok, false);
  assert.equal(mods.versionSupport(v({ launch: [{ path: 'x.exe' }] })).ok, false);
  assert.equal(mods.versionSupport(v({ ini: [{ key: 'x' }] })).ok, false);
  assert.equal(mods.versionSupport(v({ install: [{ from: 'a.exe', to: '{mods}/a.exe', program: true }] })).ok, false);
  assert.equal(mods.versionSupport(v({})).ok, true);

  // Entradas de ZIP
  const e = (p, over = {}) => ({ path: p, size: 10, compressed: 10, link: false, dir: false, ...over });
  assert.throws(() => mods.validateArchiveEntries([e('../evil.dll')]), /no segura/);
  assert.throws(() => mods.validateArchiveEntries([e('/abs.dll')]), /no segura/);
  assert.throws(() => mods.validateArchiveEntries([e('C:/x.dll')]), /no segura/);
  assert.throws(() => mods.validateArchiveEntries([e('a.dll'), e('A.DLL')]), /duplicado/);
  assert.throws(() => mods.validateArchiveEntries([e('save.rpf')]), /juego/);
  assert.throws(() => mods.validateArchiveEntries([e('mod.dll', { link: true })]), /enlace/);
  assert.throws(() => mods.validateArchiveEntries([e('big.bin', { size: 5000000, compressed: 10 })]), /bomba ZIP/);
  assert.throws(() => mods.validateArchiveEntries([e('evil.exe')], { local: true }), /bloqueado/);
  assert.deepEqual(mods.validateArchiveEntries([e('evil.exe')], { local: false }).map((x) => x.path), ['evil.exe']);
  assert.equal(mods.isSafeRelPath('Demo/demo.ini'), true);
  assert.equal(mods.isSafeRelPath('Demo/..'), false);
  assert.equal(mods.isSafeRelPath('CON.txt'), false);

  // Rutas de port: VODKA/LarpCity usan la carpeta mods junto al exe; Darner/Victory su mods de LocalAppData.
  const root = tempDir();
  const mkPort = (id, catalogId, exeRel) => {
    const dir = path.join(root, id);
    fs.mkdirSync(path.dirname(path.join(dir, exeRel)), { recursive: true });
    fs.writeFileSync(path.join(dir, exeRel), fakePe());
    return { id, catalogId, name: id, folder: dir, exe: exeRel, env: {} };
  };
  const ctx = { dataDir: path.join(root, 'data'), localAppData: path.join(root, 'local') };
  const pcVodka = mods.resolvePortContext(mkPort('vodka', 'vodka', 'vodka.exe'), null, ctx);
  assert.equal(pcVodka.modsDir, path.join(root, 'vodka', 'mods'));
  assert.equal(pcVodka.nativeLoader, true);
  const pcLarp = mods.resolvePortContext(mkPort('larp', 'larp', 'bin\\larp.exe'), null, ctx);
  assert.equal(pcLarp.modsDir, path.join(root, 'larp', 'bin', 'mods'));
  const pcDarner = mods.resolvePortContext(mkPort('darner', 'darner', 'darner.exe'), null, ctx);
  assert.equal(pcDarner.modsDir, path.join(root, 'local', 'darner', 'mods'));
  assert.equal(pcDarner.buildId, 'darner');
  const pcVictory = mods.resolvePortContext(mkPort('cgbj', 'cgbj', 'target\\release\\victory.exe'), null, ctx);
  assert.equal(pcVictory.modsDir, path.join(root, 'local', 'victory', 'mods'));
  assert.equal(pcVictory.buildId, 'victory');
  const pcLeila = mods.resolvePortContext(mkPort('leila', 'leila', 'Leila.exe'), null, ctx);
  assert.equal(pcLeila.generic, true);
  assert.equal(pcLeila.modsDir, path.join(root, 'leila', 'mods'));
  fs.rmSync(root, { recursive: true, force: true });
});

test('mods: instalar comunidad con dependencias, actualizar, activar/desactivar y desinstalar', async () => {
  const mods = require('../src/mods');
  const { root, ctx, portDir, port, cfg } = modFixtureSetup();
  const fixtures = path.join(root, 'fixtures');
  const depZip = writeZip(path.join(fixtures, 'vise-test.zip'), {
    'ViseTest/plugins/core.asi': fakePe(),
    'ViseTest/scripts/core.luau': 'print("hola")',
  });
  const demoZip1 = writeZip(path.join(fixtures, 'demo1.zip'), {
    'Demo/plugins/demo.asi': fakePe(180),
    'Demo/plugins/bad.exe': fakePe(100),
    'Demo/data/demo.ini': 'default=1',
  });
  const demoZip2 = writeZip(path.join(fixtures, 'demo2.zip'), {
    'Demo/plugins/demo2.asi': fakePe(220),
    'Demo/plugins/readme.txt': 'nueva version',
    'Demo/data/demo.ini': 'new=2',
  });
  const depEntry = {
    id: 'vise-test', name: 'VISE Test', author: 'Autor', kind: 'framework', homepage: 'https://github.com/x/y',
    license: 'MIT', category: ['tools'], summary: { en: 'Dependencia de prueba' }, requires: [],
    versions: [{
      version: '1.0.0', released: '2026-12-15', keep_on_update: [],
      asset: { url: 'http://127.0.0.1/mods/vise-test.zip', sha256: depZip.sha256, size: depZip.size },
      builds: { vodka: 'works' },
      install: [{ from: 'ViseTest/plugins/**', to: '{exe}/plugins/' }, { from: 'ViseTest/scripts/**', to: '{exe}/scripts/' }],
    }],
  };
  const demoV1 = {
    version: '1.0.0', released: '2026-12-15', keep_on_update: ['{mods}/Demo/demo.ini'],
    asset: { url: 'http://127.0.0.1/mods/demo1.zip', sha256: demoZip1.sha256, size: demoZip1.size },
    builds: { vodka: 'works' },
    install: [{ from: 'Demo/plugins/**', to: '{exe}/plugins/' }, { from: 'Demo/data/**', to: '{mods}/Demo/' }],
  };
  const demoV2 = {
    ...demoV1, version: '1.1.0', released: '2026-12-16',
    asset: { url: 'http://127.0.0.1/mods/demo2.zip', sha256: demoZip2.sha256, size: demoZip2.size },
  };
  const demoEntry = {
    id: 'demo', name: 'Demo Mod', author: 'Autor', kind: 'mod', homepage: 'https://github.com/x/demo', license: 'MIT',
    category: ['gameplay'], summary: { en: 'Mod de prueba' }, description: { en: 'Descripcion de prueba' },
    how_to_use: { en: 'Pulsa F4' }, requires: [{ id: 'vise-test', min: '1.0.0' }], versions: [demoV1],
  };
  const badEntry = {
    id: 'bad-installer', name: 'Instalador raro', author: 'X', kind: 'mod', homepage: 'https://github.com/x/z', license: 'MIT',
    category: ['tools'], summary: { en: 'malo' }, install: [],
    versions: [{ version: '1.0.0', released: '2026-12-15', keep_on_update: [], asset: { url: 'http://127.0.0.1/mods/x.zip', sha256: 'a'.repeat(64), size: 10 }, builds: { vodka: 'works' }, install: [], installer: { run: 'setup.exe' } }],
  };
  const indexData = { index: { schema: 1, generated: '2026-12-17T00:00:00Z', builds: mods.DEFAULT_BUILDS, mods: [depEntry, demoEntry, badEntry] }, fetchedAt: '2026-12-17T00:00:00Z', stale: false, error: '' };
  const downloads = {
    'http://127.0.0.1/mods/vise-test.zip': depZip.path,
    'http://127.0.0.1/mods/demo1.zip': demoZip1.path,
    'http://127.0.0.1/mods/demo2.zip': demoZip2.path,
  };
  const deps = { allowTestHttp: true, downloadFile: downloadMap(downloads), scanDefender: cleanScan };

  // Biblioteca y detalle antes de instalar
  const lib = mods.library({ cfg, ctx, indexData, portId: 'vodka' });
  const demoLib = lib.mods.find((m) => m.id === 'demo');
  assert.equal(demoLib.installable, true);
  assert.equal(demoLib.fit.fit, 'works');
  assert.equal(demoLib.installed, null);
  assert.equal(lib.mods.find((m) => m.id === 'bad-installer').installable, false);
  assert.match(lib.mods.find((m) => m.id === 'bad-installer').blockedReason, /instalador/i);
  const det = mods.detail({ cfg, ctx, indexData, portId: 'vodka', id: 'demo' });
  assert.equal(det.description, 'Descripcion de prueba');
  assert.equal(det.requires[0].name, 'VISE Test');

  // Instalar demo: debe instalar primero la dependencia y saltarse los .exe del ZIP.
  const res = await mods.installCommunityMod({ ctx, port, indexData, id: 'demo', deps });
  assert.equal(res.ok, true);
  assert.deepEqual(res.installed.map((x) => x.id), ['vise-test', 'demo']);
  assert.equal(res.installed[0].dependency, true);
  assert.equal(res.installed[1].dependency, false);
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'core.asi')), true);
  assert.equal(fs.existsSync(path.join(portDir, 'scripts', 'core.luau')), true);
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'demo.asi')), true);
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'Demo', 'demo.ini')), true);
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'bad.exe')), false);
  let state = mods.loadState(ctx, 'vodka');
  assert.equal(state.mods['vise-test'].enabled, true);
  assert.equal(state.mods.demo.version, '1.0.0');
  assert.equal(state.mods.demo.scan.defender, 'clean');
  assert.equal(state.mods.demo.requires.includes('vise-test'), true);
  await assert.rejects(() => mods.installCommunityMod({ ctx, port, indexData, id: 'bad-installer', deps }), /no está disponible/);
  await assert.rejects(() => mods.installCommunityMod({ ctx, port, indexData, id: 'demo', deps }), /ya está instalado/);

  // Actualizar demo: conserva demo.ini (keep_on_update), quita demo.asi y pone demo2.asi.
  fs.writeFileSync(path.join(portDir, 'mods', 'Demo', 'demo.ini'), 'user=1');
  const indexData2 = { ...indexData, index: { ...indexData.index, mods: [depEntry, { ...demoEntry, versions: [demoV2, demoV1] }, badEntry] } };
  const upd = await mods.installCommunityMod({ ctx, port, indexData: indexData2, id: 'demo', deps });
  assert.equal(upd.ok, true);
  assert.deepEqual(upd.installed.map((x) => x.id), ['demo']);
  assert.equal(upd.installed[0].version, '1.1.0');
  state = mods.loadState(ctx, 'vodka');
  assert.equal(state.mods.demo.version, '1.1.0');
  assert.equal(fs.readFileSync(path.join(portDir, 'mods', 'Demo', 'demo.ini'), 'utf8'), 'user=1');
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'demo.asi')), false);
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'demo2.asi')), true);
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'readme.txt')), true);
  const lib2 = mods.library({ cfg, ctx, indexData: indexData2, portId: 'vodka' });
  assert.equal(lib2.mods.find((m) => m.id === 'demo').installed.version, '1.1.0');
  assert.equal(lib2.mods.find((m) => m.id === 'demo').updateAvailable, false);

  // Activar/desactivar: no deja desactivar una dependencia en uso; al activar demo reactiva la dependencia.
  assert.throws(() => mods.setModEnabled({ ctx, port, indexData: indexData2, key: 'vise-test', enabled: false }), /lo necesitan Demo Mod/);
  mods.setModEnabled({ ctx, port, indexData: indexData2, key: 'demo', enabled: false });
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'demo2.asi')), false);
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'demo2.asi.off')), true);
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'Demo', 'demo.ini')), false);
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'Demo', 'demo.ini.off')), true);
  mods.setModEnabled({ ctx, port, indexData: indexData2, key: 'vise-test', enabled: false });
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'core.asi.off')), true);
  const enabled = mods.setModEnabled({ ctx, port, indexData: indexData2, key: 'demo', enabled: true });
  assert.equal(enabled.ok, true);
  assert.ok(enabled.enabledDeps.includes('VISE Test'));
  state = mods.loadState(ctx, 'vodka');
  assert.equal(state.mods['vise-test'].enabled, true);
  assert.equal(state.mods.demo.enabled, true);
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'core.asi')), true);
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'demo2.asi')), true);

  // Archivos sueltos: detectar, desactivar y activar.
  const loosePath = path.join(portDir, 'mods', 'suelto.dll');
  fs.writeFileSync(loosePath, fakePe());
  const pc = mods.resolvePortContext(port, indexData2.index, ctx);
  let detected = mods.detectExternalMods(pc, state, indexData2.index);
  let looseGroup = detected.groups.find((g) => !g.libraryId && g.name === 'Suelto');
  assert.ok(looseGroup && looseGroup.enabled === true && looseGroup.files.length === 1);
  assert.equal(detected.groups.some((g) => /demo/i.test(g.name)), false, 'los mods gestionados no salen como detectados');
  assert.throws(() => mods.setModEnabled({ ctx, port, indexData: indexData2, key: 'vise-test', enabled: false }), /lo necesitan Demo Mod/);
  mods.setModEnabled({ ctx, port, indexData: indexData2, key: 'demo', enabled: false });
  mods.setModEnabled({ ctx, port, indexData: indexData2, key: 'vise-test', enabled: false });
  const offRes = mods.setExternalEnabled({ ctx, port, indexData: indexData2, key: looseGroup.key, enabled: false });
  assert.equal(offRes.changed, true);
  assert.equal(fs.existsSync(loosePath), false);
  assert.equal(fs.existsSync(`${loosePath}.off`), true);
  detected = mods.detectExternalMods(pc, mods.loadState(ctx, 'vodka'), indexData2.index);
  looseGroup = detected.groups.find((g) => g.name === 'Suelto');
  assert.ok(looseGroup && looseGroup.enabled === false && looseGroup.files[0].rel === 'suelto.dll');
  mods.setExternalEnabled({ ctx, port, indexData: indexData2, key: looseGroup.key, enabled: true });
  assert.equal(fs.existsSync(loosePath), true);

  // Desinstalar: bloqueado si otro mod lo necesita; después borra archivos y estado.
  mods.setModEnabled({ ctx, port, indexData: indexData2, key: 'demo', enabled: true });
  assert.throws(() => mods.uninstallMod({ ctx, port, indexData: indexData2, key: 'vise-test' }), /lo necesitan Demo Mod/);
  mods.uninstallMod({ ctx, port, indexData: indexData2, key: 'demo' });
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'demo2.asi')), false);
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'Demo', 'demo.ini')), false);
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'core.asi')), true);
  mods.uninstallMod({ ctx, port, indexData: indexData2, key: 'vise-test' });
  assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'core.asi')), false);
  assert.equal(fs.existsSync(path.join(portDir, 'scripts', 'core.luau')), false);
  state = mods.loadState(ctx, 'vodka');
  assert.deepEqual(Object.keys(state.mods), []);
  fs.rmSync(root, { recursive: true, force: true });
});

test('mods: instalar mods locales con filtro antivirus, ZIP y archivos sueltos', async () => {
  const mods = require('../src/mods');
  const { root, ctx, portDir, port, cfg } = modFixtureSetup();
  const base = path.join(root, 'entrada');
  fs.mkdirSync(base, { recursive: true });
  const dllFile = path.join(base, 'mi_mod.dll');
  const iniFile = path.join(base, 'mi_mod.ini');
  fs.writeFileSync(dllFile, fakePe());
  fs.writeFileSync(iniFile, 'config=1');
  const deps = { scanDefender: cleanScan };

  // Archivos sueltos: .dll + .ini se copian a mods del port.
  const local1 = await mods.installLocalMod({ ctx, port, files: [dllFile, iniFile], deps });
  assert.equal(local1.ok, true);
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'mi_mod.dll')), true);
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'mi_mod.ini')), true);
  let state = mods.loadState(ctx, 'vodka');
  const key1 = Object.keys(state.mods)[0];
  assert.equal(state.mods[key1].source, 'local');
  assert.equal(state.mods[key1].name, 'mi mod');
  assert.equal(state.mods[key1].scan.defender, 'clean');

  // ZIP local con carpeta raíz: en VODKA se aplana en mods/ para que el cargador nativo lo vea.
  const zipLocal = writeZip(path.join(base, 'Pack.zip'), {
    'Pack/acelerador.dll': fakePe(256),
    'Pack/LEEME.txt': 'hola',
  });
  const local2 = await mods.installLocalMod({ ctx, port, files: [zipLocal.path], deps });
  assert.equal(local2.ok, true);
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'acelerador.dll')), true);
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'LEEME.txt')), true);
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'Pack')), false);

  // ZIP con .exe: el filtro bloquea todo el mod.
  const zipBad = writeZip(path.join(base, 'Malos.zip'), { 'Pack/malo.exe': fakePe(), 'Pack/leeme.txt': 'x' });
  await assert.rejects(() => mods.installLocalMod({ ctx, port, files: [zipBad.path], deps }), /bloqueado/);
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'malo.exe')), false);

  // DLL falsa (sin cabecera PE): bloqueada.
  const badDll = path.join(base, 'falsa.dll');
  fs.writeFileSync(badDll, 'esto no es una dll');
  await assert.rejects(() => mods.installLocalMod({ ctx, port, files: [badDll], deps }), /cabecera PE/);

  // Defender no disponible: primero pide confirmación, luego instala con allowUnscanned.
  const dll3 = path.join(base, 'sin_defender.dll');
  fs.writeFileSync(dll3, fakePe());
  const unavail = { scanDefender: async () => ({ status: 'unavailable', detail: 'Defender apagado' }) };
  const need = await mods.installLocalMod({ ctx, port, files: [dll3], deps: unavail });
  assert.equal(need.ok, false);
  assert.equal(need.needsConfirm, true);
  assert.equal(need.reason, 'defender-unavailable');
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'sin_defender.dll')), false);
  const forced = await mods.installLocalMod({ ctx, port, files: [dll3], deps: unavail, allowUnscanned: true });
  assert.equal(forced.ok, true);
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'sin_defender.dll')), true);
  state = mods.loadState(ctx, 'vodka');
  const keyForced = Object.keys(state.mods).find((k) => (state.mods[k].files || []).some((f) => f.rel === 'sin_defender.dll'));
  assert.ok(keyForced, 'el mod local sin Defender quedó registrado');
  assert.equal(state.mods[keyForced].scan.defender, 'unavailable');

  // Defender detecta amenaza: no se instala nada.
  const dll4 = path.join(base, 'virus.dll');
  fs.writeFileSync(dll4, fakePe());
  const threat = { scanDefender: async () => ({ status: 'threat', detail: 'Trojan:Win32/Test' }) };
  await assert.rejects(() => mods.installLocalMod({ ctx, port, files: [dll4], deps: threat }), /amenaza.*Trojan/);
  assert.equal(fs.existsSync(path.join(portDir, 'mods', 'virus.dll')), false);

  // Resumen del port (overview) y avisos
  fs.writeFileSync(path.join(portDir, 'mods', 'suelto.dll'), fakePe());
  port.env.LARP_NO_MODS = '1';
  const indexData = { index: { schema: 1, generated: '2026-12-17T00:00:00Z', builds: mods.DEFAULT_BUILDS, mods: [] }, fetchedAt: '2026-12-17T00:00:00Z', stale: false, error: '' };
  const ov = mods.overview({ cfg, ctx, indexData, portId: 'vodka' });
  assert.equal(ov.selectedPortId, 'vodka');
  const sel = ov.selected;
  assert.equal(sel.modsDir, path.join(portDir, 'mods'));
  assert.ok(sel.installed.length >= 3);
  assert.ok(sel.detected.some((g) => g.name === 'Suelto'));
  assert.equal(sel.detected.some((g) => /^mi mod$/i.test(g.name)), false);
  assert.ok(sel.warnings.some((w) => /LARP_NO_MODS/.test(w)));
  assert.equal(sel.warnings.some((w) => /LARP_MODS_DIR/.test(w)), false);
  assert.equal(ov.scan.defender, mods.scanStatus().defender);

  // Limpiar
  for (const key of Object.keys(mods.loadState(ctx, 'vodka').mods)) {
    mods.uninstallMod({ ctx, port, indexData, key });
  }
  assert.deepEqual(Object.keys(mods.loadState(ctx, 'vodka').mods), []);
  fs.rmSync(root, { recursive: true, force: true });
});

test('mods: detecta mods ya instalados en cualquier port, los marca en la biblioteca y permite adoptarlos', async () => {
  const mods = require('../src/mods');
  const root = tempDir();
  const ctx = { dataDir: path.join(root, 'paddock-data'), localAppData: path.join(root, 'localappdata'), appData: path.join(root, 'appdata'), portsDir: path.join(root, 'ports') };
  const fixtures = path.join(root, 'fixtures');

  // LarpCity: exe en bin\ y mods en bin\mods.
  const larpDir = path.join(root, 'Larp');
  fs.mkdirSync(path.join(larpDir, 'bin', 'mods', 'ExtMod'), { recursive: true });
  fs.writeFileSync(path.join(larpDir, 'bin', 'larp.exe'), fakePe());
  fs.writeFileSync(path.join(larpDir, 'bin', 'mods', 'ExtMod', 'mod.asi'), fakePe(150));
  fs.writeFileSync(path.join(larpDir, 'bin', 'mods', 'ExtMod', 'data.ini'), 'x=1');
  fs.writeFileSync(path.join(larpDir, 'bin', 'mods', 'suelto.dll'), fakePe());
  fs.mkdirSync(path.join(larpDir, 'bin', 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(larpDir, 'bin', 'plugins', 'manual.asi'), fakePe());
  const larpPort = { id: 'larp', catalogId: 'larp', name: 'LarpCity', folder: larpDir, exe: 'bin\\larp.exe', env: {} };

  // Leila: port genérico con carpeta mods junto al exe; también debe detectar.
  const leilaDir = path.join(root, 'Leila');
  fs.mkdirSync(path.join(leilaDir, 'mods', 'ExtMod'), { recursive: true });
  fs.writeFileSync(path.join(leilaDir, 'Leila.exe'), fakePe());
  fs.writeFileSync(path.join(leilaDir, 'mods', 'ExtMod', 'mod.asi'), fakePe(150));
  fs.writeFileSync(path.join(leilaDir, 'mods', 'ExtMod', 'data.ini'), 'x=1');
  const leilaPort = { id: 'leila', catalogId: 'leila', name: 'Leila', folder: leilaDir, exe: 'Leila.exe', env: {} };

  const addonZip = writeZip(path.join(fixtures, 'addon.zip'), { 'Extra/addon.asi': fakePe(200) });
  const extDemo = {
    id: 'ext-demo', name: 'Ext Demo', author: 'Autor', kind: 'mod', homepage: 'https://github.com/x/ext', license: 'MIT',
    category: ['gameplay'], summary: { en: 'Demo externo' }, requires: [],
    versions: [{
      version: '1.0.0', released: '2026-12-15', keep_on_update: [],
      asset: { url: 'http://127.0.0.1/mods/x.zip', sha256: 'a'.repeat(64), size: 10 },
      builds: { larpcity: 'works', vodka: 'untested' },
      install: [{ from: 'Ext/mod.asi', to: '{mods}/ExtMod/' }, { from: 'Ext/data.ini', to: '{mods}/ExtMod/' }],
    }],
  };
  const addonEntry = {
    id: 'ext-addon', name: 'Ext Addon', author: 'Autor', kind: 'mod', homepage: 'https://github.com/x/addon', license: 'MIT',
    category: ['gameplay'], summary: { en: 'Addon' }, requires: [{ id: 'ext-demo' }],
    versions: [{
      version: '1.0.0', released: '2026-12-15', keep_on_update: [],
      asset: { url: 'http://127.0.0.1/mods/addon.zip', sha256: addonZip.sha256, size: addonZip.size },
      builds: { larpcity: 'works' },
      install: [{ from: 'Extra/addon.asi', to: '{mods}/Addon/' }],
    }],
  };
  const indexData = { index: { schema: 1, generated: '2026-12-17T00:00:00Z', builds: mods.DEFAULT_BUILDS, mods: [extDemo, addonEntry] }, fetchedAt: '2026-12-17T00:00:00Z', stale: false, error: '' };
  const cfg = { activePortId: 'larp', ports: [larpPort, leilaPort] };

  // Detección en todos los ports (LarpCity y Leila), con archivos gestionados y externos.
  const pcLarp = mods.resolvePortContext(larpPort, indexData.index, ctx);
  const detLarp = mods.detectExternalMods(pcLarp, { mods: {} }, indexData.index);
  const matched = detLarp.groups.find((g) => g.libraryId === 'ext-demo');
  assert.ok(matched, 'Ext Demo se reconoce por sus archivos');
  assert.equal(matched.version, '1.0.0');
  assert.equal(matched.enabled, true);
  assert.equal(matched.canAdopt, true);
  assert.equal(matched.files.length, 2);
  assert.ok(detLarp.groups.some((g) => !g.libraryId && g.name === 'Suelto' && g.kind === 'file'));
  assert.ok(detLarp.groups.some((g) => !g.libraryId && g.name === 'Manual' && g.kind === 'file'));
  const pcLeila = mods.resolvePortContext(leilaPort, indexData.index, ctx);
  const detLeila = mods.detectExternalMods(pcLeila, { mods: {} }, indexData.index);
  assert.ok(detLeila.groups.some((g) => g.libraryId === 'ext-demo'), 'también se detecta en un port genérico como Leila');

  // La biblioteca marca Ext Demo como instalado (detectado) y Ext Addon como instalable usando esa dependencia.
  const lib = mods.library({ cfg, ctx, indexData, portId: 'larp' });
  const libDemo = lib.mods.find((m) => m.id === 'ext-demo');
  assert.equal(libDemo.installed.detected, true);
  assert.equal(libDemo.installed.version, '1.0.0');
  assert.equal(libDemo.updateAvailable, false);
  const libAddon = lib.mods.find((m) => m.id === 'ext-addon');
  assert.equal(libAddon.installable, true);
  assert.equal(libAddon.requires[0].installed, true);
  assert.equal(libAddon.requires[0].detected, true);
  const detailDemo = mods.detail({ cfg, ctx, indexData, portId: 'larp', id: 'ext-demo' });
  assert.equal(detailDemo.installed.detected, true);

  // Instalar Ext Addon no reinstala la dependencia externa y coloca solo su archivo.
  const deps = { allowTestHttp: true, downloadFile: downloadMap({ 'http://127.0.0.1/mods/addon.zip': addonZip.path }), scanDefender: cleanScan };
  await assert.rejects(() => mods.installCommunityMod({ ctx, port: larpPort, indexData, id: 'ext-demo', deps }), /Adóptalo/);
  const addonRes = await mods.installCommunityMod({ ctx, port: larpPort, indexData, id: 'ext-addon', deps });
  assert.equal(addonRes.ok, true);
  assert.deepEqual(addonRes.installed.map((x) => x.id), ['ext-addon']);
  assert.equal(fs.existsSync(path.join(larpDir, 'bin', 'mods', 'Addon', 'addon.asi')), true);
  assert.equal(fs.existsSync(path.join(larpDir, 'bin', 'mods', 'ExtMod', 'mod.asi')), true);

  // Un mod externo del que depende un mod gestionado activo no se puede apagar.
  assert.throws(
    () => mods.setExternalEnabled({ ctx, port: larpPort, indexData, key: matched.key, enabled: false }),
    /lo necesitan Ext Addon/,
  );
  // Al desactivar primero el dependiente, el detectado sí se puede desactivar
  // (renombra sus archivos a .off y vuelve).
  mods.setModEnabled({ ctx, port: larpPort, indexData, key: 'ext-addon', enabled: false });
  const off = mods.setExternalEnabled({ ctx, port: larpPort, indexData, key: matched.key, enabled: false });
  assert.equal(off.changed, true);
  assert.equal(fs.existsSync(path.join(larpDir, 'bin', 'mods', 'ExtMod', 'mod.asi')), false);
  assert.equal(fs.existsSync(path.join(larpDir, 'bin', 'mods', 'ExtMod', 'mod.asi.off')), true);
  let det2 = mods.detectExternalMods(pcLarp, mods.loadState(ctx, 'larp'), indexData.index).groups.find((g) => g.libraryId === 'ext-demo');
  assert.ok(det2 && det2.enabled === false);
  // Con la dependencia externa apagada, Ext Addon no se puede reactivar.
  assert.throws(
    () => mods.setModEnabled({ ctx, port: larpPort, indexData, key: 'ext-addon', enabled: true }),
    /detectado pero desactivado/,
  );
  mods.setExternalEnabled({ ctx, port: larpPort, indexData, key: det2.key, enabled: true });
  assert.equal(fs.existsSync(path.join(larpDir, 'bin', 'mods', 'ExtMod', 'mod.asi')), true);
  const reEnabled = mods.setModEnabled({ ctx, port: larpPort, indexData, key: 'ext-addon', enabled: true });
  assert.equal(reEnabled.ok, true);

  // Adoptar: pasa a gestionado por Paddock y permite desinstalar.
  const adopted = await mods.adoptExternalMod({ ctx, port: larpPort, indexData, id: 'ext-demo' });
  assert.equal(adopted.ok, true);
  assert.equal(adopted.version, '1.0.0');
  const st = mods.loadState(ctx, 'larp');
  assert.equal(st.mods['ext-demo'].source, 'community');
  assert.equal(st.mods['ext-demo'].version, '1.0.0');
  assert.equal(st.mods['ext-demo'].files.length, 2);
  const det3 = mods.detectExternalMods(pcLarp, st, indexData.index);
  assert.equal(det3.groups.some((g) => g.libraryId === 'ext-demo'), false, 'ya no sale como detectado');
  const lib2 = mods.library({ cfg, ctx, indexData, portId: 'larp' });
  assert.equal(lib2.mods.find((m) => m.id === 'ext-demo').installed.detected, false);
  // No se puede desinstalar Ext Demo mientras Ext Addon lo necesita; al quitarlo, sí.
  assert.throws(() => mods.uninstallMod({ ctx, port: larpPort, indexData, key: 'ext-demo' }), /lo necesitan Ext Addon/);
  mods.uninstallMod({ ctx, port: larpPort, indexData, key: 'ext-addon' });
  mods.uninstallMod({ ctx, port: larpPort, indexData, key: 'ext-demo' });
  assert.equal(fs.existsSync(path.join(larpDir, 'bin', 'mods', 'ExtMod', 'mod.asi')), false);

  // overview incluye los detectados y los cuenta en la tarjeta del port.
  const ov = mods.overview({ cfg, ctx, indexData, portId: 'leila' });
  assert.ok(ov.selected.detected.some((g) => g.libraryId === 'ext-demo'));
  const leilaTile = ov.ports.find((p) => p.portId === 'leila');
  assert.ok(leilaTile.detectedCount >= 1);
  fs.rmSync(root, { recursive: true, force: true });
});

test('parseSums extrae el hash del asset', () => {
  const sum = 'a'.repeat(64) + '  vodka-win64.zip\n' + 'b'.repeat(64) + '  VODKA-Setup.exe\n';
  assert.equal(installer.parseSums(sum, 'vodka-win64.zip'), 'a'.repeat(64));
  assert.equal(installer.parseSums(sum, 'otro.zip'), '');
});

test('createRunnerManager: lanza un proceso, escribe el log y notifica el final', async () => {
  const root = tempDir();
  const logsRoot = path.join(root, 'logs');
  const portDir = path.join(root, 'port');
  touch(path.join(portDir, 'placeholder.txt'));
  const gameExe = path.join(root, 'GTA', 'game', 'game_scarlett_master.exe');
  touch(gameExe);
  const events = { started: [], ended: [] };
  const mgr = createRunnerManager({
    logsRoot,
    onStarted: (info) => events.started.push(info),
    onEnded: (info) => events.ended.push(info),
  });
  const port = configModule.normalizePort({
    id: 'eco', name: 'Eco', folder: portDir, exe: process.execPath, args: '-e "console.log(\'hola desde el port\')"', consoleMode: 'none', source: 'custom',
  });
  const spec = buildLaunchSpec({ port, game: { exe: gameExe, extraArgs: '', env: {} }, settings: { console: 'series-s' }, ctx: { portsDir: root }, runId: 'rtest' });
  assert.equal(spec.ok, true, spec.errors.join('; '));
  const run = mgr.start(spec, { runId: 'rtest', portId: 'eco', portName: 'Eco' });
  assert.ok(run.pid > 0);
  assert.ok(mgr.getActive());
  const deadline = Date.now() + 8000;
  while (!events.ended.length && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(events.ended.length, 1);
  assert.equal(events.ended[0].status, 'finished');
  assert.equal(events.ended[0].exitCode, 0);
  assert.equal(mgr.getActive(), null);
  const log = fs.readFileSync(path.join(logsRoot, 'eco', 'launch.log'), 'utf8');
  assert.match(log, /hola desde el port/);
  assert.match(log, /Sesión finalizada/);
});

test('createRunnerManager: detener un proceso en ejecución marca la sesión como detenida', async () => {
  const root = tempDir();
  const logsRoot = path.join(root, 'logs');
  const portDir = path.join(root, 'port');
  touch(path.join(portDir, 'placeholder.txt'));
  const gameExe = path.join(root, 'GTA', 'game', 'game_scarlett_master.exe');
  touch(gameExe);
  const events = { ended: [] };
  const mgr = createRunnerManager({
    logsRoot,
    onStarted: () => {},
    onEnded: (info) => events.ended.push(info),
  });
  const port = configModule.normalizePort({
    id: 'largo', name: 'Largo', folder: portDir, exe: process.execPath, args: '-e "setInterval(() => {}, 1000)"', consoleMode: 'none', source: 'custom',
  });
  const spec = buildLaunchSpec({ port, game: { exe: gameExe, extraArgs: '', env: {} }, settings: {}, ctx: { portsDir: root }, runId: 'rstop' });
  mgr.start(spec, { runId: 'rstop', portId: 'largo', portName: 'Largo' });
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(mgr.getActive());
  await mgr.stop();
  const deadline = Date.now() + 8000;
  while (!events.ended.length && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(events.ended.length, 1);
  assert.equal(events.ended[0].status, 'stopped');
  assert.equal(mgr.getActive(), null);
});

test('buildLaunchSpec: pasa las rutas de runtimes de VODKA si existen y respeta las variables del usuario', () => {
  const root = tempDir();
  const portDir = path.join(root, 'vodka');
  touch(path.join(portDir, 'vodka.exe'));
  fs.mkdirSync(path.join(portDir, 'dlss'), { recursive: true });
  fs.mkdirSync(path.join(portDir, 'streamline'), { recursive: true });
  fs.mkdirSync(path.join(portDir, 'fsr'), { recursive: true });
  touch(path.join(portDir, 'mfg', 'MFGUnlocker.dll'));
  const port = catalogPort('vodka');
  port.folder = portDir;
  const spec = buildLaunchSpec({ port, game: { exe: '', extraArgs: '', env: {} }, settings: {}, ctx: { portsDir: root } });
  assert.equal(spec.env.LARP_DLSS_PATH, path.join(portDir, 'dlss'));
  assert.equal(spec.env.LARP_STREAMLINE_DIR, path.join(portDir, 'streamline'));
  assert.equal(spec.env.LARP_FSR_PATH, path.join(portDir, 'fsr'));
  // MFG Unlocker no se impone en hardware desconocido ni en RTX 40/50 con DLSS FG nativo.
  assert.equal(spec.env.LARP_MFG_UNLOCKER, undefined);
  const rtx5070 = { detected: true, gpu: { vendor: 'nvidia', rayTracing: true, dlssFg: true, mfg: true } };
  const specModern = buildLaunchSpec({ port, game: { exe: '', extraArgs: '', env: {} }, settings: {}, ctx: { portsDir: root }, hardware: rtx5070 });
  assert.equal(specModern.env.LARP_MFG_UNLOCKER, undefined);
  // En RTX 20/30 sin DLSS FG nativo sí se aporta la ruta heredada si existe el DLL.
  const rtx3070 = { detected: true, gpu: { vendor: 'nvidia', rayTracing: true, dlssFg: false, mfg: false } };
  const specLegacy = buildLaunchSpec({ port, game: { exe: '', extraArgs: '', env: {} }, settings: {}, ctx: { portsDir: root }, hardware: rtx3070 });
  assert.equal(specLegacy.env.LARP_MFG_UNLOCKER, path.join(portDir, 'mfg', 'MFGUnlocker.dll'));
  // Si el usuario define una ruta a mano, se respeta (no se sobrescribe)
  const custom = catalogPort('vodka');
  custom.folder = portDir;
  custom.env = { LARP_DLSS_PATH: 'D:\\mis dlss', LARP_MFG_UNLOCKER: 'D:\\mi MFGUnlocker.dll' };
  const spec2 = buildLaunchSpec({ port: custom, game: { exe: '', extraArgs: '', env: {} }, settings: {}, ctx: { portsDir: root } });
  assert.equal(spec2.env.LARP_DLSS_PATH, 'D:\\mis dlss');
  assert.equal(spec2.env.LARP_FSR_PATH, path.join(portDir, 'fsr'));
  assert.equal(spec2.env.LARP_MFG_UNLOCKER, 'D:\\mi MFGUnlocker.dll');
  // Un port que no es VODKA/LarpCity no recibe variables LARP_* por tener esas carpetas
  const other = catalogPort('xcl');
  other.folder = portDir;
  const spec3 = buildLaunchSpec({ port: other, game: { exe: '', extraArgs: '', env: {} }, settings: {}, ctx: { portsDir: root } });
  assert.equal(spec3.env.LARP_DLSS_PATH, undefined);
  // TrueKeys (truekeys.ini junto al juego): se pide a VODKA el ratón de la ventana
  // (LARP_MOUSE_RAW_THREAD=0), como hace su lanzador oficial, salvo que el usuario lo fije.
  const gameDir = path.join(root, 'game');
  const gameExe = path.join(gameDir, 'game_scarlett_master.exe');
  touch(gameExe);
  const specNoTk = buildLaunchSpec({ port, game: { exe: gameExe, extraArgs: '', env: {} }, settings: {}, ctx: { portsDir: root } });
  assert.equal(specNoTk.env.LARP_MOUSE_RAW_THREAD, undefined);
  touch(path.join(gameDir, 'truekeys.ini'));
  const specTk = buildLaunchSpec({ port, game: { exe: gameExe, extraArgs: '', env: {} }, settings: {}, ctx: { portsDir: root } });
  assert.equal(specTk.env.LARP_MOUSE_RAW_THREAD, '0');
  const customThread = catalogPort('vodka');
  customThread.folder = portDir;
  customThread.env = { LARP_MOUSE_RAW_THREAD: '1' };
  const specTkUser = buildLaunchSpec({ port: customThread, game: { exe: gameExe, extraArgs: '', env: {} }, settings: {}, ctx: { portsDir: root } });
  assert.equal(specTkUser.env.LARP_MOUSE_RAW_THREAD, '1');
});

test('normalizeConfig: horas jugadas por port (playtime) y migración desde el historial', () => {
  const history = [
    { id: 'a', portId: 'vodka', status: 'finished', durationSec: 3600, startedAt: '2026-12-16T10:00:00.000Z' },
    { id: 'b', portId: 'vodka', status: 'finished', durationSec: 1800, startedAt: '2026-12-17T10:00:00.000Z' },
    { id: 'c', portId: 'leila', status: 'running', durationSec: 0, startedAt: '2026-12-17T11:00:00.000Z' },
  ];
  const cfg = configModule.normalizeConfig({ history, hiddenBuiltins: CATALOG.map((c) => c.id) });
  assert.equal(cfg.playtime.vodka.seconds, 5400);
  assert.equal(cfg.playtime.vodka.sessions, 2);
  assert.equal(cfg.playtime.vodka.lastPlayedAt, '2026-12-17T10:00:00.000Z');
  assert.equal(cfg.playtime.leila, undefined); // una sesión en curso aún no suma
  // Con playtime guardado se conserva aunque se borre el historial
  const kept = configModule.normalizeConfig({ history: [], playtime: cfg.playtime, hiddenBuiltins: CATALOG.map((c) => c.id) });
  assert.equal(kept.playtime.vodka.seconds, 5400);
  // Valores inválidos se sanean
  const dirty = configModule.normalizeConfig({ hiddenBuiltins: CATALOG.map((c) => c.id), playtime: { vodka: { seconds: '90', sessions: '2', lastPlayedAt: 'no-es-fecha' }, malo: null } });
  assert.deepEqual(dirty.playtime, { vodka: { seconds: 90, sessions: 2, lastPlayedAt: null } });
  assert.deepEqual(configModule.defaultConfig().playtime, {});
});

test('updates: compara versiones y detecta la versión instalada en la carpeta o en el registro', () => {
  const updates = require('../src/updates');
  assert.equal(updates.compareVersions('v0.7.6', '0.7.5'), 1);
  assert.equal(updates.compareVersions('v0.7.10', 'v0.7.6'), 1);
  assert.equal(updates.compareVersions('2.1.0', '1.9.9'), 1);
  assert.equal(updates.compareVersions('v2.1.0', '2.1.0'), 0);
  assert.equal(updates.compareVersions('1.0.0', '1.0.0-rc.2'), 1);
  assert.equal(updates.compareVersions('1.0.0-rc.10', '1.0.0-rc.2'), 1);
  assert.equal(updates.compareVersions('0.7.5', 'v0.7.6'), -1);
  assert.equal(updates.compareVersions('release-1.2.3', 'v0.9.0'), 1);
  assert.equal(updates.compareVersions('build-2.0.0', 'v1.9.9'), 1);
  assert.equal(updates.compareVersions('v1.2', '1.2.0'), 0);
  assert.equal(updates.compareVersions('', 'v1.0.0'), -1);
  assert.equal(updates.compareVersions('v1.0.0', ''), 1);
  assert.equal(updates.compareVersions('', ''), 0);
  assert.equal(updates.cleanTag('v0.7.6'), '0.7.6');
  // Versión local desde CHANGELOG.md (formato VODKA) con prioridad sobre el registro.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-upd-'));
  fs.writeFileSync(path.join(folder, 'CHANGELOG.md'), '# Changelog\n\n## 0.7.6 - Mejoras\n\n- algo\n\n## 0.7.5 - Otra\n', 'utf8');
  assert.equal(updates.readLocalVersion(folder), '0.7.6');
  // La versión registrada al instalar con Paddock tiene prioridad sobre el
  // CHANGELOG local (que puede estar desactualizado o adelantado).
  const port = { id: 'vodka', folder, installedVersion: 'v0.7.4' };
  assert.deepEqual(updates.detectVersion(port), { version: '0.7.4', source: 'registro' });
  // Sin registro (instalación manual) se lee el CHANGELOG local.
  assert.deepEqual(updates.detectVersion({ id: 'vodka', folder }), { version: '0.7.6', source: 'local' });
  const noLocal = { id: 'leila', folder: tempDir(), installedVersion: 'v2.1.0' };
  assert.deepEqual(updates.detectVersion(noLocal), { version: '2.1.0', source: 'registro' });
  // La lectura de la versión local se cachea y se refresca si cambia el archivo.
  fs.writeFileSync(path.join(folder, 'CHANGELOG.md'), '# Changelog\n\n## 0.7.7 - Otra mejora más\n', 'utf8');
  assert.equal(updates.readLocalVersion(folder), '0.7.7');
  assert.deepEqual(updates.detectVersion({ id: 'x', folder: '' }), { version: null, source: null });
  // Repositorios del catálogo
  assert.equal(updates.githubSlug({ download: { repo: 'skuza-oss/vodka' } }), 'skuza-oss/vodka');
  assert.equal(updates.githubSlug({ repo: 'https://github.com/tshadofr/Leila' }), 'tshadofr/Leila');
  assert.equal(updates.githubSlug({ build: { gitUrl: 'https://github.com/xcl-dev/xcl.git' } }), 'xcl-dev/xcl');
  assert.equal(updates.githubSlug({ repo: 'https://example.com/port' }), null);
  assert.equal(updates.canAutoUpdate({ download: { repo: 'a/b', asset: 'x.zip' } }), true);
  assert.equal(updates.canAutoUpdate({ repo: 'https://github.com/a/b' }), false);
});

test('updates: checkPort, caché con ETag, notas y errores de GitHub', async () => {
  const updates = require('../src/updates');
  const entry = { download: { repo: 'skuza-oss/vodka', asset: 'vodka-win64.zip' } };
  const folder = tempDir();
  fs.writeFileSync(path.join(folder, 'CHANGELOG.md'), '# Changelog\n\n## 0.7.5 - Anterior\n', 'utf8');
  const port = { id: 'vodka', folder };
  const release = { tag: 'v0.7.6', name: 'VODKA v0.7.6', htmlUrl: 'https://github.com/skuza-oss/vodka/releases/tag/v0.7.6', publishedAt: '2026-12-16T01:11:11Z', notes: '## VODKA v0.7.6\n\n- **Mejora** de rendimiento\n', etag: 'W/"abc"', notModified: false };

  // Actualización disponible
  const seen = [];
  const res = await updates.checkPort({ port, entry, cached: null, fetchRelease: async (repo, opts) => { seen.push([repo, opts]); return release; } });
  assert.equal(seen[0][0], 'skuza-oss/vodka');
  assert.equal(seen[0][1].etag, '');
  assert.equal(res.ok, true);
  assert.equal(res.currentVersion, '0.7.5');
  assert.equal(res.currentSource, 'local');
  assert.equal(res.latestVersion, '0.7.6');
  assert.equal(res.updateAvailable, true);
  assert.equal(res.canAutoUpdate, true);
  assert.match(res.notes, /Mejora/);
  assert.equal(res.etag, 'W/"abc"');

  // Sin cambios (304): se reutiliza la caché sin volver a pedir el cuerpo
  const cached = res;
  let calls = 0;
  const notMod = await updates.checkPort({ port, entry, cached, fetchRelease: async (repo, opts) => { calls += 1; assert.equal(opts.etag, 'W/"abc"'); return { notModified: true, etag: 'W/"abc"' }; } });
  assert.equal(calls, 1);
  assert.equal(notMod.ok, true);
  assert.equal(notMod.latestVersion, '0.7.6');
  assert.equal(notMod.notes, release.notes);
  assert.equal(notMod.updateAvailable, true);

  // Si una comprobación posterior falla (sin conexión), se conserva el aviso de versión nueva ya conocido
  const offline = await updates.checkPort({ port, entry, cached, fetchRelease: async () => { throw new Error('getaddrinfo ENOTFOUND api.github.com'); } });
  assert.equal(offline.ok, false);
  assert.match(offline.error, /Sin conexión/);
  assert.equal(offline.latestVersion, '0.7.6');
  assert.equal(offline.updateAvailable, true);
  const offlinePub = updates.publicUpdate(port, entry, offline, { installed: true });
  assert.equal(offlinePub.ok, false);
  assert.equal(offlinePub.checked, true);
  assert.equal(offlinePub.updateAvailable, true);
  assert.equal(offlinePub.latestVersion, '0.7.6');

  // Versión instalada desconocida: informa de la última pero no marca actualización
  const unknownPort = { id: 'leila', folder: tempDir() };
  const unknownEntry = { download: { repo: 'tshadofr/Leila', asset: 'Leila.exe' } };
  const unknownRes = await updates.checkPort({ port: unknownPort, entry: unknownEntry, cached: null, fetchRelease: async () => ({ ...release, tag: 'v2.1.0', notes: '- Notas' }) });
  assert.equal(unknownRes.ok, true);
  assert.equal(unknownRes.updateAvailable, false);
  assert.equal(unknownRes.latestVersion, '2.1.0');
  const unknownPublic = updates.publicUpdate(unknownPort, unknownEntry, unknownRes, { installed: true });
  assert.equal(unknownPublic.versionKnown, false);
  assert.equal(unknownPublic.updateAvailable, false);
  assert.equal(unknownPublic.latestVersion, '2.1.0');

  // Al día: la versión local ya es la última
  fs.writeFileSync(path.join(folder, 'CHANGELOG.md'), '# Changelog\n\n## 0.7.6 - Actual\n', 'utf8');
  const upToDate = await updates.checkPort({ port, entry, cached, fetchRelease: async () => release });
  assert.equal(upToDate.currentVersion, '0.7.6');
  assert.equal(upToDate.updateAvailable, false);
  const pubUp = updates.publicUpdate(port, entry, upToDate, { installed: true });
  assert.equal(pubUp.updateAvailable, false);
  assert.equal(pubUp.checked, true);
  assert.equal(pubUp.currentVersion, '0.7.6');
  assert.equal(pubUp.notesAvailable, true);
  assert.equal(Object.prototype.hasOwnProperty.call(pubUp, 'notes'), false); // las notas se piden aparte

  // Error 451 (repositorio bloqueado): mensaje claro y se conservan los últimos datos
  const blockedEntry = { repo: 'https://github.com/larpcity/larp' };
  const blocked = await updates.checkPort({ port: { id: 'larp', folder: tempDir() }, entry: blockedEntry, cached: { ...cached, portId: 'larp', latestVersion: '1.2.6', latestTag: 'v1.2.6', notes: 'notas antiguas' }, fetchRelease: async () => { throw new Error('HTTP 451 al pedir api.github.com/repos/larpcity/larp/releases/latest'); } });
  assert.equal(blocked.ok, false);
  assert.match(blocked.error, /bloqueado/);
  assert.equal(blocked.latestVersion, '1.2.6');
  assert.equal(blocked.canAutoUpdate, false);

  // Sin releases (404) pero con etiquetas: se usa la última etiqueta
  const tagRes = await updates.checkPort({
    port: { id: 'otro', folder: tempDir() },
    entry: { repo: 'https://github.com/acme/port' },
    cached: null,
    fetchRelease: async () => { throw new Error('HTTP 404 al pedir api.github.com/repos/acme/port/releases/latest'); },
    fetchTag: async () => ({ tag: 'v3.0.0', htmlUrl: 'https://github.com/acme/port/tags' }),
  });
  assert.equal(tagRes.ok, true);
  assert.equal(tagRes.source, 'tag');
  assert.equal(tagRes.latestVersion, '3.0.0');
  assert.equal(tagRes.notes, '');
  assert.equal(tagRes.updateAvailable, false);
});

test('updates: checkAll, caché en disco, markInstalled y releaseDetails', async () => {
  const updates = require('../src/updates');
  const root = tempDir();
  const folder = tempDir();
  fs.writeFileSync(path.join(folder, 'CHANGELOG.md'), '## 0.7.5 - Anterior\n', 'utf8');
  const targets = [
    { port: { id: 'vodka', folder }, entry: { download: { repo: 'skuza-oss/vodka', asset: 'vodka-win64.zip' } } },
    { port: { id: 'eco', folder: tempDir() }, entry: { repo: 'https://example.com/no-github' } },
  ];
  const cache = updates.defaultCache();
  const results = await updates.checkAll({
    targets,
    cache,
    fetchRelease: async () => ({ tag: 'v0.7.6', name: 'VODKA v0.7.6', htmlUrl: 'https://github.com/skuza-oss/vodka/releases/tag/v0.7.6', publishedAt: '2026-12-16T00:00:00Z', notes: '- **Nuevo**\n', etag: 'W/"1"', notModified: false }),
  });
  assert.equal(results.length, 2);
  assert.equal(results[0].updateAvailable, true);
  assert.equal(results[1].ok, false);
  assert.match(results[1].error, /no tiene un repositorio de GitHub/);
  assert.ok(cache.checkedAt);
  assert.equal(cache.entries.vodka.latestVersion, '0.7.6');

  // Una entrada modificada durante la consulta (p. ej. una traducción nueva) no
  // se pisa con el resultado calculado antes del await.
  const raceCache = updates.defaultCache();
  raceCache.entries.eco = { portId: 'eco', repo: 'a/b', latestVersion: '1.0.0', notes: 'old', translations: {} };
  await updates.checkAll({
    targets: [{ port: { id: 'eco', folder: tempDir() }, entry: { repo: 'a/b' } }],
    cache: raceCache,
    fetchRelease: async () => {
      raceCache.entries.eco = { ...raceCache.entries.eco, translations: { es: { hash: 'h', notes: 'traducido', at: 'now', provider: 'x' } } };
      return { tag: 'v2.0.0', name: 'Eco', htmlUrl: '', publishedAt: null, notes: 'new', etag: '' };
    },
  });
  assert.equal(raceCache.entries.eco.notes, 'old');
  assert.equal(raceCache.entries.eco.translations.es.notes, 'traducido');

  updates.saveCache(root, cache);
  assert.ok(fs.existsSync(updates.cachePath(root)));
  const loaded = updates.loadCache(root);
  assert.equal(loaded.checkedAt, cache.checkedAt);
  assert.equal(loaded.entries.vodka.latestVersion, '0.7.6');
  assert.match(loaded.entries.vodka.notes, /Nuevo/);

  // Tras instalar la última versión ya no hay actualización pendiente
  fs.writeFileSync(path.join(folder, 'CHANGELOG.md'), '## 0.7.6 - Nueva\n', 'utf8');
  updates.markInstalled(loaded, 'vodka', 'v0.7.6');
  assert.equal(loaded.entries.vodka.currentVersion, '0.7.6');
  assert.equal(loaded.entries.vodka.updateAvailable, false);
  assert.equal(loaded.entries.vodka.latestVersion, '0.7.6');
  // Al instalar se guardan también los datos del release para ver sus novedades sin otra consulta
  const freshCache = updates.defaultCache();
  const leilaInfo = { tag: 'v2.1.0', name: 'Leila Winter Update', notes: '- **Nuevo** invierno\n', htmlUrl: 'https://github.com/tshadofr/Leila/releases/tag/v2.1.0', publishedAt: '2026-12-10T22:52:33Z' };
  updates.markInstalled(freshCache, 'leila', 'v2.1.0', leilaInfo);
  const leilaDetails = updates.releaseDetails({ id: 'leila', folder: tempDir() }, { download: { repo: 'tshadofr/Leila', asset: 'Leila.exe' } }, freshCache.entries.leila);
  assert.equal(leilaDetails.ok, true);
  assert.equal(leilaDetails.latestVersion, '2.1.0');
  assert.equal(leilaDetails.latestName, 'Leila Winter Update');
  assert.equal(leilaDetails.updateAvailable, false);
  assert.equal(leilaDetails.notesAvailable, true);
  assert.match(leilaDetails.notes, /invierno/);
  assert.equal(leilaDetails.htmlUrl, leilaInfo.htmlUrl);
  assert.ok(freshCache.entries.leila.checkedAt);
  // Tras instalar, la carpeta ya contiene la versión nueva (o se usa el registro)
  fs.writeFileSync(path.join(folder, 'CHANGELOG.md'), '## 0.7.6 - Nueva\n', 'utf8');
  assert.equal(updates.publicUpdate({ id: 'vodka', folder: tempDir(), installedVersion: '0.7.6' }, targets[0].entry, loaded.entries.vodka, { installed: true }).updateAvailable, false);
  const details = updates.releaseDetails({ id: 'vodka', folder }, { download: { repo: 'skuza-oss/vodka', asset: 'vodka-win64.zip' } }, loaded.entries.vodka);
  assert.equal(details.ok, true);
  assert.equal(details.updateAvailable, false);
  assert.match(details.notes, /Nuevo/);
  assert.equal(details.canAutoUpdate, true);
  assert.equal(updates.releaseDetails({ id: 'x' }, {}, null), null);
  // La caché tolera archivos corruptos o ausentes
  fs.writeFileSync(updates.cachePath(root), '{ roto', 'utf8');
  assert.deepEqual(updates.loadCache(root), updates.defaultCache());
  assert.deepEqual(updates.loadCache(tempDir()), updates.defaultCache());
});

test('installer: obtiene el SHA-256 de las notas del release y rechaza hashes ausentes', () => {
  const installer = require('../src/installer');
  const hash = 'fa65557ef146d87bf2ab5327ec17a4d207d3195fc14a0ec2b1448bcbb0abb8a8';
  assert.equal(installer.parseNotesSha256(`**Leila.exe SHA-256:** \`${hash}\``), hash);
  assert.equal(installer.parseNotesSha256(`SHA256: ${hash.toUpperCase()}`), hash);
  assert.equal(installer.parseNotesSha256('sin hashes aquí'), '');
  assert.equal(installer.parseNotesSha256(''), '');
  assert.equal(installer.parseSums(`${hash}  Leila.exe\n`, 'leila.exe'), '');
  assert.equal(installer.parseSums(`${hash}  Leila.exe\n`, 'Leila.exe'), hash);
});

test('installer: downloadFile escribe el archivo, detecta descargas incompletas y limpia temporales', async () => {
  const http = require('http');
  const installer = require('../src/installer');
  const payload = Buffer.from('contenido-de-prueba-'.repeat(300));
  const server = http.createServer((req, res) => {
    if (req.url === '/ok') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) });
      res.end(payload);
      return;
    }
    if (req.url === '/truncada') {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length + 50) });
      res.write(payload.subarray(0, 100));
      setTimeout(() => res.destroy(), 30);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const root = tempDir();
  try {
    const progress = [];
    const dest = path.join(root, 'ok.bin');
    const res = await installer.downloadFile(`http://127.0.0.1:${port}/ok`, dest, (p) => progress.push(p));
    assert.equal(res.bytes, payload.length);
    assert.deepEqual(fs.readFileSync(dest), payload);
    assert.ok(progress.length >= 1 && progress[progress.length - 1].received === payload.length, 'progreso de descarga informado');
    const badDest = path.join(root, 'bad.bin');
    await assert.rejects(() => installer.downloadFile(`http://127.0.0.1:${port}/truncada`, badDest), /incompleta|interrumpió|aborted|socket/i);
    assert.equal(fs.existsSync(badDest), false);
    assert.equal(fs.existsSync(`${badDest}.part`), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('translate: traduce Markdown conservando estructura, código, enlaces, tablas y variables', async () => {
  const translate = require('../src/translate');
  const calls = [];
  const fakeRequest = async ({ text, from, to }) => {
    calls.push({ text, from, to });
    return text
      .replace(/Performance improvements/g, 'Mejoras de rendimiento')
      .replace(/Stutter fixes/g, 'Correcciones de tirones')
      .replace(/Restart the port/g, 'Reinicia el port')
      .replace(/Keep your cache/g, 'Mantén tu caché')
      .replace(/\bNotes\b/g, 'Notas')
      .replace(/\bUse\b/g, 'Usa')
      .replace(/\bin the city\b/g, 'en la ciudad')
      .replace(/\busing\b/g, 'usando')
      .replace(/\bwith\b/g, 'con')
      .replace(/\benabled\b/g, 'activado')
      .replace(/\band\b/g, 'y')
      .replace(/\bNested\b/g, 'Anidada')
      .replace(/\bnote\b/g, 'nota');
  };
  const md = [
    '# Performance improvements',
    '',
    'Keep your cache with `LARP_DATA_DIR` enabled.',
    '',
    '- **Performance improvements** in the city using `FPS_MAX=60`.',
    '- **Stutter fixes** — see [the guide](https://example.com/guide).',
    '  - Nested **Restart the port** note.',
    '',
    '```ini',
    '# Performance improvements inside code must stay untouched',
    'LARP_FRAME_GENERATION=1',
    '```',
    '',
    '| Metric | Performance improvements |',
    '| --- | --- |',
    '| Stutter fixes | Restart the port |',
    '| Notes | Use LARP_FOO_BAR and %APPDATA% |',
    '',
    '### Notes',
    '',
    '1. Restart the port.',
    '2. Use `DLSS Quality` in the city.',
    '',
  ].join('\n');
  const res = await translate.translateMarkdown(md, { request: fakeRequest, from: 'en', to: 'es' });
  assert.equal(res.translated, true);
  assert.equal(res.skipped, false);
  assert.match(res.notes, /^# Mejoras de rendimiento/m);
  assert.ok(res.notes.includes('Mantén tu caché con `LARP_DATA_DIR` activado.'), `párrafo con código: ${res.notes.slice(0, 220)}`);
  assert.ok(res.notes.includes('- **Mejoras de rendimiento** en la ciudad usando `FPS_MAX=60`.'), 'lista con negrita y código');
  assert.ok(res.notes.includes('- **Correcciones de tirones** — see [the guide](https://example.com/guide).'), 'el enlace se conserva intacto');
  assert.ok(res.notes.includes('  - Anidada **Reinicia el port** nota.'), 'la lista anidada conserva indentación y negritas');
  assert.ok(res.notes.includes('```ini\n# Performance improvements inside code must stay untouched\nLARP_FRAME_GENERATION=1\n```'), 'el bloque de código no se toca');
  assert.ok(res.notes.includes('| Metric | Mejoras de rendimiento |'), 'cabecera de tabla traducida con sus |');
  assert.ok(res.notes.includes('| --- | --- |'));
  assert.ok(res.notes.includes('| Correcciones de tirones | Reinicia el port |'));
  assert.ok(res.notes.includes('| Notas | Usa LARP_FOO_BAR y %APPDATA% |'), 'variables de entorno y %VARS% se conservan');
  assert.ok(res.notes.includes('### Notas'));
  assert.ok(res.notes.includes('1. Reinicia el port.'));
  assert.ok(res.notes.includes('2. Usa `DLSS Quality` en la ciudad.'), `lista ordenada con código: ${res.notes.slice(-120)}`);
  assert.ok(calls.length >= 1 && calls.every((c) => /\[\[R\d+\]\]/.test(c.text)), 'se envían fragmentos con marcadores');
  assert.ok(calls.every((c) => c.from === 'en' && c.to === 'es'));
});

test('translate: omite textos ya en español, tolera fragmentos sin marcadores y propaga errores', async () => {
  const translate = require('../src/translate');
  const spanish = '## Novedades de la versión\n\n- Mejora del rendimiento en la ciudad.\n- Reinicia el port para aplicar los cambios.\n';
  let called = 0;
  const skipped = await translate.translateMarkdown(spanish, { request: async () => { called += 1; return ''; } });
  assert.equal(called, 0);
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.translated, false);
  assert.equal(skipped.notes, spanish);
  assert.equal(translate.isProbablySpanish(spanish), true);
  assert.equal(translate.detectSourceLang('Performance improvements in the city'), 'en');

  // Si un fragmento pierde un marcador (código/enlace), se deja ese fragmento original; el resto se traduce.
  const md = '- **Performance improvements** with `code`.\n- **Stutter fixes** now.\n';
  const fake = async ({ text }) => text
    .replace('Performance improvements', 'Mejoras de rendimiento')
    .replace(/\bwith\b/g, 'con')
    .replace(/\[\[C0\]\]/g, 'CODIGO_PERDIDO')
    .replace('Stutter fixes', 'Correcciones de tirones')
    .replace(/\bnow\b/g, 'ahora');
  const partial = await translate.translateMarkdown(md, { request: fake });
  assert.ok(partial.notes.includes('- **Performance improvements** with `code`.'), `fragmento sin token conservado: ${partial.notes}`);
  assert.ok(partial.notes.includes('- **Correcciones de tirones** ahora'), `resto traducido: ${partial.notes}`);

  await assert.rejects(() => translate.translateMarkdown('Performance improvements in the city', { request: async () => { throw new Error('Sin conexión con el servicio de traducción.'); } }), /Sin conexión/);

  const empty = await translate.translateMarkdown('   \n\n', { request: async () => 'x' });
  assert.equal(empty.translated, false);
  assert.equal(empty.skipped, true);

  const prot = translate.protectInline('Use `code` and [link](https://x.y) with LARP_DATA_DIR=1');
  assert.ok(/\[\[C0\]\]/.test(prot.text) && /\[\[L0\]\]/.test(prot.text) && /\[\[V0\]\]/.test(prot.text));
  assert.equal(translate.restoreTokens(prot.text, prot.tokens), 'Use `code` and [link](https://x.y) with LARP_DATA_DIR=1');
  assert.equal(translate.hasAllTokens('[[R0]] [[C0]]', '[[C0]]'), true);
  assert.equal(translate.hasAllTokens('[[R0]] [[C0]]', 'sin token'), false);
});

test('translate: httpTranslateRequest usa el endpoint configurado y da errores claros', async () => {
  const http = require('http');
  const translate = require('../src/translate');
  const seen = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const q = url.searchParams.get('q');
    seen.push({ sl: url.searchParams.get('sl'), tl: url.searchParams.get('tl'), q });
    if (q === 'fail429') { res.writeHead(429); res.end('slow down'); return; }
    if (q === 'fail500') { res.writeHead(500); res.end('boom'); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(['Hola ', 'mundo']));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const previous = process.env.PADDOCK_TRANSLATE_ENDPOINT;
  process.env.PADDOCK_TRANSLATE_ENDPOINT = `http://127.0.0.1:${port}/translate`;
  try {
    const out = await translate.httpTranslateRequest({ text: 'Hello world', from: 'en', to: 'es' });
    assert.equal(out, 'Hola mundo');
    assert.deepEqual(seen[0], { sl: 'en', tl: 'es', q: 'Hello world' });
    await assert.rejects(() => translate.httpTranslateRequest({ text: 'fail429', from: 'en', to: 'es' }), /limitado las peticiones/);
    await assert.rejects(() => translate.httpTranslateRequest({ text: 'fail500', from: 'en', to: 'es' }), /HTTP 500/);
  } finally {
    if (previous === undefined) delete process.env.PADDOCK_TRANSLATE_ENDPOINT;
    else process.env.PADDOCK_TRANSLATE_ENDPOINT = previous;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('updates: caché de traducción por huella de notas y releaseDetails', async () => {
  const updates = require('../src/updates');
  const cache = updates.defaultCache();
  cache.entries.leila = {
    portId: 'leila',
    notes: '## Winter Update\n\n- Performance improvements in the city.\n',
    latestTag: 'v2.1.0',
    latestVersion: '2.1.0',
    latestName: 'Leila Winter Update',
    ok: true,
    checkedAt: new Date().toISOString(),
    source: 'release',
    htmlUrl: 'https://github.com/tshadofr/Leila/releases/tag/v2.1.0',
    publishedAt: null,
  };
  const entry = cache.entries.leila;
  let calls = 0;
  const translator = async (notes, opts) => {
    calls += 1;
    assert.equal(opts.to, 'es');
    return { notes: notes.replace('Performance improvements', 'Mejoras de rendimiento'), translated: true, skipped: false };
  };
  const first = await updates.ensureTranslation(cache, 'leila', 'es', { translator });
  assert.equal(first.translated, true);
  assert.equal(first.cached, false);
  assert.match(first.notes, /Mejoras de rendimiento/);
  assert.equal(calls, 1);
  assert.equal(entry.translations.es.hash, updates.hashNotes(entry.notes));

  const second = await updates.ensureTranslation(cache, 'leila', 'es', { translator });
  assert.equal(second.cached, true);
  assert.equal(second.translated, true);
  assert.equal(calls, 1);

  const details = updates.releaseDetails({ id: 'leila', folder: tempDir() }, { download: { repo: 'tshadofr/Leila', asset: 'Leila.exe' } }, entry);
  assert.match(details.translatedNotes, /Mejoras de rendimiento/);
  assert.match(details.notes, /Performance improvements/);
  assert.equal(details.translation.lang, 'es');

  // Si cambian las notas, la traducción antigua deja de servirse y se vuelve a traducir
  entry.notes = '## Winter Update v2\n\n- Stutter fixes.\n';
  const stale = updates.releaseDetails({ id: 'leila', folder: tempDir() }, {}, entry);
  assert.equal(stale.translatedNotes, '');
  assert.equal(stale.translation, null);
  const third = await updates.ensureTranslation(cache, 'leila', 'es', { translator });
  assert.equal(third.cached, false);
  assert.equal(calls, 2);
  assert.equal(entry.translations.es.hash, updates.hashNotes(entry.notes));

  // Textos omitidos (ya en español) no se guardan como traducción
  const cache2 = updates.defaultCache();
  cache2.entries.x = { portId: 'x', notes: '## Notas\n\n- Mejora de rendimiento en la ciudad.\n' };
  const skipped = await updates.ensureTranslation(cache2, 'x', 'es', { translator: async () => ({ notes: cache2.entries.x.notes, translated: false, skipped: true }) });
  assert.equal(skipped.skipped, true);
  assert.equal(skipped.translated, false);
  assert.equal(cache2.entries.x.translations, undefined);
  const none = await updates.ensureTranslation(cache, 'noexiste', 'es', { translator });
  assert.equal(none.skipped, true);

  // markInstalled conserva la traducción si las notas son iguales y la descarta si cambian
  const kept = updates.markInstalled(cache, 'leila', 'v2.0.0', { tag: 'v2.0.0', notes: entry.notes });
  assert.ok(kept.translations && kept.translations.es);
  const changed = updates.markInstalled(cache, 'leila', 'v2.1.0', { tag: 'v2.1.0', notes: '## Otra versión\n\n- Nuevas cosas.\n' });
  assert.deepEqual(changed.translations, {});
});

test('installer: reutiliza runtimes de una instalación anterior y ejecuta el script oficial de componentes', async () => {
  const installer = require('../src/installer');
  // copia solo archivos que falten, sin sobrescribir ni salir de las carpetas permitidas
  const seed = tempDir();
  const dest = tempDir();
  fs.mkdirSync(path.join(seed, 'D3D12'), { recursive: true });
  fs.writeFileSync(path.join(seed, 'D3D12', 'D3D12Core.dll'), 'core-nuevo');
  fs.writeFileSync(path.join(seed, 'D3D12', 'LICENSE.txt'), 'licencia');
  fs.writeFileSync(path.join(seed, 'SDL3.dll'), 'sdl');
  fs.writeFileSync(path.join(seed, 'no-copiar.txt'), 'x');
  fs.mkdirSync(path.join(dest, 'D3D12'), { recursive: true });
  fs.writeFileSync(path.join(dest, 'D3D12', 'D3D12Core.dll'), 'core-existente');
  const copied = installer.copyMissingFromSeed(seed, dest, { dirs: ['D3D12'], files: ['SDL3.dll'] });
  assert.equal(copied, 2);
  assert.equal(fs.readFileSync(path.join(dest, 'D3D12', 'D3D12Core.dll'), 'utf8'), 'core-existente');
  assert.equal(fs.readFileSync(path.join(dest, 'D3D12', 'LICENSE.txt'), 'utf8'), 'licencia');
  assert.equal(fs.readFileSync(path.join(dest, 'SDL3.dll'), 'utf8'), 'sdl');
  assert.equal(fs.existsSync(path.join(dest, 'no-copiar.txt')), false);
  assert.equal(installer.copyMissingFromSeed(seed, seed, { dirs: ['D3D12'] }), 0);
  const safeDest = tempDir();
  assert.equal(installer.copyMissingFromSeed(seed, safeDest, { dirs: ['..'], files: ['../x.txt'] }), 0);

  // script oficial simulado: recibe destino y componentes, imprime progreso y crea un archivo
  const root = tempDir();
  const script = path.join(root, 'get-runtimes.ps1');
  fs.writeFileSync(script, [
    'param([string]$Destination, [string[]]$Components)',
    'Write-Host "Downloading Mock Runtime 1.0..."',
    'Set-Content -LiteralPath (Join-Path $Destination "ready.txt") -Value ($Components -join ",") -Encoding UTF8',
    'Write-Host "Verified runtime files are in $Destination."',
    'exit 0',
  ].join('\r\n'), 'utf8');
  const target = tempDir();
  const lines = [];
  const res = await installer.runRuntimesScript(script, { destination: target, components: ['D3D12', 'DLSS'], timeoutMs: 25000, onLine: (line) => lines.push(line) });
  assert.equal(res.ok, true);
  assert.ok(lines.some((l) => /Downloading Mock Runtime/.test(l)), `salida del script: ${lines.join(' | ')}`);
  const ready = fs.readFileSync(path.join(target, 'ready.txt'), 'utf8');
  assert.ok(/D3D12/.test(ready) && /DLSS/.test(ready), `componentes recibidos: ${ready}`);
  // si el script falla, el error es claro e incluye la salida
  const badScript = path.join(root, 'bad-runtimes.ps1');
  fs.writeFileSync(badScript, 'param([string]$Destination, [string[]]$Components)\nWrite-Host "fallo de prueba"\nexit 3\n', 'utf8');
  await assert.rejects(() => installer.runRuntimesScript(badScript, { destination: target, components: 'D3D12', timeoutMs: 25000 }), /No se pudieron instalar los componentes necesarios.*fallo de prueba/);
});

test('config: copia de seguridad, recuperación si se corrompe y ajustes saneados', () => {
  const root = tempDir();
  const previous = process.env.PADDOCK_DATA_DIR;
  process.env.PADDOCK_DATA_DIR = root;
  try {
    const hidden = CATALOG.map((c) => c.id);
    const dirty = configModule.normalizeConfig({
      settings: { theme: 'neon', accent: 'hacker', autoCheckUpdates: false, windowBounds: { x: 'a', y: 2, width: 900, height: 700 } },
      hiddenBuiltins: hidden,
    });
    assert.equal(dirty.settings.theme, 'dark');
    assert.equal(dirty.settings.accent, 'vice');
    assert.equal(dirty.settings.autoCheckUpdates, false);
    assert.equal(dirty.settings.windowBounds, null);
    const clean = configModule.normalizeConfig({
      settings: { autoCheckUpdates: true, accent: 'ocean', windowBounds: { x: 10, y: 20, width: 1200, height: 800, maximized: true } },
      hiddenBuiltins: hidden,
    });
    assert.equal(clean.settings.autoCheckUpdates, true);
    assert.equal(clean.settings.accent, 'ocean');
    assert.deepEqual(clean.settings.windowBounds, { x: 10, y: 20, width: 1200, height: 800, maximized: true });
    assert.equal(configModule.defaultConfig().settings.autoCheckUpdates, true);

    // Guardar dos veces deja una copia .bak válida de la configuración anterior
    configModule.saveConfig({ ...clean, settings: { ...clean.settings, theme: 'light' } });
    configModule.saveConfig({ ...clean, settings: { ...clean.settings, theme: 'dark' } });
    assert.ok(fs.existsSync(`${configModule.configPath()}.bak`));
    // Si config.json se corrompe, se recupera la última copia válida
    fs.writeFileSync(configModule.configPath(), '{ roto', 'utf8');
    const recovered = configModule.loadConfig();
    assert.equal(recovered.settings.theme, 'light');
    assert.equal(recovered.settings.accent, 'ocean');
    // Restablecer borra también la copia de seguridad
    const reset = configModule.resetConfig();
    assert.equal(reset.settings.theme, 'dark');
    assert.equal(fs.existsSync(`${configModule.configPath()}.bak`), false);
    assert.equal(configModule.loadConfig().settings.theme, 'dark');
  } finally {
    if (previous === undefined) delete process.env.PADDOCK_DATA_DIR;
    else process.env.PADDOCK_DATA_DIR = previous;
  }
});

// ---------------------------------------------------------------------------
// 0.18.0: más ports de PortWatch y filtro de seguridad en las descargas
// ---------------------------------------------------------------------------
test('catálogo: ports de PortWatch añadidos y patrones de descarga correctos', () => {
  const { CATALOG: cat } = require('../src/catalog');
  const byId = Object.fromEntries(cat.map((e) => [e.id, e]));
  for (const id of ['vodka-rdna', 'larp-more-better', 'vesper', 'shadder', 'clancy', 'dilih', 'justcity', 'kestrel', 'revive', 'darlinglucia', 'larp-amd', 'larp-xmem', 'victory-bogdy', 'smoothlarp']) {
    assert.ok(byId[id], `falta el port ${id}`);
    assert.ok(byId[id].win && byId[id].win.baseFps > 0, `${id} tiene perfil win`);
  }
  assert.ok(cat.length >= 22, `catálogo con ${cat.length} ports`);
  assert.equal(new Set(cat.map((e) => e.id)).size, cat.length, 'ids únicos');
  const cases = [
    ['vodka-rdna', 'vodka-rdna-win64.zip', true],
    ['larp-more-better', 'larp-more-better-v0.6.3-universal.zip', true],
    ['larp-more-better', 'larp-more-better-v0.6.3-SHA256SUMS.txt', false],
    ['vesper', 'Vesper-v1.0.1-win64.zip', true],
    ['shadder', 'SHADDER-v10.0-Windows.zip', true],
    ['shadder', 'SHADDER-v10.0-Source.zip', false],
    ['clancy', 'Clancy-1.9.5.zip', true],
    ['clancy', 'Clancy-1.9.5-linux.zip', false],
    ['dilih', 'dilih-stable-1.4.2.zip', true],
    ['justcity', 'JustCity-v0.1.5.zip', true],
    ['kestrel', 'Kestrel-Next-v0.20.6-win64.zip', true],
    ['revive', 'ReVIve-AMD-dev-2026.12.16-124-6372f99.zip', true],
    ['revive', 'ReVIve-AMD-diagnostic-dev-2026.12.16-124-6372f99.zip', false],
  ];
  for (const [id, name, ok] of cases) {
    const picked = installer.pickAsset({ assets: [{ name }] }, byId[id].download);
    assert.equal(Boolean(picked), ok, `${id}: ${name}`);
  }
  assert.equal(byId.revive.download.prerelease, true);
  assert.equal(byId.shadder.ownGui, true);
  assert.equal(byId.kestrel.ownGui, undefined);
  assert.equal(byId.justcity.launchFiles['oyun-yolu.txt'], '{gameExe}');
  assert.ok(byId.kestrel.env.KN_GAME_DIR, 'Kestrel pasa la carpeta del juego');
  // Los ports manuales no tienen descarga automática
  assert.equal(byId.darlinglucia.download, undefined);
  assert.equal(byId['larp-amd'].download, undefined);
  // Todas las descargas tienen nombre fijo o patrón, y ejecutable esperado
  for (const e of cat.filter((x) => x.download)) {
    assert.ok(e.download.asset || e.download.assetPattern, `${e.id} tiene asset o assetPattern`);
    assert.ok(e.download.exeAfter, `${e.id} tiene exeAfter`);
  }
});

test('security: valida ZIP de ports, rutas, enlaces, bombas y cabeceras PE', () => {
  const security = require('../src/security');
  const root = tempDir();
  try {
    const pe = path.join(root, 'ok.exe');
    fs.writeFileSync(pe, fakePe(256));
    assert.equal(security.validatePeFile(pe), true);
    const fake = path.join(root, 'falso.dll');
    fs.writeFileSync(fake, 'esto no es un PE');
    assert.equal(security.validatePeFile(fake), false);
    // Raíz con PE válido y archivo de texto: correcto
    const stage = path.join(root, 'stage');
    fs.mkdirSync(path.join(stage, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(stage, 'bin', 'demo.exe'), fakePe(256));
    fs.writeFileSync(path.join(stage, 'LEEME.txt'), 'hola');
    const tree = security.scanExtractedTree(stage);
    assert.equal(tree.files.length, 2);
    assert.deepEqual(tree.binaries, ['bin/demo.exe']);
    // Un .dll sin cabecera PE se rechaza
    fs.writeFileSync(path.join(stage, 'bin', 'falsa.dll'), 'MZ pero nada más');
    assert.throws(() => security.scanExtractedTree(stage), /cabecera PE incorrecta/);
    fs.rmSync(path.join(stage, 'bin', 'falsa.dll'));

    // Entradas del ZIP
    const okEntries = security.validatePortZip([
      { path: 'demo-v1/bin/demo.exe', size: 1000, compressed: 500, dir: false },
      { path: 'demo-v1/LEEME.txt', size: 10, compressed: 8, dir: false },
    ], { label: 'Demo' });
    assert.deepEqual(okEntries.map((e) => e.path), ['demo-v1/bin/demo.exe', 'demo-v1/LEEME.txt']);
    assert.throws(() => security.validatePortZip([{ path: '../evil.exe', size: 10 }]), /ruta no segura/);
    assert.throws(() => security.validatePortZip([{ path: 'C:\\evil.exe', size: 10 }]), /ruta no segura/);
    assert.throws(() => security.validatePortZip([{ path: 'ok.exe', size: 10, link: true }]), /enlace simbólico/);
    assert.throws(() => security.validatePortZip([{ path: 'solo.txt', size: 10 }]), /no contiene ningún ejecutable/);
    assert.throws(() => security.validatePortZip([
      { path: 'app.exe', size: 10 }, { path: 'APP.EXE', size: 10 },
    ]), /duplicado/);
    assert.throws(() => security.validatePortZip([
      { path: 'app.exe', size: 10 }, { path: 'datos/game.rpf', size: 10 },
    ]), /archivo del juego/);
    assert.throws(() => security.validatePortZip([
      { path: 'app.exe', size: 100 * 1024 * 1024, compressed: 100 },
    ]), /bomba ZIP/);
    assert.throws(() => security.validatePortZip([]), /vacío/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('security: Windows Defender distingue limpio, amenaza y no disponible', async () => {
  const security = require('../src/security');
  const fakeExec = (result) => (file, args, opts, cb) => cb(result.err || null, result.out || '', result.errOut || '');
  const find = () => 'C:\\fake\\MpCmdRun.exe';
  const clean = await security.runDefender('C:\\x', { exec: fakeExec({ out: 'Scan starting...\nFound no threats.' }), find });
  assert.equal(clean.status, 'clean');
  const cleanEs = await security.runDefender('C:\\x', { exec: fakeExec({ out: 'Iniciando examen...\nNo se encontraron amenazas.' }), find });
  assert.equal(cleanEs.status, 'clean', 'reconoce la confirmación en español');
  const threat = await security.runDefender('C:\\x', { exec: fakeExec({ err: { code: 2 }, out: 'Found Trojan:Win32/Test in C:\\x\\demo.exe' }), find });
  assert.equal(threat.status, 'threat');
  assert.match(threat.detail, /Trojan/);
  const unavailable = await security.runDefender('C:\\x', { exec: fakeExec({}), find: () => '' });
  assert.equal(unavailable.status, 'unavailable');
  const failed = await security.runDefender('C:\\x', { exec: fakeExec({ err: { code: 5 } }), find });
  assert.equal(failed.status, 'unavailable');
});

test('installer: descarga con patrón de versión, SHA-256, filtro de seguridad y Windows Defender', async () => {
  const http = require('http');
  const security = require('../src/security');
  const root = tempDir();
  const zipPath = path.join(root, 'build', 'demo.zip');
  const zipInfo = writeZip(zipPath, {
    'demo-v1.2.3/bin/demo.exe': fakePe(256),
    'demo-v1.2.3/bin/core.dll': fakePe(160),
    'demo-v1.2.3/LEEME.txt': 'hola',
  });
  const badZip = makeZip({ '../evil.exe': fakePe(256) });
  const routes = {
    '/repos/acme/demo/releases/latest': {
      json: {
        tag_name: 'v1.2.3', name: 'Demo 1.2.3', html_url: 'https://github.com/acme/demo/releases/tag/v1.2.3', published_at: '2026-12-17T00:00:00Z', body: 'notas',
        assets: [
          { name: 'demo-v1.2.3-win64.zip', size: zipInfo.size, digest: `sha256:${zipInfo.sha256}`, browser_download_url: '/asset/demo.zip' },
          { name: 'demo-v1.2.3-linux.zip', size: 10, digest: 'sha256:' + '0'.repeat(64), browser_download_url: '/asset/linux.zip' },
          { name: 'SHA256SUMS.txt', size: 20, digest: 'sha256:' + '1'.repeat(64), browser_download_url: '/asset/SHA256SUMS.txt' },
        ],
      },
    },
    '/repos/acme/demo/releases?per_page=1': {
      json: [{ tag_name: 'dev-2026.12.17', name: 'Demo dev', assets: [] }],
    },
    '/repos/acme/demo/releases?per_page=5': {
      json: [{ tag_name: 'dev-2026.12.17', name: 'Demo dev', assets: [] }],
    },
    '/asset/demo.zip': { raw: fs.readFileSync(zipPath) },
    '/asset/bad.zip': { raw: badZip },
    '/asset/SHA256SUMS.txt': { text: `${zipInfo.sha256}  demo-v1.2.3-win64.zip\n` },
  };
  const server = http.createServer((req, res) => {
    const p = req.url;
    const route = routes[p];
    if (!route) { res.writeHead(404); res.end('no'); return; }
    if (route.raw) { res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': route.raw.length }); res.end(route.raw); return; }
    const text = route.text != null ? route.text : JSON.stringify(route.json);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(text);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  // Las URLs de los assets se resuelven contra el mismo servidor local.
  routes['/repos/acme/demo/releases/latest'].json.assets[0].browser_download_url = `${base}/asset/demo.zip`;
  routes['/repos/acme/demo/releases/latest'].json.assets[2].browser_download_url = `${base}/asset/SHA256SUMS.txt`;
  const prevApi = process.env.PADDOCK_GITHUB_API;
  process.env.PADDOCK_GITHUB_API = base;
  try {
    const demo = {
      id: 'demo', name: 'Demo',
      download: {
        kind: 'github-zip', repo: 'acme/demo', assetPattern: '^demo-v.+-win64\\.zip$', sumsAsset: 'SHA256SUMS.txt', exeAfter: 'bin\\demo.exe', label: 'Demo',
      },
    };
    // 1) Instalación limpia: SHA-256 + estructura + PE + Defender limpio
    const progress = [];
    const target1 = path.join(root, 'install1');
    const res = await installer.installCatalogPort(demo, {
      targetDir: target1, downloadsDir: path.join(root, 'downloads1'),
      onProgress: (p) => progress.push(p.phase),
      scanDefender: async () => ({ status: 'clean', detail: 'sin amenazas' }),
    });
    assert.equal(res.version, 'v1.2.3');
    assert.equal(res.asset, 'demo-v1.2.3-win64.zip');
    assert.equal(res.scan.defender, 'clean');
    assert.equal(res.exe, 'bin\\demo.exe');
    assert.equal(res.folder, path.join(target1, 'demo-v1.2.3'));
    assert.ok(fs.existsSync(path.join(res.folder, 'bin', 'demo.exe')));
    assert.equal(fs.existsSync(path.join(res.folder, 'bin', 'core.dll')), true);
    assert.ok(progress.includes('verify') && progress.includes('scan') && progress.includes('inspect'));
    assert.deepEqual(fs.readdirSync(path.join(root, 'downloads1')), [], 'la caché de descarga queda limpia');

    // 2) Amenaza de Defender: cancela y no crea el destino
    const target2 = path.join(root, 'install2');
    await assert.rejects(() => installer.installCatalogPort(demo, {
      targetDir: target2, downloadsDir: path.join(root, 'downloads2'),
      scanDefender: async () => ({ status: 'threat', detail: 'Trojan:Win32/Test' }),
    }), /amenaza en Demo/);
    assert.equal(fs.existsSync(target2), false, 'no se copia nada si Defender detecta amenaza');
    assert.deepEqual(fs.readdirSync(path.join(root, 'downloads2')), [], 'se borra el ZIP descargado');

    // 3) Sin Defender: cancela salvo confirmación explícita
    const target3 = path.join(root, 'install3');
    await assert.rejects(() => installer.installCatalogPort(demo, {
      targetDir: target3, downloadsDir: path.join(root, 'downloads3'),
      scanDefender: async () => ({ status: 'unavailable', detail: 'sin antivirus' }),
    }), /Windows Defender no está disponible/);
    assert.equal(fs.existsSync(target3), false);
    const res3 = await installer.installCatalogPort(demo, {
      targetDir: target3, downloadsDir: path.join(root, 'downloads3'), allowUnscanned: true,
      scanDefender: async () => ({ status: 'unavailable', detail: 'sin antivirus' }),
    });
    assert.equal(res3.scan.defender, 'unavailable');
    assert.ok(fs.existsSync(path.join(target3, 'demo-v1.2.3', 'bin', 'demo.exe')));

    // 4) ZIP con ruta insegura: se rechaza antes de extraer
    routes['/repos/acme/demo/releases/latest'].json.assets[0].browser_download_url = `${base}/asset/bad.zip`;
    routes['/asset/SHA256SUMS.txt'] = { text: `${sha256Buf(badZip)}  demo-v1.2.3-win64.zip\n` };
    routes['/repos/acme/demo/releases/latest'].json.assets[0].digest = `sha256:${sha256Buf(badZip)}`;
    const target4 = path.join(root, 'install4');
    await assert.rejects(() => installer.installCatalogPort(demo, {
      targetDir: target4, downloadsDir: path.join(root, 'downloads4'),
      scanDefender: async () => ({ status: 'clean', detail: '' }),
    }), /ruta no segura/);
    assert.equal(fs.existsSync(target4), false);
    assert.equal(fs.existsSync(path.join(root, 'evil.exe')), false);

    // 5) SHA-256 incorrecto: descarta la descarga
    routes['/asset/SHA256SUMS.txt'] = { text: `${'f'.repeat(64)}  demo-v1.2.3-win64.zip\n` };
    routes['/repos/acme/demo/releases/latest'].json.assets[0].digest = `sha256:${'f'.repeat(64)}`;
    await assert.rejects(() => installer.installCatalogPort(demo, {
      targetDir: path.join(root, 'install5'), downloadsDir: path.join(root, 'downloads5'),
      scanDefender: async () => ({ status: 'clean', detail: '' }),
    }), /SHA-256 no coincide/);

    // 6) Releases solo pre-release (ReVive): se consulta la lista, no /releases/latest
    const pre = await installer.fetchLatestRelease('acme/demo', { prerelease: true });
    assert.equal(pre.tag, 'dev-2026.12.17');
    const latestPre = await installer.getLatestRelease('acme/demo', { prerelease: true });
    assert.equal(latestPre.tag, 'dev-2026.12.17');
    const noPre = await installer.fetchLatestRelease('acme/demo', {});
    assert.equal(noPre.tag, 'v1.2.3');
  } finally {
    if (prevApi === undefined) delete process.env.PADDOCK_GITHUB_API;
    else process.env.PADDOCK_GITHUB_API = prevApi;
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('updates: los ports con assetPattern se consideran auto-actualizables y piden pre-release si toca', async () => {
  const updates = require('../src/updates');
  const { CATALOG } = require('../src/catalog');
  const revive = CATALOG.find((e) => e.id === 'revive');
  assert.equal(updates.canAutoUpdate(revive), true);
  let seenOpts = null;
  const res = await updates.checkPort({
    port: { id: 'revive', folder: '' },
    entry: revive,
    cached: null,
    fetchRelease: async (repo, opts) => { seenOpts = opts; return { tag: 'dev-2026.12.17', name: 'ReVive dev', htmlUrl: '', publishedAt: null, notes: '', etag: 'W/"x"' }; },
  });
  assert.equal(seenOpts.prerelease, true);
  assert.equal(res.ok, true);
  assert.equal(res.latestVersion, 'dev-2026.12.17');
  assert.equal(res.canAutoUpdate, true);
});

test('launch-files: JustCity recibe oyun-yolu.txt con la ruta del juego y no escribe fuera del port', () => {
  const { applyLaunchFiles } = require('../src/launch-files');
  const root = tempDir();
  try {
    const portDir = path.join(root, 'justcity');
    fs.mkdirSync(portDir, { recursive: true });
    const gameExe = path.join(root, 'Grand Theft Auto VI', 'game', 'game_scarlett_master.exe');
    const entry = { launchFiles: { 'oyun-yolu.txt': '{gameExe}', '../fuera.txt': 'no', 'sub/dir.txt': 'no' } };
    const written = applyLaunchFiles({ port: { id: 'justcity', catalogId: 'justcity', folder: portDir }, entry, game: { exe: gameExe }, consoleId: 'series-s' });
    assert.deepEqual(written, ['oyun-yolu.txt']);
    assert.equal(fs.readFileSync(path.join(portDir, 'oyun-yolu.txt'), 'utf8').trim(), gameExe);
    assert.equal(fs.existsSync(path.join(root, 'fuera.txt')), false);
    // Sin juego configurado no se escribe un archivo vacío
    fs.rmSync(path.join(portDir, 'oyun-yolu.txt'));
    const none = applyLaunchFiles({ port: { id: 'justcity', folder: portDir }, entry, game: { exe: '' } });
    assert.deepEqual(none, []);
    assert.equal(fs.existsSync(path.join(portDir, 'oyun-yolu.txt')), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('buildLaunchSpec: Kestrel recibe KN_* y VODKA RDNA los runtimes LARP_* si existen', () => {
  const root = tempDir();
  try {
    const gameExe = path.join(root, 'game', 'game_scarlett_master.exe');
    touch(gameExe);
    const kdir = path.join(root, 'kestrel');
    touch(path.join(kdir, 'bin', 'kestrel-next.exe'));
    fs.mkdirSync(path.join(kdir, 'bin', 'fsr'), { recursive: true });
    const kestrel = catalogPort('kestrel');
    kestrel.folder = kdir;
    const kspec = buildLaunchSpec({ port: kestrel, game: { exe: gameExe }, settings: { console: 'series-s' }, ctx: { portsDir: root }, exePath: path.join(kdir, 'bin', 'kestrel-next.exe') });
    assert.equal(kspec.ok, true);
    assert.deepEqual(kspec.args.slice(0, 7), ['--lang', 'en', 'run', gameExe, '--console', 'series-s', '--execute']);
    assert.equal(kspec.env.KN_GAME_DIR, path.join(root, 'game'));
    assert.equal(kspec.env.KN_DATA_DIR, path.join(kdir, 'data'));
    assert.equal(kspec.env.KN_FSR_PATH, path.join(kdir, 'bin', 'fsr'));
    assert.equal(kspec.env.KN_DLSS_PATH, undefined, 'sin carpeta dlss no se define');

    const rdir = path.join(root, 'vodka-rdna');
    touch(path.join(rdir, 'vodka.exe'));
    const fsr = path.join(rdir, 'fsr');
    fs.mkdirSync(fsr, { recursive: true });
    const rdna = catalogPort('vodka-rdna');
    rdna.folder = rdir;
    const rspec = buildLaunchSpec({ port: rdna, game: { exe: gameExe }, settings: { console: 'series-x' }, ctx: { portsDir: root }, exePath: path.join(rdir, 'vodka.exe') });
    assert.equal(rspec.ok, true);
    assert.deepEqual(rspec.args, ['run', gameExe, '--execute', '--console', 'series-x']);
    assert.equal(rspec.env.LARP_FSR_PATH, fsr);
    assert.equal(larpSettingsPort('vodka-rdna'), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function larpSettingsPort(id) {
  return require('../src/larp-settings').isBridgePort({ id, catalogId: id });
}

// ---------------------------------------------------------------------------
// 0.19.0: iconos para todos los ports y vista de progreso (PortWatch)
// ---------------------------------------------------------------------------
test('catálogo: todos los ports tienen icono PNG 256x256 en assets/ports', () => {
  const { CATALOG } = require('../src/catalog');
  const dir = path.join(__dirname, '..', 'assets', 'ports');
  for (const entry of CATALOG) {
    assert.ok(entry.icon, `${entry.id} tiene campo icon`);
    const file = path.join(dir, entry.icon);
    assert.ok(fs.existsSync(file), `existe ${entry.icon}`);
    const buf = fs.readFileSync(file);
    assert.ok(buf.length > 1000, `${entry.icon} no está vacío`);
    // Firma PNG y dimensiones 256x256 (cabecera IHDR)
    assert.deepEqual([...buf.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], `${entry.icon} es PNG`);
    assert.equal(buf.readUInt32BE(16), 256, `${entry.icon} ancho 256`);
    assert.equal(buf.readUInt32BE(20), 256, `${entry.icon} alto 256`);
  }
});

test('portwatch: instantánea con los 22 ports, ranking Lab, respaldo VI y sin datos', () => {
  const pw = require('../src/portwatch');
  const { CATALOG } = require('../src/catalog');
  const state = pw.buildPortwatchState(CATALOG);
  assert.equal(state.entries.length, CATALOG.length);
  assert.equal(state.entries.length, 22);
  assert.equal(new Set(state.entries.map((e) => e.portId)).size, 22, 'cada port aparece una vez');
  for (const e of state.entries) {
    assert.ok(e.name && e.icon, `${e.portId} tiene nombre e icono`);
    assert.ok(Array.isArray(e.vendors), `${e.portId} tiene lista de GPUs`);
  }
  const lab = state.entries.filter((e) => e.source === 'lab');
  const vi = state.entries.filter((e) => e.source === 'vi');
  const none = state.entries.filter((e) => e.source === 'none');
  assert.equal(lab.length, 11);
  assert.equal(vi.length, 8);
  assert.equal(none.length, 3);
  assert.deepEqual(none.map((e) => e.portId).sort(), ['cgbj', 'leila', 'xcl']);
  // El ranking Lab va de mayor a menor puntuación y numerado 1..11
  assert.deepEqual(lab.map((e) => e.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  for (let i = 1; i < lab.length; i += 1) assert.ok(lab[i - 1].score >= lab[i].score, 'Lab ordenado por puntuación');
  assert.equal(lab[0].portId, 'victory-bogdy');
  assert.equal(lab[0].score, 92.9);
  assert.equal(lab[0].fps, 28.4);
  assert.equal(lab[0].crashesPerHour, 0.55);
  assert.equal(lab[0].stages.playable, 1);
  assert.deepEqual(lab[0].byVendor && Object.keys(lab[0].byVendor).sort(), ['AMD', 'NVIDIA']);

  const vodka = state.entries.find((e) => e.portId === 'vodka');
  assert.equal(vodka.source, 'lab');
  assert.equal(vodka.score, 92.7);
  assert.equal(vodka.render, 0.87);
  assert.equal(vodka.vramGb, 11);
  assert.equal(vodka.ramGb, 12);
  assert.equal(vodka.testers, 625);
  assert.equal(state.entries.find((e) => e.portId === 'larp').labId, 'cnf', 'LarpCity usa la ficha cnf del Lab');
  assert.equal(state.entries.find((e) => e.portId === 'revive').labId, 'victoryx', 'ReVive usa victoryx en el Lab');
  const justcity = state.entries.find((e) => e.portId === 'justcity');
  assert.equal(justcity.reached, 'world');
  assert.equal(justcity.playable, false);
  assert.equal(justcity.stages.playable, 0.5, 'JustCity llega al 50 % de «Jugable»');
  const clancy = state.entries.find((e) => e.portId === 'clancy');
  assert.equal(clancy.fps, null);
  assert.equal(clancy.need.perf, 1);

  // Ports con datos de PortWatch VI
  const lmb = state.entries.find((e) => e.portId === 'larp-more-better');
  assert.equal(lmb.source, 'vi');
  assert.equal(lmb.score, 96);
  assert.equal(lmb.fps, 32);
  assert.match(lmb.url, /portwatchvi\.org\/builds\/larp-more-better$/);
  assert.match(lmb.note, /2 probadores/);
  const darner = state.entries.find((e) => e.portId === 'darner');
  assert.equal(darner.secondaryScore.score, 83);
  assert.equal(darner.vramGb, 10.8);
  assert.ok(Math.abs(darner.tracks.memory - 0.832) < 0.01);
  assert.equal(lmb.tracks.perf, 1, '32 fps llenan la barra de rendimiento (tope en 30 fps)');

  // Fórmula de memoria (0-1) igual que PortWatch Lab
  assert.equal(pw.memoryValue({ vramGb: 8, ramGb: 16 }), 1);
  assert.ok(Math.abs(pw.memoryValue({ vramGb: 11, ramGb: 12 }) - 0.82) < 0.001);
  assert.ok(Math.abs(pw.memoryValue({ vramGb: 13.1, ramGb: 13 }) - 0.7105) < 0.001);
  assert.equal(pw.memoryValue({}), 0);
  // Todos los ports con datos tienen enlace a su ficha de PortWatch
  for (const e of [...lab, ...vi]) assert.ok(/^https:\/\/portwatch-?vi/.test(e.url), `${e.portId} tiene URL`);
});

test('portwatch: datos en vivo de Lab y VI sustituyen la instantánea y resuelven alias', () => {
  const pw = require('../src/portwatch');
  const { CATALOG } = require('../src/catalog');
  const labJson = {
    updated: '2026-12-19T02:37:31.686Z',
    totals: { testers: 2973, reports: 4756 },
    builds: {
      vodka: {
        name: 'vodka', status: 'testing',
        gta: { loads: 1, boots: 1, menu: 1, world: 1, playable: 1, fps: 29.2, render: 0.86, vramGb: 11, ramGb: 12 },
        lab: { score: 92.8, reached: 'playable', playable: true, tracks: { perf: 0.9733, render: 0.86, renderCounted: 0.86, memory: 0.82 } },
        testers: 735, crashesPerHour: 0.13, worksShare: 0.98,
        need: { perf: 0, cards: 0, render: 0, memory: 0 },
        memoryAtLeast: { vram: false, ram: false },
        byVendor: { NVIDIA: { reports: 606, fps: 28.9 } },
        byOs: { Windows: { reports: 700, fps: 29.5 } }, rt: 'on',
      },
      victoryx: {
        name: 'ReVive', status: 'testing',
        gta: { loads: 1, boots: 1, menu: 1, world: 1, playable: 1, fps: 26.5, render: 0.75, vramGb: 10.9, ramGb: 12 },
        lab: { score: 87.3, reached: 'playable', playable: true, tracks: { perf: 0.88, render: 0.75, renderCounted: 0.75, memory: 0.8 } },
        testers: 42, crashesPerHour: 0.17,
      },
      'larp-more-better': {
        name: 'larp-more-better', status: 'testing',
        gta: { loads: 1, boots: 1, menu: 1, world: 1, playable: 1, fps: 28, render: 0.86, vramGb: 12, ramGb: 14 },
        lab: { score: 90.9, reached: 'playable', playable: true, tracks: { perf: 0.93, render: 0.86, renderCounted: 0.86, memory: 0.8 } },
        testers: 54, crashesPerHour: 0.33,
      },
      vesper: {
        name: 'vesper', status: 'retired',
        gta: { loads: 0, boots: 0, menu: 0, world: 0, playable: 0 },
        lab: { score: 0, reached: 'groundwork', playable: false, tracks: { perf: 0, render: 0, renderCounted: 0, memory: 0 } },
      },
    },
  };
  const viBuilds = [
    {
      slug: 'shadder', name: 'SHADDER', status: 'live', portwatchScore: null, buildwatchScore: 93,
      refFps: null, fidelityPct: 91, vramGb: null, ramGb: null, crashesPerHour: null, testersCount: null,
      platforms: ['windows'], gpus: ['nvidia', 'amd'], milestone: 'playable',
    },
    {
      slug: 'larp-dilih', name: 'larp-dilih', status: 'live', portwatchScore: null, buildwatchScore: 92,
      refFps: null, fidelityPct: 90, vramGb: null, ramGb: null, crashesPerHour: null, testersCount: null,
      platforms: ['windows', 'linux'], gpus: ['nvidia', 'amd'], milestone: 'playable',
    },
    {
      slug: 'larp-more-better', name: 'larp-more-better', status: 'live', portwatchScore: 90.9, buildwatchScore: 96,
      refFps: 28, fidelityPct: 93, vramGb: 12, ramGb: 14, crashesPerHour: 0.33, testersCount: 53,
      platforms: ['windows'], gpus: ['nvidia', 'amd'], milestone: 'playable',
    },
  ];
  const flight = `1a:["$","$L23",null,{"builds":${JSON.stringify(viBuilds)}}]`;
  const html = `<script>self.__next_f.push([1,${JSON.stringify(flight)}])</script>`;
  const lab = pw.parseCommunityJson(JSON.stringify(labJson));
  const vi = pw.parseViBuildsHtml(html);
  assert.equal(lab.updated, labJson.updated);
  assert.equal(vi.updated, null);
  const state = pw.buildPortwatchState(CATALOG, {
    fetchedAt: '2026-12-19T03:00:00Z',
    updated: '2026-12-19T02:37:31.686Z',
    labUpdated: lab.updated,
    viUpdated: null,
    totals: lab.totals,
    labBuilds: lab.builds,
    viBuilds: vi.builds,
    partial: false,
    errors: { lab: '', vi: '' },
  });
  assert.equal(state.entries.length, CATALOG.length);
  const vodka = state.entries.find((e) => e.portId === 'vodka');
  assert.equal(vodka.source, 'lab');
  assert.equal(vodka.score, 92.8);
  assert.equal(vodka.fps, 29.2);
  assert.equal(vodka.render, 0.86);
  assert.equal(vodka.testers, 735);
  assert.equal(vodka.rank, 1);
  const revive = state.entries.find((e) => e.portId === 'revive');
  assert.equal(revive.source, 'lab');
  assert.equal(revive.labId, 'victoryx');
  assert.equal(revive.score, 87.3);
  const lmb = state.entries.find((e) => e.portId === 'larp-more-better');
  assert.equal(lmb.source, 'lab');
  assert.equal(lmb.score, 90.9);
  const shadder = state.entries.find((e) => e.portId === 'shadder');
  assert.equal(shadder.source, 'vi');
  assert.equal(shadder.score, 93);
  assert.equal(shadder.scoreKind, 'BuildWatch');
  assert.equal(shadder.url, 'https://portwatchvi.org/builds/shadder');
  assert.ok(shadder.byOs.Linux === undefined && shadder.byOs.Windows);
  const dilih = state.entries.find((e) => e.portId === 'dilih');
  assert.equal(dilih.source, 'vi');
  assert.equal(dilih.score, 92);
  assert.equal(dilih.url, 'https://portwatchvi.org/builds/larp-dilih');
  assert.ok(dilih.byOs.Linux && dilih.byOs.Windows);
  const vesper = state.entries.find((e) => e.portId === 'vesper');
  assert.equal(vesper.source, 'none');
  assert.match(vesper.note, /ya no muestra datos activos/);
  assert.equal(state.label, '');
});

test('portwatch: la descarga en vivo tolera fallos parciales, hace merge y cachea', async () => {
  const pw = require('../src/portwatch');
  const labJson = JSON.stringify({
    updated: '2026-12-19T02:37:31.686Z',
    totals: { testers: 10, reports: 20 },
    builds: {
      vodka: {
        status: 'testing',
        gta: { loads: 1, boots: 1, menu: 1, world: 1, playable: 1, fps: 29.2, render: 0.86, vramGb: 11, ramGb: 12 },
        lab: { score: 92.8, reached: 'playable', playable: true, tracks: { perf: 0.97, render: 0.86, renderCounted: 0.86, memory: 0.82 } },
      },
    },
  });
  const live = await pw.fetchLivePortwatch({
    labUrl: 'https://lab.test/community.json',
    viUrl: 'https://vi.test/builds',
    fetchText: async (url) => {
      if (url === 'https://lab.test/community.json') return labJson;
      throw new Error('VI caído');
    },
  });
  assert.equal(live.partial, true);
  assert.ok(live.labBuilds && live.labBuilds.vodka);
  assert.equal(live.viBuilds, null);
  assert.match(live.errors.vi, /VI caído/);
  const previous = {
    ...live,
    viBuilds: Object.assign(Object.create(null), {
      shadder: { slug: 'shadder', buildwatchScore: 93, portwatchScore: null, status: 'live', gpus: [], platforms: [] },
    }),
    viUpdated: '2026-12-16T16:40:00Z',
    partial: false,
  };
  const merged = pw.mergeLiveData(previous, live);
  assert.ok(merged.viBuilds && merged.viBuilds.shadder);
  assert.equal(merged.partial, true);
  const dir = tempDir('pw-cache-');
  try {
    pw.saveLiveCache(dir, merged);
    const loaded = pw.loadLiveCache(dir);
    assert.ok(loaded);
    assert.equal(loaded.labBuilds.vodka.lab.score, 92.8);
    assert.equal(loaded.viBuilds.shadder.buildwatchScore, 93);
    assert.equal(loaded.fetchedAt, live.fetchedAt);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  await assert.rejects(
    () => pw.fetchLivePortwatch({ fetchText: async () => { throw new Error('sin red'); }, labUrl: 'https://lab.test/x', viUrl: 'https://vi.test/y' }),
    /No se pudo consultar PortWatch/,
  );
});

// ---------------------------------------------------------------------------
// Correcciones de la auditoría (v0.21.x)
// ---------------------------------------------------------------------------

test('installer: actualizar un ZIP con carpeta raiz versionada sustituye sin mezclar versiones y es atomico', async () => {
  const http = require('http');
  const installer = require('../src/installer');
  const root = tempDir();
  const v1 = writeZip(path.join(root, 'build', 'v1.zip'), {
    'demo-v1.2.3/bin/demo.exe': fakePe(256),
    'demo-v1.2.3/old.txt': 'version vieja',
  });
  const v2 = writeZip(path.join(root, 'build', 'v2.zip'), {
    'demo-v1.2.4/bin/demo.exe': fakePe(256),
    'demo-v1.2.4/new.txt': 'version nueva',
  });
  const v3 = writeZip(path.join(root, 'build', 'v3.zip'), {
    'demo-v1.2.5/bin/demo.exe': fakePe(256),
  });
  let current = { tag: 'v1.2.3', zip: v1, asset: 'demo-v1.2.3-win64.zip' };
  let base = '';
  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/repos/acme/demo/releases')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        tag_name: current.tag, name: `Demo ${current.tag}`, html_url: 'https://github.com/acme/demo',
        published_at: '2026-12-17T00:00:00Z', body: 'notas',
        assets: [{
          name: current.asset, size: current.zip.size, digest: `sha256:${current.zip.sha256}`,
          browser_download_url: `${base}/asset/${current.tag}.zip`,
        }],
      }));
      return;
    }
    if (req.url.startsWith('/asset/')) {
      res.writeHead(200, { 'Content-Type': 'application/zip' });
      res.end(fs.readFileSync(current.zip.path));
      return;
    }
    res.writeHead(404); res.end('no');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
  const prevApi = process.env.PADDOCK_GITHUB_API;
  process.env.PADDOCK_GITHUB_API = base;
  try {
    const demo = {
      id: 'demo', name: 'Demo',
      download: { kind: 'github-zip', repo: 'acme/demo', assetPattern: '^demo-v.+-win64\\.zip$', exeAfter: 'bin\\demo.exe' },
    };
    const targetDir = path.join(root, 'ports', 'demo');
    const downloadsDir = path.join(root, 'downloads');
    const clean = async () => ({ status: 'clean', detail: 'ok' });
    const first = await installer.installCatalogPort(demo, { targetDir, downloadsDir, scanDefender: clean });
    assert.equal(first.folder, path.join(targetDir, 'demo-v1.2.3'));
    assert.equal(first.exe, 'bin\\demo.exe');
    assert.ok(fs.existsSync(path.join(first.folder, 'old.txt')));

    current = { tag: 'v1.2.4', zip: v2, asset: 'demo-v1.2.4-win64.zip' };
    const second = await installer.installCatalogPort(demo, { targetDir, downloadsDir, scanDefender: clean });
    assert.equal(second.folder, path.join(targetDir, 'demo-v1.2.4'));
    assert.equal(second.exe, 'bin\\demo.exe');
    assert.deepEqual(fs.readdirSync(targetDir), ['demo-v1.2.4'], 'no queda la version anterior mezclada');
    assert.ok(fs.existsSync(path.join(second.folder, 'bin', 'demo.exe')));
    assert.equal(fs.existsSync(path.join(second.folder, 'old.txt')), false);
    assert.ok(fs.existsSync(path.join(second.folder, 'new.txt')));

    // Si la comprobacion previa al commit falla (partida en curso), el destino queda intacto.
    current = { tag: 'v1.2.5', zip: v3, asset: 'demo-v1.2.5-win64.zip' };
    await assert.rejects(() => installer.installCatalogPort(demo, {
      targetDir, downloadsDir, scanDefender: clean,
      assertCanCommit: () => { throw new Error('partida en curso'); },
    }), /partida en curso/);
    assert.deepEqual(fs.readdirSync(targetDir), ['demo-v1.2.4']);
    assert.ok(fs.existsSync(path.join(second.folder, 'bin', 'demo.exe')));
    assert.deepEqual(fs.readdirSync(downloadsDir), [], 'no quedan ZIP temporales');
    assert.equal(fs.readdirSync(path.join(root, 'ports')).some((n) => n.startsWith('.paddock-')), false, 'no quedan carpetas temporales');
    const inDownload = fs.readdirSync(downloadsDir);
    assert.equal(inDownload.length, 0);
  } finally {
    if (prevApi === undefined) delete process.env.PADDOCK_GITHUB_API;
    else process.env.PADDOCK_GITHUB_API = prevApi;
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('buildLaunchSpec: los overrides de entorno no distinguen mayusculas y omitEnv tambien los quita', () => {
  const root = tempDir();
  const portDir = path.join(root, 'port');
  fs.mkdirSync(portDir, { recursive: true });
  fs.writeFileSync(path.join(portDir, 'eco.exe'), 'x');
  const gameDir = path.join(root, 'GTA', 'game');
  fs.mkdirSync(gameDir, { recursive: true });
  const gameExe = path.join(gameDir, 'game_scarlett_master.exe');
  fs.writeFileSync(gameExe, 'x');
  const port = configModule.normalizePort({
    id: 'eco', name: 'Eco', folder: portDir, exe: 'eco.exe', source: 'custom', consoleMode: 'none',
    env: { LARP_HDR: '1', PaTh: 'C:\\port' },
  });
  const spec = buildLaunchSpec({
    port,
    game: { exe: gameExe, extraArgs: '', env: { larp_hdr: '0', PATH: 'C:\\juego' } },
    settings: { console: 'series-s' },
    ctx: { portsDir: root },
    runId: 'renv',
  });
  assert.equal(spec.ok, true);
  const hdrKeys = Object.keys(spec.env).filter((k) => k.toUpperCase() === 'LARP_HDR');
  assert.equal(hdrKeys.length, 1);
  assert.equal(spec.env[hdrKeys[0]], '0', 'game.env con otro casing sobrescribe a port.env');
  const pathKeys = Object.keys(spec.env).filter((k) => k.toUpperCase() === 'PATH');
  assert.equal(pathKeys.length, 1);
  assert.equal(spec.env[pathKeys[0]], 'C:\\juego');
  const hdrOverrides = spec.envOverrides.filter((e) => e.name.toUpperCase() === 'LARP_HDR');
  assert.equal(hdrOverrides.length, 1);
  assert.equal(hdrOverrides[0].label, 'juego');
  const preview = buildLaunchSpec({
    port,
    game: { exe: gameExe, extraArgs: '', env: { larp_hdr: '0' } },
    settings: { console: 'series-s' },
    ctx: { portsDir: root },
    runId: 'renv2',
    omitEnv: ['larp_hdr'],
  });
  assert.equal(Object.keys(preview.env).some((k) => k.toUpperCase() === 'LARP_HDR'), false);
  assert.equal(preview.envOverrides.some((e) => e.name.toUpperCase() === 'LARP_HDR'), false);
  fs.rmSync(root, { recursive: true, force: true });
});

test('mods: activar con dependencias es atomico, admite .disabled y rechaza claves peligrosas', () => {
  const mods = require('../src/mods');
  const { root, ctx, portDir, port } = modFixtureSetup();
  try {
    const stateFile = path.join(ctx.dataDir, 'mods', 'state', 'vodka.json');
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    const rec = (id, key, rel, enabled, requires = []) => ({
      key, id, source: 'community', name: id, author: '', version: '1', kind: 'mod', homepage: '',
      enabled, requires, files: [{ root: 'exe', rel, sha256: 'x', size: 1, from: 'test' }],
      scan: {}, installedAt: '2026-12-17T00:00:00Z', updatedAt: '2026-12-17T00:00:00Z',
    });
    fs.writeFileSync(stateFile, JSON.stringify({
      schema: 1,
      mods: {
        B: rec('b', 'B', 'plugins/b.asi', false),
        C: rec('c', 'C', 'plugins/c.asi', false),
        A: rec('a', 'A', 'plugins/a.asi', false, ['B', 'C']),
      },
    }));
    touch(path.join(portDir, 'plugins', 'b.asi.off'));
    touch(path.join(portDir, 'plugins', 'c.asi'));
    touch(path.join(portDir, 'plugins', 'c.asi.off'));
    touch(path.join(portDir, 'plugins', 'a.asi.off'));
    const indexData = { index: { schema: 1, builds: mods.DEFAULT_BUILDS, mods: [] } };

    // C tiene a la vez .asi y .asi.off: falla la planificacion y B no se activa a medias.
    assert.throws(() => mods.setModEnabled({ ctx, port, indexData, key: 'A', enabled: true }), /existen a la vez/);
    assert.ok(fs.existsSync(path.join(portDir, 'plugins', 'b.asi.off')));
    assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'b.asi')), false, 'la dependencia B no se activa a medias');
    assert.ok(fs.existsSync(path.join(portDir, 'plugins', 'a.asi.off')));
    let loaded = mods.loadState(ctx, 'vodka');
    assert.equal(loaded.mods.B.enabled, false);
    assert.equal(loaded.mods.A.enabled, false);

    // Variante .disabled: se activa renombrando a su nombre activo.
    fs.rmSync(path.join(portDir, 'plugins', 'c.asi'), { force: true });
    fs.rmSync(path.join(portDir, 'plugins', 'c.asi.off'), { force: true });
    touch(path.join(portDir, 'plugins', 'c.asi.disabled'));
    const on = mods.setModEnabled({ ctx, port, indexData, key: 'A', enabled: true });
    assert.equal(on.ok, true);
    assert.ok(fs.existsSync(path.join(portDir, 'plugins', 'c.asi')));
    assert.equal(fs.existsSync(path.join(portDir, 'plugins', 'c.asi.disabled')), false);
    assert.ok(fs.existsSync(path.join(portDir, 'plugins', 'b.asi')));
    assert.ok(fs.existsSync(path.join(portDir, 'plugins', 'a.asi')));
    loaded = mods.loadState(ctx, 'vodka');
    assert.equal(loaded.mods.C.enabled, true);
    assert.equal(loaded.mods.B.enabled, true);
    assert.equal(loaded.mods.A.enabled, true);

    // Claves peligrosas: no se aceptan ni contaminan Object.prototype.
    assert.throws(() => mods.setModEnabled({ ctx, port, indexData, key: '__proto__', enabled: true }), /Mod no v.lido/);
    assert.throws(() => mods.uninstallMod({ ctx, port, indexData, key: '__proto__' }), /Mod no v.lido/);
    assert.equal(({}).enabled, undefined);
    const raw = '{"schema":1,"mods":{"__proto__":{"key":"__proto__","name":"malo","files":[],"enabled":true},"X":{"key":"X","id":"x","name":"X","enabled":true,"files":[],"requires":[]}}}';
    fs.writeFileSync(stateFile, raw, 'utf8');
    loaded = mods.loadState(ctx, 'vodka');
    assert.equal(Object.prototype.hasOwnProperty.call(loaded.mods, '__proto__'), false);
    assert.equal(({}).enabled, undefined);
    assert.equal(loaded.mods.X.key, 'X');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('saves: XGameSave coherente para larp/vodka-rdna, import normaliza y limpia restos huerfanos', () => {
  const saves = require('../src/saves');
  const root = tempDir();
  const container = 'SARC0000~f3a9b4e1a0576c96';
  const config = '00000000-0000-0000-0000-00007952987a';
  const ctx = { dataDir: path.join(root, 'paddock-data'), portsDir: path.join(root, 'ports'), appData: path.join(root, 'appdata'), localAppData: path.join(root, 'localappdata') };
  try {
    for (const id of ['vodka', 'larp', 'vodka-rdna', 'larp-more-better', 'dilih', 'smoothlarp']) {
      assert.equal(saves.usesXGameSaveLayout({ id, catalogId: id }), true, `${id} usa XGameSave`);
    }
    for (const id of ['leila', 'vesper', 'shadder', 'justcity']) {
      assert.equal(saves.usesXGameSaveLayout({ id, catalogId: id }), false, `${id} no usa XGameSave`);
    }
    const larpDir = path.join(root, 'Larp');
    fs.mkdirSync(larpDir, { recursive: true });
    const src = path.join(root, 'origen');
    touch(path.join(src, container, 'v5', '0'));
    touch(path.join(src, container, 'v5', 'manifest'));
    const larpSaves = path.join(larpDir, 'data', '7952987A', 'saves');
    fs.mkdirSync(larpSaves, { recursive: true });
    touch(path.join(larpSaves + '.paddock-old-viejo', 'resto.txt'));
    touch(path.join(larpSaves + '.paddock-tmp-viejo', 'resto.txt'));
    const cfg = { game: { exe: '' }, ports: [
      { id: 'larp', name: 'larp', catalogId: 'larp', folder: larpDir, env: {} },
      { id: 'leila', name: 'Leila', catalogId: 'leila', folder: path.join(root, 'leila'), env: {} },
    ] };
    fs.mkdirSync(path.join(root, 'leila'), { recursive: true });
    const res = saves.importSaves({ cfg, ctx, portId: 'larp', sourcePath: src });
    assert.equal(res.ok, true);
    const canonical = path.join(larpSaves, '0009000000000001', config, container, 'v5', '0');
    assert.ok(fs.existsSync(canonical), 'import en larp deja el contenedor en la ruta canonica');
    assert.equal(saves.overview({ cfg, ctx }).ports.find((p) => p.portId === 'larp').needsRepair, false);
    assert.equal(fs.existsSync(larpSaves + '.paddock-old-viejo'), false, 'se limpian restos .paddock-old-*');
    assert.equal(fs.existsSync(larpSaves + '.paddock-tmp-viejo'), false, 'se limpian restos .paddock-tmp-*');

    // Un port que no usa XGameSave con el mismo tipo de contenedores no se marca para reparar.
    const leilaSaves = path.join(root, 'leila', 'data', '7952987A', 'saves');
    touch(path.join(leilaSaves, config, container, 'v5', 'manifest'));
    touch(path.join(leilaSaves, config, container, 'v5', '0'));
    const ov = saves.overview({ cfg, ctx });
    assert.equal(ov.ports.find((p) => p.portId === 'leila').needsRepair, false);
    const rep = saves.repairPortSaves({ cfg, ctx, portId: 'leila' });
    assert.equal(rep.nothing, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('saves: clearPortSaves rechaza carpetas personalizadas peligrosas o que no son de partidas', () => {
  const saves = require('../src/saves');
  const root = tempDir();
  const ctx = { dataDir: path.join(root, 'paddock-data'), portsDir: path.join(root, 'ports') };
  try {
    const portDir = path.join(root, 'port');
    fs.mkdirSync(portDir, { recursive: true });
    touch(path.join(portDir, 'keep.txt'));
    const dangerous = { game: { exe: '' }, ports: [{ id: 'x', name: 'X', catalogId: null, folder: portDir, env: {}, saveDir: portDir }] };
    assert.throws(() => saves.clearPortSaves({ cfg: dangerous, ctx, portId: 'x' }), /Por seguridad/);
    assert.ok(fs.existsSync(path.join(portDir, 'keep.txt')));

    const customDir = path.join(root, 'mis-partidas');
    touch(path.join(customDir, 'SARC0000~abc', 'v1', '0'));
    const weird = { game: { exe: '' }, ports: [{ id: 'y', name: 'Y', catalogId: null, folder: portDir, env: {}, saveDir: customDir }] };
    assert.throws(() => saves.clearPortSaves({ cfg: weird, ctx, portId: 'y' }), /Borrar partidas/);
    assert.ok(fs.existsSync(path.join(customDir, 'SARC0000~abc', 'v1', '0')));

    const goodDir = path.join(root, 'custom', '7952987A', 'saves');
    touch(path.join(goodDir, 'SARC0000~abc', 'v1', '0'));
    const good = { game: { exe: '' }, ports: [{ id: 'z', name: 'Z', catalogId: null, folder: portDir, env: {}, saveDir: goodDir }] };
    const cleared = saves.clearPortSaves({ cfg: good, ctx, portId: 'z' });
    assert.equal(cleared.ok, true);
    assert.ok(cleared.backup);
    assert.equal(fs.existsSync(goodDir), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('security: Defender sin confirmacion positiva no se da por limpio', async () => {
  const security = require('../src/security');
  const mods = require('../src/mods');
  const fakeExec = (result) => (file, args, opts, cb) => cb(result.err || null, result.out || '', result.errOut || '');
  const find = () => 'C:\\fake\\MpCmdRun.exe';
  const weird = await security.runDefender('C:\\x', { exec: fakeExec({ out: 'Scan starting...\n(otro texto)' }), find });
  assert.equal(weird.status, 'unavailable');
  assert.match(weird.detail, /sin un resultado reconocible/);
  const empty = await security.runDefender('C:\\x', { exec: fakeExec({}), find });
  assert.equal(empty.status, 'unavailable');
  const timedOut = await security.runDefender('C:\\x', { exec: fakeExec({ err: { killed: true, signal: 'SIGTERM', code: null }, out: 'Found no threats.' }), find });
  assert.equal(timedOut.status, 'unavailable');
  if (typeof mods.runDefender === 'function') {
    const mWeird = await mods.runDefender('C:\\x', { exec: fakeExec({ out: 'texto raro' }), find });
    assert.equal(mWeird.status, 'unavailable');
  }
});

test('config: conserva una copia del config.json corrupto aunque no haya .bak', () => {
  const root = tempDir();
  const previous = process.env.PADDOCK_DATA_DIR;
  process.env.PADDOCK_DATA_DIR = root;
  try {
    const file = configModule.configPath();
    fs.writeFileSync(file, '{ roto sin respaldo', 'utf8');
    try { fs.rmSync(`${file}.bak`, { force: true }); } catch { /* ignorar */ }
    const loaded = configModule.loadConfig();
    assert.equal(loaded.settings.theme, 'dark');
    const corrupt = fs.readdirSync(root).filter((n) => n.startsWith('config.json.corrupt-'));
    assert.equal(corrupt.length, 1, 'se guarda config.json.corrupt-*');
    assert.equal(fs.readFileSync(path.join(root, corrupt[0]), 'utf8'), '{ roto sin respaldo');
  } finally {
    if (previous === undefined) delete process.env.PADDOCK_DATA_DIR;
    else process.env.PADDOCK_DATA_DIR = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('detectPort respeta una carpeta editada por el usuario aunque no contenga el ejecutable', () => {
  const root = tempDir();
  const newFolder = path.join(root, 'nueva-carpeta');
  const oldFolder = path.join(root, 'vieja-instalacion');
  fs.mkdirSync(newFolder, { recursive: true });
  fs.mkdirSync(oldFolder, { recursive: true });
  fs.writeFileSync(path.join(oldFolder, 'demo.exe'), 'x');
  const ctx = { portsDir: path.join(root, 'ports') };
  const port = { id: 'demo', folder: newFolder, exe: 'demo.exe', exeCandidates: ['demo.exe'], folderCandidates: [oldFolder] };
  const res = detect.detectPort(port, ctx);
  assert.equal(res.installed, false);
  assert.equal(port.folder, newFolder, 'no revierte a la carpeta candidata antigua');
  // Si la carpeta configurada ya no existe, si se busca en las candidatas conocidas.
  port.folder = path.join(root, 'desaparecida');
  const moved = detect.detectPort(port, ctx);
  assert.equal(moved.installed, true);
  assert.equal(port.folder, oldFolder);
  fs.rmSync(root, { recursive: true, force: true });
});

test('launcher: quoteForCmd neutraliza la expansion de % en cmd.exe (lotes)', () => {
  const { spawnSync } = require('child_process');
  const launcher = require('../src/launcher');
  const args = ['100%PATH%', 'ruta con %USERNAME% y espacios', 'normal'];
  const script = 'console.log(JSON.stringify(process.argv.slice(1)))';
  const inner = [process.execPath, '-e', script, ...args].map(launcher.quoteForCmd).join(' ');
  const r = spawnSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `"${inner}"`], {
    encoding: 'utf8',
    windowsVerbatimArguments: true,
    env: { ...process.env, PATH: 'SHORT', USERNAME: 'USUARIO' },
  });
  assert.equal(r.status, 0, r.stderr);
  const got = JSON.parse(String(r.stdout || '').trim());
  assert.deepEqual(got, args);
  assert.equal(launcher.quoteForCmd(''), '""');
  assert.equal(launcher.quoteForCmd('a b'), '"a b"');
  assert.equal(launcher.quoteForCmd('100%PATH%'), '100^%PATH^%');
});

test('updates: el registro de instalacion manda sobre un CHANGELOG local desactualizado', () => {
  const updates = require('../src/updates');
  const folder = tempDir();
  fs.writeFileSync(path.join(folder, 'CHANGELOG.md'), '# Changelog\n\n## 1.0.0 - vieja\n', 'utf8');
  const port = { id: 'demo', folder, installedVersion: 'v1.0.1' };
  const entry = { download: { repo: 'acme/demo', asset: 'demo.zip' } };
  const cached = { ok: true, checkedAt: '2026-12-17T00:00:00Z', latestTag: 'v1.0.1', latestVersion: '1.0.1', htmlUrl: '', publishedAt: null };
  const upd = updates.publicUpdate(port, entry, cached, { installed: true });
  assert.equal(upd.currentVersion, '1.0.1');
  assert.equal(upd.updateAvailable, false, 'no vuelve a ofrecer la misma version ya instalada');
});

test('larp-settings: todos los ports LARP comparten puente y respetan la plantilla del runtime', () => {
  const ls = require('../src/larp-settings');
  for (const id of ['vodka', 'vodka-rdna', 'larp', 'larp-more-better', 'larp-amd', 'larp-xmem', 'smoothlarp']) {
    assert.equal(ls.isBridgePort({ id, catalogId: id }), true, `${id} usa el puente de settings.ini/F10`);
  }
  for (const id of ['leila', 'vesper', 'shadder', 'clancy', 'justcity', 'kestrel', 'revive', 'darlinglucia', 'darner', 'mandy']) {
    assert.equal(ls.isBridgePort({ id, catalogId: id }), false, `${id} no usa el puente LARP`);
  }
  const root = tempDir();
  const dataDir = path.join(root, 'data');
  const settingsDir = path.join(dataDir, '7952987A');
  fs.mkdirSync(settingsDir, { recursive: true });
  const iniPath = path.join(settingsDir, 'settings.ini');
  fs.writeFileSync(iniPath, '[picture]\nframe_rate = default\nupscaler = default\nupscaler_mode = default\nupscaler_sharpening = default\nframe_generation = default\nframe_generator = default\nreflex = default\ntexture_detail = default\nfirst_person = default\n', 'utf8');
  const portDir = path.join(root, 'lmb');
  const binDir = path.join(portDir, 'bin');
  fs.mkdirSync(binDir, { recursive: true });
  touch(path.join(binDir, 'larp.exe'));
  const template = [
    '[picture]',
    '; Frame rate.',
    '; Values: default, 30, 40, 60, 120, 240, unlimited. Takes effect at once.',
    'frame_rate = default',
    '; Upscaler.',
    '; Values: default, off, dlss, fsr, dittosr, xess, dlss-rr. Takes effect at once.',
    'upscaler = default',
    '; Upscaler mode.',
    '; Values: default, native, ultra quality, quality, balanced, performance, ultra performance. Takes effect at once.',
    'upscaler_mode = default',
    '; Sharpening.',
    '; Values: default, off, 0.1, 0.2, 0.4, 0.6, 1. Takes effect at once.',
    'upscaler_sharpening = default',
    '; Frame generation.',
    '; Values: default, off, 2x, 3x, 4x, 5x, 6x. Takes effect at once.',
    'frame_generation = default',
    '; Frame generator.',
    '; Values: default, dlss, fsr, mvfg, ditto, skodar. Skodar needs a restart.',
    'frame_generator = default',
    '; Reflex.',
    '; Values: default, off, on, boost. Takes effect at once.',
    'reflex = default',
    '; Texture detail.',
    '; Values: default, full, 1 level down, 2 levels down. Takes effect at once.',
    'texture_detail = default',
    '; First person.',
    '; Values: default, off, on. Takes effect at once.',
    'first_person = default',
  ].join('\n');
  fs.writeFileSync(path.join(binDir, 'settings-template.ini'), template, 'utf8');
  const port = {
    id: 'larp-more-better', catalogId: 'larp-more-better', name: 'Larp More Better',
    folder: portDir, exe: 'bin\\larp.exe',
    env: {
      LARP_DATA_DIR: dataDir, LARP_FRAME_RATE: '120', LARP_UPSCALER: 'dlss', LARP_UPSCALER_SCALE: '0.77',
      LARP_SHARPENING: '0.6', LARP_FRAME_GENERATION: '2x', LARP_FRAME_GENERATOR: 'dlss', LARP_REFLEX: 'on',
      LARP_DISPLAY_MODE: 'borderless', LARP_RR: 'on', LARP_VIGNETTE: '0',
    },
    larpSynced: {},
  };
  const defs = ls.effectiveBridge(port);
  assert.ok(defs.LARP_FRAME_RATE && defs.LARP_UPSCALER && defs.LARP_UPSCALER_SCALE && defs.LARP_FRAME_GENERATION);
  assert.equal(defs.LARP_DISPLAY_MODE, undefined, 'display_mode no existe en settings.ini v0.6.3: sigue por entorno');
  assert.equal(defs.LARP_RR, undefined, 'ray_reconstruction no existe en settings.ini v0.6.3: sigue por entorno');
  assert.equal(defs.LARP_VIGNETTE, undefined, 'vignette no existe en settings.ini v0.6.3: sigue por entorno');
  assert.equal(ls.findPairByEnv(defs.LARP_FRAME_RATE, '120')[1], '120', '120 fps si cabe en la plantilla');
  assert.equal(ls.findPairByEnv(defs.LARP_FRAME_RATE, '20'), null);
  assert.equal(ls.findPairByEnv(defs.LARP_FRAME_GENERATION, '4x')[1], '4x');
  assert.equal(ls.findPairByEnv(defs.LARP_FRAME_GENERATOR, 'fsr')[1], 'fsr');
  assert.equal(ls.findPairByEnv(ls.BRIDGE.LARP_FRAME_RATE, '120'), null, 'VODKA u ports sin plantilla conservan la tabla base');

  const gameDir = path.join(root, 'game');
  fs.mkdirSync(gameDir, { recursive: true });
  touch(path.join(gameDir, 'game_scarlett_master.exe'));
  const game = { exe: path.join(gameDir, 'game_scarlett_master.exe'), extraArgs: '', env: {} };
  const ctx = { portsDir: root };
  const settings = { console: 'series-x' };
  const spec1 = buildLaunchSpec({ port, game, settings, ctx });
  const plan1 = ls.planLaunch({ port, spec: spec1 });
  assert.equal(plan1.applies, true);
  assert.equal(plan1.settingsPath, iniPath);
  for (const k of ['LARP_FRAME_RATE', 'LARP_UPSCALER', 'LARP_UPSCALER_SCALE', 'LARP_SHARPENING', 'LARP_FRAME_GENERATION', 'LARP_FRAME_GENERATOR', 'LARP_REFLEX']) {
    assert.ok(plan1.dropEnv.includes(k), `dropEnv incluye ${k}`);
  }
  for (const k of ['LARP_DISPLAY_MODE', 'LARP_RR', 'LARP_VIGNETTE', 'LARP_DATA_DIR']) {
    assert.ok(!plan1.dropEnv.includes(k), `${k} sigue por entorno`);
  }
  assert.equal(plan1.iniChanges.frame_rate, '120');
  assert.equal(plan1.iniChanges.upscaler_sharpening, '0.6');
  assert.equal(plan1.iniChanges.upscaler, 'dlss');
  const applied1 = ls.applyPlan({ port, plan: plan1 });
  assert.equal(applied1.ok, true);
  let ini = fs.readFileSync(iniPath, 'utf8');
  assert.equal(ls.readIniValue(ini, 'upscaler'), 'dlss');
  assert.equal(ls.readIniValue(ini, 'frame_rate'), '120');
  const spec2 = buildLaunchSpec({ port, game, settings, ctx, omitEnv: plan1.dropEnv });
  assert.equal(spec2.env.LARP_FRAME_RATE, undefined, 'las opciones puenteadas ya no van por entorno');
  assert.equal(spec2.env.LARP_DISPLAY_MODE, 'borderless', 'las no soportadas por settings.ini siguen por entorno');

  // F10 cambia el upscaler y desactiva FG: se refleja en Paddock (off -> Automático/Desactivada).
  ini = ini.replace('upscaler = dlss', 'upscaler = fsr').replace('frame_generation = 2x', 'frame_generation = off');
  fs.writeFileSync(iniPath, ini, 'utf8');
  const plan2 = ls.planLaunch({ port, spec: spec2 });
  assert.equal(plan2.envUpdates.LARP_UPSCALER, 'fsr');
  assert.equal(plan2.envUpdates.LARP_FRAME_GENERATION, null);
  ls.applyPlan({ port, plan: plan2 });
  assert.equal(port.env.LARP_UPSCALER, 'fsr');
  assert.equal(Object.prototype.hasOwnProperty.call(port.env, 'LARP_FRAME_GENERATION'), false);

  // Una opción que Paddock tenía en Automático se adopta al recoger cambios de F10.
  fs.writeFileSync(iniPath, fs.readFileSync(iniPath, 'utf8').replace('first_person = default', 'first_person = on'), 'utf8');
  const pulled = ls.pullFromIni({ port, dataDir });
  assert.equal(pulled.changedConfig, true);
  assert.equal(port.env.LARP_FIRST_PERSON, '1', 'first_person=on se guarda como 1 en Paddock');
  fs.rmSync(root, { recursive: true, force: true });
});

test('uninstall: desinstala solo carpetas gestionadas, guarda copia de partidas y rechaza carpetas externas', () => {
  const uninstall = require('../src/uninstall');
  const mods = require('../src/mods');
  const root = tempDir();
  const portsDir = path.join(root, 'ports');
  const portId = 'demo';
  const base = path.join(portsDir, portId);
  const versionDir = path.join(base, 'demo-v1.0');
  fs.mkdirSync(path.join(versionDir, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(versionDir, 'bin', 'demo.exe'), fakePe());
  const savesCtx = { dataDir: path.join(root, 'data'), appData: path.join(root, 'appdata'), localAppData: path.join(root, 'localappdata') };
  const savesDir = path.join(versionDir, 'data', '7952987A', 'saves');
  touch(path.join(savesDir, '0009000000000001', '00000000-0000-0000-0000-00007952987a', 'SARC0000~f3a9b4e1a0576c96', 'v1', '0'));
  const port = { id: portId, catalogId: 'demo', name: 'Demo', folder: versionDir, env: {} };
  const cfg = {
    game: { exe: '' },
    ports: [port, { id: 'other', catalogId: 'other', name: 'Other', folder: path.join(portsDir, 'other'), env: {} }],
  };
  fs.mkdirSync(path.join(portsDir, 'other'), { recursive: true });
  fs.writeFileSync(path.join(portsDir, 'other', 'keep.txt'), 'x');
  const res = uninstall.uninstallPortFiles({ cfg, portId, portsDir, savesCtx });
  assert.equal(res.ok, true);
  assert.equal(res.folder, base, 'borra la carpeta base ports/<id>');
  assert.equal(fs.existsSync(base), false);
  assert.ok(res.backup && res.backup.id.startsWith('auto-'), 'guarda copia automática de las partidas');
  assert.equal(res.backup.note, 'Antes de desinstalar el port');
  assert.ok(fs.existsSync(res.backup.path));
  assert.ok(fs.existsSync(path.join(portsDir, 'other', 'keep.txt')), 'no toca otros ports');

  // Carpeta externa: se rechaza sin tocar nada.
  const external = path.join(root, 'external-port');
  fs.mkdirSync(external, { recursive: true });
  fs.writeFileSync(path.join(external, 'keep.txt'), 'x');
  const extCfg = { game: { exe: '' }, ports: [{ id: 'ext', catalogId: 'ext', name: 'Externo', folder: external, env: {} }] };
  assert.throws(() => uninstall.uninstallPortFiles({ cfg: extCfg, portId: 'ext', portsDir, savesCtx }), /carpeta externa/);
  assert.ok(fs.existsSync(path.join(external, 'keep.txt')));

  // La carpeta del port no existe.
  assert.throws(() => uninstall.uninstallPortFiles({
    cfg: { ports: [{ id: 'missing', name: 'Missing', folder: path.join(portsDir, 'missing'), env: {} }] },
    portId: 'missing', portsDir, savesCtx,
  }), /no está instalado/);

  // Limpieza del estado de mods del port desinstalado.
  const modsCtx = { dataDir: path.join(root, 'data') };
  const stateFile = path.join(modsCtx.dataDir, 'mods', 'state', 'portx.json');
  touch(stateFile);
  assert.equal(mods.forgetPort({ ctx: modsCtx, portId: 'portx' }), true);
  assert.equal(fs.existsSync(stateFile), false);
  assert.equal(mods.forgetPort({ ctx: modsCtx, portId: 'portx' }), false);
  fs.rmSync(root, { recursive: true, force: true });
});

test('config: los campos de instalación y de ports importados sobreviven a guardar y recargar', () => {
  const root = tempDir();
  const prev = process.env.PADDOCK_DATA_DIR;
  process.env.PADDOCK_DATA_DIR = path.join(root, 'data');
  try {
    const cfg = configModule.normalizeConfig({
      ports: [
        { id: 'vodka', name: 'VODKA', installedVersion: 'v0.7.6', installedFrom: { asset: 'vodka.zip', sha256: 'a'.repeat(64), at: '2026-12-17T00:00:00Z' }, env: { LARP_HDR: '1' } },
        { id: 'mio', name: 'Mío', source: 'imported', exe: 'mio.exe', build: { gitUrl: 'https://github.com/a/b', commands: ['cargo build'] }, folderCandidates: ['{portsDir}/mio'] },
      ],
      hiddenBuiltins: CATALOG.map((c) => c.id).filter((id) => id !== 'vodka'),
    });
    configModule.saveConfig(cfg);
    // El config guardado no duplica los datos derivados del catálogo.
    const raw = fs.readFileSync(configModule.configPath(), 'utf8');
    const saved = JSON.parse(raw);
    const savedVodka = saved.ports.find((p) => p.id === 'vodka');
    assert.ok(savedVodka && !('options' in savedVodka), 'sin options de catálogo en config.json');
    assert.ok(savedVodka && !('win' in savedVodka), 'sin perfil win en config.json');
    assert.ok(savedVodka && !('envSuggestions' in savedVodka), 'sin sugerencias de catálogo en config.json');
    assert.ok(raw.length < 40000, `config compacto (${raw.length} bytes)`);
    const loaded = configModule.loadConfig();
    const vodka = loaded.ports.find((p) => p.id === 'vodka');
    assert.equal(vodka.installedVersion, 'v0.7.6');
    assert.deepEqual(vodka.installedFrom, { asset: 'vodka.zip', sha256: 'a'.repeat(64), at: '2026-12-17T00:00:00Z' });
    assert.ok(Array.isArray(vodka.options) && vodka.options.length >= 60, 'las opciones vuelven del catálogo');
    assert.ok(vodka.win && typeof vodka.win.baseFps === 'number', 'el perfil win vuelve del catálogo');
    const mio = loaded.ports.find((p) => p.id === 'mio');
    assert.deepEqual(mio.build, { gitUrl: 'https://github.com/a/b', commands: ['cargo build'] });
    assert.deepEqual(mio.folderCandidates, ['{portsDir}/mio']);
  } finally {
    if (prev === undefined) delete process.env.PADDOCK_DATA_DIR; else process.env.PADDOCK_DATA_DIR = prev;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('saves: un port personalizado con id parecido a VODKA no usa el árbol XGameSave', () => {
  const saves = require('../src/saves');
  assert.equal(saves.usesXGameSaveLayout({ id: 'vodka', catalogId: 'vodka' }), true);
  assert.equal(saves.usesXGameSaveLayout({ id: 'larp-more-better', catalogId: 'larp-more-better' }), true);
  assert.equal(saves.usesXGameSaveLayout({ id: 'vodka-test', source: 'custom', catalogId: null }), false);
  assert.equal(saves.usesXGameSaveLayout({ id: 'larp-mio', source: 'custom', catalogId: null }), false);
});

test('advisor: un port genérico no recibe compatibilidad 100 y la memoria sin datos es neutra', () => {
  const advisor = require('../src/advisor');
  const hw = { detected: true, gpu: { name: 'NVIDIA GeForce RTX 4070', vendor: 'nvidia', vramGb: 12, perfFactor: 1.15, rayTracing: true, dlssFg: true, mfg: false, fsrFg: true, xessFg: false }, cpu: { threads: 16 }, display: { width: 2560, height: 1440 } };
  const custom = { id: 'mio', name: 'Mío', installed: false, win: null };
  const ranked = advisor.rankPorts([custom], hw);
  const compat = ranked.ranking[0].factors.find((f) => f.key === 'compatibilidad');
  assert.ok(compat.score < 100, `compatibilidad genérica ${compat.score}`);
  assert.notEqual(compat.value, 'Compatible');
  // JustCity (PortWatch Lab sin medición de memoria: tracks.memory = 0) usa neutro 80 en eficiencia.
  const justcity = { id: 'justcity', name: 'JustCity', catalogId: 'justcity', installed: false };
  const mem = advisor.rankPorts([justcity], hw).ranking[0].factors.find((f) => f.key === 'memoria');
  assert.equal(mem.neutral, true);
  assert.match(mem.detail, /Eficiencia sin datos/);
  assert.ok(!/alta|alto/i.test((advisor.rankPorts([justcity], hw).ranking[0].cautions || []).join(' ')), 'sin cautela falsa de memoria alta');
});

test('installer: parseNotesSha256 elige el hash del asset nombrado y validatePortZip normaliza ./', () => {
  const h = (ch) => ch.repeat(64);
  const notes = `- VODKA-windows.zip SHA-256: \`${h('a')}\`\n- VODKA-linux.zip SHA-256: \`${h('b')}\`\n`;
  assert.equal(installer.parseNotesSha256(notes, 'VODKA-linux.zip'), h('b'));
  assert.equal(installer.parseNotesSha256(notes, 'VODKA-windows.zip'), h('a'));
  const security = require('../src/security');
  const files = security.validatePortZip([{ path: './app.exe', size: 100, compressed: 50, dir: false }]);
  assert.deepEqual(files.map((f) => f.path), ['app.exe']);
  assert.throws(() => security.validatePortZip([{ path: 'app.exe', size: 100, compressed: 0, dir: false }]), /bomba ZIP/);
});

test('uninstall: una carpeta dentro de ports que no es la del propio port no se borra', () => {
  const uninstall = require('../src/uninstall');
  const root = tempDir();
  const portsDir = path.join(root, 'ports');
  const vodkaDir = path.join(portsDir, 'vodka');
  const customDir = path.join(portsDir, 'otra-cosa');
  fs.mkdirSync(vodkaDir, { recursive: true });
  fs.mkdirSync(customDir, { recursive: true });
  const cfg = { ports: [{ id: 'vodka', folder: vodkaDir }, { id: 'mio', source: 'custom', folder: vodkaDir }] };
  const info = uninstall.uninstallTargetFor(cfg.ports[1], portsDir, cfg);
  assert.equal(info.managed, false, 'un port custom apuntando a la carpeta de otro port no es gestionado');
  // Si nadie más comparte la carpeta, el VODKA normal sí es gestionado.
  const own = uninstall.uninstallTargetFor({ id: 'vodka', folder: vodkaDir }, portsDir, { ports: [{ id: 'vodka', folder: vodkaDir }] });
  assert.equal(own.managed, true);
  assert.equal(own.target, vodkaDir);
  fs.rmSync(root, { recursive: true, force: true });
});

test('updates: markInstalled limpia las notas viejas si el release nuevo no trae y no marca versiones no numéricas', () => {
  const updates = require('../src/updates');
  const cache = updates.defaultCache();
  updates.markInstalled(cache, 'demo', 'v1.0.0', { tag: 'v1.0.0', notes: '## 1.0.0\n- Viejo\n' });
  assert.match(cache.entries.demo.notes, /Viejo/);
  updates.markInstalled(cache, 'demo', 'v1.1.0', { tag: 'v1.1.0', notes: '', name: 'Release 1.1' });
  assert.equal(cache.entries.demo.notes, '', 'no arrastra las notas de la versión anterior');
  assert.equal(cache.entries.demo.latestName, 'Release 1.1');
  assert.equal(cache.entries.demo.updateAvailable, false);
  const upd = updates.publicUpdate({ id: 'demo', folder: tempDir(), installedVersion: 'nightly' }, { download: { repo: 'a/b', asset: 'x.zip', kind: 'github-zip' } }, { ok: true, latestTag: 'v9.9.9', latestVersion: '9.9.9' }, { installed: true });
  assert.equal(upd.updateAvailable, false, 'un tag sin número no genera actualización fantasma');
});

test('saves: overviewAsync da el mismo resultado que overview sin bloquear el proceso', async () => {
  const saves = require('../src/saves');
  const root = tempDir();
  try {
    const container = 'SARC0000~f3a9b4e1a0576c96';
    const config = '00000000-0000-0000-0000-00007952987a';
    const dataDir = path.join(root, 'larp-data');
    const larpSaves = path.join(dataDir, '7952987A', 'saves');
    touch(path.join(larpSaves, '0009000000000001', config, container, 'v3', 'manifest'));
    touch(path.join(larpSaves, '0009000000000001', config, container, 'v3', '0'));
    const portFolder = path.join(root, 'port');
    touch(path.join(portFolder, 'bin', 'larp.exe'));
    const cfg = {
      game: { exe: '' },
      ports: [{ id: 'larp', name: 'larp', catalogId: 'larp', source: 'builtin', folder: portFolder, exe: 'bin/larp.exe', env: { LARP_DATA_DIR: dataDir } }],
    };
    const ctx = { dataDir: path.join(root, 'paddock-data'), portsDir: path.join(root, 'ports'), appData: path.join(root, 'appdata'), localAppData: path.join(root, 'localappdata') };
    const sync = saves.overview({ cfg, ctx });
    const asyncRes = await saves.overviewAsync({ cfg, ctx });
    assert.deepEqual(asyncRes, sync);
    assert.equal(asyncRes.ports[0].files, 2);
    assert.equal(asyncRes.ports[0].slots, 1);
    assert.equal(asyncRes.ports[0].needsRepair, false);
    const located = await saves.locateSavesRootAsync(larpSaves);
    assert.ok(located && located.slots === 1 && located.files === 2);
    assert.equal((await saves.inspectSavesAsync(path.join(root, 'no-existe'))).exists, false);
    assert.deepEqual(await saves.listBackupsAsync(ctx, 'larp'), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('translate: los párrafos muy largos se trocean por debajo del límite del traductor', async () => {
  const translate = require('../src/translate');
  const sentence = 'Performance improvements in the city with `FPS_MAX=60` and better stability. ';
  const longPara = sentence.repeat(40).trim();
  assert.ok(longPara.length > 3000);
  const calls = [];
  const fake = async ({ text }) => {
    calls.push(text);
    return text
      .replace(/Performance improvements/g, 'Mejoras de rendimiento')
      .replace(/\bthe\b/g, 'el').replace(/\bwith\b/g, 'con').replace(/\band\b/g, 'y')
      .replace(/\bbetter\b/g, 'mejor').replace(/\bstability\b/g, 'estabilidad')
      .replace(/\bin\b/g, 'en').replace(/\bcity\b/g, 'ciudad');
  };
  const res = await translate.translateMarkdown(longPara, { request: fake, from: 'en', to: 'es' });
  assert.equal(res.translated, true);
  assert.ok(calls.length >= 3, `varias peticiones (${calls.length})`);
  assert.ok(calls.every((c) => c.length <= 1300), 'ninguna petición supera el límite del traductor');
  assert.ok(!/Performance improvements/.test(res.notes), 'todo el párrafo queda traducido');
  assert.ok(res.notes.includes('`FPS_MAX=60`'), 'el código se conserva');
  assert.equal((res.notes.match(/Mejoras de rendimiento/g) || []).length, 40, 'las 40 frases traducidas');
  // segmentRunText nunca pierde caracteres y respeta el tamaño máximo.
  for (const sample of [longPara, '  uno dos   tres  ', 'a'.repeat(250), 'x y'.repeat(500)]) {
    const segs = translate.segmentRunText(sample, 60);
    assert.equal(segs.map((s) => `${s.before}${s.text}${s.after}`).join(''), sample);
    assert.ok(segs.every((s) => s.text.length <= 60));
  }
});

test('config: inglés por defecto y español disponible en settings.language', () => {
  const prev = process.env.PADDOCK_DATA_DIR;
  const root = tempDir();
  try {
    process.env.PADDOCK_DATA_DIR = root;
    const fresh = configModule.loadConfig();
    assert.equal(fresh.settings.language, 'en');
    fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ settings: { language: 'es' } }), 'utf8');
    assert.equal(configModule.loadConfig().settings.language, 'es');
    fs.writeFileSync(path.join(root, 'config.json'), JSON.stringify({ settings: { language: 'fr' } }), 'utf8');
    assert.equal(configModule.loadConfig().settings.language, 'en');
  } finally {
    if (prev === undefined) delete process.env.PADDOCK_DATA_DIR; else process.env.PADDOCK_DATA_DIR = prev;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('i18n: diccionario y plantillas de la interfaz en inglés', () => {
  const vm = require('vm');
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'renderer', 'i18n-data.js'), 'utf8'), sandbox);
  const EN = sandbox.window.PADDOCK_I18N_EN || {};
  const TPL = (sandbox.window.PADDOCK_I18N_TPL || []).map((r) => [new RegExp(r[0]), r[1]]);
  assert.ok(Object.keys(EN).length > 2000, `diccionario amplio (${Object.keys(EN).length})`);
  assert.ok(TPL.length > 200, `plantillas dinámicas (${TPL.length})`);
  const tr = (text) => {
    const norm = String(text).replace(/\s+/g, ' ').trim();
    if (Object.prototype.hasOwnProperty.call(EN, norm)) return EN[norm];
    for (const [re, out] of TPL) {
      const m = re.exec(norm);
      if (!m) continue;
      let i = 0;
      // Los valores capturados son datos (nombres, rutas…): solo se localizan
      // sus números, nunca se traducen por coincidir con el diccionario.
      return out.replace(/\{\}/g, () => (m[++i] == null ? '' : m[i]).replace(/(\d),(\d)/g, '$1.$2'));
    }
    return null;
  };
  for (const [es, en] of [
    ['Inicio', 'Home'], ['Mis ports', 'My ports'], ['Catálogo', 'Catalog'], ['Ajustes', 'Settings'],
    ['Idioma', 'Language'], ['Interfaz en español', 'Spanish interface'], ['Jugar', 'Play'],
    ['Desinstalar', 'Uninstall'], ['Guardar cambios', 'Save changes'], ['Partidas', 'Saves'],
    ['Jugabilidad', 'Gameplay'], ['Herramientas', 'Tools'], ['Cooperativo', 'Co-op'], ['Personajes', 'Characters'],
    ['Eliminar copia', 'Delete backup'], ['Copia de seguridad', 'Backup'],
    ['Juego y consola', 'Game & console'], ['Apariencia e idioma', 'Appearance & language'],
    ['Se borra', 'Deleted'], ['Se conserva', 'Kept'],
    ['Informe de diagnóstico', 'Diagnostic report'], ['Repositorio en GitHub', 'GitHub repository'],
    ['Por port', 'By port'], ['Crear copia', 'Create backup'], ['Ver copias', 'View backups'],
    ['Resumen', 'Overview'], ['Cómo se calcula', "How it's calculated"],
  ]) {
    assert.equal(EN[es], en, `${es} → ${en}`);
  }
  assert.equal(tr('2 de 22 ports'), '2 of 22 ports');
  assert.equal(tr('¿Actualizar VODKA?'), 'Update VODKA?');
  assert.equal(tr('3 archivos · 10 KB · instalado fuera de Paddock'), '3 files · 10 KB · installed outside Paddock');
  assert.equal(tr('12 sesiones · última: Dec 17, 03:12 PM'), '12 sessions · last: Dec 17, 03:12 PM');
  assert.equal(tr('2 ranuras · 13 archivos · 1.3 MB · Dec 17, 03:12 PM'), '2 slots · 13 files · 1.3 MB · Dec 17, 03:12 PM');
  assert.equal(tr('Estabilidad: 0,3 fallos por hora.'), 'Stability: 0.3 crashes per hour.');
  assert.ok(TPL.some(([re]) => re.test('64 ajustes · 8 modificados')), 'plantilla de ajustes modificados');
  // Los nombres/datos capturados por plantillas no se traducen.
  assert.equal(tr('Configuración de Copia'), 'Copia settings');
  assert.equal(tr('Usar Copia al pulsar Jugar'), 'Use Copia when pressing Play');
  assert.equal(tr('Copia no está instalado'), 'Copia is not installed');
  assert.equal(tr('Copia no está instalado: no se puede usar hasta que lo instales o ubiques su carpeta.'), 'Copia is not installed: you cannot use it until you install it or locate its folder.');
  assert.equal(tr('Fallo de prueba runSafe'), null);
  // Cadenas dinámicas y errores del backend traducidos.
  assert.equal(tr('Comprobado: Dec 17, 03:12 PM'), 'Checked: Dec 17, 03:12 PM');
  assert.equal(tr('No se pudo comprobar en GitHub: HTTP 500'), 'Could not check GitHub: HTTP 500');
  assert.equal(tr('Actualizar a v9.9.9'), 'Update to v9.9.9');
  assert.equal(tr('Detectado v1.2.3 (desactivado)'), 'Detected v1.2.3 (disabled)');
  assert.equal(tr('Instalado v1.2.3'), 'Installed v1.2.3');
  assert.equal(tr('Juego detectado en C:\\Games\\GTA VI'), 'Game detected in C:\\Games\\GTA VI');
  assert.equal(tr('Informe guardado en C:\\Users\\me\\diagnostico.md'), 'Report saved to C:\\Users\\me\\diagnostico.md');
  assert.equal(tr('Configuración exportada en C:\\Users\\me\\config.json'), 'Configuration exported to C:\\Users\\me\\config.json');
  assert.equal(tr('No se pudo crear el port: datos no válidos.'), 'Could not create the port: invalid data.');
  assert.equal(tr('La respuesta de GitHub supera el tamaño máximo permitido.'), 'The GitHub response exceeds the maximum allowed size.');
  assert.equal(tr('HTTP 500 al consultar portwatch-vi.xyz.'), 'HTTP 500 while querying portwatch-vi.xyz.');
  assert.equal(tr('Instantánea del Dec 17, 2026; los datos en vivo están en'), 'Snapshot from Dec 17, 2026; live data is at');
});

test('config: validateEnv aplica la misma regla estricta que el resto de la app', () => {
  const raw = JSON.parse('{"OK_VAR":"1","BAD-NAME":"x","FOO BAR":"y","__proto__":"z","":"valor"}');
  const res = configModule.validateEnv(raw);
  assert.deepEqual(res.env, { OK_VAR: '1' });
  assert.ok(res.errors.some((e) => e.code === 'missing-name'));
  assert.ok(res.errors.some((e) => e.code === 'invalid-name' && e.key === 'BAD-NAME'));
  assert.ok(res.errors.some((e) => e.code === 'invalid-name' && e.key === 'FOO BAR'));
  assert.ok(res.errors.some((e) => e.code === 'invalid-name' && e.key === '__proto__'));
  const raw2 = JSON.parse('{"OK_VAR":1,"BAD-NAME":"x","FOO BAR":"y","__proto__":"z"}');
  assert.deepEqual(configModule.normalizeEnv(raw2), { OK_VAR: '1' });
});

test('config: ids de port no seguros y claves peligrosas se descartan', () => {
  const cfg = configModule.normalizeConfig({
    ports: [
      { id: '../../evil', name: 'Evil', source: 'custom' },
      { id: '__proto__', name: 'Proto' },
      { id: 'constructor', name: 'Ctor' },
      { id: 'seguro-1', name: 'Seguro', source: 'custom' },
    ],
    playtime: { '__proto__': { seconds: 5, sessions: 1 }, vodka: { seconds: 12, sessions: 2 } },
  });
  assert.ok(!cfg.ports.some((p) => p.id === '../../evil' || p.id === '__proto__' || p.id === 'constructor'));
  assert.ok(cfg.ports.some((p) => p.id === 'seguro-1'));
  assert.equal(cfg.playtime.vodka.seconds, 12);
  assert.equal(Object.getPrototypeOf(cfg.playtime), Object.prototype);
  assert.equal(configModule.uniquePortId({ ports: [] }, 'Constructor'), 'constructor-2');
});

test('saves: no confunde la raiz elegida con la carpeta de partidas y rechaza saveDir sobre un archivo', () => {
  const saves = require('../src/saves');
  const root = tempDir('saves-root-');
  const nested = path.join(root, 'game', 'data', 'saves');
  touch(path.join(nested, 'g', 'SARC0000~a', 'v1', '0'));
  const found = saves.locateSavesRoot(root);
  assert.ok(found);
  assert.equal(found.savesRoot, nested);
  const file = path.join(root, 'archivo.txt');
  fs.writeFileSync(file, 'no tocar');
  const cfg = { game: { folder: '', exe: '' }, ports: [{ id: 'p1', name: 'P1', source: 'custom', folder: root, exe: 'x', saveDir: file }] };
  assert.throws(
    () => saves.importSaves({ cfg, ctx: { dataDir: path.join(root, 'data-paddock'), portsDir: root, localAppData: root }, portId: 'p1', sourcePath: nested }),
    /archivo existente/,
  );
  assert.equal(fs.readFileSync(file, 'utf8'), 'no tocar');
});

test('keybinds: cambiar la carpeta del port permite guardar controles sin chocar con el digest anterior', () => {
  const kb = require('../src/keybinds');
  const root = tempDir('kb-move-');
  const oldDir = path.join(root, 'viejo');
  const newDir = path.join(root, 'nuevo');
  touch(path.join(oldDir, 'vodka.exe'));
  touch(path.join(newDir, 'vodka.exe'));
  const game = { exe: path.join(root, 'game', 'game_scarlett_master.exe') };
  const ctx = { portsDir: root };
  const portOld = { id: 'vodka', catalogId: 'vodka', name: 'VODKA', folder: oldDir, exe: 'vodka.exe', env: {} };
  const first = kb.infoForPort({ port: portOld, game, ctx });
  kb.writeForPort({ port: portOld, game, ctx, payload: { expectedDigest: null, expectedPath: first.path, keys: { A: ['P'] } } });
  const oldMeta = kb.infoForPort({ port: portOld, game, ctx });
  const portNew = { ...portOld, folder: newDir };
  const moved = kb.writeForPort({
    port: portNew, game, ctx,
    payload: { expectedDigest: oldMeta.digest, expectedPath: oldMeta.path, keys: { A: ['Q'] } },
  });
  assert.equal(moved.ok, true);
  assert.equal(moved.path, path.join(newDir, 'bindings.ini'));
  assert.ok(fs.readFileSync(moved.path, 'utf8').includes('A = Q'));
  const newMeta = kb.infoForPort({ port: portNew, game, ctx });
  fs.writeFileSync(newMeta.path, fs.readFileSync(newMeta.path, 'utf8').replace('A = Q', 'A = R'));
  assert.throws(() => kb.writeForPort({
    port: portNew, game, ctx,
    payload: { expectedDigest: newMeta.digest, expectedPath: newMeta.path, keys: { A: ['Z'] } },
  }), /ha cambiado fuera de Paddock/);
});

test('updates: el estado optimista no lee el CHANGELOG y la cache ignora claves peligrosas', () => {
  const updates = require('../src/updates');
  const dir = tempDir('upd-skip-');
  const folder = path.join(dir, 'port');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'CHANGELOG.md'), '## 1.2.3\n');
  const port = { id: 'p', folder, installedVersion: '' };
  assert.equal(updates.detectVersion(port).version, '1.2.3');
  assert.equal(updates.detectVersion(port, { local: false }).version, null);
  assert.equal(updates.publicUpdate(port, null, null, { installed: true, skipDisk: true }).currentVersion, null);
  fs.writeFileSync(path.join(dir, 'updates-cache.json'), JSON.stringify({ entries: { '__proto__': { latestVersion: '9.9.9' }, p: { latestVersion: '1.0.0' } } }));
  const cache = updates.loadCache(dir);
  assert.deepEqual(Object.keys(cache.entries), ['p']);
  assert.equal(({}).latestVersion, undefined);
});

test('mods: las traducciones de la biblioteca se piden en lote, se cachean y caen al original', async () => {
  const mods = require('../src/mods');
  const dir = tempDir('mods-translate-');
  const ctx = { dataDir: dir };
  let calls = 0;
  const request = async ({ text, to }) => {
    calls += 1;
    assert.equal(to, 'es');
    return text
      .replace('Hello', 'Hola')
      .replace('world', 'mundo')
      .replace('World', 'Mundo')
      .replace('peace', 'paz');
  };
  try {
    const out = await mods.translateTexts({
      ctx,
      texts: { a: 'Hello world', b: 'World peace', c: 'Texto en español para probar' },
      request,
    });
    assert.equal(calls, 1, 'los dos textos en inglés comparten una sola petición');
    assert.equal(out.a, 'Hola mundo');
    assert.equal(out.b, 'Mundo paz');
    assert.equal(out.c, 'Texto en español para probar');
    const cacheFile = path.join(dir, 'mods-cache', 'translations.json');
    assert.ok(fs.existsSync(cacheFile), 'se guarda la caché de traducciones');
    // La segunda vez sale de la caché sin llamar al traductor.
    const cached = await mods.translateTexts({
      ctx,
      texts: { a: 'Hello world', b: 'World peace' },
      request: async () => { throw new Error('no debería llamarse'); },
    });
    assert.equal(cached.a, 'Hola mundo');
    assert.equal(cached.b, 'Mundo paz');
    // Si el traductor falla, se devuelven los originales sin romper la biblioteca.
    const fallback = await mods.translateTexts({
      ctx,
      texts: { d: 'New untranslated summary' },
      request: async () => { throw new Error('sin red'); },
    });
    assert.equal(fallback.d, 'New untranslated summary');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('util: writeTextAtomic escribe texto/Buffer y reintenta si el rename está bloqueado', () => {
  const root = tempDir('atomic-');
  const file = path.join(root, 'sub', 'datos.txt');
  const realRename = fs.renameSync;
  let failures = 1;
  fs.renameSync = (...args) => {
    if (failures > 0) {
      failures -= 1;
      const err = new Error('busy');
      err.code = 'EBUSY';
      throw err;
    }
    return realRename(...args);
  };
  try {
    writeTextAtomic(file, 'hola', { encoding: 'utf8' });
    assert.equal(fs.readFileSync(file, 'utf8'), 'hola');
    writeTextAtomic(file, Buffer.from([1, 2, 3]));
    assert.deepEqual(fs.readFileSync(file), Buffer.from([1, 2, 3]));
    assert.equal(failures, 0);
    assert.deepEqual(fs.readdirSync(path.dirname(file)).filter((name) => name.endsWith('.tmp')), []);
  } finally {
    fs.renameSync = realRename;
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('util: readBodyLimited corta respuestas que superan el máximo', async () => {
  const { Readable } = require('stream');
  const ok = Readable.from([Buffer.from('abc'), Buffer.from('def')]);
  assert.equal((await readBodyLimited(ok, 10)).toString('utf8'), 'abcdef');
  const big = Readable.from([Buffer.alloc(6), Buffer.alloc(6)]);
  await assert.rejects(() => readBodyLimited(big, 10, { label: 'La respuesta de prueba' }), /supera el tamaño máximo/);
  const declared = Readable.from([Buffer.from('x')]);
  declared.headers = { 'content-length': '999' };
  await assert.rejects(() => readBodyLimited(declared, 10), /supera el tamaño máximo/);
});

test('installer: fetchJson rechaza respuestas con Content-Length desmesurado', async () => {
  const http = require('http');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': String(64 * 1024 * 1024) });
    res.write('[');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    await assert.rejects(
      () => installer.fetchJson(`http://127.0.0.1:${port}/grande`),
      /supera el tamaño máximo/,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
