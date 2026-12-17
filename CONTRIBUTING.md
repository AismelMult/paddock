# Contribuir a Paddock · Contributing to Paddock

Gracias por querer mejorar Paddock. Aquí tienes todo lo necesario para abrir un issue, preparar un PR y probar los cambios.

Thanks for helping improve Paddock. This guide covers issues, pull requests and how to test your changes. Both languages are welcome in issues and PRs.

---

## Reglas básicas · Ground rules

- **Nada de archivos de juego, claves ni binarios propietarios.** Paddock no incluye ni descarga juegos, parches de DRM ni SDKs. Los ports (runners) son proyectos de terceros con sus propias licencias; Paddock solo los lanza y verifica lo que el proyecto publique.
- **Nada de piratería ni evasión de protecciones.** No se aceptan enlaces, capturas ni instrucciones para descargar juegos o eludir licencias. Se asume que cada persona usa su propia copia legal.
- **Respeta las licencias.** Paddock es GPL-3.0-or-later; el código nuevo debe ser compatible. No copies código de terceros sin su licencia y atribución.
- **Sin datos personales en issues o capturas.** Revisa rutas (`C:\Users\...`), nombres de equipo y nombres reales antes de publicar capturas o registros.

---

## Issues · Issues

Usa las plantillas del repositorio:

- **Bug / Error**: incluye versión de Paddock (abajo a la izquierda de la app o `paddock/__init__.py`), versión de Windows/Linux, GPU/CPU si afecta al rendimiento, pasos para reproducirlo, resultado esperado y resultado real. Adjunta capturas o el **informe de diagnóstico** (Ajustes → Exportar informe de diagnóstico; ya viene saneado) si ayuda.
- **Mejora / Feature request**: explica el problema real que quieres resolver antes de la solución propuesta.
- Antes de abrir un issue, comprueba que no existe uno igual y prueba la última versión publicada en [Releases](https://github.com/AismelMult/paddock/releases/latest).
- Para problemas de seguridad, no publiques detalles explotables en un issue público: descríbelo de forma general o usa el canal privado de seguridad de GitHub.

---

## Entorno de desarrollo · Development setup

### Aplicación de escritorio (Windows) · Desktop app (Windows)

Requisitos: Windows 10/11 x64, Git y Node.js 20 o superior (probado con Node 26). No necesita Python.

```powershell
cd windows
npm install
npm test                  # pruebas del núcleo (node:test)
npm run test:i18n         # E2E de idiomas con Electron real
node scripts/e2e.js       # E2E funcional (usa interfaz en español)
npm start                 # abre la app en desarrollo
npm run package           # empaqueta en ..\Paddock-win\Paddock.exe
```

- `npm test` debe quedar en verde antes de abrir un PR.
- `scripts/e2e.js` y `npm run test:i18n` usan una carpeta de datos temporal y un perfil de Chromium aislado (`--user-data-dir`), así que no chocan con la app abierta. `scripts/shots.js` genera las capturas.
- Para probar solo el núcleo Linux no hace falta Electron: `python3 -m unittest discover -s tests -v` (Python 3.11+).

### Núcleo Linux (Python) · Linux core (Python)

```bash
python3 -m unittest discover -s tests -v
```

Pruebas del catálogo, instalación verificada, lanzamiento, partidas, historial y GUI GTK (si están las dependencias).

---

## Interfaz bilingüe · Bilingual UI

- El **inglés es el idioma por defecto** y el **español** se elige en Ajustes → Apariencia → Idioma (se guarda en `config.json` como `settings.language`).
- Los textos fuente de la interfaz están escritos en **español** en `windows/renderer/app.js`, `windows/renderer/index.html` y `windows/src/*.js`; se traducen al inglés en tiempo de ejecución con `windows/renderer/i18n.js` y el diccionario/plantillas de `windows/renderer/i18n-data.js`.
- Si añades o cambias un texto visible:
  1. Escribe el texto fuente en español como siempre.
  2. Añade su traducción inglesa en `windows/renderer/i18n-data.js` (clave exacta en `PADDOCK_I18N_EN`) o una plantilla en `PADDOCK_I18N_TPL` si el texto lleva valores dinámicos.
  3. Mantén los nombres propios y técnicos (VODKA, PortWatch, DLSS, FSR, XeSS, rutas, siglas) sin traducir.
- Fechas y números deben usar `uiLocale()`/`uiLang()` en el renderer; los títulos de diálogos nativos en `windows/src/main.js` usan `uiText(es, en)`.
- Las notas de versión y las fichas de mods solo se traducen automáticamente al español cuando la interfaz está en español.

---

## Pull requests · Pull requests

1. Abre un issue o comenta en uno existente si el cambio es grande, para acordar el enfoque.
2. Crea una rama descriptiva (`fix/...`, `feat/...`) y limita el PR a un tema.
3. Añade o actualiza pruebas cuando cambie la lógica. Incluye `npm test` (y `npm run test:i18n`, `node scripts/e2e.js` si tocas la interfaz) en la descripción del PR.
4. Si cambias la interfaz, adjunta una captura antes/después en inglés y español.
5. Evita commits de ruido («wip», «fix», formateos masivos) y archivos generados que no correspondan (por ejemplo `Paddock-win/`, `.shots/` o `node_modules/`).
6. Rellena la plantilla de PR y confirma que respetas las reglas básicas.

### Estilo · Style

- JavaScript: 2 espacios, comillas simples, punto y coma, sin dependencias nuevas salvo justificación clara (la app de escritorio solo usa Electron y herramientas de empaquetado).
- Python: biblioteca estándar, sin dependencias externas para el núcleo; `snake_case`, tipos cuando ayuden.
- Nombres y comentarios del código pueden estar en español (es el idioma fuente del proyecto); los identificadores públicos y los mensajes de error deben ser claros.
- Nada de `shell=True` ni de ejecutar descargas sin verificar. Las instalaciones y descargas deben seguir verificando SHA-256 y pasando por el filtro de seguridad.

---

## Catálogo y ports · Catalog and ports

- Las entradas nuevas de ports van en `windows/src/catalog.js` (app de escritorio) y en el catálogo de `paddock/` para Linux; indica siempre licencia, repositorio, ejecutable esperado y método de instalación real.
- Solo se enlazan descargas oficiales del proyecto o se explica cómo compilarlo. No se empaquetan archivos del juego.
- Las descargas automáticas deben ser HTTPS, con SHA-256 público o verificable y sin instaladores que se ejecuten solos.

---

## Licencia · License

Al contribuir aceptas que tus aportaciones se publiquen bajo **GPL-3.0-or-later**, la misma licencia de Paddock. Consulta [LICENSE](LICENSE).
