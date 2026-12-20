# Changelog

Todas las versiones relevantes de Paddock. El proyecto usa versionado
semántico `0.x`: nuevas funciones suben la versión menor (`0.Y.0`) y las
correcciones suben la revisión (`0.Y.Z`). Cada versión se etiqueta en git como
`vX.Y.Z` y actualiza `paddock/__init__.py`, `pyproject.toml`,
`packaging/PKGBUILD` y la tabla de estado de `README.md`.

## [0.34.0] - 2026-12-20

Actualización grande centrada en robustez, i18n seguro, núcleo Linux y
accesibilidad.

- **Guardado, red y errores en Windows**: `writeTextAtomic` compartida con
  reintentos para mods, `settings.ini`, archivos de lanzamiento, `.bak` de
  configuración, exportaciones e informe; límites de tamaño en respuestas HTTP
  de GitHub, PortWatch y traductor; captura de rechazos de `shell.openExternal`
  y registro global de `unhandledRejection`/`uncaughtException`.
- **Seguridad de sesión y validación IPC**: permisos web denegados por defecto
  salvo portapapeles; normalización de payloads IPC; validación única de
  variables de entorno; comprobación del resultado de `shell.openPath`; lectura
  de logs acotada; `app:reveal` restringido a rutas de Paddock/juego;
  `dialog:pickFolder` saneado; `openOwnLauncher` valida contención y errores de
  arranque.
- **Concurrencia y estado**: caché de actualizaciones con instantáneas por
  entrada y generación (no pisa instalaciones/traducciones/reset en curso);
  `checkAll` tampoco pisa entradas modificadas durante la consulta;
  `ports:uninstall` serializado con `withModsLock`; rollback de `cfg` si falla
  el guardado; deduplicación y generación en `refreshHardware`.
- **i18n seguro**: las plantillas ya no traducen valores capturados (nombres de
  ports/mods/rutas/autores…); eliminadas plantillas genéricas que traducían
  fragmentos desconocidos; datos marcados con `translate="no"`; nuevas claves y
  plantillas para cadenas dinámicas y errores de backend; errores IPC traducidos
  en `api()`; toasts de error sin corrupción del traductor del DOM; E2E de
  idiomas con comprobación de `PaddockI18n.unmatched()`.
- **Accesibilidad y UX**: modales con `aria-labelledby`, fondo `inert` y foco
  conservado; `Ctrl+1…9` pide confirmación si el editor tiene cambios; `runSafe`
  convierte fallos async en toasts; foco preservado al repintar vistas;
  contraste WCAG AA en tokens de texto; tarjetas de port sin botones anidados;
  `aria-label` en botones-icono, `aria-current`/`aria-pressed`; Markdown protege
  URLs con `_`/`*`; validación de iconos/colores; estado de error en logs e
  inicio; selección de texto en mensajes; splash accesible.
- **Apariencia**: los diálogos nativos siguen el tema claro/oscuro elegido
  (`nativeTheme`).
- **Núcleo Linux**: corregido re-exec de GUI con `--catalog`; detección,
  comprobaciones de integridad y backup pre-play fuera del hilo GTK; registros
  de ejecución atómicos y cuarentena de ilegibles; backups atómicos con
  retención y permisos privados; restore validado y con staging/rollback;
  límites anti-bomba en tar/zip; `OSError` envuelto como `PaddockError` en CLI,
  GUI y APIs; `prepared` solo se marca si el setup termina con código 0; informe
  de diagnóstico sanea rutas del home y redacta credenciales de URL.
- **CLI y documentación**: `paddock update --yes` acepta `--yes` tras el
  subcomando; corregidos tres caracteres `?` en la documentación.
- **CI**: comprobación de sintaxis JS y E2E de idiomas en GitHub Actions además
  de las suites Python y Node; el E2E funcional completo se ejecuta en local con
  los fixtures de juego/port.
- **Verificación**: 98 pruebas unitarias Node, E2E funcional completo y E2E de
  idiomas en verde; suite Python ampliada (re-exec, saneado, atomicidad,
  retención/restore seguro, límites de extracción y contrato de errores).

## [0.33.2] - 2026-12-19

- **Rescate de `bindings.ini` cuando VODKA/LARP no puede guardar**: si el
  guardado atómico de VODKA falla porque el archivo está en uso (por ejemplo
  `os error 32` al cambiar la sensibilidad con F10), deja el cambio pendiente en
  `bindings.ini.new` y no reintenta. Paddock ahora detecta ese `.new` al lanzar
  el port y durante la partida, espera a que esté estable, lo valida y lo aplica
  en cuanto el archivo se puede escribir (rename atómico o escritura directa),
  sin bloquear la interfaz. VODKA recarga `bindings.ini` y aplica el cambio.
- **Limpieza de restos**: un `.new` inválido no se aplica y un `.new` más viejo
  que el `bindings.ini` real se descarta sin pisar la configuración vigente.
- **Verificación**: 94 pruebas unitarias Node (incluida la del rescate de
  `bindings.ini.new`), E2E funcional completo y E2E de idiomas en verde.

## [0.33.1] - 2026-12-19

- **Editor de Opciones del port: barra de búsqueda y filtros compacta**: la
  barra de «Buscar ajuste», «Solo modificados», «Restablecer todos» y el
  contador deja de ser una tarjeta grande fija (sticky) que se quedaba encima
  del contenido y dejaba ver el texto de debajo. Ahora es una franja fina de una
  sola línea, con fondo transparente y borde inferior, que se desplaza con la
  lista sin tapar nada y deja más espacio visible a los ajustes.
- **Verificación**: 93 pruebas unitarias Node, E2E funcional completo y E2E de
  idiomas en verde; capturas del editor de Opciones y del desplazamiento
  revisadas (la barra ya no se superpone al contenido).

## [0.33.0] - 2026-12-19

- **Paddock Weapon Slots (mod nativo)**: añadido en
  `native/paddock-weapon-slots` un mod derivado de TrueKeys
  (GPL-3.0-only) que conserva **solo** las ranuras de armas 1-6: 1 arma corta,
  2/3 armas largas, 4 arma corta (cicla), 5 cuerpo a cuerpo y 6 desarmado, con
  ciclo al repetir la misma tecla. No instala el teclado/ratón, cámara, menús,
  mandos ni iconos de TrueKeys y **no toca `bindings.ini`**: VODKA/LARP sigue
  usando su propio modo de entrada y el F10 guarda y aplica todos los controles
  del port con normalidad.
- Compilación con Rust 1.98.1 y `rust-lld` (sin Visual Studio ni Windows SDK),
  como DLL proxy de `amd_fidelityfx_loader_xbox.dll`; incluye atribución y
  licencia GPL de TrueKeys.
- **Verificación**: probado en el juego con VODKA 0.8.1 y RTX 5070 Ti: teclas
  1-6 detectadas, equipando/desarmando armas y con las ranuras vacías
  gestionadas; 93 pruebas unitarias Node, E2E funcional completo y E2E de
  idiomas en verde.

## [0.32.3] - 2026-12-19

- **Compatibilidad con TrueKeys**: si existe `truekeys.ini` junto al ejecutable
  del juego, Paddock pide a VODKA/LARP el ratón de la ventana
  (`LARP_MOUSE_RAW_THREAD=0`) igual que el lanzador oficial de VODKA, para que
  TrueKeys no choque con el hilo raw del ratón. Si defines esa variable a mano
  en el port, se respeta.
- **Editor de Controles**: detecta TrueKeys y avisa de que controla teclado y
  ratón con `truekeys.ini`/`truekeys.exe`, de que `bindings.ini` no se aplica
  mientras siga instalado (en vez de mostrar el aviso genérico de
  «Desactivados en bindings.ini») y de que las armas 1-6 y el resto de ajustes de
  VODKA siguen funcionando.
- **Verificación**: 93 pruebas unitarias Node (incluida la detección de TrueKeys
  en lanzamiento y controles), E2E funcional completo y E2E de idiomas en verde.

## [0.32.2] - 2026-12-19

- **VODKA ya no carga MFG Unlocker sin necesidad**: Paddock inyectaba
  automáticamente `LARP_MFG_UNLOCKER` siempre que existiera
  `mfg\MFGUnlocker.dll` junto a `vodka.exe`, haciendo que VODKA 0.8 cargara
  MFG Unlocker y mostrara su overlay incluso en RTX 40/50 con DLSS Frame
  Generation nativo. Ahora esa ruta heredada solo se añade si el hardware
  detectado es NVIDIA RTX 20/30 sin DLSS FG nativo; en RTX 40/50 y en equipos
  sin hardware detectado se deja el camino nativo de VODKA. Si defines
  `LARP_MFG_UNLOCKER` a mano en el port, se sigue respetando.
- **Verificación**: 93 pruebas unitarias Node, E2E funcional completo y E2E de
  idiomas en verde; vista previa de VODKA comprobada en RTX 5070 Ti sin
  `LARP_MFG_UNLOCKER`.

## [0.32.1] - 2026-12-19

- **Mods · Biblioteca comunitaria traducida según el idioma**: con la interfaz
  en español, los resúmenes de las tarjetas de mods se traducen automáticamente
  (antes solo se traducían al abrir «Detalles»); con la interfaz en inglés se
  muestran en su idioma original.
- **Traducción en lote y caché**: los resúmenes pendientes se piden juntos al
  traductor en vez de una petición por mod, se guardan en la caché de
  traducciones y los ya traducidos no se vuelven a pedir. Mientras se traducen
  se muestra «Traduciendo…» y, si el traductor falla, quedan los textos
  originales sin bloquear la biblioteca. El buscador también encuentra el texto
  traducido.
- **Verificación**: 93 pruebas unitarias Node (incluida la traducción en lote,
  caché y respaldo), E2E funcional completo y E2E de idiomas en verde.

## [0.32.0] - 2026-12-19

- **Rediseño completo del editor de configuración de ports**: nueva ventana de
  trabajo a pantalla casi completa con cabecera propia, pestañas horizontales
  (General, Lanzamiento, Opciones del port, Variables de entorno, Controles y
  Avanzado) y sin la antigua barra lateral de tarjetas.
- **Inspector lateral fijo**: reúne la vista previa en vivo de la orden, ayuda
  contextual al pasar el cursor o enfocar cualquier campo, opción, preset o
  control (qué hace y qué variable usa) y un resumen con opciones, modificadas,
  variables y presets. En ventanas estrechas el contenido se adapta y el
  inspector se oculta para dejar sitio.
- **Estilo más claro y cercano a VODKA 0.8.0**: secciones planas separadas por
  líneas finas, tipografía y jerarquía renovadas, formularios amplios, filas de
  opciones con controles a la derecha, tarjetas visuales para presets,
  perfiles de consola como tarjetas seleccionables y acciones de guardado con
  estado de cambios sin guardar.
- **Detalles por pestaña**: estado del port con ranking en General; argumentos
  y perfiles Series S/X claros en Lanzamiento; buscador fijo y filtro de solo
  modificados en Opciones; tabla NOMBRE/valor y sugerencias en Variables;
  grupos y teclas más legibles en Controles; ficha técnica y acciones
  separadas en Avanzado.
- **Traducciones**: nuevas cadenas y plantillas en inglés para el rediseño.
- **Verificación**: 92 pruebas unitarias Node, E2E funcional completo y E2E de
  idiomas en verde; capturas de las seis pestañas revisadas con la interfaz al
  120 %.

## [0.31.1] - 2026-12-19

- **Interfaz más grande**: la app aplica un zoom global del 120 % que agranda
  textos, iconos, botones, campos, modales y vistas (incluido el editor de
  configuración y las notas de versión), manteniendo el diseño adaptable. La
  ventana inicial pasa a 1440×920 para conservar espacio útil.
- **Inicio**: la tarjeta de cada port instalado muestra ahora un botón con el
  texto **«Configuración»** en lugar de un icono de lápiz sin etiqueta.
- **Verificación**: 92 pruebas unitarias Node, E2E funcional completo (incluido
  idiomas) y comprobación visual de Inicio, Ajustes y editor con el nuevo zoom.

## [0.31.0] - 2026-12-19

- **Progreso (PortWatch) con datos en vivo**: al iniciar la app y al pulsar
  **Recargar** se consultan PortWatch Lab (`portwatch-vi.xyz`) y PortWatch VI
  (`portwatchvi.org`) para mostrar etapas, puntuaciones, ranking, FPS, fidelidad
  gráfica, memoria, probadores y fallos por hora actualizados. No hay sondeo
  continuo para no consumir recursos.
- **Estado y respaldo**: indicador de última actualización, estado de carga y
  avisos si falla total o parcialmente la conexión; caché local y la
  instantánea incluida como respaldo sin conexión.
- **Mapeo actualizado**: los ports nuevos de Lab (como Larp More Better) pasan a
  su clasificación real y los retirados o sin datos se reflejan como
  corresponda; alias de ReVive, LarpCity, Clancy, Kestrel-Next y Smoothlarp.
- **Interfaz**: botón **Recargar** en la vista Progreso y traducciones al inglés
  del nuevo estado, avisos y textos de actualización.
- **Verificación**: 92 pruebas unitarias Node, E2E de idiomas y comprobación del
  ejecutable empaquetado con carga en vivo al iniciar y recarga manual.

## [0.30.2] - 2026-12-18

- **Ventana en blanco corregida (crítico)**: se elimina `--in-process-gpu`,
  añadido en 0.30.0. En Windows el renderer cargaba y respondía, pero la
  superficie de la ventana no se presentaba en pantalla: se veía una ventana
  gris oscura vacía. Con la GPU en su proceso normal la interfaz vuelve a
  mostrarse.
- **Memoria**: se mantienen los ajustes seguros (sin caché de shaders en disco,
  WebGL desactivado, sin servicios de fondo de Chromium y heap V8 acotado); el
  arranque vuelve a usar los 4 procesos normales (principal, GPU, red y
  renderer).
- **Verificación**: 90 pruebas unitarias, E2E funcional y de idiomas en verde;
  comprobación visual de la ventana real (no solo captura interna del renderer)
  y ejecutable empaquetado probado.

## [0.30.1] - 2026-12-18

- **Correcciones críticas**:
  - **Partidas**: `locateSavesRoot` ya no devuelve una carpeta padre entera
    (como la del juego) cuando encuentra partidas en profundidad, sino la
    subcarpeta `saves` real; importar desde una carpeta así ya no copiaba todo
    su contenido. Se rechaza un `saveDir` que apunte a un archivo existente.
  - **Configuración**: los ids de port se validan (sin `..`, barras ni claves
    reservadas) antes de usarse en rutas de logs, copias o estado de mods; se
    ignoran claves peligrosas en `playtime` y en la caché de actualizaciones y
    el catálogo usa un mapa sin prototipo. `uniquePortId` y `runners.json`
    tampoco generan ids reservados.
  - **Controles**: cambiar la carpeta/ejecutable de un port y sus teclas en la
    misma edición ya no falla por el digest del `bindings.ini` anterior; si la
    carpeta del ejecutable es de solo lectura se usa el `bindings.ini` de la
    carpeta de datos.
  - **Arranque**: los botones de ventana (minimizar/maximizar/cerrar) no
    esperan al arranque en segundo plano; el estado optimista no lee
    `CHANGELOG.md` del disco; el primer evento de estado no se pierde si llega
    antes que `app:getState`.
  - **Estabilidad**: guardado atómico de JSON con reintentos breves ante
    bloqueos de Windows/antivirus; variables de entorno con `=` o NUL se
    rechazan/descartan; importar configuración o restablecer Paddock espera a
    instalaciones/mods en curso y revierte la configuración en memoria si falla
    el guardado.
- **Pruebas**: 90 pruebas unitarias, E2E funcional y E2E de idiomas en verde;
  ejecutable empaquetado probado y medido.

## [0.30.0] - 2026-12-18

- **Arranque mucho más rápido tras encender el PC**:
  - La ventana pinta al instante una **pantalla de carga** HTML/CSS inline con
    la marca Paddock y los scripts del renderer usan `defer`. El primer estado
    es **optimista** (se construye desde `config.json` sin tocar el disco); la
    detección real de juego/ports, la reconciliación de sesiones y la
    sincronización con VODKA/`settings.ini` se ejecutan después en segundo
    plano y actualizan la interfaz sin bloquear el primer pintado.
  - La comprobación de actualizaciones se retrasa a los 3,2 s y el análisis de
    hardware (PowerShell/CIM, solo si la caché tiene más de 7 días) a los 2,5 s
    para no competir por CPU y disco con el inicio de Windows.
  - La GPU se ejecuta en el proceso principal (`in-process-gpu`), sin proceso
    GPU dedicado que cargar en frío, sin caché de shaders en disco y con WebGL
    desactivado (la interfaz no lo usa). *(Revertido en 0.30.2: en Windows
    dejaba la ventana en blanco).*
- **Menos memoria**:
  - Un proceso menos (principal, renderer y red): alrededor de 90 MB menos de
    working set en un arranque limpio y memoria privada contenida tras horas de
    uso.
  - Sin servicios de fondo de Chromium que Paddock no usa (MediaRouter/Cast,
    sugerencias, autofill, traductor) y heap V8 acotado
    (`--max-old-space-size=192 --max-semi-space-size=8`).
- **Empaquetado**: `PADDOCK_PACKAGE_TARGET` permite generar una copia de prueba
  en otra carpeta sin sobrescribir una instancia abierta de Paddock.
- **Pruebas**: 86 pruebas unitarias, E2E funcional y E2E de idiomas en verde;
  arranque, vistas, Controles y medición de procesos/memoria comprobados en el
  ejecutable empaquetado.

## [0.29.0] - 2026-12-18

- **Controles de los ports (bindings.ini)**: nueva sección **Controles** en la
  configuración de los ports basados en VODKA/LARP (VODKA, VODKA RDNA,
  LarpCity, Larp More Better, larp-amd, larp-xmem y Smoothlarp). Lee y guarda
  el bindings.ini real que usa el juego (junto al ejecutable, en la carpeta de
  datos o en LARP_MNK_BINDINGS si existe), por lo que los binds ya modificados
  en VODKA o con F10 aparecen al abrir la configuración del port.
- **Varias teclas por acción**: las 39 acciones se agrupan en Movimiento y
  cámara, Botones del mando, Vehículos y aeronaves y Acciones nativas. Captura
  con un clic cualquier tecla (letras, números, F1-F12, flechas, modificadores,
  teclado numérico, puntuación o botones del ratón Mouse1-5), añade varias
  teclas a la misma acción y quita cada una con su chip. Las 11 acciones con un
  solo slot (faros, lanzamiento rápido, hombro, buceo, apuntar desde vehículo,
  claxon, freno de mano, guiñada de avión, tren de aterrizaje y modificador de
  stick derecho) se marcan como «1 tecla» y solo admiten una.
- **Compatible con VODKA**: se conservan sensibilidad, inversión de Y,
  indicaciones, conducción con teclado, auto-centrado, acciones nativas, diseño
  automático del mando, rueda de armas, modo de sprint, Enabled y cualquier
  línea desconocida o sección del archivo. Si el archivo cambia fuera de
  Paddock mientras el editor está abierto se avisa y no se pisa; los archivos
  dañados se pueden reparar restableciendo los controles. «Restablecer
  controles por defecto» deja los valores originales de VODKA.
- **Interfaz**: pestaña lateral nueva con chips de teclas y nombres legibles,
  modo captura con indicador visual y cancelación con Esc o Cancelar; textos
  nuevos traducidos al inglés; estilos oscuro y claro; capturas nuevas de
  Controles y Copias de partidas.
- **Pruebas**: pruebas unitarias de keybinds (parseo, formato, alias, teclas de
  una sola acción, rutas, conflictos externos y reparación) y E2E de la
  pestaña Controles con un bindings.ini modificado, varias teclas y guardado;
  86 pruebas unitarias, E2E funcional y E2E de idiomas en verde.

## [0.28.1] - 2026-12-18

- **Ventanas estrechas**: en anchos reducidos (hasta 1040×650, el mínimo de la
  ventana) las barras de pestañas de las vistas ya no cortan los títulos con
  puntos suspensivos: ocultan el subtítulo, compactan iconos y permiten que el
  título ocupe dos líneas si hace falta. Las estadísticas de Progreso
  (PortWatch) colocan el líder actual ocupando el hueco restante de la segunda
  fila, y la cabecera de ports instalados de Inicio agrupa sus acciones para
  que «Explorar catálogo» y «Buscar instalados» no se separen.
- **QA visual**: revisión en 1320×860, 1040×650, 1024×720 y 960×720, en tema
  oscuro y claro, de Inicio, Mis ports, Catálogo, Mods (incluida la ficha de
  mod), Mi PC, Progreso, Partidas, Historial, Ajustes y editor de ports; sin
  desbordamientos horizontales ni errores de consola. Las vistas de Catálogo,
  Mis ports, portada de Inicio y modales se mantienen coherentes sin cambios
  estructurales.

## [0.28.0] - 2026-12-18

- **Inicio (zona inferior) rediseñado**: los ports instalados ganan una cabecera
  clara con contador y acciones; la vista previa del lanzamiento y el resumen
  se alinean en dos columnas. El resumen muestra solo los ports con horas
  jugadas y un botón **Ver todos** (con lista desplazable) para no llenar la
  pantalla con 22 filas a cero, y las últimas partidas abren su registro en el
  Historial con un clic. La etiqueta de variables de entorno de la vista previa
  ya se traduce al inglés.
- **Mods rediseñado**: 3 pestañas claras: **Instalados** (selector compacto
  con solo los ports instalados, mods activos y detectados, y acciones),
  **Biblioteca comunitaria** (búsqueda, categorías y filtro de compatibilidad)
  y **Seguridad** (filtro, estado de la biblioteca y Windows Defender). El
  aviso de seguridad deja de ocupar la parte superior y los 22 ports sin
  instalar dejan de llenar la vista.
- **Progreso (PortWatch) rediseñado**: resumen superior con 5 indicadores
  (ports analizados, Lab, VI, sin datos y líder actual), navegación lateral
  fija por origen con contadores, filtro de GPU, tarjetas más compactas con
  todas las etapas y métricas, y tarjeta de acceso al ranking de Mi PC.
- **Historial rediseñado**: 4 métricas con iconos, lista de sesiones con
  filtros por estado (Todas, Terminadas, Detenidas, En curso, Con error),
  estado vacío por filtro y panel de registro fijo con metadatos de la sesión
  seleccionada y acciones etiquetadas.
- **Configuración de ports rediseñada**: el editor pasa a tener navegación
  lateral de 5 secciones (General, Lanzamiento, Opciones del port, Variables de
  entorno y Avanzado) con descripciones, contadores de opciones y variables y
  aviso de opciones modificadas; el cuerpo usa tarjetas y el pie mantiene la
  vista previa en vivo de la orden y los botones de guardar y cancelar.
- **Interfaz**: todos los textos nuevos están traducidos al inglés; estilos
  oscuro y claro coherentes, animaciones suaves y adaptación responsive.
  Capturas nuevas de Mods e Historial en español e inglés.
- **Pruebas**: E2E ampliado para las pestañas, filtros y el resumen de Inicio,
  el Historial, PortWatch, Mods y la navegación del editor; 84 pruebas
  unitarias, E2E funcional y E2E de idiomas en verde.

## [0.27.0] - 2026-12-18

- **Mi PC rediseñado**: la vista más densa se organiza ahora en cuatro
  pestañas claras con navegación superior: **Resumen** (componentes detectados
  y tarjeta del mejor port con su configuración recomendada), **Ranking** (los
  22 ports ordenados por nota, con sus 7 factores), **Simulador FPS** (dos
  sub-pestañas: **FPS reales** y **Frame Generation**) y **Cómo se calcula**
  (siete factores explicados con su peso y tres notas sobre datos ausentes,
  instalación y Frame Generation). Los controles y resultados siguen
  actualizándose en vivo.
- **Partidas rediseñado**: la página deja de mezclar orígenes, destinos y
  copias en una lista interminable. Ahora tiene tres pestañas: **Por port**
  (filtros «Con partidas», «Instalados» y «Todos»; tarjetas con acciones
  etiquetadas —Importar partida, Crear copia, Copias, Abrir carpeta y Borrar
  partidas— y estado claro), **Copias** (índice de ports con copias de
  seguridad para verlas o crear una nueva) y **Orígenes** (fuentes detectadas,
  separadas del flujo principal). Se añaden contadores de ports con partidas,
  copias guardadas y orígenes.
- **Interfaz**: navegación por pestañas reutilizable (`.view-tabs`) coherente
  con el rediseño de Ajustes, estilos oscuro/claro, animaciones suaves y
  adaptación responsive. Todos los textos nuevos están traducidos al inglés.
- **Pruebas**: el E2E comprueba las pestañas, filtros y sub-pestañas de ambas
  vistas; 84 pruebas unitarias y E2E de idiomas en verde.

## [0.26.1] - 2026-12-18

- **Icono de Paddock en la barra de tareas**: la ventana ya no fija un
  `AppUserModelID` propio que hacía que Windows mostrara el icono de Electron
  al abrir la app. Ahora se agrupa con el acceso directo de `Paddock.exe` y usa
  el icono de Paddock; además `icon.ico`/`icon.png` se copian fuera del ASAR
  (`resources/`) y se aplican a la ventana también con `setIcon`, para que la
  barra de tareas y el ejecutable empaquetado muestren siempre la «P».

## [0.26.0] - 2026-12-18

- **Ajustes rediseñados desde cero**: la configuración pasa de una cuadrícula
  larga de tarjetas a una vista en dos paneles con **7 secciones claras** y
  navegación lateral fija: **Juego y consola**, **Apariencia e idioma**, **Al
  lanzar el juego**, **Actualizaciones**, **Datos y diagnóstico**, **Acerca de**
  y **Restablecer**. En pantallas estrechas la navegación se convierte en una
  barra horizontal de pestañas.
- **Contenido reorganizado y más claro**:
  - *Juego y consola* agrupa la ubicación del juego (nombre, argumentos, carpeta
    y ejecutable con estado de detección) y el perfil de consola por defecto.
  - *Apariencia e idioma* reúne tema, color de acento e idioma con tarjetas de
    vista previa y códigos EN/ES; los cambios siguen guardándose al instante.
  - *Al lanzar el juego* y *Actualizaciones* usan filas legibles con
    interruptores y un estado de última comprobación junto a «Buscar ahora».
  - *Datos y diagnóstico* presenta las carpetas con botón «Abrir» y las
    herramientas como filas explicadas (informe de diagnóstico, ports de
    `runners.json`, exportar e importar configuración).
  - *Acerca de* muestra versión, licencia, carpeta de datos y enlaces al
    repositorio y a la última release.
  - *Restablecer* separa con claridad qué **se borra** y qué **se conserva**
    antes de confirmar.
- **Detalles de interfaz**: paneles con entrada animada, navegación con estado
  activo y accesible (`aria-current`, `aria-label`), estilos oscuro y claro
  coherentes, adaptación responsive y conservación de borradores del juego al
  cambiar de sección o de tema. Textos nuevos traducidos al inglés.
- **Pruebas actualizadas**: el E2E comprueba las 7 secciones, el cambio de
  sección y el interruptor de actualizaciones; el E2E de idiomas verifica las
  secciones en inglés y español. 84 pruebas unitarias en verde.

## [0.25.0] - 2026-12-18

- **Interfaz en inglés por defecto (y español disponible)**: la aplicación de
  escritorio arranca en inglés y permite cambiar a español en **Ajustes →
  Apariencia → Idioma** sin perder ninguna función. El idioma se guarda en
  `config.json` (`settings.language`) y afecta a toda la interfaz: navegación,
  catálogo (incluidas descripciones y opciones de los 22 ports), editor, mods,
  partidas, PortWatch, Mi PC, modales, avisos, fechas/números y títulos de los
  diálogos nativos de Windows.
- **Traducción completa integrada**: diccionario y plantillas para cadenas
  dinámicas en `windows/renderer/i18n-data.js` (más de 2.700 entradas y 460
  plantillas), motor `windows/renderer/i18n.js` con observer para contenido
  generado en vivo y selector bilingüe en Ajustes con nombres nativos
  (*English* / *Español*).
- **Pruebas de idioma**: test unitario del diccionario/plantillas y de que el
  idioma por defecto es inglés; `scripts/i18n-e2e.js` comprueba con Electron
  real el arranque en inglés, el cambio a español (recarga y persistencia) y la
  vuelta a inglés. La suite `e2e.js` fija español para sus comprobaciones
  históricas.

## [0.24.0] - 2026-12-17

- **Desinstalar desde «Mis ports»**: las filas de ports instalados en «Mis ports»
  ofrecen ahora el botón **Desinstalar**, con la misma confirmación y seguridad
  que en el Catálogo (borra la carpeta gestionada por Paddock, guarda antes una
  copia automática de las partidas que viva dentro y nunca borra carpetas
  externas). En la vista previa de la app se ve en la captura de «Mis ports».
- **README centrado en la aplicación**: la portada ya no abre con una salida de
  terminal; abre con capturas reales de la app (Inicio, Mis ports, Catálogo,
  Opciones del port, Mi PC y Progreso), presenta la app de escritorio como el
  núcleo del proyecto y deja el núcleo Linux/CLI como complemento documentado
  más abajo. Capturas en `docs/screenshots/`.
- **Herramientas de desarrollo**: `windows/scripts/shots.js` admite un
  `config.json` semilla (`PADDOCK_SHOTS_CONFIG`) y usa un perfil de Chromium
  propio por ejecución (igual que `e2e.js`) para poder hacer capturas y pruebas
  con la app real abierta; `e2e.js` comprueba además el botón Desinstalar en
  «Mis ports».

## [0.23.0] - 2026-12-17

- **Arranque, partidas, traducción y firma (segunda tanda)**:
  - Las inspecciones de partidas (`saves:overview`, `saves:inspectSource`) usan
    ahora `fs.promises` (`overviewAsync`, `locateSavesRootAsync`,
    `inspectSavesAsync`, `listBackupsAsync`, `analyzeVodkaLayoutAsync`): recorrer
    carpetas de guardado en discos lentos ya no bloquea el proceso principal.
    Las mutaciones conservan la API síncrona.
  - Las notas de versión con párrafos muy largos se trocean por palabras/frases
    antes de enviarlas al traductor (`segmentRunText`), cada petición queda por
    debajo del límite (~1.100 caracteres) y se reconstruye el párrafo exacto
    conservando código, enlaces y espacios; se mantiene el aislamiento de fallos
    por bloque.
  - La búsqueda del juego en todas las unidades (y la primera importación de
    `runners.json`) se difiere hasta después de pintar la primera pantalla si no
    hay un ejecutable configurado que exista, en vez de bloquear el primer estado.
  - `npm run package` admite firma Authenticode opcional con `signtool` mediante
    `PADDOCK_SIGN_CERT` (+ `PADDOCK_SIGN_PASSWORD`) o `PADDOCK_SIGN_THUMBPRINT`,
    con sellado de tiempo configurable (`PADDOCK_SIGN_TIMESTAMP`). Sin firma, se
    omite con un aviso. Documentado en `docs/windows.md` y `windows/README.md`.
  - `windows\scripts\exclude-defender.ps1`: script opcional (PowerShell como
    administrador) que añade una exclusión de Defender para la carpeta de Paddock.
  - Tests nuevos: `overviewAsync` equivalente a `overview`, troceado de
    traducciones largas, Defender en español, conservación de campos de
    instalación en `config.json` y versión de `pkgver()`/`windows/package.json`.
- **Auditoría profunda de Windows (bugs corregidos)**:
  - `config.json`: al recargar se perdían `installedVersion`/`installedFrom` y los
    campos de ports importados (`build`, `folderCandidates`, `saveDataDirs`…);
    ahora se conservan. El config guardado ya no duplica `options`, `win`,
    `envSuggestions`, `download`, `build` ni `saveDataDirs` de los ports del
    catálogo y se escribe compacto: **312 KB → ~38 KB** (lectura y guardado más
    rápidos, sin pérdida de datos al recargar).
  - Arranque: la ventana se crea tras leer solo `config.json`; detección de
    juego/ports, reconciliación de sesiones y `settings.ini`/VODKA terminan
    justo después sin bloquear la ventana. La reconciliación de sesiones ya no
    lanza PowerShell síncrono antes de abrir (se hace asíncrono y solo si el PID
    del registro sigue vivo de verdad).
  - Rendimiento: los eventos de estado se agrupan (un solo envío cada 16 ms) y
    el editor pide las opciones del catálogo bajo demanda (`ports:editorMeta`):
    cada estado pasa de ~326 KB a ~150 KB. `getState` reutiliza los FPS ya
    calculados por el ranking y cachea la instantánea de PortWatch.
  - Partidas: restaurar una copia ya no puede podarla antes de usarla (se
    protege frente al límite de 10 copias); desinstalar solo borra la carpeta
    propia del port dentro de `ports\` (nunca la de otro port); un port
    personalizado con id `vodka-…`/`larp-…` ya no usa el árbol XGameSave; los
    handlers de copias validan el port; las copias a medias se limpian si fallan.
  - Instalador y seguridad: el ZIP normalizado (`./app.exe`) se pasa a la
    extracción y comprobación; los runtimes reutilizados de una instalación
    anterior se copian antes de Defender y del filtro PE; se validan tamaños
    reales extraídos, bombas ZIP con `compressed = 0`, `extOf('.exe')`,
    redirecciones (sin bajar de HTTPS a HTTP ni reenviar cabeceras a otro
    dominio), `parseNotesSha256` elige el hash del asset nombrado y las
    descargas nunca rompen la UI desde el progreso.
  - Mods: la detección por carpeta solo reclama archivos que casan con el glob
    real (no configs/saves/archivos de otros mods); `.off/.disabled` se reconoce
    en cualquier extensión; activar mods resuelve dependencias transitivas y
    externas; dependencias actualizadas en el mismo lote quedan activas; no se
    puede desactivar un mod externo del que depende un mod activo; instalar y
    operar mods se excluyen mutuamente; desinstalar es transaccional; caché del
    índice memoizada y tolerante a fallos de escritura.
  - Actualizaciones y traducción: `markInstalled` no arrastra notas de la
    versión anterior; versiones sin número no generan actualizaciones fantasma;
    `ensureTranslation` escribe sobre la entrada fresca; un bloque de traducción
    que falla no tira los demás; consultas a GitHub con concurrencia limitada.
  - Hardware y ranking: un port genérico ya no recibe compatibilidad 100; la
    memoria de PortWatch sin medición (`tracks.memory = 0`) es neutra (sin
    «Eficiencia 0/100» ni cautelas falsas); lectura de VRAM por registro más
    robusta y VRAM desconocida = 0 en vez de inventar 8 GB; las rutas de
    runtimes por defecto respetan variables ya definidas en el entorno.
  - Catálogo/UI: `{portsDir}` documentado en marcadores; entrada de `victory-bogdy`
    alineada con PortWatch (92,9 %); corregidos atributo `title` duplicado en
    Partidas, doble `startLogPolling` en `init`, y sincronización F10/`Automático`
    de `settings.ini` en ambos sentidos.
  - Nuevas comodidades (QoL): **Exportar/Importar configuración** desde Ajustes
    (copia de seguridad o migrar de PC) y atajos de teclado **Ctrl+1…9** para
    cambiar de sección y **Ctrl+F** para buscar en el catálogo.
- **Núcleo Linux (bugs corregidos)**:
  - `paddock update --upstream` funciona: `urllib.request.Request` se usaba como
    gestor de contexto (`with request`) y siempre fallaba al descargar.
  - El catálogo rechaza `tag`/`asset` con rutas (`..`, `/`, `\`) que podían
    borrar carpetas arbitrarias al extraer; `installed.json` roto ya no tumba
    `list`/`doctor`/`report` y `install --force` puede repararlo.
  - `settings.json`, `games.json` e `history.json` corruptos se apartan como
    `*.corrupt-<fecha>` antes de reescribir (sin pérdida silenciosa); el
    historial se escribe con temporal único, no duplica sesiones y no infla la
    duración cuando falta el log.
  - `runtime.py`: identidad de proceso por `starttime` (evita matar un PID
    reutilizado), limpieza atómica de ejecuciones muertas, `tail -n 0` vacío.
  - `update` comprueba la licencia antes de actualizar; `games play/add`
    validan runner/consola antes de guardar y no fijan el runner automático;
    `options --env` valida nombres; `saves backup` sanea la nota; `restore`
    funciona en Python 3.11.0–3.11.3; `doctor` mide bien el espacio libre en
    instalaciones nuevas; `steam` añade/elimina el atajo en todas las cuentas;
    `covers` limita el tamaño de portadas locales y escribe atómico.
  - Varios imports/ramas muertas eliminadas y `packaging/PKGBUILD` con
    `pkgver()` alineado con la versión real.

## [0.22.0] - 2026-12-17

- **Ajustes de F10 sincronizados en todos los ports LARP**: además de VODKA,
  VODKA RDNA y LarpCity, el puente de `settings.ini`/F10 funciona ya en **Larp
  More Better, larp-amd, larp-xmem y Smoothlarp** (toda la familia LARP/VODKA).
  - Las opciones que configures en Paddock se escriben en el `settings.ini` del
    port (el mismo archivo que usa el menú F10) y dejan de pasarse como variables
    de entorno bloqueadas, así que **puedes cambiarlas en caliente con F10 dentro
    del juego**.
  - Lo que cambies con F10 se guarda en `settings.ini` y, al terminar la partida
    o al abrir Paddock, se **sincroniza de vuelta a la configuración del port**
    (también las opciones que tuvieras en «Automático»).
  - El puente lee la plantilla `settings-template.ini` de cada runtime para
    escribir solo las claves y valores que su menú F10 entiende (p. ej. 120 fps,
    Frame Generation en `off`/`5x`/`6x` o generadores nuevos en Larp More
    Better); las opciones no soportadas por esa versión siguen yendo por entorno.
- **Botón «Desinstalar» en el Catálogo**: las filas de ports instalados y su
  ficha ofrecen **Desinstalar**, con confirmación.
  - Borra la carpeta del port descargado en la carpeta de ports de Paddock y lo
    deja listo para volver a instalar desde el Catálogo (limpia también su estado
    de mods y la caché de actualizaciones).
  - Si el port guarda partidas dentro de su carpeta (p. ej. Larp More Better),
    antes de borrar se guarda una **copia automática** en «Copias».
  - Por seguridad no borra carpetas externas ni la carpeta del juego: en ese caso
    avisa y ofrece abrir la carpeta del port.
  - Deshabilitado mientras hay una partida en curso o una instalación en marcha.

## [0.21.1] - 2026-12-17

- **Auditoría de seguridad y estabilidad (Windows)**:
  - Navegación e IPC restringidos al propio `renderer/index.html` (se bloquea
    cualquier otro `file://` y se valida el remitente de cada canal); preload en
    modo `sandbox`.
  - Instalación y actualización de ports **atómicas**: se extrae, valida, analiza
    con Defender y ejecutan los runtimes en una carpeta temporal; solo entonces
    se sustituye la instalación anterior. Corrige la actualización de ZIP con
    carpeta raíz versionada (antes mezclaba versiones y perdía la carpeta del
    port), los restos a medias si fallaba un runtime y el nombre remoto del asset
    usado como ruta temporal.
  - Variables de entorno en Windows sin distinguir mayúsculas (`LARP_HDR` y
    `larp_hdr` ya no se pisan entre sí), escapes de `%` en lanzamientos `.bat`/
    `.cmd`, y comprobación de identidad del proceso al adoptar o detener sesiones
    recuperadas (no se mata un PID ajeno reutilizado y no se da por detenida una
    sesión que sigue viva).
  - Windows Defender solo da por limpio un análisis con confirmación positiva
    (`Found no threats`); una salida vacía o desconocida pide confirmación.
  - Partidas: bloqueo de importar/restaurar/reparar/borrar mientras hay una
    partida en curso; normalización XGameSave coherente para LARP/VODKA/LARP RDNA
    y derivados; protección contra carpetas de partidas personalizadas peligrosas
    y limpieza de restos temporales; no se pierde el contenido ajeno a VODKA.
  - Mods: activación de dependencias atómica con rollback, soporte de `.disabled`,
    estado sin contaminación de prototipos (`__proto__`), operaciones serializadas
    por port y sin respuestas asíncronas que pisen el port seleccionado.
  - Otros: actualizaciones sin falsos positivos por un `CHANGELOG.md` local
    desactualizado, configuración corrupta conservada como `config.json.corrupt-*`,
    carpeta de port editada por el usuario respetada, `game:save` sin bloquearse
    por un ejecutable obsoleto, historial/registro sin carreras ni estados vacíos
    incoherentes y lectura de registros sin bytes nulos.
- **Interfaz (Windows)**:
  - Corregida la inyección de HTML en dependencias de mods y endurecido el
    escapado de estados y datos de PortWatch.
  - Modales con foco atrapado y devuelto al cerrar, confirmación al descartar
    cambios del editor de ports, y cierre/reapertura segura de modales ante
    respuestas asíncronas.
  - Ajustes conserva los campos del juego sin guardar al cambiar tema, acento o
    interruptores; opciones con varias variables actualizan su botón de
    restablecer y contador; el renombrado de variables ya no se come el siguiente
    clic.
  - Catálogo: los ports de compilación ocultos se pueden volver a añadir.
  - Partidas: acciones destructivas deshabilitadas con el juego en marcha y
    avisos claros si falla la actualización.
  - La barra de instalación queda por debajo de los modales, la franja de arrastre
    ya no tapa contenido desplazado y el scroll entre vistas es instantáneo.
  - «Actualizar todo» pide una sola confirmación si Defender no está disponible;
    no se puede lanzar un port mientras se instala, actualiza o toca sus mods.

## [0.21.0] - 2026-12-17

- **Barra de progreso global de instalaciones y actualizaciones**: al pulsar
  Instalar, Descargar, Reinstalar o Actualizar aparece una barra flotante en la
  parte inferior de la ventana que permanece visible en **todos los apartados**
  (Inicio, Mis ports, Catálogo, Mods, Mi PC, Progreso, Partidas, Ajustes…)
  aunque cambies de sección mientras se descarga.
  - Muestra cada instalación en marcha con el icono y nombre del port, la fase
    actual («Consultando la última versión…», «Descargando…», «Comprobando
    SHA-256…», «Analizando con Windows Defender…», «Instalando componentes…»),
    el porcentaje y los bytes descargados; las fases sin porcentaje usan una
    barra animada.
  - Admite varias instalaciones a la vez (una tarjeta por port) y desaparece
    sola al terminar, dejando el aviso correspondiente.
  - El contenido de la página reserva espacio abajo y los avisos emergentes se
    colocan por encima de la barra para no tapar nada.

## [0.20.0] - 2026-12-17

- **Ranking para tu PC rehecho y explicado**: ya no suma puntos por estar instalado
  ni se guía solo por los FPS. Cada port recibe una **nota conjunta (0-100)** que
  combina 7 factores con pesos visibles:
  - **Rendimiento (32 %)**: FPS reales estimados en tu PC con la configuración
    recomendada y sin Frame Generation (60 fps = 100; así 48 fps puntúa más que
    41).
  - **Fidelidad gráfica (16 %)**: porcentaje medido por PortWatch Lab.
  - **Estabilidad (12 %)**: fallos por hora (0 fallos/h = 100; 2 o más = 0).
  - **Uso de memoria (13 %)**: 60 % eficiencia de PortWatch + 40 % encaje en la
    VRAM de tu GPU.
  - **Confianza por probadores (7 %)**: escala logarítmica hasta ~400 probadores.
  - **Calidad PortWatch (15 %)**: nota de PortWatch Lab o, si no existe, de
    PortWatch VI / BuildWatch.
  - **Compatibilidad con tu GPU (5 %)**.
  - Los factores **sin dato** (p. ej. la fidelidad de un port que Lab aún no
    mide) no cuentan y aparecen como «Sin datos»; en ports sin datos de
    PortWatch se usan valores neutros (memoria 80, calidad 60). Estar instalado
    solo desempata.
  - **Todo explicado en la interfaz**: el banner de Inicio y la tarjeta del Nº 1
    en Mi PC muestran los factores con su puntuación, el desglose completo con
    peso, valor y explicación de cada uno, motivos y avisos; cada fila del
    ranking lleva sus 7 factores en chips con tooltip. El bloque «Cómo se
    calcula» detalla las fórmulas. En este PC de ejemplo, **Larp More Better**
    (≈ 48 fps, 96 % BuildWatch, 0,3 fallos/h, 9,8 GB de VRAM) pasa a ser Nº 1
    por delante de **VODKA** (≈ 41 fps, 87 % de fidelidad, 0,15 fallos/h,
    625 probadores).
  - La vista **Progreso** deja claro que su clasificación es la de PortWatch con
    su propia fórmula y enlaza con «Ver mi ranking para este PC».
- **Interfaz reorganizada para evitar duplicados**:
  - **Inicio** ya no repite los 22 ports: muestra el héroe, el mejor port para tu
    PC con su desglose, las actualizaciones y solo los **ports instalados**
    (junto con la vista previa de lanzamiento y el resumen de horas jugadas).
  - **Mis ports** se centra en la gestión con pestañas **Instalados / Sin
    instalar / Todos** (por defecto abre Instalados): filas completas con
    versión, horas, actualizaciones y acciones para los instalados; lista
    compacta para los pendientes. Las descripciones largas ya no se repiten.
  - **Catálogo** ahora es un directorio compacto con **buscador instantáneo**,
    filtros (**Todos / Instalación automática / Manuales / Instalados**),
    ordenado por la nota para tu PC, con una fila breve por port y un botón
    **Ficha** que abre un modal con descripción completa, datos de PortWatch,
    notas, seguridad de la descarga, configuración y acciones.
  - **Ajustes** rediseñado por completo: tarjetas claras para Juego, Perfil de
    consola por defecto (Series S/X), Apariencia (temas con vista previa y
    colores de acento), Al jugar (minimizar, confirmar, cerrar), Actualizaciones
    (interruptor + «Buscar ahora»), Datos y diagnóstico (rutas explicadas,
    informe y runners.json), Restablecer en tarjeta aparte y Acerca de.

## [0.19.0] - 2026-12-17

- **Iconos para todos los ports del catálogo**: los 14 ports añadidos en 0.18.0
  (VODKA RDNA, Larp More Better, Vesper, SHADDER, Clancy, Larp DiliH,
  JustCity, Kestrel-Next, ReVive, DarlingLucia, larp-amd, larp-xmem,
  Victory Bogdy y Smoothlarp) ya tienen su icono propio de 256×256 en
  `windows/assets/ports/`, igual que los 8 clásicos. Se usan en Inicio, «Mis
  ports», Catálogo y en la nueva vista de Progreso. (larp-xmem, cuyo
  repositorio ya no está disponible, estrena un icono propio de Paddock.)
- **Nueva vista «Progreso» con datos de PortWatch**, con tarjetas al estilo de
  PortWatch Lab para los 22 ports actuales:
  - **Ranking y puntuación** (0-100) con el estado alcanzado («Jugable», «En el
    mundo», «Preparación»…), número de probadores y fallos por hora.
  - **Barra de proceso por etapas**: Exe en marcha → Primer frame → Menú
    principal → En el mundo → Jugable, con el porcentaje confirmado en cada
    una.
  - **Tres indicadores por port**: tasa de fotogramas (media en un PC de
    referencia RTX 4070 / Ryzen 7 7700X a 1440p reescalado a 4K, RT activado y
    sin Frame Generation), fidelidad gráfica y uso de memoria (GB de vídeo y
    GB de RAM). Si un port aún no tiene suficientes informes, se indica cuántos
    faltan.
  - **Filtros** por origen (PortWatch Lab / PortWatch VI / Sin datos) y por GPU
    (NVIDIA, AMD, Intel), y distintivos de sistema operativo y GPU compatibles.
  - **Cobertura completa**: los ports con puntuación en PortWatch Lab usan sus
    datos en vivo (instantánea del 17 de diciembre de 2026); los que Lab aún no
    puntúa o están retirados/archivados (Larp More Better, Vesper, SHADDER,
    Larp DiliH, Mandy, ReVIctory, Darner y larp-xmem) muestran la referencia de
    PortWatch VI (FPS de referencia, VRAM/RAM y fallos por hora); y Leila, XCL y
    CGBJ aparecen como «Sin datos en PortWatch» con su explicación.
  - Cada tarjeta enlaza a su ficha en PortWatch y al repositorio del proyecto.
    También hay un acceso directo desde «Mi PC» («Progreso en PortWatch»).

## [0.18.0] - 2026-12-17

- **Muchos más ports: de 8 a 22 en el catálogo de Windows**, con los destacados
  de PortWatch y sus datos de lanzamiento reales.
  - **Con descarga e instalación automática desde Paddock** (último release
    oficial de GitHub, verificado y analizado antes de instalar):
    - **VODKA RDNA**: fork de VODKA para AMD Radeon (RDNA), con FSR y sus
      propios ajustes `LARP_*` / `settings.ini` (también sincronizados con F10).
    - **Larp More Better**: líder de BuildWatch, con traducción nativa de
      shaders, sin carpeta `shader-replace`.
    - **Vesper**: runtime para AMD Radeon con launcher propio, Build Cache y
      perfiles Low/Console/High/Ultra.
    - **SHADDER**: runtime y launcher con DLSS/FSR/XeSS, Multi Frame Generation
      y presets de VRAM de 6/8/12+ GB.
    - **Clancy**: derivado de LarpCity con launcher gráfico propio.
    - **Larp DiliH** (DropItLikeItsHot): LarpCity con launcher `dilih-stable`.
    - **JustCity**: port de Darner con launcher propio; Paddock le pasa la ruta
      del juego automáticamente.
    - **Kestrel-Next**: runtime ligero con menú F10 y modo VR. Paddock lo lanza
      directamente con el perfil Series S/X elegido.
    - **ReVive**: launcher y runtime de VictoryX, descargando su última
      compilación portable (pre-release).
  - **Añadidos manuales** (sin descarga automática): **DarlingLucia** (instalador
    oficial Setup.exe), **larp-amd**, **larp-xmem**, **Victory Bogdy** y
    **Smoothlarp** (estos cuatro con repositorio retirado o archivado: se
    detectan o añaden si ya tienes una copia).
  - Los ports que incluyen la versión en el nombre del archivo
    (`larp-more-better-v0.6.3-...zip`, `Clancy-1.9.5.zip`,
    `Kestrel-Next-vX-win64.zip`, etc.) se actualizan solos gracias a patrones
    de asset, y los que solo publican pre-releases (ReVive) consultan la lista
    de releases en lugar de `/releases/latest`.
- **Filtro de seguridad en las descargas de ports**, igual que en los mods:
  - **SHA-256 obligatorio** del asset publicado (sumas del release o digest de
    GitHub); si no coincide, la descarga se descarta.
  - **Inspección del ZIP antes de extraer**: sin rutas `../` ni unidades, sin
    enlaces simbólicos, sin duplicados, sin archivos del juego, con límites de
    tamaño y protección contra bombas ZIP. Se extrae en una carpeta temporal y
    se comprueba que solo aparecen los archivos esperados.
  - **Validación de binarios**: los `.exe`, `.dll`, `.asi` y similares deben
    tener cabecera PE válida.
  - **Análisis con Windows Defender** de toda la carpeta extraída antes de
    copiarla al destino. Si detecta una amenaza, la instalación se cancela y se
    borra lo descargado; si Defender no está disponible, Paddock pide
    confirmación expresa antes de continuar y lo indica al terminar. El
    resultado del análisis se guarda en la ficha del port instalado.
  - El progreso muestra las nuevas fases («Comprobando la estructura…»,
    «Revisando ejecutables…», «Analizando con Windows Defender…»).

## [0.17.1] - 2026-12-17

- **Mods: detección de mods ya instalados en cualquier port**, no solo en VODKA.
  Si un mod ya estaba en la carpeta del port (copiado a mano o instalado con
  otro lanzador), Paddock lo detecta y lo muestra en **Instalados → Detectados
  en el port** para todos los ports (VODKA, LarpCity, Darner, VIctory, CGBJ,
  ReVIctory y ports genéricos como Leila o XCL).
  - Reconoce los mods de la biblioteca comunitaria por sus archivos y carpetas
    (incluidos frameworks como VISE o ViceHook) y los marca como «Detectado»
    en la biblioteca; el resto los agrupa como mods externos.
  - Se pueden activar o desactivar renombrando sus archivos a `.off`. Los mods
    de la biblioteca detectados se pueden **Adoptar** para actualizarlos,
    desactivarlos o desinstalarlos desde Paddock sin mover archivos.
  - Si hay mods en otra instalación oficial de VODKA (por ejemplo
    `C:\VODKA\mods`) que no están en el port de Paddock, aparece un aviso con
    sus nombres para que los añadas si quieres.
- **Mods: etiquetas de compatibilidad más claras**. Ahora son cortas y en una
  sola línea («Funciona aquí», «Probable aquí», «Sin probar», «Otra familia»…)
  con la explicación completa al pasar el ratón, en vez de «Sin probar en este
  port» partido en varias líneas.

## [0.17.0] - 2026-12-17

- **Nueva sección «Mods» en Paddock**, pensada para añadir mods a cualquier port
  de forma fácil y segura, con biblioteca comunitaria y filtro antivirus.
  - **Mis mods por port**: elige el port, abre su carpeta de mods, añade mods
    locales (un ZIP o archivos `.dll`/`.asi`/scripts/configuración), activa o
    desactiva cada mod (se renombra a `.off`), actualiza y desinstala. También
    detecta archivos sueltos que ya estuvieran en la carpeta `mods`.
  - **Biblioteca comunitaria**: catálogo curado de **aVIary Registry** (unos
    150 mods) con búsqueda, categorías, filtro «Solo compatibles con este
    port», compatibilidad por build (VODKA, LarpCity, VIctory/CGBJ/ReVIctory,
    Darner), instalación de dependencias (VISE, ViceHook, etc.), avisos de
    actualización y detalles traducidos al español. El índice se descarga por
    HTTPS y se verifica con su **firma Ed25519** antes de usarlo.
  - **Filtro de seguridad** en cada instalación: SHA-256 y tamaño comprobados
    contra la biblioteca firmada, ZIP validados (sin rutas que escapen, sin
    enlaces, sin bombas ZIP, sin archivos del juego), lista negra de `.exe`,
    `.bat`, `.cmd`, `.ps1`, `.js`, instaladores y scripts peligrosos, cabecera
    PE válida en `.dll`/`.asi` y análisis con **Windows Defender** antes de
    copiar nada al port. Los mods que requieren ejecutar un instalador o un
    programa aparecen bloqueados con su motivo.
  - Los mods nuevos, desactivados o desinstalados se aplican al **próximo
    lanzamiento**. Si el juego está en marcha, Paddock bloquea los cambios.
  - VODKA y LarpCity usan su carpeta nativa `mods` junto al ejecutable;
    Darner y VIctory usan `%LOCALAPPDATA%\darner\mods` y
    `%LOCALAPPDATA%\victory\mods`; el resto de ports pueden recibir mods
    locales en su propia carpeta `mods` junto al ejecutable.

## [0.16.3] - 2026-12-17

- **Corregido: lo configurado en Paddock bloqueaba los cambios en caliente con
  F10 en VODKA (y LarpCity)**. VODKA marca como «Fixed by LARP_… in the
  environment» cualquier ajuste que reciba por variable de entorno, así que
  upscaler, DLSS RR, Frame Generation, Reflex, nitidez, efectos de pantalla,
  etc. no se podían cambiar dentro del juego sin salir y volver a entrar.
  - Las opciones de imagen y rendimiento de VODKA/LarpCity ahora se escriben en
    su `settings.ini` (el mismo archivo que edita el menú F10) en vez de
    pasarse como variables de entorno; el resto de `LARP_*` (resolución, rutas,
    runtimes, parches…) se siguen pasando por entorno.
  - Lo que cambies con F10 se respeta y se refleja en las opciones de Paddock
    al terminar la partida o en el siguiente lanzamiento. Lo que cambies en
    Paddock se aplica en el siguiente lanzamiento.
  - Al arrancar Paddock también lee `settings.ini`: si ya habías cambiado algo
    con F10 (o desde el lanzador oficial de VODKA), lo adopta en las opciones
    del port en vez de sobrescribirlo.
  - Los FPS que VODKA no admite en `settings.ini` (75, 90, 120, 144, 165, 240)
    siguen yendo por entorno; 20, 30, 40 y 60 ya se pueden cambiar en caliente.
  - Si una opción está en «por defecto» (sin tocar), Paddock no pisa lo que ya
    tenga el port. Solo afecta a VODKA y LarpCity, que comparten el mismo
    sistema de ajustes; los demás ports usan otros runtimes.
  - Notas actualizadas en el editor de opciones para explicar dónde se guarda
    cada ajuste.

## [0.16.2] - 2026-12-17

- **Corregido: VODKA arrancaba sin tu partida al pulsar Jugar**. El juego solo
  lee los contenedores en `saves\<perfil>\<config>\<contenedor>\vN`; si la
  carpeta de partidas había quedado plana (sin el perfil `0009000000000001`) o
  con un nivel de más, Paddock contaba ranuras pero VODKA las ignoraba y
  empezaba de cero.
  - Al importar o restaurar partidas en VODKA, Paddock las recoloca
    automáticamente en la ruta exacta que lee el juego antes de dar la
    operación por buena. Si hay contenedores repetidos se queda con la versión
    más alta y conserva los contenedores antiguos sin versión.
  - La tarjeta de VODKA en **Partidas** avisa cuando las partidas están en una
    ruta que el juego no lee y ofrece **«Reparar ubicación»**, que guarda una
    copia automática antes de recolocarlas.
  - Las copias de `Documentos\VODKA-Backups` que no tienen subcarpeta `saves`
    (como `pre-perf-20261216-2325`) ahora aparecen como orígenes al importar.
  - Se restauró la partida más reciente de VODKA (`Player` v32, `SARC0000` v6,
    `SARC0015` v128) en la carpeta correcta, conservando una copia de las
    partidas anteriores en `%APPDATA%\paddock\save-backups\vodka`.

## [0.16.1] - 2026-12-17

- **Corregido: el juego no se abría al pulsar Jugar tras actualizar VODKA**.
  El ZIP oficial de VODKA no incluye los runtimes (Direct3D 12 Agility SDK,
  DLSS, FSR, Streamline, MFG-Unlocker, XeSS, SDL3); sin `D3D12Core.dll` VODKA
  salía al instante con `D3D12CreateDevice failed (0x887E0003)` y Paddock se
  minimizaba sin que apareciera el juego.
  - Al instalar o actualizar VODKA (y LarpCity si el paquete trae el script) se
    ejecuta su script oficial `scripts/get-runtimes.ps1` con los componentes
    necesarios, que los descarga y verifica con SHA-256 y firma Authenticode,
    mostrando el progreso en la tarjeta («Descargando …», «Comprobando
    componentes…»).
  - Antes de descargar se reutilizan los runtimes ya presentes en la carpeta
    anterior del port (por ejemplo `C:\VODKA`), copiando solo lo que falte para
    que la actualización sea casi instantánea.
  - Al lanzar VODKA/LarpCity se pasan por defecto `LARP_DLSS_PATH`,
    `LARP_STREAMLINE_DIR`, `LARP_FSR_PATH` y `LARP_MFG_UNLOCKER` cuando esas
    carpetas existen junto al ejecutable, respetando siempre las variables que
    el usuario haya definido a mano. Así DLSS, Ray Reconstruction, Frame
    Generation, Reflex y FSR funcionan de verdad desde la línea de comandos.
  - La tarjeta de instalación reconoce la nueva fase de componentes como
    progreso indeterminado y e2e comprueba que el script recibe la lista
    correcta de componentes.
- 39 pruebas del núcleo (nueva de runtimes y rutas por defecto de VODKA) y e2e
  ampliada.

## [0.16.0] - 2026-12-17

- **Notas de actualización traducidas automáticamente al español**:
  - Al abrir «Novedades» de un port, las notas del release se traducen solas al
    idioma de la aplicación (español) con un traductor público sin clave
    (`translate.js`), mostrando al instante el texto original mientras llega la
    traducción.
  - La estructura Markdown se conserva intacta: títulos, listas (incluidas las
    anidadas), tablas, citas, bloques de código, código en línea, enlaces,
    variables de entorno, marcadores y @usuarios se protegen con marcadores
    antes de traducir y se restauran después.
  - Si las notas ya están en español no se llama al traductor. La traducción se
    cachea en `updates-cache.json` con la huella de las notas (si el release
    cambia, se vuelve a traducir) y sobrevive a actualizar el port.
  - Botón **«Ver original» / «Ver en español»** para alternar, aviso de
    traducción automática y botón **«Reintentar»** con mensaje claro si falla la
    red o el traductor. El endpoint es configurable con
    `PADDOCK_TRANSLATE_ENDPOINT` para las pruebas.
  - 4 pruebas nuevas (`translate` y caché de traducción) y e2e con traductor
    simulado (traducción automática, alternar original, caché al reabrir y
    conservación tras actualizar).
- 37 pruebas del núcleo y e2e completa.

## [0.15.0] - 2026-12-17

- **Correcciones**:
  - El diálogo de confirmación de lanzamiento («¿Lanzar …?») ahora se cierra al
    confirmar y la partida arranca directamente (antes el modal se quedaba
    abierto encima).
  - Las listas de «Partidas» se refrescan siempre tras importar, restaurar,
    crear o borrar copias (una carga en curso podía dejar la vista anticuada).
  - Cambiar un ajuste o recibir un evento en segundo plano ya no salta al
    principio de la página ni pierde el foco o lo que estabas escribiendo en
    Ajustes: el scroll se conserva y los campos enfocados mantienen foco y
    cursor.
  - Eliminar u ocultar el port activo o restablecer un port del catálogo ya no
    deja como activo un port que no está instalado.
  - Guardar solo el nombre del juego ya no relanza el análisis de hardware;
    si carpeta y ejecutable no casan se busca el ejecutable en la carpeta nueva
    o se avisa con un error claro en vez de guardar una ubicación incoherente.
  - Descargas más seguras y robustas: se exige un SHA-256 publicado también en
    archivos únicos (con respaldo en las notas del release), se detectan
    descargas incompletas limpiando los temporales y los ZIP se extraen en una
    carpeta temporal que solo se copia al destino si todo fue bien.
  - `config.json` se sanea al cargar (tema, acento, consola, límites de
    ventana) y se guarda una copia `config.json.bak` para recuperarse de una
    configuración corrupta; «Restablecer Paddock» limpia también la copia.
  - `launcher.stop` fuerza el cierre de la sesión si el proceso no termina en
    unos segundos (la interfaz nunca se queda bloqueada); abrir el lanzador
    propio de un port ya no puede tumbar el proceso principal si falla.
- **Mejoras**:
  - Las horas jugadas y las sesiones totales ya no dependen del historial:
    muestran el acumulado real por port, se conservan al borrar el historial y
    las sesiones interrumpidas al cerrar Paddock cuentan como sesión.
  - La versión instalada se lee solo de la cabecera del `CHANGELOG.md` y se
    cachea por fecha/tamaño (antes se leía el archivo completo en cada refresco).
  - Si una comprobación de actualizaciones falla (sin conexión), se mantiene el
    aviso de la versión nueva ya conocida. Al instalar o actualizar se guardan
    nombre, notas y enlace del release para verlos sin otra consulta.
  - Botón **«Actualizar todo»** cuando hay varias actualizaciones automáticas y
    ajuste **«Buscar actualizaciones al iniciar»** en Ajustes (activado por
    defecto). Los ports personalizados con repositorio de GitHub también se
    consultan (solo informativo).
  - El editor muestra el tiempo jugado y la versión instalada en «Avanzado»; al
    elegir carpeta para un port nuevo se propone el ejecutable principal; la
    vista previa incluye también las variables del juego y resalta el
    ejecutable aunque la ruta lleve comillas.
  - La ventana recuerda su posición solo si sigue siendo visible en algún
    monitor; la prueba e2e limpia sus carpetas temporales y amplía cobertura
    (confirmar lanzamiento, scroll de Ajustes, interruptor de actualizaciones,
    horas tras borrar el historial y notas tras actualizar).
- 33 pruebas del núcleo (nuevas de descargas, `guessExeInFolder`, configuración
  con copia de seguridad y versiones con prefijos) y e2e ampliada.

## [0.14.0] - 2026-12-17

- **Horas jugadas por port**: nuevo registro acumulado `playtime` (segundos,
  sesiones y última partida) que se migra desde el historial existente y ya no
  se pierde al borrar el historial. Se muestra en cada tarjeta de Inicio, en
  cada fila de «Mis ports» (con sesiones y última partida), en el resumen de
  Inicio («Horas jugadas por port») y en directo mientras juegas.
- **Actualizaciones automáticas de los ports instalados**:
  - Al iniciar, Paddock consulta en segundo plano la última versión de cada port
    instalado en GitHub (sin bloquear la ventana) con caché y ETag
    (`updates-cache.json`) para no gastar cuota de la API.
  - Si hay una versión nueva se marca en Inicio (aviso con versión instalada →
    nueva y botones), en «Mis ports», en el Catálogo y en la tarjeta del port.
  - **Notas de la actualización** en un modal: Markdown del release convertido
    a HTML seguro (títulos, negritas, listas, código y enlaces), versión
    instalada, última publicada, fecha y enlace a GitHub.
  - Botón **«Buscar actualizaciones»** en «Mis ports» para comprobarlo a mano.
  - **Actualizar con un clic** en ports con descarga oficial (VODKA, Leila):
    descarga el release, verifica el SHA-256 y lo instala conservando partidas y
    ajustes. La versión instalada se detecta en la carpeta (`CHANGELOG.md`) o en
    el registro de instalación; los repositorios no disponibles en GitHub
    (p. ej. bloqueados por DMCA) se indican como «sin comprobar».
- **Listas desplegables arregladas**: los `select` (perfil de consola, RT,
  resolución, reescalado, opciones del editor…) se veían en blanco al abrirlos;
  ahora usan `color-scheme` y colores de opción acordes al tema oscuro/claro.
- 29 pruebas del núcleo (nuevas de `updates` y `playtime`) y e2e ampliada con un
  GitHub simulado local (comprobación automática, notas, ETag, botón de búsqueda
  y actualización real de VODKA con SHA-256).

## [0.13.0] - 2026-12-17

- **Estimaciones de FPS realistas y siempre sin Frame Generation**: la
  estimación principal de «Mi PC», el ranking, el banner de Inicio y el Catálogo
  muestran ahora **FPS reales** (fotogramas renderizados, sin FG). Se recalibró
  el modelo con el benchmark público de VODKA (RTX 3070, Series S, 1080p, DLSS
  Calidad, RT, sin FG ≈ 40 fps de mediana) para que las cifras tengan sentido y
  sean coherentes con el ranking; ya no se comparan ports con FG frente a otros
  sin él ni se muestran cifras infladas por fotogramas generados.
- **Nuevo apartado «Frame Generation: cómo funcionaría»** en «Mi PC», separado
  de la estimación real:
  - Interruptor para activar o quitar el Frame Generation y ver al instante los
    FPS mostrados frente a los FPS reales de cada port.
  - Selector de tecnología (Automática, DLSS FG, FSR FG, XeSS FG) y de
    multiplicador (2x, 3x y 4x con Multi Frame Generation en RTX 50; MFG
    Unlocker en RTX 20/30 en ports que lo admiten), con avisos cuando una
    combinación no está disponible o cae a 2x.
  - Barra dividida por port (tramo de fotogramas reales y tramo de fotogramas
    generados), coste de renderizado del FG (~7%) y recordatorio de que los
    fotogramas generados no reducen la latencia.
- Pruebas del núcleo y e2e ampliadas (referencia RTX 3070, FG 2x/3x/4x, FSR,
  XeSS, interruptor y selectores del apartado de FG).

## [0.12.0] - 2026-12-17

- **Nueva vista «Partidas»**: mete tu partida en cualquier port con un clic.
  - Localiza automáticamente la carpeta de partidas de cada port (perfil
    `7952987A`, incluido el `LARP_DATA_DIR` de VODKA/LarpCity, Victory, Darner
    y Leila) y muestra ranuras `SARC`, archivos, tamaño y fecha.
  - Detecta orígenes con partidas: otros ports, el lanzador oficial de VODKA
    (`%APPDATA%\app.skuza.vodka\data`), LarpCity/Victory/Darner en
    `%LOCALAPPDATA%` y las copias de `Documentos\VODKA-Backups`.
  - «Importar partida…» abre un asistente para elegir el origen (o examinar
    cualquier carpeta/copia de seguridad) y copia las partidas en el port.
    Antes de reemplazar partidas existentes guarda una **copia automática**.
  - Copias de seguridad por port (crear, listar, restaurar, eliminar; se
    conservan las 10 últimas), borrar partidas con copia previa y abrir la
    carpeta de partidas. Si la carpeta de un port es distinta, se puede fijar
    a mano en «Editar → Avanzado → Carpeta de partidas».
- **Sin ventana de símbolo del sistema al jugar**: los ports son ejecutables de
  consola y Windows dejaba su ventana negra abierta durante la partida; ahora
  se lanzan ocultos (`windowsHide: true`) y el juego sigue mostrando su propia
  ventana con normalidad.
- 25 pruebas del núcleo (nuevas pruebas de partidas) y prueba de extremo a
  extremo ampliada (importar entre ports, copia automática, restaurar y modal
  de copias).
- El núcleo Python/GTK para Linux no cambia de comportamiento.

## [0.11.2] — 2026-12-17

- **Ventana sin marco nativo en Windows**: los botones de minimizar, maximizar/
  restaurar y cerrar son propios (HTML/CSS) y se integran con el diseño, con lo
  que desaparece el recuadro oscuro opaco de la barra de título superpuesta de
  Windows que tapaba contenido en la esquina superior derecha. La franja
  superior sigue siendo arrastrable (con doble clic para maximizar y ajuste a
  los bordes), el icono cambia entre maximizar y restaurar según el estado y el
  botón de cerrar se ilumina en rojo al pasar por encima.
- Prueba de extremo a extremo ampliada con los controles de ventana.
- El núcleo Python/GTK para Linux no cambia de comportamiento.

## [0.11.1] — 2026-12-17

- **Apertura mucho más rápida de la app de Windows**:
  - La ventana se muestra al instante con el color de fondo del tema en lugar
    de esperar a `ready-to-show`; la interfaz pinta encima unos milisegundos
    después (ventana visible a ~60 ms de iniciar el proceso principal).
  - El análisis de hardware (PowerShell) ya no se ejecuta en cada apertura:
    se guarda en la configuración y solo se repite la primera vez, cuando
    tiene más de 7 días o al pulsar «Volver a analizar». Se elimina así el
    pico de CPU/disco que ocurría siempre al arrancar.
  - Se podan los 52 paquetes de idioma de Chromium no usados (quedan `es`,
    `en-US` y `en-GB`) para reducir archivos que abrir y escanear.
  - Se quitan desenfoques (`backdrop-filter`) de la barra lateral y los
    recuadros del héroe para aligerar el primer pintado.
  - Traza opcional de arranque con `PADDOCK_TRACE=1` (`startup-trace.log`) y
    script `windows/scripts/startup-time.ps1` para medir la apertura real.
- Nota: la primera apertura tras actualizar el ejecutable puede tardar unos
  segundos más porque Windows Defender analiza el binario nuevo de 239 MB; las
  siguientes son casi instantáneas.
- El núcleo Python/GTK para Linux no cambia de comportamiento.

## [0.11.0] — 2026-12-17

- **VODKA y LarpCity pasan de 16 a 64 opciones reales**, extraídas de su
  código y documentación (todas las variables `LARP_*` de lanzamiento),
  repartidas en 11 grupos: Pantalla y ventana (11 resoluciones, modo de
  ventana, HDR10, brillo del HUD en HDR, ultrapanorámico, VSync, tearing,
  límite de FPS, tamaño del panel F9); Reescalado y Frame Generation (DLSS,
  FSR, XeSS, escala de render, nitidez y filtro RCAS/CAS, Ray Reconstruction,
  generación 2x/3x/4x, generador, Reflex y Boost, Frame Warp, preset de DLSS,
  DLSS INT8); Efectos de imagen y cámara (profundidad de campo, viñetas, bordes
  oscuros, heat haze, primera persona); Calidad y mundo (detalle de texturas,
  distancia de dibujado, peatones, tráfico, MIP bias, caché de texturas,
  DirectStorage); Rendimiento y shaders (overlay F9, ocultar barra de
  compilación, Async Compute, pipelines perezosos, hilos de subrender,
  correcciones de clima y lluvia); Mando y entrada (entrada PlayStation
  nativa/SDL, gatillos adaptativos y su intensidad, barra de luz, vibración
  USB); Juego e idioma (14 idiomas, contenidos Ultimate/Vice City); Mods;
  Datos y carpetas (datos, caché, bindings, shader-replace); Rutas de DLL
  (DLSS, XeSS, Streamline, MFG Unlocker, FSR); y Avanzado/experimental
  (núcleos E, límites MIP adaptativos, avisos de tirones, RAM reservada, hilos
  de compilación de pipelines, pipelines extra en RAM).
- **Opciones combinadas**: nuevo tipo de opción que escribe varias variables a
  la vez (entrada PlayStation `LARP_DUALSENSE`/`LARP_DS_SDL` y contenidos que
  posees `LARP_OWNED`), además de valores numéricos de escala para
  `LARP_UPSCALER_SCALE`, `LARP_DRAW_SCALE`, densidades y panel.
- **Buscador y filtros en «Opciones del port»**: búsqueda por nombre, variable
  o descripción, filtro «Solo modificados (N)», contador de ajustes y botón
  «Restablecer todos».
- Mandy (2) y Darner (6) mantienen sus opciones; el pie del editor sigue
  mostrando la orden exacta en vivo.
- Prueba de extremo a extremo ampliada (reescalado, FG, Reflex, mando
  PlayStation, contenidos, búsqueda, filtro de modificados y restablecer todo).
- El núcleo Python/GTK para Linux no cambia de comportamiento.

## [0.10.0] — 2026-12-17

- **Editor de configuración de ports rediseñado** en cinco pestañas (General,
  Lanzamiento, Opciones del port, Variables de entorno y Avanzado), con ficha
  de estado, ayuda en cada sección y **vista previa en vivo** de la orden fija
  en el pie.
- **Opciones propias de cada port** declaradas en el catálogo y mostradas como
  controles reales (interruptores, selectores, rutas con explorador, números)
  con su descripción y su variable de entorno: 16 de VODKA y LarpCity (LARP_*:
  resolución, límite de FPS, ultrapanorámico, efectos de imagen, cursor con
  mando, mods, datos/caché y rutas de DLSS/Streamline/FSR/MFG), 6 de Darner
  (DARNER_*) y 2 de Mandy. Se sincronizan con «Variables de entorno» y cada
  opción se puede devolver a su valor por defecto.
- **Presets explicados**: los presets de CGBJ (27 variables) y ReVIctory (5)
  muestran qué cambia cada variable y su argumento, con aplicar/quitar desde el
  editor.
- **Lanzamiento claro**: secciones para ejecutable, argumentos con tabla de
  marcadores y modos de consola explicados como tarjetas; **Entorno** con
  validación, renombrado y sugerencias documentadas; **Avanzado** con
  directorio de trabajo, monograma, ficha técnica y acciones sobre el port.
- **Directorio de trabajo opcional** por port (`workDir`, admite marcadores como
  `{gameDir}`) aplicado por el lanzador; validación estricta de nombres de
  variables de entorno y nuevo diálogo para elegir carpetas.
- 23 pruebas del núcleo y prueba de extremo a extremo ampliada (opciones,
  presets, sincronización, validación y workDir).
- El núcleo Python/GTK para Linux no cambia de comportamiento.

## [0.9.0] — 2026-12-17

- **Iconos reales de los ports**: VODKA, Leila, larp (LarpCity), XCL, Mandy,
  CGBJ, ReVIctory y Darner usan su icono o avatar oficial (incluidos en
  `windows/assets/ports/`) en lugar de monogramas; si una imagen falla se
  muestra el monograma de reserva.
- **Ports no instalados coherentes**: ya no se pueden elegir como activos ni
  usar. En Inicio y Mis ports ofrecen la acción que corresponde: «Instalar»
  (descarga oficial), «Cómo instalarlo» (compilación) o «Ubicar carpeta». El
  backend rechaza activar un port no instalado y el activo siempre es uno
  instalado (o ninguno).
- **Nueva vista «Mi PC»**: detecta GPU, VRAM, driver, CPU, RAM, pantalla,
  disco del juego y sistema operativo; muestra un **ranking en directo** con
  puntuación 0-100 y motivos, el mejor port para tu equipo y la configuración
  recomendada. Se recalcula solo cuando cambia el estado de los ports.
- **Estimación de FPS**: por port y en vivo, con controles de perfil Series S/X,
  RT sí/no, resolución (1080p, 1440p, 4K), reescalado DLSS/FSR/XeSS con calidad,
  Frame Generation y presets (Recomendado, Máxima calidad, Máximo rendimiento,
  Sin RT), con avisos cuando una opción no está soportada.
- **Inicio y Catálogo**: banner «Mejor port para tu PC» con FPS estimados y
  valoración «≈ fps en tu PC» en cada port del catálogo.
- Catálogo de Windows con perfil de rendimiento por GPU (rendimiento relativo,
  VRAM, RT, Frame Generation, madurez y facilidad), enlace de Darner
  actualizado a su espejo de GitHub y sin botones duplicados.
- El núcleo Python/GTK para Linux no cambia de comportamiento.

## [0.8.0] — 2026-12-16

- **Soporte Windows real**: launcher de escritorio nativo en `windows/`
  (Electron + Node, sin Python) publicado en `Paddock-win\Paddock.exe`, con
  acceso directo `Paddock.bat`/`Paddock.lnk` y accesos en Escritorio e Inicio.
- Catálogo de ports para GTA VI en Windows (VODKA, larp/LarpCity, Leila, XCL,
  Mandy, CGBJ, ReVIctory y Darner) con detección automática de instalaciones y
  del juego (`game\game_scarlett_master.exe`).
- Biblioteca «Mis ports»: añadir cualquier port (carpeta, ejecutable, plantilla
  de argumentos con marcadores, perfil de consola por argumento o variable de
  entorno, variables de entorno), editar, ocultar/restaurar, activar y probar.
- Lanzamiento con vista previa de la orden exacta, registro por port, historial
  de sesiones con duración y estado, detección de sesiones en curso y parada
  del árbol de procesos.
- Integración con el lanzador oficial de VODKA: hereda sus carpetas
  `LARP_DATA_DIR`/`LARP_CACHE_DIR`, resolución y perfil de consola para
  conservar partidas, ajustes y shaders.
- Importación de ports definidos en `Data\runners.json` del juego y descarga
  verificada por SHA-256 de los paquetes oficiales de VODKA y Leila.
- Interfaz en español con temas oscuro/claro, cuatro acentos, presets
  recomendados por port, ajustes de comportamiento e informe de diagnóstico.
- Icono renovado: squircle azul noche uniforme con «P» en degradado rosa-naranja,
  con ICO multirresolución (16–256 px) para que se vea nítido en la barra de
  tareas, accesos directos y ventana.
- El núcleo Python/GTK para Linux no cambia de comportamiento.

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
