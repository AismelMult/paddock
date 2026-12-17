"""Shared health checks for ``paddock doctor`` and the graphical hub."""

from __future__ import annotations

import ctypes.util
import re
import shutil
import sys
from dataclasses import dataclass

from . import games
from .install import list_installed, verify
from .launch import missing_requires
from .model import Hardware, Runner
from .util import data_root, human_size


def _recent_proton(protons: list[str]) -> str | None:
    """Pick a Proton build new enough for the GTA VI Linux runners."""
    for name in protons:
        match = re.search(r"GE-Proton\s*(\d+)-(\d+)", name, re.IGNORECASE)
        if match and (int(match.group(1)), int(match.group(2))) >= (11, 16):
            return name
        if "experimental" in name.lower():
            return name
    return None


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
    recent = _recent_proton(hardware.protons)
    result.append(Check(
        recent is not None,
        f"Proton reciente para los runners (GE-Proton ≥ 11-16 o Experimental)"
        + (f": {recent}" if recent else
           (f" (solo: {', '.join(hardware.protons)})" if hardware.protons else ""))))
    if ctypes.util.find_library("vulkan") is not None:
        result.append(Check(True, "cargador Vulkan (libvulkan) disponible"))
    else:
        result.append(Check(False, "libvulkan no encontrado: instala vulkan-icd-loader y el driver de tu GPU"))
    try:
        import tkinter  # noqa: F401
        result.append(Check(True, "tkinter disponible (launcher Tk de VODKA)"))
    except ImportError:
        result.append(Check(False, "tkinter no disponible: sudo pacman -S tk"))

    # Si data_root() aún no existe (instalación nueva con XDG_DATA_HOME
    # personalizado), se mide el primer ancestro que sí existe, no 0 B.
    probe_dir = data_root().parent
    while not probe_dir.exists() and probe_dir.parent != probe_dir:
        probe_dir = probe_dir.parent
    try:
        free = shutil.disk_usage(probe_dir).free if probe_dir.exists() else 0
    except OSError:
        free = 0
    result.append(Check(free > 5 * 1024 ** 3,
                        f"espacio libre en datos: {human_size(free)}"))

    seen_mounts: set[int] = set()
    for game in games.list_games():
        probe = game.path if game.path.exists() else game.path.parent
        if not probe.exists():
            continue
        try:
            usage = shutil.disk_usage(probe)
        except OSError:
            continue
        device = probe.stat().st_dev
        if device in seen_mounts:
            continue
        seen_mounts.add(device)
        result.append(Check(
            usage.free > 10 * 1024 ** 3,
            f"espacio libre para juegos ({game.name} en {probe}): {human_size(usage.free)}"))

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
