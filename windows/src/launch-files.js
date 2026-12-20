'use strict';

/**
 * Archivos auxiliares que algunos ports necesitan antes de arrancar
 * (p. ej. oyun-yolu.txt de JustCity con la ruta de game_scarlett_master.exe).
 * Solo escribe rutas simples dentro de la carpeta del port y nunca toca nada
 * fuera de ella. Si el contenido queda vacío (sin juego configurado), omite
 * el archivo para no dejar datos a medias.
 */

const fs = require('fs');
const path = require('path');
const { writeTextAtomic } = require('./util');

function applyLaunchFiles({ port, entry, game, consoleId } = {}) {
  if (!port || !port.folder) return [];
  const files = entry && entry.launchFiles;
  if (!files || typeof files !== 'object') return [];
  let root = '';
  try { root = fs.realpathSync(port.folder); } catch { return []; }
  const gameExe = (game && game.exe) || '';
  const gameDir = gameExe ? path.dirname(gameExe) : '';
  const gameRoot = gameDir && path.basename(gameDir).toLowerCase() === 'game' ? path.dirname(gameDir) : gameDir;
  const mapping = {
    '{gameExe}': gameExe,
    '{gameDir}': gameDir,
    '{gameRoot}': gameRoot,
    '{portDir}': port.folder,
    '{console}': consoleId || 'series-s',
  };
  const written = [];
  for (const [rel, template] of Object.entries(files)) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._ -]{0,80}$/.test(rel) || rel.includes('..')) continue;
    let content = String(template == null ? '' : template);
    for (const [token, value] of Object.entries(mapping)) content = content.split(token).join(value);
    content = content.trim();
    if (!content) continue;
    const target = path.join(root, rel);
    if (path.dirname(target).toLowerCase() !== root.toLowerCase()) continue;
    try {
      const next = `${content}\n`;
      const prev = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
      if (prev !== next && prev !== content) {
        writeTextAtomic(target, next, { encoding: 'utf8' });
        written.push(rel);
      }
    } catch {
      /* archivo auxiliar best-effort: si falla, el port pedirá la carpeta del juego */
    }
  }
  return written;
}

module.exports = { applyLaunchFiles };
