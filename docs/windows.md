# Soporte para Windows (planificado)

Estado: **marcado en el roadmap, sin implementar.** Paddock 0.2.0 es solo para
Linux x86-64. Esta nota deja el plan para que la misma aplicación (CLI y GUI)
funcione también en Windows, donde los runners son programas nativos y no hace
falta Wine/umu-run.

## Qué habría que cambiar

- **Rutas y configuración.** Sustituir los helpers XDG (`util.py`) por
  equivalentes de Windows: datos en `%LOCALAPPDATA%\paddock`, caché en
  `%LOCALAPPDATA%\paddock\cache`, configuración en `%APPDATA%\paddock`.
- **Catálogo por plataforma.** El catálogo actual fija assets Linux. Haría falta
  un bloque `release_windows` (asset + SHA-256 + tag del paquete Windows de cada
  runner: `vodka-win64.zip`, zips `-windows-FULL.zip`, etc.) y que `install.py`
  eligiera el asset según la plataforma. Igual que el bloque `linux` de XSEmu.
- **Lanzamiento.** En Windows `launch.py` ejecutaría directamente el `.exe`/`.bat`
  del runner (sin `windows` backend con umu-run/wine, sin `WINEPREFIX` ni
  `GAMEID`). `game_arg`, `console_arg` y `setup_arg` se mantienen.
- **Seguimiento de procesos.** `runtime.py` lee `/proc`; en Windows usaría la API
  de procesos de Win32 (Toolhelp32 vía `ctypes` o `psutil`) y `taskkill /T` (o
  Job Objects) para detener el árbol completo. Seguiría etiquetando cada
  ejecución con `PADDOCK_TREE`.
- **GUI.** GTK4/libadwaita en Windows solo es cómodo vía MSYS2; alternativas:
  empaquetar GTK4 con PyGObject en MSYS2 o añadir un front-end nativo (por
  ejemplo WinUI/tkinter). El núcleo (`paddock` sin PyGObject) ya es Python
  estándar y sería reutilizable tal cual.
- **Integración con el escritorio.** El `.desktop` y el icono hicolor se
  sustituyen por un acceso directo en el menú Inicio (`paddock desktop install`).
- **Pruebas y CI.** Añadir `windows-latest` a GitHub Actions y marcar/saltar los
  tests POSIX (script shell de `spawn`/`stop`, permisos `chmod`).
- **Empaquetado.** `uv tool install .` o `pipx` funcionan ya en Windows; para
  instalador, PyInstaller/Inno Setup o un wheel con entry point.

## Lo que ya serviría sin cambios

- Catálogo TOML y validación estricta por SHA-256.
- Biblioteca de juegos (`games.py`), portadas (`covers.py`), backups y
  transferencia (`saves.py`), ajustes, actualizaciones y pins (`upstream.py`).
- Toda la lógica de `install.py` (descarga verificada y extracción sin zip-slip)
  salvo la elección del asset por plataforma.
