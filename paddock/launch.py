"""Build the command, environment and working directory for a runner."""

from __future__ import annotations

import os
import shutil
from pathlib import Path

from .model import Installed, Runner
from .util import PaddockError, cache_root, data_root, require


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


def build_command(runner: Runner, info: Installed, args: list[str] | None = None,
                  tool: str | None = None) -> tuple[list[str], dict[str, str], Path]:
    """Return (argv, env, cwd). Never executes anything."""
    require(runner.runnable, f"{runner.id} has no launch command (install-only)")
    launch = runner.launch
    assert launch is not None
    missing = missing_requires(runner)
    require(not missing,
            f"{runner.id} needs these commands in PATH: {', '.join(missing)}")
    mapping = _mapping(runner, info)
    args = list(args or [])

    argv = [_expand(part, mapping) for part in launch.argv]
    env = dict(os.environ)
    for key, value in launch.env.items():
        env[key] = _expand(value, mapping)
    env["PADDOCK_RUNNER"] = runner.id
    env["PADDOCK_RUNNER_VERSION"] = info.version

    first = argv[0]
    if launch.backend == "windows":
        candidate = Path(first) if os.path.isabs(first) else info.path / first
        require(candidate.is_file(), f"{runner.id}: executable not found: {candidate}")
        tool = tool or shutil.which("umu-run") or shutil.which("wine")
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

    return argv, env, info.path


def launch(runner: Runner, info: Installed, args: list[str] | None = None,
           tool: str | None = None) -> None:
    argv, env, cwd = build_command(runner, info, args, tool)
    os.chdir(cwd)
    os.execvpe(argv[0], argv, env)
