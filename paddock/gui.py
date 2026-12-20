"""Graphical hub entry point.

The GTK front-end is optional: importing it only happens when you ask for it,
so the CLI keeps working on a headless machine or without PyGObject.

When Paddock lives inside an isolated venv (``uv tool``, ``pipx``) the venv does
not see the distribution's PyGObject. In that case we re-exec the same module
with the system Python, which does. The package itself is pure Python, so this
is safe; it is the reason the GUI has no Python dependencies of its own.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

SYSTEM_PYTHON = Path("/usr/bin/python3")
REEXEC_FLAG = "PADDOCK_GUI_REEXEC"


def run(catalog_paths: list[Path] | None = None) -> int:
    try:
        from .gui_gtk import launch_gui
    except (ImportError, ValueError) as exc:
        if _reexec_with_system_python(catalog_paths):
            return 0  # not reached: exec replaces the process
        raise _missing_gui_error(exc) from exc
    return launch_gui(catalog_paths)


def _reexec_with_system_python(catalog_paths: list[Path] | None) -> bool:
    if os.environ.get(REEXEC_FLAG) == "1":
        return False
    if not SYSTEM_PYTHON.is_file():
        return False
    if sys.prefix == sys.base_prefix:
        return False  # already the system interpreter; GTK is really missing

    package_parent = Path(__file__).resolve().parent.parent
    env = dict(os.environ)
    existing = env.get("PYTHONPATH")
    env["PYTHONPATH"] = str(package_parent) + (f":{existing}" if existing else "")
    env[REEXEC_FLAG] = "1"

    argv = [str(SYSTEM_PYTHON), "-m", "paddock"]
    for path in catalog_paths or []:
        argv += ["--catalog", str(path)]
    argv.append("gui")
    os.execvpe(str(SYSTEM_PYTHON), argv, env)
    return False  # pragma: no cover - exec only returns on failure


def _missing_gui_error(exc: Exception) -> Exception:
    from .util import PaddockError

    return PaddockError(
        "la interfaz gráfica necesita PyGObject, GTK4 y libadwaita.\n"
        "  Arch/CachyOS: sudo pacman -S python-gobject gtk4 libadwaita\n"
        "  Debian/Ubuntu: sudo apt install python3-gi gir1.2-gtk-4.0 gir1.2-adw-1\n"
        f"  detalle: {exc}"
    )
