"""Load and validate the runner catalog.

The catalog is plain TOML: adding a runner is a data change, not a code
change. The bundled file lives in ``paddock/data/catalog.toml``; users can
drop extra files in ``~/.config/paddock/runners.d/*.toml`` to override or add
entries.
"""

from __future__ import annotations

import re
import tomllib
from pathlib import Path
from typing import Any

from .model import BACKENDS, SUPPORT_LEVELS, VENDORS, Launch, Release, Runner
from .util import PaddockError, config_root, require

SCHEMA_VERSION = 1
_ID_RE = re.compile(r"^[a-z0-9][a-z0-9-]{1,31}$")
_SHA_RE = re.compile(r"^[0-9a-f]{64}$")
# El tag se usa como nombre de carpeta (runners/<id>/<tag>) y el asset como
# nombre de archivo en la caché: nada de separadores, «..» ni unidades.
_TAG_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._+-]{0,63}$")
_ASSET_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$")

BUNDLED = Path(__file__).parent / "data" / "catalog.toml"


def user_catalog_paths() -> list[Path]:
    directory = config_root() / "runners.d"
    if not directory.is_dir():
        return []
    return sorted(directory.glob("*.toml"))


def load_registry(paths: list[Path] | None = None) -> dict[str, Runner]:
    if paths is None:
        paths = [BUNDLED, *user_catalog_paths()]
    runners: dict[str, Runner] = {}
    for path in paths:
        if not path.is_file():
            continue
        for runner in _load_file(path):
            if runner.id in runners:
                runners.pop(runner.id)  # later files override earlier ones
            runners[runner.id] = runner
    require(bool(runners), "the catalog is empty")
    return runners


def _load_file(path: Path) -> list[Runner]:
    try:
        text = path.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        raise PaddockError(f"{path}: cannot read catalog: {exc}") from exc
    return parse_catalog_text(text, path)


def parse_catalog_text(text: str, origin: Path) -> list[Runner]:
    try:
        document = tomllib.loads(text)
    except tomllib.TOMLDecodeError as exc:
        raise PaddockError(f"{origin}: cannot read catalog: {exc}") from exc

    schema = document.get("schema")
    require(schema == SCHEMA_VERSION, f"{origin}: unsupported catalog schema {schema!r}")
    entries = document.get("runner")
    require(isinstance(entries, list) and entries, f"{origin}: no [[runner]] entries")

    result = []
    for entry in entries:
        result.append(_parse_runner(entry, origin))
    return result


def _parse_runner(entry: Any, path: Path) -> Runner:
    require(isinstance(entry, dict), f"{path}: runner entry must be a table")
    runner_id = str(entry.get("id", ""))
    require(bool(_ID_RE.match(runner_id)), f"{path}: invalid runner id {runner_id!r}")

    what = f"{path}: runner {runner_id}"

    release_doc = entry.get("release")
    require(isinstance(release_doc, dict), f"{what}: missing [runner.release]")
    provider = str(release_doc.get("provider", "github"))
    require(provider in {"github", "url"}, f"{what}: unknown provider {provider!r}")
    asset = str(release_doc.get("asset", ""))
    require(bool(asset), f"{what}: release.asset is required")
    require(bool(_ASSET_RE.fullmatch(asset)) and ".." not in asset,
            f"{what}: release.asset must be a plain file name")
    sha256 = str(release_doc.get("sha256", "")).lower()
    require(bool(_SHA_RE.match(sha256)), f"{what}: release.sha256 must be 64 hex chars")
    repo = release_doc.get("repo")
    tag = release_doc.get("tag")
    if tag is not None and str(tag) != "":
        require(bool(_TAG_RE.fullmatch(str(tag))) and ".." not in str(tag),
                f"{what}: release.tag must be a safe folder name")
    if provider == "github":
        require(bool(repo), f"{what}: release.repo is required for github")
    else:
        require(bool(release_doc.get("url")), f"{what}: release.url is required for url")
    strip = release_doc.get("strip_components", 0)
    require(isinstance(strip, int) and 0 <= strip <= 4,
            f"{what}: strip_components must be 0..4")

    release = Release(
        provider=provider,
        asset=asset,
        sha256=sha256,
        repo=str(repo) if repo else None,
        tag=str(tag) if tag else None,
        url=str(release_doc.get("url")) if release_doc.get("url") else None,
        strip_components=strip,
        executable=release_doc.get("executable"),
    )

    support = str(entry.get("support", "experimental"))
    require(support in SUPPORT_LEVELS, f"{what}: support must be one of {SUPPORT_LEVELS}")

    vendors = tuple(str(v) for v in entry.get("vendors", []))
    for vendor in vendors:
        require(vendor in VENDORS, f"{what}: unknown vendor {vendor!r}")

    launch_doc = entry.get("launch")
    launch = None
    if launch_doc is not None:
        require(isinstance(launch_doc, dict), f"{what}: launch must be a table")
        argv = launch_doc.get("argv", [])
        require(isinstance(argv, list) and argv and all(isinstance(a, str) for a in argv),
                f"{what}: launch.argv must be a non-empty list of strings")
        backend = str(launch_doc.get("backend", "native"))
        require(backend in BACKENDS, f"{what}: launch.backend must be one of {BACKENDS}")
        env_doc = launch_doc.get("env", {})
        require(isinstance(env_doc, dict), f"{what}: launch.env must be a table")
        launch = Launch(
            argv=tuple(argv),
            env={str(k): str(v) for k, v in env_doc.items()},
            backend=backend,
        )

    vram = entry.get("vram_min_gb", 0)
    require(isinstance(vram, int) and vram >= 0, f"{what}: vram_min_gb must be >= 0")

    priority = entry.get("priority", 0)
    require(isinstance(priority, int), f"{what}: priority must be an integer")

    game_arg = entry.get("game_arg", False)
    require(isinstance(game_arg, bool), f"{what}: game_arg must be true or false")

    console_arg = str(entry.get("console_arg", ""))
    consoles = tuple(str(c) for c in entry.get("consoles", []))
    require(bool(console_arg) == bool(consoles),
            f"{what}: console_arg and consoles go together")
    setup_arg = str(entry.get("setup_arg", ""))

    return Runner(
        id=runner_id,
        name=str(entry.get("name", runner_id)),
        summary=str(entry.get("summary", "")),
        home=str(entry.get("home", "")),
        license=str(entry.get("license", "unknown")),
        release=release,
        support=support,
        vendors=vendors,
        vram_min_gb=vram,
        priority=priority,
        game_arg=game_arg,
        console_arg=console_arg,
        consoles=consoles,
        setup_arg=setup_arg,
        notes=str(entry.get("notes", "")).strip(),
        launch=launch,
        data_dirs=tuple(str(d) for d in entry.get("data_dirs", [])),
        requires=tuple(str(r) for r in entry.get("requires", [])),
        keywords=tuple(str(k) for k in entry.get("keywords", [])),
        source=path,
    )
