# Paddock

[![Release](https://img.shields.io/github/v/release/AismelMult/paddock?label=release&color=ff2d87)](https://github.com/AismelMult/paddock/releases/latest)
[![CI](https://github.com/AismelMult/paddock/actions/workflows/ci.yml/badge.svg)](https://github.com/AismelMult/paddock/actions/workflows/ci.yml)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64%20%7C%20Linux-6f42c1.svg)](#instalación)
[![Languages](https://img.shields.io/badge/languages-English%20%7C%20Espa%C3%B1ol-2ea44f.svg)](#capturas-de-la-aplicación)

**Español** · [English](README.en.md)

**Launcher de ports (runners) para GTA VI: aplicación de escritorio para Windows y Linux.**

Paddock es una app de escritorio que detecta tu hardware y tu juego, te dice qué port va mejor con tu PC, lo instala verificado por SHA-256, lo configura (opciones propias, lanzamiento, variables de entorno), lo actualiza, lanza la partida y protege tus partidas guardadas. Todo desde una interfaz de escritorio en **inglés por defecto** (cambiable a **español** en Ajustes → Apariencia), sin tocar la terminal. No incluye archivos de juego, claves ni binarios de SDK: solo orquesta software libre de terceros que tú ya podrías instalar a mano.

![Paddock — Inicio](docs/screenshots/home.png)

**[Descargar la última versión](https://github.com/AismelMult/paddock/releases/latest)** · Windows x64 (`Paddock-0.33.0-win-x64.zip`) · Linux (`paddock_hub-0.33.0-py3-none-any.whl`)

> **Aviso legal.** Paddock no distribuye juegos, no descarga juegos, no incluye
> claves ni evita protecciones. Los ports (runners) son proyectos de terceros con
> sus propias licencias. Necesitas tu propia copia legal del título que quieras
> ejecutar. No está afiliado a Microsoft, Sony, ni a ningún estudio o editor.

---

## Capturas de la aplicación

> Capturas de la interfaz en español. La app arranca en inglés por defecto; el idioma se cambia en **Ajustes → Apariencia → Idioma** y afecta a toda la interfaz (incluidos los diálogos nativos), fechas y números.

| Inicio | Mis ports |
|:---:|:---:|
| ![Inicio](docs/screenshots/home.png) | ![Mis ports](docs/screenshots/mis-ports.png) |
| **Catálogo** | **Opciones del port (F10)** |
| ![Catálogo](docs/screenshots/catalogo.png) | ![Opciones del port](docs/screenshots/editor-opciones.png) |
| **Mi PC: ranking y FPS para tu equipo** | **Progreso (PortWatch)** |
| ![Mi PC](docs/screenshots/mi-pc.png) | ![Progreso](docs/screenshots/progreso.png) |
| **Ajustes** | **Partidas** |
| ![Ajustes](docs/screenshots/ajustes.png) | ![Partidas](docs/screenshots/partidas.png) |
| **Mods** | **Historial** |
| ![Mods](docs/screenshots/mods.png) | ![Historial](docs/screenshots/historial.png) |
| **Controles del port (bindings.ini)** | **Copias de partidas** |
| ![Controles del port](docs/screenshots/controles.png) | ![Copias de partidas](docs/screenshots/copias.png) |

## Qué hace la aplicación

- **Inicio**: panel de control con perfil de consola Series S / Series X, botón **JUGAR**, banner **«Mejor port para tu PC»** (FPS reales estimados sin Frame Generation y factores que explican la nota), avisos de actualizaciones y tus ports instalados con horas jugadas; debajo, la vista previa del lanzamiento y el resumen de actividad (horas por port, con «Ver todos» para desplegar los que aún no tienen horas, y últimas partidas que abren su registro en el Historial).
- **Mis ports**: gestión con pestañas **Instalados / Sin instalar / Todos**: añadir, editar, elegir activo (**Usar**), abrir carpeta o lanzador propio, **Jugar**, **Actualizar**, **Desinstalar** (borra la carpeta del port descargado por Paddock y guarda antes una copia de las partidas que viva dentro; nunca borra carpetas externas) y ocultar/restablecer.
- **Catálogo**: directorio de 22 ports conocidos para GTA VI con icono propio, buscador instantáneo, filtros, orden por nota para tu PC, ficha completa y **Descargar/Ficha**. Los ports con descarga oficial se instalan con SHA-256 obligatorio, inspección del ZIP, cabeceras PE y análisis con Windows Defender; los manuales explican cómo compilarlos.
- **Configuración de cada port (pestañas horizontales e inspector lateral con vista previa y ayuda)**:
  - **General**: ficha, notas y estado.
  - **Lanzamiento**: carpeta, ejecutable, argumentos con marcadores (`{gameExe}`, `{gameDir}`, `{gameRoot}`, `{portDir}`, `{portsDir}`, `{console}`) y perfil de consola.
  - **Opciones del port**: controles reales con explicación para las 64 opciones LARP/VODKA (11 grupos, buscador y filtro «Solo modificados»), 6 de Darner, 2 de Mandy y presets de CGBJ/ReVIctory. Las que admite `settings.ini` se escriben ahí para cambiarlas en caliente con **F10** dentro del juego y lo que cambies con F10 vuelve a Paddock.
  - **Controles** (en ports basados en VODKA/LARP: VODKA, VODKA RDNA, LarpCity, Larp More Better, larp-amd, larp-xmem y Smoothlarp): lee y guarda el `bindings.ini` real del port (junto al ejecutable, en la carpeta de datos o en `LARP_MNK_BINDINGS` si existe). Reúne las 39 acciones en 4 grupos (movimiento y cámara, botones del mando, vehículos y aeronaves y acciones nativas) con sus valores actuales; permite **varias teclas por acción** con chips (captura de teclado o ratón con un clic, × para quitar) y marca las 11 acciones que solo admiten una tecla. Los binds modificados en VODKA o con F10 se cargan al abrir, se conservan el resto de ajustes y líneas desconocidas de `bindings.ini`, se avisa si el archivo cambió fuera mientras el editor está abierto y se pueden restablecer los controles por defecto. Si detecta TrueKeys (`truekeys.ini` junto al juego), avisa de que sus teclas se gestionan en TrueKeys y Paddock lanza con `LARP_MOUSE_RAW_THREAD=0` para que el ratón no choque.
  - **Variables de entorno**: validación, sugerencias y sincronización con las opciones.
  - **Avanzado**: directorio de trabajo, monograma, ficha técnica y acciones.
- **Actualizaciones**: al iniciar (opcional) o con «Buscar actualizaciones» consulta GitHub con caché/ETag, marca versiones nuevas en Inicio, Mis ports y Catálogo, muestra las notas de cada release traducidas automáticamente al español (con «Ver original») y permite actualizar uno o todos con un clic sin tocar partidas ni ajustes.
- **Mi PC**: organizado en 4 pestañas: **Resumen** (hardware detectado y mejor port para tu PC), **Ranking** (los 22 ports ordenados por nota con sus 7 factores), **Simulador FPS** (FPS reales y Frame Generation en sub-pestañas) y **Cómo se calcula** (factores, pesos y notas). Detecta GPU, VRAM, driver, CPU, RAM, pantalla, disco del juego y sistema operativo.
- **Progreso (PortWatch)**: resumen con indicadores y líder actual, navegación lateral por origen (Todos / PortWatch Lab / PortWatch VI / Sin datos), filtros de GPU, tarjetas compactas de los 22 ports con etapas superadas, tasa de fotogramas, fidelidad gráfica, memoria, probadores, fallos por hora y enlaces a PortWatch, y acceso directo al ranking de Mi PC. Los datos se cargan en vivo de PortWatch Lab y PortWatch VI al iniciar la app y al pulsar «Recargar» (sin actualizaciones constantes), con aviso de última actualización y respaldo sin conexión.
- **Mods**: 3 pestañas: **Instalados** (selector de ports instalados, mods activos y detectados, y acciones), **Biblioteca comunitaria** (catálogo firmado Ed25519 con búsqueda, categorías y filtro de compatibilidad) y **Seguridad** (filtro, estado de la biblioteca y Windows Defender). Instalación local o comunitaria, activar/desactivar, dependencias, adopción de mods instalados fuera de Paddock y desinstalación transaccional.
- **Mod nativo de ranuras de armas (Paddock Weapon Slots)**: en `native/paddock-weapon-slots` (Rust/GPL-3.0, derivado de TrueKeys) a?ade solo las teclas 1-6 de armas sin tocar el teclado/rat?n ni `bindings.ini` de VODKA/LARP; el F10 sigue guardando y aplicando todos los controles del port.
- **Partidas**: página con 3 pestañas: **Por port** (filtros Con partidas / Instalados / Todos y acciones claras: Importar partida, Crear copia, Copias, Abrir carpeta y Borrar partidas), **Copias** (índice de ports con copias de seguridad) y **Orígenes** (fuentes detectadas). Importa desde otro port o carpeta, guarda copia automática antes de reemplazar, repara ubicaciones y hace borrado seguro.
- **Historial**: 4 métricas (sesiones, tiempo total jugado, port favorito y última sesión), lista de sesiones con filtros por estado (Todas / Terminadas / Detenidas / En curso / Con error) y panel de registro en vivo por port con copiar, actualizar y abrir carpeta; las sesiones recientes de Inicio abren directamente su registro.
- **Ajustes**: Juego, perfil de consola por defecto, tema claro/oscuro con cuatro acentos, comportamiento al lanzar, actualizaciones, **exportar/importar configuración**, informe de diagnóstico sanitizado, `runners.json`, restablecer y Acerca de. Atajos de teclado `Ctrl+1…9` y `Ctrl+F`.
- **Arranque y memoria**: la ventana pinta al instante una pantalla de carga con la marca Paddock y recibe un estado optimista desde `config.json`; la detección real de juego/ports y la sincronización corren después en segundo plano sin bloquear el primer pintado. Las actualizaciones se comprueban a los 3,2 s y el hardware (PowerShell) a los 2,5 s. Sin WebGL, sin caché de shaders en disco ni servicios de fondo de Chromium, con el heap V8 acotado.

**No hace (todavía)**

- No emula una consola: los ports ejecutan el x86-64 del juego nativamente.
- No descarga juegos ni «repacks».
- No actualiza solo: actualizar siempre es explícito y nunca toca partidas, prefijos ni opciones.

También incluye un **núcleo para Linux** (GUI GTK4/libadwaita y CLI en Python, mismo catálogo y lógica de instalación/lanzamiento) para quien prefiera Proton/Wine en Linux; toda la documentación del CLI está más abajo.

## Estado

| | |
|---|---|
| Versión | 0.33.0 |
| Aplicación | **Windows x64**: launcher nativo en Electron + Node (`windows/`, sin Python; ver [docs/windows.md](docs/windows.md)) · **Linux**: GUI GTK4/libadwaita y CLI en Python ≥ 3.11 |
| Ports | Windows: 22 ports para GTA VI · Linux: 3 runners (2 con soporte Linux declarado, 1 experimental) |
| Descarga | [GitHub Releases](https://github.com/AismelMult/paddock/releases/latest): `.zip` para Windows x64 y `.whl` para Linux |
| Dependencias | Windows: ninguna · Linux: Python ≥ 3.11 (solo biblioteca estándar); GUI opcional con GTK4 + libadwaita + PyGObject |

## Versionado

Paddock sigue versionado semántico `0.x`: cada tanda de mejoras sube la versión
menor (`0.Y.0`) si añade funciones y la revisión (`0.Y.Z`) si son correcciones.
La versión se actualiza a la vez en `paddock/__init__.py`, `pyproject.toml`,
`packaging/PKGBUILD`, la tabla de estado de este README y `CHANGELOG.md`; cada
versión publicada se etiqueta en git como `vX.Y.Z`. Un test comprueba que los
cuatro archivos y el changelog coinciden con `__version__`.

## Instalación

### Descargar (Releases)

En [Releases](https://github.com/AismelMult/paddock/releases/latest) están los
binarios listos para usar, con sus SHA-256 en `Paddock-0.33.0-SHA256SUMS.txt`:

- **Windows x64:** `Paddock-<versión>-win-x64.zip` → descomprimir y ejecutar
  `Paddock-win\Paddock.exe` (o `Paddock.bat`). No requiere instalar nada.
- **Linux (cualquier distro):** `paddock_hub-<versión>-py3-none-any.whl` →
  `pip install --user paddock_hub-*.whl` (o `uv tool install`).

> El ejecutable de Windows todavía no está firmado con un certificado de código,
> así que SmartScreen puede avisar la primera vez («Más información → Ejecutar de
> todas formas»). Ver [docs/windows.md](docs/windows.md#firmar-paddockexe-opcional-recomendado-para-publicar).

### Cualquier distro con Python ≥ 3.11

```bash
git clone https://github.com/AismelMult/paddock.git
cd paddock
uv tool install .          # recomendado: aísla el paquete en ~/.local
# alternativas: pipx install .   ·   python3 -m pip install --user .
```

Sin instalar nada también funciona:

```bash
cd paddock && python3 -m paddock --help
```

### Arch / CachyOS

El `PKGBUILD` de `packaging/` está listo para publicar como `paddock-hub-git`
en AUR (nombre libre; `paddock-git` ya existe y es otro proyecto). Mientras
tanto, `uv tool install .` o `makepkg` sobre ese archivo funcionan igual en
cuanto el repositorio esté publicado.

### Dependencias del sistema

Paddock no necesita nada para `detect`, `list`, `recommend` o `install`. Para
jugar, cada runner declara lo que necesita (`requires` en el catálogo) y
`paddock doctor` te lo comprueba. Para la GUI, GTK4 + libadwaita + PyGObject.
Lo habitual en Arch/CachyOS:

```bash
sudo pacman -S --needed umu-launcher wine cabextract tk python-gobject gtk4 libadwaita
```

La GUI es opcional: el CLI funciona sin ella y `paddock doctor` te dirá si falta
algo. En otras distros: `python3-gi`, `gir1.2-gtk-4.0` y `gir1.2-adw-1`.

### Windows x64: launcher nativo

En Windows no hace falta Python ni GTK: la carpeta `windows/` contiene una app
de escritorio propia (Electron + Node) ya empaquetada en `Paddock-win\Paddock.exe`
(descarga directa en [Releases](https://github.com/AismelMult/paddock/releases/latest):
`Paddock-<versión>-win-x64.zip`).

- **Abrir**: doble clic en `Paddock.bat` o `Paddock.lnk` (también hay accesos
  directos «Paddock» en el Escritorio y en el menú Inicio).
- **Inicio**: panel de control sin duplicar el catálogo. Tiene el perfil de
  consola (Series S / Series X), el port seleccionado, el botón **JUGAR** y el
  estado de la sesión; el banner **«Mejor port para tu PC»** con los FPS reales
  estimados (sin Frame Generation) y los factores que explican su nota; avisos
  de actualizaciones; solo los **ports instalados** en tarjetas (con su tiempo
  jugado y acciones) más la vista previa de la orden de lanzamiento y el
  resumen de horas jugadas. Los ports no instalados se descubren e instalan
  desde el Catálogo.
- **Mis ports**: gestión de tus ports con pestañas **Instalados / Sin instalar /
  Todos** (abre en Instalados si hay alguno): añadir, editar,
  ocultar/restablecer, activar, abrir carpeta o lanzador propio, jugar, ver
  horas jugadas, versión detectada, novedades y actualizar. Los no instalados
  aparecen en una lista compacta con su acción para instalar, ubicar o compilar.
  **Usar** y **Jugar** solo están disponibles en ports instalados; el port
  activo siempre es uno instalado. El
  editor de cada port tiene seis pestañas horizontales e inspector lateral con
  vista previa en vivo: **General**
  (identidad, ficha y notas), **Lanzamiento** (carpeta, ejecutable, argumentos
  con marcadores `{gameExe}`, `{gameDir}`, `{gameRoot}`, `{portDir}`,
  `{console}` y perfil de consola por `--console`, variable de entorno o
  desactivado), **Opciones del port** (controles reales con explicación para las
  64 opciones LARP_* de la familia LARP/VODKA —VODKA, VODKA RDNA, LarpCity, Larp
  More Better, larp-amd, larp-xmem y Smoothlarp— en 11 grupos con buscador y
  filtro de modificados; las opciones que admite su `settings.ini` se escriben
  ahí para cambiarlas en caliente con F10 dentro del juego y lo que cambies con
  F10 vuelve a Paddock; las 6 DARNER_* de Darner, las de Mandy y los presets
  explicados de CGBJ y ReVIctory), **Variables de entorno** (con
  validación, sugerencias y sincronización con las opciones) y **Avanzado**
  (directorio de trabajo, monograma, ficha técnica y acciones).
- **Catálogo**: directorio compacto de los 22 ports conocidos para GTA VI, cada
  uno con su icono propio (los 8 clásicos más los destacados de PortWatch: VODKA
  RDNA, Larp More Better, Vesper, SHADDER, Clancy, Larp DiliH, JustCity,
  Kestrel-Next, ReVive, DarlingLucia, larp-amd, larp-xmem, Victory Bogdy y
  Smoothlarp). Tiene **buscador instantáneo**, filtros (**Todos / Instalación
  automática / Manuales / Instalados**), orden por la nota para tu PC, una fila
  breve por port y un botón **Ficha** que abre un modal con la descripción
  completa, datos de PortWatch, notas, seguridad de la descarga, configuración y
  acciones. Los ports con descarga oficial (VODKA, VODKA RDNA, Larp More Better,
  Vesper, SHADDER, Clancy, Larp DiliH, JustCity, Kestrel-Next, ReVive y Leila)
  pasan un filtro de seguridad: SHA-256 obligatorio, inspección del ZIP sin
  rutas inseguras ni bombas ZIP, comprobación de cabeceras PE de ejecutables y
  bibliotecas y análisis con Windows Defender antes de copiar nada; si Defender
  detecta una amenaza se cancela, y si no está disponible se pide confirmación
  expresa. Al instalar o actualizar aparece una **barra de progreso flotante**
  abajo con la fase actual, el porcentaje, los bytes descargados y una tarjeta
  por instalación; sigue visible aunque cambies de apartado y desaparece al
  terminar. Los ports instalados incluyen un botón **Desinstalar** (en la fila y
  en la Ficha) que borra la carpeta descargada por Paddock, guarda antes una
  copia automática de las partidas que estén dentro de ella, limpia el estado de
  mods y deja el port listo para reinstalar; si el port está en una carpeta
  externa, avisa y ofrece abrirla en lugar de borrarla.
- **Actualizaciones y horas jugadas**: al iniciar (se puede desactivar en
  Ajustes), Paddock consulta en segundo plano si hay versiones nuevas de los
  ports instalados en GitHub (con caché y ETag para no gastar cuota). Si hay una
  actualización la marca en Inicio (aviso con versión instalada → nueva), en
  «Mis ports» y en el Catálogo; muestra las **notas de la versión** (Markdown
  del release) en un modal con la versión instalada, la última publicada y
  enlace a GitHub, y permite **actualizar con un clic** o **actualizar todo** los
  ports con descarga oficial (VODKA, VODKA RDNA, Larp More Better, Vesper,
  SHADDER, Clancy, Larp DiliH, JustCity, Kestrel-Next, ReVive y Leila)
  verificando su SHA-256 y analizándolos con Windows Defender sin tocar
  partidas ni ajustes. Las **notas de la versión se traducen automáticamente al
  español** al abrirlas (con botón «Ver original» y caché por release; si ya
  están en español no se tocan). El botón **Buscar actualizaciones** de «Mis
  ports» lo comprueba a mano. Las horas jugadas y sesiones por port se acumulan
  (migrando el historial existente), se ven en Inicio, en «Mis ports» y en
  directo durante la partida, y no se pierden al borrar el historial.
- **Mi PC**: vista en **4 pestañas**: **Resumen** (componentes detectados —GPU,
  VRAM, driver, CPU, RAM, pantalla, disco del juego y sistema operativo— y
  tarjeta del mejor port con su configuración recomendada), **Ranking** (los 22
  ports ordenados por nota para tu PC), **Simulador FPS** (sub-pestañas de **FPS
  reales** sin Frame Generation y **Frame Generation**, con presets y
  recálculo en vivo) y **Cómo se calcula** (los 7 factores con su peso y
  explicación: rendimiento 32 %, fidelidad gráfica 16 %, estabilidad 12 %,
  memoria 13 %, confianza 7 %, calidad PortWatch 15 % y compatibilidad GPU
  5 %, más notas sobre factores sin dato, instalación y Frame Generation). La
  tarjeta del Nº 1 y cada fila del ranking muestran el desglose completo.
- **Progreso (PortWatch)**: nueva vista con tarjetas al estilo de PortWatch Lab
  para los 22 ports: ranking y puntuación, barra de etapas (Exe en marcha,
  Primer frame, Menú principal, En el mundo y Jugable), tasa de fotogramas,
  fidelidad gráfica, uso de memoria (GB de vídeo y RAM), probadores, fallos por
  hora, filtros por origen y GPU y enlaces a la ficha de PortWatch y al
  repositorio. Los datos se consultan en vivo de PortWatch Lab y PortWatch VI
  al iniciar la app y con el botón «Recargar» (sin sondeo continuo), con caché
  local y respaldo si no hay conexión; los ports que Lab aún no puntúa o están
  retirados usan la referencia de PortWatch VI y los que no aparecen en ninguna
  fuente figuran como «Sin datos en PortWatch».
- **Partidas**: vista en **3 pestañas**: **Por port** (filtros «Con partidas»,
  «Instalados» y «Todos»; cada port muestra su estado, carpeta y acciones
  etiquetadas: Importar partida, Reparar ubicación si hace falta, Crear copia,
  Copias, Abrir carpeta y Borrar partidas), **Copias** (índice de ports con
  copias de seguridad para verlas o crear una nueva) y **Orígenes** (fuentes
  detectadas: otros ports, el lanzador oficial de VODKA, LarpCity/Victory/
  Darner y las copias de `Documentos\VODKA-Backups`). La importación guarda una
  copia automática antes de reemplazar y el borrado es seguro.
- **Historial**: sesiones con duración, estado y código de salida, registro en
  vivo por port, estadísticas y borrado del historial.
- **Ajustes**: vista en dos paneles con **7 secciones** y navegación lateral
  (barra horizontal en pantallas estrechas): **Juego y consola** (ubicación del
  juego, argumentos, detección y perfil de consola por defecto), **Apariencia e
  idioma** (temas oscuro/claro con vista previa, cuatro acentos e idioma:
  English por defecto / Español), **Al lanzar el juego** (minimizar, confirmar,
  cerrar), **Actualizaciones** (buscar al iniciar, última comprobación y «Buscar
  ahora»), **Datos y diagnóstico** (carpetas con botón «Abrir», informe de
  diagnóstico, ports de `runners.json`, exportar e importar configuración),
  **Acerca de** (versión, licencia y enlaces) y **Restablecer** (con separación
  clara de lo que se borra y lo que se conserva). Los cambios se guardan solos.

La app detecta el juego (`game\game_scarlett_master.exe`) y los ports instalados
(en el equipo de ejemplo, `D:\Games\Grand Theft Auto VI` y `C:\VODKA`). Si VODKA
está instalado con su lanzador oficial, Paddock hereda una sola vez sus carpetas
`LARP_DATA_DIR`/`LARP_CACHE_DIR`, su resolución y su perfil de consola para
conservar partidas, ajustes y shaders; después todo es editable. Los datos del
launcher viven en `%APPDATA%\paddock\config.json`, los registros en
`%APPDATA%\paddock\logs\` y los ports descargados en `ports\` dentro de la
carpeta de Paddock. Detalles y desarrollo en [windows/README.md](windows/README.md).

```powershell
cd windows
npm test          # 90 pruebas del núcleo (Node)
npm run test:i18n # prueba real de inglés por defecto y cambio a español
node scripts/e2e.js [--with-install]   # prueba real de la app con Electron
npm run package   # empaqueta en ..\Paddock-win\Paddock.exe
```

## Uso

```bash
paddock detect                 # informe de hardware
paddock list                   # catálogo completo (marca lo que está en ejecución)
paddock recommend              # ranking para tu equipo
paddock info vodka             # pin, SHA-256, requisitos, opciones, estado
paddock install vodka          # pide aceptar la licencia; descarga + verifica + extrae
paddock play vodka             # lanza (exec, sin shell intermedia)
paddock status                 # runners en ejecución, procesos y memoria
paddock stop [id]              # detiene el árbol de procesos (wineserver incluido)
paddock logs vodka -n 80       # últimas líneas del registro (-f para seguirlo)
paddock history                # historial de sesiones y tiempo jugado
paddock report                 # informe de diagnóstico sanitizado (ruta del archivo)
paddock setup larp-community --game gta   # preparación inicial (--setup)
paddock update --check         # ¿hay versión nueva en el catálogo?
paddock update --upstream      # busca releases nuevas en GitHub, fija SHA-256 e instala
paddock catalog update         # trae y valida el catálogo remoto
paddock verify                 # re-hash de todos los archivos instalados
paddock saves list vodka
paddock saves backup vodka --note "antes del parche"
paddock saves restore vodka
paddock saves transfer larp-community --to vodka
paddock saves prune vodka --keep 5
paddock options larp-community --args "--console series-s" --env VKD3D_CONFIG=dxr11 --tool umu-run
paddock doctor                 # dependencias + integridad + espacio
paddock gui                    # interfaz gráfica GTK4
paddock desktop install        # añadir Paddock al menú de aplicaciones
```

### Biblioteca de juegos

```bash
paddock games scan                       # busca en ~/Games, ~/Downloads, /mnt/juegos…
paddock games add /mnt/juegos/GTA        # añade la carpeta (detecta game/*.exe)
paddock games list
paddock games config gta --runner larp-community --console series-s
paddock games config gta --args "--foo bar" --env VKD3D_CONFIG=dxr11
paddock games config gta --backup-before-play   # copia automática antes de jugar
paddock games config gta --gamescope --mangohud # envolver en gamescope + overlay FPS
paddock games config gta --cover ./portada.jpg
paddock games cover gta                  # busca portada (carpeta, Steam, Wikipedia)
paddock games shortcut gta               # acceso directo en el menú de aplicaciones
paddock games steam gta                  # añadir como juego no-Steam en Steam (cierra Steam antes)
paddock games steam gta --remove         # quitarlo de los atajos de Steam
paddock games play gta                   # lanza con el runner elegido
paddock games play gta --dry-run         # muestra el argv y entorno final sin lanzar
```

Cada juego guarda: nombre, carpeta, ejecutable, runner preferido, consola,
argumentos extra, variables de entorno (`--env CLAVE=VALOR`, vacío para
borrar), copia antes de jugar, portada, última vez jugado y número de
ejecuciones. Si no
eliges runner, se usa el mejor instalado según tu hardware. La portada se busca
en este orden: imagen en la carpeta del juego (`cover.jpg`, `folder.png`…),
Steam (solo si el nombre coincide de verdad) y Wikipedia; si no hay, se dibuja
un marcador neutro. También puedes fijar cualquier imagen o URL con
`paddock games config <id> --cover …`.

### Interfaz gráfica

```bash
paddock gui
```

Diseño de launcher moderno con barra lateral propia (marca, navegación con
contadores y estado del equipo al pie), tarjetas redondeadas, portadas grandes
y gradientes generados a partir de los colores de la portada del juego.
Cuatro páginas con la misma lógica del CLI:

- **Biblioteca**: tarjeta héroe «Continuar» con el último juego (portada grande,
  tiempo jugado y botones Jugar/Configurar), sección «En ejecución» con botón
  **Detener**, y rejilla de juegos con portadas (o portada degradada con la
  inicial si aún no hay arte) y azulejo **Añadir juego**. **Buscar
  instalaciones** explora `~/Games`, `~/Downloads`, `~/Desktop`, `~/Documents`
  y `/mnt/juegos`, y ofrece añadir lo encontrado.
- **Página del juego**: cabecera héroe a todo el ancho con gradiente de la
  portada, portada grande, estado y tiempo jugado; debajo, listas tipo tarjeta
  para editar nombre, ejecutable, runner (lista de instalados o automático),
  consola (`series-s` / `series-x` según el runner), argumentos extra,
  variables de entorno del juego, interruptor de copia de seguridad antes de
  jugar, interruptores de Gamescope y MangoHud, preparación inicial (`--setup`,
  con aviso si está pendiente), buscar / elegir / quitar portada, acceso
  directo en el menú de aplicaciones, acceso directo en Steam (juego no-Steam),
  abrir carpeta y ver el registro del runner.
- **Inicio**: panel de especificaciones del equipo (GPU, CPU, sistema, Proton),
  tarjetas de los tres runners recomendados con puntuación, motivos y acciones,
  e instalados con acceso a su carpeta.
- **Runners**: tarjetas de catálogo con la **imagen del fork** (avatar de su
  propietario en GitHub, descargado una vez y cacheado en
  `~/.cache/paddock/avatars/`; si no hay red o imagen se usa la inicial),
  insignias (recomendado, soporte, versión instalada, actualización, upstream,
  en ejecución), metadatos del pin
  y el SHA-256, y menú por runner: opciones del runner (argumentos, variables de
  entorno, herramienta Wine), preparar primera vez (`--setup`) con aviso si
  falta, verificar integridad, copia de seguridad, restaurar, borrar copias
  antiguas (deja 5), transferir datos a otro runner, actualizar, abrir carpeta,
  ver registro integrado y desinstalar. Arriba, tarjetas de **Actualizar
  catálogo** y **Buscar versiones nuevas de los forks**.
- **Sistema**: comprobaciones de dependencias e integridad, **Apariencia**
  (tema Sistema / Claro / Oscuro), generador de **informe de diagnóstico**
  (guarda el archivo y copia su ruta al portapapeles), rutas XDG, estado del
  catálogo (con edición de la URL remota y borrado del catálogo descargado),
  Protones detectados y «Acerca de». Cuando una sesión termina, la GUI avisa con
  un toast indicando juego y duración.

Las operaciones largas (descargar, instalar, copiar saves, actualizar, buscar
portadas o versiones) corren en un hilo con diálogo de progreso; la ventana no
se bloquea. La primera vez que instalas un runner la GUI muestra su licencia y
pide aceptarla; se vuelve a pedir solo si la licencia cambia.

`paddock play` usa `exec` y sustituye al proceso, pero la GUI usa `spawn`: el
runner arranca en su propia sesión y su salida va a
`~/.cache/paddock/<id>/launch.log`. Cada ejecución se etiqueta con
`PADDOCK_TREE=<id>` en el entorno, de modo que Paddock encuentra el árbol
completo de procesos (aunque `wineserver` se separe) para mostrar memoria y
detenerlo con SIGTERM y, si hace falta, SIGKILL. La GUI consulta cada 2 s si hay
cambios y actualiza los botones sola.

Si el runner abre su propio launcher (VODKA, Protonida), verás esa ventana y
Paddock lo lanza directamente; si necesita la ruta del juego (larp), la toma de
la biblioteca (ejecutable + consola + argumentos). El menú del runner conserva
un selector de ejecutable heredado para `paddock play` sin biblioteca.

### Pasar argumentos al runner

Todo lo que va después de `--` llega al runner tal cual:

```bash
# larp: perfil Series S y ruta del ejecutable por --game
paddock play larp-community --game /ruta/al/juego.exe -- --console series-s

# VODKA: su launcher pasa los argumentos a la CLI interna
paddock play vodka -- --help
```

`--game` guarda la ruta en `~/.config/paddock/settings.json`, así que la próxima
vez basta `paddock play larp-community`. Con la biblioteca no hace falta:
`paddock games play <id> [--runner …] [--console …] [--dry-run]`. Los
argumentos por defecto, variables de entorno y herramienta Wine por runner se
guardan con `paddock options <id>` (o desde la GUI) y se aplican en cada
lanzamiento.

### Actualizar los forks

Dos vías explícitas, ninguna descarga nada sin verificar:

1. **Catálogo remoto** (`paddock catalog update` / botón «Actualizar catálogo»):
   descarga `catalog.toml` (URL configurable en `settings.json`), lo valida con
   el mismo cargador estricto y lo guarda en
   `~/.config/paddock/runners.d/10-remote.toml`.
2. **Releases upstream** (`paddock update --upstream` / botón «Buscar»): consulta
   las releases estables de cada repo de GitHub, elige el asset equivalente al
   fijado (mismo patrón de nombre, p. ej.
   `larp-v1.3.1-linux-linux-FULL.zip` → `larp-v1.4.0-linux-linux-FULL.zip`),
   descarga el asset, calcula su **SHA-256**, lo guarda como override en
   `~/.config/paddock/runners.d/20-pins.toml` y solo entonces instala
   verificando contra ese hash. Las prereleases y nightlies se ignoran.

`paddock catalog reset` borra el catálogo remoto; `paddock catalog status`
muestra qué override está activo. Los archivos propios en `runners.d/` tienen
precedencia sobre el catálogo incluido.

### Dónde vive cada cosa

| Ruta | Contenido |
|---|---|
| `~/.local/share/paddock/runners/<id>/<version>/` | runner extraído, inmutable |
| `~/.local/share/paddock/runners/<id>/current` | symlink a la versión activa |
| `~/.local/share/paddock/backups/<id>/` | copias `.tar.gz` de datos |
| `~/.cache/paddock/downloads/` | assets verificados (se pueden borrar) |
| `~/.cache/paddock/avatars/` | imágenes de los forks (avatares de GitHub, se pueden borrar) |
| `~/.cache/paddock/runs/<tag>.json` | ejecuciones activas (se limpian solas) |
| `~/.cache/paddock/<id>/launch.log` | salida de cada runner (`launch.log.1` al rotar) |
| `~/.cache/paddock/diagnostico-*.txt` | informes de diagnóstico generados |
| `~/.config/paddock/games.json` | biblioteca de juegos |
| `~/.config/paddock/covers/` | portadas guardadas por juego |
| `~/.config/paddock/history.json` | historial de sesiones (duración, juego, runner) |
| `~/.config/paddock/settings.json` | licencias, opciones por runner, preparación |
| `~/.config/paddock/runners.d/*.toml` | catálogo propio / overrides / pins |

Los datos del runner (prefijos, saves, cachés) **no** están dentro de la carpeta
de instalación: actualizar o desinstalar el runner no los borra.

## Cómo se garantiza que lo instalado es lo esperado

1. El catálogo fija `asset` + `sha256` + `tag`. Sin SHA-256 válido, la entrada se
   rechaza al cargar: no existe la opción "instalar sin verificar".
2. La descarga va a un `.part`; si el hash no coincide, el archivo se borra y la
   instalación aborta.
3. La extracción rechaza miembros que no sean ficheros regulares (nada de
   symlinks/hardlinks), rutas absolutas o `..` que salgan del destino.
4. Cada archivo extraído se hashea en `installed.json`; `paddock verify` detecta
   cualquier modificación posterior, incluida una extracción a medias.
5. La versión nueva se monta en una carpeta temporal y se publica con un rename
   atómico + symlink `current`: nunca queda una instalación mezclada.

Esto no convierte en confiable al runner: solo garantiza que es **exactamente**
el binario que el catálogo dice. La confianza en el proyecto upstream es otra
cosa, y por eso el catálogo enlaza su repo y su licencia.

## Añadir un runner

El catálogo es TOML, no código. Copia una entrada, cambia id, asset, tag y
SHA-256, y manda un PR. Referencia completa de campos en
[docs/catalog.md](docs/catalog.md). Para probar sin tocar el catálogo incluido:

```bash
paddock --catalog ./mi-runner.toml list
paddock --catalog ./mi-runner.toml install mi-runner
```

Reglas de aceptación de un PR de catálogo:

- El asset debe ser un release público del proyecto, no un enlace efímero.
- El SHA-256 debe corresponder al asset de ese tag (no a `latest` cambiante).
- La entrada debe declarar `support` honesto: `supported`, `experimental` o
  `install-only`.
- Nada de assets que incluyan archivos del juego, claves o SDK propietario.

## Diseño

```
paddock/
  model.py      tipos del catálogo y del hardware
  registry.py   carga y validación estricta del TOML
  detect.py     detección de hardware y herramientas
  recommend.py  puntuación y ranking explicable
  health.py     comprobaciones compartidas CLI/GUI
  install.py    descarga, verificación, extracción, installed.json
  launch.py     argv/env/cwd por runner y por juego (native o Wine/umu)
  runtime.py    seguimiento del árbol de procesos (PADDOCK_TREE) y stop
  games.py      biblioteca de juegos: alta, detección, opciones, última partida
  saves.py      backup/restore/transfer de carpetas declaradas
  settings.py   licencias aceptadas, opciones por runner, URL del catálogo
  upstream.py   catálogo remoto y pins nuevos desde releases de GitHub
  covers.py     portadas: carpeta local, Steam, Wikipedia
  report.py     informe de diagnóstico sanitizado
  steam.py      atajos no-Steam en shortcuts.vdf (binary VDF)
  desktop.py    entrada .desktop e icono para el usuario
  gui.py        cargador perezoso de la GUI
  gui_gtk.py    interfaz GTK4/libadwaita
  cli.py        subcomandos
windows/        launcher nativo para Windows (Electron + Node, sin Python)
  src/          catálogo, configuración, detección, lanzamiento, instalador y proceso principal
  renderer/     interfaz bilingüe (HTML/CSS/JS sin framework; inglés por defecto, español opcional)
  test/         pruebas del núcleo con node:test
  scripts/      empaquetado, capturas y prueba de extremo a extremo
Paddock-win/    app de Windows empaquetada (Paddock.exe, generada por npm run package)
Paddock.bat     lanzador directo para Windows
```

Decisiones deliberadas:

- **Sin dependencias externas.** Un hub que se rompe porque cambió un parser de
  TOML de terceros no es un hub. `tomllib` es estándar desde 3.11.
- **Datos, no plugins.** Añadir un runner no requiere ejecutar código suyo en el
  instalador. El lanzador sí ejecuta el runner, pero solo cuando tú lo pides.
- **Install-only es un estado válido.** Un proyecto sin lanzador Linux claro se
  instala y se verifica, pero no se finge que se puede lanzar.
- **Nada de `shell=True`.** `execvpe` con argv explícito.

## Roadmap

- [x] GUI (GTK4/libadwaita) con la misma lógica del CLI.
- [x] Biblioteca de juegos con portadas, runner/consola/argumentos por juego.
- [x] Seguimiento y parada del árbol de procesos; opciones por runner.
- [x] Catálogo remoto validado y actualización de forks desde GitHub con SHA-256.
- [x] Historial de partidas, variables de entorno por juego y preparación guiada.
- [x] Informe de diagnóstico sanitizado, `paddock logs` y rotación de registros.
- [x] Copia automática antes de jugar, `saves prune`, accesos directos por juego.
- [x] Rediseño visual de la GUI: barra lateral propia, héroe con gradiente de
  portada, rejilla de juegos y tarjetas de runners/acciones.
- [x] Integración con Steam (juegos no-Steam), Gamescope/MangoHud por juego y
  selector de tema claro/oscuro.
- [x] **Soporte Windows adicional**: launcher nativo para Windows x64 en
  `windows/` (Electron + Node), sin abandonar Linux; ver
  [docs/windows.md](docs/windows.md) y [windows/README.md](windows/README.md).
- [ ] `paddock bench`: medir fps/frametime por runner y preset, exportar JSON.
- [ ] Receta de prefijo por runner (winetricks + dlls fijadas) como XSEmu.
- [ ] Firma de catálogo (minisign) además del pin por SHA-256.
- [ ] Paquete oficial en AUR y binario AppImage.

## Contribuir

Issues y PRs bienvenidos, sobre todo:

- entradas de catálogo con SHA-256 verificado,
- informes de "en mi GPU/escritorio funciona / no funciona",
- correcciones de detección de hardware en distros no-Arch,
- traducciones y mejoras de la interfaz.

Guía completa (bilingüe) en **[CONTRIBUTING.md](CONTRIBUTING.md)**. Plantillas de issue y PR en `.github/`.

Pruebas:

```bash
python3 -m unittest discover -s tests -v
```

## Licencia

GPL-3.0-or-later. Ver [LICENSE](LICENSE).
