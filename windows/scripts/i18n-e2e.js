'use strict';

/**
 * Prueba E2E de idiomas con la app real (Electron + CDP):
 * - inglés por defecto con un perfil nuevo,
 * - cambio a español desde Ajustes → Apariencia (recarga y persiste),
 * - vuelta a inglés.
 *
 * Uso: node scripts/i18n-e2e.js
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const APP_DIR = path.join(__dirname, '..');
const PORT = 9700 + Math.floor(Math.random() * 190);
const ELECTRON = path.join(APP_DIR, 'node_modules', 'electron', 'dist', 'electron.exe');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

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
    ws.addEventListener('open', () => resolve({
      send(method, params = {}) {
        const id = nextId++;
        return new Promise((res, rej) => {
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id, method, params }));
        });
      },
      close() { ws.close(); },
    }));
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
      }
    });
    ws.addEventListener('error', reject);
  });
}

async function main() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-i18n-e2e-'));
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-i18n-e2e-ud-'));
  const env = { ...process.env, PADDOCK_DATA_DIR: dataDir, PADDOCK_NO_UPDATE_CHECK: '1', PADDOCK_NO_PORTWATCH_FETCH: '1' };
  const child = spawn(ELECTRON, ['.', `--remote-debugging-port=${PORT}`, `--user-data-dir=${userDataDir}`], { cwd: APP_DIR, env, stdio: 'ignore' });
  let cdp;
  try {
    const target = await getTarget();
    cdp = await connect(target.webSocketDebuggerUrl);
    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');

    const evaluate = async (expression) => {
      const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (res.exceptionDetails) throw new Error(`${res.exceptionDetails.text} ${(res.exceptionDetails.exception || {}).description || ''}`);
      return res.result.value;
    };
    const waitFor = async (expression, label, timeout = 15000) => {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        try {
          if (await evaluate(expression)) return;
        } catch { /* contexto recargando */ }
        await sleep(200);
      }
      throw new Error(`timeout esperando: ${label}`);
    };
    const readConfig = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'config.json'), 'utf8'));

    console.log('1) Inglés por defecto con un perfil nuevo');
    await waitFor('Boolean(typeof S !== "undefined" && S && S.app && S.settings && window.PaddockI18n)', 'carga inicial');
    await sleep(600);
    const initial = JSON.parse(await evaluate(`JSON.stringify({
      lang: S.settings.language,
      htmlLang: document.documentElement.lang,
      i18n: window.PaddockI18n.language,
      nav: [...document.querySelectorAll('.nav-item')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim()),
      date: fmtDate('2026-12-17T15:12:00'),
      title: (document.querySelector('.hero-title') || {}).textContent || '',
    })`));
    assert(initial.lang === 'en' && initial.htmlLang === 'en' && initial.i18n === 'en', `idioma inicial en (${initial.lang}/${initial.htmlLang}/${initial.i18n})`);
    assert(initial.nav.includes('Home') && initial.nav.some((t) => t.startsWith('My ports')) && initial.nav.includes('Settings'), `navegación en inglés: ${initial.nav.join(' | ')}`);
    assert(!initial.nav.includes('Inicio') && !initial.nav.includes('Ajustes'), 'la navegación no muestra etiquetas en español');
    assert(/Dec/.test(initial.date) && !/dic/.test(initial.date), `fecha en formato inglés: ${initial.date}`);

    await evaluate('go("ports")');
    await sleep(300);
    const portsTitle = await evaluate('(document.querySelector(".page-title") || {}).textContent || ""');
    assert(portsTitle.trim() === 'My ports', `título de Mis ports en inglés: ${portsTitle.trim()}`);

    await evaluate('go("catalog")');
    await sleep(400);
    const catalogCount = await evaluate('(document.getElementById("catalog-count") || {}).textContent || ""');
    assert(/\d+ of \d+ ports/.test(catalogCount), `contador del catálogo en inglés: ${catalogCount}`);

    await evaluate('go("settings")');
    await sleep(400);
    await evaluate('document.querySelector(\'[data-action="settings-section"][data-section="appearance"]\').click()');
    await sleep(250);
    const settingsEn = JSON.parse(await evaluate(`JSON.stringify({
      titles: [...document.querySelectorAll('.st-head-text h3')].map((h) => h.textContent.trim()),
      sections: [...document.querySelectorAll('.st-nav-item strong')].map((h) => h.textContent.trim()),
      activeSection: (document.querySelector('.st-nav-item.active') || {}).dataset.section || '',
      visiblePanel: [...document.querySelectorAll('[data-settings-panel]')].filter((p) => !p.hidden).map((p) => p.dataset.settingsPanel).join(','),
      langButtons: [...document.querySelectorAll('[data-action="set-language"]')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim()),
      activeLang: (document.querySelector('[data-action="set-language"].active') || {}).dataset.language || '',
    })`));
    assert(settingsEn.titles.some((t) => /Appearance/.test(t)), `Ajustes en inglés: ${settingsEn.titles.join(' · ')}`);
    assert(settingsEn.sections.includes('Game & console') && settingsEn.sections.includes('Appearance & language') && settingsEn.sections.includes('Reset'), `secciones de Ajustes en inglés: ${settingsEn.sections.join(' · ')}`);
    assert(settingsEn.activeSection === 'appearance' && settingsEn.visiblePanel === 'appearance', 'la navegación de Ajustes cambia de sección');
    assert(settingsEn.langButtons.length === 2 && settingsEn.activeLang === 'en', `selector de idioma con inglés activo: ${settingsEn.langButtons.join(' | ')}`);
    assert(settingsEn.langButtons.some((t) => /English interface \(default\)/.test(t)), 'la opción English se describe en inglés');

    console.log('2) Cambio a español desde Ajustes');
    await evaluate('document.querySelector(\'[data-action="set-language"][data-language="es"]\').click()');
    await waitFor('Boolean(typeof S !== "undefined" && S && S.settings && S.settings.language === "es" && document.documentElement.lang === "es")', 'recarga en español');
    await sleep(500);
    const es = JSON.parse(await evaluate(`JSON.stringify({
      nav: [...document.querySelectorAll('.nav-item')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim()),
      date: fmtDate('2026-12-17T15:12:00'),
      i18n: window.PaddockI18n.language,
    })`));
    assert(es.nav.includes('Inicio') && es.nav.includes('Ajustes'), `navegación en español: ${es.nav.join(' | ')}`);
    assert(es.nav.some((t) => t.startsWith('Mis ports')), `Mis ports en español: ${es.nav.join(' | ')}`);
    assert(es.i18n === 'es' && /dic/.test(es.date), `interfaz y fechas en español (${es.date})`);
    assert(readConfig().settings.language === 'es', 'el idioma español persiste en config.json');
    await evaluate('go("settings")');
    await sleep(400);
    await evaluate('document.querySelector(\'[data-action="settings-section"][data-section="appearance"]\').click()');
    await sleep(250);
    const settingsEs = JSON.parse(await evaluate(`JSON.stringify({
      titles: [...document.querySelectorAll('.st-head-text h3')].map((h) => h.textContent.trim()),
      sections: [...document.querySelectorAll('.st-nav-item strong')].map((h) => h.textContent.trim()),
      langButtons: [...document.querySelectorAll('[data-action="set-language"]')].map((b) => b.innerText.replace(/\\s+/g, ' ').trim()),
      activeLang: (document.querySelector('[data-action="set-language"].active') || {}).dataset.language || '',
    })`));
    assert(settingsEs.titles.some((t) => /Apariencia/.test(t)) && settingsEs.activeLang === 'es', `Ajustes en español: ${settingsEs.titles.join(' · ')}`);
    assert(settingsEs.sections.includes('Juego y consola') && settingsEs.sections.includes('Apariencia e idioma'), `secciones de Ajustes en español: ${settingsEs.sections.join(' · ')}`);
    assert(settingsEs.langButtons.some((t) => /Interfaz en español/.test(t)), 'la opción Español se describe en español');

    console.log('3) Vuelta a inglés');
    await evaluate('document.querySelector(\'[data-action="set-language"][data-language="en"]\').click()');
    await waitFor('Boolean(typeof S !== "undefined" && S && S.settings && S.settings.language === "en" && document.documentElement.lang === "en")', 'recarga en inglés');
    await sleep(500);
    const back = await evaluate('(document.querySelector(\'.nav-item[data-nav="home"]\') || {}).innerText.replace(/\\s+/g, " ").trim() || ""');
    assert(back === 'Home', `la navegación vuelve a inglés: ${back}`);
    assert(readConfig().settings.language === 'en', 'el idioma inglés persiste en config.json');
    console.log('I18N E2E OK');
  } finally {
    try { if (cdp) cdp.close(); } catch { /* ignorar */ }
    try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ignorar */ }
    await sleep(500);
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* ignorar */ }
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignorar */ }
  }
}

main().catch((err) => {
  console.error(err && err.message ? err.message : err);
  process.exit(1);
});
