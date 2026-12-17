'use strict';

/**
 * Genera los iconos de Paddock a partir de assets/icon.svg:
 *   assets/icon.png   (256x256)
 *   assets/icon.ico   (entradas PNG de 16, 20, 24, 32, 40, 48, 64, 128 y 256 px)
 * y una hoja de comprobación en .icon-preview.png (junto a assets).
 *
 * Uso (Electron ejecuta este archivo como proceso principal):
 *   node_modules\electron\dist\electron.exe scripts\render-icon.js
 */

const fs = require('fs');
const path = require('path');
const { app, BrowserWindow } = require('electron');

const ASSETS = path.join(__dirname, '..', 'assets');
const SVG = fs.readFileSync(path.join(ASSETS, 'icon.svg'), 'utf8');
const ICO_SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const PREVIEW_SIZES = [256, 64, 48, 32, 24, 16];
const VIEWPORT = 256;

function page(svg, size) {
  return `<!doctype html><html><head><style>
    html,body{margin:0;padding:0;background:transparent;overflow:hidden}
    svg{display:block;width:${size}px;height:${size}px}
  </style></head><body>${svg}</body></html>`;
}

function buildIco(entries) {
  // entries: [{size, png: Buffer}] ordenadas de menor a mayor.
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // tipo icono
  header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  entries.forEach((entry, index) => {
    const base = index * 16;
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, base);
    dir.writeUInt8(entry.size >= 256 ? 0 : entry.size, base + 1);
    dir.writeUInt8(0, base + 2);
    dir.writeUInt8(0, base + 3);
    dir.writeUInt16LE(1, base + 4); // planos
    dir.writeUInt16LE(32, base + 6); // bits por píxel
    dir.writeUInt32LE(entry.png.length, base + 8);
    dir.writeUInt32LE(offset, base + 12);
    offset += entry.png.length;
  });
  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

async function main() {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const win = new BrowserWindow({
    show: false,
    width: VIEWPORT,
    height: VIEWPORT,
    transparent: true,
    frame: false,
    webPreferences: { offscreen: false },
  });

  const capture = async (rect) => {
    // En ventanas ocultas capturarPage puede fallar esporádicamente (UnknownVizError):
    // reintentamos unas cuantas veces antes de rendirnos.
    let lastError;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      try {
        await wait(attempt === 0 ? 220 : 300);
        const img = rect ? await win.webContents.capturePage(rect) : await win.webContents.capturePage();
        if (img && !img.isEmpty()) return img;
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error('capturePage devolvió una imagen vacía');
  };

  const rendered = new Map();
  for (const size of ICO_SIZES) {
    // El SVG se dibuja a su tamaño final (1:1) dentro de una ventana de 256x256
    // y se recorta la esquina superior izquierda: así los tamaños pequeños son nítidos.
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page(SVG, size)));
    const img = await capture(size === VIEWPORT ? null : { x: 0, y: 0, width: size, height: size });
    const png = img.toPNG();
    rendered.set(size, png);
  }

  fs.writeFileSync(path.join(ASSETS, 'icon.png'), rendered.get(256));
  fs.writeFileSync(path.join(ASSETS, 'icon.ico'), buildIco(ICO_SIZES.slice().sort((a, b) => a - b).map((size) => ({ size, png: rendered.get(size) }))));
  const ico = fs.readFileSync(path.join(ASSETS, 'icon.ico'));
  const count = ico.readUInt16LE(4);
  if (count !== ICO_SIZES.length) throw new Error('ICO mal formado');

  // Hoja de comprobación visual.
  const b64 = (size) => `data:image/png;base64,${rendered.get(size).toString('base64')}`;
  const sheet = `<!doctype html><html><head><style>
    body{margin:0;padding:18px;background:#141418;font-family:Segoe UI, sans-serif;color:#fff}
    h4{margin:0 0 8px;font-size:12px;font-weight:600;color:#9aa3b5;letter-spacing:.08em;text-transform:uppercase}
    .row{display:flex;gap:12px;align-items:center;margin-bottom:14px}
    .tile{border-radius:12px;padding:12px;display:flex;align-items:flex-end;gap:10px}
    .dark{background:#17171b;border:1px solid #2c2c33}
    .light{background:#e9edf5}
    .taskbar{background:#202024;align-items:center;gap:14px;padding:8px 14px}
    img{display:block}
  </style></head><body>
    <div class="row"><div class="tile dark">${PREVIEW_SIZES.map((s) => `<img src="${b64(s)}" width="${s}" height="${s}">`).join('')}</div></div>
    <div class="row"><div class="tile light">${[64, 48, 32, 24, 16].map((s) => `<img src="${b64(s)}" width="${s}" height="${s}">`).join('')}</div></div>
    <div class="row"><div class="tile taskbar"><img src="${b64(32)}" width="32" height="32"><img src="${b64(24)}" width="24" height="24"><img src="${b64(16)}" width="16" height="16"><img src="${b64(48)}" width="48" height="48"></div></div>
  </body></html>`;
  win.setContentSize(940, 560);
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(sheet));
  const preview = await capture(null);
  fs.writeFileSync(path.join(__dirname, '..', '.icon-preview.png'), preview.toPNG());
  console.log('Iconos generados:', ICO_SIZES.join(', '));
  app.exit(0);
}

app.whenReady().then(main).catch((err) => {
  fs.writeFileSync(path.join(__dirname, '..', '.icon-error.txt'), String((err && err.stack) || err));
  app.exit(1);
});
