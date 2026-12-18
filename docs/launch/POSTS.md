# Borradores de lanzamiento · Launch post drafts

Material listo para adaptar y publicar al anunciar **Paddock v0.30.1** (interfaz en inglés por defecto y español disponible en Ajustes → Apariencia → Idioma; Mi PC, Partidas, Ajustes, Inicio, Mods, Progreso, Historial y configuración de ports rediseñados).

> Reglas de oro al publicar: preséntate como autor/mantenedor, comparte el enlace a la release (no spam de enlaces repetidos), respeta las normas de cada comunidad y nunca uses lenguaje de piratería. Paddock no incluye archivos de juego ni elude protecciones; requiere tu copia legal. Adjunta `docs/social-preview.png` o una captura de `docs/screenshots/en/` cuando la plataforma lo permita.

- Enlace principal: `https://github.com/AismelMult/paddock`
- Descarga: `https://github.com/AismelMult/paddock/releases/latest`
- Capturas: `docs/screenshots/en/` (inglés) y `docs/screenshots/` (español)
- Imagen social: `docs/social-preview.png` (1280×640, ya subida a GitHub)

---

## 1) Reddit - English (PC / GTA modding communities)

**Title:** Paddock v0.30.1 - an open-source desktop launcher for GTA VI PC ports (English by default, Spanish included)

**Body:**

Hi everyone,

I maintain **Paddock**, a free desktop app (Electron, GPL-3.0-or-later) that organizes PC ports (runners) for GTA VI on Windows. **v0.30.1** is out: the interface is in **English by default** (Spanish in Settings → Appearance → Language) and the main views have been redesigned from scratch.

What it does:

- **My PC in 4 tabs**: hardware summary, a ranking of the 22 known ports with an explainable 0-100 score (estimated real FPS without Frame Generation, visual fidelity, stability, memory, testers, PortWatch quality and GPU compatibility), an FPS simulator with real FPS and Frame Generation, and a guide explaining every factor.
- **Per-port settings with live launch preview**: sections for General, Launch, Port options, Controls, Environment variables and Advanced, with real controls and explanations, presets and `settings.ini` sync for ports that support F10. The **Controls** section edits `bindings.ini` directly (including binds already changed in VODKA or F10) with all 39 actions grouped in 4 sections and **several keys per action** for VODKA/LARP-based ports.
- **Mods in 3 tabs**: Installed, Community library (Ed25519-signed catalog) and Security (filter, library status and Windows Defender); local mods, enable/disable, adopt and transactional uninstall.
- **Saves in 3 tabs**: By port, Backups and Sources; finds saves across ports and known launchers, imports with an automatic backup, restores backups and deletes safely.
- **Progress (PortWatch) and History**: source navigation, GPU filters and stage/frame-rate/fidelity/memory cards; session history with status filters and a live per-port log.
- **Home, Settings and more**: launch preview and activity summary, settings in 7 sections, verified installs and updates (SHA-256, ZIP/PE checks and Windows Defender before copying anything), play-time tracking, dark/light themes and four accents.
- **Fast startup and low memory**: an instant Paddock splash and optimistic state from `config.json` while real detection runs in the background, GPU in the main process (3 processes instead of 4), no Chromium background services and deferred update/hardware checks.
- A Linux core (Python CLI + GTK4 GUI) is included for Proton/Wine users.

**Important:** Paddock does not include, download or crack games, keys or DRM. It only orchestrates third-party open-source runners you already have a legal copy of the game for. Not affiliated with Rockstar, Take-Two, Microsoft or Sony.

It's a one-person open-source project, so feedback and bug reports are very welcome, especially GPU/ports that work or don't work on your machine. The README has English and Spanish versions, and there are twelve real screenshots in the repo.

Release: https://github.com/AismelMult/paddock/releases/latest
Repo: https://github.com/AismelMult/paddock

Thanks!

---

## 2) Reddit / foros - Español

**Título:** Paddock v0.30.1 - launcher de escritorio open source para ports de GTA VI en PC (inglés por defecto, español incluido)

**Cuerpo:**

Hola a todos,

Soy el mantenedor de **Paddock**, una app de escritorio gratuita (Electron, GPL-3.0-or-later) que organiza los ports (runners) de GTA VI en Windows. La **v0.30.1** ya está publicada: la interfaz viene **en inglés por defecto** (español en Ajustes → Apariencia → Idioma) y las vistas principales se han rediseñado desde cero.

Qué hace:

- **Mi PC en 4 pestañas**: resumen del hardware, ranking de los 22 ports conocidos con una nota explicable de 0 a 100 (FPS reales estimados sin Frame Generation, fidelidad gráfica, estabilidad, memoria, probadores, calidad PortWatch y compatibilidad de GPU), simulador de FPS reales y Frame Generation, y guía de cómo se calcula.
- **Configuración de cada port con vista previa en vivo**: secciones de General, Lanzamiento, Opciones del port, Controles, Variables de entorno y Avanzado, con controles reales explicados, presets y sincronización con `settings.ini` en los ports que admiten F10. La sección **Controles** edita directamente `bindings.ini` (incluidos los binds ya modificados en VODKA o con F10) con las 39 acciones en 4 grupos y **varias teclas por acción** en los ports basados en VODKA/LARP.
- **Mods en 3 pestañas**: Instalados, Biblioteca comunitaria (catálogo firmado Ed25519) y Seguridad (filtro, estado de la biblioteca y Windows Defender); mods locales, activar/desactivar, adoptar y desinstalación transaccional.
- **Partidas en 3 pestañas**: Por port, Copias y Orígenes; encuentra las partidas de cada port y de los lanzadores conocidos, importa con copia automática, restaura copias y borra de forma segura.
- **Progreso (PortWatch) e Historial**: navegación por origen, filtros de GPU y tarjetas con etapas, tasa de fotogramas, fidelidad y memoria; historial de sesiones con filtros por estado y registro en vivo por port.
- **Inicio, Ajustes y más**: vista previa del lanzamiento y resumen de actividad, Ajustes en 7 secciones, instalaciones y actualizaciones verificadas (SHA-256, revisión del ZIP/PE y Windows Defender antes de copiar nada), tiempo jugado, tema claro/oscuro y cuatro acentos.
- **Arranque rápido y menos memoria**: splash inmediato y estado optimista desde `config.json` mientras la detección real corre en segundo plano, GPU en el proceso principal (3 procesos en vez de 4), sin servicios de fondo de Chromium y comprobaciones de hardware/actualizaciones diferidas.
- Incluye un núcleo Linux (CLI en Python + GUI GTK4) para quien use Proton/Wine.

**Importante:** Paddock no incluye, descarga ni crackea juegos, claves ni DRM. Solo orquesta runners de terceros para los que ya tienes una copia legal del juego. No está afiliado a Rockstar, Take-Two, Microsoft ni Sony.

Es un proyecto open source mantenido por una persona; agradezco mucho el feedback y los reportes de bugs, sobre todo de GPUs y ports que funcionan o no en vuestros equipos. El README está en español e inglés y hay doce capturas reales en el repositorio.

Release: https://github.com/AismelMult/paddock/releases/latest
Repo: https://github.com/AismelMult/paddock

¡Gracias!

---

## 3) X / Twitter - English thread

1/ Paddock v0.30.1 is out — a free, open-source desktop launcher for GTA VI PC ports. The full interface is in **English by default** (Spanish available in Settings → Appearance), and the main views are redesigned. 🏁

2/ **My PC** ranks 22 ports for your hardware with an explainable score, estimated real FPS (without Frame Generation) and a Frame Generation simulator. **Progress** shows PortWatch stages and metrics with source/GPU filters.

3/ **Mods** now has 3 tabs: Installed, signed Community library and Security. **Saves** has By port / Backups / Sources. **History** adds status filters and a live per-port log, and port settings include a live preview plus a **Controls** tab that edits `bindings.ini` with several keys per action.

4/ Verified installs and updates (SHA-256, ZIP/PE checks and Windows Defender), save backups, play-time tracking, dark/light themes and four accents. Windows x64 desktop app (Electron) + a Linux core for Proton/Wine fans. GPL-3.0-or-later.

5/ No game files included — bring your own legal copy. Not affiliated with Rockstar/Take-Two. Download, English/Spanish README and 12 screenshots: https://github.com/AismelMult/paddock/releases/latest
Feedback and bug reports welcome! 🙌

---

## 4) X / Twitter - Español

1/ Sale Paddock v0.30.1: un launcher de escritorio gratuito y open source para ports de GTA VI en PC. Interfaz **en inglés por defecto** (español en Ajustes → Apariencia) y vistas principales rediseñadas. 🏁

2/ **Mi PC** ordena 22 ports para tu hardware con una nota explicable, FPS reales estimados (sin Frame Generation) y simulador de Frame Generation. **Progreso** muestra etapas y métricas de PortWatch con filtros por origen y GPU.

3/ **Mods** ahora tiene 3 pestañas: Instalados, Biblioteca comunitaria firmada y Seguridad. **Partidas** tiene Por port / Copias / Orígenes. **Historial** añade filtros por estado y registro en vivo, y la configuración de ports incluye vista previa y una pestaña **Controles** que edita `bindings.ini` con varias teclas por acción.

4/ Instalación y actualizaciones verificadas (SHA-256, revisión ZIP/PE y Windows Defender), copias de partidas, tiempo jugado, tema claro/oscuro y cuatro acentos. App de escritorio Windows x64 (Electron) + núcleo Linux. GPL-3.0-or-later.

5/ No incluye archivos de juego: necesitas tu copia legal. Sin afiliación con Rockstar/Take-Two. Descarga, README en español e inglés y 12 capturas: https://github.com/AismelMult/paddock/releases/latest
¡Feedback y reportes de bugs bienvenidos! 🙌

---

## 5) Discord - mensaje corto

**English:**

> **Paddock v0.30.1 - GTA VI port launcher (open source, Windows + Linux core)**
> Desktop app with a redesigned My PC (ranking + FPS/FG simulator), 3-tab Mods, 3-tab Saves, PortWatch Progress, History with filters and live logs, and a per-port settings editor with live preview and a keyboard/mouse bindings editor (several keys per action). **English by default, Spanish available** in Settings → Appearance. Verified installs/updates (SHA-256 + Defender), save backups, dark/light themes.
> Free GPL-3.0-or-later, no game files included — bring your own legal copy.
> Download: https://github.com/AismelMult/paddock/releases/latest · Screenshots & docs: https://github.com/AismelMult/paddock

**Español:**

> **Paddock v0.30.1 - launcher de ports de GTA VI (open source, Windows + núcleo Linux)**
> App de escritorio con Mi PC rediseñado (ranking + simulador FPS/FG), Mods en 3 pestañas, Partidas en 3 pestañas, Progreso de PortWatch, Historial con filtros y registro en vivo, y configuración de ports con vista previa y editor de controles (varias teclas por acción). **Inglés por defecto y español** en Ajustes → Apariencia. Instalaciones/actualizaciones verificadas (SHA-256 + Defender), copias de partidas, tema claro/oscuro.
> Gratis GPL-3.0-or-later, sin archivos de juego: usa tu copia legal.
> Descarga: https://github.com/AismelMult/paddock/releases/latest · Capturas y docs: https://github.com/AismelMult/paddock

---

## 6) Nota para el repositorio / release (opcional, GitHub)

**Título:** Paddock v0.30.1 - redesigned interface (Home, Mods, Progress, History and port settings)

**Destacado:**

- **Mi PC**, **Partidas** y **Ajustes** rediseñados en pestañas y secciones claras; **Inicio**, **Mods**, **Progreso (PortWatch)**, **Historial** y la **configuración de ports** renovados en la 0.30.0.
- Interfaz multiidioma: **English** por defecto y **Español** en Ajustes → Apariencia → Idioma (se guarda en `config.json`); todos los textos nuevos traducidos.
- Doce capturas reales en `docs/screenshots/` (español) y `docs/screenshots/en/` (inglés), incluida la pestaña Controles.
- Descargas: `Paddock-0.30.1-win-x64.zip`, `paddock_hub-0.30.1-py3-none-any.whl` y `Paddock-0.30.1-SHA256SUMS.txt`.
- Requiere tu copia legal del juego; Paddock no incluye archivos de juego ni elude protecciones.

---

## Antes de publicar · Before posting

- [x] Subir `docs/social-preview.png` en GitHub → Settings → Social preview.
- [x] Revisar la descripción y los topics del repositorio.
- [x] Comprobar que la release `v0.30.1` tiene los tres assets y que el CI está en verde.
- [ ] Publicar primero en comunidades pequeñas o de confianza, responder dudas y no repetir el mismo mensaje en varios sitios a la vez.
- [ ] Recordar en cada post el aviso legal (sin archivos de juego, copia legal, sin afiliación).
