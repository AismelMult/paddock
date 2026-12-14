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
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path

from .util import cache_root, is_relative_to

TREE_ENV = "PADDOCK_TREE"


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
    )
    directory = runs_dir()
    directory.mkdir(parents=True, exist_ok=True)
    path = record_path(tag)
    path.write_text(json.dumps({
        "tag": run.tag, "runner": run.runner_id, "version": run.version,
        "pid": run.pid, "started": run.started, "command": list(run.command),
        "log": str(run.log), "game_id": run.game_id, "game_name": run.game_name,
    }, indent=2) + "\n", encoding="utf-8")
    return run


def _load_record(path: Path) -> Run | None:
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
        return Run(
            tag=str(doc["tag"]), runner_id=str(doc["runner"]),
            version=str(doc.get("version", "")), pid=int(doc["pid"]),
            started=str(doc.get("started", "")),
            command=tuple(str(c) for c in doc.get("command", [])),
            log=Path(str(doc.get("log", ""))),
            game_id=doc.get("game_id"), game_name=doc.get("game_name"),
        )
    except (OSError, KeyError, ValueError, TypeError, json.JSONDecodeError):
        return None


def _proc_state(pid: int) -> str:
    try:
        text = Path(f"/proc/{pid}/stat").read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    # comm may contain spaces/parentheses: field 3 starts after the last ')'
    tail = text.rsplit(")", 1)[-1].split()
    return tail[0] if tail else ""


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


def members(tag: str, leader: int | None = None) -> tuple[int, ...]:
    """Every process in the run: tagged processes plus all their descendants."""
    roots = _tagged_pids(tag)
    table = _proc_table()
    if leader is not None and leader in table:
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


def active_runs(cleanup: bool = True) -> list[ActiveRun]:
    directory = runs_dir()
    if not directory.is_dir():
        return []
    result: list[ActiveRun] = []
    for path in sorted(directory.glob("*.json")):
        record = _load_record(path)
        if record is None:
            if cleanup:
                path.unlink(missing_ok=True)
            continue
        pids = members(record.tag, record.pid)
        if not pids:
            if cleanup:
                path.unlink(missing_ok=True)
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
        record, pids = run, members(run.tag, run.pid)
    else:
        path = record_path(run)
        loaded = _load_record(path)
        if loaded is None:
            return False
        record = loaded
        pids = members(record.tag, record.pid)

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
        if _pid_alive(pid):
            _signal(pid, signal.SIGKILL)
    _signal_group(record.pid, signal.SIGKILL)
    for pid in pids:
        if _pid_alive(pid) and pid != os.getpid():
            _signal(pid, signal.SIGKILL)
    deadline = time.monotonic() + 2.0
    while time.monotonic() < deadline and any(_pid_alive(pid) for pid in pids):
        time.sleep(0.05)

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
    try:
        text = Path(path).read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""
    return "\n".join(text.splitlines()[-lines:])


def is_inside_cache(path: Path) -> bool:
    return is_relative_to(Path(path), cache_root())
