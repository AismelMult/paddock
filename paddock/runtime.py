"""Track running runners and stop them cleanly.

A Wine/umu run is a tree of processes (umu-run -> pressure-vessel -> wine ->
wineserver -> game) that detaches into its own session. Every process the
runner starts inherits ``PADDOCK_TREE=<tag>`` in its environment, so scanning
``/proc/*/environ`` finds the whole tree even after wineserver daemonises.
"""

from __future__ import annotations

import json
import os
import secrets
import signal
import tempfile
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from .util import cache_root, config_root, is_relative_to

TREE_ENV = "PADDOCK_TREE"
_HISTORY_LIMIT = 500
# Un registro ilegible recién creado puede ser una escritura en curso de otro
# proceso (aunque ahora se escribe de forma atómica): no se borra ni se aparta
# hasta pasado este margen.
_RECORD_GRACE_SECONDS = 30.0


@dataclass(frozen=True)
class Run:
    tag: str
    runner_id: str
    version: str
    pid: int
    started: str
    command: tuple[str, ...]
    log: Path
    game_id: str | None = None
    game_name: str | None = None
    # Campo 22 de /proc/<pid>/stat (starttime): identifica al proceso aunque
    # el PID se reutilice más tarde por otro programa.
    starttime: int | None = None


@dataclass(frozen=True)
class ActiveRun:
    record: Run
    pids: tuple[int, ...]
    memory_bytes: int


def runs_dir() -> Path:
    return cache_root() / "runs"


def new_tag() -> str:
    return secrets.token_hex(8)


def record_path(tag: str) -> Path:
    return runs_dir() / f"{tag}.json"


def record_run(*, tag: str, runner_id: str, version: str, pid: int,
               command: list[str] | tuple[str, ...], log: Path,
               game_id: str | None = None, game_name: str | None = None) -> Run:
    run = Run(
        tag=tag, runner_id=runner_id, version=version, pid=int(pid),
        started=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        command=tuple(str(c) for c in command), log=Path(log),
        game_id=game_id, game_name=game_name,
        starttime=_proc_starttime(int(pid)),
    )
    directory = runs_dir()
    directory.mkdir(parents=True, exist_ok=True)
    path = record_path(tag)
    payload = {
        "tag": run.tag, "runner": run.runner_id, "version": run.version,
        "pid": run.pid, "started": run.started, "command": list(run.command),
        "log": str(run.log), "game_id": run.game_id, "game_name": run.game_name,
    }
    if run.starttime is not None:
        payload["starttime"] = run.starttime
    handle = tempfile.NamedTemporaryFile(
        "w", encoding="utf-8", dir=directory, prefix=f".{tag}-",
        suffix=".json.tmp", delete=False)
    temp_name = handle.name
    try:
        with handle:
            handle.write(json.dumps(payload, indent=2) + "\n")
        os.replace(temp_name, path)
    except BaseException:
        try:
            Path(temp_name).unlink(missing_ok=True)
        except OSError:
            pass
        raise
    return run


def _load_record(path: Path) -> Run | None:
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        starttime = doc.get("starttime")
        return Run(
            tag=str(doc["tag"]), runner_id=str(doc["runner"]),
            version=str(doc.get("version", "")), pid=int(doc["pid"]),
            started=str(doc.get("started", "")),
            command=tuple(str(c) for c in doc.get("command", [])),
            log=Path(str(doc.get("log", ""))),
            game_id=doc.get("game_id"), game_name=doc.get("game_name"),
            starttime=int(starttime) if starttime is not None else None,
        )
    except (OSError, KeyError, ValueError, TypeError, json.JSONDecodeError):
        return None


def _proc_stat_fields(pid: int) -> list[str]:
    try:
        text = Path(f"/proc/{pid}/stat").read_text(encoding="utf-8", errors="replace")
    except OSError:
        return []
    # comm puede contener espacios/paréntesis: los campos empiezan tras el último ')'
    return text.rsplit(")", 1)[-1].split()


def _proc_state(pid: int) -> str:
    tail = _proc_stat_fields(pid)
    return tail[0] if tail else ""


def _proc_starttime(pid: int) -> int | None:
    tail = _proc_stat_fields(pid)
    # tail[0] es el campo 3 (state); el campo 22 (starttime) es tail[19].
    if len(tail) > 19:
        try:
            return int(tail[19])
        except ValueError:
            return None
    return None


def _pid_alive(pid: int) -> bool:
    state = _proc_state(pid)
    return bool(state) and state != "Z"


def _proc_table() -> dict[int, int]:
    """ppid for every live process."""
    table: dict[int, int] = {}
    proc = Path("/proc")
    try:
        entries = list(proc.iterdir())
    except OSError:
        return table
    for entry in entries:
        if not entry.name.isdigit():
            continue
        try:
            text = (entry / "stat").read_text(encoding="utf-8", errors="replace")
            tail = text.rsplit(")", 1)[-1].split()
            table[int(entry.name)] = int(tail[1])
        except (OSError, IndexError, ValueError):
            continue
    return table


def _tagged_pids(tag: str) -> set[int]:
    needle = f"{TREE_ENV}={tag}".encode()
    found: set[int] = set()
    proc = Path("/proc")
    try:
        entries = list(proc.iterdir())
    except OSError:
        return found
    for entry in entries:
        if not entry.name.isdigit():
            continue
        try:
            environ = (entry / "environ").read_bytes()
        except OSError:
            continue
        if needle in environ.split(b"\0"):
            found.add(int(entry.name))
    return found


def members(tag: str, leader: int | None = None,
            leader_starttime: int | None = None) -> tuple[int, ...]:
    """Every process in the run: tagged processes plus all their descendants."""
    roots = _tagged_pids(tag)
    table = _proc_table()
    if leader is not None and leader in table:
        # Solo se añade el líder si su starttime coincide con el del registro
        # (o si el registro es antiguo y no lo guardó): un PID reutilizado por
        # otro programa no debe entrar en el árbol de la ejecución.
        if leader_starttime is None or _proc_starttime(leader) == leader_starttime:
            roots.add(leader)
    children: dict[int, list[int]] = {}
    for pid, ppid in table.items():
        children.setdefault(ppid, []).append(pid)
    seen: set[int] = set()
    stack = list(roots)
    while stack:
        pid = stack.pop()
        if pid in seen or pid not in table:
            continue
        seen.add(pid)
        stack.extend(children.get(pid, ()))
    return tuple(sorted(pid for pid in seen if _pid_alive(pid)))


def memory_bytes(pids: tuple[int, ...] | list[int]) -> int:
    total = 0
    for pid in pids:
        try:
            for line in Path(f"/proc/{pid}/status").read_text(
                    encoding="utf-8", errors="replace").splitlines():
                if line.startswith("VmRSS:"):
                    total += int(line.split()[1]) * 1024
                    break
        except (OSError, ValueError):
            continue
    return total


def history_path() -> Path:
    return config_root() / "history.json"


def _quarantine_record(path: Path) -> None:
    try:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        path.replace(path.with_name(f"{path.name}.corrupt-{stamp}"))
    except OSError:
        pass


def _quarantine_history(path: Path) -> None:
    try:
        stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
        path.replace(path.with_name(f"{path.name}.corrupt-{stamp}"))
    except OSError:
        pass


def _load_history() -> list[dict]:
    path = history_path()
    if not path.is_file():
        return []
    try:
        raw = path.read_text(encoding="utf-8")
    except OSError:
        return []
    try:
        document = json.loads(raw)
    except (json.JSONDecodeError, ValueError):
        _quarantine_history(path)
        return []
    entries = document.get("entries", []) if isinstance(document, dict) else []
    if not isinstance(entries, list):
        return []
    return [e for e in entries if isinstance(e, dict)]


def _save_history(entries: list[dict]) -> None:
    path = history_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = tempfile.NamedTemporaryFile(
        "w", encoding="utf-8", dir=path.parent, prefix=".history-", delete=False)
    try:
        with handle:
            handle.write(json.dumps({"version": 1, "entries": entries},
                                    indent=2, ensure_ascii=False) + "\n")
        os.replace(handle.name, path)
    except OSError:
        Path(handle.name).unlink(missing_ok=True)


def _parse_iso(text: str) -> datetime | None:
    try:
        moment = datetime.fromisoformat(text)
    except (ValueError, TypeError):
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=timezone.utc)
    return moment


def _estimated_end(record: Run, ended: datetime | None) -> datetime:
    if ended is not None:
        return ended
    started = _parse_iso(record.started)
    try:
        mtime = record.log.stat().st_mtime
        candidate = datetime.fromtimestamp(mtime, tz=timezone.utc)
        if started is None or candidate >= started:
            return candidate
    except OSError:
        pass
    # Sin log legible no se inventa una duración hasta «ahora» (podrían ser
    # horas o días): se asume duración 0 desde el inicio.
    return started or datetime.now(timezone.utc)


def record_history(record: Run, ended: datetime | None = None) -> dict | None:
    """Append a finished run to the play history (best effort)."""
    started = _parse_iso(record.started)
    if started is None:
        return None
    end = _estimated_end(record, ended)
    seconds = max(0, int(round((end - started).total_seconds())))
    entry = {
        "tag": record.tag, "runner": record.runner_id, "version": record.version,
        "game_id": record.game_id, "game_name": record.game_name,
        "started": started.isoformat(timespec="seconds"),
        "ended": end.isoformat(timespec="seconds"),
        "seconds": seconds, "log": str(record.log),
    }
    entries = _load_history()
    # Deduplicar por tag: si dos procesos limpian el mismo registro muerto, la
    # sesión no debe aparecer dos veces en el historial.
    if any(e.get("tag") == record.tag for e in entries):
        return None
    entries.append(entry)
    if len(entries) > _HISTORY_LIMIT:
        entries = entries[-_HISTORY_LIMIT:]
    _save_history(entries)
    return entry


def list_history(limit: int = 50, *, game_id: str | None = None,
                 runner_id: str | None = None) -> list[dict]:
    entries = _load_history()
    if game_id is not None:
        entries = [e for e in entries if e.get("game_id") == game_id]
    if runner_id is not None:
        entries = [e for e in entries if e.get("runner") == runner_id]
    return list(reversed(entries))[:max(0, limit)]


def play_stats(*, game_id: str | None = None, runner_id: str | None = None) -> dict:
    entries = list_history(limit=_HISTORY_LIMIT + 100, game_id=game_id,
                           runner_id=runner_id)
    return {
        "sessions": len(entries),
        "seconds": sum(int(e.get("seconds", 0) or 0) for e in entries),
        "last": entries[0].get("ended") if entries else None,
    }


def active_runs(cleanup: bool = True) -> list[ActiveRun]:
    directory = runs_dir()
    if not directory.is_dir():
        return []
    result: list[ActiveRun] = []
    for path in sorted(directory.glob("*.json")):
        record = _load_record(path)
        if record is None:
            if cleanup:
                try:
                    age = time.time() - path.stat().st_mtime
                except OSError:
                    continue
                if age >= _RECORD_GRACE_SECONDS:
                    _quarantine_record(path)
            continue
        pids = members(record.tag, record.pid, record.starttime)
        if not pids:
            if cleanup:
                # Reclamar el archivo con un rename atómico: si dos procesos
                # limpian a la vez, solo uno escribe el historial.
                claimed = path.with_name(path.name + ".processing")
                try:
                    path.rename(claimed)
                except OSError:
                    continue
                try:
                    record_history(record)
                finally:
                    claimed.unlink(missing_ok=True)
            continue
        result.append(ActiveRun(record=record, pids=pids,
                                memory_bytes=memory_bytes(pids)))
    return result


def running_for(runner_id: str) -> list[ActiveRun]:
    return [run for run in active_runs() if run.record.runner_id == runner_id]


def _signal(pid: int, sig: int) -> None:
    try:
        os.kill(pid, sig)
    except (ProcessLookupError, PermissionError):
        pass


def _signal_group(leader: int, sig: int) -> None:
    try:
        os.killpg(leader, sig)
    except (ProcessLookupError, PermissionError):
        pass


def stop_run(run: ActiveRun | Run | str, grace: float = 8.0) -> bool:
    if isinstance(run, ActiveRun):
        record, pids = run.record, run.pids
    elif isinstance(run, Run):
        record, pids = run, members(run.tag, run.pid, run.starttime)
    else:
        path = record_path(run)
        loaded = _load_record(path)
        if loaded is None:
            return False
        record = loaded
        pids = members(record.tag, record.pid, record.starttime)

    if not pids:
        record_path(record.tag).unlink(missing_ok=True)
        return False

    # Politely first: the game window gets a chance to save and exit, and the
    # whole process group (wineserver included) receives SIGTERM.
    _signal_group(record.pid, signal.SIGTERM)
    for pid in pids:
        _signal(pid, signal.SIGTERM)

    deadline = time.monotonic() + max(0.0, grace)
    while time.monotonic() < deadline:
        if not any(_pid_alive(pid) for pid in pids) and not _pid_alive(record.pid):
            break
        time.sleep(0.1)

    for pid in pids:
        if _pid_alive(pid) and pid != os.getpid():
            _signal(pid, signal.SIGKILL)
    _signal_group(record.pid, signal.SIGKILL)
    deadline = time.monotonic() + 2.0
    while time.monotonic() < deadline and any(_pid_alive(pid) for pid in pids):
        time.sleep(0.05)

    record_history(record, ended=datetime.now(timezone.utc))
    record_path(record.tag).unlink(missing_ok=True)
    return True


def stop_runner(runner_id: str, grace: float = 8.0) -> int:
    stopped = 0
    for run in running_for(runner_id):
        if stop_run(run, grace=grace):
            stopped += 1
    return stopped


def stop_all(grace: float = 8.0) -> int:
    return sum(1 for run in active_runs() if stop_run(run, grace=grace))


def tail_log(path: Path, lines: int = 40) -> str:
    if lines <= 0:
        return ""
    try:
        text = Path(path).read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    return "\n".join(text.splitlines()[-lines:])


def is_inside_cache(path: Path) -> bool:
    return is_relative_to(Path(path), cache_root())
