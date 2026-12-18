# Paddock para Windows

Launcher de escritorio (Electron + Node, sin Python) para organizar y lanzar
todos tus **ports** de GTA VI en Windows: VODKA, larp (LarpCity), Leila, XCL,
Mandy, CGBJ, ReVIctory, Darner… y cualquiera que añadas tú.

## Abrir la app

- **Descarga lista para usar:** `Paddock-<versión>-win-x64.zip` en
  [Releases](https://github.com/AismelMult/paddock/releases/latest) →
  descomprimir y ejecutar `Paddock-win\Paddock.exe` (verifica su SHA-256 con
  `Paddock-<versión>-SHA256SUMS.txt`).
- En desarrollo: doble clic en **`Paddock.bat`** o **`Paddock.lnk`** en `windows/../`.
- O directamente en `Paddock-win\Paddock.exe`.

La app ya está empaquetada en `Paddock-win\`. También hay accesos directos
«Paddock» en el Escritorio y en el menú Inicio.

## Qué puedes hacer

- **Inicio**: panel de control sin duplicar el catálogo. Elige el perfil de
  consola Series S / Series X, consulta el banner **«Mejor port para tu PC»**
  (FPS reales estimados sin Frame Generation + factores que explican su nota),
  los avisos de actualizaciones y tus **ports instalados**; debajo tienes la
  orden exacta que se lanzará y el resumen de horas jugadas. Pulsa **JUGAR**,
  mira el tiempo en vivo y usa **Detener** si hace falta.
- **Mis ports**: gestión con pestañas **Instalados / Sin instalar / Todos**.
  Añade cualquier port, edita, oculta, restablece, activa, abre su carpeta o su
  lanzador propio, juega y actualiza. Muestra horas jugadas, versión detectada,
  novedades y el botón **Buscar actualizaciones**; «Usar» y «Jugar» solo
  aparecen en ports instalados y los pendientes quedan en una lista compacta con
  su acción para instalar, ubicar o compilar. La configuración de cada port
  tiene secciones laterales (General, Lanzamiento, Opciones del port,
  Controles en ports LARP/VODKA, Variables de entorno y Avanzado) con vista
  previa en vivo: editor de controles con `bindings.ini` y varias teclas por
  acción, opciones propias
  con controles reales y
  explicaciones (64 de la familia LARP/VODKA: VODKA, VODKA RDNA, LarpCity,
  Larp More Better, larp-amd, larp-xmem y Smoothlarp; 6 de Darner, 2 de Mandy),
  presets explicados variable a variable
  (CGBJ y ReVIctory), argumentos con marcadores, perfil de consola, variables de
  entorno validadas y directorio de trabajo opcional. En los ports LARP/VODKA las
  opciones que admite su `settings.ini` se escriben en ese archivo para que
  puedas cambiarlas en caliente con **F10** dentro del juego; lo que cambies con
  F10 se sincroniza de vuelta a Paddock.
- **Catálogo**: directorio compacto de 22 ports (los 8 clásicos y los destacados
  de PortWatch) con buscador instantáneo, filtros (Todos / Instalación
  automática / Manuales / Instalados), orden por la nota para tu PC y botón
  **Ficha** con descripción completa, datos de PortWatch, notas, seguridad y
  configuración. Los ports con descarga oficial (VODKA, VODKA RDNA, Larp More
  Better, Vesper, SHADDER, Clancy, Larp DiliH, JustCity, Kestrel-Next, ReVive y
  Leila) se instalan con SHA-256 obligatorio, inspección del ZIP, cabeceras PE y
  análisis con Windows Defender. Mientras se instala o actualiza algo, una
  **barra de progreso global** en la parte inferior muestra la fase actual, el
  porcentaje y los bytes descargados, y sigue visible aunque cambies de
  apartado hasta que termina. Los ports instalados tienen un botón
  **Desinstalar** (en la fila y en la Ficha) que borra sus archivos, guarda una
  copia automática de las partidas que haya dentro de la carpeta del port y lo
  deja listo para reinstalar; nunca borra carpetas externas al Catálogo.
- **Actualizaciones**: al iniciar (se puede desactivar en Ajustes) busca en
  segundo plano versiones nuevas de los ports instalados en GitHub (con caché y
  ETag), las marca en Inicio, «Mis ports» y Catálogo, muestra las notas de la
  release traducidas automáticamente al español (con botón «Ver original» y
  caché) en un modal y permite actualizar con un clic o «Actualizar todo» los
  ports con descarga oficial verificando el SHA-256 y pasando el mismo filtro
  de seguridad, sin tocar partidas ni ajustes.
- **Mi PC**: componentes detectados (GPU, VRAM, driver, CPU, RAM, pantalla,
  disco del juego y sistema). El **ranking para tu PC** usa una nota conjunta
  explicada: rendimiento (32 %, FPS reales estimados sin FG), fidelidad gráfica
  (16 %), estabilidad (12 %, fallos/hora), uso de memoria (13 %, eficiencia +
  encaje en tu VRAM), confianza por probadores (7 %), calidad PortWatch (15 %) y
  compatibilidad con tu GPU (5 %). Los factores sin dato no cuentan y se marcan
  «sin datos»; estar instalado solo desempata. La tarjeta del Nº 1 y cada fila
  del ranking muestran el desglose, y el bloque «Cómo se calcula» explica las
  fórmulas. Incluye estimador de **FPS reales (sin Frame Generation)** por port
  (Series S/X, RT, resolución, DLSS/FSR/XeSS con calidad) con presets. El
  **Frame Generation** tiene su propio apartado con interruptor, tecnología
  (Automática/DLSS/FSR/XeSS), multiplicador (2x y MFG 3x/4x en RTX 50) y
  comparación de FPS mostrados frente a reales.
- **Partidas**: mete tu partida en cualquier port con un clic. Detecta las
  partidas de cada port y los orígenes (otros ports, lanzador oficial de VODKA,
  LarpCity/Victory/Darner y copias de `Documentos\VODKA-Backups`), importa
  desde otro port o desde cualquier carpeta, y guarda una copia automática
  antes de reemplazar. Incluye copias de seguridad por port, restauración y
  borrado seguro.
- **Historial**: sesiones con duración, estado y código de salida, registro en
  vivo por port y estadísticas.
- **Ajustes**: tarjetas claras para Juego (estado de detección, carpeta,
  ejecutable, nombre y argumentos extra), Perfil de consola por defecto,
  Apariencia (tema oscuro/claro con vista previa, cuatro acentos e idioma:
  English por defecto / Español), Al lanzar el juego (minimizar, confirmar,
  cerrar), Actualizaciones (buscar al iniciar + «Buscar ahora»), Datos y
  diagnóstico (rutas explicadas, informe, `runners.json`, exportar e importar la
  configuración completa), Restablecer en tarjeta aparte y Acerca de.
- **Atajos de teclado**: `Ctrl+1`…`Ctrl+9` cambian de sección y `Ctrl+F` enfoca
  la búsqueda del Catálogo (o la del modal abierto).

## Primer arranque

1. Detecta el juego (`game\game_scarlett_master.exe`) y los ports instalados
   (por ejemplo `C:\VODKA`).
2. Si encuentra el lanzador oficial de VODKA, hereda sus carpetas
   `LARP_DATA_DIR`/`LARP_CACHE_DIR`, resolución y perfil de consola para que
   `vodka.exe` use tus mismas partidas, ajustes y shaders.
3. Todo lo detectado se puede cambiar en **Ajustes** y **Mis ports → Editar**.

## Marcadores para argumentos

| Marcador | Se sustituye por |
|---|---|
| `{gameExe}` | Ruta completa del ejecutable del juego. |
| `{gameDir}` | Carpeta que contiene el ejecutable (…\game). |
| `{gameRoot}` | Carpeta raíz del juego (…\Grand Theft Auto VI). |
| `{portDir}` | Carpeta del port. |
| `{portsDir}` | Carpeta `ports\` de Paddock (ports descargados). |
| `{console}` | `series-s` o `series-x` según el perfil activo. |

Las comillas dobles agrupan argumentos con espacios. En variables de entorno
también se expanden `%VARIABLES%` de Windows y los marcadores anteriores.

## Datos

| Qué | Dónde |
|---|---|
| Configuración, ports, historial | `%APPDATA%\paddock\config.json` |
| Registros | `%APPDATA%\paddock\logs\<id>\launch.log` |
| Ports descargados | `D:\paddock\ports\<id>\` |
| Descargas temporales | `%APPDATA%\paddock\downloads\` |

## Desarrollo

```powershell
cd D:\paddock\windows
npm install
npm test                              # 84 pruebas del núcleo (node:test)
npm run test:i18n                     # inglés por defecto y cambio a español con Electron real
npm start                             # app en desarrollo
node scripts/e2e.js                   # prueba de extremo a extremo con la app real (en español)
node scripts/e2e.js --with-install    # + descarga e instala VODKA verificando SHA-256
node scripts/shots.js                 # capturas de todas las vistas en .shots/
powershell -File scripts\startup-time.ps1   # mide cuánto tarda en abrirse la ventana
npx electron scripts/render-icon.js   # regenera assets\icon.ico / icon.png desde icon.svg
npm run package                       # empaqueta en ..\Paddock-win\Paddock.exe
$env:PADDOCK_SIGN_CERT = 'C:\ruta\certificado.pfx'   # opcional: firma Authenticode al empaquetar
npm run package                       # (o PADDOCK_SIGN_THUMBPRINT=<huella SHA-1 del certificado>)
```

> `npm run package` escribe en `..\Paddock-win\`. No puede llamarse `Paddock` a
> secas porque en Windows esa ruta es la misma que el paquete Python `paddock/`.

## Estructura

```
windows/
  package.json          Electron 45 + @electron/packager
  preload.js            API segura para la interfaz (contextBridge)
  src/main.js           proceso principal, IPC, ventana, notificaciones
  src/catalog.js        catálogo de ports, iconos, presets y perfiles de rendimiento
  src/config.js         configuración, normalización y rutas
  src/detect.js         detección de juego/ports, runners.json, VODKA
  src/hardware.js       detección de hardware y clasificación de GPU
  src/advisor.js        ranking para tu equipo y estimación de FPS
  src/updates.js        comprobación de versiones nuevas, notas y caché con ETag
  src/saves.js          partidas: detección, importación, copias y restauración
  src/launcher.js       orden de lanzamiento, proceso, parada y sesiones
  src/installer.js      descargas de GitHub con SHA-256 y extracción zip
  src/util.js           tokenizador de argumentos y utilidades
  renderer/             interfaz bilingüe (index.html, styles.css, app.js, i18n.js, i18n-data.js, hero.svg)
  test/backend.test.js  pruebas del núcleo (84)
  scripts/              empaquetado, capturas, icono, e2e e i18n-e2e
  assets/               icono (icon.svg → icon.ico / icon.png) e iconos reales de los ports (ports/)
```

## Aviso

Paddock no incluye ni descarga archivos de juego, claves ni binarios de
terceros. Solo orquesta los ports que tú instales con tu copia legal y verifica
el SHA-256 de los paquetes oficiales que descargas. Cada port pertenece a su
proyecto y tiene su propia licencia. Licencia de Paddock: GPL-3.0-or-later.
