'use strict';

/**
 * Puente con bindings.ini de los ports basados en LARP/VODKA.
 *
 * VODKA (y sus forks directos: LarpCity, VODKA RDNA, Larp More Better,
 * larp-amd, larp-xmem y Smoothlarp) leen sus controles de teclado y ratón de
 * bindings.ini, junto al ejecutable del port (o en la carpeta de datos si el
 * ejecutable está en una carpeta de solo lectura), o del archivo indicado en
 * LARP_MNK_BINDINGS si existe. Varias teclas para una misma acción se separan
 * con comas (p. ej. «A = Shift, Enter»).
 *
 * Paddock lee y escribe ese mismo archivo: no guarda los binds en config.json
 * para que los cambios hechos en VODKA (lanzador oficial o F10) se vean siempre
 * al abrir la configuración del port. El formato y la validación siguen las
 * reglas del lanzador de VODKA para que el archivo siga siendo compatible.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const larpSettings = require('./larp-settings');

const FILE = 'bindings.ini';

const ACTION_KEYS = [
  'MoveUp', 'MoveDown', 'MoveLeft', 'MoveRight', 'Sprint',
  'RT', 'LT', 'A', 'B', 'X', 'Y', 'LB', 'RB', 'LS', 'RS',
  'Menu', 'View', 'DpadUp', 'DpadDown', 'DpadLeft', 'DpadRight',
  'Headlights', 'QuickThrow', 'SwitchShoulder', 'Dive', 'VehicleAim',
  'Horn', 'Handbrake', 'AircraftYawLeft', 'AircraftYawRight',
  'AircraftPitchForward', 'AircraftPitchBack', 'AircraftGear',
  'Focus', 'RightStickMouse',
  'LookUp', 'LookDown', 'LookLeft', 'LookRight',
];

/** Acciones con un único slot en el motor: solo aceptan una tecla. */
const SINGLE_KEY_ACTIONS = [
  'Headlights', 'QuickThrow', 'SwitchShoulder', 'Dive', 'VehicleAim',
  'Horn', 'Handbrake', 'AircraftYawLeft', 'AircraftYawRight', 'AircraftGear',
  'RightStickMouse',
];

/** Acciones añadidas después: se rellenan con su valor por defecto en archivos antiguos. */
const BACKFILL_ACTIONS = [
  'Headlights', 'QuickThrow', 'SwitchShoulder', 'Dive', 'VehicleAim',
  'Horn', 'Handbrake', 'AircraftYawLeft', 'AircraftYawRight',
  'AircraftPitchForward', 'AircraftPitchBack', 'AircraftGear',
  'Focus', 'RightStickMouse',
];

const ACTION_ALIASES = [
  ['quick_throw', 'QuickThrow'],
  ['switch_shoulder', 'SwitchShoulder'],
  ['vehicle_aim', 'VehicleAim'],
  ['aircraft_yaw_left', 'AircraftYawLeft'],
  ['YawLeft', 'AircraftYawLeft'],
  ['aircraft_yaw_right', 'AircraftYawRight'],
  ['YawRight', 'AircraftYawRight'],
  ['aircraft_gear', 'AircraftGear'],
  ['LandingGear', 'AircraftGear'],
  ['right_stick_mouse', 'RightStickMouse'],
];

const DEFAULT_KEY_LIST = {
  MoveUp: ['W'], MoveDown: ['S'], MoveLeft: ['A'], MoveRight: ['D'], Sprint: [],
  RT: ['Mouse1'], LT: ['Mouse2'],
  A: ['Shift', 'Enter'], B: ['R', 'Backspace'], X: ['Space', 'X'], Y: ['F'],
  LB: ['Tab'], RB: ['Q', 'Mouse5'], LS: ['Ctrl'], RS: ['C', 'Mouse3'],
  Menu: ['Esc'], View: ['V'],
  DpadUp: ['Up'], DpadDown: ['Down'], DpadLeft: ['Left'], DpadRight: ['E', 'Right'],
  Headlights: ['H'], QuickThrow: ['G'], SwitchShoulder: ['X'], Dive: ['Ctrl'],
  VehicleAim: ['Mouse2'], Horn: ['N'], Handbrake: ['Space'],
  AircraftYawLeft: ['Q'], AircraftYawRight: ['E'],
  AircraftPitchForward: ['Shift'], AircraftPitchBack: ['Ctrl'], AircraftGear: ['G'],
  Focus: ['CapsLock', 'Mouse4'], RightStickMouse: ['Alt'],
  LookUp: ['I'], LookDown: ['K'], LookLeft: ['J'], LookRight: ['L'],
};

const KEY_ALIASES = {
  MOUSE1: 'Mouse1', LMB: 'Mouse1', LEFTMOUSE: 'Mouse1', LEFT_MOUSE: 'Mouse1',
  MOUSE2: 'Mouse2', RMB: 'Mouse2', RIGHTMOUSE: 'Mouse2', RIGHT_MOUSE: 'Mouse2',
  MOUSE3: 'Mouse3', MMB: 'Mouse3',
  MOUSE4: 'Mouse4', MB4: 'Mouse4', XBUTTON1: 'Mouse4',
  MOUSE5: 'Mouse5', MB5: 'Mouse5', XBUTTON2: 'Mouse5',
  WHEELUP: 'WheelUp', WHEELDOWN: 'WheelDown',
  BACKSPACE: 'Backspace', BKSP: 'Backspace', BACK: 'Backspace',
  TAB: 'Tab', ENTER: 'Enter', RETURN: 'Enter',
  SHIFT: 'Shift', LSHIFT: 'LShift', LEFT_SHIFT: 'LShift', LEFTSHIFT: 'LShift',
  RSHIFT: 'RShift', RIGHT_SHIFT: 'RShift', RIGHTSHIFT: 'RShift',
  CTRL: 'Ctrl', CONTROL: 'Ctrl',
  LCTRL: 'LCtrl', LCONTROL: 'LCtrl', LEFT_CTRL: 'LCtrl', LEFTCTRL: 'LCtrl',
  RCTRL: 'RCtrl', RCONTROL: 'RCtrl', RIGHT_CTRL: 'RCtrl', RIGHTCTRL: 'RCtrl',
  ALT: 'Alt', MENU: 'Alt',
  LALT: 'LAlt', LMENU: 'LAlt', LEFT_ALT: 'LAlt', LEFTALT: 'LAlt',
  RALT: 'RAlt', RMENU: 'RAlt', RIGHT_ALT: 'RAlt', RIGHTALT: 'RAlt',
  CAPSLOCK: 'CapsLock', CAPS: 'CapsLock',
  ESC: 'Esc', ESCAPE: 'Esc', SPACE: 'Space', SPACEBAR: 'Space',
  PAGEUP: 'PageUp', PGUP: 'PageUp', PAGEDOWN: 'PageDown', PGDN: 'PageDown',
  END: 'End', HOME: 'Home', INSERT: 'Insert', INS: 'Insert',
  DELETE: 'Delete', DEL: 'Delete',
  LEFT: 'Left', ARROW_LEFT: 'Left', UP: 'Up', ARROW_UP: 'Up',
  RIGHT: 'Right', ARROW_RIGHT: 'Right', DOWN: 'Down', ARROW_DOWN: 'Down',
};

const PUNCTUATION_VK = {
  SEMICOLON: 0xBA, EQUALS: 0xBB, PLUS: 0xBB, COMMA: 0xBC, MINUS: 0xBD,
  PERIOD: 0xBE, DOT: 0xBE, SLASH: 0xBF, GRAVE: 0xC0, TILDE: 0xC0,
  LBRACKET: 0xDB, BACKSLASH: 0xDC, RBRACKET: 0xDD, QUOTE: 0xDE, APOSTROPHE: 0xDE,
};

function defaultKeys() {
  const out = {};
  for (const action of ACTION_KEYS) out[action] = [...(DEFAULT_KEY_LIST[action] || [])];
  return out;
}

function defaultBindings() {
  return {
    enabled: true,
    sensitivity: 0.135,
    nativeAim: true,
    aimSensitivity: 0.0015,
    invertY: false,
    menuMouse: true,
    prompts: 'auto',
    keyboardDriving: true,
    vehicleAutoCenter: 'auto',
    nativeActions: true,
    autoPadLayout: true,
    wheelWeaponSwitch: true,
    sprintMode: 'tap',
    keys: defaultKeys(),
  };
}

function parseFlag(input) {
  const s = String(input == null ? '' : input).trim().toLowerCase();
  if (['1', 'on', 'true', 'yes'].includes(s)) return true;
  if (['0', 'off', 'false', 'no'].includes(s)) return false;
  return null;
}

function isUnbound(input) {
  return ['', 'none', 'unbound', 'off'].includes(String(input == null ? '' : input).trim().toLowerCase());
}

function normalizeSprintMode(input) {
  const s = String(input == null ? '' : input).trim().toLowerCase();
  if (s === 'click') return 'click';
  if (s === 'hold' || s === 'holdls') return 'hold';
  if (s === 'tap' || s === 'tapa') return 'tap';
  if (s === 'holda') return 'holda';
  return null;
}

function normalizePrompts(input) {
  const s = String(input == null ? '' : input).trim().toLowerCase();
  if (s === 'auto') return 'auto';
  if (['keys', 'keycaps', 'keyboard', 'kb'].includes(s)) return 'keys';
  if (s === 'xbox') return 'xbox';
  if (['playstation', 'ps', 'dualsense'].includes(s)) return 'playstation';
  return null;
}

function normalizeAutoCenter(input) {
  const s = String(input == null ? '' : input).trim().toLowerCase();
  if (['auto', 'delay', 'pc'].includes(s)) return 'auto';
  if (['0', 'off', 'false', 'no', 'never'].includes(s)) return 'off';
  if (['1', 'on', 'true', 'yes', 'stock'].includes(s)) return 'on';
  return null;
}

function normalizeKey(token) {
  const trimmed = String(token == null ? '' : token).trim();
  if (!trimmed) throw new Error('La tecla no puede estar vacía.');
  const upper = trimmed.toUpperCase();
  if (upper.length === 1 && /[A-Z0-9]/.test(upper)) return upper;
  if (upper.startsWith('0X')) {
    const hex = upper.slice(2);
    if (!/^[0-9A-F]{1,2}$/.test(hex)) throw new Error(`Código de tecla virtual no válido: ${trimmed}`);
    const code = parseInt(hex, 16);
    if (!(code > 0 && code < 255)) throw new Error(`El código de tecla virtual debe estar entre 0x01 y 0xFE: ${trimmed}`);
    return `0x${code.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  if (/^F([1-9]|1[0-2])$/.test(upper)) return upper;
  const num = /^(?:NUMPAD|NUM)([0-9])$/.exec(upper);
  if (num) return `Num${num[1]}`;
  if (Object.prototype.hasOwnProperty.call(PUNCTUATION_VK, upper)) {
    return `0x${PUNCTUATION_VK[upper].toString(16).toUpperCase().padStart(2, '0')}`;
  }
  if (Object.prototype.hasOwnProperty.call(KEY_ALIASES, upper)) return KEY_ALIASES[upper];
  throw new Error(`Tecla no compatible: ${trimmed}`);
}

function canonicalAction(name) {
  const lower = String(name == null ? '' : name).trim().toLowerCase();
  const direct = ACTION_KEYS.find((a) => a.toLowerCase() === lower);
  if (direct) return direct;
  const alias = ACTION_ALIASES.find(([a]) => a.toLowerCase() === lower);
  return alias ? alias[1] : null;
}

function isSingleKeyAction(action) {
  return SINGLE_KEY_ACTIONS.includes(action);
}

const STOCK_KEY_NAMES = {
  '0x01': 'Mouse1', '0x02': 'Mouse2', '0x04': 'Mouse3', '0x05': 'Mouse4',
  '0x06': 'Mouse5', '0x08': 'Backspace', '0x09': 'Tab', '0x0D': 'Enter',
  '0x10': 'Shift', '0x11': 'Ctrl', '0x12': 'Alt', '0x14': 'CapsLock',
  '0x1B': 'Esc', '0x20': 'Space', '0x25': 'Left', '0x26': 'Up',
  '0x27': 'Right', '0x28': 'Down',
};

function stockKeyName(key) {
  if (STOCK_KEY_NAMES[key]) return STOCK_KEY_NAMES[key];
  if (/^0x[0-9A-F]{2}$/i.test(key)) {
    const code = parseInt(key.slice(2), 16);
    if (code >= 0x41 && code <= 0x5A) return String.fromCharCode(code);
  }
  return key;
}

function sameList(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Lee bindings.ini. Devuelve { bindings, extras, warnings } o lanza un error
 * con el número de línea, como el lanzador de VODKA.
 */
function parse(text) {
  const defaults = defaultBindings();
  const b = {
    enabled: true,
    // Valor que usa el juego cuando el archivo no trae la línea.
    sensitivity: 0.045,
    nativeAim: true,
    aimSensitivity: 0.0015,
    invertY: false,
    menuMouse: true,
    prompts: 'auto',
    keyboardDriving: true,
    vehicleAutoCenter: 'auto',
    nativeActions: true,
    autoPadLayout: true,
    wheelWeaponSwitch: true,
    sprintMode: 'tap',
    keys: {},
  };
  for (const action of ACTION_KEYS) b.keys[action] = [];
  const extras = [];
  const warnings = [];
  const seenActions = new Set();
  let explicitLayout = false;
  let sprintModeSet = false;
  let sensitivitySet = false;
  const source = String(text == null ? '' : text).replace(/^\uFEFF/, '');
  const lines = source.split(/\r?\n/);
  for (let idx = 0; idx < lines.length; idx += 1) {
    const rawLine = lines[idx];
    const line = rawLine.split('#')[0].trim();
    if (!line) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      extras.push(rawLine);
      continue;
    }
    const lineNo = idx + 1;
    const eq = line.indexOf('=');
    if (eq < 0) throw new Error(`bindings.ini línea ${lineNo}: se esperaba Clave = Valor`);
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();
    const lower = key.toLowerCase();
    if (lower === 'enabled') {
      const flag = parseFlag(val);
      if (flag == null) throw new Error(`bindings.ini línea ${lineNo}: Enabled no válido`);
      b.enabled = flag;
      continue;
    }
    if (lower === 'sensitivity') {
      const n = Number(val);
      if (!Number.isFinite(n) || n <= 0) throw new Error(`bindings.ini línea ${lineNo}: Sensitivity no válido`);
      b.sensitivity = n;
      sensitivitySet = true;
      continue;
    }
    if (lower === 'aimsensitivity' || lower === 'mousesensitivity') {
      const n = Number(val);
      if (!Number.isFinite(n) || n <= 0) throw new Error(`bindings.ini línea ${lineNo}: AimSensitivity no válido`);
      b.aimSensitivity = n;
      continue;
    }
    if (lower === 'nativeaim') {
      const flag = parseFlag(val);
      if (flag == null) throw new Error(`bindings.ini línea ${lineNo}: NativeAim no válido`);
      b.nativeAim = flag;
      continue;
    }
    if (lower === 'inverty') {
      const flag = parseFlag(val);
      if (flag == null) throw new Error(`bindings.ini línea ${lineNo}: InvertY no válido`);
      b.invertY = flag;
      continue;
    }
    if (lower === 'menumouse') {
      const flag = parseFlag(val);
      if (flag == null) throw new Error(`bindings.ini línea ${lineNo}: MenuMouse no válido`);
      b.menuMouse = flag;
      continue;
    }
    if (lower === 'prompts') {
      const p = normalizePrompts(val);
      if (!p) throw new Error(`bindings.ini línea ${lineNo}: Prompts no válido`);
      b.prompts = p;
      continue;
    }
    if (lower === 'keyboarddriving' || lower === 'keyboard_driving') {
      const flag = parseFlag(val);
      if (flag == null) throw new Error(`bindings.ini línea ${lineNo}: KeyboardDriving no válido`);
      b.keyboardDriving = flag;
      continue;
    }
    if (lower === 'vehicleautocenter' || lower === 'vehicle_auto_center') {
      const v = normalizeAutoCenter(val);
      if (!v) throw new Error(`bindings.ini línea ${lineNo}: VehicleAutoCenter no válido`);
      b.vehicleAutoCenter = v;
      continue;
    }
    if (lower === 'autopadlayout' || lower === 'auto_pad_layout') {
      explicitLayout = true;
      const flag = parseFlag(val);
      if (flag == null) throw new Error(`bindings.ini línea ${lineNo}: AutoPadLayout no válido`);
      b.autoPadLayout = flag;
      continue;
    }
    if (lower === 'nativeactions' || lower === 'native_actions') {
      const flag = parseFlag(val);
      if (flag == null) throw new Error(`bindings.ini línea ${lineNo}: NativeActions no válido`);
      b.nativeActions = flag;
      continue;
    }
    if (lower === 'wheelweaponswitch' || lower === 'wheel_weapon_switch') {
      const flag = parseFlag(val);
      if (flag == null) throw new Error(`bindings.ini línea ${lineNo}: WheelWeaponSwitch no válido`);
      b.wheelWeaponSwitch = flag;
      continue;
    }
    if (lower === 'sprintmode') {
      const mode = normalizeSprintMode(val);
      if (!mode) throw new Error(`bindings.ini línea ${lineNo}: SprintMode no válido`);
      b.sprintMode = mode;
      sprintModeSet = true;
      continue;
    }
    const action = canonicalAction(key);
    if (!action) {
      extras.push(rawLine);
      continue;
    }
    seenActions.add(action);
    if (isSingleKeyAction(action)) b.keys[action] = [];
    if (isUnbound(val)) continue;
    for (const part of val.split(',')) {
      if (isUnbound(part)) continue;
      let norm;
      try {
        norm = normalizeKey(part);
      } catch (err) {
        throw new Error(`bindings.ini línea ${lineNo}: ${err.message}`);
      }
      const list = b.keys[action];
      if (!list.some((k) => k.toLowerCase() === norm.toLowerCase())) list.push(norm);
    }
  }

  if (seenActions.size === 0 && b.enabled) {
    if (!sensitivitySet) b.sensitivity = defaults.sensitivity;
    if (!sprintModeSet) b.sprintMode = defaults.sprintMode;
    b.keys = defaultKeys();
    return { bindings: b, extras, warnings };
  }

  const hornTaken = Object.values(b.keys).flat().some((k) => k === 'N' || k === '0x4E');
  const focusMouseTaken = Object.values(b.keys).flat().some((k) => k === 'Mouse4' || k === '0x05');
  const pitchExplicit = seenActions.has('AircraftPitchForward') || seenActions.has('AircraftPitchBack');
  for (const action of BACKFILL_ACTIONS) {
    if (action === 'Horn' && hornTaken) continue;
    if (pitchExplicit && (action === 'AircraftPitchForward' || action === 'AircraftPitchBack')) continue;
    if (seenActions.has(action)) continue;
    const keys = [...defaults.keys[action]];
    if (action === 'Focus' && focusMouseTaken) {
      const filtered = keys.filter((k) => k !== 'Mouse4');
      b.keys[action] = filtered;
    } else {
      b.keys[action] = keys;
    }
  }
  if (!explicitLayout && seenActions.size) {
    let allStock = true;
    for (const action of ACTION_KEYS) {
      const effective = [];
      for (const key of b.keys[action]) {
        const name = stockKeyName(key);
        if (!effective.includes(name)) effective.push(name);
        if (isSingleKeyAction(action)) break;
      }
      if (!sameList(effective, defaults.keys[action])) { allStock = false; break; }
    }
    b.autoPadLayout = Boolean(seenActions.has('Focus') && allStock);
  }

  for (const action of SINGLE_KEY_ACTIONS) {
    if (b.keys[action].length > 1) {
      warnings.push(`${action} tenía varias teclas; solo se usa la primera (${b.keys[action][0]}).`);
      b.keys[action] = [b.keys[action][0]];
    }
  }
  return { bindings: b, extras, warnings };
}

function formatIni(bindings, extras = []) {
  const b = bindings;
  const out = [];
  out.push('# Edit while the game is closed, or live via F10 -> Controls.');
  out.push('# Multiple keys for one button are separated by commas. Mouse1 = left, Mouse2 = right.');
  out.push(`# These actions accept only one key each: ${SINGLE_KEY_ACTIONS.join(', ')}`);
  out.push('# A-Z, 0-9, named keys (CapsLock, Shift, Ctrl, Alt, Mouse1..5, WheelUp/WheelDown, F1..F12,');
  out.push('# Num0..Num9, Arrows), or Windows virtual key codes such as 0xA2.');
  out.push('# Live hotkeys: F5 = on-foot mode, F6 = cursor lock, F7 = first-person, F8 = auto-center, [/] = AimSensitivity');
  out.push("# Enabled = 0 disables VODKA's mouse and keyboard input.");
  out.push(`Enabled = ${b.enabled ? 1 : 0}`);
  out.push(`Sensitivity = ${b.sensitivity}`);
  out.push(`NativeAim = ${b.nativeAim ? 1 : 0}`);
  out.push(`AimSensitivity = ${b.aimSensitivity}`);
  out.push(`InvertY = ${b.invertY ? 1 : 0}`);
  out.push(`MenuMouse = ${b.menuMouse ? 1 : 0}`);
  out.push(`Prompts = ${b.prompts}`);
  out.push(`KeyboardDriving = ${b.keyboardDriving ? 1 : 0}`);
  out.push(`VehicleAutoCenter = ${b.vehicleAutoCenter}`);
  out.push(`NativeActions = ${b.nativeActions ? 1 : 0}`);
  out.push(`AutoPadLayout = ${b.autoPadLayout ? 1 : 0}`);
  out.push(`WheelWeaponSwitch = ${b.wheelWeaponSwitch ? 1 : 0}`);

  const writeAction = (action, writeNone) => {
    const list = b.keys[action] || [];
    if (list.length) out.push(`${action} = ${list.join(', ')}`);
    else if (writeNone) out.push(`${action} = none`);
  };
  for (const action of ['Headlights', 'QuickThrow', 'SwitchShoulder', 'Dive', 'VehicleAim', 'Horn', 'Handbrake',
    'AircraftYawLeft', 'AircraftYawRight', 'AircraftPitchForward', 'AircraftPitchBack', 'AircraftGear',
    'Focus', 'RightStickMouse']) {
    writeAction(action, true);
  }
  for (const action of ['MoveUp', 'MoveDown', 'MoveLeft', 'MoveRight']) writeAction(action, false);
  writeAction('Sprint', true);
  out.push(`SprintMode = ${b.sprintMode}`);
  for (const action of ['RT', 'LT', 'A', 'B', 'X', 'Y', 'LB', 'RB', 'LS', 'RS', 'Menu', 'View',
    'DpadUp', 'DpadDown', 'DpadLeft', 'DpadRight', 'LookUp', 'LookDown', 'LookLeft', 'LookRight']) {
    writeAction(action, false);
  }
  if (extras && extras.length) out.push(...extras);
  return `${out.join('\n')}\n`;
}

function validateAndNormalizeBindings(b) {
  if (!b || typeof b !== 'object') throw new Error('Controles no válidos.');
  if (!Number.isFinite(b.sensitivity) || b.sensitivity <= 0 || b.sensitivity > 5) {
    throw new Error('La sensibilidad del stick debe estar entre 0.005 y 5.0.');
  }
  if (!Number.isFinite(b.aimSensitivity) || b.aimSensitivity < 0.00005 || b.aimSensitivity > 0.05) {
    throw new Error('La sensibilidad de apuntado 1:1 debe estar entre 0.00005 y 0.05.');
  }
  const sprintMode = normalizeSprintMode(b.sprintMode);
  if (!sprintMode) throw new Error('Modo de sprint no válido.');
  const prompts = normalizePrompts(b.prompts);
  if (!prompts) throw new Error('Estilo de indicaciones no válido.');
  const vehicleAutoCenter = normalizeAutoCenter(b.vehicleAutoCenter);
  if (!vehicleAutoCenter) throw new Error('Auto-centrado de cámara no válido.');
  const keys = {};
  for (const action of ACTION_KEYS) keys[action] = [];
  for (const [rawAction, list] of Object.entries(b.keys || {})) {
    const action = canonicalAction(rawAction);
    if (!action) throw new Error(`Acción de control desconocida: ${rawAction}`);
    if (!Array.isArray(list)) continue;
    const clean = [];
    for (const token of list) {
      if (isUnbound(token)) continue;
      const norm = normalizeKey(token);
      if (!clean.some((k) => k.toLowerCase() === norm.toLowerCase())) clean.push(norm);
    }
    if (clean.length > 1 && isSingleKeyAction(action)) {
      throw new Error(`«${action}» solo admite una tecla.`);
    }
    keys[action] = clean;
  }
  return {
    enabled: b.enabled !== false,
    sensitivity: b.sensitivity,
    nativeAim: b.nativeAim !== false,
    aimSensitivity: b.aimSensitivity,
    invertY: Boolean(b.invertY),
    menuMouse: b.menuMouse !== false,
    prompts,
    keyboardDriving: b.keyboardDriving !== false,
    vehicleAutoCenter,
    nativeActions: b.nativeActions !== false,
    autoPadLayout: b.autoPadLayout !== false,
    wheelWeaponSwitch: b.wheelWeaponSwitch !== false,
    sprintMode,
    keys,
  };
}

function scanEnabled(text) {
  const lines = String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/).reverse();
  for (const raw of lines) {
    const line = raw.split('#')[0];
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    if (line.slice(0, eq).trim().toLowerCase() !== 'enabled') continue;
    const flag = parseFlag(line.slice(eq + 1));
    if (flag != null) return flag;
  }
  return null;
}

function expandValue(text, mapping) {
  let out = String(text == null ? '' : text);
  for (const [token, value] of Object.entries(mapping)) out = out.split(token).join(value == null ? '' : String(value));
  out = out.replace(/%([^%]+)%/g, (m, name) => {
    const v = process.env[name] || process.env[name.toUpperCase()];
    return v == null ? m : v;
  });
  return out;
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text == null ? '' : text), 'utf8').digest('hex');
}

function exeInfoForPort(port) {
  const folder = String((port && port.folder) || '').trim();
  const rawExe = String((port && port.exe) || '').trim();
  if (!folder || !fs.existsSync(folder)) return { installed: false, exeDir: '', exePath: '' };
  let exePath = rawExe;
  if (exePath && !path.isAbsolute(exePath)) exePath = path.join(folder, exePath);
  const exeDir = exePath ? path.dirname(path.resolve(exePath)) : path.resolve(folder);
  const installed = Boolean(exePath && fs.existsSync(exePath));
  return { installed, exeDir, exePath };
}

function isFile(p) {
  try { return fs.statSync(p).isFile(); } catch { return false; }
}
function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

/** truekeys.ini junto al ejecutable del juego: TrueKeys controla teclado y ratón. */
function trueKeysForGame(game) {
  const gameExe = String((game && game.exe) || '').trim();
  if (!gameExe) return '';
  const candidate = path.join(path.dirname(gameExe), 'truekeys.ini');
  return isFile(candidate) ? path.resolve(candidate) : '';
}

/** Resuelve qué bindings.ini usa este port, igual que el lanzador de VODKA. */
function resolveBindingsPath({ port, game, ctx }) {
  const unsupported = { supported: false };
  if (!port || !larpSettings.isBridgePort(port)) return unsupported;
  const info = exeInfoForPort(port);
  if (!info.installed) {
    return { supported: true, installed: false, path: '', exists: false };
  }
  const gameExe = String((game && game.exe) || '');
  const gameDir = gameExe ? path.dirname(gameExe) : '';
  const gameRoot = gameDir && path.basename(gameDir).toLowerCase() === 'game' ? path.dirname(gameDir) : gameDir;
  const mapping = {
    '{gameExe}': gameExe,
    '{gameDir}': gameDir,
    '{gameRoot}': gameRoot,
    '{portDir}': port.folder || '',
    '{exeDir}': info.exeDir,
    '{portsDir}': (ctx && ctx.portsDir) || '',
  };
  const portEnv = (port && port.env && typeof port.env === 'object') ? port.env : {};
  const expandedEnv = {};
  for (const [key, value] of Object.entries(portEnv)) {
    const name = expandValue(key, mapping).trim();
    if (name) expandedEnv[name] = expandValue(value, mapping);
  }
  const spec = { ok: true, env: { ...process.env, ...expandedEnv } };
  const dataDir = larpSettings.resolveDataDir(port, spec) || '';
  // 1) Archivo explícito en LARP_MNK_BINDINGS (solo si existe, como VODKA).
  const rawExplicit = String(portEnv.LARP_MNK_BINDINGS == null ? '' : portEnv.LARP_MNK_BINDINGS).trim().replace(/^["']|["']$/g, '');
  if (rawExplicit) {
    let explicit = expandValue(rawExplicit, mapping).trim();
    if (!path.isAbsolute(explicit)) explicit = path.resolve(port.folder, explicit);
    if (fs.existsSync(explicit)) {
      return { supported: true, installed: true, path: path.resolve(explicit), exists: true, explicit: true };
    }
  }
  // 2) Por defecto: junto al ejecutable; si no se puede escribir allí, VODKA
  //    puede haber creado bindings.ini en la carpeta de datos. Si todavía no
  //    existe ninguno y la carpeta del ejecutable es de solo lectura (p. ej.
  //    Program Files), se elige la carpeta de datos para poder guardar.
  const inGame = path.join(info.exeDir, FILE);
  const inData = dataDir ? path.join(dataDir, FILE) : '';
  let target = inGame;
  if (isDir(inGame) && inData) {
    target = inData;
  } else if (!fs.existsSync(inGame) && inData) {
    if (isFile(inData)) {
      target = inData;
    } else {
      let writable = true;
      try { fs.accessSync(info.exeDir, fs.constants.W_OK); } catch { writable = false; }
      if (!writable) target = inData;
    }
  }
  return { supported: true, installed: true, path: path.resolve(target), exists: fs.existsSync(target), explicit: false };
}

function infoForPort({ port, game, ctx }) {
  const resolved = resolveBindingsPath({ port, game, ctx });
  if (!resolved.supported) return { supported: false };
  const truekeys = trueKeysForGame(game);
  const defaults = defaultKeys();
  if (!resolved.installed) {
    return {
      supported: true, installed: false, truekeys, path: '', exists: false, digest: null, error: null,
      warnings: [], defaults, bindings: null,
    };
  }
  const target = resolved.path;
  if (!isFile(target)) {
    return {
      supported: true, installed: true, truekeys, path: target, exists: false, digest: null, error: null,
      warnings: [], defaults, bindings: defaultBindings(),
    };
  }
  let raw;
  try {
    raw = fs.readFileSync(target, 'utf8');
  } catch (err) {
    return {
      supported: true, installed: true, truekeys, path: target, exists: true, digest: null,
      error: `No se pudo leer bindings.ini: ${err.message}`,
      warnings: [], defaults, bindings: defaultBindings(),
    };
  }
  const digest = sha256(raw);
  try {
    const parsed = parse(raw);
    return {
      supported: true, installed: true, truekeys, path: target, exists: true, digest, error: null,
      warnings: parsed.warnings || [], defaults, bindings: parsed.bindings,
    };
  } catch (err) {
    return {
      supported: true, installed: true, truekeys, path: target, exists: true, digest,
      error: err.message || 'bindings.ini no es válido.',
      warnings: [], defaults, bindings: defaultBindings(),
    };
  }
}

function writeAtomicRetry(file, text) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${file}.paddock-tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, text, 'utf8');
  let lastErr = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (err) {
      lastErr = err;
      const until = Date.now() + 40 + attempt * 40;
      while (Date.now() < until) { /* reintento breve ante bloqueos del antivirus */ }
    }
  }
  try { fs.rmSync(tmp, { force: true }); } catch { /* ignorar */ }
  // Último recurso: escritura directa si el rename atómico sigue fallando.
  try {
    fs.writeFileSync(file, text, 'utf8');
  } catch {
    throw lastErr || new Error('No se pudo escribir bindings.ini.');
  }
}

/**
 * Rescata el `bindings.ini.new` que deja VODKA/LARP cuando su guardado atómico
 * (escribir `.new` y renombrar sobre `bindings.ini`) falla con el archivo en uso
 * (antivirus, indexador u otro proceso): VODKA no reintenta y el cambio se
 * pierde. Aquí se espera a que el `.new` esté estable, se valida y se aplica
 * sin bloquear; si el archivo sigue bloqueado, se reintenta en el siguiente
 * sondeo. Devuelve `{ applied, pending, ... }`.
 */
function repairPendingBindings(target, { minAgeMs = 800, now = Date.now() } = {}) {
  if (!target) return { applied: false, pending: false };
  const tmp = `${target}.new`;
  let stat;
  try {
    stat = fs.statSync(tmp);
  } catch {
    return { applied: false, pending: false };
  }
  if (!stat.isFile()) return { applied: false, pending: false };
  if (minAgeMs > 0 && now - stat.mtimeMs < minAgeMs) return { applied: false, pending: true, waiting: true };
  let raw;
  try {
    raw = fs.readFileSync(tmp, 'utf8');
  } catch (err) {
    return { applied: false, pending: true, error: err.message || String(err) };
  }
  try {
    parse(raw);
  } catch (err) {
    return { applied: false, pending: true, error: `bindings.ini.new no es válido: ${err.message || err}` };
  }
  let targetStat = null;
  try { targetStat = fs.statSync(target); } catch { /* aún no existe */ }
  if (targetStat && targetStat.mtimeMs > stat.mtimeMs + 1000) {
    // El bindings.ini real es posterior: el .new es un resto viejo y no debe pisarlo.
    try { fs.rmSync(tmp, { force: true }); } catch { /* se reintenta después */ }
    return { applied: false, pending: false, stale: true };
  }
  let current = null;
  try { current = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null; } catch { /* se intenta igualmente */ }
  if (current === raw) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* se reintenta después */ }
    return { applied: true, unchanged: true };
  }
  try {
    fs.renameSync(tmp, target);
    return { applied: true };
  } catch (renameErr) {
    // El rename atómico sigue bloqueado: intento directo que no espera en el hilo.
    try {
      fs.writeFileSync(target, raw, 'utf8');
      try { fs.rmSync(tmp, { force: true }); } catch { /* se reintenta después */ }
      return { applied: true, direct: true };
    } catch (writeErr) {
      return { applied: false, pending: true, error: writeErr.message || renameErr.message || String(renameErr) };
    }
  }
}

/**
 * Guarda las teclas editadas en el bindings.ini del port, conservando el resto
 * de ajustes y líneas desconocidas. Comprueba que el archivo no haya cambiado
 * fuera de Paddock desde que se abrió el editor.
 */
function writeForPort({ port, payload, game, ctx }) {
  const resolved = resolveBindingsPath({ port, game, ctx });
  if (!resolved.supported) throw new Error('Este port no usa bindings.ini.');
  if (!resolved.installed) throw new Error('Instala o ubica el port antes de guardar sus controles.');
  const target = resolved.path;
  let raw = '';
  try {
    if (fs.existsSync(target)) raw = fs.readFileSync(target, 'utf8');
  } catch (err) {
    throw new Error(`No se pudo leer bindings.ini: ${err.message}`);
  }
  const exists = fs.existsSync(target);
  const digest = exists ? sha256(raw) : null;
  const expected = payload && Object.prototype.hasOwnProperty.call(payload, 'expectedDigest') ? payload.expectedDigest : undefined;
  // Si el usuario cambia la carpeta/ejecutable del port en la misma edición,
  // el bindings.ini que se leyó al abrir el editor estaba en otra ruta: su
  // digest no debe impedir guardar los controles en la ubicación nueva.
  const normPath = (value) => {
    const resolved = path.resolve(String(value || ''));
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  const expectedPath = payload && typeof payload.expectedPath === 'string' ? payload.expectedPath : '';
  const locationChanged = Boolean(expectedPath) && normPath(expectedPath) !== normPath(target);
  if (expected !== undefined && !locationChanged) {
    if ((exists ? digest : null) !== (expected == null ? null : String(expected))) {
      throw new Error('bindings.ini ha cambiado fuera de Paddock desde que abriste el editor. Vuelve a abrir la configuración del port para cargar los controles actuales.');
    }
  }
  let base;
  let extras = [];
  try {
    if (exists) {
      const parsed = parse(raw);
      base = parsed.bindings;
      extras = parsed.extras || [];
    } else {
      base = defaultBindings();
    }
  } catch {
    // Archivo dañado: se repara al guardar, conservando Enabled si se puede.
    base = defaultBindings();
    const enabled = scanEnabled(raw);
    if (enabled != null) base.enabled = enabled;
    extras = [];
  }
  const incoming = (payload && payload.keys && typeof payload.keys === 'object') ? payload.keys : {};
  for (const [rawAction, list] of Object.entries(incoming)) {
    const action = canonicalAction(rawAction);
    if (!action) throw new Error(`Acción de control desconocida: ${rawAction}`);
    if (!Array.isArray(list)) continue;
    const clean = [];
    for (const token of list) {
      if (isUnbound(token)) continue;
      const norm = normalizeKey(token);
      if (!clean.some((k) => k.toLowerCase() === norm.toLowerCase())) clean.push(norm);
    }
    if (clean.length > 1 && isSingleKeyAction(action)) {
      throw new Error(`«${action}» solo admite una tecla.`);
    }
    base.keys[action] = clean;
  }
  const clean = validateAndNormalizeBindings(base);
  const text = formatIni(clean, extras);
  writeAtomicRetry(target, text);
  return { ok: true, path: target, digest: sha256(text), bindings: clean };
}

module.exports = {
  FILE,
  ACTION_KEYS,
  SINGLE_KEY_ACTIONS,
  DEFAULT_KEY_LIST,
  defaultKeys,
  defaultBindings,
  normalizeKey,
  canonicalAction,
  isSingleKeyAction,
  isUnbound,
  parse,
  formatIni,
  validateAndNormalizeBindings,
  resolveBindingsPath,
  infoForPort,
  writeForPort,
  repairPendingBindings,
  // utilidades para pruebas
  parseFlag,
  normalizeSprintMode,
  normalizePrompts,
  normalizeAutoCenter,
};
