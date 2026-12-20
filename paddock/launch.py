"""Build the command, environment and working directory for a runner."""

from __future__ import annotations

import os
import shutil
import signal
import subprocess
from datetime import datetime
from pathlib import Path

from . import runtime, settings
from .model import Installed, Runner
from .util import PaddockError, cache_root, data_root, require


LOG_ROTATE_BYTES = 5 << 20


def _prepare_log(runner_id: str) -> Path:
    """Return the launch log path, rotating it first if it grew too large."""
    log_path = launch_log_path(runner_id)
    log_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        if log_path.is_file() and log_path.stat().st_size > LOG_ROTATE_BYTES:
            log_path.replace(log_path.with_name(log_path.name + ".1"))
    except OSError:
        pass
    return log_path


def _start_log(runner_id: str, argv: list[str]) -> Path:
    try:
        log_path = _prepare_log(runner_id)
        with open(log_path, "ab", buffering=0) as handle:
            handle.write(
                f"\n=== {datetime.now().isoformat(timespec='seconds')} "
                f"{' '.join(argv)}\n".encode()
            )
    except OSError as exc:
        raise PaddockError(
            f"{runner_id}: no se pudo abrir el registro de lanzamiento: {exc}"
        ) from exc
    return log_path


def _signal_group(pid: int, sig: int) -> bool:
    killpg = getattr(os, "killpg", None)
    if killpg is None:
        return False
    try:
        killpg(pid, sig)
        return True
    except (ProcessLookupError, PermissionError, OSError):
        return False


def _terminate_process(process: subprocess.Popen, grace: float = 5.0) -> None:
    """Stop a freshly spawned process group after a failed bookkeeping step."""
    if process.poll() is not None:
        return
    if not _signal_group(process.pid, signal.SIGTERM):
        try:
            process.terminate()
        except OSError:
            pass
    try:
        process.wait(timeout=grace)
        return
    except subprocess.TimeoutExpired:
        pass
    if not _signal_group(process.pid, signal.SIGKILL):
        try:
            process.kill()
        except OSError:
            pass
    try:
        process.wait(timeout=2.0)
    except (subprocess.TimeoutExpired, OSError):
        pass


def _mapping(runner: Runner, info: Installed) -> dict[str, str]:
    return {
        "{dir}": str(info.path),
        "{home}": str(Path.home()),
        "{data}": str(data_root() / "data" / runner.id),
        "{cache}": str(cache_root() / runner.id),
    }


def _expand(text: str, mapping: dict[str, str]) -> str:
    for key, value in mapping.items():
        text = text.replace(key, value)
    return text


def missing_requires(runner: Runner) -> list[str]:
    return [name for name in runner.requires if shutil.which(name) is None]


def runner_options(runner: Runner) -> dict:
    return settings.runner_options(runner.id)


def build_game_args(runner: Runner, *, exe: Path | str | None = None,
                    console: str | None = None, extra: list[str] | None = None,
                    setup: bool = False) -> list[str]:
    """Arguments for a runner launched from the game library."""
    args: list[str] = []
    if runner.game_arg and exe:
        game = Path(exe).expanduser()
        require(game.is_file(), f"no existe el ejecutable del juego: {game}")
        args.append(str(game))
    if console and runner.console_arg:
        if runner.consoles and console not in runner.consoles:
            raise PaddockError(
                f"{runner.id}: consola desconocida {console!r} "
                f"(válidas: {', '.join(runner.consoles)})")
        args += [runner.console_arg, console]
    if setup and runner.setup_arg:
        args.append(runner.setup_arg)
    args += list(extra or [])
    args += runner_options(runner)["args"]
    return args


def _apply_wrappers(argv: list[str], env: dict[str, str], *,
                    gamescope: bool = False,
                    mangohud: bool = False) -> list[str]:
    if mangohud:
        env["MANGOHUD"] = "1"
    if gamescope:
        binary = shutil.which("gamescope")
        require(binary is not None,
                "gamescope no está instalado (Arch/CachyOS: sudo pacman -S gamescope)")
        argv = [binary, "--", *argv]
    return argv


def build_command(runner: Runner, info: Installed, args: list[str] | None = None,
                  tool: str | None = None,
                  extra_env: dict[str, str] | None = None, *,
                  gamescope: bool = False,
                  mangohud: bool = False) -> tuple[list[str], dict[str, str], Path]:
    """Return (argv, env, cwd). Never executes anything."""
    require(runner.runnable, f"{runner.id} has no launch command (install-only)")
    require(info is not None, f"{runner.id} is not installed")
    launch = runner.launch
    assert launch is not None
    missing = missing_requires(runner)
    require(not missing,
            f"{runner.id} needs these commands in PATH: {', '.join(missing)}")
    mapping = _mapping(runner, info)
    args = list(args or [])
    options = runner_options(runner)

    argv = [_expand(part, mapping) for part in launch.argv]
    env = dict(os.environ)
    for key, value in launch.env.items():
        env[key] = _expand(value, mapping)
    for key, value in options["env"].items():
        env[str(key)] = _expand(str(value), mapping)
    for key, value in (extra_env or {}).items():
        env[str(key)] = _expand(str(value), mapping)
    env["PADDOCK_RUNNER"] = runner.id
    env["PADDOCK_RUNNER_VERSION"] = info.version

    first = argv[0]
    if launch.backend == "windows":
        candidate = Path(first) if os.path.isabs(first) else info.path / first
        require(candidate.is_file(), f"{runner.id}: executable not found: {candidate}")
        tool = tool or options["tool"] or shutil.which("umu-run") or shutil.which("wine")
        require(bool(tool), "neither umu-run nor wine is installed")
        if os.path.basename(tool) == "umu-run":
            env.setdefault("GAMEID", f"paddock-{runner.id}")
            env.setdefault("WINEPREFIX", str(data_root() / "prefixes" / runner.id))
        argv = [tool, str(candidate), *argv[1:], *args]
    else:
        if first.startswith("./") or "/" in first:
            candidate = Path(first) if os.path.isabs(first) else info.path / first
            require(candidate.is_file(), f"{runner.id}: executable not found: {candidate}")
            require(os.access(candidate, os.X_OK),
                    f"{runner.id}: not executable: {candidate} (chmod +x it)")
            argv[0] = str(candidate)
        elif (info.path / first).is_file():
            candidate = info.path / first
            require(os.access(candidate, os.X_OK),
                    f"{runner.id}: not executable: {candidate} (chmod +x it)")
            argv[0] = str(candidate)
        else:
            resolved = shutil.which(first)
            require(resolved is not None, f"{runner.id}: command not found: {first}")
            argv[0] = resolved
        argv = [*argv, *args]

    argv = _apply_wrappers(argv, env, gamescope=gamescope, mangohud=mangohud)
    return argv, env, info.path


def launch(runner: Runner, info: Installed, args: list[str] | None = None,
           tool: str | None = None, *, game_id: str | None = None,
           game_name: str | None = None, extra_env: dict[str, str] | None = None,
           gamescope: bool = False, mangohud: bool = False) -> None:
    tag = runtime.new_tag()
    env_extra = dict(extra_env or {})
    env_extra[runtime.TREE_ENV] = tag
    argv, env, cwd = build_command(runner, info, args, tool, env_extra,
                                   gamescope=gamescope, mangohud=mangohud)
    log_path = _start_log(runner.id, argv)
    try:
        runtime.record_run(tag=tag, runner_id=runner.id, version=info.version,
                           pid=os.getpid(), command=argv, log=log_path,
                           game_id=game_id, game_name=game_name)
    except OSError as exc:
        raise PaddockError(
            f"{runner.id}: no se pudo registrar la ejecución: {exc}"
        ) from exc
    try:
        os.chdir(cwd)
        os.execvpe(argv[0], argv, env)
    except OSError as exc:
        try:
            runtime.record_path(tag).unlink(missing_ok=True)
        except OSError:
            pass
        raise PaddockError(f"{runner.id}: no se pudo lanzar {argv[0]}: {exc}") from exc


def launch_log_path(runner_id: str) -> Path:
    return cache_root() / runner_id / "launch.log"


def spawn(runner: Runner, info: Installed, args: list[str] | None = None,
          tool: str | None = None, *, game_id: str | None = None,
          game_name: str | None = None, extra_env: dict[str, str] | None = None,
          gamescope: bool = False, mangohud: bool = False,
          inherit_stdio: bool = False) -> subprocess.Popen:
    """Start a runner without replacing the current process.

    stdout/stderr go to ``~/.cache/paddock/<id>/launch.log`` so a graphical
    session keeps a trace of what the runner printed. The run is tagged with
    ``PADDOCK_TREE`` and recorded so Paddock can show and stop it.
    """
    tag = runtime.new_tag()
    env_extra = dict(extra_env or {})
    env_extra[runtime.TREE_ENV] = tag
    argv, env, cwd = build_command(runner, info, args, tool, env_extra,
                                   gamescope=gamescope, mangohud=mangohud)
    log_path = _start_log(runner.id, argv)
    try:
        if inherit_stdio:
            process = subprocess.Popen(
                argv, env=env, cwd=cwd,
                stdin=None, stdout=None, stderr=None,
                start_new_session=False,
            )
        else:
            try:
                handle = open(log_path, "ab", buffering=0)
            except OSError as exc:
                raise PaddockError(
                    f"{runner.id}: no se pudo abrir el registro de lanzamiento: {exc}"
                ) from exc
            with handle:
                process = subprocess.Popen(
                    argv, env=env, cwd=cwd,
                    stdin=subprocess.DEVNULL, stdout=handle, stderr=subprocess.STDOUT,
                    start_new_session=True,
                )
    except OSError as exc:
        raise PaddockError(f"{runner.id}: no se pudo lanzar {argv[0]}: {exc}") from exc
    try:
        record = runtime.record_run(
            tag=tag, runner_id=runner.id, version=info.version, pid=process.pid,
            command=argv, log=log_path, game_id=game_id, game_name=game_name)
    except BaseException as exc:
        _terminate_process(process)
        if isinstance(exc, PaddockError):
            raise
        if isinstance(exc, OSError):
            raise PaddockError(
                f"{runner.id}: no se pudo registrar la ejecución: {exc}"
            ) from exc
        raise
    process.paddock_run = record  # type: ignore[attr-defined]
    return process
