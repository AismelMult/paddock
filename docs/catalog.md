# Catálogo de runners

El catálogo es un archivo TOML (`paddock/data/catalog.toml` dentro del paquete).
Se carga al arrancar, se valida entero y **rechaza** cualquier entrada que no
fije un SHA-256. Puedes añadir tus propias entradas sin tocar el paquete:

```
~/.config/paddock/runners.d/mi-runner.toml
```

Los archivos de usuario se cargan después del incluido: una entrada con el mismo
`id` **reemplaza** la del paquete. También puedes pasar catálogos efímeros:

```bash
paddock --catalog ./prueba.toml list
```

## Esquema

```toml
schema = 1

[[runner]]
id = "mi-runner"                  # obligatorio, [a-z0-9-], 2..32, único
name = "Mi Runner"                # nombre visible
summary = "Una línea."            # qué es
home = "https://github.com/x/y"   # repo o web oficial
license = "GPL-3.0-or-later"      # licencia del runner
support = "experimental"          # supported | experimental | install-only
vendors = ["nvidia"]              # nvidia | amd | intel ; [] = cualquiera
vram_min_gb = 8                   # 0 = sin mínimo declarado
priority = 0                      # desempate editorial; mayor = antes
game_arg = false                  # true si el runner necesita la ruta del juego
keywords = ["proton", "d3d12"]
data_dirs = ["~/.local/share/x", "~/.cache/x"]
requires = ["python3", "umu-run"] # comandos que deben existir en PATH
notes = """\
Texto libre multilínea que se muestra en `info` y `recommend`.
"""

# --- Release obligatorio ---------------------------------------------------
[runner.release]
provider = "github"               # github | url
repo = "usuario/repo"             # obligatorio si provider = github
tag = "v1.2.3"                    # exacto; si se omite usa "latest" (no recomendado)
asset = "x-linux.tar.gz"          # nombre exacto del asset
sha256 = "…64 hex…"               # obligatorio
strip_components = 1              # 0..4, quita carpetas iniciales al extraer
executable = "run.sh"             # informativo (qué binario es el lanzador)

# --- Lanzamiento opcional --------------------------------------------------
[runner.launch]
backend = "native"                # native | windows
argv = ["./run.sh"]               # obligatorio, no puede estar vacío

[runner.launch.env]
SOME_VAR = "valor"                # opcional
```

### `provider`

| Valor | Uso |
|---|---|
| `github` | Construye la URL del release (`releases/download/<tag>/<asset>`) y, si la API responde, usa el `browser_download_url` real del asset. |
| `url` | Usa `[runner.release].url` tal cual. Para mirrors o pruebas locales (`file:///…`). |

### `strip_components`

Los zips de algunos proyectos traen una carpeta raíz (`Larp/…`). Con
`strip_components = 1` se instala el contenido de esa carpeta, no la carpeta.
Paddock no adivina: si te equivocas, `paddock info` y el `argv` lo delatan.

### `game_arg`

`game_arg = true` cuando el script del runner necesita la ruta del ejecutable
del juego como argumento (larp). La biblioteca de Paddock se la pasa
automáticamente al pulsar Jugar; en el CLI `paddock play <runner> --game …`
sigue funcionando y recuerda la ruta. Si el runner ya tiene su propio launcher
que elige el juego (VODKA, Protonida), déjalo en `false`.

### `console_arg` y `consoles`

Para runners que aceptan un perfil de consola por línea de comandos. Deben
declararse juntos:

```toml
console_arg = "--console"
consoles = ["series-s", "series-x"]
```

La biblioteca guarda la consola elegida por juego (o «Automático» para no pasar
nada) y Paddock compone `--console series-s` antes de los argumentos extra.

### `setup_arg`

Argumento que ejecuta la preparación inicial del runner (por ejemplo `--setup`
en larp). Con `setup_arg = "--setup"`, Paddock añade `--setup` al final de los
argumentos del juego cuando lanzas «Preparar primera vez» desde la GUI o
`paddock setup <id> [--game <id>]` desde el CLI, y recuerda la fecha y versión
preparadas para avisar en el hub si falta. Si se omite, el runner no expone
paso de preparación.

### `backend`

| Valor | Qué hace Paddock |
|---|---|
| `native` | Resuelve `argv[0]` dentro de la instalación (o en `PATH`) y hace `execvpe` en el directorio del runner. |
| `windows` | Envuelve un `.exe` con `umu-run` (o `wine` si no hay umu), con `GAMEID` y `WINEPREFIX` propios bajo `~/.local/share/paddock/prefixes/<id>`. |

### Marcadores disponibles

En `argv` y en `env`:

| Marcador | Valor |
|---|---|
| `{dir}` | carpeta de la versión instalada |
| `{home}` | `$HOME` |
| `{data}` | `~/.local/share/paddock/data/<id>` (o `$XDG_DATA_HOME`) |
| `{cache}` | `~/.cache/paddock/<id>` (o `$XDG_CACHE_HOME`) |

Los argumentos que el usuario pasa tras `--` se añaden **al final** del `argv`
del catálogo.

### `data_dirs`

Rutas que `paddock saves` copia y restaura. Aceptan `~`, variables de entorno y
`{data}`. Restaurar solo escribe dentro de estas carpetas: una copia corrupta o
manipulada no puede escribir fuera de ellas.

## Validación

El cargador comprueba:

- `schema == 1`
- `id` con formato válido y único (tras aplicar overrides)
- `sha256` con 64 caracteres hexadecimales
- `repo` presente si `provider = "github"`, `url` si `provider = "url"`
- `support` dentro del conjunto permitido
- `vendors` dentro de `nvidia|amd|intel`
- `strip_components` entre 0 y 4
- `argv` no vacío y solo cadenas
- `console_arg` y `consoles` juntos (ambos o ninguno)
- `game_arg` booleano

Cualquier fallo aborta con el archivo y el `id` en el mensaje. Para comprobar tu
entrada antes de un PR:

```bash
paddock --catalog ./mi-runner.toml info mi-runner
paddock --catalog ./mi-runner.toml install mi-runner
paddock --catalog ./mi-runner.toml verify mi-runner
```

## Ejemplo mínimo

```toml
schema = 1

[[runner]]
id = "ejemplo"
name = "Ejemplo"
summary = "Runner de prueba."
home = "https://example.org"
license = "MIT"
support = "install-only"
data_dirs = ["~/.local/share/ejemplo"]

[runner.release]
provider = "url"
url = "file:///tmp/ejemplo.tar.gz"
asset = "ejemplo.tar.gz"
sha256 = "0000000000000000000000000000000000000000000000000000000000000000"
strip_components = 0
```
