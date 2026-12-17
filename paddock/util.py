"""Paths, hashing and small helpers shared by the whole tool."""

from __future__ import annotations

import hashlib
import os
import sys
from pathlib import Path

from . import __version__

APP = "paddock"
USER_AGENT = f"paddock-hub/{__version__} (+https://github.com/paddock-hub/paddock)"


class PaddockError(Exception):
    """A user-facing error: printed without a traceback."""


def _xdg(var: str, default: str) -> Path:
    value = os.environ.get(var)
    return Path(value).expanduser() if value else Path.home() / default


def xdg_data_home() -> Path:
    return _xdg("XDG_DATA_HOME", ".local/share")


def xdg_cache_home() -> Path:
    return _xdg("XDG_CACHE_HOME", ".cache")


def xdg_config_home() -> Path:
    return _xdg("XDG_CONFIG_HOME", ".config")


def data_root() -> Path:
    return xdg_data_home() / APP


def cache_root() -> Path:
    return xdg_cache_home() / APP


def config_root() -> Path:
    return xdg_config_home() / APP


def runners_dir() -> Path:
    return data_root() / "runners"


def backups_dir() -> Path:
    return data_root() / "backups"


def sha256_file(path: Path, chunk: int = 1 << 20) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        while block := handle.read(chunk):
            digest.update(block)
    return digest.hexdigest()


def human_size(num: float) -> str:
    for unit in ("B", "KiB", "MiB", "GiB", "TiB"):
        if abs(num) < 1024.0 or unit == "TiB":
            return f"{num:.0f} {unit}" if unit == "B" else f"{num:.1f} {unit}"
        num /= 1024.0
    raise AssertionError("unreachable")


def log(message: str) -> None:
    print(message, flush=True)


def warn(message: str) -> None:
    print(f"warning: {message}", file=sys.stderr, flush=True)


def confirm(question: str, assume_yes: bool = False) -> bool:
    if assume_yes or os.environ.get("PADDOCK_YES") == "1":
        return True
    if not sys.stdin.isatty():
        return False
    answer = input(f"{question} [y/N] ").strip().lower()
    return answer in {"y", "yes", "s", "si", "sí"}


def require(condition: bool, message: str) -> None:
    if not condition:
        raise PaddockError(message)


def is_relative_to(path: Path, parent: Path) -> bool:
    try:
        path.resolve().relative_to(parent.resolve())
    except ValueError:
        return False
    return True
