# Changelog

Todas las versiones relevantes de Paddock. El proyecto usa versionado
semántico `0.x`: nuevas funciones suben la versión menor (`0.Y.0`) y las
correcciones suben la revisión (`0.Y.Z`). Cada versión se etiqueta en git como
`vX.Y.Z` y actualiza `paddock/__init__.py`, `pyproject.toml`,
`packaging/PKGBUILD` y la tabla de estado de `README.md`.

## [0.7.0] — 2026-12-14

- Atajos no-Steam en Steam (`paddock games steam`, escritura segura de
  `shortcuts.vdf` con copia `.bak` y round-trip sin pérdida).
- Gamescope y MangoHud por juego en CLI y GUI.
- Selector de tema Sistema / Claro / Oscuro aplicado en vivo.
- Arreglo de contraste de los textos héroe en tema claro.

## [0.6.1] — 2026-12-14

- Imagen de cada fork (avatar de GitHub cacheado en `~/.cache/paddock/avatars`).
- Arreglo de los chips (`puntuación`, versión, estado) que salían como
  cuadrados sin padding ni esquinas redondeadas.

## [0.6.0] — 2026-12-14

- Rediseño visual de la GUI: barra lateral propia, héroe «Continuar» con
  gradiente de portada, rejilla de juegos con portadas grandes, tarjetas de
  runners y de acciones, secciones en tarjetas y sistema de estilos CSS.
- Cabecera héroe en la página del juego con gradiente derivado de la portada.
- Arreglo de la activación de «Editar opciones» en los detalles del runner.

## [0.5.1] — 2026-12-14

- El escaneo automático de juegos ignora ejecutables sueltos de herramientas o
  runners; solo acepta `game/*.exe` o `game_scarlett_master.exe`.

## [0.5.0] — 2026-12-14

- Copia de seguridad automática antes de jugar por juego.
- `paddock saves prune` y acción en la GUI para borrar copias antiguas (deja 5).
- Accesos directos por juego en el menú de aplicaciones con su portada.
- `paddock doctor`: Proton reciente (GE-Proton ≥ 11-16 o Experimental),
  cargador Vulkan y espacio libre por disco de juegos.

## [0.4.0] — 2026-12-14

- Informe de diagnóstico sanitizado (`paddock report` y botón en Sistema).
- `paddock logs <id> [-n N] [-f]` y rotación de `launch.log` a los 5 MiB.
- Aviso toast al terminar una sesión con su duración.

## [0.3.0] — 2026-12-14

- Historial de partidas y tiempo jugado (`paddock history`).
- Variables de entorno por juego (`games config --env`).
- Preparación inicial guiada (`paddock setup`, `--setup`, aviso si falta).
- Visor de registro integrado en la GUI y edición de la URL del catálogo.

## [0.2.0] — 2026-12-14

- Biblioteca de juegos: alta y escaneo, runner/consola/argumentos por juego,
  portadas (carpeta local, Steam, Wikipedia) y detección automática.
- Seguimiento del árbol de procesos (`PADDOCK_TREE`), memoria y parada.
- Opciones por runner: argumentos, entorno y herramienta Wine.
- Catálogo remoto validado y actualización de forks desde releases de GitHub
  con SHA-256 calculado localmente.
- Aceptación de licencias y transferencia de saves entre runners.
- Campos de catálogo `console_arg`, `consoles` y `setup_arg`.
- `docs/windows.md`: soporte Windows planificado como adicional.

## [0.1.0] — 2026-12-14

- Primera versión: detección de hardware, catálogo TOML validado con pin
  SHA-256, instalación verificada, lanzamiento, copias de seguridad, `doctor`,
  GUI GTK4/libadwaita inicial y entrada de escritorio.
