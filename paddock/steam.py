"""Add Paddock games to the Steam library as non-Steam shortcuts.

Steam stores them in ``<steam>/userdata/<id>/config/shortcuts.vdf`` using
Valve's binary KeyValues format. This module parses and rewrites that file
losslessly (unknown type tags are refused instead of risking corruption),
keeps a ``.bak`` copy and writes atomically. Close Steam before editing:
Steam rewrites ``shortcuts.vdf`` when it exits.
"""

from __future__ import annotations

import os
import shutil
import struct
import tempfile
import zlib
from pathlib import Path

from . import covers
from .games import Game
from .util import PaddockError, require

_TYPE_MAP = 0x00
_TYPE_STRING = 0x01
_TYPE_INT32 = 0x02
_TYPE_END = 0x08


class SteamError(PaddockError):
    pass


def _read_cstr(data: bytes, pos: int) -> tuple[str, int]:
    end = data.find(b"\x00", pos)
    if end < 0:
        raise SteamError("datos de shortcuts.vdf truncados (cadena sin terminador)")
    raw = data[pos:end]
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise SteamError("shortcuts.vdf contiene texto UTF-8 inválido") from exc
    return text, end + 1


def _parse_map(data: bytes, pos: int) -> tuple[dict, int]:
    result: dict = {}
    while True:
        if pos >= len(data):
            raise SteamError("datos de shortcuts.vdf truncados (mapa sin cerrar)")
        kind = data[pos]
        pos += 1
        if kind == _TYPE_END:
            return result, pos
        key, pos = _read_cstr(data, pos)
        if kind == _TYPE_MAP:
            child, pos = _parse_map(data, pos)
            result[key] = child
        elif kind == _TYPE_STRING:
            value, pos = _read_cstr(data, pos)
            result[key] = value
        elif kind == _TYPE_INT32:
            if pos + 4 > len(data):
                raise SteamError("datos de shortcuts.vdf truncados (entero incompleto)")
            result[key] = struct.unpack_from("<i", data, pos)[0]
            pos += 4
        else:
            raise SteamError(
                f"shortcuts.vdf usa un tipo binario no soportado (0x{kind:02x})")


def parse_shortcuts(data: bytes) -> dict:
    """Parse the whole file into {index: entry} or {} if empty."""
    if not data:
        return {}
    if data[:1] != b"\x00":
        raise SteamError("shortcuts.vdf no empieza con el mapa raíz esperado")
    key, pos = _read_cstr(data, 1)
    if key != "shortcuts":
        raise SteamError("shortcuts.vdf no contiene el mapa 'shortcuts'")
    shortcuts, pos = _parse_map(data, pos)
    # Real files finish with an extra end marker for the root map.
    while pos < len(data) and data[pos] == _TYPE_END:
        pos += 1
    if pos != len(data):
        raise SteamError("datos inesperados al final de shortcuts.vdf")
    return shortcuts


def _write_cstr(text: str) -> bytes:
    if "\x00" in text:
        raise SteamError("una cadena de shortcuts.vdf contiene un byte nulo")
    return text.encode("utf-8") + b"\x00"


def _write_map(mapping: dict) -> bytes:
    out = bytearray()
    for key, value in mapping.items():
        if isinstance(value, dict):
            out.append(_TYPE_MAP)
            out += _write_cstr(str(key))
            out += _write_map(value)
            out.append(_TYPE_END)
        elif isinstance(value, bool):
            out.append(_TYPE_INT32)
            out += _write_cstr(str(key))
            out += struct.pack("<i", 1 if value else 0)
        elif isinstance(value, int):
            out.append(_TYPE_INT32)
            out += _write_cstr(str(key))
            out += struct.pack("<i", value)
        elif isinstance(value, str):
            out.append(_TYPE_STRING)
            out += _write_cstr(str(key))
            out += _write_cstr(value)
        else:
            raise SteamError(f"tipo no soportado en shortcuts.vdf: {type(value).__name__}")
    return bytes(out)


def serialize_shortcuts(shortcuts: dict) -> bytes:
    data = b"\x00" + _write_cstr("shortcuts") + _write_map(shortcuts) + b"\x08\x08"
    return data


def shortcut_appid(exe: str, name: str) -> int:
    key = f'"{exe}"{name}'.encode("utf-8")
    unsigned = (zlib.crc32(key) & 0xFFFFFFFF) | 0x80000000
    return unsigned - 0x100000000 if unsigned >= 0x80000000 else unsigned


def steam_roots() -> list[Path]:
    candidates = [
        Path.home() / ".local" / "share" / "Steam",
        Path.home() / ".steam" / "steam",
        Path.home() / ".steam" / "root",
        Path.home() / ".var" / "app" / "com.valvesoftware.Steam" / ".local" / "share" / "Steam",
    ]
    roots: list[Path] = []
    seen: set[Path] = set()
    for candidate in candidates:
        try:
            resolved = candidate.resolve()
        except OSError:
            continue
        if candidate.is_dir() and resolved not in seen:
            seen.add(resolved)
            roots.append(candidate)
    return roots


def default_root() -> Path | None:
    roots = steam_roots()
    return roots[0] if roots else None


def userdata_dirs(root: Path | None = None) -> list[Path]:
    root = Path(root) if root is not None else default_root()
    if root is None:
        return []
    base = root / "userdata"
    if not base.is_dir():
        return []
    return sorted(p for p in base.iterdir() if p.is_dir() and p.name.isdigit())


def shortcuts_path(userdata: Path) -> Path:
    return Path(userdata) / "config" / "shortcuts.vdf"


def steam_running() -> bool:
    proc = Path("/proc")
    try:
        entries = list(proc.iterdir())
    except OSError:
        return False
    for entry in entries:
        if not entry.name.isdigit():
            continue
        try:
            comm = (entry / "comm").read_text(encoding="utf-8", errors="replace").strip()
        except OSError:
            continue
        if comm == "steam":
            return True
    return False


def _paddock_executable() -> str:
    found = shutil.which("paddock")
    if not found:
        raise SteamError("no se encontró el comando 'paddock' en PATH")
    return str(Path(found).resolve())


def _entry_for(game: Game, executable: str) -> dict:
    cover = covers.cover_path(game)
    icon = str(cover.resolve()) if cover is not None else ""
    appid = shortcut_appid(executable, game.name)
    return {
        "appid": appid,
        "AppName": game.name,
        "Exe": f'"{executable}"',
        "StartDir": f'"{Path(game.path).resolve()}"',
        "icon": icon,
        "ShortcutPath": "",
        "LaunchOptions": f"games play {game.id}",
        "IsHidden": 0,
        "AllowDesktopConfig": 1,
        "AllowOverlay": 1,
        "OpenVR": 0,
        "Devkit": 0,
        "DevkitGameID": "",
        "DevkitOverrideAppID": 0,
        "LastPlayTime": 0,
        "FlatpakAppID": "",
        "tags": {},
    }


def _load_file(path: Path) -> dict:
    if not path.is_file() or path.stat().st_size == 0:
        return {}
    try:
        data = path.read_bytes()
    except OSError as exc:
        raise SteamError(f"no se pudo leer {path}: {exc}") from exc
    return parse_shortcuts(data)


def _write_file(path: Path, shortcuts: dict) -> None:
    data = serialize_shortcuts(shortcuts)
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.is_file():
        backup = path.with_name(path.name + ".bak")
        try:
            shutil.copy2(path, backup)
        except OSError as exc:
            raise SteamError(f"no se pudo crear la copia {backup}: {exc}") from exc
    handle = tempfile.NamedTemporaryFile(
        "wb", dir=path.parent, prefix=".shortcuts-", delete=False)
    try:
        with handle:
            handle.write(data)
        os.replace(handle.name, path)
    except OSError as exc:
        Path(handle.name).unlink(missing_ok=True)
        raise SteamError(f"no se pudo escribir {path}: {exc}") from exc


def _first_userdata(root: Path | None) -> Path:
    dirs = userdata_dirs(root)
    require(bool(dirs),
            "no se encontró ninguna cuenta de Steam (userdata/<id>)"
            + (f" en {root}" if root is not None else ""))
    return dirs[0]


def has_shortcut(game_id: str, root: Path | None = None) -> bool:
    for userdata in userdata_dirs(root):
        try:
            shortcuts = _load_file(shortcuts_path(userdata))
        except SteamError:
            continue
        marker = f"games play {game_id}"
        for entry in shortcuts.values():
            if isinstance(entry, dict) and entry.get("LaunchOptions") == marker:
                return True
    return False


def add_game(game: Game, root: Path | None = None, force: bool = False) -> tuple[Path, str, int]:
    if root is None and steam_running() and not force:
        raise SteamError("Steam está abierto: ciérralo antes de modificar sus atajos "
                         "(o usa --force)")
    users = userdata_dirs(root)
    require(bool(users),
            "no se encontró ninguna cuenta de Steam (userdata/<id>)"
            + (f" en {root}" if root is not None else ""))
    executable = _paddock_executable()
    entry = _entry_for(game, executable)
    marker = entry["LaunchOptions"]
    first_path: Path | None = None
    first_action = "añadido"
    # Con varias cuentas de Steam el atajo se añade a todas (has_shortcut y
    # remove_game también recorren todas las cuentas).
    for userdata in users:
        path = shortcuts_path(userdata)
        shortcuts = _load_file(path)
        action = ""
        for key, existing in shortcuts.items():
            if isinstance(existing, dict) and existing.get("LaunchOptions") == marker:
                shortcuts[key] = entry
                _write_file(path, shortcuts)
                action = "actualizado"
                break
        if not action:
            index = 0
            numeric = [int(k) for k in shortcuts if str(k).isdigit()]
            if numeric:
                index = max(numeric) + 1
            while str(index) in shortcuts:
                index += 1
            shortcuts[str(index)] = entry
            _write_file(path, shortcuts)
            action = "añadido"
        if first_path is None:
            first_path = path
            first_action = action
    assert first_path is not None
    return first_path, first_action, int(entry["appid"])


def remove_game(game: Game, root: Path | None = None, force: bool = False) -> tuple[Path, bool]:
    if root is None and steam_running() and not force:
        raise SteamError("Steam está abierto: ciérralo antes de modificar sus atajos "
                         "(o usa --force)")
    users = userdata_dirs(root)
    require(bool(users),
            "no se encontró ninguna cuenta de Steam (userdata/<id>)"
            + (f" en {root}" if root is not None else ""))
    marker = f"games play {game.id}"
    first_path: Path | None = None
    removed_any = False
    for userdata in users:
        path = shortcuts_path(userdata)
        shortcuts = _load_file(path)
        kept = [entry for entry in shortcuts.values()
                if not (isinstance(entry, dict) and entry.get("LaunchOptions") == marker)]
        if len(kept) == len(shortcuts):
            if first_path is None:
                first_path = path
            continue
        renumbered = {str(i): entry for i, entry in enumerate(kept)}
        _write_file(path, renumbered)
        removed_any = True
        if first_path is None:
            first_path = path
    assert first_path is not None
    return first_path, removed_any
