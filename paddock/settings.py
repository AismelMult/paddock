"""Small user settings store: remembered game paths per runner."""

from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path

from .util import PaddockError, config_root


def _path() -> Path:
    return config_root() / "settings.json"


def _load() -> dict:
    path = _path()
    if not path.is_file():
        return {}
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    return document if isinstance(document, dict) else {}


def _save(document: dict) -> None:
    path = _path()
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = tempfile.NamedTemporaryFile(
        "w", encoding="utf-8", dir=path.parent, prefix=".settings-", delete=False)
    try:
        with handle:
            json.dump(document, handle, indent=2, sort_keys=True)
            handle.write("\n")
        os.replace(handle.name, path)
    except OSError as exc:
        Path(handle.name).unlink(missing_ok=True)
        raise PaddockError(f"cannot write {path}: {exc}") from exc


def game_path(runner_id: str) -> str | None:
    value = _load().get("games", {}).get(runner_id)
    return value if isinstance(value, str) and value else None


def set_game_path(runner_id: str, path: str | Path) -> None:
    document = _load()
    games = document.setdefault("games", {})
    if not isinstance(games, dict):
        games = document["games"] = {}
    games[runner_id] = str(path)
    _save(document)
