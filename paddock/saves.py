"""Back up and restore the save/data folders a runner declares."""

from __future__ import annotations

import os
import re
import secrets
import shutil
import tarfile
import tempfile
from collections.abc import Iterable
from datetime import datetime, timezone
from pathlib import Path

from .model import Runner
from .util import (PaddockError, backups_dir, data_root, is_relative_to,
                   require)

MAX_BACKUPS_KEPT = 10
_CHUNK = 1 << 20


def _chmod(path: Path, mode: int) -> None:
    try:
        os.chmod(path, mode)
    except (OSError, NotImplementedError):
        pass


def _ensure_backup_dir(runner_id: str) -> Path:
    root = backups_dir()
    root.mkdir(parents=True, exist_ok=True)
    _chmod(root, 0o700)
    directory = root / runner_id
    directory.mkdir(parents=True, exist_ok=True)
    _chmod(directory, 0o700)
    return directory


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


def prune_backups(runner_id: str, keep: int = 5,
                  *, protect: Iterable[Path | str] | None = None) -> list[Path]:
    """Delete the oldest backups, keeping the newest ``keep`` (0 = all).

    Paths in ``protect`` are never removed; if protecting them means keeping
    more than ``keep`` archives, the protected copies survive.
    """
    require(keep >= 0, "keep debe ser >= 0")
    archives = list_backups(runner_id)
    protected = {Path(path).resolve() for path in (protect or [])}
    if keep == 0:
        doomed = [archive for archive in archives
                  if archive.resolve() not in protected]
    else:
        doomed = []
        remaining = len(archives)
        for archive in archives:
            if remaining <= keep:
                break
            if archive.resolve() in protected:
                continue
            doomed.append(archive)
            remaining -= 1
    removed = []
    for archive in doomed:
        try:
            archive.unlink()
        except OSError:
            continue
        removed.append(archive)
    return removed


def _backup_paths(runner: Runner) -> list[Path]:
    return [p for p in data_paths(runner)
            if p.exists() and any(p.rglob("*"))]


def backup(runner: Runner, note: str = "",
           *, protect: Iterable[Path | str] | None = None) -> Path:
    """Create an atomic backup and apply automatic retention.

    The archive is written to a temporary file in the backup folder and
    renamed into place once complete. Afterwards old copies are pruned to
    :data:`MAX_BACKUPS_KEPT`, always protecting the new archive and any paths
    passed in ``protect`` (for example the archive being restored).
    """
    try:
        return _backup_impl(runner, note, protect)
    except OSError as exc:
        raise PaddockError(
            f"{runner.id}: no se pudo crear la copia de seguridad: {exc}"
        ) from exc


def _backup_impl(runner: Runner, note: str,
                 protect: Iterable[Path | str] | None) -> Path:
    paths = _backup_paths(runner)
    require(bool(paths), f"{runner.id}: nothing to back up (no data in {', '.join(map(str, data_paths(runner))) or 'declared dirs'})")

    # Microsegundos: dos copias en el mismo segundo ya no se pisan. La nota se
    # sanea para que no pueda salirse de la carpeta de copias (p. ej. "../x").
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-%f")
    safe_note = re.sub(r"[^A-Za-z0-9._-]+", "_", str(note or "")).strip("._-")[:40]
    suffix = f"-{safe_note}" if safe_note else ""
    directory = _ensure_backup_dir(runner.id)
    archive = directory / f"{stamp}{suffix}.tar.gz"

    handle = tempfile.NamedTemporaryFile(
        "wb", dir=directory, prefix=f".{stamp}-", suffix=".tar.gz.tmp",
        delete=False)
    temp_name = Path(handle.name)
    try:
        with handle:
            with tarfile.open(fileobj=handle, mode="w:gz") as bundle:
                for path in paths:
                    for item in sorted(path.rglob("*")):
                        # Los enlaces simbólicos no se archivan (restore() los rechaza).
                        if item.is_symlink() or not item.is_file():
                            continue
                        relative = item.relative_to("/")
                        bundle.add(item, arcname=str(Path(runner.id) / relative),
                                   recursive=False)
        _chmod(temp_name, 0o600)
        os.replace(temp_name, archive)
        _chmod(archive, 0o600)
    except BaseException:
        try:
            temp_name.unlink(missing_ok=True)
        except OSError:
            pass
        raise

    try:
        prune_backups(runner.id, keep=MAX_BACKUPS_KEPT,
                      protect=[archive, *(protect or [])])
    except OSError:
        pass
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
    try:
        return _transfer_impl(source, target)
    except OSError as exc:
        raise PaddockError(f"no se pudieron transferir los datos: {exc}") from exc


def _transfer_impl(source: Runner, target: Runner) -> tuple[Path, int]:
    require(source.id != target.id, "el runner de origen y destino deben ser distintos")
    sources = [(spec, path) for spec, path in zip(source.data_dirs, data_paths(source))
               if _category(spec) == "data" and path.is_dir()]
    have_files = [(spec, path) for spec, path in sources if any(p.is_file() for p in path.rglob("*"))]
    require(bool(have_files), f"{source.id}: no hay datos que transferir")

    if _backup_paths(target):
        backup(target, note="pre-transfer")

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


def _extract_backup(archive: Path, temp: Path, runner: Runner) -> None:
    try:
        with tarfile.open(archive) as bundle:
            for member in bundle.getmembers():
                if not (member.isfile() or member.isdir()):
                    raise PaddockError(f"refusing archive member: {member.name!r}")
                target = (temp / member.name).resolve()
                if not is_relative_to(target, temp):
                    raise PaddockError(f"unsafe path in backup: {member.name!r}")
                if member.isdir():
                    target.mkdir(parents=True, exist_ok=True)
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                source = bundle.extractfile(member)
                if source is None:
                    raise PaddockError(f"cannot read backup member: {member.name!r}")
                with source, open(target, "wb") as handle:
                    shutil.copyfileobj(source, handle, _CHUNK)
    except (tarfile.TarError, EOFError) as exc:
        raise PaddockError(
            f"{archive.name}: no se pudo leer la copia de seguridad: {exc}"
        ) from exc


def _swap_into_place(planned: dict[Path, list[tuple[Path, Path]]]) -> None:
    """Stage every target folder and swap it in with rollback on failure."""
    suffix = f"{os.getpid()}-{secrets.token_hex(4)}"
    prepared: list[tuple[Path, Path, Path | None]] = []
    swapped: list[tuple[Path, Path | None]] = []
    try:
        for base, entries in planned.items():
            if not entries and not base.exists():
                continue
            base.parent.mkdir(parents=True, exist_ok=True)
            staging = base.parent / f".{base.name}.paddock-restore-{suffix}"
            if staging.exists():
                shutil.rmtree(staging)
            staging.mkdir(mode=0o700)
            old: Path | None = None
            if base.exists():
                old = base.parent / f".{base.name}.paddock-old-{suffix}"
                if old.exists():
                    shutil.rmtree(old)
            prepared.append((base, staging, old))
            for source, relative in entries:
                destination = staging / relative
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, destination)
        for base, staging, old in prepared:
            if old is not None:
                os.replace(base, old)
            try:
                os.replace(staging, base)
            except OSError:
                if old is not None:
                    try:
                        os.replace(old, base)
                    except OSError:
                        pass
                raise
            swapped.append((base, old))
    except BaseException:
        for base, old in reversed(swapped):
            try:
                if base.exists():
                    shutil.rmtree(base)
                if old is not None and old.exists():
                    os.replace(old, base)
            except OSError:
                pass
        for _base, staging, _old in prepared:
            if staging.exists():
                shutil.rmtree(staging, ignore_errors=True)
        raise
    else:
        for _base, staging, old in prepared:
            if staging.exists():
                shutil.rmtree(staging, ignore_errors=True)
            if old is not None and old.exists():
                shutil.rmtree(old, ignore_errors=True)


def restore(runner: Runner, archive: Path | None = None) -> Path:
    """Restore a backup after validating it, swapping staged folders safely."""
    try:
        return _restore_impl(runner, archive)
    except OSError as exc:
        raise PaddockError(
            f"{runner.id}: no se pudo restaurar la copia de seguridad: {exc}"
        ) from exc


def _restore_impl(runner: Runner, archive: Path | None) -> Path:
    backups = list_backups(runner.id)
    archive = archive or (backups[-1] if backups else None)
    require(archive is not None and Path(archive).is_file(), f"{runner.id}: no backup found")
    archive = Path(archive)

    temp = Path(tempfile.mkdtemp(prefix="paddock-restore-"))
    try:
        _extract_backup(archive, temp, runner)
        root = temp / runner.id
        require(root.is_dir(), f"{archive.name}: not a {runner.id} backup")

        allowed: list[Path] = []
        for base in (p.resolve() for p in data_paths(runner)):
            if base not in allowed:
                allowed.append(base)
        planned: dict[Path, list[tuple[Path, Path]]] = {base: [] for base in allowed}
        for item in sorted(root.rglob("*")):
            if not item.is_file():
                continue
            relative = item.relative_to(root)
            destination = Path("/") / relative
            matching = [base for base in allowed if is_relative_to(destination, base)]
            if not matching:
                raise PaddockError(
                    f"backup would write outside the declared data folders: {destination}"
                )
            base = matching[0]
            try:
                rel_in_base = destination.resolve().relative_to(base)
            except ValueError as exc:
                raise PaddockError(
                    f"backup would write outside the declared data folders: {destination}"
                ) from exc
            planned[base].append((item, rel_in_base))

        # La copia de seguridad previa se hace solo después de validar el tar
        # (y nunca borra la copia que estamos restaurando).
        if _backup_paths(runner):
            backup(runner, note="pre-restore", protect=[archive])

        _swap_into_place(planned)
    finally:
        shutil.rmtree(temp, ignore_errors=True)
    return archive
