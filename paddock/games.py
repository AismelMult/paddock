"""Game library: registered game folders, chosen runner, options and covers."""

from __future__ import annotations

import json
import os
import re
import tempfile
import unicodedata
from dataclasses import dataclass, field, replace
from datetime import datetime, timezone
from pathlib import Path

from .util import PaddockError, config_root, require

_SKIP_DIRS = {
    "SteamLibrary", "steamapps", "compatdata", "shadercache", "prefix", "prefixes",
    "drive_c", "windows", "Program Files", "Program Files (x86)", "_Redist",
    "Redist", "MD5", "_scan", "node_modules", ".git", "wine", "backups",
    "lost+found", "dosdevices", "pfx",
}
_LAUNCHER_HINTS = ("launcher", "redist", "setup", "unins", "vcredist", "dxsetup", "crash")


ENV_KEY_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


@dataclass(frozen=True)
class Game:
    id: str
    name: str
    path: Path
    exe: Path | None = None
    runner: str | None = None
    console: str | None = None
    args: tuple[str, ...] = ()
    env: dict[str, str] = field(default_factory=dict)
    backup: bool = False
    gamescope: bool = False
    mangohud: bool = False
    cover: str | None = None
    added_at: str = ""
    last_played: str | None = None
    runs: int = 0

    def to_dict(self) -> dict:
        return {
            "id": self.id, "name": self.name, "path": str(self.path),
            "exe": str(self.exe) if self.exe else None,
            "runner": self.runner, "console": self.console,
            "args": list(self.args), "env": dict(self.env),
            "backup": self.backup, "gamescope": self.gamescope,
            "mangohud": self.mangohud, "cover": self.cover,
            "added_at": self.added_at, "last_played": self.last_played,
            "runs": self.runs,
        }

    @classmethod
    def from_dict(cls, doc: dict) -> "Game":
        exe = doc.get("exe")
        cover = doc.get("cover")
        env_doc = doc.get("env")
        env = ({str(k): str(v) for k, v in env_doc.items()}
               if isinstance(env_doc, dict) else {})
        return cls(
            id=str(doc["id"]), name=str(doc.get("name") or doc["id"]),
            path=Path(str(doc["path"])),
            exe=Path(str(exe)) if exe else None,
            runner=doc.get("runner") or None,
            console=doc.get("console") or None,
            args=tuple(str(a) for a in doc.get("args", [])),
            env=env,
            backup=bool(doc.get("backup", False)),
            gamescope=bool(doc.get("gamescope", False)),
            mangohud=bool(doc.get("mangohud", False)),
            cover=str(cover) if cover else None,
            added_at=str(doc.get("added_at", "")),
            last_played=doc.get("last_played") or None,
            runs=int(doc.get("runs", 0) or 0),
        )


def validate_env(env: dict[str, str]) -> dict[str, str]:
    result: dict[str, str] = {}
    for key, value in env.items():
        key = str(key).strip()
        require(bool(ENV_KEY_RE.match(key)),
                f"nombre de variable de entorno inválido: {key!r}")
        result[key] = str(value)
    return result


@dataclass(frozen=True)
class GameCandidate:
    name: str
    path: Path
    exe: Path


def _library_path() -> Path:
    return config_root() / "games.json"


def covers_dir() -> Path:
    return config_root() / "covers"


def _load() -> list[Game]:
    path = _library_path()
    if not path.is_file():
        return []
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError:
        return []
    try:
        document = json.loads(raw)
    except (json.JSONDecodeError, ValueError):
        # Biblioteca corrupta: se aparta para no pisarla en el siguiente guardado.
        try:
            stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
            path.replace(path.with_name(f"{path.name}.corrupt-{stamp}"))
        except OSError:
            pass
        return []
    entries = document.get("games", []) if isinstance(document, dict) else []
    if not isinstance(entries, list):
        return []
    games = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        try:
            games.append(Game.from_dict(entry))
        except (KeyError, TypeError, ValueError):
            continue
    return games


def _save(games: list[Game]) -> None:
    path = _library_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = tempfile.NamedTemporaryFile(
        "w", encoding="utf-8", dir=path.parent, prefix=".games-", delete=False)
    try:
        with handle:
            json.dump({"version": 1, "games": [g.to_dict() for g in games]},
                      handle, indent=2, sort_keys=True, ensure_ascii=False)
            handle.write("\n")
        os.replace(handle.name, path)
    except OSError as exc:
        Path(handle.name).unlink(missing_ok=True)
        raise PaddockError(f"cannot write {path}: {exc}") from exc


def list_games() -> list[Game]:
    return sorted(_load(), key=lambda g: (g.name.lower(), g.id))


def get_game(game_id: str) -> Game:
    for game in _load():
        if game.id == game_id:
            return game
    raise PaddockError(f"juego desconocido: {game_id} (paddock games list)")


def _slug(text: str) -> str:
    normalized = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "-", normalized.lower()).strip("-")
    return slug[:40] or "game"


def _unique_id(games: list[Game], base: str) -> str:
    existing = {g.id for g in games}
    candidate = base
    counter = 2
    while candidate in existing:
        candidate = f"{base}-{counter}"
        counter += 1
    return candidate


def pretty_name(text: str) -> str:
    name = Path(text).stem if text.lower().endswith(".exe") else text
    name = re.split(r"\s*--\s*|\[|\(", name, maxsplit=1)[0]
    name = name.replace("_", " ").strip(" -.")
    name = re.sub(r"\s+", " ", name)
    return name or "Juego"


def find_executable(folder: Path) -> Path | None:
    """Pick the most likely game executable inside a game folder."""
    folder = Path(folder)
    if folder.is_file():
        return folder.resolve()

    def _exes(directory: Path) -> list[Path]:
        # Sin glob("*.exe"): en Linux es sensible a mayúsculas y *.EXE se perdía.
        try:
            return sorted(p for p in directory.iterdir()
                          if p.is_file() and p.suffix.lower() == ".exe")
        except OSError:
            return []

    pools: list[list[Path]] = []
    game_dir = folder / "game"
    if game_dir.is_dir():
        pools.append(_exes(game_dir))
    pools.append(_exes(folder))

    def score(path: Path) -> tuple:
        name = path.stem.lower()
        launcher = any(hint in name for hint in _LAUNCHER_HINTS)
        master = "master" in name or "game" in name
        try:
            size = path.stat().st_size
        except OSError:
            size = 0
        return (not launcher, master, size)

    for pool in pools:
        if pool:
            return max(pool, key=score).resolve()
    return None


def add_game(path: str | Path, *, exe: str | Path | None = None,
             name: str | None = None, runner: str | None = None,
             console: str | None = None) -> Game:
    raw = Path(path).expanduser()
    require(raw.exists(), f"no existe: {raw}")
    if raw.is_file():
        exe_path = raw.resolve()
        folder = exe_path.parent
        if folder.name.lower() == "game" and folder.parent != folder:
            folder = folder.parent
    else:
        folder = raw.resolve()
        if exe is not None:
            candidate = Path(exe).expanduser()
            exe_path = (candidate if candidate.is_absolute() else folder / candidate).resolve()
            require(exe_path.is_file(), f"no existe el ejecutable: {exe_path}")
        else:
            found = find_executable(folder)
            require(found is not None, f"no se encontró ningún .exe en {folder}")
            exe_path = found

    games = _load()
    for existing in games:
        if existing.exe is not None and existing.exe.resolve() == exe_path:
            return existing
        if existing.exe is None and existing.path.resolve() == folder:
            return existing

    display = (name or "").strip() or pretty_name(folder.name)
    game_id = _unique_id(games, _slug(display))
    game = Game(
        id=game_id, name=display, path=folder, exe=exe_path, runner=runner,
        console=console,
        added_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
    )
    games.append(game)
    _save(games)
    return game


def update_game(game_id: str, **changes) -> Game:
    games = _load()
    for index, game in enumerate(games):
        if game.id != game_id:
            continue
        allowed = {"name", "path", "exe", "runner", "console", "args", "env",
                   "backup", "gamescope", "mangohud", "cover", "last_played", "runs"}
        unknown = set(changes) - allowed
        require(not unknown, f"campos desconocidos: {', '.join(sorted(unknown))}")
        data = {}
        for key, value in changes.items():
            if key in {"path", "exe"} and value is not None:
                value = Path(value).expanduser().resolve()
                if key == "exe":
                    require(value.is_file(), f"no existe el ejecutable: {value}")
            if key == "args":
                value = tuple(str(a) for a in (value or ()))
            if key == "env":
                value = validate_env(value or {})
            if key in {"backup", "gamescope", "mangohud"}:
                value = bool(value)
            if key == "name" and value is not None:
                value = str(value).strip()
                require(bool(value), "el nombre no puede estar vacío")
            data[key] = value
        updated = replace(game, **data)
        games[index] = updated
        _save(games)
        return updated
    raise PaddockError(f"juego desconocido: {game_id}")


def remove_game(game_id: str) -> bool:
    games = _load()
    kept = [g for g in games if g.id != game_id]
    if len(kept) == len(games):
        return False
    for game in games:
        if game.id == game_id and game.cover:
            (covers_dir() / game.cover).unlink(missing_ok=True)
    _save(kept)
    return True


def record_play(game_id: str) -> Game:
    games = _load()
    for index, game in enumerate(games):
        if game.id != game_id:
            continue
        updated = replace(
            game, last_played=datetime.now(timezone.utc).isoformat(timespec="seconds"),
            runs=game.runs + 1)
        games[index] = updated
        _save(games)
        return updated
    raise PaddockError(f"juego desconocido: {game_id}")


def last_played_game() -> Game | None:
    played = [g for g in _load() if g.last_played]
    if not played:
        return None
    return max(played, key=lambda g: g.last_played or "")


def default_scan_roots() -> list[Path]:
    roots = [Path.home() / name for name in ("Games", "Downloads", "Desktop", "Documents")]
    roots.append(Path("/mnt/juegos"))
    return [root for root in roots if root.is_dir()]


def _skip(name: str) -> bool:
    return name.startswith(".") or name in _SKIP_DIRS


def scan(roots: list[Path] | None = None, max_depth: int = 2) -> list[GameCandidate]:
    """Find folders that look like an installed Windows game (depth-limited)."""
    roots = list(roots) if roots else default_scan_roots()
    found: dict[Path, GameCandidate] = {}

    def inspect(folder: Path, depth: int) -> None:
        exe = find_executable(folder)
        launcher_like = exe is not None and any(
            hint in exe.stem.lower() for hint in _LAUNCHER_HINTS)
        # Only trust a ``game/*.exe`` dump or the known Xbox executable name;
        # a random top-level .exe is usually a tool or a runner, not a game.
        game_layout = exe is not None and (
            exe.parent.name.lower() == "game"
            or exe.name.lower() == "game_scarlett_master.exe")
        if (exe is not None and exe.suffix.lower() == ".exe"
                and game_layout and not launcher_like):
            folder_name = folder.name
            name = pretty_name(folder_name if folder_name.lower() != "game" else folder.parent.name)
            found.setdefault(exe, GameCandidate(name=name, path=folder, exe=exe))
            return
        if depth <= 0:
            return
        try:
            children = sorted(folder.iterdir())
        except OSError:
            return
        for child in children:
            if child.is_dir() and not _skip(child.name):
                inspect(child, depth - 1)

    for root in roots:
        root = Path(root).expanduser()
        if root.is_file():
            inspect(root.parent, 0)
        elif root.is_dir():
            inspect(root, max_depth)
    return sorted(found.values(), key=lambda c: c.name.lower())


def scan_and_add(roots: list[Path] | None = None) -> list[Game]:
    added = []
    existing = {g.exe.resolve() for g in _load() if g.exe is not None}
    for candidate in scan(roots):
        if candidate.exe.resolve() in existing:
            continue
        added.append(add_game(candidate.path, exe=candidate.exe, name=candidate.name))
    return added
