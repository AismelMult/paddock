"""Back up and restore the save/data folders a runner declares."""

from __future__ import annotations

import os
import re
import shutil
import tarfile
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from .model import Runner
from .util import (PaddockError, backups_dir, data_root, is_relative_to,
                   require)


def _expand_dir(spec: str, runner_id: str) -> Path:
    spec = spec.replace("{data}", str(data_root() / "data" / runner_id))
    return Path(os.path.expandvars(os.path.expanduser(spec)))


def data_paths(runner: Runner) -> list[Path]:
    return [_expand_dir(spec, runner.id) for spec in runner.data_dirs]


def list_backups(runner_id: str) -> list[Path]:
    directory = backups_dir() / runner_id
    if not directory.is_dir():
        return []
    return sorted(directory.glob("*.tar.gz"))


def prune_backups(runner_id: str, keep: int = 5) -> list[Path]:
    """Delete the oldest backups, keeping the newest ``keep`` (0 = all)."""
    require(keep >= 0, "keep debe ser >= 0")
    archives = list_backups(runner_id)
    if keep == 0:
        doomed = list(archives)
    elif len(archives) > keep:
        doomed = archives[:-keep]
    else:
        doomed = []
    removed = []
    for archive in doomed:
        try:
            archive.unlink()
        except OSError:
            continue
        removed.append(archive)
    return removed


def backup(runner: Runner, note: str = "") -> Path:
    paths = [p for p in data_paths(runner) if p.exists() and any(p.rglob("*"))]
    require(bool(paths), f"{runner.id}: nothing to back up (no data in {', '.join(map(str, data_paths(runner))) or 'declared dirs'})")

    # Microsegundos: dos copias en el mismo segundo ya no se pisan. La nota se
    # sanea para que no pueda salirse de la carpeta de copias (p. ej. "../x").
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-%f")
    safe_note = re.sub(r"[^A-Za-z0-9._-]+", "_", str(note or "")).strip("._-")[:40]
    suffix = f"-{safe_note}" if safe_note else ""
    directory = backups_dir() / runner.id
    directory.mkdir(parents=True, exist_ok=True)
    archive = directory / f"{stamp}{suffix}.tar.gz"

    with tarfile.open(archive, "w:gz") as bundle:
        for path in paths:
            for item in sorted(path.rglob("*")):
                # Los enlaces simbólicos no se archivan (restore() los rechaza).
                if item.is_symlink() or not item.is_file():
                    continue
                relative = item.relative_to("/")
                bundle.add(item, arcname=str(Path(runner.id) / relative), recursive=False)
    return archive


def _category(spec: str) -> str:
    parts = Path(spec).parts
    return "cache" if ".cache" in parts or "cache" in parts else "data"


def _pick_target_dir(target: Runner, source_spec: str) -> Path | None:
    wanted = _category(source_spec)
    paths = data_paths(target)
    for spec, path in zip(target.data_dirs, paths):
        if _category(spec) == wanted:
            return path
    return None


def transfer(source: Runner, target: Runner) -> tuple[Path, int]:
    """Copy save/data files from one runner's folders to another.

    Target folders get a ``pre-transfer`` backup first. Only the data folders
    (not caches) are copied, keeping relative paths.
    """
    require(source.id != target.id, "el runner de origen y destino deben ser distintos")
    sources = [(spec, path) for spec, path in zip(source.data_dirs, data_paths(source))
               if _category(spec) == "data" and path.is_dir()]
    have_files = [(spec, path) for spec, path in sources if any(p.is_file() for p in path.rglob("*"))]
    require(bool(have_files), f"{source.id}: no hay datos que transferir")

    try:
        backup(target, note="pre-transfer")
    except PaddockError:
        pass  # target has no data yet

    copied = 0
    destinations: list[Path] = []
    for spec, src in have_files:
        dest_root = _pick_target_dir(target, spec)
        if dest_root is None:
            continue
        destinations.append(dest_root)
        for item in sorted(src.rglob("*")):
            if not item.is_file():
                continue
            relative = item.relative_to(src)
            destination = dest_root / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(item, destination)
            copied += 1
    require(copied > 0, f"{target.id}: no declara carpeta de datos compatible")
    return destinations[0], copied


def restore(runner: Runner, archive: Path | None = None) -> Path:
    backups = list_backups(runner.id)
    archive = archive or (backups[-1] if backups else None)
    require(archive is not None and Path(archive).is_file(), f"{runner.id}: no backup found")
    archive = Path(archive)

    try:
        backup(runner, note="pre-restore")
    except PaddockError:
        pass  # nothing to protect yet

    temp = Path(tempfile.mkdtemp(prefix="paddock-restore-"))
    try:
        with tarfile.open(archive) as bundle:
            for member in bundle.getmembers():
                if not (member.isfile() or member.isdir()):
                    raise PaddockError(f"refusing archive member: {member.name!r}")
                target = (temp / member.name).resolve()
                if not is_relative_to(target, temp):
                    raise PaddockError(f"unsafe path in backup: {member.name!r}")
            extract_kwargs = {"filter": "data"} if hasattr(tarfile, "data_filter") else {}
            bundle.extractall(temp, **extract_kwargs)

        root = temp / runner.id
        require(root.is_dir(), f"{archive.name}: not a {runner.id} backup")
        allowed = [p.resolve() for p in data_paths(runner)]
        restored: set[Path] = set()
        for item in sorted(root.rglob("*")):
            if not item.is_file():
                continue
            relative = item.relative_to(root)
            destination = Path("/") / relative
            if not any(is_relative_to(destination, base) for base in allowed):
                raise PaddockError(
                    f"backup would write outside the declared data folders: {destination}"
                )
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(item, destination)
            restored.add(destination.resolve())

        # Mirror the backup: drop files created after it. The pre-restore copy
        # made above keeps this reversible.
        for base in allowed:
            if not base.is_dir():
                continue
            for item in sorted(base.rglob("*")):
                if item.is_file() and item.resolve() not in restored:
                    item.unlink()
    finally:
        shutil.rmtree(temp, ignore_errors=True)
    return archive
