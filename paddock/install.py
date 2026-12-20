"""Install pinned runner releases, verified by SHA-256.

Layout::

    ~/.local/share/paddock/runners/<id>/<version>/...
    ~/.local/share/paddock/runners/<id>/current -> <version>

Every extracted file is hashed into ``installed.json`` so ``verify`` can
detect a partial extraction or a later modification.
"""

from __future__ import annotations

import json
import os
import shutil
import stat
import tarfile
import tempfile
import urllib.error
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from .model import Installed, Runner
from .util import (USER_AGENT, PaddockError, cache_root, human_size,
                   is_relative_to, log, require, runners_dir, sha256_file)

_UA = {"User-Agent": USER_AGENT}
_CHUNK = 1 << 20
# Límites anti-bomba para archivos descargados (tar/zip). Se pueden ajustar
# (también en tests) antes de llamar a install().
MAX_EXTRACT_MEMBERS = 20000
MAX_EXTRACT_FILE_BYTES = 2 * 1024 * 1024 * 1024
MAX_EXTRACT_TOTAL_BYTES = 8 * 1024 * 1024 * 1024
MAX_COMPRESSION_RATIO = 250
_RATIO_MIN_BYTES = 64 * 1024


def runner_root(runner_id: str) -> Path:
    return runners_dir() / runner_id


def installed_info(runner_id: str) -> Installed | None:
    marker = runner_root(runner_id) / "current" / "installed.json"
    if not marker.is_file():
        return None
    try:
        doc = json.loads(marker.read_text(encoding="utf-8"))
        if not isinstance(doc, dict):
            raise ValueError("installed.json is not an object")
        files = doc.get("files", {})
        return Installed(
            runner_id=str(doc["runner"]),
            version=str(doc["version"]),
            asset=str(doc["asset"]),
            sha256=str(doc["sha256"]),
            path=marker.parent.resolve(),
            files={str(k): str(v) for k, v in dict(files).items()},
            installed_at=str(doc.get("installed_at", "")),
        )
    except (OSError, KeyError, TypeError, ValueError, json.JSONDecodeError) as exc:
        raise PaddockError(f"{runner_id}: broken install (installed.json): {exc}") from exc


def list_installed() -> dict[str, Installed]:
    root = runners_dir()
    if not root.is_dir():
        return {}
    result = {}
    for entry in sorted(root.iterdir()):
        if not entry.is_dir():
            continue
        try:
            info = installed_info(entry.name)
        except PaddockError:
            # Una instalación con installed.json roto no debe tumbar list/doctor/
            # status/report; se omite y el resto sigue funcionando.
            continue
        if info is not None:
            result[entry.name] = info
    return result


def _github_asset_url(runner: Runner) -> str:
    """Ask the API for the real download URL, falling back to the CDN path."""
    release = runner.release
    assert release.repo
    api = f"https://api.github.com/repos/{release.repo}/releases/"
    api += f"tags/{release.tag}" if release.tag else "latest"
    request = urllib.request.Request(api, headers=_UA)
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            document = json.load(response)
    except (urllib.error.URLError, json.JSONDecodeError, OSError, UnicodeDecodeError, ValueError):
        return runner.asset_url()
    assets = document.get("assets", []) if isinstance(document, dict) else []
    if not isinstance(assets, list):
        assets = []
    for asset in assets:
        if isinstance(asset, dict) and asset.get("name") == release.asset:
            url = asset.get("browser_download_url")
            if url:
                return str(url)
    raise PaddockError(
        f"{runner.id}: the release has no asset named {release.asset!r} "
        f"(available: {', '.join(str(a.get('name', '?')) for a in assets if isinstance(a, dict))})"
    )


def _report(progress, message: str) -> None:
    if progress is not None:
        progress(message)


def download(url: str, expected_sha: str, asset: str, progress=None) -> Path:
    cache = cache_root() / "downloads"
    cache.mkdir(parents=True, exist_ok=True)
    target = cache / f"{expected_sha[:16]}-{asset}"
    if target.is_file() and sha256_file(target) == expected_sha:
        log(f"  reusing cached download {target.name}")
        _report(progress, f"reutilizando descarga en caché: {target.name}")
        return target

    partial = target.with_suffix(target.suffix + ".part")
    request = urllib.request.Request(url, headers=_UA)
    log(f"  downloading {url}")
    _report(progress, f"descargando {asset}…")
    try:
        with urllib.request.urlopen(request, timeout=60) as response, open(partial, "wb") as handle:
            try:
                total = int(response.headers.get("Content-Length") or 0)
            except (TypeError, ValueError):
                total = 0
            seen = 0
            next_mark = 16 << 20
            while block := response.read(_CHUNK):
                handle.write(block)
                seen += len(block)
                if seen >= next_mark:
                    line = human_size(seen) + (f" / {human_size(total)}" if total else "")
                    log(f"    {line}")
                    _report(progress, f"descargando {asset}: {line}")
                    next_mark += 64 << 20 if seen < (1 << 30) else 256 << 20
    except (urllib.error.URLError, OSError, ValueError) as exc:
        partial.unlink(missing_ok=True)
        raise PaddockError(f"download failed: {exc}") from exc

    _report(progress, "comprobando SHA-256…")
    actual = sha256_file(partial)
    if actual != expected_sha:
        partial.unlink(missing_ok=True)
        raise PaddockError(
            "checksum mismatch, file deleted\n"
            f"  expected {expected_sha}\n  actual   {actual}"
        )
    partial.replace(target)
    return target


def _check_version_name(version: str, root: Path) -> None:
    """El tag se usa como carpeta bajo runners/<id>/: debe ser un nombre simple."""
    if (not version or version in (".", "..") or "/" in version or "\\" in version
            or ".." in version or Path(version).name != version):
        raise PaddockError(f"unsafe release tag used as folder name: {version!r}")
    final = root / version
    if final.parent != root or not is_relative_to(final.resolve(), root.resolve()):
        raise PaddockError(f"unsafe release tag used as folder name: {version!r}")


def _safe_target(base: Path, name: str) -> Path:
    target = (base / name).resolve()
    if not is_relative_to(target, base):
        raise PaddockError(f"archive contains an unsafe path: {name!r}")
    return target


def _strip(name: str, count: int) -> str:
    parts = [p for p in Path(name).parts if p not in ("", ".")]
    return str(Path(*parts[count:])) if len(parts) > count else ""


def _copy_limited(source, handle, limit: int, total_seen: int,
                  total_limit: int, archive_name: str) -> int:
    """Stream a member while enforcing per-file and total extraction limits."""
    written = 0
    while True:
        block = source.read(_CHUNK)
        if not block:
            break
        written += len(block)
        total_seen += len(block)
        if written > limit:
            raise PaddockError(
                f"archive member exceeds the size limit: {archive_name!r}")
        if total_seen > total_limit:
            raise PaddockError("archive extraction exceeds the total size limit")
        handle.write(block)
    return total_seen


def _extract(archive: Path, dest: Path, strip: int) -> dict[str, str]:
    dest.mkdir(parents=True, exist_ok=True)
    hashes: dict[str, str] = {}

    if archive.name.endswith((".tar.gz", ".tgz", ".tar.xz", ".tar")):
        compressed_size = (archive.stat().st_size
                           if archive.name.endswith((".tar.gz", ".tgz", ".tar.xz"))
                           else 0)
        with tarfile.open(archive) as bundle:
            members = bundle.getmembers()
            if len(members) > MAX_EXTRACT_MEMBERS:
                raise PaddockError("archive has too many members")
            declared_total = 0
            for member in members:
                if member.isdir():
                    continue
                if not member.isfile():
                    raise PaddockError(
                        f"refusing non-regular archive member: {member.name!r}"
                    )
                if member.size < 0:
                    raise PaddockError(
                        f"invalid archive member size: {member.name!r}")
                if member.size > MAX_EXTRACT_FILE_BYTES:
                    raise PaddockError(
                        f"archive member exceeds the size limit: {member.name!r}")
                declared_total += member.size
                if declared_total > MAX_EXTRACT_TOTAL_BYTES:
                    raise PaddockError(
                        "archive extraction exceeds the total size limit")
            if (compressed_size and declared_total > _RATIO_MIN_BYTES
                    and declared_total / compressed_size > MAX_COMPRESSION_RATIO):
                raise PaddockError("archive looks like a compression bomb")
            extracted_total = 0
            for member in members:
                if member.isdir():
                    continue
                name = _strip(member.name, strip)
                if not name:
                    continue
                target = _safe_target(dest, name)
                target.parent.mkdir(parents=True, exist_ok=True)
                source = bundle.extractfile(member)
                if source is None:
                    raise PaddockError(f"cannot read archive member: {member.name!r}")
                with source, open(target, "wb") as handle:
                    extracted_total = _copy_limited(
                        source, handle, MAX_EXTRACT_FILE_BYTES, extracted_total,
                        MAX_EXTRACT_TOTAL_BYTES, member.name)
                if member.mode & 0o111:
                    target.chmod(0o755)
                hashes[name] = sha256_file(target)
        return hashes

    if archive.name.endswith(".zip"):
        with zipfile.ZipFile(archive) as bundle:
            infos = bundle.infolist()
            if len(infos) > MAX_EXTRACT_MEMBERS:
                raise PaddockError("archive has too many members")
            declared_total = 0
            for info in infos:
                if info.is_dir():
                    continue
                mode = (info.external_attr >> 16) & 0xFFFF
                if stat.S_ISLNK(mode):
                    raise PaddockError(
                        f"refusing symlink archive member: {info.filename!r}"
                    )
                if info.file_size < 0:
                    raise PaddockError(
                        f"invalid archive member size: {info.filename!r}")
                if info.file_size > MAX_EXTRACT_FILE_BYTES:
                    raise PaddockError(
                        f"archive member exceeds the size limit: {info.filename!r}")
                if info.file_size > 0 and info.compress_size <= 0:
                    raise PaddockError(
                        f"archive member looks like a compression bomb: "
                        f"{info.filename!r}")
                if (info.file_size > _RATIO_MIN_BYTES and info.compress_size > 0
                        and info.file_size / info.compress_size > MAX_COMPRESSION_RATIO):
                    raise PaddockError(
                        f"archive member looks like a compression bomb: "
                        f"{info.filename!r}")
                declared_total += info.file_size
                if declared_total > MAX_EXTRACT_TOTAL_BYTES:
                    raise PaddockError(
                        "archive extraction exceeds the total size limit")
            extracted_total = 0
            for info in infos:
                if info.is_dir():
                    continue
                mode = (info.external_attr >> 16) & 0xFFFF
                name = _strip(info.filename, strip)
                if not name:
                    continue
                target = _safe_target(dest, name)
                target.parent.mkdir(parents=True, exist_ok=True)
                with bundle.open(info) as source, open(target, "wb") as handle:
                    extracted_total = _copy_limited(
                        source, handle, MAX_EXTRACT_FILE_BYTES, extracted_total,
                        MAX_EXTRACT_TOTAL_BYTES, info.filename)
                if mode & 0o111:
                    target.chmod(0o755)
                hashes[name] = sha256_file(target)
        return hashes

    raise PaddockError(f"unsupported archive type: {archive.name}")


def install(runner: Runner, force: bool = False, progress=None) -> Installed:
    require(runner.installable, f"{runner.id}: release is not pinnable")
    try:
        current = installed_info(runner.id)
    except PaddockError:
        # Con --force se puede reparar una instalación con installed.json roto.
        if not force:
            raise
        current = None
    version = runner.release.tag or "latest"
    if current and current.version == version and not force:
        log(f"{runner.id} {version} is already installed")
        _report(progress, f"{runner.id} {version} ya está instalado")
        return current

    _report(progress, f"buscando {runner.release.asset}…")
    url = _github_asset_url(runner) if runner.release.provider == "github" else runner.asset_url()
    archive = download(url, runner.release.sha256, runner.release.asset, progress)

    root = runner_root(runner.id)
    root.mkdir(parents=True, exist_ok=True)
    _check_version_name(version, root)
    staging = Path(tempfile.mkdtemp(prefix=".staging-", dir=root))
    try:
        log("  extracting")
        _report(progress, "extrayendo y verificando archivos…")
        hashes = _extract(archive, staging, runner.release.strip_components)
        require(bool(hashes), "the archive is empty")
        _report(progress, f"instalando {len(hashes)} archivos…")

        marker = {
            "schema": 1,
            "runner": runner.id,
            "name": runner.name,
            "version": version,
            "asset": runner.release.asset,
            "sha256": runner.release.sha256,
            "source": url,
            "installed_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "files": hashes,
        }
        (staging / "installed.json").write_text(
            json.dumps(marker, indent=2, sort_keys=True) + "\n", encoding="utf-8")

        final = root / version
        # Sustitución segura: se aparta la versión anterior (si existe) y solo
        # entonces se publica la nueva; si el rename falla se restaura.
        old: Path | None = None
        if final.exists():
            old = root / f".old-{version}-{os.getpid()}"
            if old.exists():
                shutil.rmtree(old)
            final.rename(old)
        try:
            staging.rename(final)
        except OSError:
            if old is not None:
                old.rename(final)
            raise
        staging = None  # type: ignore[assignment]
        if old is not None:
            shutil.rmtree(old, ignore_errors=True)

        link = root / f".current-{os.getpid()}-{datetime.now().strftime('%H%M%S%f')}"
        link.unlink(missing_ok=True)
        link.symlink_to(version, target_is_directory=True)
        os.replace(link, root / "current")
    finally:
        if staging is not None and staging.exists():
            shutil.rmtree(staging, ignore_errors=True)

    info = installed_info(runner.id)
    assert info is not None
    log(f"  installed {runner.id} {version} ({len(info.files)} files) in {info.path}")
    return info


def verify(runner_id: str) -> list[str]:
    info = installed_info(runner_id)
    if info is None:
        return [f"{runner_id}: not installed"]
    problems = []
    for name, expected in sorted(info.files.items()):
        path = info.path / name
        if not path.is_file():
            problems.append(f"{name}: missing")
            continue
        actual = sha256_file(path)
        if actual != expected:
            problems.append(f"{name}: hash mismatch")
    return problems


def uninstall(runner_id: str) -> bool:
    root = runner_root(runner_id)
    if not root.is_dir():
        return False
    try:
        shutil.rmtree(root)
    except OSError as exc:
        raise PaddockError(f"{runner_id}: no se pudo desinstalar: {exc}") from exc
    return True
