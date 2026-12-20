"""Register Paddock in the desktop application menu.

Wheels installed with ``uv tool``/``pipx`` live inside their own venv, so the
``share/applications`` entry that pip installs is not visible to the session.
``paddock desktop install`` copies the launcher and icon to the user's XDG
folders instead.
"""

from __future__ import annotations

import shutil
from pathlib import Path

from .util import PaddockError, require, xdg_data_home

DESKTOP_NAME = "io.github.paddockhub.Paddock.desktop"
ICON_NAME = "io.github.paddockhub.Paddock.svg"
DATA_DIR = Path(__file__).resolve().parent / "data"


def desktop_target() -> Path:
    return xdg_data_home() / "applications" / DESKTOP_NAME


def icon_target() -> Path:
    return xdg_data_home() / "icons" / "hicolor" / "scalable" / "apps" / ICON_NAME


def _desktop_exec(args: list[str]) -> str:
    """Línea Exec= segura según la especificación Desktop Entry (rutas con espacios, %, etc.)."""
    reserved = set(' \t\n"\'\\><~|&;$*?#()`')
    parts = []
    for raw in args:
        text = str(raw).replace("%", "%%")
        if text and not any(ch in reserved for ch in text):
            parts.append(text)
            continue
        escaped = (text.replace("\\", "\\\\").replace('"', '\\"')
                   .replace("`", "\\`").replace("$", "\\$"))
        parts.append(f'"{escaped}"')
    return " ".join(parts)


def install() -> tuple[Path, Path]:
    try:
        source_desktop = DATA_DIR / DESKTOP_NAME
        source_icon = DATA_DIR / "icons" / "hicolor" / "scalable" / "apps" / ICON_NAME
        require(source_desktop.is_file(), "the packaged .desktop file is missing")
        require(source_icon.is_file(), "the packaged icon is missing")

        executable = shutil.which("paddock") or "paddock"
        lines = []
        for line in source_desktop.read_text(encoding="utf-8").splitlines():
            if line.startswith("Exec="):
                line = f"Exec={_desktop_exec([executable, 'gui'])}"
            lines.append(line)

        targets = (desktop_target(), icon_target())
        for target in targets:
            target.parent.mkdir(parents=True, exist_ok=True)
        targets[0].write_text("\n".join(lines) + "\n", encoding="utf-8")
        shutil.copy2(source_icon, targets[1])
        return targets
    except OSError as exc:
        raise PaddockError(
            f"no se pudo instalar el acceso directo: {exc}") from exc


def remove() -> list[Path]:
    removed = []
    try:
        for target in (desktop_target(), icon_target()):
            if target.exists():
                target.unlink()
                removed.append(target)
    except OSError as exc:
        raise PaddockError(
            f"no se pudo quitar el acceso directo: {exc}") from exc
    return removed


def installed() -> bool:
    return desktop_target().is_file() and icon_target().is_file()


GAME_ENTRY_PREFIX = "paddock-game-"


def game_entry_path(game_id: str) -> Path:
    return xdg_data_home() / "applications" / f"{GAME_ENTRY_PREFIX}{game_id}.desktop"


def game_shortcut_installed(game_id: str) -> bool:
    return game_entry_path(game_id).is_file()


def install_game_shortcut(game) -> Path:
    from . import covers

    require(bool(game.id), "el juego necesita un id")
    try:
        executable = shutil.which("paddock") or "paddock"
        cover = covers.cover_path(game)
        icon = str(cover) if cover is not None else "io.github.paddockhub.Paddock"
        name = " ".join(str(game.name).splitlines()).strip() or game.id
        lines = [
            "[Desktop Entry]",
            "Type=Application",
            "Version=1.0",
            f"Name={name}",
            "Comment=Lanzar con Paddock",
            f"Exec={_desktop_exec([executable, 'games', 'play', game.id])}",
            f"Icon={icon}",
            "Terminal=false",
            "Categories=Game;",
        ]
        target = game_entry_path(game.id)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text("\n".join(lines) + "\n", encoding="utf-8")
        return target
    except OSError as exc:
        raise PaddockError(
            f"no se pudo crear el acceso directo de {game.id}: {exc}") from exc


def remove_game_shortcut(game_id: str) -> bool:
    target = game_entry_path(game_id)
    try:
        if target.is_file():
            target.unlink()
            return True
    except OSError as exc:
        raise PaddockError(
            f"no se pudo quitar el acceso directo de {game_id}: {exc}") from exc
    return False
