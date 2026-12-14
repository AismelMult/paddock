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
| Versión | 0.1.0 (primera versión pública) |
| Plataforma | Linux x86-64, Python ≥ 3.11 |
| Interfaz | CLI + GUI GTK4/libadwaita |
| Runners en el catálogo | 3 (2 con soporte Linux declarado, 1 experimental) |
| Dependencias Python | ninguna (solo biblioteca estándar) |

## Qué hace y qué no

**Hace**

- Detecta distro, kernel, CPU (AVX2), GPU, VRAM, driver, sesión y Protones.
- Puntúa cada runner del catálogo según tu hardware y explica el porqué.
- Instala el asset exacto que el catálogo fija, comprobando su SHA-256.
- Extrae sin seguir enlaces simbólicos ni rutas `../` (sin zip-slip).
- Guarda un `installed.json` con el hash de **cada archivo** y lo reverifica.
- Mantiene versiones en carpetas separadas y un symlink `current` atómico.
- Lanza cada runner con su comando, entorno y directorio correctos.
- Hace copias de las carpetas de datos/saves declaradas y las restaura.

**No hace (todavía)**

- No emula una consola: los runners ejecutan el x86-64 del juego nativamente.
- No descarga juegos ni "repacks".
- No actualiza solo: `paddock update --check` te avisa; actualizar es explícito.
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
paddock list                   # catálogo completo
paddock recommend              # ranking para tu equipo
paddock info vodka             # pin, SHA-256, requisitos, estado
paddock install vodka          # descarga + verifica + extrae
paddock play vodka             # lanza (exec, sin shell intermedia)
paddock update --check         # ¿hay versión nueva en el catálogo?
paddock update                 # actualiza sin tocar prefijos ni saves
paddock verify                 # re-hash de todos los archivos instalados
paddock saves list vodka
paddock saves backup vodka --note "antes del parche"
paddock saves restore vodka
paddock doctor                 # dependencias + integridad + espacio
paddock gui                    # interfaz gráfica GTK4
paddock desktop install        # añadir Paddock al menú de aplicaciones
```

### Interfaz gráfica

```bash
paddock gui
```

Tres páginas con la misma lógica del CLI:

- **Inicio**: hardware detectado, los tres runners recomendados con su puntuación
  y botón de instalar/jugar, e instalados con acceso a su carpeta.
- **Runners**: catálogo completo, insignia de soporte, versión instalada, botón
  de jugar/instalar y menú por runner (verificar, copia de seguridad, restaurar,
  actualizar, abrir carpeta, ver registro, desinstalar).
- **Sistema**: comprobaciones de dependencias e integridad, rutas XDG, Protones
  detectados y «Acerca de».

Las operaciones largas (descargar, instalar, copiar saves, actualizar) corren en
un hilo con diálogo de progreso; la ventana no se bloquea. `paddock play` usa
`exec` y sustituye al proceso, pero la GUI usa `spawn`: el runner arranca en su
propia sesión y su salida va a `~/.cache/paddock/<id>/launch.log`.

Si el runner abre su propio launcher (VODKA, Protonida), verás esa ventana. Si
el runner necesita la ruta del juego (larp), la primera vez que pulses **Jugar**
se abre un selector de archivos; la ruta se recuerda y puedes cambiarla desde el
menú del runner o desde sus detalles.

### Pasar argumentos al runner

Todo lo que va después de `--` llega al runner tal cual:

```bash
# larp: perfil Series S y ruta del ejecutable por --game
paddock play larp-community --game /ruta/al/juego.exe -- --console series-s

# VODKA: su launcher pasa los argumentos a la CLI interna
paddock play vodka -- --help
```

`--game` guarda la ruta en `~/.config/paddock/settings.json`, así que la próxima
vez basta `paddock play larp-community`. Los runners cuyo launcher ya elige el
juego (VODKA, Protonida) no la necesitan. La GUI pide el ejecutable la primera
vez con un selector de archivos y también lo recuerda.

### Dónde vive cada cosa

| Ruta | Contenido |
|---|---|
| `~/.local/share/paddock/runners/<id>/<version>/` | runner extraído, inmutable |
| `~/.local/share/paddock/runners/<id>/current` | symlink a la versión activa |
| `~/.local/share/paddock/backups/<id>/` | copias `.tar.gz` de datos |
| `~/.cache/paddock/downloads/` | assets verificados (se pueden borrar) |
| `~/.config/paddock/runners.d/*.toml` | catálogo propio / overrides |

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
  launch.py     argv/env/cwd por runner (native o Wine/umu)
  saves.py      backup/restore de carpetas declaradas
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
- [ ] `paddock bench`: medir fps/frametime por runner y preset, exportar JSON.
- [ ] Integración con Steam: añadir el runner como "juego no Steam".
- [ ] Importar instalaciones existentes (`paddock adopt ~/Games/vodka`).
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
