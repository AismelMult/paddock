"""Shared health checks for ``paddock doctor`` and the graphical hub."""

from __future__ import annotations

import shutil
import sys
from dataclasses import dataclass

from .install import list_installed, verify
from .launch import missing_requires
from .model import Hardware, Runner
from .util import data_root, human_size


@dataclass(frozen=True)
class Check:
    ok: bool
    label: str


def checks(hardware: Hardware, runners: dict[str, Runner]) -> list[Check]:
    result = [
        Check(sys.version_info >= (3, 11), f"Python {sys.version.split()[0]} (>= 3.11)"),
        Check(shutil.which("umu-run") is not None, "umu-run instalado"),
        Check(shutil.which("wine") is not None or shutil.which("wine64") is not None,
              "wine instalado"),
        Check(shutil.which("cabextract") is not None, "cabextract instalado"),
        Check(bool(hardware.protons), "al menos un Proton/GE-Proton detectado"),
        Check(hardware.session in {"x11", "wayland"},
              f"sesión gráfica ({hardware.session})"),
    ]
    try:
        import tkinter  # noqa: F401
        result.append(Check(True, "tkinter disponible (launcher Tk de VODKA)"))
    except ImportError:
        result.append(Check(False, "tkinter no disponible: sudo pacman -S tk"))

    base = data_root().parent
    free = shutil.disk_usage(base).free if base.exists() else 0
    result.append(Check(free > 5 * 1024 ** 3,
                        f"espacio libre en datos: {human_size(free)}"))

    for runner_id, info in sorted(list_installed().items()):
        issues = verify(runner_id)
        result.append(Check(not issues,
                            f"{runner_id} {info.version}"
                            + (f" ({len(issues)} problemas de integridad)" if issues else "")))
        runner = runners.get(runner_id)
        if runner is not None:
            missing = missing_requires(runner)
            if missing:
                result.append(Check(False,
                                    f"{runner_id}: faltan comandos: {', '.join(missing)}"))
    return result
