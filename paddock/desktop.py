"""Register Paddock in the desktop application menu.

Wheels installed with ``uv tool``/``pipx`` live inside their own venv, so the
``share/applications`` entry that pip installs is not visible to the session.
``paddock desktop install`` copies the launcher and icon to the user's XDG
folders instead.
"""

from __future__ import annotations

import shutil
from pathlib import Path

from .util import require, xdg_data_home

DESKTOP_NAME = "io.github.paddockhub.Paddock.desktop"
ICON_NAME = "io.github.paddockhub.Paddock.svg"
DATA_DIR = Path(__file__).resolve().parent / "data"


def desktop_target() -> Path:
    return xdg_data_home() / "applications" / DESKTOP_NAME


def icon_target() -> Path:
    return xdg_data_home() / "icons" / "hicolor" / "scalable" / "apps" / ICON_NAME


def install() -> tuple[Path, Path]:
    source_desktop = DATA_DIR / DESKTOP_NAME
    source_icon = DATA_DIR / "icons" / "hicolor" / "scalable" / "apps" / ICON_NAME
    require(source_desktop.is_file(), "the packaged .desktop file is missing")
    require(source_icon.is_file(), "the packaged icon is missing")

    executable = shutil.which("paddock") or "paddock"
    lines = []
    for line in source_desktop.read_text(encoding="utf-8").splitlines():
        if line.startswith("Exec="):
            line = f"Exec={executable} gui"
        lines.append(line)

    targets = (desktop_target(), icon_target())
    for target in targets:
        target.parent.mkdir(parents=True, exist_ok=True)
    targets[0].write_text("\n".join(lines) + "\n", encoding="utf-8")
    shutil.copy2(source_icon, targets[1])
    return targets


def remove() -> list[Path]:
    removed = []
    for target in (desktop_target(), icon_target()):
        if target.exists():
            target.unlink()
            removed.append(target)
    return removed


def installed() -> bool:
    return desktop_target().is_file() and icon_target().is_file()
