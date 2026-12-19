'use strict';

/**
 * Arnés de desarrollo: abre la app con depuración remota (CDP), recorre las
 * vistas y guarda capturas en .shots/. No forma parte de la app empaquetada.
 *
 * Uso: node scripts/shots.js [carpeta_salida]
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const APP_DIR = path.join(__dirname, '..');
const OUT = path.resolve(process.argv[2] || path.join(APP_DIR, '.shots'));
const PORT = 9333 + Math.floor(Math.random() * 400);
const ELECTRON = path.join(APP_DIR, 'node_modules', 'electron', 'dist', 'electron.exe');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function getTarget() {
  for (let i = 0; i < 80; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && /index\.html/.test(t.url));
      if (page) return page;
    } catch {
      /* aún no está listo */
    }
    await sleep(250);
  }
  throw new Error('No se encontró la página de Electron en el puerto de depuración');
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          const id = nextId++;
          return new Promise((res, rej) => {
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        onEvent(fn) {
          ws.addEventListener('message', (event) => {
            const msg = JSON.parse(event.data);
            if (msg.method) fn(msg);
          });
        },
        close() { ws.close(); },
      });
    });
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });
    ws.addEventListener('error', reject);
  });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const useReal = process.argv.includes('--real');
  const dataDir = useReal ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-shots-'));
  const env = { ...process.env };
  if (dataDir) {
    env.PADDOCK_DATA_DIR = dataDir;
  env.PADDOCK_NO_PORTWATCH_FETCH = '1';
    // Las capturas con perfil temporal no consultan GitHub (salvo que se pida).
    if (process.env.PADDOCK_SHOTS_UPDATES !== '1') env.PADDOCK_NO_UPDATE_CHECK = '1';
    // Semilla opcional: copia un config.json (p. ej. con ports instalados de ejemplo)
    // al perfil temporal para que las capturas muestren una app "en uso".
    if (process.env.PADDOCK_SHOTS_CONFIG) {
      fs.copyFileSync(process.env.PADDOCK_SHOTS_CONFIG, path.join(dataDir, 'config.json'));
    }
  } else delete env.PADDOCK_DATA_DIR;

  const packagedExe = process.env.PADDOCK_EXE;
  // Perfil propio de Chromium para no chocar con la app real abierta.
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-shots-ud-'));
  const child = packagedExe
    ? spawn(packagedExe, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`], { cwd: path.dirname(packagedExe), env, stdio: 'ignore', windowsHide: false })
    : spawn(ELECTRON, ['.', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`], { cwd: APP_DIR, env, stdio: 'ignore', windowsHide: false });

  const errors = [];
  let cdp;
  try {
    const target = await getTarget();
    cdp = await connect(target.webSocketDebuggerUrl);
    cdp.onEvent((msg) => {
      if (msg.method === 'Runtime.exceptionThrown') {
        errors.push(`EXCEPTION: ${msg.params.exceptionDetails.text} ${msg.params.exceptionDetails.exception && msg.params.exceptionDetails.exception.description || ''}`);
      }
      if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
        errors.push(`CONSOLE.${msg.params.type}: ${msg.params.args.map((a) => a.value || a.description || '').join(' ')}`);
      }
    });
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    const evaluate = async (expression) => {
      const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (res.exceptionDetails) throw new Error(`evaluate falló: ${res.exceptionDetails.text} ${res.exceptionDetails.exception && res.exceptionDetails.exception.description || ''}`);
      return res.result.value;
    };
    const shot = async (name) => {
      await sleep(450);
      const res = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const file = path.join(OUT, `${name}.png`);
      fs.writeFileSync(file, Buffer.from(res.data, 'base64'));
      console.log(`captura: ${file}`);
    };
    const scrollToEl = async (selector, offset = 0) => evaluate(`(() => {
      const m = document.getElementById('main');
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!m || !el) return false;
      const r = el.getBoundingClientRect();
      const mr = m.getBoundingClientRect();
      m.scrollTop += r.top - mr.top + ${offset};
      return true;
    })()`);
    const waitReady = async () => {
      for (let i = 0; i < 60; i += 1) {
        const ready = await evaluate('Boolean(window.paddock && typeof S !== "undefined" && S && document.querySelector(".hero"))');
        if (ready) return;
        await sleep(250);
      }
      throw new Error('La interfaz no terminó de cargar');
    };

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1320, height: 860, deviceScaleFactor: 1, mobile: false }).catch(() => {});
    await waitReady();
    await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {});
    // Esperar a que termine el análisis del hardware (ranking y estimación de FPS).
    for (let i = 0; i < 60; i += 1) {
      const ready = await evaluate('Boolean(S.advisor && S.advisor.ready)');
      if (ready) break;
      await sleep(300);
    }
    await sleep(600);
    // Esperar a la comprobación automática de versiones (si está activada).
    if (env.PADDOCK_NO_UPDATE_CHECK !== '1') {
      for (let i = 0; i < 30; i += 1) {
        const done = await evaluate('Boolean(S.updates && S.updates.checkedAt && S.updates.checking === false)');
        if (done) break;
        await sleep(400);
      }
    }

    const mode = process.argv.find((a) => a.startsWith('--only='));
    const only = mode ? mode.slice('--only='.length).split(',') : null;
    const want = (name) => !only || only.includes(name);

    if (want('home')) await shot('01-home');
    if (want('ports')) {
      await evaluate('go("ports")');
      await shot('02-ports');
      await evaluate('document.getElementById("main").scrollTop = 430');
      await shot('02b-ports-rows');
      await evaluate('document.getElementById("main").scrollTop = 0');
    }
    if (want('catalog')) {
      await evaluate('go("catalog")');
      await shot('03-catalog');
    }
    if (want('mods')) {
      await evaluate('go("mods")');
      for (let i = 0; i < 80; i += 1) {
        const ready = await evaluate('Boolean(UI.mods.data && UI.mods.data.selected)');
        if (ready) break;
        await sleep(250);
      }
      await sleep(400);
      await evaluate('UI.mods.tab = "installed"; UI.keepScroll = true; render()');
      await shot('20-mods');
      await evaluate('document.querySelector(\'[data-action="mods-tab"][data-tab="library"]\').click()');
      for (let i = 0; i < 80; i += 1) {
        const ready = await evaluate('Boolean(!UI.mods.libLoading && (UI.mods.library || UI.mods.libError))');
        if (ready) break;
        await sleep(250);
      }
      await sleep(400);
      await shot('20b-mods-library');
      await evaluate('document.querySelector(\'[data-action="mods-tab"][data-tab="security"]\').click()');
      await shot('20c-mods-security');
      await evaluate('document.querySelector(\'[data-action="mods-tab"][data-tab="installed"]\').click()');
    }
    if (want('editor')) {
      await evaluate('go("home")');
      await sleep(200);
      await evaluate('openPortEditor("vodka")');
      await shot('04-editor-general');
      for (const [tab, name] of [['launch', '04b-editor-launch'], ['options', '04c-editor-options'], ['controls', '04h-editor-controls'], ['env', '04d-editor-env'], ['advanced', '04e-editor-advanced']]) {
        await evaluate(`setEditorTab("${tab}")`);
        await shot(name);
        if (tab === 'options') {
          await evaluate('document.getElementById("ed-body").scrollTop = 700');
          await shot('04c2-editor-options-upscaling');
          await evaluate('document.getElementById("ed-body").scrollTop = 99999');
          await shot('04c3-editor-options-end');
          await evaluate('document.getElementById("ed-body").scrollTop = 0');
        }
        if (tab === 'controls') {
          await evaluate('document.getElementById("ed-body").scrollTop = 640');
          await shot('04h2-editor-controls-buttons');
          await evaluate('document.getElementById("ed-body").scrollTop = 99999');
          await shot('04h3-editor-controls-native');
          await evaluate('document.getElementById("ed-body").scrollTop = 0');
        }
      }
      await evaluate('closeModal()');
      await evaluate('openPortEditor("revictory")');
      await sleep(200);
      await evaluate('setEditorTab("options"); document.querySelectorAll(".preset-details").forEach(d => d.open = true)');
      await shot('04f-editor-revictory');
      await evaluate('closeModal()');
      await evaluate('openPortEditor("darner")');
      await sleep(200);
      await evaluate('setEditorTab("options")');
      await shot('04g-editor-darner');
      await evaluate('closeModal()');
    }
    if (want('newport')) {
      await evaluate('go("ports")');
      await evaluate('openPortEditor(null)');
      await shot('05-newport');
      await evaluate('closeModal()');
    }
    if (want('history')) {
      await evaluate('go("history")');
      await sleep(350);
      await shot('06-history');
      await evaluate('document.querySelector(\'[data-action="history-filter"][data-filter="stopped"]\') && document.querySelector(\'[data-action="history-filter"][data-filter="stopped"]\').click()');
      await shot('06b-history-filter');
      await evaluate('document.querySelector(\'[data-action="history-filter"][data-filter="all"]\') && document.querySelector(\'[data-action="history-filter"][data-filter="all"]\').click()');
    }
    if (want('settings')) {
      await evaluate('go("settings")');
      await sleep(200);
      await shot('07-settings');
      await evaluate('selectSettingsSection("appearance")');
      await shot('07b-settings-appearance');
    }
    if (want('pc')) {
      await evaluate('go("pc")');
      for (let i = 0; i < 40; i += 1) {
        const ready = await evaluate('Boolean(S.advisor && S.advisor.ready && UI.pc.results && UI.pc.fgResults)');
        if (ready) break;
        await sleep(300);
      }
      await evaluate('selectPcTab("overview")');
      await sleep(200);
      await shot('11-pc');
      await evaluate('selectPcTab("ranking")');
      await shot('12-pc-rank');
      await evaluate('selectPcTab("sim"); selectPcSim("fps")');
      await shot('12c-pc-sim-fps');
      await evaluate('selectPcSim("fg")');
      await shot('12b-pc-fg-controls');
      await evaluate('selectPcTab("help")');
      await shot('13b-pc-help');
      await evaluate('document.getElementById("main").scrollTop = 520');
      await shot('13c-pc-help-notes');
      await evaluate('selectPcTab("overview")');
      await evaluate('document.getElementById("main").scrollTop = 0');
    }
    if (want('home-low')) {
      await evaluate('go("home")');
      await sleep(300);
      await scrollToEl('.home-ports-block', -14);
      await shot('14-home-cards');
      await scrollToEl('.home-bottom', -14);
      await shot('15-home-preview');
      await evaluate('document.querySelector(\'[data-action="home-toggle-playtime"]\') && document.querySelector(\'[data-action="home-toggle-playtime"]\').click()');
      await shot('15b-home-playtime-all');
      await evaluate('document.querySelector(\'[data-action="home-toggle-playtime"]\') && document.querySelector(\'[data-action="home-toggle-playtime"]\').click()');
      await evaluate('document.getElementById("main").scrollTop = 0');
    }
    if (want('portwatch')) {
      await evaluate('UI.portwatch = { source: "all", vendor: "all" }; go("portwatch")');
      await sleep(250);
      await shot('18-portwatch');
      await scrollToEl('.pwx-card', -12);
      await shot('18b-portwatch-cards');
      await evaluate('document.querySelector(\'[data-action="pw-filter"][data-group="source"][data-value="vi"]\').click()');
      await sleep(200);
      await evaluate('document.getElementById("main").scrollTop = 0');
      await shot('18c-portwatch-vi');
      await evaluate('UI.portwatch = { source: "all", vendor: "all" }; document.getElementById("main").scrollTop = 0; render()');
    }
    if (want('saves')) {
      await evaluate('go("saves")');
      for (let i = 0; i < 60; i += 1) {
        const ready = await evaluate('Boolean(UI.saves.data && UI.saves.data.ports)');
        if (ready) break;
        await sleep(250);
      }
      await evaluate('selectSavesTab("ports"); selectSavesFilter("saves")');
      await sleep(200);
      await shot('16-saves');
      await evaluate('selectSavesFilter("all")');
      await sleep(200);
      await shot('17-saves-ports');
      await evaluate('selectSavesTab("backups")');
      await shot('19-saves-backups');
      await evaluate('selectSavesTab("sources")');
      await shot('19b-saves-sources');
      await evaluate('selectSavesTab("ports"); selectSavesFilter("saves")');
      await evaluate('document.getElementById("main").scrollTop = 0');
    }
    if (want('light')) {
      await evaluate('api("settings:save", { theme: "light", accent: "ocean" })');
      await sleep(500);
      await evaluate('go("home")');
      await shot('08-home-light');
      await evaluate('go("settings"); selectSettingsSection("appearance")');
      await sleep(200);
      await shot('09-settings-light');
      await evaluate('api("settings:save", { theme: "dark", accent: "vice" })');
      await sleep(400);
    }
    if (want('build')) {
      await evaluate('go("catalog")');
      await sleep(200);
      await evaluate('openBuildModal("revictory")');
      await shot('10-build');
      await evaluate('closeModal()');
    }

    const state = await evaluate('JSON.stringify({view: UI.view, ports: S.ports.map(p => ({id:p.id, installed:p.installed, folder:p.folder, exe:p.exe})), game: S.game, activePortId: S.activePortId, version: S.app.version})');
    console.log('estado:', state);
    if (errors.length) {
      console.log('--- errores de consola ---');
      for (const e of errors) console.log(e);
    } else {
      console.log('sin errores de consola');
    }
  } finally {
    try { if (cdp) cdp.close(); } catch { /* ignorar */ }
    try {
      if (child && child.pid) require('child_process').execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } catch { /* ya cerrado */ }
    try { if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignorar */ }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignorar */ }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
