'use strict';

/**
 * Desinstalación de ports descargados por Paddock.
 *
 * Solo borra carpetas dentro de la carpeta de ports de Paddock (nunca una
 * carpeta externa elegida por el usuario). Antes de borrar guarda una copia
 * automática de las partidas si estas viven dentro de la carpeta del port
 * (p. ej. Larp More Better guarda data\7952987A\saves dentro de su carpeta).
 */

const fs = require('fs');
const path = require('path');
const saves = require('./saves');

function normKey(p) {
  const resolved = path.resolve(String(p || ''));
  const trimmed = resolved.replace(/[\\/]+$/, '') || resolved;
  return process.platform === 'win32' ? trimmed.toLowerCase() : trimmed;
}

function isInsideOrEqual(parent, child) {
  const p = normKey(parent);
  const c = normKey(child);
  if (!p || !c) return false;
  if (p === c) return true;
  const prefix = p.endsWith(path.sep) ? p : `${p}${path.sep}`;
  return c.startsWith(prefix);
}

function dirExists(p) {
  try {
    return Boolean(p) && fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

/** Calcula qué carpeta se borraría al desinstalar un port y si es gestionada por Paddock. */
function uninstallTargetFor(port, portsDir, cfg) {
  const portsRoot = path.resolve(String(portsDir || ''));
  const folder = String((port && port.folder) || '').trim();
  if (!folder) return { managed: false, target: '', reason: 'missing-folder' };
  const resolved = path.resolve(folder);
  if (normKey(resolved) === normKey(portsRoot) || !isInsideOrEqual(portsRoot, resolved)) {
    return { managed: false, target: '', reason: 'external' };
  }
  const names = [];
  if (port.catalogId) names.push(port.catalogId);
  if (port.id && !names.includes(port.id)) names.push(port.id);
  for (const name of names) {
    const base = path.resolve(portsRoot, String(name));
    if (!isInsideOrEqual(portsRoot, base) || normKey(base) === normKey(portsRoot)) continue;
    if (resolved !== base && !isInsideOrEqual(base, resolved)) continue;
    // No borrar una carpeta base que contenga la instalación de otro port.
    const clash = (cfg && Array.isArray(cfg.ports) ? cfg.ports : []).some((other) => (
      other && other.id !== port.id && other.folder && isInsideOrEqual(base, other.folder)
    ));
    if (!clash) return { managed: true, target: base };
  }
  // Una carpeta dentro de ports\ que no es la del propio port (p. ej. la de
  // otro port puesta a mano en un port personalizado) nunca se borra sola.
  return { managed: false, target: '', reason: 'unrecognized-folder' };
}

/**
 * Borra los archivos de un port gestionado por Paddock. No toca la config:
 * main.js se encarga de reiniciar el port en config.json, limpiar mods/caché
 * de actualizaciones y notificar a la interfaz.
 */
function uninstallPortFiles({ cfg, portId, portsDir, savesCtx }) {
  const port = (cfg && Array.isArray(cfg.ports) ? cfg.ports : []).find((p) => p.id === portId);
  if (!port) throw new Error('Port desconocido.');
  if (!port.folder || !dirExists(port.folder)) throw new Error(`${port.name || 'El port'} no está instalado.`);
  const info = uninstallTargetFor(port, portsDir, cfg);
  if (!info.managed) {
    const err = new Error(`${port.name || 'Este port'} está instalado en una carpeta externa a Paddock (${port.folder}). Paddock no borra carpetas fuera de su carpeta de ports; ábrela y desinstálalo desde ahí.`);
    err.code = 'EXTERNAL_INSTALL';
    throw err;
  }
  const target = info.target;

  // Copia de seguridad de partidas si están dentro de la carpeta que se borra.
  let backup = null;
  try {
    const loc = saves.resolveSaveLocation(port, savesCtx || {}, cfg);
    if (loc && loc.savesDir && savesCtx && savesCtx.dataDir && fs.existsSync(loc.savesDir) && isInsideOrEqual(target, loc.savesDir)) {
      const inspection = saves.inspectSaves(loc.savesDir);
      if (inspection.hasContent) {
        backup = saves.createBackup({
          ctx: savesCtx,
          portId: port.id,
          savesDir: loc.savesDir,
          prefix: 'auto-',
          note: 'Antes de desinstalar el port',
        });
      }
    }
  } catch (err) {
    throw new Error(`No se pudo guardar una copia de tus partidas; desinstalación cancelada: ${err.message}`);
  }

  if (!fs.existsSync(target)) throw new Error(`La carpeta del port ya no existe: ${target}`);
  const parent = path.dirname(target);
  const trash = path.join(parent, `.paddock-uninstall-${path.basename(target)}-${process.pid}-${Date.now()}`);
  let moved = false;
  try {
    fs.renameSync(target, trash);
    moved = true;
    fs.rmSync(trash, { recursive: true, force: true, maxRetries: 3, retryDelay: 120 });
  } catch (err) {
    if (moved && fs.existsSync(trash) && !fs.existsSync(target)) {
      try { fs.renameSync(trash, target); } catch { /* queda en la papelera temporal */ }
    }
    throw new Error(`No se pudo desinstalar ${port.name || 'el port'}: ${err.message}`);
  }
  return { ok: true, portId: port.id, name: port.name || port.id, folder: target, backup: backup || null };
}

module.exports = {
  uninstallPortFiles,
  uninstallTargetFor,
  isInsideOrEqual,
};
