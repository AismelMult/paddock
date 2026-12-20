# Soporte para Windows

Estado: **implementado (0.34.0).** Paddock funciona en Linux x86-64 (CLI + GUI
GTK, Python) y **también** en Windows x64 mediante un launcher de escritorio
nativo incluido en `windows/` (Electron + Node, sin Python ni GTK). Linux sigue
siendo la plataforma principal del núcleo Python; la app de Windows es un
front-end completo que no lo sustituye.

## Qué incluye la app de Windows

- **Catálogo de ports para GTA VI** (`windows/src/catalog.js`): 22 ports.
  Los 8 clásicos (VODKA, larp/LarpCity, Leila, XCL, Mandy, CGBJ, ReVIctory y
  Darner) más los destacados de PortWatch: VODKA RDNA, Larp More Better,
  Vesper, SHADDER, Clancy, Larp DiliH, JustCity, Kestrel-Next, ReVive,
  DarlingLucia, larp-amd, larp-xmem, Victory Bogdy y Smoothlarp. Cada entrada
  es una plantilla editable con ejecutable, argumentos, modo de consola,
  variables de entorno sugeridas, presets recomendados, enlace al proyecto y,
  si existe, descarga oficial verificada.
- **Iconos propios**: todos los ports del catálogo tienen su icono de 256×256
  en `windows/assets/ports/` (los 8 clásicos y los 14 nuevos); si una imagen no
  carga se muestra el monograma de reserva.
- **Progreso (PortWatch)**: resumen con indicadores y líder actual, navegación
  lateral por origen (Todos, PortWatch Lab, PortWatch VI y Sin datos), filtro de
  GPU y tarjetas compactas de los 22 ports con avance por etapas, FPS, fidelidad
  gráfica, memoria, probadores y fallos por hora. Los datos se consultan en
  vivo de PortWatch Lab y PortWatch VI al iniciar la app y con el botón
  «Recargar» (sin sondeo continuo), con caché local y la instantánea incluida
  como respaldo si no hay conexión.
- **Mis ports**: añadir cualquier port (propio, otro fork o una build propia)
  con nombre, descripción, carpeta, ejecutable, argumentos, perfil de consola,
  variables de entorno y notas. Los ports del catálogo se pueden editar,
  restablecer u ocultar; los personalizados se pueden borrar. Solo los ports
  instalados se pueden elegir con «Usar» o lanzar con «Jugar»; los demás
  muestran la acción que les corresponde: «Instalar» (descarga oficial),
  «Cómo instalarlo» (compilación) o «Ubicar carpeta». El backend rechaza
  activar un port no instalado y el port activo siempre está instalado (o no
  hay ninguno).
- **Horas jugadas y actualizaciones**: `windows/src/config.js` guarda el tiempo
  acumulado por port (`playtime`: segundos, sesiones y última partida; se migra
  desde el historial existente y no se borra al limpiar el historial). Se ve en
  Inicio (resumen y tarjetas), en «Mis ports» y en directo durante la partida.
  `windows/src/updates.js` consulta al iniciar en segundo plano (y a demanda con
  el botón «Buscar actualizaciones» de «Mis ports») el último release o etiqueta
  de GitHub de cada port instalado, con caché y ETag en `updates-cache.json`;
  detecta la versión instalada en el registro de instalación de Paddock o, si
  no existe (instalación manual), en la carpeta (`CHANGELOG.md`), marca los ports con actualización (Inicio, «Mis ports» y
  Catálogo), muestra las notas del release en un modal (Markdown convertido a
  HTML seguro), guarda la versión y el SHA-256 al actualizar y permite
  actualizar con un clic los ports con descarga oficial (VODKA, Leila). Los
  repositorios no disponibles (p. ej. bloqueados por DMCA) se marcan como «sin
  comprobar» sin romper nada. La búsqueda automática al iniciar se puede
  desactivar en Ajustes (`autoCheckUpdates`), hay botón «Actualizar todo» cuando
  hay varias actualizaciones automáticas y al instalar se guardan las notas del
  release para verlas sin otra consulta. Los ports personalizados con repositorio
  de GitHub también se consultan (solo informativo). Las descargas exigen un
  SHA-256 publicado (sums, digest del asset o notas del release), se extraen en
  una carpeta temporal y solo se copian si todo fue bien. Además se instalan los
  **runtimes que no vienen en el ZIP de VODKA** (Direct3D 12 Agility SDK, DLSS,
  Ray Reconstruction, Frame Warp, Streamline, MFG-Unlocker, FSR, XeSS y SDL3)
  ejecutando su script oficial `scripts/get-runtimes.ps1` con verificación de
  SHA-256 y firma; antes se reutilizan los runtimes ya verificados de la
  instalación anterior (p. ej. `C:\VODKA`) para no volver a descargarlos. Al
  lanzar VODKA/LarpCity, `buildLaunchSpec` pasa por defecto `LARP_DLSS_PATH`,
  `LARP_STREAMLINE_DIR`, `LARP_FSR_PATH` y `LARP_MFG_UNLOCKER` si esas carpetas
  existen junto al ejecutable (respetando siempre lo que el usuario haya puesto
  a mano). La configuración se sanea al cargar y se guarda una copia
  `config.json.bak` para recuperarse de un archivo corrupto. Las listas
  desplegables (`select`) usan `color-scheme` y colores de opción acordes al
  tema para no verse en blanco.
- **Notas de versión traducidas al español**: `windows/src/translate.js`
  traduce automáticamente las notas del release al abrirlas en el modal (si ya
  están en español no hace nada), conservando la estructura Markdown (títulos,
  listas, tablas, bloques de código, código en línea, enlaces, variables de
  entorno y marcadores) mediante fragmentos protegidos con marcadores y
  enviados en lotes al traductor público. La traducción se cachea en
  `updates-cache.json` con la huella de las notas (si cambian, se vuelve a
  traducir), se muestra al instante el texto original mientras llega la
  traducción y hay botón «Ver original» / «Ver en español», «Reintentar» si
  falla la red. La petición de red se inyecta para las pruebas y el endpoint se
  puede cambiar con `PADDOCK_TRANSLATE_ENDPOINT` (lo usa el traductor simulado
  del e2e).
- **Mi PC**: `windows/src/hardware.js` detecta GPU (nombre, VRAM real del
  registro, driver, trazado de rayos y Frame Generation), CPU, RAM, pantalla,
  disco del juego y sistema operativo. `windows/src/advisor.js` ordena los ports
  con una puntuación 0-100 (compatibilidad con la GPU 30, VRAM 20, rendimiento
  esperado 20, instalado 15, madurez 10, facilidad 5) y explica el porqué;
  recalcula el ranking en directo cuando cambia el estado de los ports. Incluye
  un estimador de **FPS reales** (siempre sin Frame Generation, calibrado con el
  benchmark público de VODKA: RTX 3070, Series S, 1080p, DLSS Calidad, RT, sin
  FG ≈ 40 fps de mediana) por port con controles de perfil Series S/X, RT,
  resolución y DLSS/FSR/XeSS con calidad, presets y avisos cuando una opción no
  está soportada. El **Frame Generation** se simula en un apartado propio:
  interruptor para activarlo o quitarlo, tecnología (Automática, DLSS FG, FSR FG
  o XeSS FG) y multiplicador (2x, y Multi Frame Generation 3x/4x solo en RTX 50),
  con FPS mostrados frente a reales, barra dividida de fotogramas reales y
  generados, coste del FG (~7%) y avisos de incompatibilidad. Las cifras son
  orientativas, no benchmarks.
- **Configuración de cada port (pestañas horizontales e inspector lateral con vista previa y ayuda contextual)**:
  - *General*: estado (instalado, carpeta, ejecutable, posición en el ranking),
    nombre, descripción corta y larga, web/repositorio y notas del port.
  - *Lanzamiento*: carpeta y ejecutable con explorador, plantilla de argumentos
    con chips insertables y tabla de marcadores, argumentos del preset y perfil
    de consola explicado como tres tarjetas (argumento `--console`, variable de
    entorno o no usar).
  - *Opciones del port*: controles reales (interruptores Sí/No, selectores, rutas
    con explorador, números, textos y opciones combinadas que escriben varias
    variables) generados desde el esquema `options` del catálogo, agrupados por
    categoría, con la explicación de cada opción, su variable de entorno y un
    botón para volver al valor por defecto. Los ports de la familia LARP/VODKA
    (VODKA, VODKA RDNA, LarpCity, Larp More Better, larp-amd, larp-xmem y
    Smoothlarp) exponen **64 opciones `LARP_*` reales** (extraídas de su código y
    documentación) en 11 grupos (pantalla, reescalado y Frame Generation,
    efectos, calidad y mundo, rendimiento y shaders, mando, juego e idioma, mods,
    datos, rutas de DLL y avanzado/experimental). Las opciones que admite el
    `settings.ini`/F10 de cada versión se escriben en `settings.ini` para poder
    cambiarlas en caliente dentro del juego; lo que cambies con F10 se
    sincroniza con la configuración de Paddock al terminar la partida o al abrir
    la app. Darner 6 `DARNER_*`; Mandy 2; CGBJ y ReVIctory
    muestran sus presets con la explicación variable a variable. La sección
    incluye buscador por nombre/variable/descripción, filtro «Solo modificados
    (N)» y «Restablecer todos».
  - *Controles* (solo en ports basados en LARP/VODKA): lee y guarda el
    `bindings.ini` real del port (`windows/src/keybinds.js`), junto al
    ejecutable, en la carpeta de datos o en `LARP_MNK_BINDINGS` si existe. Muestra
    las 39 acciones en 4 grupos (movimiento y cámara, botones del mando,
    vehículos y aeronaves y acciones nativas) con captura de tecla o botón del
    ratón, varias teclas por acción, marca de las 11 acciones que solo admiten
    una tecla, conserva el resto de ajustes y líneas desconocidas del archivo,
    avisa si cambia fuera mientras el editor está abierto y permite restablecer
    los controles por defecto. Los cambios hechos en VODKA o con F10 se cargan
    siempre al abrir la configuración. Si detecta TrueKeys (`truekeys.ini` junto
    al ejecutable del juego), avisa de que TrueKeys controla el teclado y ratón
    y de que Paddock lanza con `LARP_MOUSE_RAW_THREAD=0` (como el lanzador
    oficial de VODKA) para no chocar con su ratón.
  - *Variables de entorno*: todas las variables del port (sincronizadas con las
    opciones y los presets), validación y renombrado, sugerencias documentadas.
  - *Avanzado*: directorio de trabajo opcional (`workDir`, admite marcadores como
    `{gameDir}`), monograma, ficha técnica y acciones (abrir carpeta/lanzador,
    restablecer, ocultar o eliminar).
  El editor se abre como un modal con navegación lateral fija (secciones con
  descripción y contadores de opciones, variables y cambios) y bloques en
  tarjetas. El pie del editor muestra siempre la orden exacta que se ejecutará y
  los avisos si falta el ejecutable, el juego o algún dato.
- **Detección**: busca el juego (`game\game_scarlett_master.exe`) en las
  carpetas habituales de todas las unidades y los ports instalados en sus rutas
  típicas y en `ports\`.
- **Lanzamiento**: compone la orden con marcadores (`{gameExe}`, `{gameDir}`,
  `{gameRoot}`, `{portDir}`, `{portsDir}`, `{console}`), añade las variables de
  entorno del port y del juego, guarda un registro por port y etiqueta cada
  ejecución con `PADDOCK_TREE`. La vista previa muestra la orden exacta antes de
  lanzar.
- **Consola Series S / Series X**: por argumento (`--console series-s|x`), por
  variable de entorno (p. ej. `XCL_DEVICE_TYPE`) o sin usar.
- **Historial**: 4 métricas (sesiones, tiempo total, port favorito y última
  sesión), lista de sesiones con filtros por estado (Todas, Terminadas,
  Detenidas, En curso, Con error) y registro en vivo por port con los datos de
  la sesión seleccionada; las sesiones recientes de Inicio abren su registro.
  Incluye detección de sesiones que siguen en marcha tras cerrar el launcher y
  parada del árbol de procesos con `taskkill /T /F`.
- **Partidas** (`windows/src/saves.js`): localiza la carpeta de partidas de
  cada port (`<datos>\7952987A\saves`, respetando `LARP_DATA_DIR` y la carpeta
  `saveDir` personalizada), cuenta ranuras `SARC`, archivos, tamaño y fecha, y
  descubre orígenes con partidas (otros ports, lanzador oficial de VODKA,
  LarpCity/Victory/Darner en `%LOCALAPPDATA%` y `Documentos\VODKA-Backups`).
  Permite importar en un port desde otro port, una copia o cualquier carpeta
  (buscando `saves` dentro), creando siempre una copia automática antes de
  reemplazar; copias de seguridad por port en
  `%APPDATA%\paddock\save-backups\<port>\` (crear, restaurar, eliminar; se
  conservan 10), borrar partidas con copia previa y abrir la carpeta.
- **Sin ventana de consola al jugar**: los ports se lanzan con
  `windowsHide: true`, de modo que su ventana de símbolo del sistema no queda
  abierta durante la partida. La ventana del juego se muestra con normalidad.
- **Descargas verificadas**: todos los ports con descarga oficial del catálogo
  se instalan en `ports\<id>\` dentro de la carpeta de Paddock. Los ports
  instalados se pueden **desinstalar desde el Catálogo** (botón en la fila y en
  la Ficha): se borra su carpeta gestionada, se guarda antes una copia
  automática de las partidas que viva dentro de ella, se limpia el estado de mods
  y la caché de actualizaciones y el port queda listo para reinstalar. Nunca se
  borran carpetas externas a Paddock: en ese caso se avisa y se ofrece abrir la
  carpeta.
- **Integración con VODKA**: si existe
  `%APPDATA%\app.skuza.vodka\launcher-config.json`, Paddock hereda una sola vez
  `LARP_DATA_DIR`, `LARP_CACHE_DIR`, la resolución y el perfil de consola del
  lanzador oficial, de modo que `vodka.exe` usa las mismas partidas, ajustes y
  caché de shaders. Si la instalación es portable (`data\`/`cache\` junto a
  `vodka.exe`) no se fuerza ninguna ruta.
- **runners.json**: en el primer arranque (y desde Ajustes/Catálogo) se importan
  los ports definidos en `Data\runners.json` del juego que no estén ya en el
  catálogo (se ignoran los marcadores «Custom Runner» vacíos y las entradas sin
  ejecutable ni argumentos).
- **Interfaz**: nueve vistas (Inicio, Mis ports, Catálogo, Mods, Mi PC,
  Progreso, Partidas, Historial y Ajustes) con zoom global del 120 % (textos e
  iconos más grandes), tema oscuro/claro, cuatro acentos,
  **selector de idioma** (inglés por defecto y español opcional, guardado en
  `settings.language`), modales de edición con vista previa en vivo, avisos y
  confirmaciones. Los textos fuente están en español y se traducen al inglés en
  tiempo de ejecución (`renderer/i18n-data.js` + `renderer/i18n.js`); fechas,
  números y títulos de diálogos nativos también siguen el idioma elegido. Las
  notas de versión y los mods solo se traducen automáticamente al español con la
  interfaz en español.

## Arranque rápido

- La ventana se crea en cuanto se lee `config.json` (ya compacto y sin duplicar
  datos del catálogo: ~38 KB), visible desde el primer momento con el color de
  fondo del tema (`show: true`) y una **pantalla de carga** HTML/CSS inline con
  la marca Paddock. Los scripts del renderer usan `defer` para que el splash
  pueda pintarse antes.
- El primer `app:getState` devuelve un **estado optimista** construido desde
  `config.json` sin tocar el disco (carpeta/ejecutable guardados de cada port y
  juego configurado). La detección real de juego/ports, la reconciliación de
  sesiones y la sincronización con VODKA/`settings.ini` se ejecutan después en
  segundo plano y difunden el estado real cuando terminan, sin bloquear el
  primer pintado.
- La comprobación de actualizaciones se retrasa a los 3,2 s y el análisis de
  hardware (PowerShell/CIM, solo si la caché tiene más de 7 días) a los 2,5 s
  para no competir por CPU y disco con el arranque de Windows. El hardware se
  guarda en `config.json` y también se puede repetir con «Volver a analizar».
- **Memoria y procesos**: se mantienen `--disable-gpu-shader-disk-cache`, WebGL
  desactivado, sin servicios de fondo (MediaRouter/Cast, sugerencias, autofill,
  traductor) y `--max-old-space-size=192 --max-semi-space-size=8` para acotar el
  heap V8. **No se usa `--in-process-gpu`**: en Windows dejaba la ventana en
  blanco/gris aunque el renderer pintara (se veía en capturas internas pero no
  en pantalla); por eso el arranque usa los 4 procesos normales (principal, GPU,
  red y renderer).
- La reconciliación de sesiones pendientes no lanza PowerShell de forma síncrona
  antes de abrir la ventana: si el PID guardado ya no existe (lo normal tras
  reiniciar el PC) se marca la sesión como interrumpida al instante.
- Si el juego aún no tiene un ejecutable localizado, la búsqueda en todas las
  unidades (y la importación de `runners.json`) se hace unos milisegundos
  después de pintar la interfaz, en vez de bloquear el primer estado.
- Las inspecciones de partidas (`saves:overview`, `saves:inspectSource`) usan
  `fs.promises`: recorrer carpetas de guardado en discos lentos ya no bloquea el
  proceso principal de la app.
- Las notas de versión muy largas se trocean por párrafos/frases antes de
  enviarlas al traductor (cada petición queda por debajo de ~1.100 caracteres) y
  un bloque que falle no tira los demás.
- El estado que se envía a la interfaz va bajo demanda: las opciones pesadas del
  catálogo se piden solo al abrir el editor y los eventos de estado se agrupan.
- El paquete solo incluye los idiomas `es`, `en-US` y `en-GB` de Chromium.
- La ventana de Windows no usa marco nativo (`frame: false`): los botones de
  minimizar, maximizar/restaurar y cerrar son propios y se dibujan integrados
  en la esquina superior derecha, sin el recuadro opaco que Windows pintaba con
  `titleBarOverlay`. La franja superior de 40 px es arrastrable, admite doble
  clic para maximizar y la ventana se redimensiona por los bordes.
- Diagnóstico: `PADDOCK_TRACE=1` escribe marcas de tiempo en
  `%APPDATA%\paddock\startup-trace.log` y
  `powershell -File windows\scripts\startup-time.ps1` mide el tiempo real desde
  el lanzamiento hasta que la ventana es visible.
- La primera apertura tras actualizar `Paddock.exe` puede tardar unos segundos
  más porque Windows Defender analiza el ejecutable nuevo (y tras un reinicio
  del PC, mientras el sistema y el antivirus arrancan en frío); las siguientes
  son casi instantáneas (~0,1–0,5 s en el equipo de referencia). Eso ocurre
  antes de que se ejecute `main.js` y no depende del código de la app: la traza
  interna (`PADDOCK_TRACE=1`) muestra que la ventana se crea a los ~40–90 ms y
  que, en una apertura «fría» de ~5 s, más de 5 s pasan antes de que empiece
  `main.js`.
- Si te ocurre a menudo, puedes añadir una exclusión opcional de Defender para
  la carpeta de Paddock y `%APPDATA%\paddock`: abre PowerShell como
  administrador y ejecuta `powershell -ExecutionPolicy Bypass -File
  windows\scripts\exclude-defender.ps1`.

## Rutas

| Qué | Dónde |
|---|---|
| Configuración, ports, historial | `%APPDATA%\paddock\config.json` |
| Registros por port | `%APPDATA%\paddock\logs\<id>\launch.log` |
| Ports descargados por Paddock | `<carpeta de Paddock>\ports\<id>\` |
| Descargas temporales | `%APPDATA%\paddock\downloads\` |
| Copias de seguridad de partidas | `%APPDATA%\paddock\save-backups\<id>\` |
| Accesos directos | `Paddock.bat`, `Paddock.lnk`, Escritorio y menú Inicio |

`PADDOCK_DATA_DIR` permite usar otra carpeta de datos (lo usan las pruebas y se
puede emplear para un perfil portable).

## Estructura

```
windows/
  package.json        Electron 45 + @electron/packager
  preload.js          puente seguro (contextBridge) para el renderer
  src/
    main.js           proceso principal, IPC, ventana, notificaciones
    catalog.js        catálogo de ports, iconos y perfiles de rendimiento (win)
    config.js         configuración, normalización y rutas
    detect.js         detección de juego/ports, runners.json y VODKA
    hardware.js       detección de hardware y clasificación de GPU
    advisor.js        ranking de ports para el equipo y estimación de FPS
    updates.js        versiones nuevas de ports instalados y notas de cada release
    translate.js      traducción al español de las notas de versión (Markdown)
    saves.js          partidas: localización, importación, copias y restauración
    launcher.js       construcción de la orden, spawn, parada y sesiones
    installer.js      descargas de GitHub con SHA-256 y extracción zip
    util.js           tokenizador de argumentos, expansión y helpers
  renderer/
    index.html, styles.css, app.js, i18n.js, i18n-data.js, hero.svg
  assets/
    icon.svg, icon.ico, icon.png   icono de la app
    ports/<id>.png                 iconos reales de los ports
  test/backend.test.js   pruebas con node:test (84)
  scripts/               package.js, shots.js (capturas), e2e.js, i18n-e2e.js, render-icon.js
```

## Probar y empaquetar

```powershell
cd windows
npm install
npm test                         # pruebas del núcleo
npm run test:i18n                # inglés por defecto y cambio a español con Electron real
npm start                        # abre la app en desarrollo
node scripts/e2e.js              # prueba real (CDP) sin tocar el perfil real
node scripts/e2e.js --with-install   # además descarga e instala VODKA
npm run package                  # genera ..\Paddock-win\Paddock.exe
```

`npm run package` nunca debe apuntar a una carpeta llamada `paddock`: en Windows
el sistema de archivos no distingue mayúsculas y chocaría con el paquete Python
`paddock/`. El destino es `Paddock-win\`.

### Firmar `Paddock.exe` (opcional, recomendado para publicar)

Sin firma de código, Windows Defender/SmartScreen analiza el ejecutable de
Electron (~239 MB) cada vez que cambia o tras un reinicio en frío (varios
segundos antes de que arranque `main.js`). Si tienes un certificado Authenticode,
`npm run package` firma automáticamente al terminar si defines:

- `PADDOCK_SIGN_CERT` = ruta a un `.pfx` (y opcionalmente `PADDOCK_SIGN_PASSWORD`), o
- `PADDOCK_SIGN_THUMBPRINT` = huella SHA-1 de un certificado instalado en el almacén.

Opcionales: `PADDOCK_SIGNTOOL` (ruta a `signtool.exe`; si no, se busca en el PATH
y en el Windows SDK) y `PADDOCK_SIGN_TIMESTAMP` (servidor de sellado de tiempo;
por defecto `http://timestamp.digicert.com`).

`node scripts/e2e.js` usa un GitHub simulado local (`PADDOCK_GITHUB_API`) para
probar la actualización automática, las notas de la versión y la actualización de
VODKA sin depender de la red. `PADDOCK_NO_UPDATE_CHECK=1` desactiva la
comprobación automática al iniciar (lo usan las capturas con perfil temporal).

## Añadir un port al catálogo

Añade una entrada en `windows/src/catalog.js` con `id`, `name`, `tagline`,
`description`, `repo`, `exe`, `args` (plantilla con marcadores), `consoleMode`
(`arg`, `env` o `none`) y, si procede, `presets`, `download` o `build`. Para que
aparezca en el ranking y en el estimador de FPS añade también `win` (perfil de
rendimiento y compatibilidad) y `icon` con el nombre de su imagen en
`windows/assets/ports/`. Las opciones configurables se declaran en `options`
(`key`, `group`, `label`, `type` —`toggle`, `select`, `path`, `number` o
`text`—, `desc`, `choices`, `default`, `onValue`/`offValue`, `placeholder`) y,
si el port solo tiene presets, en `presets` con `envDocs` para explicar cada
variable; `optionsNote` añade una introducción a la pestaña. No hace falta tocar
el resto de la app: el catálogo, la detección, el editor, el ranking y la
interfaz se generan a partir de esos datos.

## Ideas pendientes

- Actualización automática de Paddock y de los ports descargados.
- Copias de seguridad de partidas por port desde la app de Windows.
- Firma de los ejecutables (ya soportada opcionalmente en `npm run package` con
  `PADDOCK_SIGN_CERT`/`PADDOCK_SIGN_THUMBPRINT`) y publicación de un instalador
  (Inno Setup/portable).
- Paridad de funciones con el núcleo Linux (saves, portadas, Steam).

## Mod nativo Paddock Weapon Slots

`native/paddock-weapon-slots` es un mod derivado de TrueKeys 0.6.2 (GPL-3.0-only)
que conserva solo las ranuras de armas 1-6. Se compila con Rust 1.98.1 y
`rust-lld` (`cargo build --release`), sin Visual Studio ni Windows SDK, y se
instala como `amd_fidelityfx_loader_xbox.dll` dejando el loader original como
`amd_fidelityfx_loader_xbox_original.dll`. No toca `bindings.ini` ni la entrada de
VODKA/LARP, por lo que el F10 y el editor de Controles siguen funcionando; deja
un `paddock-weapon-slots.log` pequeño junto al juego. Ver su README y su LICENSE
(GPL-3.0-only de TrueKeys) en ese directorio.
