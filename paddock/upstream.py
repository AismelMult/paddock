"""Refresh the runner catalog and follow upstream releases.

Paddock never installs anything without a SHA-256, but the pinned hash does not
have to be typed by hand: ``apply_upstream`` downloads the newer asset, hashes
it locally, stores the pin in ``~/.config/paddock/runners.d/20-pins.toml`` and
``install`` then verifies against that hash. The user sees the new tag and the
computed SHA-256 before confirming.
"""

from __future__ import annotations

import json
import os
import re
import tempfile
import urllib.error
import urllib.request
from dataclasses import dataclass, replace
from pathlib import Path

from . import registry, settings
from .model import Runner
from .util import USER_AGENT, PaddockError, cache_root, config_root, human_size, log, require, sha256_file

_UA = {"User-Agent": USER_AGENT}
_CHUNK = 1 << 20


@dataclass(frozen=True)
class UpstreamRelease:
    runner_id: str
    current_tag: str | None
    tag: str
    asset: str
    url: str
    size: int
    html_url: str


def remote_catalog_path() -> Path:
    return config_root() / "runners.d" / "10-remote.toml"


def pins_path() -> Path:
    return config_root() / "runners.d" / "20-pins.toml"


def fetch_catalog(url: str | None = None, timeout: float = 20.0) -> tuple[str, list[Runner]]:
    url = url or settings.catalog_url()
    # También se admite una ruta de archivo local (la ayuda de `catalog update`
    # dice «URL o archivo del catálogo»).
    if not re.match(r"^[A-Za-z][A-Za-z0-9+.-]*://", url):
        local = Path(url).expanduser()
        if local.is_file():
            try:
                text = local.read_text(encoding="utf-8")
            except (OSError, UnicodeDecodeError) as exc:
                raise PaddockError(f"no se pudo leer el catálogo ({local}): {exc}") from exc
            return text, registry.parse_catalog_text(text, local)
    request = urllib.request.Request(url, headers=_UA)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            raw = response.read()
    except (urllib.error.URLError, OSError, ValueError) as exc:
        raise PaddockError(f"no se pudo descargar el catálogo ({url}): {exc}") from exc
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise PaddockError("el catálogo remoto no es UTF-8") from exc
    runners = registry.parse_catalog_text(text, Path(url))
    return text, runners


def update_catalog(url: str | None = None) -> tuple[Path, list[Runner]]:
    """Download, validate and store a remote catalog as a user override."""
    text, runners = fetch_catalog(url)
    target = remote_catalog_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    handle = tempfile.NamedTemporaryFile(
        "w", encoding="utf-8", dir=target.parent, prefix=".remote-", delete=False)
    try:
        with handle:
            handle.write(text)
            if not text.endswith("\n"):
                handle.write("\n")
        os.replace(handle.name, target)
    except OSError as exc:
        Path(handle.name).unlink(missing_ok=True)
        raise PaddockError(f"cannot write {target}: {exc}") from exc
    return target, runners


def remove_remote_catalog() -> bool:
    target = remote_catalog_path()
    if target.is_file():
        target.unlink()
        return True
    return False


# ---- upstream releases -----------------------------------------------------

def _version_key(tag: str) -> tuple:
    parts = re.split(r"[.\-_+]", tag.lstrip("vV"))
    key: list[tuple[int, int | str]] = []
    for part in parts:
        if not part:
            continue
        if part.isdigit():
            key.append((1, int(part)))
        else:
            key.append((0, part))
    return tuple(key)


def _api_json(url: str, timeout: float = 15.0):
    request = urllib.request.Request(url, headers={**_UA, "Accept": "application/vnd.github+json"})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            document = json.load(response)
    except (urllib.error.URLError, OSError, json.JSONDecodeError) as exc:
        raise PaddockError(f"GitHub no respondió ({url}): {exc}") from exc
    require(isinstance(document, (dict, list)), "respuesta inesperada de GitHub")
    return document


def choose_asset(runner: Runner, assets: list[dict], tag: str) -> dict | None:
    """Find the asset in ``assets`` that corresponds to the pinned asset name."""
    pinned = runner.release.asset
    pinned_tag = runner.release.tag or ""
    candidates: list[str] = []
    for old in {pinned_tag, pinned_tag.lstrip("vV"), pinned_tag.lstrip("vV").replace("-", "_")}:
        if not old or old not in pinned:
            continue
        for new in (tag, tag.lstrip("vV")):
            name = pinned.replace(old, new)
            if name not in candidates:
                candidates.append(name)
    if pinned not in candidates:
        candidates.append(pinned)
    by_name = {str(a.get("name", "")): a for a in assets if isinstance(a, dict)}
    for name in candidates:
        asset = by_name.get(name)
        if asset is not None and str(asset.get("browser_download_url", "")):
            return asset
    return None


def check_upstream(runner: Runner, timeout: float = 15.0) -> UpstreamRelease | None:
    if runner.release.provider != "github" or not runner.release.repo:
        return None
    repo = runner.release.repo
    document = _api_json(
        f"https://api.github.com/repos/{repo}/releases?per_page=15", timeout=timeout)
    releases = document if isinstance(document, list) else [document]
    pinned = runner.release.tag
    for release in releases:
        if not isinstance(release, dict):
            continue
        if release.get("draft") or release.get("prerelease"):
            continue
        tag = str(release.get("tag_name", ""))
        if not tag:
            continue
        if pinned and tag == pinned:
            return None
        if pinned and _version_key(tag) <= _version_key(pinned):
            return None
        asset = choose_asset(runner, list(release.get("assets", [])), tag)
        if asset is None:
            continue
        return UpstreamRelease(
            runner_id=runner.id, current_tag=pinned, tag=tag,
            asset=str(asset["name"]),
            url=str(asset["browser_download_url"]),
            size=int(asset.get("size", 0) or 0),
            html_url=str(release.get("html_url", "")),
        )
    return None


# ---- pin file (TOML override) ----------------------------------------------

def _toml_value(value) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, str):
        return json.dumps(value, ensure_ascii=False)
    if isinstance(value, (list, tuple)):
        return "[" + ", ".join(_toml_value(v) for v in value) + "]"
    if isinstance(value, dict):
        parts = []
        for k, v in value.items():
            key = str(k)
            if not re.match(r"^[A-Za-z0-9_-]+$", key):
                key = json.dumps(key, ensure_ascii=False)
            parts.append(f"{key} = {_toml_value(v)}")
        return "{ " + ", ".join(parts) + " }"
    raise TypeError(f"cannot serialise {type(value).__name__}")


def serialize_runner(runner: Runner, out: list[str]) -> None:
    """Append a ``[[runner]]`` entry for ``runner`` to ``out``."""
    out.append("[[runner]]")
    fields = (
        ("id", runner.id), ("name", runner.name), ("summary", runner.summary),
        ("home", runner.home), ("license", runner.license), ("support", runner.support),
        ("vendors", list(runner.vendors)), ("vram_min_gb", runner.vram_min_gb),
        ("priority", runner.priority), ("game_arg", runner.game_arg),
    )
    for key, value in fields:
        out.append(f"{key} = {_toml_value(value)}")
    if runner.console_arg:
        out.append(f"console_arg = {_toml_value(runner.console_arg)}")
        out.append(f"consoles = {_toml_value(list(runner.consoles))}")
    if runner.setup_arg:
        out.append(f"setup_arg = {_toml_value(runner.setup_arg)}")
    if runner.keywords:
        out.append(f"keywords = {_toml_value(list(runner.keywords))}")
    if runner.data_dirs:
        out.append(f"data_dirs = {_toml_value(list(runner.data_dirs))}")
    if runner.requires:
        out.append(f"requires = {_toml_value(list(runner.requires))}")
    if runner.notes:
        out.append(f"notes = {_toml_value(runner.notes)}")
    out.append("")
    out.append("[runner.release]")
    release_fields = [
        ("provider", runner.release.provider), ("repo", runner.release.repo),
        ("tag", runner.release.tag), ("asset", runner.release.asset),
        ("sha256", runner.release.sha256),
        ("strip_components", runner.release.strip_components),
    ]
    if runner.release.provider == "url":
        release_fields.insert(1, ("url", runner.release.url))
    if runner.release.executable:
        release_fields.append(("executable", runner.release.executable))
    for key, value in release_fields:
        if value is None:
            continue
        out.append(f"{key} = {_toml_value(value)}")
    if runner.launch is not None:
        out.append("")
        out.append("[runner.launch]")
        out.append(f"backend = {_toml_value(runner.launch.backend)}")
        out.append(f"argv = {_toml_value(list(runner.launch.argv))}")
        if runner.launch.env:
            out.append(f"env = {_toml_value(dict(runner.launch.env))}")
    out.append("")


def write_pins(pins: dict[str, Runner]) -> Path:
    target = pins_path()
    target.parent.mkdir(parents=True, exist_ok=True)
    lines = [
        "# Paddock user pins: written when you update a runner from upstream.",
        "# Remove this file to return to the bundled catalog pins.",
        "",
        "schema = 1",
        "",
    ]
    for runner_id in sorted(pins):
        serialize_runner(pins[runner_id], lines)
    text = "\n".join(lines).rstrip() + "\n"
    registry.parse_catalog_text(text, target)  # round-trip check before writing
    handle = tempfile.NamedTemporaryFile(
        "w", encoding="utf-8", dir=target.parent, prefix=".pins-", delete=False)
    try:
        with handle:
            handle.write(text)
        os.replace(handle.name, target)
    except OSError as exc:
        Path(handle.name).unlink(missing_ok=True)
        raise PaddockError(f"cannot write {target}: {exc}") from exc
    return target


def read_pins() -> dict[str, Runner]:
    target = pins_path()
    if not target.is_file():
        return {}
    try:
        text = target.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        raise PaddockError(f"{target}: {exc}") from exc
    return {r.id: r for r in registry.parse_catalog_text(text, target)}


def _download_unverified(url: str, asset: str, progress=None) -> tuple[Path, str]:
    """Download to a temporary cache file and compute its SHA-256."""
    directory = cache_root() / "downloads"
    directory.mkdir(parents=True, exist_ok=True)
    suffix = "-" + re.sub(r"[^A-Za-z0-9._-]", "_", asset)
    request = urllib.request.Request(url, headers=_UA)
    partial: Path | None = None
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            handle = tempfile.NamedTemporaryFile(
                "wb", dir=directory, prefix=".pending-", suffix=suffix, delete=False)
            partial = Path(handle.name)
            with handle:
                total = int(response.headers.get("Content-Length") or 0)
                seen = 0
                next_mark = 16 << 20
                while block := response.read(_CHUNK):
                    handle.write(block)
                    seen += len(block)
                    if progress is not None and seen >= next_mark:
                        progress(f"descargando {human_size(seen)}"
                                 + (f" / {human_size(total)}" if total else ""))
                        next_mark += 16 << 20
                    elif progress is not None and total and next_mark == 16 << 20 and seen > (1 << 20):
                        progress(f"descargando {human_size(seen)} / {human_size(total)}")
                        next_mark += 64 << 20
    except (urllib.error.URLError, OSError, ValueError) as exc:
        if partial is not None:
            partial.unlink(missing_ok=True)
        raise PaddockError(f"descarga fallida: {exc}") from exc
    assert partial is not None
    try:
        digest = sha256_file(partial)
        target = directory / f"{digest[:16]}-{asset}"
        partial.replace(target)
    except OSError as exc:
        partial.unlink(missing_ok=True)
        raise PaddockError(f"no se pudo guardar la descarga: {exc}") from exc
    return target, digest


def apply_upstream(runner: Runner, release: UpstreamRelease | None = None,
                   progress=None) -> tuple[Runner, UpstreamRelease]:
    """Download the newer release, pin its SHA-256 and return the new Runner."""
    release = release or check_upstream(runner)
    require(release is not None,
            f"{runner.id}: no hay una versión más nueva publicada en GitHub")
    require(release.tag != runner.release.tag,
            f"{runner.id}: ya está en {release.tag}")
    if progress is not None:
        progress(f"descargando {release.asset} ({human_size(release.size)})"
                 if release.size else f"descargando {release.asset}")
    archive, digest = _download_unverified(release.url, release.asset, progress)
    log(f"  {archive.name}: sha256 {digest}")
    new_release = replace(
        runner.release, tag=release.tag, asset=release.asset, sha256=digest,
        provider="github", url=None if runner.release.provider == "github" else runner.release.url)
    updated = replace(runner, release=new_release)
    pins = read_pins()
    pins[runner.id] = updated
    write_pins(pins)
    return updated, release
