# Paddock

**El hub de runners de compatibilidad Xbox Series para Linux.**

Paddock detecta tu hardware, te dice qué runner te conviene, lo instala
verificado por SHA-256, lo lanza con su propia configuración y guarda copias de
tus datos. No incluye archivos de juego, claves ni binarios de SDK: solo orquesta
software libre de terceros que tú ya podrías instalar a mano.

```
$ paddock recommend
1. VODKA (vodka) - puntuación 9
     · GPU nvidia soportada
     · 16 GB >= 8 GB de VRAM
     · soporte Linux declarado
2. larp (Community) (larp-community) - puntuación 9
     · GPU nvidia soportada
     · 16 GB >= 8 GB de VRAM
     · soporte Linux declarado
3. Protonida-NEXT (protonida-next) - puntuación 6
     · GPU nvidia soportada
     · 16 GB >= 6 GB de VRAM
     · experimental en Linux
```

> **Aviso legal.** Paddock no distribuye juegos, no descarga juegos, no incluye
> claves ni evita protecciones. Los runners son proyectos de terceros con sus
> propias licencias. Necesitas tu propia copia legal del título que quieras
> ejecutar. No está afiliado a Microsoft, Sony, ni a ningún estudio o editor.

---

## Estado

| | |
|---|---|
| Versión | 0.7.0 |
| Plataforma | Linux x86-64 (principal) · Windows planificado como soporte adicional ([docs/windows.md](docs/windows.md)) · Python ≥ 3.11 |
| Interfaz | CLI + GUI GTK4/libadwaita |
| Runners en el catálogo | 3 (2 con soporte Linux declarado, 1 experimental) |
| Dependencias Python | ninguna (solo biblioteca estándar) |

## Versionado

Paddock sigue versionado semántico `0.x`: cada tanda de mejoras sube la versión
menor (`0.Y.0`) si añade funciones y la revisión (`0.Y.Z`) si son correcciones.
La versión se actualiza a la vez en `paddock/__init__.py`, `pyproject.toml`,
`packaging/PKGBUILD`, la tabla de estado de este README y `CHANGELOG.md`; cada
versión publicada se etiqueta en git como `vX.Y.Z`. Un test comprueba que los
cuatro archivos y el changelog coinciden con `__version__`.

## Qué hace y qué no

**Hace**

- Detecta distro, kernel, CPU (AVX2), GPU, VRAM, driver, sesión y Protones.
- Puntúa cada runner del catálogo según tu hardware y explica el porqué.
- Instala el asset exacto que el catálogo fija, comprobando su SHA-256, y pide
  aceptar la licencia del runner antes de instalarlo.
- Extrae sin seguir enlaces simbólicos ni rutas `../` (sin zip-slip).
- Guarda un `installed.json` con el hash de **cada archivo** y lo reverifica.
- Mantiene versiones en carpetas separadas y un symlink `current` atómico.
- **Biblioteca de juegos**: añade o detecta carpetas de juegos, elige runner,
  consola, argumentos extra, variables de entorno y portada (local, Steam o
  Wikipedia) por juego.
- **Lanza y controla**: etiqueta cada ejecución, muestra procesos y memoria en
  vivo, detiene el árbol completo (game, wine, wineserver) y guarda un
  **historial de partidas** con duración por sesión y tiempo total por juego.
- **Preparación inicial guiada**: los runners con `setup_arg` (larp) exponen
  `paddock setup <id>` y un botón «Preparar» en la GUI, con aviso si falta.
- **Configura los runners sin abrir su launcher**: argumentos por defecto,
  variables de entorno y herramienta Wine (auto / umu-run / wine) por runner,
  y visor de registro integrado en la GUI (con `paddock logs` y rotación
  automática del log a partir de 5 MB).
- **Informe de diagnóstico sanitizado**: `paddock report` (o botón en Sistema)
  reúne hardware, comprobaciones, catálogo, juegos, ejecuciones e historial y
  las últimas líneas de cada registro, ocultando tu carpeta personal y sin
  incluir valores de variables de entorno.
- **Protección de partidas**: copia automática antes de jugar por juego,
  limpieza de copias antiguas (`paddock saves prune`, por defecto conserva 5) y
  acceso directo de cada juego en el menú de aplicaciones con su portada.
- **Doctor más completo**: comprueba también un Proton reciente (GE-Proton
  ≥ 11-16 o Experimental), el cargador Vulkan y el espacio libre de cada disco
  de juegos.
- **Integración con Steam**: añade el juego como no-Steam (`paddock games steam`)
  escribiendo `shortcuts.vdf` de forma segura (copia `.bak`, escritura atómica y
  rechazo de archivos inválidos) con `paddock games play <id>` como lanzador.
- **Gamescope y MangoHud por juego**: interruptores en la página del juego (o
  `--gamescope` / `--mangohud` en `games config`) para envolver el lanzamiento
  en gamescope y activar el overlay de MangoHud (`MANGOHUD=1`).
- **Tema claro / oscuro / sistema** en Sistema → Apariencia, aplicado al momento
  y recordado; los héroes y portadas se adaptan igual en ambos temas.
- **Actualiza los forks**: catálogo remoto validado y búsqueda de releases
  nuevas en GitHub; si las hay, descarga el asset, calcula su SHA-256 y lo fija
  como override antes de instalar.
- Hace copias de las carpetas de datos/saves declaradas, las restaura y puede
  transferirlas a otro runner.

**No hace (todavía)**

- No emula una consola: los runners ejecutan el x86-64 del juego nativamente.
- No descarga juegos ni "repacks".
- No actualiza solo: `paddock update --upstream` busca versiones nuevas y
  actualizar es explícito; actualizar nunca toca prefijos, saves ni opciones.
- No tiene integración con Steam (roadmap).

## Instalación

### Cualquier distro con Python ≥ 3.11

```bash
git clone https://github.com/paddock-hub/paddock.git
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
- [ ] **Soporte Windows adicional** (marcado, sin empezar): la misma app también
  en Windows nativo, **sin abandonar Linux** (que sigue siendo la plataforma
  principal); ver [docs/windows.md](docs/windows.md).
- [ ] `paddock bench`: medir fps/frametime por runner y preset, exportar JSON.
- [ ] Receta de prefijo por runner (winetricks + dlls fijadas) como XSEmu.
- [ ] Firma de catálogo (minisign) además del pin por SHA-256.
- [ ] Paquete oficial en AUR y binario AppImage.

## Contribuir

Issues y PRs bienvenidos, sobre todo:

- entradas de catálogo con SHA-256 verificado,
- informes de "en mi GPU/escritorio funciona / no funciona",
- correcciones de detección de hardware en distros no-Arch.

Pruebas:

```bash
python3 -m unittest discover -s tests -v
```

## Licencia

GPL-3.0-or-later. Ver [LICENSE](LICENSE).
