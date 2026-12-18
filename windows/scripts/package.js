'use strict';

/**
 * Empaqueta la app de Windows con @electron/packager y publica el resultado en
 * ..\Paddock\Paddock.exe (junto al proyecto Python, sin tocarlo).
 *
 * Uso: npm run package
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { packager } = require('@electron/packager');

const APP_DIR = path.join(__dirname, '..');
const OUT_DIR = path.join(APP_DIR, 'out');
// OJO: en Windows el sistema de archivos no distingue mayúsculas/minúsculas, así
// que NO puede llamarse «Paddock» a secas: chocaría con el paquete Python paddock/.
// PADDOCK_PACKAGE_TARGET permite generar una copia de prueba en otra carpeta
// (p. ej. mientras la app abierta bloquea Paddock-win).
const TARGET_DIR = process.env.PADDOCK_PACKAGE_TARGET
  ? path.resolve(process.env.PADDOCK_PACKAGE_TARGET)
  : path.join(APP_DIR, '..', 'Paddock-win');

function findSignTool() {
  if (process.env.PADDOCK_SIGNTOOL) {
    if (fs.existsSync(process.env.PADDOCK_SIGNTOOL)) return process.env.PADDOCK_SIGNTOOL;
    throw new Error(`PADDOCK_SIGNTOOL no existe: ${process.env.PADDOCK_SIGNTOOL}`);
  }
  try {
    const out = execFileSync('where', ['signtool.exe'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const first = String(out || '').split(/\r?\n/).map((line) => line.trim()).find(Boolean);
    if (first) return first;
  } catch {
    /* no está en PATH: se busca en el Windows SDK */
  }
  const kits = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter(Boolean)
    .map((base) => path.join(base, 'Windows Kits', '10', 'bin'));
  for (const kit of kits) {
    let versions = [];
    try { versions = fs.readdirSync(kit).sort().reverse(); } catch { continue; }
    for (const version of versions) {
      const exe = path.join(kit, version, 'x64', 'signtool.exe');
      if (fs.existsSync(exe)) return exe;
    }
  }
  return '';
}

/**
 * Firma opcional de Paddock.exe (Authenticode) si se configura:
 *   PADDOCK_SIGN_CERT=ruta\al\certificado.pfx (+ PADDOCK_SIGN_PASSWORD)
 *   o PADDOCK_SIGN_THUMBPRINT=huella SHA-1 de un certificado del almacén.
 * Opcionalmente PADDOCK_SIGNTOOL (ruta a signtool.exe) y PADDOCK_SIGN_TIMESTAMP
 * (servidor de sellado de tiempo RFC 3161).
 */
function signExecutable(exe) {
  const pfx = process.env.PADDOCK_SIGN_CERT || '';
  const thumb = process.env.PADDOCK_SIGN_THUMBPRINT || '';
  if (!pfx && !thumb) {
    console.log('Firma de código: omitida (define PADDOCK_SIGN_CERT o PADDOCK_SIGN_THUMBPRINT para firmar Paddock.exe).');
    return false;
  }
  const signtool = findSignTool();
  if (!signtool) throw new Error('No se encontró signtool.exe; instala el Windows SDK o define PADDOCK_SIGNTOOL.');
  const args = [
    'sign', '/fd', 'SHA256',
    '/tr', process.env.PADDOCK_SIGN_TIMESTAMP || 'http://timestamp.digicert.com',
    '/td', 'SHA256',
  ];
  if (pfx) {
    args.push('/f', pfx);
    const pass = process.env.PADDOCK_SIGN_PASSWORD || process.env.PADDOCK_SIGN_CERT_PASSWORD || '';
    if (pass) args.push('/p', pass);
  } else {
    args.push('/sha1', thumb);
  }
  args.push(exe);
  console.log('Firmando Paddock.exe con signtool…');
  execFileSync(signtool, args, { stdio: 'inherit' });
  console.log('Firma de código aplicada a Paddock.exe.');
  return true;
}

async function main() {
  if (path.basename(TARGET_DIR).toLowerCase() === 'paddock') {
    throw new Error('La carpeta de destino no puede llamarse «paddock» (colisiona con el paquete Python).');
  }
  fs.rmSync(OUT_DIR, { recursive: true, force: true });
  const appPaths = await packager({
    dir: APP_DIR,
    out: OUT_DIR,
    name: 'Paddock',
    executableName: 'Paddock',
    platform: 'win32',
    arch: 'x64',
    overwrite: true,
    asar: true,
    prune: true,
    icon: path.join(APP_DIR, 'assets', 'icon.ico'),
    extraResource: [
      path.join(APP_DIR, 'assets', 'icon.ico'),
      path.join(APP_DIR, 'assets', 'icon.png'),
    ],
    appVersion: require(path.join(APP_DIR, 'package.json')).version,
    appCopyright: 'GPL-3.0-or-later · Paddock contributors',
    win32metadata: {
      CompanyName: 'Paddock',
      FileDescription: 'Paddock · Launcher de ports para GTA VI',
      ProductName: 'Paddock',
      OriginalFilename: 'Paddock.exe',
      InternalName: 'Paddock',
    },
    ignore: [
      /^\/\.shots[^/]*($|\/)/,
      /^\/scripts($|\/)/,
      /^\/test($|\/)/,
      /^\/out($|\/)/,
      /^\/node_modules($|\/)/,
      /^\/package-lock\.json$/,
      /^\/\.gitignore$/,
    ],
  });
  console.log('Empaquetado en:', appPaths[0]);

  fs.rmSync(TARGET_DIR, { recursive: true, force: true });
  fs.cpSync(appPaths[0], TARGET_DIR, { recursive: true });

  // Podar los paquetes de idioma de Chromium que no usamos (la interfaz está en
  // español): menos archivos que abrir y escanear en cada arranque.
  const localesDir = path.join(TARGET_DIR, 'locales');
  if (fs.existsSync(localesDir)) {
    const keep = new Set(['es.pak', 'en-US.pak', 'en-GB.pak']);
    let removed = 0;
    for (const name of fs.readdirSync(localesDir)) {
      if (!keep.has(name)) {
        fs.rmSync(path.join(localesDir, name), { force: true });
        removed += 1;
      }
    }
    console.log(`Locales podados: ${removed} archivos (se conservan es, en-US y en-GB).`);
  }
  const exe = path.join(TARGET_DIR, 'Paddock.exe');
  if (!fs.existsSync(exe)) throw new Error('No se generó Paddock.exe');
  signExecutable(exe);
  const size = fs.statSync(exe).size;
  console.log(`Listo: ${exe} (${(size / 1024 / 1024).toFixed(1)} MB el ejecutable)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
