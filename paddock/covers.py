"""Fetch and store game cover art.

Order of preference when looking for a cover:

1. an image already sitting in the game folder (``cover.jpg``, ``folder.png``…)
2. Steam's public store API (matches the name strictly to avoid wrong games)
3. Wikipedia's page image (portrait box art, works for games not on Steam)
4. nothing: the hub draws a neutral placeholder

Only PNG, JPEG, WebP and GIF payloads are accepted (checked by magic bytes).
"""

from __future__ import annotations

import difflib
import json
import os
import re
import tempfile
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path

from . import games
from .model import Runner
from .util import USER_AGENT, cache_root, require

_UA = {"User-Agent": USER_AGENT}
_LOCAL_NAMES = (
    "cover.png", "cover.jpg", "cover.jpeg", "cover.webp",
    "folder.png", "folder.jpg", "folder.jpeg", "folder.webp",
    "poster.png", "poster.jpg", "poster.webp",
    "boxart.png", "boxart.jpg", "boxart.webp",
    "capsule.png", "capsule.jpg", "header.jpg",
)
_MAX_BYTES = 15 << 20


def _ext_for(data: bytes) -> str | None:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    if data[:6] in (b"GIF87a", b"GIF89a"):
        return "gif"
    return None


def _download(url: str, timeout: float = 20.0) -> bytes | None:
    try:
        request = urllib.request.Request(url, headers=_UA)
        with urllib.request.urlopen(request, timeout=timeout) as response:
            data = response.read(_MAX_BYTES + 1)
    except (OSError, ValueError) as exc:
        return None
    if not data or len(data) > _MAX_BYTES:
        return None
    return data


def _json(url: str, timeout: float = 12.0) -> dict | None:
    data = _download(url, timeout=timeout)
    if not data:
        return None
    try:
        document = json.loads(data.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None
    return document if isinstance(document, dict) else None


def normalize_title(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    text = text.lower()
    text = re.sub(r"\b(the|a|an|of|and|edition|definitive|remastered|remake)\b", " ", text)
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def title_match(wanted: str, got: str) -> bool:
    a, b = normalize_title(wanted), normalize_title(got)
    if not a or not b:
        return False
    if a == b:
        return True
    ta, tb = a.split(), b.split()
    shorter, longer = (ta, tb) if len(ta) <= len(tb) else (tb, ta)
    if len(shorter) >= 2 and shorter == longer[:len(shorter)]:
        return True
    return difflib.SequenceMatcher(None, a, b).ratio() >= 0.9


def local_cover(folder: Path) -> Path | None:
    folder = Path(folder)
    for directory in (folder, folder / "game"):
        for name in _LOCAL_NAMES:
            candidate = directory / name
            if candidate.is_file():
                try:
                    data = candidate.read_bytes()[:512]
                except OSError:
                    continue
                if _ext_for(data):
                    return candidate
    return None


def cover_path(game: games.Game) -> Path | None:
    if not game.cover:
        return None
    path = games.covers_dir() / game.cover
    return path if path.is_file() else None


def save_cover(game: games.Game, data: bytes) -> Path:
    ext = _ext_for(data)
    require(ext is not None, "la imagen no es PNG, JPEG, WebP ni GIF")
    directory = games.covers_dir()
    directory.mkdir(parents=True, exist_ok=True)
    filename = f"{game.id}.{ext}"
    target = directory / filename
    _write_atomic(target, data)
    for other in directory.glob(f"{game.id}.*"):
        if other != target:
            other.unlink(missing_ok=True)
    games.update_game(game.id, cover=filename)
    return target


def _write_atomic(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = tempfile.NamedTemporaryFile(
        "wb", dir=path.parent, prefix=".covers-", delete=False)
    try:
        with handle:
            handle.write(data)
        os.replace(handle.name, path)
    except OSError:
        Path(handle.name).unlink(missing_ok=True)
        raise


def set_cover_from_file(game: games.Game, path: str | Path) -> Path:
    source = Path(path).expanduser()
    require(source.is_file(), f"no existe la imagen: {source}")
    # No cargar en memoria un archivo enorme por error: mismo límite que la descarga.
    with open(source, "rb") as handle:
        data = handle.read(_MAX_BYTES + 1)
    require(len(data) <= _MAX_BYTES, f"la imagen es demasiado grande (máximo {_MAX_BYTES >> 20} MB)")
    return save_cover(game, data)


def set_cover_from_url(game: games.Game, url: str) -> Path:
    parsed = urllib.parse.urlparse(url)
    require(parsed.scheme in {"http", "https"}, "la URL debe empezar por http(s)")
    data = _download(url)
    require(data is not None, f"no se pudo descargar la portada: {url}")
    return save_cover(game, data)


def _steam_cover(name: str) -> bytes | None:
    query = urllib.parse.urlencode({"term": name, "cc": "US", "l": "english"})
    search = _json(f"https://store.steampowered.com/api/storesearch/?{query}")
    if not search:
        return None
    for item in search.get("items", []):
        if not isinstance(item, dict):
            continue
        if not title_match(name, str(item.get("name", ""))):
            continue
        appid = item.get("id")
        if not appid:
            continue
        details = _json(
            f"https://store.steampowered.com/api/appdetails?appids={appid}&filters=basic")
        data = (details or {}).get(str(appid), {})
        if data.get("success"):
            info = data.get("data", {})
            for key in ("capsule_imagev5", "header_image", "capsule_image"):
                url = info.get(key)
                if isinstance(url, str) and url:
                    payload = _download(url)
                    if payload and _ext_for(payload):
                        return payload
        tiny = item.get("tiny_image")
        if isinstance(tiny, str) and tiny:
            payload = _download(tiny)
            if payload and _ext_for(payload):
                return payload
    return None


def _wikipedia_cover(name: str) -> bytes | None:
    search_query = urllib.parse.urlencode({
        "action": "query", "list": "search",
        "srsearch": f'intitle:"{name}" video game', "srlimit": "1", "format": "json",
    })
    result = _json(f"https://en.wikipedia.org/w/api.php?{search_query}")
    hits = ((result or {}).get("query", {}) or {}).get("search", [])
    if not hits:
        return None
    title = str(hits[0].get("title", ""))
    if not title or not title_match(name, title):
        return None

    page_query = urllib.parse.urlencode({
        "action": "query", "titles": title,
        "prop": "pageimages|images", "piprop": "thumbnail", "pithumbsize": "600",
        "imlimit": "100", "format": "json", "redirects": "1",
    })
    page = _json(f"https://en.wikipedia.org/w/api.php?{page_query}")
    pages = ((page or {}).get("query", {}) or {}).get("pages", {})
    if not pages:
        return None
    entry = next(iter(pages.values()))
    thumb = (entry.get("thumbnail") or {}).get("source")
    if isinstance(thumb, str) and thumb:
        payload = _download(thumb)
        if payload and _ext_for(payload) and len(payload) > 4096:
            return payload

    wanted = normalize_title(name)
    images = entry.get("images", [])
    matches = []
    for image in images:
        file_title = str(image.get("title", ""))
        stem = file_title[len("File:"):] if file_title.startswith("File:") else file_title
        stem = stem.rsplit(".", 1)[0]
        normalized = normalize_title(stem)
        if normalized == wanted or normalized == f"{wanted} cover":
            matches.append(file_title)
    for file_title in matches:
        info_query = urllib.parse.urlencode({
            "action": "query", "titles": file_title, "prop": "imageinfo",
            "iiprop": "url", "iiurlwidth": "600", "format": "json",
        })
        info = _json(f"https://en.wikipedia.org/w/api.php?{info_query}")
        file_pages = ((info or {}).get("query", {}) or {}).get("pages", {})
        for item in file_pages.values():
            for imageinfo in item.get("imageinfo", []):
                url = imageinfo.get("thumburl") or imageinfo.get("url")
                if isinstance(url, str) and url:
                    payload = _download(url)
                    if payload and _ext_for(payload):
                        return payload
    return None


def runner_avatar_path(runner_id: str) -> Path:
    return cache_root() / "avatars" / runner_id


def _github_owner(repo: str | None, home: str) -> str | None:
    source = repo or ""
    if not source and "github.com/" in home:
        tail = home.split("github.com/", 1)[1]
        parts = [p for p in tail.split("/") if p]
        if len(parts) >= 2:
            source = f"{parts[0]}/{parts[1]}"
    owner = source.split("/", 1)[0].strip() if source else ""
    if not owner or not re.match(r"^[A-Za-z0-9_.-]+$", owner):
        return None
    return owner


def fetch_runner_avatar(runner: Runner, timeout: float = 12.0) -> Path | None:
    """Download the GitHub owner's avatar once and cache it under ~/.cache/paddock/avatars."""
    path = runner_avatar_path(runner.id)
    if path.is_file() and path.stat().st_size > 256:
        return path
    owner = _github_owner(runner.release.repo, runner.home)
    if owner is None:
        return None
    url = f"https://github.com/{owner}.png?size=160"
    data = _download(url, timeout=timeout)
    if not data or not _ext_for(data):
        return None
    _write_atomic(path, data)
    return path


def fetch_cover(game: games.Game) -> Path | None:
    """Look for a cover and save it. Returns the stored path or None."""
    local = local_cover(game.path)
    if local is not None:
        return set_cover_from_file(game, local)

    for finder in (_steam_cover, _wikipedia_cover):
        payload = finder(game.name)
        if payload:
            return save_cover(game, payload)
    return None
