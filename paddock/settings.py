"""Small user settings store: remembered paths, acceptance, runner options."""

from __future__ import annotations

import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from .util import PaddockError, config_root, require

TOOLS = ("", "umu-run", "wine")
THEMES = ("system", "light", "dark")


def _path() -> Path:
    return config_root() / "settings.json"


def _quarantine(path: Path) -> None:
    """Aparta un archivo corrupto para no perderlo al sobrescribir después."""
    try:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        path.replace(path.with_name(f"{path.name}.corrupt-{stamp}"))
    except OSError:
        pass


def _load() -> dict:
    path = _path()
    if not path.is_file():
        return {}
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError:
        return {}
    try:
        document = json.loads(raw)
    except (json.JSONDecodeError, ValueError):
        _quarantine(path)
        return {}
    if not isinstance(document, dict):
        _quarantine(path)
        return {}
    return document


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


def _section(name: str) -> dict:
    document = _load()
    value = document.get(name)
    return value if isinstance(value, dict) else {}


# ---- remembered game path per runner (legacy play flow) --------------------

def game_path(runner_id: str) -> str | None:
    value = _section("games").get(runner_id)
    return value if isinstance(value, str) and value else None


def set_game_path(runner_id: str, path: str | Path) -> None:
    document = _load()
    games = document.setdefault("games", {})
    if not isinstance(games, dict):
        games = document["games"] = {}
    games[runner_id] = str(path)
    _save(document)


# ---- license acceptance ----------------------------------------------------

def accepted_license(runner_id: str) -> str | None:
    value = _section("licenses").get(runner_id)
    return value if isinstance(value, str) else None


def license_accepted(runner_id: str, license_text: str) -> bool:
    return accepted_license(runner_id) == license_text


def accept_license(runner_id: str, license_text: str) -> None:
    document = _load()
    licenses = document.setdefault("licenses", {})
    if not isinstance(licenses, dict):
        licenses = document["licenses"] = {}
    licenses[runner_id] = license_text
    _save(document)


# ---- per-runner options (extra args, env, Wine tool) -----------------------

def runner_options(runner_id: str) -> dict:
    value = _section("runner_options").get(runner_id)
    options = value if isinstance(value, dict) else {}
    args = options.get("args")
    env = options.get("env")
    tool = options.get("tool")
    return {
        "args": [str(a) for a in args] if isinstance(args, list) else [],
        "env": {str(k): str(v) for k, v in env.items()} if isinstance(env, dict) else {},
        "tool": tool if tool in TOOLS else "",
    }


def set_runner_options(runner_id: str, *, args: list[str] | None = None,
                       env: dict[str, str] | None = None,
                       tool: str | None = None) -> dict:
    document = _load()
    section = document.setdefault("runner_options", {})
    if not isinstance(section, dict):
        section = document["runner_options"] = {}
    current = runner_options(runner_id)
    if args is not None:
        current["args"] = [str(a) for a in args]
    if env is not None:
        current["env"] = {str(k): str(v) for k, v in env.items()}
    if tool is not None:
        if tool not in TOOLS:
            raise PaddockError(f"herramienta desconocida: {tool!r} (usa 'umu-run', 'wine' o vacío)")
        current["tool"] = tool
    section[runner_id] = current
    _save(document)
    return current


# ---- setup / preparation tracking -----------------------------------------

def prepared(runner_id: str) -> dict | None:
    value = _section("prepared").get(runner_id)
    if not isinstance(value, dict):
        return None
    return {"version": str(value.get("version", "")), "at": str(value.get("at", ""))}


def mark_prepared(runner_id: str, version: str) -> dict:
    document = _load()
    section = document.setdefault("prepared", {})
    if not isinstance(section, dict):
        section = document["prepared"] = {}
    entry = {"version": version,
             "at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
    section[runner_id] = entry
    _save(document)
    return entry


# ---- appearance ------------------------------------------------------------

def theme() -> str:
    value = _section("ui").get("theme")
    return value if value in THEMES else "system"


def set_theme(value: str) -> str:
    require(value in THEMES, f"tema desconocido: {value!r} (usa system, light o dark)")
    document = _load()
    section = document.setdefault("ui", {})
    if not isinstance(section, dict):
        section = document["ui"] = {}
    section["theme"] = value
    _save(document)
    return value


def catalog_url() -> str:
    value = _section("catalog").get("url")
    return value if isinstance(value, str) and value else DEFAULT_CATALOG_URL


def set_catalog_url(url: str) -> None:
    document = _load()
    section = document.setdefault("catalog", {})
    if not isinstance(section, dict):
        section = document["catalog"] = {}
    section["url"] = url
    _save(document)


DEFAULT_CATALOG_URL = (
    "https://raw.githubusercontent.com/paddock-hub/paddock/main/paddock/data/catalog.toml"
)
