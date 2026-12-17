'use strict';

/**
 * Datos de PortWatch para la vista «Progreso de los ports».
 *
 * Fuentes (instantánea del 17 de diciembre de 2026):
 *  - PortWatch Lab (https://portwatch-vi.xyz, data/community.json): pruebas
 *    comunitarias a 1440p reescalado a 4K con trazado de rayos activado y sin
 *    Frame Generation. La puntuación va de 0 a 100: «Jugable» empieza en 30 y
 *    el resto valora tasa de fotogramas, fidelidad gráfica y uso de memoria.
 *  - PortWatch VI (https://portwatchvi.org/builds/<slug>): seguimiento de
 *    proyectos con puntuación PortWatch VI / BuildWatch, FPS de referencia en
 *    RTX 4070, VRAM/RAM y fallos por hora. Se usa para los ports que Lab aún
 *    no puntúa (o que están retirados/archivados).
 *  - Los ports que no aparecen en ninguno de los dos se muestran como
 *    «Sin datos en PortWatch».
 *
 * Paddock muestra esta instantánea sin conexión; los datos en vivo están en
 * los enlaces de cada ficha.
 */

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

/**
 * Combina la instantánea de PortWatch con el catálogo de Paddock y devuelve
 * las fichas listas para la vista de Progreso.
 */
function buildPortwatchState(catalog = []) {
  const entries = [];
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
    if (LAB[c.id]) {
      entries.push({
        ...base,
        source: 'lab',
        url: `https://portwatch-vi.xyz/#lab-${LAB[c.id].labId}`,
        ...LAB[c.id],
      });
    } else if (VI[c.id]) {
      entries.push({ ...base, source: 'vi', ...VI[c.id] });
    } else {
      entries.push({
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
      });
    }
  }
  const order = { lab: 0, vi: 1, none: 2 };
  entries.sort((a, b) => (order[a.source] - order[b.source]) || ((b.score || 0) - (a.score || 0)));
  let rank = 0;
  for (const entry of entries) {
    entry.rank = entry.source === 'lab' ? (rank += 1) : null;
  }
  return {
    updated: SNAPSHOT.updated,
    label: SNAPSHOT.label,
    totals: SNAPSHOT.totals,
    links: SNAPSHOT.links,
    rules: SNAPSHOT.rules,
    entries,
  };
}

module.exports = { SNAPSHOT, LAB, VI, NO_DATA, memoryValue, buildPortwatchState };
