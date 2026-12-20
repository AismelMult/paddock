'use strict';

/**
 * Traducción de la interfaz al inglés (la app se escribe en español como
 * idioma fuente y se traduce en tiempo de ejecución al inglés).
 *
 * - El idioma por defecto es el inglés; en Ajustes → Apariencia se puede
 *   cambiar a Español (y se guarda en config.json como settings.language).
 * - Los textos exactos están en EN; los textos con valores dinámicos (números,
 *   nombres de port, horas…) se resuelven con RULES (expresiones regulares).
 * - Un MutationObserver traduce también el contenido que se pinta más tarde
 *   (modales, toasts, cuerpo del editor, actualizaciones de estado…), sin tener
 *   que envolver cada plantilla HTML.
 */
(function () {
  const EN = window.PADDOCK_I18N_EN || {};
  const TPL = (window.PADDOCK_I18N_TPL || []).map((r) => [new RegExp(r[0]), r[1]]);
  const RULES = (window.PADDOCK_I18N_RULES || []).map((r) => [new RegExp(r[0], r[1]), r[2]]);
  const HAS_LETTERS = /[A-Za-zÀ-ÿ]/;

  const ATTRS = ['title', 'placeholder', 'aria-label'];
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'SVG']);
  // Elementos que nunca se traducen (nombres propios, datos externos, logs…).
  const SKIP_SELECTORS = '[translate="no"],[data-i18n-skip],.log-view,.preview-cmd,.preview-env,.release-notes,.release-notes pre,.notes-code,.mod-card-summary,.mod-card-blocked,.mod-detail-lead,.mod-detail-text';
  // Solo se registran textos que parecen español; así unmatched() no se llena
  // de nombres propios, números ni descripciones externas ya en inglés.
  const SPANISH_HINT = /[áéíóúüñ¿¡]|\b(?:de|la|las|los|que|para|por|una|uno|del|al|más|pero|sus|esta|este|desde|hasta|entre|cuando|puedes|debes|hay|está|están|todavía|también|cada|solo|sólo|muy|nuestro|nuestra|tus|aún|hacer|usar|abrir|cerrar|guardar|cargar|jugar|partida|partidas|puerto|puertos|ajuste|ajustes|opción|opciones|instalado|instalada|instalar|desinstalar|actualizar|versión|archivo|archivos|carpeta|carpetas|borrar|crear|copia|copias|fallo|ningún|ninguna|detectado|detectada|ejecutable|cargando|listo|lista|ventana|descargar|descarga|progreso|historial|configuración|seguridad|biblioteca|comunidad|controles|guardadas|reciente|última|primera|nuevo|nueva|mejor|peor|reintentar|volver|seguir|debe|puede|tiene|tienen|hace|mientras|porque|donde|aquí|allí|esto|eso|estos|estas|otro|otra|otros|otras|mismo|misma|todo|toda|todos|todas)\b/i;

  let lang = null;
  const unmatched = new Map();
  let observer = null;
  let scanning = false;

  function record(text) {
    if (!text || text.length > 400) return;
    if (!HAS_LETTERS.test(text) || !SPANISH_HINT.test(text)) return;
    if (!/[a-záéíóúüñ]/.test(text)) return; // siglas/nombres propios en mayúsculas
    unmatched.set(text, (unmatched.get(text) || 0) + 1);
  }

  function localizeNumber(text) {
    // En inglés los decimales van con punto (el origen está en español: «0,35»).
    return text.replace(/(\d),(\d)/g, '$1.$2');
  }

  function localizeValue(value) {
    // Solo se localizan los números de los valores capturados. Los valores son
    // datos (nombres de ports/mods, rutas, autores…): traducirlos por coincidir
    // con una palabra del diccionario corrompería esos nombres.
    return localizeNumber(String(value == null ? '' : value));
  }

  function applyTemplate(tpl, norm) {
    const m = tpl[0].exec(norm);
    if (!m) return null;
    let i = 0;
    return tpl[1].replace(/\{\}/g, () => {
      i += 1;
      const value = m[i] == null ? '' : m[i];
      return lang === 'en' ? localizeValue(value) : value;
    });
  }

  function core(norm) {
    if (Object.prototype.hasOwnProperty.call(EN, norm)) return EN[norm];
    if (!HAS_LETTERS.test(norm)) return null;
    for (let i = 0; i < TPL.length; i += 1) {
      const translated = applyTemplate(TPL[i], norm);
      if (translated !== null) return translated;
    }
    for (let i = 0; i < RULES.length; i += 1) {
      const rule = RULES[i];
      rule[0].lastIndex = 0;
      if (rule[0].test(norm)) {
        const replaced = norm.replace(rule[0], rule[1]);
        if (replaced !== norm) return replaced;
      }
    }
    return null;
  }

  function translateText(text) {
    if (lang !== 'en' || !text) return text;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
    const lead = m[1];
    const body = m[2];
    const trail = m[3];
    const norm = body.replace(/\s+/g, ' ').trim();
    if (!norm) return text;
    const translated = core(norm);
    if (translated === null) {
      record(norm);
      return text;
    }
    return lead + translated + trail;
  }

  function translateAttr(value) {
    if (lang !== 'en' || !value) return value;
    const norm = value.replace(/\s+/g, ' ').trim();
    if (!norm) return value;
    const translated = core(norm);
    if (translated === null) {
      record(norm);
      return value;
    }
    return translated;
  }

  function isSkipped(el) {
    if (!el || el.nodeType !== 1) return false;
    if (SKIP_TAGS.has(el.tagName)) return true;
    try {
      return Boolean(el.closest && el.closest(SKIP_SELECTORS));
    } catch {
      return false;
    }
  }

  function localizeElement(el, translateSelf) {
    if (!el || el.nodeType !== 1) return;
    if (isSkipped(el)) return;
    if (translateSelf !== false && el.attributes) {
      for (const name of ATTRS) {
        if (el.hasAttribute(name)) {
          const cur = el.getAttribute(name);
          const next = translateAttr(cur);
          if (next !== cur) el.setAttribute(name, next);
        }
      }
    }
    for (let child = el.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) {
        const next = translateText(child.nodeValue);
        if (next !== child.nodeValue) child.nodeValue = next;
      } else if (child.nodeType === 1) {
        localizeElement(child, true);
      }
    }
  }

  function localizeTree(root) {
    if (lang !== 'en' || !root) return;
    if (observer) observer.disconnect();
    scanning = true;
    try {
      if (root.nodeType === 1) {
        localizeElement(root, !isSkipped(root));
      } else if (root.nodeType === 3) {
        const next = translateText(root.nodeValue);
        if (next !== root.nodeValue) root.nodeValue = next;
      }
    } finally {
      scanning = false;
      if (observer) observe();
    }
  }

  function handleMutations(mutations) {
    if (lang !== 'en' || scanning) return;
    if (observer) observer.disconnect();
    scanning = true;
    try {
      for (const mut of mutations) {
        if (mut.type === 'childList') {
          for (const node of mut.addedNodes) {
            if (node.nodeType === 1) {
              if (!isSkipped(node)) localizeElement(node, true);
            } else if (node.nodeType === 3) {
              const parent = node.parentElement;
              if (!parent || !isSkipped(parent)) {
                const next = translateText(node.nodeValue);
                if (next !== node.nodeValue) node.nodeValue = next;
              }
            }
          }
        } else if (mut.type === 'characterData') {
          const parent = mut.target.parentElement;
          if (parent && !isSkipped(parent)) {
            const next = translateText(mut.target.nodeValue);
            if (next !== mut.target.nodeValue) mut.target.nodeValue = next;
          }
        } else if (mut.type === 'attributes') {
          const el = mut.target;
          if (el && el.nodeType === 1 && !isSkipped(el) && ATTRS.includes(mut.attributeName)) {
            const cur = el.getAttribute(mut.attributeName);
            const next = translateAttr(cur);
            if (next !== cur) el.setAttribute(mut.attributeName, next);
          }
        }
      }
    } finally {
      scanning = false;
      if (observer) observe();
    }
  }

  function observe() {
    if (!observer || !document.body) return;
    try {
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ATTRS,
      });
    } catch {
      /* observación best-effort */
    }
  }

  function setLanguage(next) {
    const value = next === 'es' ? 'es' : 'en';
    const changed = value !== lang;
    lang = value;
    document.documentElement.lang = value;
    if (!changed) return;
    if (!observer && typeof MutationObserver !== 'undefined' && document.body) {
      observer = new MutationObserver(handleMutations);
      observe();
    }
    if (value === 'en') {
      // Traduce lo que ya esté pintado (barra lateral estática, vistas…).
      if (document.body) localizeTree(document.body);
    }
  }

  window.PaddockI18n = {
    setLanguage,
    t(text) {
      if (lang !== 'en') return String(text == null ? '' : text);
      const raw = String(text == null ? '' : text);
      const norm = raw.replace(/\s+/g, ' ').trim();
      if (!norm) return raw;
      const translated = core(norm);
      if (translated === null) {
        record(norm);
        return raw;
      }
      return translated;
    },
    localizeTree,
    unmatched() {
      return [...unmatched.entries()].sort((a, b) => b[1] - a[1]).map(([text, count]) => ({ text, count }));
    },
    resetUnmatched() {
      unmatched.clear();
    },
    has(text) {
      return Object.prototype.hasOwnProperty.call(EN, text);
    },
    get language() {
      return lang;
    },
  };
}());
