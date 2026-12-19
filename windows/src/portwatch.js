'use strict';

/**
 * Datos de PortWatch para la vista «Progreso de los ports».
 *
 * La instantánea incluida se usa como respaldo sin conexión. Al iniciar la app
 * y al pulsar «Recargar» se consultan las fuentes en vivo (sin sondeo continuo):
 *  - PortWatch Lab (https://portwatch-vi.xyz/data/community.json): pruebas a
 *    1440p reescalado a 4K con trazado de rayos activado y sin Frame Generation.
 *    La puntuación va de 0 a 100: «Jugable» empieza en 30 y el resto valora tasa
 *    de fotogramas, fidelidad gráfica y uso de memoria.
 *  - PortWatch VI (https://portwatchvi.org/builds): seguimiento de proyectos con
 *    puntuación PortWatch VI / BuildWatch, FPS de referencia en RTX 4070,
 *    VRAM/RAM y fallos por hora. Se usa para los ports que Lab aún no puntúa.
 *  - Los ports que no aparecen en ninguno de los dos se muestran como
 *    «Sin datos en PortWatch».
 */

const http = require('http');
const https = require('https');
const path = require('path');
const { readJsonFile, writeJsonAtomic } = require('./util');

const USER_AGENT = `Paddock-Launcher-Windows/${require('../package.json').version}`;
const LAB_DATA_URL = 'https://portwatch-vi.xyz/data/community.json';
const VI_BUILDS_URL = 'https://portwatchvi.org/builds';
const CACHE_FILE = 'portwatch-cache.json';

const SNAPSHOT = {
  updated: '2026-12-17T12:07:26Z',
  label: '17 dic 2026',
  totals: { testers: 2739, reports: 4317 },
  links: {
    lab: 'https://portwatch-vi.xyz/',
    vi: 'https://portwatchvi.org/builds',
  },
  rules: 'Pruebas a 1440p reescalado a 4K con trazado de rayos activado y sin Frame Generation.',
};

// Valores del Lab para los ports con puntuación en la clasificación principal.
const LAB = {
  "victory-bogdy": {
    "labId": "victory-bogdy",
    "score": 92.9,
    "reached": "playable",
    "playable": true,
    "stages": {
      "loads": 1,
      "boots": 1,
      "menu": 1,
      "world": 1,
      "playable": 1
    },
    "fps": 28.4,
    "render": 0.91,
    "vramGb": 11.7,
    "ramGb": 13,
    "testers": 123,
    "crashesPerHour": 0.55,
    "worksShare": 0.96,
    "fpsRange": [
      26.9,
      29.9
    ],
    "tracks": {
      "perf": 0.9467,
      "render": 0.91,
      "renderCounted": 0.91,
      "memory": 0.778
    },
    "need": {
      "perf": 0,
      "cards": 0,
      "render": 0,
      "memory": 0
    },
    "memoryAtLeast": {
      "vram": false,
      "ram": false
    },
    "byVendor": {
      "NVIDIA": {
        "reports": 28,
        "fps": 26.2
      },
      "AMD": {
        "reports": 88,
        "fps": 29.5
      }
    },
    "byOs": {
      "Windows": {
        "reports": 110,
        "fps": 28
      },
      "Linux": {
        "reports": 6,
        "fps": 27.1
      }
    },
    "rt": "on",
    "status": "testing"
  },
  "vodka": {
    "labId": "vodka",
    "score": 92.7,
    "reached": "playable",
    "playable": true,
    "stages": {
      "loads": 1,
      "boots": 1,
      "menu": 1,
      "world": 1,
      "playable": 1
    },
    "fps": 28.8,
    "render": 0.87,
    "vramGb": 11,
    "ramGb": 12,
    "testers": 625,
    "crashesPerHour": 0.15,
    "worksShare": 0.98,
    "fpsRange": [
      28.1,
      29.5
    ],
    "tracks": {
      "perf": 0.96,
      "render": 0.87,
      "renderCounted": 0.87,
      "memory": 0.82
    },
    "need": {
      "perf": 0,
      "cards": 0,
      "render": 0,
      "memory": 0
    },
    "memoryAtLeast": {
      "vram": false,
      "ram": false
    },
    "byVendor": {
      "NVIDIA": {
        "reports": 520,
        "fps": 28.1
      },
      "AMD": {
        "reports": 95,
        "fps": 30.3
      }
    },
    "byOs": {
      "Windows": {
        "reports": 596,
        "fps": 29.1
      },
      "Linux": {
        "reports": 18,
        "fps": 30.4
      }
    },
    "rt": "on",
    "status": "testing"
  },
  "vodka-rdna": {
    "labId": "vodka-rdna",
    "score": 91.7,
    "reached": "playable",
    "playable": true,
    "stages": {
      "loads": 1,
      "boots": 1,
      "menu": 1,
      "world": 1,
      "playable": 1
    },
    "fps": 30.1,
    "render": 0.8,
    "vramGb": 11.2,
    "ramGb": 11,
    "testers": 81,
    "crashesPerHour": 0.35,
    "worksShare": 0.92,
    "fpsRange": [
      28.6,
      31.7
    ],
    "tracks": {
      "perf": 1,
      "render": 0.8,
      "renderCounted": 0.8,
      "memory": 0.808
    },
    "need": {
      "perf": 0,
      "cards": 0,
      "render": 0,
      "memory": 0
    },
    "memoryAtLeast": {
      "vram": false,
      "ram": false
    },
    "byVendor": {
      "NVIDIA": {
        "reports": 24,
        "fps": 27.3
      },
      "AMD": {
        "reports": 54,
        "fps": 30.4
      }
    },
    "byOs": {
      "Windows": {
        "reports": 74,
        "fps": 29.2
      },
      "Linux": {
        "reports": 4,
        "fps": 30.4
      }
    },
    "rt": "on",
    "status": "testing"
  },
  "darlinglucia": {
    "labId": "darlinglucia",
    "score": 89.7,
    "reached": "playable",
    "playable": true,
    "stages": {
      "loads": 1,
      "boots": 1,
      "menu": 1,
      "world": 1,
      "playable": 1
    },
    "fps": 26.5,
    "render": 0.88,
    "vramGb": 12.5,
    "ramGb": 9,
    "testers": 31,
    "crashesPerHour": 0.19,
    "worksShare": 1,
    "fpsRange": [
      23.8,
      29.5
    ],
    "tracks": {
      "perf": 0.8833,
      "render": 0.88,
      "renderCounted": 0.88,
      "memory": 0.7375
    },
    "need": {
      "perf": 0,
      "cards": 0,
      "render": 0,
      "memory": 0
    },
    "memoryAtLeast": {
      "vram": false,
      "ram": false
    },
    "byVendor": {
      "NVIDIA": {
        "reports": 29,
        "fps": 26.8
      },
      "AMD": {
        "reports": 3,
        "fps": 27.7
      }
    },
    "byOs": {
      "Windows": {
        "reports": 31,
        "fps": 27.7
      }
    },
    "rt": "on",
    "status": "testing"
  },
  "larp-amd": {
    "labId": "larp-amd",
    "score": 89.3,
    "reached": "playable",
    "playable": true,
    "stages": {
      "loads": 1,
      "boots": 1,
      "menu": 1,
      "world": 1,
      "playable": 1
    },
    "fps": 26,
    "render": 0.87,
    "vramGb": 12,
    "ramGb": 11,
    "testers": 408,
    "crashesPerHour": 0.18,
    "worksShare": 0.98,
    "fpsRange": [
      25.1,
      27
    ],
    "tracks": {
      "perf": 0.8667,
      "render": 0.87,
      "renderCounted": 0.87,
      "memory": 0.76
    },
    "need": {
      "perf": 0,
      "cards": 0,
      "render": 0,
      "memory": 0
    },
    "memoryAtLeast": {
      "vram": false,
      "ram": false
    },
    "byVendor": {
      "NVIDIA": {
        "reports": 91,
        "fps": 21.4
      },
      "AMD": {
        "reports": 309,
        "fps": 26.6
      }
    },
    "byOs": {
      "Windows": {
        "reports": 369,
        "fps": 26.3
      },
      "Linux": {
        "reports": 31,
        "fps": 30.7
      }
    },
    "rt": "on",
    "status": "testing"
  },
  "revive": {
    "labId": "victoryx",
    "score": 87.8,
    "reached": "playable",
    "playable": true,
    "stages": {
      "loads": 1,
      "boots": 1,
      "menu": 1,
      "world": 1,
      "playable": 1
    },
    "fps": 25.6,
    "render": 0.81,
    "vramGb": 11.3,
    "ramGb": 12,
    "testers": 40,
    "crashesPerHour": 0.62,
    "worksShare": 0.94,
    "fpsRange": [
      23.3,
      28.1
    ],
    "tracks": {
      "perf": 0.8533,
      "render": 0.81,
      "renderCounted": 0.81,
      "memory": 0.802
    },
    "need": {
      "perf": 0,
      "cards": 0,
      "render": 0,
      "memory": 0
    },
    "memoryAtLeast": {
      "vram": false,
      "ram": false
    },
    "byVendor": {
      "NVIDIA": {
        "reports": 5,
        "fps": 22.7
      },
      "AMD": {
        "reports": 31,
        "fps": 26.7
      }
    },
    "byOs": {
      "Windows": {
        "reports": 32,
        "fps": 26.7
      },
      "Linux": {
        "reports": 4,
        "fps": 25.9
      }
    },
    "rt": "on",
    "status": "testing"
  },
  "larp": {
    "labId": "cnf",
    "score": 86.7,
    "reached": "playable",
    "playable": true,
    "stages": {
      "loads": 1,
      "boots": 1,
      "menu": 1,
      "world": 1,
      "playable": 1
    },
    "fps": 23.2,
    "render": 0.87,
    "vramGb": 12,
    "ramGb": 11,
    "testers": 836,
    "crashesPerHour": 0.34,
    "worksShare": 0.97,
    "fpsRange": [
      22.4,
      24.1
    ],
    "tracks": {
      "perf": 0.7733,
      "render": 0.87,
      "renderCounted": 0.87,
      "memory": 0.76
    },
    "need": {
      "perf": 0,
      "cards": 0,
      "render": 0,
      "memory": 0
    },
    "memoryAtLeast": {
      "vram": false,
      "ram": false
    },
    "byVendor": {
      "NVIDIA": {
        "reports": 639,
        "fps": 22.1
      },
      "AMD": {
        "reports": 181,
        "fps": 24.2
      },
      "Intel": {
        "reports": 4,
        "fps": 27.6
      }
    },
    "byOs": {
      "Windows": {
        "reports": 758,
        "fps": 23.6
      },
      "Linux": {
        "reports": 64,
        "fps": 25.2
      }
    },
    "rt": "on",
    "status": "testing"
  },
  "clancy": {
    "labId": "clancy-larp",
    "score": 42.9,
    "reached": "playable",
    "playable": true,
    "stages": {
      "loads": 1,
      "boots": 1,
      "menu": 1,
      "world": 1,
      "playable": 1
    },
    "fps": null,
    "render": 0.9,
    "vramGb": 8.8,
    "ramGb": 18,
    "testers": 34,
    "crashesPerHour": 0.03,
    "worksShare": 0.91,
    "fpsRange": null,
    "tracks": {
      "perf": 0,
      "render": 0.9,
      "renderCounted": 0,
      "memory": 0.922
    },
    "need": {
      "perf": 1,
      "cards": 0,
      "render": 0,
      "memory": 0
    },
    "memoryAtLeast": {
      "vram": true,
      "ram": true
    },
    "byVendor": {
      "NVIDIA": {
        "reports": 20,
        "fps": 24.4
      },
      "AMD": {
        "reports": 14,
        "fps": 19.8
      }
    },
    "byOs": {
      "Windows": {
        "reports": 32,
        "fps": 22.1
      }
    },
    "rt": "on",
    "status": "testing"
  },
  "kestrel": {
    "labId": "kestrel-next",
    "score": 41,
    "reached": "playable",
    "playable": true,
    "stages": {
      "loads": 1,
      "boots": 1,
      "menu": 1,
      "world": 1,
      "playable": 1
    },
    "fps": null,
    "render": null,
    "vramGb": 11.6,
    "ramGb": 10,
    "testers": 28,
    "crashesPerHour": 0.25,
    "worksShare": 0.8,
    "fpsRange": null,
    "tracks": {
      "perf": 0,
      "render": 0,
      "renderCounted": 0,
      "memory": 0.784
    },
    "need": {
      "perf": 2,
      "cards": 0,
      "render": 1,
      "memory": 0
    },
    "memoryAtLeast": {
      "vram": false,
      "ram": false
    },
    "byVendor": {
      "NVIDIA": {
        "reports": 14,
        "fps": 21.7
      },
      "AMD": {
        "reports": 13,
        "fps": 27.8
      }
    },
    "byOs": {
      "Windows": {
        "reports": 24,
        "fps": 21.7
      },
      "Linux": {
        "reports": 3,
        "fps": 28.2
      }
    },
    "rt": "on",
    "status": "testing"
  },
  "smoothlarp": {
    "labId": "larp",
    "score": 30,
    "reached": "playable",
    "playable": true,
    "stages": {
      "loads": 1,
      "boots": 1,
      "menu": 1,
      "world": 1,
      "playable": 1
    },
    "fps": null,
    "render": null,
    "vramGb": null,
    "ramGb": null,
    "testers": 23,
    "crashesPerHour": 0.02,
    "worksShare": 0.85,
    "fpsRange": null,
    "tracks": {
      "perf": 0,
      "render": 0,
      "renderCounted": 0,
      "memory": 0
    },
    "need": {
      "perf": 4,
      "cards": 0,
      "render": 3,
      "memory": 3
    },
    "memoryAtLeast": {
      "vram": false,
      "ram": false
    },
    "byVendor": {
      "NVIDIA": {
        "reports": 15,
        "fps": 18.2
      }
    },
    "byOs": {
      "Windows": {
        "reports": 16,
        "fps": 18.2
      }
    },
    "rt": "on",
    "status": "testing"
  },
  "justcity": {
    "labId": "justcity",
    "score": 27,
    "reached": "world",
    "playable": false,
    "stages": {
      "loads": 1,
      "boots": 1,
      "menu": 1,
      "world": 1,
      "playable": 0.5
    },
    "fps": null,
    "render": null,
    "vramGb": null,
    "ramGb": null,
    "testers": 24,
    "crashesPerHour": 1.93,
    "worksShare": 0.77,
    "fpsRange": null,
    "tracks": {
      "perf": 0,
      "render": 0,
      "renderCounted": 0,
      "memory": 0
    },
    "need": {
      "perf": 4,
      "cards": 0,
      "render": 2,
      "memory": 2
    },
    "memoryAtLeast": {
      "vram": true,
      "ram": true
    },
    "byVendor": {
      "NVIDIA": {
        "reports": 17,
        "fps": 15.4
      },
      "AMD": {
        "reports": 5,
        "fps": 15.3
      }
    },
    "byOs": {
      "Windows": {
        "reports": 21,
        "fps": 15.3
      }
    },
    "rt": "on",
    "status": "testing"
  }
};

// Ports que no están en la clasificación principal de Lab: datos de PortWatch VI.
// tracks.memory se calcula con la misma fórmula que usa PortWatch Lab.
const MEMORY_CURVE = {
  vram: [[8, 1], [10, 0.8], [12, 0.6], [16, 0.3], [20, 0.1], [24, 0]],
  ram: [[16, 1], [24, 0.7], [32, 0.4], [48, 0.1], [64, 0]],
};

function slide(points, x) {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i += 1) {
    if (x <= points[i][0]) {
      const [x0, y0] = points[i - 1];
      const [x1, y1] = points[i];
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return points[points.length - 1][1];
}

/** Misma puntuación de memoria (0-1) que PortWatch Lab: 60 % VRAM + 40 % RAM. */
function memoryValue({ vramGb, ramGb } = {}) {
  const v = +vramGb > 0 ? slide(MEMORY_CURVE.vram, +vramGb) : null;
  const r = +ramGb > 0 ? slide(MEMORY_CURVE.ram, +ramGb) : null;
  if (v == null && r == null) return 0;
  if (v == null) return r;
  if (r == null) return v;
  return 0.6 * v + 0.4 * r;
}

const VI_RAW = {
  'larp-more-better': {
    slug: 'larp-more-better', score: 96.0, scoreKind: 'BuildWatch',
    fps: 32.0, vramGb: 9.8, ramGb: 12, crashesPerHour: 0.3,
    note: 'PortWatch Lab aún no tiene informes suficientes (2 probadores); estos datos son de PortWatch VI.',
  },
  vesper: {
    slug: 'vesper', score: 94.0, scoreKind: 'BuildWatch',
    fps: 30.4, vramGb: 9.8, ramGb: 12, crashesPerHour: 0.35,
    tag: 'Archivado', note: 'Repositorio archivado; PortWatch VI conserva su última referencia.',
  },
  shadder: {
    slug: 'shadder', score: 93.0, scoreKind: 'BuildWatch',
    fps: 31.2, vramGb: 9.6, ramGb: 12, crashesPerHour: 0.34,
  },
  dilih: {
    slug: 'larp-dilih', score: 92.0, scoreKind: 'BuildWatch',
    fps: 27.6, vramGb: 10, ramGb: 12, crashesPerHour: 0.35,
  },
  mandy: {
    slug: 'mandy', score: 79.0, scoreKind: 'BuildWatch',
    fps: 21.5, vramGb: 10.6, ramGb: 12, crashesPerHour: 0.58,
    tag: 'Archivado',
  },
  revictory: {
    slug: 'revictory', score: 75.6, scoreKind: 'PortWatch VI',
    secondaryScore: { kind: 'BuildWatch', score: 82.0 },
    fps: 19.0, vramGb: 10.8, ramGb: 12, crashesPerHour: 0.62,
    tag: 'DMCA',
  },
  darner: {
    slug: 'darner', score: 75.5, scoreKind: 'PortWatch VI',
    secondaryScore: { kind: 'BuildWatch', score: 83.0 },
    fps: 20.1, vramGb: 10.8, ramGb: 12, crashesPerHour: 0.64,
    tag: 'Archivado',
  },
  'larp-xmem': {
    slug: 'larp-xmem', score: 27.0, scoreKind: 'PortWatch VI',
    fps: 26.7, vramGb: 13.1, ramGb: 13, crashesPerHour: 0.03,
    tag: 'Archivado',
  },
};

const VI = {};
for (const [portId, rec] of Object.entries(VI_RAW)) {
  VI[portId] = {
    ...rec,
    url: `https://portwatchvi.org/builds/${rec.slug}`,
    stages: null,
    testers: null,
    worksShare: null,
    fpsRange: null,
    needed: null,
    memoryAtLeast: { vram: false, ram: false },
    tracks: {
      perf: Math.min(1, (Number(rec.fps) || 0) / 30),
      render: 0,
      renderCounted: 0,
      memory: Math.round(memoryValue(rec) * 10000) / 10000,
    },
  };
}

const NO_DATA = {
  cgbj: 'PortWatch no tiene ficha de este port: su repositorio ya no está disponible y no figura en el ranking comunitario.',
  leila: 'PortWatch no puntúa a Leila como port: es un lanzador todo en uno que prepara y usa otros motores.',
  xcl: 'PortWatch no tiene datos de XCL: no publica binarios y sigue en desarrollo.',
};

// Alias entre ids del catálogo de Paddock y las fichas de PortWatch.
const LAB_ALIASES = {
  revive: 'victoryx',
  larp: 'cnf',
  clancy: 'clancy-larp',
  kestrel: 'kestrel-next',
  smoothlarp: 'larp',
};

const VI_SLUG_BY_PORT = {};
for (const [portId, rec] of Object.entries(VI_RAW)) VI_SLUG_BY_PORT[portId] = rec.slug;

function own(obj, key) {
  return Boolean(obj && Object.prototype.hasOwnProperty.call(obj, key));
}

function finiteNumber(value) {
  if (value == null || value === '' || typeof value === 'boolean') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function latestIso(values) {
  let best = null;
  let bestTime = -Infinity;
  for (const value of values) {
    if (!value) continue;
    const time = Date.parse(value);
    if (!Number.isNaN(time) && time > bestTime) {
      bestTime = time;
      best = value;
    }
  }
  return best;
}

function labBuildIdFor(portId) {
  if (LAB_ALIASES[portId]) return LAB_ALIASES[portId];
  if (LAB[portId] && LAB[portId].labId) return LAB[portId].labId;
  return portId;
}

function normalizeByVendor(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [name, rec] of Object.entries(raw)) {
    if (!name || ['__proto__', 'constructor', 'prototype'].includes(name)) continue;
    if (!rec || typeof rec !== 'object') continue;
    out[name] = { reports: finiteNumber(rec.reports), fps: finiteNumber(rec.fps) };
  }
  return out;
}

function normalizeByOs(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [name, rec] of Object.entries(raw)) {
    if (!['Windows', 'Linux', 'macOS'].includes(name)) continue;
    if (!rec || typeof rec !== 'object') continue;
    out[name] = { reports: finiteNumber(rec.reports), fps: finiteNumber(rec.fps) };
  }
  return out;
}

function normalizeLabBuild(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const gta = raw.gta && typeof raw.gta === 'object' ? raw.gta : {};
  const lab = raw.lab && typeof raw.lab === 'object' ? raw.lab : {};
  const tracks = lab.tracks && typeof lab.tracks === 'object' ? lab.tracks : {};
  const need = raw.need && typeof raw.need === 'object' ? raw.need : {};
  const mem = raw.memoryAtLeast && typeof raw.memoryAtLeast === 'object' ? raw.memoryAtLeast : {};
  const fpsRange = Array.isArray(raw.fpsRange)
    ? raw.fpsRange.map(finiteNumber).filter((n) => n != null)
    : null;
  return {
    name: String(raw.name || ''),
    repo: String(raw.repo || ''),
    status: String(raw.status || ''),
    lab: {
      score: finiteNumber(lab.score),
      reached: String(lab.reached || 'groundwork'),
      playable: Boolean(lab.playable),
      tracks: {
        perf: finiteNumber(tracks.perf),
        render: finiteNumber(tracks.render),
        renderCounted: finiteNumber(tracks.renderCounted),
        memory: finiteNumber(tracks.memory),
      },
    },
    gta: {
      loads: finiteNumber(gta.loads),
      boots: finiteNumber(gta.boots),
      menu: finiteNumber(gta.menu),
      world: finiteNumber(gta.world),
      playable: finiteNumber(gta.playable),
      render: finiteNumber(gta.render),
      fps: finiteNumber(gta.fps),
      vramGb: finiteNumber(gta.vramGb),
      ramGb: finiteNumber(gta.ramGb),
    },
    testers: finiteNumber(raw.testers),
    crashesPerHour: finiteNumber(raw.crashesPerHour),
    worksShare: finiteNumber(raw.worksShare),
    fpsRange: fpsRange && fpsRange.length ? fpsRange : null,
    need: {
      perf: finiteNumber(need.perf) || 0,
      cards: finiteNumber(need.cards) || 0,
      render: finiteNumber(need.render) || 0,
      memory: finiteNumber(need.memory) || 0,
    },
    memoryAtLeast: { vram: Boolean(mem.vram), ram: Boolean(mem.ram) },
    byVendor: normalizeByVendor(raw.byVendor),
    byOs: normalizeByOs(raw.byOs),
    rt: raw.rt != null ? String(raw.rt) : 'on',
  };
}

/** Lee data/community.json de PortWatch Lab. */
function parseCommunityJson(input) {
  const doc = typeof input === 'string' ? JSON.parse(input) : input;
  if (!doc || typeof doc !== 'object' || !doc.builds || typeof doc.builds !== 'object' || Array.isArray(doc.builds)) {
    throw new Error('PortWatch Lab devolvió un formato inesperado.');
  }
  const builds = Object.create(null);
  for (const key of Object.keys(doc.builds)) {
    if (!key || ['__proto__', 'constructor', 'prototype'].includes(key)) continue;
    const build = normalizeLabBuild(doc.builds[key]);
    if (build) builds[key] = build;
  }
  if (!Object.keys(builds).length) throw new Error('PortWatch Lab no devolvió datos de ports.');
  const totals = doc.totals && typeof doc.totals === 'object'
    ? { testers: finiteNumber(doc.totals.testers) || 0, reports: finiteNumber(doc.totals.reports) || 0 }
    : null;
  return {
    updated: typeof doc.updated === 'string' ? doc.updated : null,
    totals,
    builds,
  };
}

function normalizeViBuild(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const safeNum = (v) => finiteNumber(v);
  const gpus = Array.isArray(raw.gpus)
    ? raw.gpus.map((g) => String(g).toLowerCase()).filter((g) => ['nvidia', 'amd', 'intel'].includes(g))
    : [];
  const platforms = Array.isArray(raw.platforms)
    ? raw.platforms.map((p) => String(p).toLowerCase()).filter((p) => ['windows', 'linux', 'macos'].includes(p))
    : [];
  return {
    slug: String(raw.slug || ''),
    name: String(raw.name || ''),
    rank: safeNum(raw.rank),
    status: String(raw.status || ''),
    latestVersion: raw.latestVersion != null ? String(raw.latestVersion) : '',
    portwatchScore: safeNum(raw.portwatchScore),
    buildwatchScore: safeNum(raw.buildwatchScore),
    milestone: raw.milestone != null ? String(raw.milestone) : '',
    refFps: safeNum(raw.refFps),
    refFpsRange: Array.isArray(raw.refFpsRange)
      ? raw.refFpsRange.map(safeNum).filter((n) => n != null)
      : null,
    fidelityPct: safeNum(raw.fidelityPct),
    vramGb: safeNum(raw.vramGb),
    ramGb: safeNum(raw.ramGb),
    crashesPerHour: safeNum(raw.crashesPerHour),
    testersCount: safeNum(raw.testersCount),
    platforms,
    gpus,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    labDate: typeof raw.labDate === 'string' ? raw.labDate : null,
  };
}

function extractJsonArray(text, start) {
  if (text[start] !== '[') return -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
    } else if (ch === '[') {
      depth += 1;
    } else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Extrae la lista de builds del HTML de portwatchvi.org/builds (React Flight). */
function parseViBuildsHtml(html) {
  const source = String(html || '');
  if (!source) throw new Error('PortWatch VI devolvió una respuesta vacía.');
  const pushRe = /self\.__next_f\.push\(\[1,("(?:\\.|[^"\\])*")\]\)/g;
  let flight = '';
  let match;
  while ((match = pushRe.exec(source))) {
    try {
      flight += JSON.parse(match[1]);
    } catch {
      /* fragmento no legible: seguimos con el resto */
    }
  }
  let rawBuilds = null;
  const marker = /"builds"\s*:\s*\[/g;
  while ((match = marker.exec(flight))) {
    const start = flight.indexOf('[', match.index);
    const end = extractJsonArray(flight, start);
    if (end < 0) continue;
    try {
      const arr = JSON.parse(flight.slice(start, end + 1));
      if (Array.isArray(arr) && arr.some((b) => b && b.slug)) {
        rawBuilds = arr;
        break;
      }
    } catch {
      /* probamos con la siguiente coincidencia */
    }
  }
  if (!rawBuilds) throw new Error('PortWatch VI devolvió un formato inesperado.');
  const builds = Object.create(null);
  let updated = null;
  for (const raw of rawBuilds) {
    if (!raw || typeof raw !== 'object') continue;
    const slug = String(raw.slug || '').trim().toLowerCase();
    if (!slug || ['__proto__', 'constructor', 'prototype'].includes(slug)) continue;
    const build = normalizeViBuild({ ...raw, slug });
    if (!build) continue;
    builds[slug] = build;
    updated = latestIso([updated, build.labDate, build.updatedAt]);
  }
  if (!Object.keys(builds).length) throw new Error('PortWatch VI no devolvió datos de ports.');
  return { updated, builds };
}

function requestText(targetUrl, { timeoutMs = 12000, redirects = 4 } = {}) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      reject(new Error('URL de PortWatch no válida.'));
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      reject(new Error('Protocolo no permitido al consultar PortWatch.'));
      return;
    }
    const client = parsed.protocol === 'http:' ? http : https;
    const req = client.get(parsed, {
      headers: { 'User-Agent': USER_AGENT, Accept: '*/*', 'Accept-Encoding': 'identity' },
    }, (res) => {
      const status = res.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        res.resume();
        if (redirects <= 0) {
          reject(new Error('Demasiadas redirecciones al consultar PortWatch.'));
          return;
        }
        let next;
        try {
          next = new URL(res.headers.location, parsed);
        } catch {
          reject(new Error('Redirección no válida al consultar PortWatch.'));
          return;
        }
        const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(next.hostname);
        if (parsed.protocol === 'https:' && next.protocol === 'http:' && !loopback) {
          reject(new Error('PortWatch intentó redirigir a una conexión no segura.'));
          return;
        }
        requestText(next.toString(), { timeoutMs, redirects: redirects - 1 }).then(resolve, reject);
        return;
      }
      if (status < 200 || status >= 300) {
        res.resume();
        reject(new Error(`HTTP ${status} al consultar ${parsed.host}.`));
        return;
      }
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Tiempo de espera agotado al consultar PortWatch.')));
    req.on('error', reject);
  });
}

/**
 * Consulta ambas fuentes en paralelo una sola vez. Si una falla, devuelve los
 * datos de la otra marcando `partial`; si fallan las dos, lanza error.
 */
async function fetchLivePortwatch({
  fetchText = requestText,
  timeoutMs = 12000,
  labUrl = process.env.PADDOCK_PORTWATCH_LAB_URL || LAB_DATA_URL,
  viUrl = process.env.PADDOCK_PORTWATCH_VI_URL || VI_BUILDS_URL,
} = {}) {
  const [labRes, viRes] = await Promise.allSettled([
    Promise.resolve().then(() => fetchText(labUrl, { timeoutMs })).then(parseCommunityJson),
    Promise.resolve().then(() => fetchText(viUrl, { timeoutMs })).then(parseViBuildsHtml),
  ]);
  const lab = labRes.status === 'fulfilled' ? labRes.value : null;
  const vi = viRes.status === 'fulfilled' ? viRes.value : null;
  const labError = lab ? '' : String((labRes.reason && labRes.reason.message) || labRes.reason || 'Error desconocido');
  const viError = vi ? '' : String((viRes.reason && viRes.reason.message) || viRes.reason || 'Error desconocido');
  if (!lab && !vi) throw new Error(`No se pudo consultar PortWatch (${labError}; ${viError}).`);
  const fetchedAt = new Date().toISOString();
  return {
    fetchedAt,
    updated: latestIso([lab && lab.updated, vi && vi.updated]) || fetchedAt,
    labUpdated: (lab && lab.updated) || null,
    viUpdated: (vi && vi.updated) || null,
    totals: (lab && lab.totals) || SNAPSHOT.totals,
    labBuilds: lab ? lab.builds : null,
    viBuilds: vi ? vi.builds : null,
    partial: !lab || !vi,
    errors: { lab: labError, vi: viError },
  };
}

/** Conserva la última fuente válida cuando una actualización parcial falla. */
function mergeLiveData(previous, fresh) {
  if (!fresh || !fresh.partial || !previous) return fresh;
  const merged = { ...fresh };
  if (!fresh.labBuilds && previous.labBuilds) {
    merged.labBuilds = previous.labBuilds;
    merged.labUpdated = previous.labUpdated || null;
  }
  if (!fresh.viBuilds && previous.viBuilds) {
    merged.viBuilds = previous.viBuilds;
    merged.viUpdated = previous.viUpdated || null;
  }
  merged.updated = latestIso([merged.labUpdated, merged.viUpdated, fresh.updated]) || fresh.fetchedAt;
  return merged;
}

function cachePath(dataDir) {
  return path.join(dataDir, CACHE_FILE);
}

function loadLiveCache(dataDir) {
  if (!dataDir) return null;
  const raw = readJsonFile(cachePath(dataDir), null);
  if (!raw || raw.version !== 1 || !raw.data || typeof raw.data !== 'object') return null;
  const data = raw.data;
  if (!data.fetchedAt || (!data.labBuilds && !data.viBuilds)) return null;
  return data;
}

function saveLiveCache(dataDir, data) {
  if (!dataDir || !data) return;
  writeJsonAtomic(cachePath(dataDir), { version: 1, savedAt: new Date().toISOString(), data }, { pretty: false });
}

function liveLabEntry(base, labKey, build) {
  const lab = build.lab || {};
  const gta = build.gta || {};
  const tracks = lab.tracks || {};
  return {
    ...base,
    source: 'lab',
    labId: labKey,
    url: `https://portwatch-vi.xyz/#lab-${labKey}`,
    score: lab.score != null ? lab.score : null,
    reached: lab.reached || 'groundwork',
    playable: Boolean(lab.playable),
    stages: {
      loads: gta.loads || 0,
      boots: gta.boots || 0,
      menu: gta.menu || 0,
      world: gta.world || 0,
      playable: gta.playable || 0,
    },
    fps: gta.fps != null ? gta.fps : null,
    render: gta.render != null ? gta.render : null,
    vramGb: gta.vramGb != null ? gta.vramGb : null,
    ramGb: gta.ramGb != null ? gta.ramGb : null,
    testers: build.testers != null ? build.testers : null,
    crashesPerHour: build.crashesPerHour != null ? build.crashesPerHour : null,
    worksShare: build.worksShare != null ? build.worksShare : null,
    fpsRange: build.fpsRange || null,
    tracks: {
      perf: tracks.perf || 0,
      render: tracks.render != null ? tracks.render : 0,
      renderCounted: tracks.renderCounted != null ? tracks.renderCounted : 0,
      memory: tracks.memory || 0,
    },
    need: build.need || { perf: 0, cards: 0, render: 0, memory: 0 },
    memoryAtLeast: build.memoryAtLeast || { vram: false, ram: false },
    byVendor: build.byVendor || {},
    byOs: build.byOs || {},
    rt: build.rt || 'on',
    status: build.status || '',
  };
}

function liveViEntry(base, slug, build) {
  const portwatchScore = build.portwatchScore;
  const buildwatchScore = build.buildwatchScore;
  const primaryPortwatch = portwatchScore != null;
  const score = primaryPortwatch ? portwatchScore : buildwatchScore;
  const scoreKind = primaryPortwatch ? 'PortWatch VI' : 'BuildWatch';
  const secondaryScore = primaryPortwatch && buildwatchScore != null && buildwatchScore !== score
    ? { kind: 'BuildWatch', score: buildwatchScore }
    : null;
  const fps = build.refFps;
  const vramGb = build.vramGb;
  const ramGb = build.ramGb;
  const vendors = Array.isArray(base.vendors) ? base.vendors.slice() : [];
  for (const gpu of build.gpus || []) {
    if (!vendors.includes(gpu)) vendors.push(gpu);
  }
  const status = String(build.status || '').toLowerCase();
  const tag = (status === 'dmca_451' || status === 'dmca')
    ? 'DMCA'
    : (['retired', 'archived', 'saved', 'removed'].includes(status) ? 'Archivado' : '');
  const byOs = {};
  for (const platform of build.platforms || []) {
    if (platform === 'windows') byOs.Windows = { reports: 0, fps: null };
    else if (platform === 'linux') byOs.Linux = { reports: 0, fps: null };
  }
  return {
    ...base,
    vendors,
    source: 'vi',
    slug,
    url: `https://portwatchvi.org/builds/${slug}`,
    score: score != null ? score : null,
    scoreKind,
    secondaryScore,
    fps,
    render: build.fidelityPct != null ? build.fidelityPct / 100 : null,
    vramGb,
    ramGb,
    crashesPerHour: build.crashesPerHour,
    testers: build.testersCount,
    tag,
    note: '',
    stages: null,
    worksShare: null,
    fpsRange: build.refFpsRange || null,
    needed: null,
    memoryAtLeast: { vram: false, ram: false },
    tracks: {
      perf: fps != null ? Math.min(1, (Number(fps) || 0) / 30) : 0,
      render: 0,
      renderCounted: 0,
      memory: Math.round(memoryValue({ vramGb, ramGb }) * 10000) / 10000,
    },
    reached: build.milestone || null,
    playable: build.milestone === 'playable',
    byVendor: {},
    byOs,
    status: build.status || '',
  };
}

function snapshotEntryFor(c, base) {
  if (LAB[c.id]) {
    return {
      ...base,
      source: 'lab',
      url: `https://portwatch-vi.xyz/#lab-${LAB[c.id].labId}`,
      ...LAB[c.id],
    };
  }
  if (VI[c.id]) return { ...base, source: 'vi', ...VI[c.id] };
  return {
    ...base,
    source: 'none',
    score: null,
    fps: null,
    render: null,
    vramGb: null,
    ramGb: null,
    crashesPerHour: null,
    testers: null,
    note: NO_DATA[c.id] || 'PortWatch todavía no tiene datos de este port.',
  };
}

function liveEntryFor(c, base, live) {
  const labKey = labBuildIdFor(c.id);
  if (live.labBuilds) {
    const build = own(live.labBuilds, labKey) ? live.labBuilds[labKey] : null;
    const status = String((build && build.status) || '').toLowerCase();
    if (build && status !== 'retired' && status !== 'archived') {
      return liveLabEntry(base, labKey, build);
    }
  } else if (LAB[c.id]) {
    return snapshotEntryFor(c, base);
  }

  const slug = VI_SLUG_BY_PORT[c.id] || c.id;
  if (live.viBuilds) {
    const build = own(live.viBuilds, slug) ? live.viBuilds[slug] : null;
    if (build) return liveViEntry(base, slug, build);
  } else if (VI[c.id]) {
    return snapshotEntryFor(c, base);
  }

  const labRaw = live.labBuilds && own(live.labBuilds, labKey) ? live.labBuilds[labKey] : null;
  const retired = Boolean(labRaw && ['retired', 'archived'].includes(String(labRaw.status || '').toLowerCase()));
  return {
    ...base,
    source: 'none',
    score: null,
    fps: null,
    render: null,
    vramGb: null,
    ramGb: null,
    crashesPerHour: null,
    testers: null,
    note: NO_DATA[c.id] || (retired
      ? 'PortWatch ya no muestra datos activos de este port.'
      : 'PortWatch todavía no tiene datos de este port.'),
  };
}

/**
 * Combina la instantánea (o los datos en vivo) de PortWatch con el catálogo de
 * Paddock y devuelve las fichas listas para la vista de Progreso.
 */
function buildPortwatchState(catalog = [], live = null) {
  const entries = [];
  const hasLive = Boolean(live && (live.labBuilds || live.viBuilds));
  for (const c of catalog) {
    const base = {
      portId: c.id,
      name: c.name,
      monogram: c.monogram || String(c.name || '?').slice(0, 1),
      icon: c.icon || '',
      colors: c.colors || [],
      repo: c.repo || '',
      vendors: Array.isArray(c.win && c.win.vendors) ? c.win.vendors.slice() : [],
    };
    entries.push(hasLive ? liveEntryFor(c, base, live) : snapshotEntryFor(c, base));
  }
  const order = { lab: 0, vi: 1, none: 2 };
  entries.sort((a, b) => (order[a.source] - order[b.source]) || ((b.score || 0) - (a.score || 0)));
  let rank = 0;
  for (const entry of entries) {
    entry.rank = entry.source === 'lab' ? (rank += 1) : null;
  }
  return {
    updated: (hasLive && live.updated) || SNAPSHOT.updated,
    label: hasLive ? '' : SNAPSHOT.label,
    totals: (hasLive && live.totals) || SNAPSHOT.totals,
    links: SNAPSHOT.links,
    rules: SNAPSHOT.rules,
    entries,
  };
}

module.exports = {
  SNAPSHOT,
  LAB,
  VI,
  NO_DATA,
  memoryValue,
  buildPortwatchState,
  parseCommunityJson,
  parseViBuildsHtml,
  fetchLivePortwatch,
  mergeLiveData,
  loadLiveCache,
  saveLiveCache,
};
