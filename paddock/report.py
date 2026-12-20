"""Sanitized diagnostic report for bug reports and support.

Collects hardware, checks, catalog/runners, game library, active runs, recent
play history and the tail of each runner's launch log into one text file.
Home directory paths are shortened to ``~`` and environment *values* are never
included (only variable names).
"""

from __future__ import annotations

import os
import platform
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from . import __version__, covers, detect, games, runtime, settings, upstream
from .health import checks
from .install import list_installed, verify
from .launch import launch_log_path, runner_options
from .model import Runner
from .util import PaddockError, cache_root, config_root, data_root

_LOG_LINES = 60
_HISTORY_LINES = 12
_SENSITIVE_QUERY_HINTS = (
    "token", "secret", "password", "passwd", "pwd", "pass", "key", "auth",
    "sig", "credential", "session", "jwt",
)


def _clean(value: object, home: str) -> str:
    text = str(value)
    if home:
        text = text.replace(home, "~")
    return text


def _sensitive_query_key(key: str) -> bool:
    lowered = key.lower()
    return any(hint in lowered for hint in _SENSITIVE_QUERY_HINTS)


def _redact_query(query: str) -> str:
    if not query:
        return ""
    try:
        pairs = parse_qsl(query, keep_blank_values=True)
    except ValueError:
        return "***"
    if not pairs:
        return "***"
    redacted = [
        (key, "***" if _sensitive_query_key(key) else value)
        for key, value in pairs
    ]
    return urlencode(redacted, doseq=True, safe="*")


def _redact_url(value: object) -> str:
    """Hide credentials and sensitive query values from a URL for reports."""
    text = str(value)
    try:
        parts = urlsplit(text)
    except ValueError:
        return text
    if not parts.scheme or not parts.netloc:
        return text
    netloc = parts.netloc
    if "@" in netloc:
        netloc = "***@" + netloc.rsplit("@", 1)[1]
    query = _redact_query(parts.query) if parts.query else ""
    fragment = parts.fragment
    if fragment:
        if "=" in fragment:
            fragment = _redact_query(fragment)
        elif any(hint in fragment.lower() for hint in _SENSITIVE_QUERY_HINTS):
            fragment = "***"
    try:
        return urlunsplit((parts.scheme, netloc, parts.path, query, fragment))
    except ValueError:
        return "***"


def _tail(path: Path, lines: int, home: str) -> list[str]:
    if not path.is_file():
        return []
    try:
        content = path.read_text(encoding="utf-8", errors="replace")
    except OSError as exc:
        return [f"(no se pudo leer {_clean(path, home)}: {exc})"]
    return [_clean(line, home) for line in content.splitlines()[-lines:]]


def collect(runners: dict[str, Runner]) -> list[str]:
    home = str(Path.home())
    out: list[str] = []

    def add(line: str = "") -> None:
        out.append(_clean(line, home))

    add("Paddock diagnostic report")
    add("==========================")
    add(f"Paddock:   {__version__}")
    add(f"Fecha UTC: {datetime.now(timezone.utc).isoformat(timespec='seconds')}")
    add(f"Python:    {sys.version.split()[0]} ({platform.platform()})")
    add(f"Sesión:    {os.environ.get('XDG_SESSION_TYPE', '?')} "
        f"WAYLAND_DISPLAY={bool(os.environ.get('WAYLAND_DISPLAY'))} "
        f"DISPLAY={bool(os.environ.get('DISPLAY'))}")
    add()

    hardware = detect.detect()
    add("[Hardware]")
    for key, value in hardware.to_dict().items():
        if key == "tools":
            value = ", ".join(f"{k}={_clean(v, home)}" for k, v in value.items())
        add(f"  {key}: {value}")
    add()

    add("[Comprobaciones]")
    for check in checks(hardware, runners):
        add(f"  {'OK   ' if check.ok else 'AVISO'} {check.label}")
    add()

    installed = list_installed()
    add("[Catálogo y runners]")
    add(f"  catálogo incluido: {_clean(Path(__file__).parent / 'data' / 'catalog.toml', home)}")
    remote = upstream.remote_catalog_path()
    pins = upstream.pins_path()
    add(f"  catálogo remoto: {'sí (' + _clean(remote, home) + ')' if remote.is_file() else 'no'}")
    add(f"  fijaciones propias: {'sí (' + _clean(pins, home) + ')' if pins.is_file() else 'no'}")
    add(f"  URL remota: {_redact_url(settings.catalog_url())}")
    for runner_id in sorted(runners):
        runner = runners[runner_id]
        info = installed.get(runner_id)
        accepted = settings.license_accepted(runner.id, runner.license)
        options = runner_options(runner)
        line = (f"  - {runner.id}: soporte={runner.support} "
                f"pin={runner.release.tag or 'latest'} sha256={runner.release.sha256[:16]}… "
                f"licencia={runner.license}{' aceptada' if accepted else ' pendiente'} "
                f"instalado={info.version if info else 'no'}")
        add(line)
        if info is not None:
            problems = verify(runner_id)
            add(f"      integridad: {'OK' if not problems else f'{len(problems)} problema(s)'}"
                + (f" ({', '.join(problems[:5])})" if problems else ""))
        prepared = settings.prepared(runner.id)
        if runner.setup_arg:
            add(f"      preparación: "
                + (f"{prepared['version']} ({prepared['at']})" if prepared else "pendiente"))
        add(f"      opciones: args={options['args']} "
            f"env_keys={sorted(options['env'])} tool={options['tool'] or 'auto'}")
    add()

    add("[Biblioteca de juegos]")
    library = games.list_games()
    if not library:
        add("  (vacía)")
    for game in library:
        add(f"  - {game.id}: {game.name!r}")
        add(f"      carpeta: {game.path}")
        add(f"      ejecutable: {game.exe}")
        add(f"      runner={game.runner or 'auto'} consola={game.console or 'auto'} "
            f"args={list(game.args)} env_keys={sorted(game.env)}")
        add(f"      portada={'sí' if covers.cover_path(game) else 'no'} "
            f"jugado={game.last_played or 'nunca'} veces={game.runs}")
        stats = runtime.play_stats(game_id=game.id)
        add(f"      sesiones={stats['sessions']} tiempo={stats['seconds']}s")
    add()

    add("[Ejecuciones activas]")
    active = runtime.active_runs()
    if not active:
        add("  (ninguna)")
    for run in active:
        record = run.record
        add(f"  - tag={record.tag} runner={record.runner_id} {record.version} "
            f"juego={record.game_name or record.game_id or '-'} "
            f"procesos={len(run.pids)} memoria={run.memory_bytes} "
            f"inicio={record.started}")
        add(f"      comando: {' '.join(record.command)}")
    add()

    add("[Historial reciente]")
    history = runtime.list_history(limit=_HISTORY_LINES)
    if not history:
        add("  (vacío)")
    for entry in history:
        add(f"  - {entry.get('started')} → {entry.get('ended')} "
            f"({entry.get('seconds')}s) runner={entry.get('runner')} "
            f"juego={entry.get('game_name') or entry.get('game_id') or '-'}")
    print_section = "[Registros (últimas líneas)]"
    add(print_section)
    any_log = False
    for runner_id in sorted(set(runners) | set(installed)):
        log_path = launch_log_path(runner_id)
        if not log_path.is_file():
            continue
        any_log = True
        add(f"  --- {runner_id} ({_clean(log_path, home)}) ---")
        for line in _tail(log_path, _LOG_LINES, home):
            add(f"  {line}")
    if not any_log:
        add("  (no hay registros)")
    add()

    add("[Rutas]")
    add(f"  datos:    {_clean(data_root(), home)}")
    add(f"  caché:    {_clean(cache_root(), home)}")
    add(f"  config:   {_clean(config_root(), home)}")
    add(f"  historial: {_clean(runtime.history_path(), home)}")
    return out


def render_text(runners: dict[str, Runner]) -> str:
    return "\n".join(collect(runners)) + "\n"


def default_path() -> Path:
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    return cache_root() / f"diagnostico-{stamp}.txt"


def write_report(runners: dict[str, Runner], output: Path | None = None) -> Path:
    target = Path(output).expanduser() if output else default_path()
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(render_text(runners), encoding="utf-8")
    except OSError as exc:
        raise PaddockError(f"no se pudo escribir el informe en {target}: {exc}") from exc
    return target
