'use strict';

/**
 * Prueba de extremo a extremo con la app real (Electron + CDP).
 * Usa una carpeta de datos temporal para no tocar el perfil del usuario.
 *
 * Uso: node scripts/e2e.js [--with-install]
 */

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFileSync } = require('child_process');

const APP_DIR = path.join(__dirname, '..');
const OUT = path.join(APP_DIR, '.shots');
const PORT = 9800 + Math.floor(Math.random() * 300);
const ELECTRON = path.join(APP_DIR, 'node_modules', 'electron', 'dist', 'electron.exe');
const WITH_INSTALL = process.argv.includes('--with-install');
const NODE_EXE = process.execPath;

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT FALLÓ: ${msg}`);
  console.log(`  ok · ${msg}`);
}

async function getTarget() {
  for (let i = 0; i < 100; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && /index\.html/.test(t.url));
      if (page) return page;
    } catch { /* esperando */ }
    await sleep(250);
  }
  throw new Error('No se encontró la página de Electron');
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    const events = [];
    ws.addEventListener('open', () => resolve({
      send(method, params = {}) {
        const id = nextId++;
        return new Promise((res, rej) => {
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id, method, params }));
        });
      },
      events,
      close() { ws.close(); },
    }));
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      } else if (msg.method) {
        events.push(msg);
      }
    });
    ws.addEventListener('error', reject);
  });
}

/**
 * Servidor local que imita la API de GitHub para probar las actualizaciones sin
 * depender de la red: publica un VODKA v9.9.9 falso con notas Markdown, un zip
 * de verdad (con vodka.exe y CHANGELOG.md) y su SHA256SUMS.txt.
 */
async function createMockUpdates() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-mock-'));
  const src = path.join(root, 'zip-src');
  fs.mkdirSync(src, { recursive: true });
  // Cabecera PE mínima: el filtro de seguridad de Paddock valida que los .exe sean binarios Windows.
  const mockPe = Buffer.alloc(256);
  mockPe[0] = 0x4d; mockPe[1] = 0x5a; mockPe.writeUInt32LE(0x40, 0x3c);
  mockPe[0x40] = 0x50; mockPe[0x41] = 0x45;
  fs.writeFileSync(path.join(src, 'vodka.exe'), mockPe);
  fs.writeFileSync(path.join(src, 'CHANGELOG.md'), '# Changelog\n\n## 9.9.9 - Mock release\n\n- Mejoras de prueba\n', 'utf8');
  // El ZIP real de VODKA trae scripts/get-runtimes.ps1; aquí uno simulado que deja constancia de que se ejecutó.
  fs.mkdirSync(path.join(src, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(src, 'scripts', 'get-runtimes.ps1'), [
    'param([string]$Destination, [string[]]$Components)',
    'Write-Host "Downloading Mock Runtime 1.0..."',
    'Set-Content -LiteralPath (Join-Path $Destination "mock-runtime.txt") -Value ($Components -join ",") -Encoding UTF8',
    'Write-Host "Verified runtime files are in $Destination."',
    'exit 0',
  ].join('\r\n'), 'utf8');
  const zipPath = path.join(root, 'vodka-win64.zip');
  execFileSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command',
    `Compress-Archive -Path '${src}\\*' -DestinationPath '${zipPath}' -Force`,
  ], { windowsHide: true });
  const zipBuf = fs.readFileSync(zipPath);
  const sums = `${crypto.createHash('sha256').update(zipBuf).digest('hex')}  vodka-win64.zip\n`;
  const state = { release: null, log: [], translateCalls: 0 };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    state.log.push({ path: url.pathname, inm: req.headers['if-none-match'] || '' });
    // Traductor simulado: conserva los marcadores ([[R#]], [[C0]]…) y traduce el texto de prueba.
    if (url.pathname === '/translate') {
      state.translateCalls += 1;
      const q = url.searchParams.get('q') || '';
      const translated = q
        .replace(/Performance improvements/g, 'Mejoras de rendimiento')
        .replace(/Stutter fixes/g, 'Correcciones de tirones')
        .replace(/Restart the port/g, 'Reinicia el port')
        .replace(/in the city/g, 'en la ciudad')
        .replace(/\bNotes\b/g, 'Notas')
        .replace(/\bUse\b/g, 'Usa');
      // Pequeño retardo para poder observar el estado «Traduciendo…» en la prueba.
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([translated]));
      }, 450);
      return;
    }
    if (url.pathname === '/repos/skuza-oss/vodka/releases/latest' && state.release) {
      if (req.headers['if-none-match'] === state.release.etag) {
        res.writeHead(304, { ETag: state.release.etag });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json', ETag: state.release.etag });
      res.end(JSON.stringify(state.release));
      return;
    }
    if (url.pathname === '/download/vodka-win64.zip') {
      // Pequeño retardo para poder comprobar que la barra de progreso global
      // sigue visible al cambiar de apartado mientras se descarga.
      setTimeout(() => {
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': zipBuf.length });
        res.end(zipBuf);
      }, 450);
      return;
    }
    if (url.pathname === '/download/SHA256SUMS.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end(sums);
      return;
    }
    if (/^\/repos\/[^/]+\/[^/]+\/releases\/latest$/.test(url.pathname)) {
      res.writeHead(451, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Repository access blocked' }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not Found' }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  state.release = {
    tag_name: 'v9.9.9',
    name: 'VODKA v9.9.9 (prueba)',
    html_url: 'https://github.com/skuza-oss/vodka/releases/tag/v9.9.9',
    published_at: '2026-12-17T12:00:00Z',
    body: '## VODKA v9.9.9\n\n- **Performance improvements** in the city.\n- **Stutter fixes**.\n\n### Notes\n\n1. Restart the port.\n2. Use `DLSS Quality`.\n\n[More info](https://example.com/vodka)\n',
    etag: 'W/"mock-vodka-1"',
    assets: [
      { name: 'vodka-win64.zip', size: zipBuf.length, browser_download_url: `${base}/download/vodka-win64.zip`, digest: '' },
      { name: 'SHA256SUMS.txt', size: Buffer.byteLength(sums), browser_download_url: `${base}/download/SHA256SUMS.txt`, digest: '' },
    ],
  };
  return { server, port, state, root };
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const mock = await createMockUpdates();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-e2e-'));
  const ecoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-eco-'));
  const largoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-largo-'));
  const env = { ...process.env, PADDOCK_DATA_DIR: dataDir, PADDOCK_GITHUB_API: `http://127.0.0.1:${mock.port}`, PADDOCK_TRANSLATE_ENDPOINT: `http://127.0.0.1:${mock.port}/translate`, PADDOCK_NO_RUNTIME_SEED: '1', PADDOCK_NO_PORTWATCH_FETCH: '1' };
  delete env.PADDOCK_NO_UPDATE_CHECK;
  // Perfil de Chromium/Electron propio: no choca con la app real abierta (single instance lock).
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-e2e-ud-'));
  // La suite funcional comprueba la interfaz en español; el inglés por defecto
  // y el cambio de idioma se cubren en scripts/i18n-e2e.js.
  fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify({ settings: { language: 'es' } }), 'utf8');
  const child = spawn(ELECTRON, ['.', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`], { cwd: APP_DIR, env, stdio: 'ignore' });
  let cdp;
  let portCount = 0;
  try {
    const target = await getTarget();
    cdp = await connect(target.webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    const errors = [];
    const consumeEvents = () => {
      for (const msg of cdp.events.splice(0)) {
        if (msg.method === 'Runtime.exceptionThrown') errors.push(`EXCEPTION: ${msg.params.exceptionDetails.text} ${(msg.params.exceptionDetails.exception || {}).description || ''}`);
        if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(`CONSOLE.error: ${msg.params.args.map((a) => a.value || a.description || '').join(' ')}`);
      }
    };
    const evaluate = async (expression) => {
      consumeEvents();
      const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (res.exceptionDetails) throw new Error(`evaluate falló: ${res.exceptionDetails.text} ${(res.exceptionDetails.exception || {}).description || ''}`);
      return res.result.value;
    };
    const waitFor = async (expression, label, timeout = 15000) => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (await evaluate(expression)) return;
        await sleep(200);
      }
      throw new Error(`timeout esperando: ${label}`);
    };
    const shot = async (name) => {
      await sleep(350);
      const res = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(OUT, `${name}.png`), Buffer.from(res.data, 'base64'));
      console.log(`  captura: ${name}.png`);
    };

    await waitFor('Boolean(window.paddock && typeof S !== "undefined" && S && document.querySelector(".hero"))', 'carga inicial');
    await sleep(600);
    // La comprobación automática de versiones se lanza al iniciar; esperamos a
    // que termine para que el resto de la prueba sea determinista.
    await waitFor('Boolean(S.updates && S.updates.checkedAt && S.updates.checking === false && portById("vodka").update && portById("vodka").update.checked)', 'comprobación automática de actualizaciones al iniciar', 12000);

    console.log('1) Estado inicial y detección');
    let st = JSON.parse(await evaluate('JSON.stringify({game: S.game, vodka: portById("vodka"), active: S.activePortId, count: S.ports.length, ids: S.ports.map(p=>p.id), console: S.settings.console, integrations: S.integrations})'));
    assert(st.game.exists === true && /game_scarlett_master\.exe$/i.test(st.game.exe), `juego detectado en ${st.game.folder}`);
    assert(st.vodka.installed === true && /vodka\.exe$/i.test(st.vodka.exe), `VODKA detectado en ${st.vodka.folder}`);
    assert(st.active === 'vodka', 'VODKA es el port activo al arrancar');
    portCount = st.count;
    assert(!st.ids.includes('nvidia'), 'no se importan entradas de runners.json sin ejecutable');
    const launcherCfg = path.join(process.env.APPDATA || '', 'app.skuza.vodka', 'launcher-config.json');
    const initialConsole = st.console;
    if (fs.existsSync(launcherCfg)) {
      assert(st.vodka.env.LARP_DATA_DIR && /app\.skuza\.vodka/i.test(st.vodka.env.LARP_DATA_DIR), `VODKA hereda LARP_DATA_DIR del lanzador: ${st.vodka.env.LARP_DATA_DIR}`);
      assert(st.vodka.env.LARP_CACHE_DIR && /app\.skuza\.vodka/i.test(st.vodka.env.LARP_CACHE_DIR), `VODKA hereda LARP_CACHE_DIR del lanzador: ${st.vodka.env.LARP_CACHE_DIR}`);
      assert(initialConsole === 'series-x' || initialConsole === 'series-s', `perfil inicial heredado: ${initialConsole}`);
    }

    console.log('1b) Los ports no instalados no se pueden usar y ofrecen instalarse o ubicarse');
    const uiChecks = JSON.parse(await evaluate(`JSON.stringify({
      missingOnHome: Boolean(document.querySelector('.port-card[data-port-id="leila"]')),
      installedCardIsArticle: (document.querySelector('.port-card[data-port-id="vodka"]') || { tagName: '' }).tagName === 'ARTICLE',
      installedCardRootRole: (document.querySelector('.port-card[data-port-id="vodka"]') || { getAttribute: () => null }).getAttribute('role'),
      nestedInteractive: Boolean(document.querySelector('.port-card[data-port-id="vodka"] [role="button"]')),
      homeInstalledCards: document.querySelectorAll('.port-card[data-port-id]').length,
    })`));
    assert(uiChecks.missingOnHome === false, 'Inicio solo muestra ports instalados (sin duplicar el catálogo)');
    assert(uiChecks.installedCardIsArticle && uiChecks.installedCardRootRole === null && !uiChecks.nestedInteractive, 'la tarjeta de VODKA ya no es un botón con botones anidados');
    const setActiveLeila = await evaluate('api("ports:setActive", { id: "leila" }).then(() => "ok").catch(e => e.message)');
    assert(/no está instalado/.test(setActiveLeila), `el backend rechaza activar un port no instalado: ${setActiveLeila}`);
    const portsButtons = JSON.parse(await evaluate(`(() => {
      go('ports');
      const tab = document.querySelector('[data-action="ports-tab"][data-tab="pending"]');
      if (tab) tab.click();
      return JSON.stringify({
        compactRows: document.querySelectorAll('.port-row.compact').length,
        leilaInstallBtn: Boolean(document.querySelector('.port-row [data-action="install-port"][data-id="leila"]')),
        larpLocateBtn: Boolean(document.querySelector('.port-row [data-action="edit-port"][data-id="larp"]')),
        xclBuildBtn: Boolean(document.querySelector('.port-row [data-action="show-build"][data-id="xcl"]')),
        hasUsar: Boolean(document.querySelector('.port-row.compact [data-action="select-port"]')),
        hasJugar: Boolean(document.querySelector('.port-row.compact [data-action="play"]')),
      });
    })()`));
    assert(portsButtons.compactRows > 10, `la pestaña «Sin instalar» lista los ports pendientes (${portsButtons.compactRows})`);
    assert(portsButtons.leilaInstallBtn === true, 'Leila ofrece «Instalar» en Mis ports → Sin instalar');
    assert(portsButtons.larpLocateBtn === true, 'larp ofrece «Ubicar carpeta» en Mis ports → Sin instalar');
    assert(portsButtons.xclBuildBtn === true, 'XCL ofrece «Cómo instalarlo» en Mis ports → Sin instalar');
    assert(portsButtons.hasUsar === false && portsButtons.hasJugar === false, 'un port no instalado no muestra «Usar» ni «Jugar»');
    const catChecks = JSON.parse(await evaluate(`(() => {
      go('catalog');
      const row = (id) => document.querySelector('.catalog-card[data-catalog-id="' + id + '"]');
      return JSON.stringify({
        rows: document.querySelectorAll('.catalog-card').length,
        leilaInstall: Boolean(row('leila') && row('leila').querySelector('[data-action="install-port"]')),
        larpConfig: Boolean(row('larp') && row('larp').querySelector('[data-action="edit-port"]')),
        xclBuild: Boolean(row('xcl') && row('xcl').querySelector('[data-action="show-build"]')),
        hasDetail: Boolean(row('justcity') && row('justcity').querySelector('[data-action="catalog-detail"]')),
        descClamped: Boolean(row('justcity') && row('justcity').querySelector('.cat-row-desc')),
      });
    })()`));
    assert(catChecks.rows === 22, `el catálogo lista los 22 ports (${catChecks.rows})`);
    assert(catChecks.leilaInstall && catChecks.larpConfig && catChecks.xclBuild, 'el catálogo ofrece instalar, ubicar o compilar según el port');
    assert(catChecks.hasDetail, 'cada fila del catálogo tiene botón «Ficha»');
    // Búsqueda instantánea, filtros y ficha ampliada del catálogo
    await evaluate(`(() => { const el = document.getElementById('catalog-search'); el.value = 'clancy'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(150);
    const searchRes = JSON.parse(await evaluate(`JSON.stringify({ rows: [...document.querySelectorAll('.catalog-card')].map((c) => c.dataset.catalogId), count: (document.getElementById('catalog-count') || {}).textContent || '' })`));
    assert(searchRes.rows.length === 1 && searchRes.rows[0] === 'clancy', `la búsqueda del catálogo filtra al instante (${searchRes.rows.join(',')})`);
    assert(/1 de 22/.test(searchRes.count), `el contador del catálogo refleja la búsqueda: ${searchRes.count}`);
    await evaluate(`(() => { const el = document.getElementById('catalog-search'); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await evaluate(`document.querySelector('[data-action="catalog-filter"][data-filter="installed"]').click()`);
    await sleep(250);
    const installedRes = JSON.parse(await evaluate(`JSON.stringify([...document.querySelectorAll('.catalog-card')].map((c) => c.dataset.catalogId))`));
    assert(installedRes.length === 1 && installedRes[0] === 'vodka', `el filtro «Instalados» del catálogo deja solo los instalados (${installedRes.join(',')})`);
    await evaluate(`document.querySelector('[data-action="catalog-filter"][data-filter="all"]').click()`);
    await sleep(250);
    await evaluate(`document.querySelector('.catalog-card[data-catalog-id="justcity"] [data-action="catalog-detail"]').click()`);
    await waitFor('Boolean(document.querySelector(".modal.cat-detail-modal"))', 'ficha ampliada de JustCity');
    const detailCheck = JSON.parse(await evaluate(`JSON.stringify({ title: ((document.querySelector('.cat-detail-modal h3') || {}).textContent || '').trim(), text: (document.querySelector('.cat-detail-modal') || {}).textContent || '', close: Boolean(document.querySelector('.cat-detail-modal [data-modal-action="close"]')) })`));
    const detailText = String(detailCheck.text || '');
    assert(/JustCity/.test(detailCheck.title) && /Seguridad de la descarga/.test(detailText) && /Configuración/.test(detailText) && detailCheck.close, 'la ficha del catálogo muestra descripción, seguridad de la descarga y configuración');
    await evaluate(`document.querySelector('.cat-detail-modal [data-modal-action="close"]').click()`);
    await sleep(200);
    await evaluate('go("home")');
    await sleep(300);

    console.log('1c) Controles propios de la ventana (sin marco nativo)');
    const winBtns = await evaluate('[...document.querySelectorAll(".window-controls [data-win]")].map((b) => b.dataset.win).join(",")');
    assert(winBtns === 'minimize,maximize,close', `botones de ventana propios presentes: ${winBtns}`);
    const maxRes = await evaluate('api("window:toggle-maximize")');
    assert(maxRes && maxRes.ok && maxRes.maximized === true, 'el botón maximizar maximiza la ventana');
    await waitFor('document.getElementById("win-max").title === "Restaurar"', 'el icono cambia a Restaurar al maximizar');
    const restRes = await evaluate('api("window:toggle-maximize")');
    assert(restRes && restRes.maximized === false, 'pulsar otra vez restaura la ventana');
    await waitFor('document.getElementById("win-max").title === "Maximizar"', 'el icono vuelve a Maximizar');

    console.log('2) Vista previa del comando de VODKA');
    await waitFor('document.getElementById("pv-cmd") && document.getElementById("pv-cmd").textContent.includes("vodka.exe")', 'preview VODKA');
    const pv = await evaluate('document.getElementById("pv-cmd").textContent');
    assert(pv.includes('run') && pv.includes('--execute') && pv.includes(`--console ${initialConsole}`) && pv.includes('game_scarlett_master.exe'), `preview correcta: ${pv}`);
    const pvEnv = await evaluate('document.getElementById("pv-env").textContent');
    if (fs.existsSync(launcherCfg)) assert(pvEnv.includes('LARP_DATA_DIR=') && pvEnv.includes('LARP_CACHE_DIR='), 'las rutas de datos/caché de VODKA se ven en la vista previa');

    console.log('3) Cambiar perfil de consola al otro perfil y volver');
    const otherConsole = initialConsole === 'series-s' ? 'series-x' : 'series-s';
    await evaluate(`document.querySelector('[data-action="set-console"][data-console="${otherConsole}"]').click()`);
    await waitFor(`S.settings.console === "${otherConsole}"`, `consola ${otherConsole}`);
    await waitFor(`document.getElementById("pv-cmd") && document.getElementById("pv-cmd").textContent.includes("--console ${otherConsole}")`, `preview ${otherConsole}`);
    assert(true, `la vista previa usa --console ${otherConsole}`);
    await evaluate(`document.querySelector('[data-action="set-console"][data-console="${initialConsole}"]').click()`);
    await waitFor(`S.settings.console === "${initialConsole}"`, `vuelta a ${initialConsole}`);

    console.log('4) Añadir un port personalizado desde el editor');
    await evaluate('go("ports"); openPortEditor(null)');
    await waitFor('Boolean(document.getElementById("ed-name"))', 'editor abierto');
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
      set('ed-name', 'Eco Test');
      set('ed-tagline', 'Port de prueba');
      set('ed-desc', 'Port creado por la prueba automática.');
      document.querySelector('[data-ed-action="tab"][data-tab="launch"]').click();
    })()`);
    await waitFor('Boolean(document.getElementById("ed-folder"))', 'pestaña Lanzamiento del editor');
    await evaluate(`(() => {
      const set = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); };
      set('ed-folder', ${JSON.stringify(ecoDir)});
      set('ed-exe', ${JSON.stringify(NODE_EXE)});
      set('ed-args', '-e "console.log(\\'hola desde eco\\'); setTimeout(() => {}, 700)"');
      document.querySelector('[data-ed-action="console-mode"][data-mode="none"]').click();
      document.getElementById('ed-save').click();
    })()`);
    await waitFor('S.ports.some(p => p.id === "eco-test")', 'port eco-test creado');
    st = JSON.parse(await evaluate('JSON.stringify(portById("eco-test"))'));
    assert(st && st.installed === true && st.source === 'custom', 'Eco Test se guardó y se detectó como instalado');
    assert(st.consoleMode === 'none', 'modo de consola «No usar» guardado');

    console.log('5) Lanzar Eco Test y esperar a que termine');
    await evaluate('go("home")');
    await waitFor('Boolean(document.querySelector(".port-card[data-id=\\"eco-test\\"]"))', 'tarjeta en inicio');
    await evaluate('playPort("eco-test")');
    await waitFor('Boolean(S.activeRun && S.activeRun.portId === "eco-test")', 'sesión iniciada', 8000);
    await shot('20-home-running');
    await waitFor('S.activeRun === null', 'sesión terminada', 10000);
    st = JSON.parse(await evaluate('JSON.stringify(S.history[0])'));
    assert(st.portId === 'eco-test' && st.status === 'finished' && st.exitCode === 0, `historial: ${st.status} (código ${st.exitCode})`);
    const log1 = await evaluate('api("logs:get", { portId: "eco-test" }).then(r => r.text)');
    assert(log1.includes('hola desde eco') && log1.includes('Sesión finalizada'), 'el registro contiene la salida del port y el cierre de sesión');

    console.log('6) Lanzar un port largo y detenerlo desde el botón Detener');
    await evaluate(`api('ports:save', { name: 'Largo Test', folder: ${JSON.stringify(largoDir)}, exe: ${JSON.stringify(NODE_EXE)}, args: '-e "console.log(\\'largo en marcha\\'); setInterval(() => {}, 1000)"', consoleMode: 'none' })`);
    await evaluate('go("home")');
    await sleep(300);
    await evaluate('playPort("largo-test")');
    await waitFor('Boolean(S.activeRun && S.activeRun.portId === "largo-test")', 'sesión larga iniciada', 8000);
    await sleep(900);
    await evaluate('document.querySelector(\'[data-action="stop-run"]\').click()');
    await waitFor('Boolean(document.querySelector(\'[data-modal-action="confirm"]\'))', 'confirmación de parada');
    await shot('21-confirm-stop');
    await evaluate('document.querySelector(\'[data-modal-action="confirm"]\').click()');
    await waitFor('S.activeRun === null', 'sesión larga detenida', 10000);
    st = JSON.parse(await evaluate('JSON.stringify(S.history[0])'));
    assert(st.portId === 'largo-test' && st.status === 'stopped', `historial: ${st.status}`);

    console.log('7) Historial y registro en vivo');
    await evaluate('go("history")');
    await waitFor('document.getElementById("log-view") && document.getElementById("log-view").textContent.includes("largo en marcha")', 'log visible en historial', 8000);
    await sleep(500);
    await shot('22-history');
    const sessions = await evaluate('document.querySelectorAll(".session-row").length');
    assert(sessions >= 2, `${sessions} sesiones listadas en el historial`);
    const histUi = JSON.parse(await evaluate(`JSON.stringify({
      stats: document.querySelectorAll('.hist-stat').length,
      filters: [...document.querySelectorAll('.hist-filter')].map((b) => b.dataset.filter),
      active: (document.querySelector('.hist-filter.active') || {}).dataset.filter || '',
      logCard: Boolean(document.querySelector('.hist-log-card .log-view')),
      meta: Boolean(document.querySelector('.hist-log-meta')),
    })`));
    assert(histUi.stats === 4 && JSON.stringify(histUi.filters) === JSON.stringify(['all', 'finished', 'stopped', 'running', 'error']) && histUi.active === 'all' && histUi.logCard && histUi.meta, 'Historial muestra 4 métricas, 5 filtros y el panel de registro con su sesión');
    await evaluate('document.querySelector(\'[data-action="history-filter"][data-filter="stopped"]\').click()');
    await sleep(250);
    const histStoppedUi = JSON.parse(await evaluate(`JSON.stringify({
      filter: UI.history.filter,
      active: (document.querySelector('.hist-filter.active') || {}).dataset.filter || '',
      rows: [...document.querySelectorAll('.session-row')].map((r) => r.textContent),
      total: S.history.length,
    })`));
    assert(histStoppedUi.filter === 'stopped' && histStoppedUi.active === 'stopped' && histStoppedUi.rows.length === 1 && histStoppedUi.rows.length < histStoppedUi.total && /Largo Test/.test(histStoppedUi.rows[0]), `el filtro «Detenidas» deja solo la sesión detenida (${histStoppedUi.rows.length} de ${histStoppedUi.total})`);
    await evaluate('document.querySelector(\'[data-action="history-filter"][data-filter="finished"]\').click()');
    await sleep(250);
    const histFinishedUi = JSON.parse(await evaluate(`JSON.stringify({ rows: [...document.querySelectorAll('.session-row')].map((r) => r.textContent), filter: UI.history.filter })`));
    assert(histFinishedUi.filter === 'finished' && histFinishedUi.rows.length === 1 && /Eco Test/.test(histFinishedUi.rows[0]), 'el filtro «Terminadas» deja solo la sesión terminada');
    await evaluate('document.querySelector(\'[data-action="history-filter"][data-filter="all"]\').click()');
    await sleep(200);

    console.log('8) Editar Eco Test desde el editor (cambiar argumentos y variable de entorno)');
    await evaluate('go("ports"); openPortEditor("eco-test")');
    await waitFor('Boolean(document.getElementById("ed-name"))', 'editor eco abierto');
    const edNavUi = JSON.parse(await evaluate(`JSON.stringify({
      nav: [...document.querySelectorAll('.editor-modal .ed-nav-item')].map((b) => b.dataset.tab),
      active: (document.querySelector('.editor-modal .ed-nav-item.active') || {}).dataset.tab || '',
      paneTitle: (document.getElementById('ed-pane-title') || {}).textContent || '',
      shell: Boolean(document.querySelector('.editor-modal .ed-shell .ed-content #ed-body')),
    })`));
    assert(JSON.stringify(edNavUi.nav) === JSON.stringify(['general', 'launch', 'options', 'env', 'advanced']) && edNavUi.active === 'general' && /General/.test(edNavUi.paneTitle) && edNavUi.shell, 'el editor de ports tiene 5 secciones laterales y abre en General');
    await evaluate('document.querySelector(\'[data-ed-action="tab"][data-tab="env"]\').click()');
    await waitFor('Boolean(document.getElementById("ed-env-rows"))', 'pestaña de variables de Eco');
    const envPane = JSON.parse(await evaluate(`JSON.stringify({ active: (document.querySelector('.editor-modal .ed-nav-item.active') || {}).dataset.tab || '', title: (document.getElementById('ed-pane-title') || {}).textContent || '' })`));
    assert(envPane.active === 'env' && /Variables de entorno/.test(envPane.title), 'la navegación lateral del editor cambia a Variables de entorno');
    await evaluate(`(() => {
      document.querySelector('[data-ed-action="add-env"]').click();
      const rows = [...document.querySelectorAll('#ed-env-rows .env-row')];
      const row = rows[rows.length - 1];
      const nameEl = row.querySelector('[data-env-name]');
      nameEl.value = 'MI_VAR';
      nameEl.dispatchEvent(new Event('change', { bubbles: true }));
      const row2 = document.querySelector('#ed-env-rows .env-row[data-env-key="MI_VAR"]');
      const valEl = row2.querySelector('[data-env-value]');
      valEl.value = 'hola mundo';
      valEl.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('ed-save').click();
    })()`);
    await waitFor('portById("eco-test").env.MI_VAR === "hola mundo"', 'variable de entorno guardada');
    const pv2 = await evaluate('api("launch:preview", { portId: "eco-test" })');
    assert(pv2 && pv2.envOverrides.some((e) => e.name === 'MI_VAR' && e.value === 'hola mundo'), 'la variable aparece en la vista previa');

    console.log('9) Preset de ReVIctory y consola por entorno de XCL');
    await evaluate('openPortEditor("revictory")');
    await waitFor('Boolean(document.getElementById("ed-name"))', 'editor de ReVIctory');
    await evaluate('document.querySelector(\'[data-ed-action="tab"][data-tab="options"]\').click()');
    await waitFor('Boolean(document.querySelector(\'[data-ed-action="apply-preset"]\'))', 'presets de revictory');
    const docCount = await evaluate('document.querySelectorAll("#ed-body .preset-doc").length');
    assert(docCount === 5, `los presets de ReVIctory explican sus 5 variables (${docCount})`);
    await evaluate('document.querySelector(\'[data-ed-action="apply-preset"][data-index="0"]\').click()');
    await waitFor('Object.keys(UI.editor.env).length === 3 && UI.editor.env.VICTORY_LOCAL_GPU_INPUTS === "1"', '3 variables del preset AMD');
    const presetArgs = await evaluate('UI.editor.form.presetArgs');
    assert(presetArgs === '--rt', 'el preset AMD añade --rt');
    await waitFor('document.getElementById("ed-pv-cmd").textContent.includes("--rt")', 'la vista previa del editor incluye --rt', 6000);
    await evaluate('closeModal()');

    console.log('9b) Editor de VODKA: opciones propias, sincronización con variables y vista previa');
    await evaluate('openPortEditor("vodka")');
    await waitFor('Boolean(document.getElementById("ed-name"))', 'editor de VODKA');
    await evaluate('document.querySelector(\'[data-ed-action="tab"][data-tab="options"]\').click()');
    await waitFor('Boolean(document.querySelector(\'[data-opt-row="LARP_ULTRAWIDE"]\'))', 'opciones de VODKA');
    const optInfo = JSON.parse(await evaluate(`JSON.stringify({
      rows: document.querySelectorAll('#ed-body .opt-row').length,
      groups: document.querySelectorAll('#ed-body .opt-group').length,
      rate: (document.querySelector('[data-opt-select="LARP_FRAME_RATE"]') || {}).value,
      presetDocs: document.querySelectorAll('#ed-body .preset-doc').length,
    })`));
    assert(optInfo.rows >= 60 && optInfo.groups >= 10, `${optInfo.rows} opciones de VODKA repartidas en ${optInfo.groups} grupos`);
    assert(optInfo.rate === '' || /^\d+$/.test(optInfo.rate), `el límite de FPS muestra el valor actual del port (${optInfo.rate || 'por defecto'})`);
    await evaluate('document.querySelector(\'[data-ed-action="opt-toggle"][data-key="LARP_ULTRAWIDE"]\').click()');
    await waitFor('UI.editor.env.LARP_ULTRAWIDE === "1"', 'interruptor de modo ultrapanorámico escribe LARP_ULTRAWIDE=1');
    await evaluate(`(() => { const s = document.querySelector('[data-opt-select="LARP_FRAME_RATE"]'); s.value = '60'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await waitFor('UI.editor.env.LARP_FRAME_RATE === "60"', 'el selector de FPS escribe LARP_FRAME_RATE=60');
    await waitFor('document.getElementById("ed-pv-cmd").textContent.includes("vodka.exe")', 'la vista previa sigue mostrando la orden de VODKA');
    await evaluate('document.querySelector(\'[data-ed-action="tab"][data-tab="env"]\').click()');
    await waitFor('Boolean(document.querySelector(\'#ed-env-rows .env-row[data-env-key="LARP_FRAME_RATE"]\'))', 'las opciones se reflejan en Variables de entorno');
    await evaluate(`(() => { const el = document.querySelector('#ed-env-rows .env-row[data-env-key="LARP_FRAME_RATE"] [data-env-value]'); el.value = '75'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await waitFor('UI.editor.env.LARP_FRAME_RATE === "75"', 'editar la variable a mano actualiza el estado');
    await evaluate('document.querySelector(\'[data-ed-action="tab"][data-tab="options"]\').click()');
    await waitFor('Boolean(document.querySelector(\'[data-opt-select="LARP_FRAME_RATE"]\'))', 'vuelta a opciones');
    const customSel = JSON.parse(await evaluate('JSON.stringify({ value: document.querySelector(\'[data-opt-select="LARP_FRAME_RATE"]\').value, text: document.querySelector(\'[data-opt-select="LARP_FRAME_RATE"]\').selectedOptions[0].textContent })'));
    assert(customSel.value === '75' && /75/.test(customSel.text), `el cambio hecho en «Variables de entorno» se refleja en el selector de opciones: ${customSel.text}`);
    await evaluate('document.querySelector(\'[data-ed-action="opt-reset"][data-key="LARP_FRAME_RATE"]\').click()');
    await waitFor('UI.editor.env.LARP_FRAME_RATE === undefined', 'el botón de restablecer quita la variable');
    await evaluate('document.getElementById("ed-save").click()');
    await waitFor('portById("vodka").env.LARP_ULTRAWIDE === "1" && portById("vodka").env.LARP_FRAME_RATE === undefined', 'las opciones se guardan en el port');
    const pvVodka = await evaluate('api("launch:preview", { portId: "vodka" })');
    assert(pvVodka.envOverrides.some((e) => e.name === 'LARP_ULTRAWIDE' && e.value === '1'), 'LARP_ULTRAWIDE=1 aparece en la vista previa de lanzamiento de VODKA');
    await evaluate(`(async () => { await openPortEditor("vodka"); document.querySelector('[data-ed-action="tab"][data-tab="options"]').click(); })()`);
    await waitFor('Boolean(document.querySelector(\'[data-ed-action="opt-toggle"][data-key="LARP_ULTRAWIDE"]\'))', 'opciones de VODKA otra vez');
    await evaluate('document.querySelector(\'[data-ed-action="opt-toggle"][data-key="LARP_ULTRAWIDE"]\').click()');
    await waitFor('UI.editor.env.LARP_ULTRAWIDE === "0"', 'desactivar el interruptor escribe 0');
    await evaluate('document.querySelector(\'[data-ed-action="opt-reset"][data-key="LARP_ULTRAWIDE"]\').click()');
    await waitFor('UI.editor.env.LARP_ULTRAWIDE === undefined', 'restablecer quita LARP_ULTRAWIDE');
    await evaluate('closeModal()');

    console.log('9c) Preset de CGBJ con explicaciones, validación de variables y directorio de trabajo');
    await evaluate(`(async () => { await openPortEditor("cgbj"); document.querySelector('[data-ed-action="tab"][data-tab="options"]').click(); })()`);
    await waitFor('Boolean(document.querySelector(\'[data-ed-action="apply-preset"]\'))', 'preset de CGBJ');
    const cgbjDocs = await evaluate('document.querySelectorAll("#ed-body .preset-doc").length');
    assert(cgbjDocs === 27, `el preset de CGBJ explica sus 27 variables (${cgbjDocs})`);
    await evaluate('document.querySelector(\'[data-ed-action="apply-preset"]\').click()');
    await waitFor('Object.keys(UI.editor.env).length === 27 && UI.editor.env.VICTORY_PORT_GUARD === "1"', 'preset de CGBJ aplicado (27 variables)');
    await evaluate('document.querySelector(\'[data-ed-action="clear-preset"]\').click()');
    await waitFor('Object.keys(UI.editor.env).length === 0', 'quitar el preset elimina sus variables');
    await evaluate('document.querySelector(\'[data-ed-action="tab"][data-tab="env"]\').click()');
    await waitFor('Boolean(document.getElementById("ed-env-rows"))', 'pestaña de variables de CGBJ');
    await evaluate(`(() => {
      document.querySelector('[data-ed-action="add-env"]').click();
      const rows = [...document.querySelectorAll('#ed-env-rows .env-row')];
      const nameEl = rows[rows.length - 1].querySelector('[data-env-name]');
      nameEl.value = 'NOMBRE MALO';
      nameEl.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await sleep(300);
    const badName = JSON.parse(await evaluate('JSON.stringify({ name: document.querySelector(\'#ed-env-rows .env-row [data-env-name]\').value, keys: Object.keys(UI.editor.env) })'));
    assert(badName.keys.length === 1 && /^NUEVA_VARIABLE/.test(badName.keys[0]) && badName.name === badName.keys[0], 'un nombre de variable con espacios se rechaza y se revierte');
    await evaluate('closeModal()');
    const wd = await evaluate('api("launch:preview", { portId: "eco-test", port: { id: "eco-test", name: "Eco", folder: ' + JSON.stringify(ecoDir) + ', exe: ' + JSON.stringify(NODE_EXE) + ', args: "-e \\"setTimeout(()=>{},10)\\"", consoleMode: "none", workDir: "{gameDir}" } })');
    assert(wd.cwd && /Grand Theft Auto VI/i.test(wd.cwd) && /game$/i.test(wd.cwd), `el directorio de trabajo admite marcadores: {gameDir} → ${wd.cwd}`);

    console.log('9d) Opciones ampliadas de VODKA: reescalado, FG, mandos, filtros y restablecer todo');
    await evaluate(`(async () => { await openPortEditor("vodka"); document.querySelector('[data-ed-action="tab"][data-tab="options"]').click(); })()`);
    await waitFor('Boolean(document.querySelector(\'[data-opt-select="LARP_UPSCALER"]\'))', 'opciones ampliadas de VODKA');
    const optSelectSet = async (key, value) => {
      await evaluate(`(() => { const s = document.querySelector('[data-opt-select="${key}"]'); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    };
    await optSelectSet('LARP_UPSCALER', 'dlss');
    await waitFor('UI.editor.env.LARP_UPSCALER === "dlss"', 'LARP_UPSCALER=dlss');
    await optSelectSet('LARP_UPSCALER_SCALE', '0.6667');
    await waitFor('UI.editor.env.LARP_UPSCALER_SCALE === "0.6667"', 'LARP_UPSCALER_SCALE=0.6667 (calidad)');
    await optSelectSet('LARP_FRAME_GENERATION', '2x');
    await waitFor('UI.editor.env.LARP_FRAME_GENERATION === "2x"', 'LARP_FRAME_GENERATION=2x');
    await optSelectSet('LARP_REFLEX', 'boost');
    await waitFor('UI.editor.env.LARP_REFLEX === "boost"', 'LARP_REFLEX=boost');
    await evaluate('document.querySelector(\'[data-ed-action="opt-toggle"][data-key="LARP_PERF_OVERLAY"]\').click()');
    await waitFor('UI.editor.env.LARP_PERF_OVERLAY === "1"', 'overlay F9 activado (LARP_PERF_OVERLAY=1)');
    await evaluate('document.querySelector(\'[data-ed-action="opt-toggle"][data-key="LARP_ASYNC_COMPUTE"]\').click()');
    await waitFor('UI.editor.env.LARP_ASYNC_COMPUTE === "0"', 'desactivar Async Compute escribe LARP_ASYNC_COMPUTE=0');
    await evaluate('document.querySelector(\'[data-ed-action="opt-toggle"][data-key="LARP_HEAT_HAZE"]\').click()');
    await waitFor('UI.editor.env.LARP_HEAT_HAZE === "0"', 'desactivar heat haze escribe LARP_HEAT_HAZE=0');
    // Barra de búsqueda y filtros: compacta y en el flujo (no sticky sobre el contenido)
    const toolbarLayout = JSON.parse(await evaluate(`JSON.stringify((() => {
      const t = document.querySelector('#ed-body .opt-toolbar');
      const s = getComputedStyle(t);
      return { position: s.position, height: t.getBoundingClientRect().height, bg: s.backgroundColor };
    })())`));
    assert(toolbarLayout.position !== 'sticky' && toolbarLayout.position !== 'fixed' && toolbarLayout.height <= 72,
      `barra de opciones compacta y sin quedar fija encima (${toolbarLayout.position}, ${Math.round(toolbarLayout.height)} px)`);
    // Búsqueda de ajustes
    await evaluate(`(() => { const el = document.getElementById('ed-opt-search'); el.value = 'dlss'; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const searchInfo = JSON.parse(await evaluate(`JSON.stringify({
      visible: [...document.querySelectorAll('#ed-body .opt-row')].filter((r) => !r.hidden).length,
      total: document.querySelectorAll('#ed-body .opt-row').length,
      hasDlss: (() => { const r = document.querySelector('[data-opt-row="LARP_DLSS_PRESET"]'); return r && !r.hidden; })(),
      hasResolution: (() => { const r = document.querySelector('[data-opt-row="LARP_RESOLUTION"]'); return r && !r.hidden; })(),
    })`));
    assert(searchInfo.visible > 0 && searchInfo.visible < searchInfo.total && searchInfo.hasDlss && !searchInfo.hasResolution, `la búsqueda filtra ajustes (${searchInfo.visible} de ${searchInfo.total} visibles para «dlss»)`);
    // Solo modificados
    await evaluate(`(() => { const el = document.getElementById('ed-opt-search'); el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-ed-action="opt-only-modified"]').click(); })()`);
    await sleep(200);
    const onlyMod = await evaluate('[...document.querySelectorAll("#ed-body .opt-row")].filter((r) => !r.hidden).length');
    const modCount = await evaluate('UI.editor.options.filter((o) => optionModified(o, UI.editor.env)).length');
    assert(onlyMod === modCount && onlyMod >= 6, `«Solo modificados» muestra exactamente los ${modCount} ajustes cambiados`);
    await evaluate('document.querySelector(\'[data-ed-action="opt-only-modified"]\').click()');
    await sleep(150);
    // Opciones que escriben varias variables (mando PlayStation y contenidos que posees)
    const mapDefaults = JSON.parse(await evaluate(`JSON.stringify({
      dual: document.querySelector('[data-opt-select="LARP_DUALSENSE+LARP_DS_SDL"]').value,
      dualText: document.querySelector('[data-opt-select="LARP_DUALSENSE+LARP_DS_SDL"]').selectedOptions[0].textContent,
      owned: document.querySelector('[data-opt-select="LARP_OWNED"]').value,
    })`));
    assert(mapDefaults.dual === 'auto' && /Automático/.test(mapDefaults.dualText) && mapDefaults.owned === 'none', `los desplegables combinados muestran su opción por defecto: ${JSON.stringify(mapDefaults)}`);
    await optSelectSet('LARP_DUALSENSE+LARP_DS_SDL', 'sdl');
    await waitFor('UI.editor.env.LARP_DUALSENSE === "auto" && UI.editor.env.LARP_DS_SDL === "1"', 'entrada PlayStation SDL escribe LARP_DUALSENSE=auto y LARP_DS_SDL=1');
    await evaluate('document.querySelector(\'[data-ed-action="opt-reset"][data-key="LARP_DUALSENSE+LARP_DS_SDL"]\').click()');
    await waitFor('UI.editor.env.LARP_DUALSENSE === undefined && UI.editor.env.LARP_DS_SDL === undefined', 'restablecer la entrada PlayStation quita ambas variables');
    await optSelectSet('LARP_OWNED', 'both');
    await waitFor('UI.editor.env.LARP_OWNED === "9PN4LLBR8RCH,9PLVSSH8849X"', 'contenidos que posees escribe LARP_OWNED con ambos identificadores');
    await evaluate('document.querySelector(\'[data-ed-action="opt-reset"][data-key="LARP_OWNED"]\').click()');
    await waitFor('UI.editor.env.LARP_OWNED === undefined', 'restablecer contenidos quita LARP_OWNED');
    // Restablecer todos (sin guardar): solo se quitan las variables de opciones
    await evaluate('document.querySelector(\'[data-ed-action="opt-reset-all"]\').click()');
    await sleep(250);
    const afterResetAll = JSON.parse(await evaluate('JSON.stringify(Object.keys(UI.editor.env))'));
    assert(afterResetAll.length === 0, `«Restablecer todos» deja las opciones sin variables (quedan: ${afterResetAll.join(", ") || "ninguna"})`);
    await evaluate('closeModal()');
    const xclPreview = await evaluate('api("launch:preview", { portId: "xcl", port: { id: "xcl", consoleMode: "env", consoleEnv: "XCL_DEVICE_TYPE", folder: ' + JSON.stringify(ecoDir) + ', exe: ' + JSON.stringify(NODE_EXE) + ', args: \'run "{gameDir}"\' }, console: "series-x" })');
    assert(xclPreview.envOverrides.some((e) => e.name === 'XCL_DEVICE_TYPE' && e.value === 'series-x'), 'XCL recibe XCL_DEVICE_TYPE=series-x');

    console.log('9d2) Controles del port: bindings.ini existente, varias teclas y guardado');
    const kbFile = path.join(dataDir, 'bindings-e2e.ini');
    fs.writeFileSync(kbFile, '# modificado desde VODKA\nEnabled = 1\nSensitivity = 0.2\nA = Shift, Enter, Z\nFocus = CapsLock, Mouse4\nHeadlights = J\nHorn = N\n', 'utf8');
    await evaluate(`(async () => {
      const p = portById("vodka");
      await api("ports:save", { id: "vodka", name: p.name, env: { ...p.env, LARP_MNK_BINDINGS: ${JSON.stringify(kbFile)} } });
      S = await api("app:getState");
      await openPortEditor("vodka");
      document.querySelector('[data-ed-action="tab"][data-tab="controls"]').click();
    })()`);
    await waitFor('Boolean(document.querySelector(\'.kb-row[data-kb-action="A"]\'))', 'pestaña Controles de VODKA');
    const kbUi = JSON.parse(await evaluate(`JSON.stringify({
      nav: [...document.querySelectorAll('.ed-nav-item')].map((b) => b.dataset.tab),
      active: (document.querySelector('.ed-nav-item.active') || {}).dataset.tab || '',
      title: (document.getElementById('ed-pane-title') || {}).textContent || '',
      groups: document.querySelectorAll('.kb-group').length,
      rows: document.querySelectorAll('.kb-row').length,
      path: (document.querySelector('.kb-filebar-path code') || {}).textContent || '',
      a: [...document.querySelectorAll('.kb-row[data-kb-action="A"] .kb-key kbd')].map((k) => k.textContent),
      headlights: [...document.querySelectorAll('.kb-row[data-kb-action="Headlights"] .kb-key kbd')].map((k) => k.textContent),
      rawA: UI.editor.keybinds.keys.A,
      rawH: UI.editor.keybinds.keys.Headlights,
    })`));
    assert(kbUi.nav.includes('controls') && kbUi.active === 'controls' && /Controles/.test(kbUi.title) && kbUi.groups === 4 && kbUi.rows === 39 && kbUi.path === kbFile, `Controles muestra 4 grupos y 39 acciones leyendo ${kbUi.path}`);
    assert(JSON.stringify(kbUi.rawA) === JSON.stringify(['Shift', 'Enter', 'Z']) && JSON.stringify(kbUi.rawH) === JSON.stringify(['J']) && kbUi.a.length === 3 && /J/.test(kbUi.headlights[0]), `los binds modificados en VODKA se cargan (A: ${kbUi.a.join(', ')}; faros: ${kbUi.headlights.join(', ')})`);
    await evaluate('setEditorTab("controls"); document.querySelector(\'.kb-row[data-kb-action="A"] [data-ed-action="kb-capture"]\').click()');
    await sleep(200);
    await evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "p", code: "KeyP", bubbles: true, cancelable: true }))');
    await waitFor('UI.editor.keybinds.keys.A.includes("P")', 'tecla P añadida a A');
    await evaluate('document.querySelector(\'.kb-row[data-kb-action="Headlights"] [data-ed-action="kb-capture"]\').click()');
    await sleep(150);
    await evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", code: "KeyK", bubbles: true, cancelable: true }))');
    await waitFor('UI.editor.keybinds.keys.Headlights.length === 1 && UI.editor.keybinds.keys.Headlights[0] === "K"', 'Headlights sustituida por K');
    const singleUi = JSON.parse(await evaluate(`JSON.stringify({
      addLabel: (document.querySelector('.kb-row[data-kb-action="Headlights"] .kb-add') || {}).textContent || '',
      singleTags: document.querySelectorAll('.kb-single').length,
    })`));
    assert(singleUi.singleTags === 11 && /Cambiar/.test(singleUi.addLabel), 'las acciones de una sola tecla se marcan y ofrecen Cambiar');
    await evaluate('document.getElementById("ed-save").click()');
    await waitFor('UI.modal === null', 'editor guardado con los controles');
    await sleep(300);
    const savedIni = fs.readFileSync(kbFile, 'utf8');
    assert(/^A = Shift, Enter, Z, P$/m.test(savedIni) && /^Headlights = K$/m.test(savedIni) && /^Sensitivity = 0.2$/m.test(savedIni), 'bindings.ini guarda varias teclas para A, sustituye Headlights y conserva el resto de ajustes');
    await evaluate(`(async () => { await openPortEditor("vodka"); document.querySelector('[data-ed-action="tab"][data-tab="controls"]').click(); })()`);
    await waitFor('Boolean(document.querySelector(\'.kb-row[data-kb-action="A"]\'))', 'Controles reabiertos');
    const reopenedKb = JSON.parse(await evaluate(`JSON.stringify({
      a: [...document.querySelectorAll('.kb-row[data-kb-action="A"] .kb-key kbd')].map((k) => k.textContent),
      h: [...document.querySelectorAll('.kb-row[data-kb-action="Headlights"] .kb-key kbd')].map((k) => k.textContent),
    })`));
    assert(reopenedKb.a.length === 4 && /P/.test(reopenedKb.a[3]) && /K/.test(reopenedKb.h[0]), 'al reabrir se ven las teclas guardadas');
    await evaluate('closeModal()');
    await evaluate(`(async () => {
      const p = portById("vodka");
      const env = { ...p.env };
      delete env.LARP_MNK_BINDINGS;
      await api("ports:save", { id: "vodka", name: p.name, env });
      S = await api("app:getState");
    })()`);

    console.log('9e) Partidas: importar la partida de un port a otro con copia automática y restaurar');
    const ecoSaves = path.join(ecoDir, 'data', '7952987A', 'saves');
    fs.mkdirSync(path.join(ecoSaves, '0009000000000001', 'default', 'SARC0001~abc', 'v1'), { recursive: true });
    fs.writeFileSync(path.join(ecoSaves, '0009000000000001', 'default', 'SARC0001~abc', 'v1', '0'), 'partida-de-prueba');
    fs.writeFileSync(path.join(ecoSaves, '0009000000000001', 'default', 'SARC0001~abc', 'v1', '1'), 'extra');
    fs.writeFileSync(path.join(ecoSaves, '0009000000000001', 'default', 'Player~pp'), 'player');
    const insp = await evaluate('api("saves:inspectSource", { path: ' + JSON.stringify(ecoDir) + ' })');
    assert(insp.ok && insp.slots === 1 && insp.files === 3, `inspectSource encuentra la partida dentro de la carpeta del port (${insp.slots} ranura, ${insp.files} archivos)`);
    await evaluate('go("saves")');
    await waitFor('Boolean(UI.saves.data && UI.saves.data.ports && UI.saves.data.ports.length)', 'vista Partidas cargada', 12000);
    await waitFor('Boolean(document.querySelector(".saves-page [data-action=\\"saves-tab\\"]"))', 'pestañas de Partidas renderizadas');
    const savesUi = JSON.parse(await evaluate(`JSON.stringify({
      tabs: [...document.querySelectorAll('[data-action="saves-tab"]')].map((b) => b.dataset.tab),
      activeTab: (document.querySelector('[data-action="saves-tab"].active') || {}).dataset.tab || '',
      visiblePanels: [...document.querySelectorAll('[data-saves-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.savesPanel),
      filters: [...document.querySelectorAll('[data-action="saves-filter"]')].map((b) => b.dataset.filter),
      visibleCards: [...document.querySelectorAll('.save-card')].filter((c) => !c.hidden).length,
      withSaves: UI.saves.data.ports.filter((p) => p.files > 0).length,
      stats: [...document.querySelectorAll('.sv-stat')].map((e) => e.textContent.replace(/\\s+/g, ' ').trim()),
    })`));
    assert(JSON.stringify(savesUi.tabs) === JSON.stringify(['ports', 'backups', 'sources']) && savesUi.activeTab === 'ports' && savesUi.visiblePanels.join(',') === 'ports', `Partidas tiene 3 secciones (${savesUi.tabs.join(', ')}) y abre en Por port`);
    assert(JSON.stringify(savesUi.filters) === JSON.stringify(['saves', 'installed', 'all']) && savesUi.visibleCards === savesUi.withSaves, `el filtro inicial muestra solo ports con partidas (${savesUi.visibleCards} de ${savesUi.withSaves})`);
    assert(savesUi.stats.length === 3, `resumen de Partidas: ${savesUi.stats.join(' · ')}`);
    const ov1 = JSON.parse(await evaluate('JSON.stringify({ eco: UI.saves.data.ports.find(p => p.portId === "eco-test"), sources: UI.saves.data.sources.map(s => s.label), cards: document.querySelectorAll(".save-card").length })'));
    assert(ov1.eco.slots === 1 && ov1.eco.files === 3, 'Eco Test muestra su partida detectada (1 ranura, 3 archivos)');
    assert(ov1.sources.some((l) => /Eco Test/.test(l)), 'Eco Test aparece como origen de partida');
    assert(ov1.cards === portCount + 2, `la vista lista los ${ov1.cards} ports`);
    await evaluate('document.querySelector(\'[data-action="saves-filter"][data-filter="all"]\').click()');
    await sleep(200);
    const allCards = await evaluate('[...document.querySelectorAll(".save-card")].filter((c) => !c.hidden).length');
    assert(allCards === portCount + 2, `el filtro «Todos» muestra los ${allCards} ports`);
    await evaluate('document.querySelector(\'[data-action="saves-import-open"][data-id="largo-test"]\').click()');
    await waitFor('Boolean(document.querySelector(".import-modal"))', 'modal de importar partida');
    const pickEcoSource = `(() => { const btn = [...document.querySelectorAll('.import-source')].find((b) => /Eco Test/.test(b.textContent)); if (!btn) return false; btn.click(); return true; })()`;
    assert(await evaluate(pickEcoSource), 'el modal ofrece la partida de Eco Test como origen');
    await waitFor('Boolean(document.querySelector(\'.import-source.active\'))', 'origen seleccionado');
    await shot('28-saves-import');
    await evaluate('document.querySelector(\'[data-modal-action="import-confirm"]\').click()');
    await waitFor('Boolean(UI.saves.data && UI.saves.data.ports.find(p => p.portId === "largo-test").slots === 1)', 'partida importada en Largo Test', 10000);
    const largoSaves = path.join(largoDir, 'data', '7952987A', 'saves');
    assert(fs.existsSync(path.join(largoSaves, '0009000000000001', 'default', 'SARC0001~abc', 'v1', '0')), 'los archivos de la partida quedaron copiados en la carpeta de Largo Test');
    // Segunda importación: Largo Test ya tiene partidas → copia automática antes de reemplazar.
    fs.writeFileSync(path.join(largoSaves, 'marca-propia.txt'), 'solo en largo');
    await evaluate('document.querySelector(\'[data-action="saves-import-open"][data-id="largo-test"]\').click()');
    await waitFor('Boolean(document.querySelector(".import-modal"))', 'segundo modal de importar');
    assert(await evaluate(pickEcoSource), 'se vuelve a elegir Eco Test como origen');
    await waitFor('Boolean(document.querySelector(\'.import-source.active\'))', 'origen seleccionado (2)');
    await evaluate('document.querySelector(\'[data-modal-action="import-confirm"]\').click()');
    await waitFor('Boolean(UI.saves.data && UI.saves.data.ports.find(p => p.portId === "largo-test").backupsCount >= 1)', 'copia automática creada antes de reemplazar', 10000);
    assert(!fs.existsSync(path.join(largoSaves, 'marca-propia.txt')), 'las partidas anteriores se reemplazaron por las de Eco Test');
    const backupsBefore = JSON.parse(await evaluate('api("saves:backups", { portId: "largo-test" }).then(r => JSON.stringify(r.backups.map(b => b.id + "|" + b.note)))'));
    assert(backupsBefore.length >= 1 && /Antes de importar/.test(backupsBefore.join(' ')), `copia automática registrada: ${backupsBefore.join(', ')}`);
    const firstBackupId = backupsBefore[0].split('|')[0];
    assert(fs.existsSync(path.join(os.tmpdir(), 'paddock-e2e-unused')) === false, 'control');
    // Restaurar la copia automática desde la API: vuelve la marca propia de Largo Test.
    const restored = await evaluate('api("saves:restore", { portId: "largo-test", backupId: ' + JSON.stringify(firstBackupId) + ' })');
    assert(restored.ok && restored.files >= 1, 'la copia se restaura correctamente');
    assert(fs.existsSync(path.join(largoSaves, 'marca-propia.txt')), 'tras restaurar vuelve el archivo propio de Largo Test');
    // Modal de copias de seguridad.
    await evaluate('go("saves")');
    await waitFor('Boolean(UI.saves.data && UI.saves.data.ports)', 'vista Partidas recargada', 10000);
    await evaluate('document.querySelector(\'[data-action="saves-backups-open"][data-id="largo-test"]\').click()');
    await waitFor('document.querySelectorAll(".backup-row").length >= 1', 'lista de copias de seguridad');
    await shot('29-saves-backups');
    await evaluate('closeModal()');
    await sleep(300);
    await shot('30-saves');
    // Pestañas Copias y Orígenes del rediseño de Partidas.
    await waitFor('Boolean(document.querySelector(".saves-page [data-action=\\"saves-tab\\"]"))', 'pestañas de Partidas en la recarga');
    await evaluate('document.querySelector(\'[data-action="saves-tab"][data-tab="backups"]\').click()');
    await sleep(250);
    const backupsTab = JSON.parse(await evaluate(`JSON.stringify({
      visible: [...document.querySelectorAll('[data-saves-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.savesPanel),
      cards: document.querySelectorAll('.sv-backup-card').length,
      withBackups: UI.saves.data.ports.filter((p) => p.backupsCount > 0).length,
    })`));
    assert(backupsTab.visible.join(',') === 'backups' && backupsTab.cards === backupsTab.withBackups && backupsTab.cards >= 1, `la pestaña Copias lista los ports con copias (${backupsTab.cards})`);
    await evaluate('document.querySelector(\'[data-action="saves-tab"][data-tab="sources"]\').click()');
    await sleep(250);
    const sourcesTab = JSON.parse(await evaluate(`JSON.stringify({
      visible: [...document.querySelectorAll('[data-saves-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.savesPanel),
      rows: document.querySelectorAll('[data-saves-panel="sources"] .save-source-item').length,
      sources: UI.saves.data.sources.length,
    })`));
    assert(sourcesTab.visible.join(',') === 'sources' && sourcesTab.rows === sourcesTab.sources && sourcesTab.rows >= 1, `la pestaña Orígenes muestra las fuentes detectadas (${sourcesTab.rows})`);
    await evaluate('document.querySelector(\'[data-action="saves-tab"][data-tab="ports"]\').click()');
    await sleep(200);

    console.log('10) Ajustes: tema claro, y que persiste en config.json');
    await evaluate('go("settings")');
    const settingsUi = JSON.parse(await evaluate(`JSON.stringify({ cards: document.querySelectorAll('.settings-page .st-card').length, titles: [...document.querySelectorAll('.settings-page .st-head-text h3')].map((h) => h.innerText), consoleOpts: document.querySelectorAll('.settings-page .st-console-opt').length, themeOpts: document.querySelectorAll('.settings-page [data-action="set-theme"]').length, langOpts: document.querySelectorAll('.settings-page [data-action="set-language"]').length, gameFields: Boolean(document.getElementById('game-folder') && document.getElementById('game-exe')) })`));
    assert(settingsUi.cards >= 7 && settingsUi.consoleOpts === 2 && settingsUi.themeOpts === 2 && settingsUi.langOpts === 2 && settingsUi.gameFields, `Ajustes está organizado en tarjetas claras (${settingsUi.titles.join(' · ')})`);
    await evaluate('document.querySelector(\'[data-action="set-theme"][data-theme="light"]\').click()');
    await waitFor('document.documentElement.dataset.theme === "light"', 'tema claro aplicado');
    await shot('23-settings-light');
    const cfg = JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8'));
    assert(cfg.settings.theme === 'light', 'el tema se guardó en config.json');
    assert(cfg.ports.some((p) => p.id === 'eco-test' && p.env.MI_VAR === 'hola mundo'), 'los ports personalizados persisten en config.json');
    await evaluate('document.querySelector(\'[data-action="set-theme"][data-theme="dark"]\').click()');
    await waitFor('document.documentElement.dataset.theme === "dark"', 'vuelta a tema oscuro');

    console.log('10.1) Ajustes: los campos del juego sin guardar no se pierden al tocar tema/acento');
    const accentBefore = await evaluate('S.settings.accent');
    const otherAccent = accentBefore === 'vice' ? 'ocean' : 'vice';
    await evaluate(`(() => { const el = document.getElementById('game-name'); el.value = 'Juego borrador'; el.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-action="set-accent"][data-accent="${otherAccent}"]').click(); return true; })()`);
    await waitFor(`S.settings.accent === "${otherAccent}"`, 'acento cambiado con borrador sin guardar');
    await waitFor('Boolean(document.getElementById("game-name") && document.getElementById("game-name").value === "Juego borrador")', 'el nombre del juego escrito sin guardar se conserva');
    const folderDraft = await evaluate(`(() => { const el = document.getElementById('game-folder'); el.value = 'D:\\\\Borrador'; el.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-action="set-theme"][data-theme="light"]').click(); return true; })()`);
    await waitFor('document.documentElement.dataset.theme === "light"', 'tema claro con borrador de carpeta');
    await waitFor('Boolean(document.getElementById("game-folder") && document.getElementById("game-folder").value === "D:\\\\Borrador")', 'la carpeta del juego escrita sin guardar se conserva');
    await evaluate(`(() => { const name = document.getElementById('game-name'); name.value = S.game.name; name.dispatchEvent(new Event('input', { bubbles: true })); const folder = document.getElementById('game-folder'); folder.value = S.game.folder; folder.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('[data-action="set-theme"][data-theme="dark"]').click(); document.querySelector('[data-action="set-accent"][data-accent="${accentBefore}"]').click(); return true; })()`);
    await waitFor(`S.settings.accent === "${accentBefore}" && document.documentElement.dataset.theme === "dark"`, 'tema y acento restaurados');

    console.log('10.2) Modales: foco dentro del diálogo y cierre del editor con confirmación');
    await evaluate('openConfirm({ title: "Prueba de modal", message: "Mensaje", confirmLabel: "Aceptar", onConfirm: () => {} }); true');
    const focusInside = await evaluate('Boolean(document.querySelector("#modal-root").contains(document.activeElement))');
    assert(focusInside, 'al abrir un modal el foco entra en el diálogo');
    await evaluate('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); true');
    await waitFor('UI.modal === null', 'Escape cierra el modal');
    await evaluate('go("ports"); openPortEditor("eco-test")');
    await waitFor('Boolean(document.getElementById("ed-name"))', 'editor abierto para probar el descarte');
    await evaluate(`(() => { const el = document.getElementById('ed-name'); el.value = 'Cambio sin guardar'; el.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#modal-root [data-modal-action="close"]').click(); return true; })()`);
    await waitFor('Boolean(UI.modal && UI.modal.type === "confirm" && /Descartar/.test((document.querySelector("#modal-root .modal-head h3") || {}).textContent || ""))', 'pide confirmación al cerrar el editor con cambios');
    await evaluate('document.querySelector(\'#modal-root [data-modal-action="close"]\').click()');
    await waitFor('Boolean(UI.modal && UI.modal.type === "editor" && document.getElementById("ed-name") && document.getElementById("ed-name").value === "Cambio sin guardar")', 'al cancelar el descarte vuelve el editor con los cambios');
    await evaluate('document.querySelector(\'#modal-root [data-modal-action="close"]\').click()');
    await waitFor('Boolean(UI.modal && UI.modal.type === "confirm")', 'confirmación de descarte de nuevo');
    await evaluate('document.querySelector(\'#modal-root [data-modal-action="confirm"]\').click()');
    await waitFor('UI.modal === null', 'el editor se cierra tras confirmar el descarte');

    console.log('10a) Ajustes: navegación por secciones, scroll e interruptor de actualizaciones');
    await evaluate('go("settings")');
    await waitFor('Boolean(document.querySelector(".settings-page .st-nav-item"))', 'vista Ajustes con navegación por secciones');
    const navCheck = JSON.parse(await evaluate(`JSON.stringify({
      sections: [...document.querySelectorAll('.st-nav-item')].map((b) => b.dataset.section),
      active: (document.querySelector('.st-nav-item.active') || {}).dataset.section || '',
      visible: [...document.querySelectorAll('[data-settings-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.settingsPanel),
    })`));
    assert(JSON.stringify(navCheck.sections) === JSON.stringify(['game', 'appearance', 'launch', 'updates', 'data', 'about', 'reset']), `Ajustes tiene 7 secciones ordenadas: ${navCheck.sections.join(', ')}`);
    assert(navCheck.active === 'game' && navCheck.visible.join(',') === 'game', 'la sección Juego y consola está activa al entrar');
    const scrollable = await evaluate('(() => { const m = document.getElementById("main"); m.scrollTop = 420; return m.scrollHeight > m.clientHeight; })()');
    assert(scrollable === true, 'la sección Juego y consola se desplaza si no cabe entera');
    await evaluate('document.querySelector(\'[data-action="settings-section"][data-section="updates"]\').click()');
    await sleep(250);
    const sectionAfter = JSON.parse(await evaluate(`JSON.stringify({
      active: (document.querySelector('.st-nav-item.active') || {}).dataset.section || '',
      visible: [...document.querySelectorAll('[data-settings-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.settingsPanel),
      scroll: document.getElementById('main').scrollTop,
    })`));
    assert(sectionAfter.active === 'updates' && sectionAfter.visible.join(',') === 'updates' && sectionAfter.scroll === 0, `cambiar de sección muestra solo su panel y vuelve arriba: ${JSON.stringify(sectionAfter)}`);
    await evaluate('document.querySelector(\'[data-action="toggle-setting"][data-key="autoCheckUpdates"]\').click()');
    await waitFor('S.settings.autoCheckUpdates === false', 'interruptor «Buscar actualizaciones al iniciar» desactivado');
    await sleep(350);
    const toggleCheck = JSON.parse(await evaluate('JSON.stringify({ section: UI.settings.section, visible: [...document.querySelectorAll("[data-settings-panel]")].filter((p) => !p.hidden).map((p) => p.dataset.settingsPanel).join(","), hasToggle: Boolean(document.querySelector(\'[data-action="toggle-setting"][data-key="autoCheckUpdates"]\')) })'));
    assert(toggleCheck.hasToggle, 'Ajustes ofrece el interruptor «Buscar actualizaciones al iniciar»');
    assert(toggleCheck.section === 'updates' && toggleCheck.visible === 'updates', 'al cambiar un ajuste se mantiene abierta la sección Actualizaciones');
    await evaluate('document.querySelector(\'[data-action="toggle-setting"][data-key="autoCheckUpdates"]\').click()');
    await waitFor('S.settings.autoCheckUpdates === true', 'interruptor de actualizaciones reactivado');
    await evaluate('document.querySelector(\'[data-action="settings-section"][data-section="game"]\').click(); document.getElementById("main").scrollTop = 0');

    console.log('10b) Mi PC: hardware, ranking en directo y estimación de FPS');
    await waitFor('Boolean(S.advisor && S.advisor.ready && S.hardware)', 'hardware y ranking listos', 25000);
    st = JSON.parse(await evaluate('JSON.stringify({ hardware: S.hardware, advisor: S.advisor })'));
    assert(/RTX|Radeon|Arc|GeForce|Graphics/i.test(st.hardware.gpu.name), `GPU detectada: ${st.hardware.gpu.name}`);
    assert(st.hardware.gpu.vramGb >= 4, `VRAM detectada: ${st.hardware.gpu.vramGb} GB`);
    assert(st.hardware.cpu.cores >= 2 && st.hardware.ramGb >= 4, `CPU ${st.hardware.cpu.name} · ${st.hardware.ramGb} GB RAM`);
    const nowCount = await evaluate('S.ports.length');
    assert(nowCount === portCount + 2, `hay ${nowCount} ports (${portCount} del catálogo + 2 de prueba)`);
    // El ranking combina FPS, fidelidad, estabilidad, memoria, probadores y calidad.
    // En este PC (RTX 5070 Ti) Larp More Better da más FPS reales que VODKA y queda primero.
    const bestPortId = st.advisor.bestPortId;
    const bestName = st.advisor.ranking[0].name;
    assert(bestPortId === 'larp-more-better', `mejor port para este PC: ${bestPortId} (${st.advisor.ranking[0].score}/100)`);
    const vodkaRank = st.advisor.ranking.find((r) => r.portId === 'vodka');
    assert(vodkaRank && vodkaRank.rank >= 2 && vodkaRank.installed === true, `VODKA está instalada pero no es Nº 1 solo por estarlo (puesto ${vodkaRank && vodkaRank.rank})`);
    assert(vodkaRank.factors && vodkaRank.factors.length === 7 && vodkaRank.factors.find((f) => f.key === 'fidelidad').available === true, 'VODKA tiene desglose con fidelidad, probadores y estabilidad');
    assert(st.advisor.ranking[0].factors.filter((f) => f.available && f.score != null).length >= 4, 'el Nº 1 muestra los factores que cuentan en su nota');
    assert(st.advisor.ranking.length === nowCount, 'el ranking incluye todos los ports');
    assert(st.advisor.recommended && ['series-s', 'series-x'].includes(st.advisor.recommended.console), `opciones recomendadas: ${JSON.stringify(st.advisor.recommended)}`);
    assert(st.advisor.recommended.fg === false && st.advisor.bestEstimate && st.advisor.bestEstimate.fgFps === null, 'la estimación principal del mejor port va sin Frame Generation');
    await evaluate('go("pc")');
    await waitFor('Boolean(UI.pc.results && UI.pc.results.length && UI.pc.fgResults && UI.pc.fgResults.length)', 'estimaciones de FPS y simulador de FG calculados', 10000);
    await waitFor('Boolean(document.querySelector(".pc-page [data-action=\\"pc-tab\\"]"))', 'pestañas de Mi PC renderizadas');
    const pcUi = JSON.parse(await evaluate(`JSON.stringify({
      tabs: [...document.querySelectorAll('[data-action="pc-tab"]')].map((b) => b.dataset.tab),
      active: (document.querySelector('[data-action="pc-tab"].active') || {}).dataset.tab || '',
      visible: [...document.querySelectorAll('[data-pc-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.pcPanel),
    })`));
    assert(JSON.stringify(pcUi.tabs) === JSON.stringify(['overview', 'ranking', 'sim', 'help']) && pcUi.active === 'overview' && pcUi.visible.join(',') === 'overview', `Mi PC tiene 4 secciones (${pcUi.tabs.join(', ')}) y abre en Resumen`);
    const pcChecks = JSON.parse(await evaluate(`JSON.stringify({
      fpsRows: document.querySelectorAll('#fps-results .fps-row').length,
      fgRows: document.querySelectorAll('#fg-results .fg-row').length,
      rankItems: document.querySelectorAll('.rank-item').length,
      hwCards: document.querySelectorAll('.hw-card').length,
      bestName: (document.querySelector('.best-card-name') || {}).textContent || '',
      bestKicker: (document.querySelector('.best-card-kicker') || {}).textContent || '',
      bestFactors: document.querySelectorAll('.best-card .factor-grid .factor-item').length,
      bestFactorKeys: [...document.querySelectorAll('.best-card .factor-grid .factor-item')].map((el) => el.dataset.factor),
      topRankFactors: document.querySelectorAll('.rank-item .rank-factors .rf-chip').length,
      firstRank: (document.querySelector('.rank-item .rank-name span') || {}).textContent || '',
      firstFps: (document.querySelector('#fps-results .fps-row .fps-value strong') || {}).textContent || '',
      mainValueLabel: (document.querySelector('#fps-results .fps-row .fps-value span') || {}).textContent || '',
      firstFgShown: (document.querySelector('#fg-results .fg-row .fps-value strong') || {}).textContent || '',
      hasFgControls: Boolean(document.getElementById('fg-on') && document.querySelectorAll('[data-action="fg-mode"]').length === 4 && document.querySelectorAll('[data-action="fg-mult"]').length === 3),
      fgSummary: (document.getElementById('fg-summary') || {}).innerText || '',
      selectStyle: (() => { const sel = document.getElementById('fps-console'); const opt = sel && sel.options[0]; return { scheme: getComputedStyle(document.documentElement).colorScheme, bg: opt ? getComputedStyle(opt).backgroundColor : '', color: opt ? getComputedStyle(opt).color : '' }; })(),
    })`));
    assert(pcChecks.fpsRows === nowCount && pcChecks.fgRows === nowCount && pcChecks.rankItems === nowCount, `${pcChecks.fpsRows} estimaciones base, ${pcChecks.fgRows} de FG y ${pcChecks.rankItems} ports en el ranking`);
    assert(pcChecks.hwCards >= 5, `${pcChecks.hwCards} tarjetas de componentes detectados`);
    assert(pcChecks.bestName.includes(bestName) && /Nº 1/.test(pcChecks.bestKicker), `destaca ${pcChecks.bestName.trim()} como Nº 1`);
    assert(pcChecks.bestFactors === 7, `el Nº 1 muestra el desglose de los 7 factores (${pcChecks.bestFactors})`);
    assert(JSON.stringify(pcChecks.bestFactorKeys.slice().sort()) === JSON.stringify(['calidad', 'compatibilidad', 'estabilidad', 'fidelidad', 'memoria', 'probadores', 'rendimiento']), `el desglose del Nº 1 explica todos los factores: ${pcChecks.bestFactorKeys.join(', ')}`);
    assert(pcChecks.topRankFactors === 7 * nowCount, `cada port del ranking muestra sus 7 factores (${pcChecks.topRankFactors})`);
    assert(pcChecks.firstRank.trim() === bestName, `la primera posición del ranking es ${bestName}`);
    assert(/fps reales/i.test(pcChecks.mainValueLabel), `la lista principal etiqueta los FPS como reales (${pcChecks.mainValueLabel})`);
    assert(pcChecks.hasFgControls, 'el apartado de Frame Generation tiene interruptor, 4 tecnologías y 3 multiplicadores');
    assert(/ports con Frame Generation|Frame Generation no disponible/i.test(pcChecks.fgSummary), `resumen de FG: ${pcChecks.fgSummary}`);
    // Las opciones de los desplegables nativos deben tener fondo y texto del tema (no blanco sobre blanco).
    assert(/dark/.test(pcChecks.selectStyle.scheme) && pcChecks.selectStyle.bg && pcChecks.selectStyle.bg !== 'rgba(0, 0, 0, 0)' && pcChecks.selectStyle.bg !== pcChecks.selectStyle.color, `desplegables con el tema oscuro: ${JSON.stringify(pcChecks.selectStyle)}`);
    await shot('26-pc');

    // Simulador: sub-pestañas FPS reales / Frame Generation.
    await evaluate('document.querySelector(\'[data-action="pc-tab"][data-tab="sim"]\').click()');
    await evaluate('document.querySelector(\'[data-action="pc-sim"][data-sim="fg"]\').click()');
    await sleep(250);
    const simFg = JSON.parse(await evaluate(`JSON.stringify({
      tab: (document.querySelector('[data-action="pc-tab"].active') || {}).dataset.tab || '',
      visible: [...document.querySelectorAll('[data-pc-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.pcPanel),
      sim: [...document.querySelectorAll('[data-pc-sim-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.pcSimPanel),
    })`));
    assert(simFg.tab === 'sim' && simFg.visible.join(',') === 'sim' && simFg.sim.join(',') === 'fg', 'la pestaña Simulador FPS muestra la sub-pestaña Frame Generation');
    await shot('26b-pc-fg');

    // Apartado específico de Frame Generation: activar/quitar, tecnología y multiplicador.
    const fgDefault = JSON.parse(await evaluate(`JSON.stringify({
      on: UI.pc.fg.on,
      vodka: UI.pc.fgResults.find((r) => r.portId === 'vodka'),
      baseVodka: UI.pc.results.find((r) => r.portId === 'vodka'),
    })`));
    assert(fgDefault.on === true, 'el simulador de FG arranca activado');
    assert(fgDefault.baseVodka.fgFps === null, 'las estimaciones principales nunca incluyen FG');
    const vodkaCanFg = Boolean(fgDefault.vodka && fgDefault.vodka.effective.fg && fgDefault.vodka.fgFps > fgDefault.vodka.rawFps);
    await evaluate('document.getElementById("fg-on").click()');
    await waitFor('UI.pc.fg.on === false && Boolean(UI.pc.fgResults && UI.pc.fgResults.length && UI.pc.fgResults.every((r) => r.fgFps === null))', 'Frame Generation desactivado', 8000);
    const fgOff = JSON.parse(await evaluate('JSON.stringify({ status: (document.querySelector(".fg-switch-state") || {}).textContent || "", vodka: UI.pc.fgResults.find((r) => r.portId === "vodka"), base: UI.pc.results.find((r) => r.portId === "vodka") })'));
    assert(/desactivado/i.test(fgOff.status), 'el interruptor indica que el FG está desactivado');
    assert(fgOff.vodka.fps === fgOff.base.fps && fgOff.vodka.rawFps === fgOff.base.fps, 'con FG desactivado se muestran los FPS reales');
    await evaluate('document.getElementById("fg-on").click()');
    await waitFor('UI.pc.fg.on === true && Boolean(UI.pc.fgResults && UI.pc.fgResults.length)', 'Frame Generation reactivado', 8000);
    if (vodkaCanFg) {
      const fgOn = JSON.parse(await evaluate('JSON.stringify({ vodka: UI.pc.fgResults.find((r) => r.portId === "vodka"), summary: (document.getElementById("fg-summary") || {}).innerText || "" })'));
      assert(fgOn.vodka.effective.fg && fgOn.vodka.fgFps > fgOn.vodka.rawFps, 'con FG activado los FPS mostrados de VODKA superan a los reales');
      assert(fgOn.summary.includes(bestName), `el resumen de FG menciona el port de referencia (${bestName})`);
    }
    await evaluate('document.querySelector(\'[data-action="fg-mode"][data-mode="fsr"]\').click()');
    await waitFor('UI.pc.fg.mode === "fsr" && Boolean(UI.pc.fgResults && UI.pc.fgResults.length)', 'tecnología FSR FG seleccionada', 8000);
    if (st.hardware.gpu.mfg) {
      await evaluate('document.querySelector(\'[data-action="fg-mult"][data-mult="3x"]\').click()');
      await waitFor('UI.pc.fg.mult === "3x" && Boolean(UI.pc.fgResults && UI.pc.fgResults.length)', 'multiplicador 3x seleccionado', 8000);
      await evaluate('document.querySelector(\'[data-action="fg-mode"][data-mode="auto"]\').click()');
      await waitFor('UI.pc.fg.mode === "auto" && Boolean(UI.pc.fgResults && UI.pc.fgResults.length && UI.pc.fgResults.some((r) => r.fgMult > 2 && r.fgFps))', 'MFG 3x aplicado en automático', 8000);
      const mfgLabel = await evaluate('(UI.pc.fgResults.find((r) => r.portId === "vodka") || {}).fgLabel || ""');
      assert(/MFG 3x/.test(mfgLabel), `VODKA con MFG 3x: ${mfgLabel}`);
    } else {
      const dis = await evaluate('document.querySelector(\'[data-action="fg-mult"][data-mult="4x"]\').disabled');
      assert(dis === true, 'MFG 3x/4x está deshabilitado si la GPU no es RTX 50');
      await evaluate('document.querySelector(\'[data-action="fg-mode"][data-mode="auto"]\').click()');
      await waitFor('UI.pc.fg.mode === "auto" && Boolean(UI.pc.fgResults && UI.pc.fgResults.length)', 'tecnología automática seleccionada', 8000);
    }

    // Cambiar opciones del estimador base y comprobar que se recalcula en vivo.
    await evaluate('document.querySelector(\'[data-action="pc-sim"][data-sim="fps"]\').click()');
    await sleep(200);
    const baseFps = Number(pcChecks.firstFps);
    const estNoRtNative = await evaluate('api("advisor:estimate", { console: "series-x", rt: false, upscaler: "native", quality: "quality", resolution: "1440p", fg: false })');
    const vodkaNative = estNoRtNative.results.find((r) => r.portId === 'vodka');
    const estRt = await evaluate('api("advisor:estimate", { console: "series-x", rt: true, upscaler: "dlss", quality: "quality", resolution: "1440p", fg: false })');
    const vodkaRt = estRt.results.find((r) => r.portId === 'vodka');
    assert(vodkaNative.effective.rt === false && vodkaRt.effective.rt === true && vodkaRt.effective.upscaler === 'dlss', 'la API de estimación aplica RT y DLSS');
    assert(vodkaRt.fps < vodkaNative.fps, `con RT + DLSS Calidad se estiman menos FPS (${vodkaRt.fps}) que a nativo sin RT (${vodkaNative.fps})`);
    assert(vodkaRt.fgFps === null && vodkaNative.fgFps === null, 'la API devuelve las estimaciones principales sin Frame Generation');
    await evaluate(`(() => { const el = document.getElementById('fps-rt'); el.value = 'false'; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(700);
    const afterChange = JSON.parse(await evaluate('JSON.stringify({ optRt: UI.pc.options.rt, results: UI.pc.results, shown: (document.querySelector("#fps-results .fps-row .fps-value strong") || {}).textContent })'));
    assert(afterChange.optRt === false, 'cambiar el selector de RT actualiza las opciones');
    assert(afterChange.shown && Number(afterChange.shown) !== baseFps, `el FPS mostrado se recalcula en vivo (${baseFps} → ${afterChange.shown})`);
    await evaluate('document.querySelector(\'[data-action="fps-preset"][data-preset="performance"]\').click()');
    await waitFor('Boolean(UI.pc.results && UI.pc.options.console === "series-s" && UI.pc.options.resolution === "1080p")', 'preset de máximo rendimiento', 8000);
    const perfRow = await evaluate('(document.querySelector("#fps-results .fps-row .fps-value strong") || {}).textContent');
    assert(Number(perfRow) > Number(pcChecks.firstFps), `el preset «Máximo rendimiento» sube la estimación (${pcChecks.firstFps} → ${perfRow} fps)`);
    await evaluate('document.getElementById("main").scrollTop = 99999');
    await shot('27-pc-fps');
    await evaluate('document.querySelector(\'[data-action="pc-tab"][data-tab="ranking"]\').click()');
    await sleep(250);
    const rankTab = JSON.parse(await evaluate(`JSON.stringify({
      visible: [...document.querySelectorAll('[data-pc-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.pcPanel),
      items: document.querySelectorAll('[data-pc-panel="ranking"] .rank-item').length,
      title: (document.querySelector('[data-pc-panel="ranking"] h2') || {}).textContent || '',
    })`));
    assert(rankTab.visible.join(',') === 'ranking' && rankTab.items === nowCount && /Ranking/i.test(rankTab.title), `la pestaña Ranking muestra los ${rankTab.items} ports`);
    await shot('12-pc-rank');
    await evaluate('document.querySelector(\'[data-action="pc-tab"][data-tab="help"]\').click()');
    await sleep(250);
    const helpTab = JSON.parse(await evaluate(`JSON.stringify({
      visible: [...document.querySelectorAll('[data-pc-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.pcPanel),
      factors: document.querySelectorAll('.pc-help-factor').length,
      notes: document.querySelectorAll('.pc-help-notes .callout').length,
    })`));
    assert(helpTab.visible.join(',') === 'help' && helpTab.factors === 7 && helpTab.notes === 3, `la pestaña Cómo se calcula explica los 7 factores y 3 notas (${helpTab.factors}/${helpTab.notes})`);
    await shot('13b-pc-help');
    await evaluate('go("home")');
    await sleep(400);
    const banner = JSON.parse(await evaluate('JSON.stringify({ text: (document.querySelector(".best-banner") || {}).innerText || "", hasFps: /≈ \\d+ fps/.test((document.querySelector(".best-banner") || {}).innerText || ""), factors: document.querySelectorAll(".best-banner .rf-chip").length })'));
    assert(banner.text.includes(bestName) && banner.hasFps, `Inicio muestra el banner del mejor port (${bestName}) con FPS estimados`);
    assert(banner.factors === 7, 'el banner de Inicio muestra el desglose de factores del mejor port');
    assert(/sin Frame Generation/.test(banner.text), 'el banner de Inicio aclara que los FPS son sin Frame Generation');

    console.log('11) Confirmación antes de lanzar');
    await evaluate('api("settings:save", { confirmLaunch: true })');
    await sleep(300);
    await evaluate('go("home")');
    await sleep(300);
    await evaluate('playPort("eco-test")');
    await waitFor('Boolean(document.querySelector(\'[data-modal-action="confirm"]\'))', 'modal de confirmación');
    await shot('24-confirm-launch');
    await evaluate('document.querySelector(\'[data-modal-action="close"]\').click()');
    await sleep(300);
    assert(await evaluate('S.activeRun === null'), 'al cancelar no se lanza nada');
    assert(await evaluate('!document.querySelector(".modal-backdrop")'), 'al cancelar se cierra el diálogo de confirmación');
    // Confirmar de verdad: el diálogo debe cerrarse y la sesión arrancar.
    const historyBeforeConfirm = await evaluate('S.history.length');
    await evaluate('playPort("eco-test")');
    await waitFor('Boolean(document.querySelector(\'[data-modal-action="confirm"]\'))', 'modal de confirmación (2)');
    await evaluate('document.querySelector(\'[data-modal-action="confirm"]\').click()');
    await waitFor('!document.querySelector(".modal-backdrop")', 'el diálogo se cierra al confirmar', 5000);
    await waitFor(`Boolean(S.activeRun && S.activeRun.portId === "eco-test") || S.history.length > ${historyBeforeConfirm}`, 'Eco Test lanzado tras confirmar', 8000);
    await waitFor(`S.activeRun === null && S.history.length > ${historyBeforeConfirm}`, 'Eco Test terminado tras confirmar', 10000);
    assert(true, 'confirmar el lanzamiento cierra el diálogo y arranca la sesión');
    await evaluate('api("settings:save", { confirmLaunch: false })');

    console.log('11b) Horas jugadas por port, actualizaciones automáticas, notas y actualizar VODKA');
    // Formato de horas jugadas (función pura de la interfaz)
    const fmtChecks = JSON.parse(await evaluate('JSON.stringify({ h: fmtPlaytime(5400), m: fmtPlaytime(90), z: fmtPlaytime(0), h2: fmtPlaytime(7200) })'));
    assert(fmtChecks.h === '1 h 30 min' && fmtChecks.m === '1 min' && fmtChecks.z === '0 min' && fmtChecks.h2 === '2 h', `formato de tiempo jugado: ${JSON.stringify(fmtChecks)}`);
    // Playtime acumulado por port en el backend y visible en la interfaz
    const ptState = JSON.parse(await evaluate('JSON.stringify({ stats: S.stats.playtime, history: S.history.map((h) => ({ portId: h.portId, status: h.status, durationSec: h.durationSec, recorded: Boolean(h.playtimeRecorded) })) })'));
    assert(ptState.stats && ptState.stats['eco-test'] && ptState.stats['eco-test'].sessions >= 1, `playtime de Eco Test: ${JSON.stringify(ptState.stats['eco-test'])}`);
    assert(ptState.stats['largo-test'] && ptState.stats['largo-test'].sessions >= 1, `playtime de Largo Test: ${JSON.stringify(ptState.stats['largo-test'])}`);
    assert(ptState.history.filter((h) => h.status !== 'running').every((h) => h.recorded === true), 'las sesiones terminadas quedan contadas en el tiempo jugado');
    await evaluate('go("home")');
    await sleep(350);
    const homePlay = JSON.parse(await evaluate(`JSON.stringify({
      rows: document.querySelectorAll('.playtime-list .playtime-row').length,
      visibleRows: [...document.querySelectorAll('.playtime-list .playtime-row')].filter((r) => !r.hidden).length,
      toggle: (document.querySelector('[data-action="home-toggle-playtime"]') || {}).textContent || '',
      hasBottom: Boolean(document.querySelector('.home-bottom .home-pv-card') && document.querySelector('.home-bottom .home-side')),
      largoRow: (() => { const rows = [...document.querySelectorAll('.playtime-list .playtime-row')]; const r = rows.find((x) => x.querySelector('.playtime-name').textContent === 'Largo Test'); return r ? r.textContent.replace(/\\s+/g, ' ').trim() : ''; })(),
      cardTag: (document.querySelector('.port-card[data-port-id="eco-test"] .playtime-tag') || {}).textContent || '',
      banner: (document.querySelector('.updates-banner') || {}).innerText || '',
      cardBadge: Boolean(document.querySelector('.port-card[data-port-id="vodka"] .badge.update')),
      cardUpdateBtn: Boolean(document.querySelector('.port-card[data-port-id="vodka"] [data-action="update-port"]')),
    })`));
    assert(homePlay.rows === portCount + 2, `el resumen de Inicio lista las horas de los ${homePlay.rows} ports`);
    assert(homePlay.hasBottom && homePlay.visibleRows < homePlay.rows && /Ver todos/.test(homePlay.toggle), `Inicio muestra primero los ports con horas (${homePlay.visibleRows} de ${homePlay.rows}) y permite desplegar el resto`);
    assert(/Largo Test/.test(homePlay.largoRow) && /jugadas|min|s/.test(homePlay.largoRow), `horas jugadas de Largo Test visibles: ${homePlay.largoRow}`);
    assert(homePlay.cardTag.trim().length > 0, `la tarjeta de Eco Test muestra su tiempo jugado: ${homePlay.cardTag.trim()}`);
    assert(/VODKA/.test(homePlay.banner) && /9\.9\.9/.test(homePlay.banner), `Inicio avisa de la nueva versión de VODKA: ${homePlay.banner.replace(/\\s+/g, ' ').slice(0, 140)}`);
    assert(homePlay.cardBadge && homePlay.cardUpdateBtn, 'la tarjeta de VODKA marca la versión nueva y ofrece Actualizar');
    await evaluate('document.querySelector(\'[data-action="home-toggle-playtime"]\').click()');
    await sleep(200);
    const homeExpandedUi = JSON.parse(await evaluate(`JSON.stringify({ visibleRows: [...document.querySelectorAll('.playtime-list .playtime-row')].filter((r) => !r.hidden).length, total: document.querySelectorAll('.playtime-list .playtime-row').length, label: (document.querySelector('[data-action="home-toggle-playtime"]') || {}).textContent || '' })`));
    assert(homeExpandedUi.visibleRows === homeExpandedUi.total && /Solo con horas/.test(homeExpandedUi.label), `«Ver todos» despliega las horas de los ${homeExpandedUi.total} ports`);
    await evaluate('document.querySelector(\'[data-action="home-toggle-playtime"]\').click()');
    await sleep(200);
    await shot('30-home-updates');
    const recentSession = JSON.parse(await evaluate('JSON.stringify(S.history[0] ? { id: S.history[0].id, portId: S.history[0].portId } : null)'));
    if (recentSession) {
      await evaluate(`document.querySelector('.mini-session[data-id="${recentSession.id}"]').click()`);
      await waitFor(`UI.view === "history" && UI.selectedRunId === ${JSON.stringify(recentSession.id)}`, 'sesión reciente abierta en Historial', 4000);
      const recentOpened = JSON.parse(await evaluate(`JSON.stringify({ view: UI.view, selected: Boolean(document.querySelector('.session-row.selected')), filter: UI.history.filter })`));
      assert(recentOpened.view === 'history' && recentOpened.selected && recentOpened.filter === 'all', 'pulsar una sesión reciente en Inicio abre Historial con esa sesión seleccionada');
      await evaluate('go("home")');
      await sleep(250);
    }

    await evaluate('go("ports")');
    await waitFor('Boolean(document.querySelector("#updates-bar.has-updates"))', 'barra de actualizaciones disponible en Mis ports', 8000);
    const portsUpd = JSON.parse(await evaluate(`JSON.stringify({
      checkBtn: Boolean(document.querySelector('[data-action="check-updates"]')),
      bar: (document.getElementById('updates-bar') || {}).innerText || '',
      vodkaRow: (() => { const rows = [...document.querySelectorAll('.port-row')]; const r = rows.find((x) => x.querySelector('.port-row-name') && x.querySelector('.port-row-name').textContent === 'VODKA'); return r ? r.innerText : ''; })(),
      vodkaPlaytime: (() => { const rows = [...document.querySelectorAll('.port-row')]; const r = rows.find((x) => x.querySelector('.port-row-name') && x.querySelector('.port-row-name').textContent === 'Largo Test'); return r && r.querySelector('.port-row-playtime') ? r.querySelector('.port-row-playtime').innerText.replace(/\\s+/g, ' ').trim() : ''; })(),
      showBtn: Boolean(document.querySelector('.port-row [data-action="show-update"][data-id="vodka"]')),
    })`));
    assert(portsUpd.checkBtn, 'Mis ports tiene el botón «Buscar actualizaciones»');
    assert(/actualización disponible/i.test(portsUpd.bar) && /VODKA/.test(portsUpd.bar), `barra de actualizaciones: ${portsUpd.bar.replace(/\\s+/g, ' ').slice(0, 160)}`);
    assert(/Nueva versión v9\.9\.9/.test(portsUpd.vodkaRow) && /Actualizar/.test(portsUpd.vodkaRow), 'la fila de VODKA marca la nueva versión y el botón Actualizar');
    assert(/jugadas/.test(portsUpd.vodkaPlaytime), `la fila de Largo Test muestra las horas jugadas: ${portsUpd.vodkaPlaytime}`);
    assert(portsUpd.showBtn, 'la fila de VODKA tiene botón para ver las novedades');
    await shot('31-ports-updates');

    // Modal de novedades: se abre con el texto original y se traduce solo al español
    const translateCallsBefore = mock.state.translateCalls;
    await evaluate('document.querySelector(\'.port-row [data-action="show-update"][data-id="vodka"]\').click()');
    await waitFor('Boolean(document.querySelector(".modal.update-modal"))', 'modal de novedades abierto', 8000);
    const originalNotes = await evaluate('(document.querySelector(".update-modal .release-notes") || {}).innerText || ""');
    assert(/Performance improvements/.test(originalNotes), 'el modal muestra al instante las notas originales mientras se traducen');
    await waitFor('Boolean(document.querySelector(\'.notes-status [data-action="update-notes-original"]\'))', 'notas traducidas al español', 10000);
    assert(mock.state.translateCalls > translateCallsBefore, 'la traducción se pide al traductor automáticamente');
    const notesModal = JSON.parse(await evaluate(`JSON.stringify({
      title: (document.querySelector('.update-modal h3') || {}).textContent || '',
      versions: (document.querySelector('.update-modal .update-versions') || {}).innerText.replace(/\\s+/g, ' ').trim(),
      notesText: (document.querySelector('.update-modal .release-notes') || {}).innerText || '',
      notesHtml: (document.querySelector('.update-modal .release-notes') || {}).innerHTML || '',
      status: (document.querySelector('.notes-status') || {}).innerText || '',
      hasUpdateBtn: Boolean(document.querySelector('.modal-foot [data-action="update-port"][data-id="vodka"]')),
      updateBtnLabel: (document.querySelector('.modal-foot [data-action="update-port"]') || {}).textContent || '',
      links: document.querySelectorAll('.release-notes .notes-link').length,
    })`));
    assert(/Novedades de VODKA/.test(notesModal.title), `título del modal: ${notesModal.title}`);
    assert(/Instalada/i.test(notesModal.versions) && /v0\.\d+\.\d+/.test(notesModal.versions) && /9\.9\.9/.test(notesModal.versions) && /Última publicada/i.test(notesModal.versions), `versiones en el modal: ${notesModal.versions}`);
    assert(/Mejoras de rendimiento/.test(notesModal.notesText) && /en la ciudad/.test(notesModal.notesText) && /Correcciones de tirones/.test(notesModal.notesText) && /Reinicia el port/.test(notesModal.notesText) && /Usa/.test(notesModal.notesText) && !/Performance improvements/.test(notesModal.notesText), `las notas se muestran traducidas al español: ${notesModal.notesText.slice(0, 160)}`);
    assert(/<strong>Mejoras de rendimiento<\/strong>/.test(notesModal.notesHtml) && /<code>DLSS Quality<\/code>/.test(notesModal.notesHtml) && /<ol/.test(notesModal.notesHtml) && notesModal.links >= 1, 'la traducción conserva el Markdown (negrita, código, lista ordenada y enlace)');
    assert(/traducidas automáticamente al español/i.test(notesModal.status), `el modal indica que las notas están traducidas: ${notesModal.status}`);
    assert(notesModal.hasUpdateBtn && /Actualizar a v9\.9\.9/.test(notesModal.updateBtnLabel), `el modal ofrece actualizar: ${notesModal.updateBtnLabel}`);
    await shot('32-update-notes');
    // Ver original y volver a la traducción
    await evaluate('document.querySelector(\'.notes-status [data-action="update-notes-original"]\').click()');
    await waitFor('Boolean(document.querySelector(\'.notes-status [data-action="update-notes-translated"]\'))', 'botón para volver a la traducción', 4000);
    const originalAgain = await evaluate('(document.querySelector(".update-modal .release-notes") || {}).innerText || ""');
    assert(/Performance improvements/.test(originalAgain) && /Restart the port/.test(originalAgain) && !/Mejoras de rendimiento/.test(originalAgain), 'el botón «Ver original» muestra las notas en inglés');
    await evaluate('document.querySelector(\'.notes-status [data-action="update-notes-translated"]\').click()');
    await waitFor('/Mejoras de rendimiento/.test((document.querySelector(".update-modal .release-notes") || {}).innerText || "")', 'vuelta a las notas traducidas', 4000);
    // Al reabrir el modal la traducción sale de la caché (sin otra petición al traductor)
    const callsAfterFirst = mock.state.translateCalls;
    await evaluate('document.querySelector(".modal-foot [data-modal-action=\\"close\\"]").click()');
    await sleep(250);
    await evaluate('document.querySelector(\'.port-row [data-action="show-update"][data-id="vodka"]\').click()');
    await waitFor('Boolean(document.querySelector(".modal.update-modal") && /Mejoras de rendimiento/.test((document.querySelector(".update-modal .release-notes") || {}).innerText || ""))', 'notas traducidas desde la caché al reabrir', 6000);
    assert(mock.state.translateCalls === callsAfterFirst, `reabrir el modal no vuelve a llamar al traductor (${callsAfterFirst} → ${mock.state.translateCalls})`);
    await evaluate('document.querySelector(".modal-foot [data-modal-action=\\"close\\"]").click()');
    await sleep(250);

    // Botón «Buscar actualizaciones»: segunda consulta con ETag → 304 y sin duplicar avisos
    const reqBefore = mock.state.log.filter((e) => e.path === '/repos/skuza-oss/vodka/releases/latest').length;
    await evaluate('document.querySelector(\'[data-action="check-updates"]\').click()');
    const deadlineCheck = Date.now() + 10000;
    while (mock.state.log.filter((e) => e.path === '/repos/skuza-oss/vodka/releases/latest').length <= reqBefore && Date.now() < deadlineCheck) await sleep(100);
    await waitFor('Boolean(S.updates && S.updates.checking === false) && !UI.busy.has("updates")', 'comprobación manual terminada', 10000);
    await sleep(350);
    const reqs = mock.state.log.filter((e) => e.path === '/repos/skuza-oss/vodka/releases/latest');
    assert(reqs.length === reqBefore + 1, `Buscar actualizaciones consulta GitHub (${reqBefore} → ${reqs.length})`);
    assert(reqs[reqs.length - 1].inm === 'W/"mock-vodka-1"', `la segunda consulta es condicional con ETag (${reqs[reqs.length - 1].inm})`);
    const afterManual = await evaluate('(document.getElementById("updates-bar") || {}).innerText || ""');
    assert(/VODKA/.test(afterManual), 'tras buscar de nuevo, VODKA sigue marcado con su actualización pendiente');

    // Actualizar VODKA desde la fila de Mis ports (descarga, SHA-256, zip y reemplazo)
    await evaluate('document.querySelector(\'.port-row [data-action="update-port"][data-id="vodka"]\').click()');
    // La barra de progreso global aparece al instante y se mantiene al cambiar de apartado.
    await sleep(30);
    const dockOnPorts = JSON.parse(await evaluate(`JSON.stringify({ installing: [...UI.installing], visible: !document.getElementById('install-dock').hidden, text: (document.getElementById('install-dock') || {}).innerText || '', hasBodyClass: document.body.classList.contains('has-install-dock') })`));
    assert(dockOnPorts.installing.includes('vodka'), 'la actualización arranca en segundo plano');
    assert(dockOnPorts.visible && /VODKA/.test(dockOnPorts.text) && dockOnPorts.hasBodyClass, 'la barra de progreso global aparece al instalar o actualizar');
    await evaluate('go("settings")');
    await sleep(120);
    const dockSettings = JSON.parse(await evaluate(`JSON.stringify({ view: UI.view, installing: UI.installing.has('vodka'), visible: !document.getElementById('install-dock').hidden, text: (document.getElementById('install-dock') || {}).innerText || '' })`));
    assert(dockSettings.view === 'settings' && dockSettings.visible && /VODKA/.test(dockSettings.text), 'el progreso sigue visible en Ajustes mientras se instala');
    await shot('34-dock-settings');
    await evaluate('go("ports")');
    await waitFor('Boolean(portById("vodka") && portById("vodka").installed && portById("vodka").installedVersion === "v9.9.9" && portById("vodka").folder.indexOf("ports") >= 0 && !portById("vodka").update.updateAvailable)', 'VODKA actualizado a v9.9.9', 45000);
    await sleep(250);
    const dockAfter = JSON.parse(await evaluate(`JSON.stringify({ hidden: document.getElementById('install-dock').hidden, hasClass: document.body.classList.contains('has-install-dock'), installing: UI.installing.size })`));
    assert(dockAfter.hidden && !dockAfter.hasClass && dockAfter.installing === 0, 'la barra de progreso global desaparece al terminar la instalación');
    const updated = JSON.parse(await evaluate('JSON.stringify({ port: portById("vodka"), achieve: portById("vodka").installedFrom, hasRow: document.querySelectorAll(".port-row").length > 0 })'));
    assert(fs.existsSync(path.join(dataDir, 'ports', 'vodka', 'vodka.exe')), 'el zip descargado se extrajo en la carpeta de ports de Paddock');
    const mockRuntime = path.join(dataDir, 'ports', 'vodka', 'mock-runtime.txt');
    assert(fs.existsSync(mockRuntime), 'tras instalar se ejecutó el script oficial de componentes (runtimes) del paquete');
    const runtimeComponents = fs.readFileSync(mockRuntime, 'utf8');
    assert(/D3D12/.test(runtimeComponents) && /DLSS/.test(runtimeComponents) && /FSR/.test(runtimeComponents) && /SDL3/.test(runtimeComponents), `el script de componentes recibe la lista necesaria: ${runtimeComponents.slice(0, 120)}`);
    assert(updated.port.folder.startsWith(dataDir) && updated.port.update.currentVersion === '9.9.9' && updated.port.update.versionKnown === true, `VODKA queda en ${updated.port.folder} con versión ${updated.port.update.currentVersion}`);
    assert(updated.port.installedVersion === 'v9.9.9' && updated.achieve && /^[0-9a-f]{64}$/.test(updated.achieve.sha256), 'la actualización guarda la versión y el SHA-256 verificado');
    assert(updated.achieve.scan && (updated.achieve.scan.defender === 'clean' || updated.achieve.scan.defender === 'unavailable'), 'la actualización guarda el resultado del filtro de seguridad (Defender)');
    assert(updated.port.update.notesAvailable === true && updated.port.update.latestName === 'VODKA v9.9.9 (prueba)', 'tras actualizar se conservan las notas y el nombre del release');
    const updatedNotes = JSON.parse(await evaluate('api("updates:notes", { portId: "vodka" }).then((r) => JSON.stringify({ ok: r.ok, notes: r.notes, translatedNotes: r.translatedNotes, latestVersion: r.latestVersion, updateAvailable: r.updateAvailable }))'));
    assert(updatedNotes.ok && /Performance improvements/.test(updatedNotes.notes) && updatedNotes.latestVersion === '9.9.9' && updatedNotes.updateAvailable === false, `las novedades del release siguen disponibles tras actualizar sin volver a consultar GitHub: ${JSON.stringify(updatedNotes).slice(0, 300)}`);
    assert(/Mejoras de rendimiento/.test(updatedNotes.translatedNotes || ''), 'la traducción guardada de las notas se conserva tras actualizar');
    await waitFor('Boolean(document.getElementById("updates-bar") && document.getElementById("updates-bar").classList.contains("ok"))', 'barra de actualizaciones al día tras actualizar', 8000);
    const afterUpdate = await evaluate('(document.getElementById("updates-bar") || {}).innerText || ""');
    assert(/al día/i.test(afterUpdate), `tras actualizar, la barra indica que está al día: ${afterUpdate.replace(/\\s+/g, ' ').slice(0, 140)}`);
    await shot('33-ports-updated');

    // El tiempo jugado por port sobrevive al borrado del historial
    const beforeClear = JSON.parse(await evaluate('JSON.stringify({ totalRuns: S.stats.totalRuns, totalSeconds: S.stats.totalSeconds, eco: S.stats.playtime["eco-test"], largo: S.stats.playtime["largo-test"] })'));
    await evaluate('api("history:clear")');
    const afterClear = JSON.parse(await evaluate('(async () => { S = await api("app:getState"); return JSON.stringify({ history: S.history.length, stats: S.stats }); })()'));
    assert(afterClear.history === 0, 'el historial se vacía al borrarlo');
    assert(afterClear.stats.totalRuns === beforeClear.totalRuns && afterClear.stats.totalRuns >= 3, `las sesiones totales se conservan tras borrar el historial (${beforeClear.totalRuns} → ${afterClear.stats.totalRuns})`);
    assert(afterClear.stats.totalSeconds === beforeClear.totalSeconds && afterClear.stats.playtime['eco-test'].sessions === beforeClear.eco.sessions && afterClear.stats.playtime['largo-test'].seconds === beforeClear.largo.seconds, 'el tiempo jugado por port se conserva tras borrar el historial');
    await evaluate('go("home")');
    await sleep(300);
    const homeAfterClear = JSON.parse(await evaluate('JSON.stringify({ total: (document.querySelector(".stat-grid .stat-value") || {}).textContent || "", rows: document.querySelectorAll(".playtime-list .playtime-row").length })'));
    assert(/^\d+$/.test(homeAfterClear.total.trim()) && Number(homeAfterClear.total) >= 3 && homeAfterClear.rows === portCount + 2, `Inicio sigue mostrando las sesiones y horas por port tras borrar el historial (${homeAfterClear.total.trim()} sesiones, ${homeAfterClear.rows} ports)`);

    if (WITH_INSTALL) {
      console.log('12) Descargar e instalar VODKA desde GitHub (verificando SHA-256)');
      const res = await evaluate('api("catalog:install", { id: "vodka" })');
      assert(res && res.ok && res.result && res.result.version, `instalado ${res.result && res.result.version}`);
      const v = JSON.parse(await evaluate('JSON.stringify(portById("vodka"))'));
      assert(v.folder.startsWith(dataDir) && fs.existsSync(v.exePath), `VODKA quedó en ${v.folder}`);
      assert(/^[0-9a-f]{64}$/.test(v.installedFrom.sha256), `SHA-256 verificado: ${v.installedFrom.sha256.slice(0, 16)}…`);
      await evaluate('go("catalog")');
      await shot('25-catalog-installed');
    }

    console.log('13) Catálogo: desinstalar un port desde la fila del Catálogo');
    const justcityDir = path.join(dataDir, 'ports', 'justcity');
    fs.mkdirSync(justcityDir, { recursive: true });
    fs.writeFileSync(path.join(justcityDir, 'JustCity.exe'), 'fake');
    await evaluate(`api("ports:save", { id: "justcity", name: "JustCity", folder: ${JSON.stringify(justcityDir)}, exe: "JustCity.exe" })`);
    await waitFor('Boolean(S && portById("justcity") && portById("justcity").installed === true)', 'JustCity instalado en la carpeta de ports de prueba', 8000);
    await evaluate('go("ports")');
    await sleep(300);
    assert(await evaluate('Boolean(document.querySelector(\'.port-row [data-action="uninstall-port"][data-id="justcity"]\'))'), 'Mis ports ofrece Desinstalar en la fila del port instalado');
    assert(await evaluate('Boolean(document.querySelector(\'.port-row [data-action="play"][data-id="justcity"]\'))'), 'la fila de Mis ports ofrece Jugar');
    await evaluate('go("catalog")');
    await sleep(300);
    const uninstallCheck = JSON.parse(await evaluate(`JSON.stringify({
      installedBtn: Boolean(document.querySelector('.catalog-card[data-catalog-id="justcity"] [data-action="uninstall-port"]')),
      playBtn: Boolean(document.querySelector('.catalog-card[data-catalog-id="justcity"] [data-action="play"]')),
    })`));
    assert(uninstallCheck.installedBtn && uninstallCheck.playBtn, 'la fila de un port instalado ofrece Jugar y Desinstalar');
    await evaluate(`document.querySelector('.catalog-card[data-catalog-id="justcity"] [data-action="uninstall-port"]').click()`);
    await waitFor('Boolean(UI.modal && UI.modal.type === "confirm" && /Desinstalar JustCity/.test((document.querySelector("#modal-root .modal-head h3") || {}).textContent || ""))', 'confirmación de desinstalación');
    await evaluate(`document.querySelector('#modal-root [data-modal-action="confirm"]').click()`);
    await waitFor('Boolean(S && portById("justcity") && portById("justcity").installed === false)', 'JustCity desinstalado en el estado', 10000);
    await waitFor(`Boolean(document.querySelector('.catalog-card[data-catalog-id="justcity"] [data-action="install-port"]'))`, 'el Catálogo vuelve a ofrecer Instalar', 5000);
    assert(!fs.existsSync(justcityDir), 'la carpeta del port descargado se borró');
    const afterUninstall = JSON.parse(await evaluate(`JSON.stringify({ installBtn: Boolean(document.querySelector('.catalog-card[data-catalog-id="justcity"] [data-action="install-port"]')), uninstallBtn: Boolean(document.querySelector('.catalog-card[data-catalog-id="justcity"] [data-action="uninstall-port"]')) })`));
    assert(afterUninstall.installBtn && !afterUninstall.uninstallBtn, 'tras desinstalar desaparece el botón Desinstalar y queda Instalar');
    await evaluate('go("ports")');
    await sleep(300);
    assert(!(await evaluate('Boolean(document.querySelector(\'.port-row [data-action="uninstall-port"][data-id="justcity"]\'))')), 'tras desinstalar, Mis ports ya no ofrece Desinstalar para ese port');

    console.log('14) Progreso (PortWatch): resumen, navegación lateral y filtros de GPU');
    await evaluate('UI.portwatch = { source: "all", vendor: "all" }; go("portwatch")');
    await sleep(350);
    const pwUi = JSON.parse(await evaluate(`JSON.stringify({
      stats: document.querySelectorAll('.pwx-stat').length,
      nav: [...document.querySelectorAll('.pwx-nav-item')].map((b) => b.dataset.value),
      activeNav: (document.querySelector('.pwx-nav-item.active') || {}).dataset.value || '',
      cards: document.querySelectorAll('.pwx-card').length,
      expected: S.portwatch.entries.length,
      statsTop: Boolean(document.querySelector('.pwx-stat.is-top')),
      overflowX: document.getElementById('main').scrollWidth > document.getElementById('main').clientWidth + 2,
    })`));
    assert(pwUi.stats === 5 && pwUi.statsTop && JSON.stringify(pwUi.nav) === JSON.stringify(['all', 'lab', 'vi', 'none']) && pwUi.activeNav === 'all' && pwUi.cards === pwUi.expected && pwUi.cards >= 20 && !pwUi.overflowX, `Progreso muestra ${pwUi.stats} indicadores, ${pwUi.nav.length} orígenes y los ${pwUi.cards} ports sin desbordar`);
    await evaluate('document.querySelector(\'[data-action="pw-filter"][data-group="source"][data-value="vi"]\').click()');
    await sleep(250);
    const pwViUi = JSON.parse(await evaluate(`JSON.stringify({
      activeNav: (document.querySelector('.pwx-nav-item.active') || {}).dataset.value || '',
      cards: document.querySelectorAll('.pwx-card').length,
      expected: S.portwatch.entries.filter((e) => e.source === 'vi').length,
      sections: [...document.querySelectorAll('.pwx-section-title')].map((e) => e.textContent.trim()),
    })`));
    assert(pwViUi.activeNav === 'vi' && pwViUi.cards === pwViUi.expected && JSON.stringify(pwViUi.sections) === JSON.stringify(['PortWatch VI']), `el origen «PortWatch VI» deja los ${pwViUi.cards} ports de esa fuente`);
    await evaluate('document.querySelector(\'[data-action="pw-filter"][data-group="vendor"][data-value="nvidia"]\').click()');
    await sleep(250);
    const pwGpuUi = JSON.parse(await evaluate(`JSON.stringify({
      activeGpu: (document.querySelector('.pwx-gpu .pw-pill.active') || {}).dataset.value || '',
      cards: document.querySelectorAll('.pwx-card').length,
      expected: S.portwatch.entries.filter((e) => e.source === 'vi' && pwVendorList(e).includes('nvidia')).length,
      result: (document.querySelector('.pwx-result-count') || {}).textContent || '',
    })`));
    assert(pwGpuUi.activeGpu === 'nvidia' && pwGpuUi.cards === pwGpuUi.expected && pwGpuUi.result.includes(`${pwGpuUi.cards} de ${pwUi.expected}`), `el filtro de GPU se combina con el origen (${pwGpuUi.cards} de ${pwUi.expected})`);
    await evaluate('UI.portwatch = { source: "all", vendor: "all" }; go("home")');

    console.log('15) Mods: pestañas, selector de ports instalados y seguridad');
    await evaluate(`(() => {
      const mkPort = (portId, name, installed, modsCount, enabledCount) => ({ portId, name, catalogId: portId, installed, modsCount, enabledCount, detectedCount: 0, icon: '', monogram: name.slice(0, 1), colors: ['#f97316', '#fb923c'] });
      const mod = { id: 'test-mod', name: 'Mod de prueba', author: 'Autor', summary: 'Un mod de prueba para la interfaz.', categories: ['gameplay'], kind: 'mod', version: '1.0', size: 2048, installable: true, fit: { fit: 'works' }, requires: [], installed: null, updateAvailable: false };
      UI.mods.data = {
        ports: [mkPort('vodka', 'VODKA', true, 1, 1), mkPort('leila', 'Leila', true, 0, 0), mkPort('larp', 'LARP', false, 0, 0)],
        selectedPortId: 'vodka',
        selected: { portId: 'vodka', name: 'VODKA', installed: true, modsDir: 'D:/Paddock/ports/vodka/mods', buildId: 'vodka', buildName: 'VODKA', generic: false, nativeLoader: true, warnings: [], otherInstall: null,
          installed: [{ key: 'p:test', id: 'test-mod', source: 'local', name: 'Mod de prueba', author: 'Autor', version: '1.0', kind: 'mod', enabled: true, requires: [], files: 2, bytes: 2048, scan: { defender: 'clean' } }],
          detected: [] },
        index: { available: true, count: 1, fetchedAt: '2026-12-17T10:00:00.000Z', stale: false, error: '' },
        scan: { defender: true, defenderLabel: 'Windows Defender disponible' },
      };
      UI.mods.portId = 'vodka'; UI.mods.tab = 'installed'; UI.mods.query = ''; UI.mods.category = 'all';
      UI.mods.library = { ok: true, total: 1, fetchedAt: '2026-12-17T10:00:00.000Z', mods: [mod] };
      UI.mods.libraryFor = 'vodka'; UI.mods.libLoading = false; UI.mods.libError = null; UI.mods.busy = null;
      UI.view = 'mods'; UI.keepScroll = false; render();
    })()`);
    await sleep(250);
    const modsUi = JSON.parse(await evaluate(`JSON.stringify({
      tabs: [...document.querySelectorAll('.mods-view-tabs [data-action="mods-tab"]')].map((b) => b.dataset.tab),
      active: (document.querySelector('.mods-view-tabs .view-tab.active') || {}).dataset.tab || '',
      visible: [...document.querySelectorAll('[data-mods-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.modsPanel),
      picker: [...document.querySelectorAll('.mods-port-picker .mods-port')].map((b) => b.dataset.id),
      installedCount: document.querySelectorAll('[data-mods-panel="installed"] .mod-item:not(.detected-item)').length,
      hasAdd: Boolean(document.querySelector('[data-mods-panel="installed"] [data-action="mods-add-local"]')),
      hasFootnote: Boolean(document.querySelector('.mods-footnote')),
    })`));
    assert(JSON.stringify(modsUi.tabs) === JSON.stringify(['installed', 'library', 'security']), `Mods tiene 3 secciones ordenadas (${modsUi.tabs.join(', ')})`);
    assert(modsUi.active === 'installed' && modsUi.visible.join(',') === 'installed' && modsUi.installedCount === 1 && modsUi.hasAdd && modsUi.hasFootnote, 'Mods abre en Instalados con los mods del port y sus acciones');
    assert(JSON.stringify(modsUi.picker) === JSON.stringify(['vodka', 'leila']), `el selector de port solo muestra los instalados (${modsUi.picker.join(', ')})`);
    await evaluate('document.querySelector(\'[data-action="mods-tab"][data-tab="security"]\').click()');
    await sleep(200);
    const modsSecUi = JSON.parse(await evaluate(`JSON.stringify({
      active: (document.querySelector('.mods-view-tabs .view-tab.active') || {}).dataset.tab || '',
      visible: [...document.querySelectorAll('[data-mods-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.modsPanel),
      points: document.querySelectorAll('[data-mods-panel="security"] .mods-security-list span').length,
      status: (document.querySelector('[data-mods-panel="security"] .mods-status-row') || {}).innerText || '',
      picker: Boolean(document.querySelector('.mods-port-bar')),
      notes: document.querySelectorAll('.mods-footnote').length,
    })`));
    assert(modsSecUi.active === 'security' && modsSecUi.visible.join(',') === 'security' && modsSecUi.points === 4 && /Defender/.test(modsSecUi.status) && !modsSecUi.picker && modsSecUi.notes === 1, 'Seguridad reúne el filtro, el estado de la biblioteca y el antivirus');
    await evaluate('document.querySelector(\'[data-action="mods-tab"][data-tab="library"]\').click()');
    await sleep(250);
    const modsLibUi = JSON.parse(await evaluate(`JSON.stringify({
      active: (document.querySelector('.mods-view-tabs .view-tab.active') || {}).dataset.tab || '',
      visible: [...document.querySelectorAll('[data-mods-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.modsPanel),
      cards: document.querySelectorAll('#mods-library-list .mod-card').length,
      picker: Boolean(document.querySelector('.mods-port-bar')),
    })`));
    assert(modsLibUi.active === 'library' && modsLibUi.visible.join(',') === 'library' && modsLibUi.cards === 1 && modsLibUi.picker, 'Biblioteca comunitaria muestra el catálogo del port seleccionado');
    await evaluate('UI.mods.data = null; UI.mods.library = null; UI.mods.libraryFor = null; UI.mods.tab = "installed"; go("home")');
    await sleep(200);

    consumeEvents();
    if (errors.length) {
      console.log('ERRORES DE CONSOLA:');
      for (const e of errors) console.log('  ' + e);
      throw new Error('Hubo errores de consola durante la prueba');
    }
    console.log('\nE2E OK: todas las comprobaciones pasaron.');
  } finally {
    try { if (cdp) cdp.close(); } catch { /* ignorar */ }
    try {
      if (child && child.pid) execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch { /* ya cerrado */ }
    try { mock.server.close(); } catch { /* ignorar */ }
    await sleep(700);
    for (const dir of [mock.root, dataDir, ecoDir, largoDir, userDataDir]) {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
          if (!fs.existsSync(dir)) break;
          fs.rmSync(dir, { recursive: true, force: true });
          break;
        } catch {
          await sleep(350);
        }
      }
    }
  }
}

main().catch((err) => {
  console.error('\n' + err.message);
  process.exit(1);
});
