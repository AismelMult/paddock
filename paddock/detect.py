"""Best-effort hardware and tooling detection.

Everything here is read-only and tolerant of missing files: the goal is a
useful report on a normal Linux desktop, not a hardware certification.
"""

from __future__ import annotations

import glob
import os
import platform
import shutil
import subprocess
from pathlib import Path

from .model import Hardware

VENDOR_IDS = {"0x10de": "nvidia", "0x1002": "amd", "0x8086": "intel"}
_TOOLS = ("umu-run", "wine", "wine64", "winetricks", "cabextract", "7z",
          "vulkaninfo", "nvidia-smi", "python3", "tar", "unzip")
_PROTON_GLOBS = (
    "~/.steam/steam/steamapps/common/Proton*",
    "~/.local/share/Steam/steamapps/common/Proton*",
    "/usr/share/steam/compatibilitytools.d/*",
    "~/.steam/root/compatibilitytools.d/*",
    "~/.local/share/Steam/compatibilitytools.d/*",
)


def _read(path: str) -> str:
    try:
        return Path(path).read_text(encoding="utf-8", errors="replace").strip()
    except OSError:
        return ""


def _run(argv: list[str], timeout: float = 5.0) -> str:
    try:
        done = subprocess.run(argv, capture_output=True, text=True, timeout=timeout,
                              check=False)
        return done.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def _distro() -> str:
    for line in _read("/etc/os-release").splitlines():
        if line.startswith("PRETTY_NAME="):
            return line.split("=", 1)[1].strip().strip('"')
    return platform.platform()


def _cpu() -> tuple[str, bool]:
    text = _read("/proc/cpuinfo")
    model = "unknown"
    avx2 = False
    for line in text.splitlines():
        if line.startswith("model name") and model == "unknown":
            model = line.split(":", 1)[1].strip()
        if line.startswith("flags"):
            avx2 = "avx2" in line.split(":", 1)[1].split()
    return model, avx2


def _pci_addresses() -> list[str]:
    found = []
    for entry in sorted(glob.glob("/sys/class/drm/card[0-9]*")):
        if not os.path.basename(entry).isdigit() and not os.path.basename(entry)[4:].isdigit():
            continue
        if not os.path.exists(os.path.join(entry, "device", "vendor")):
            continue
        found.append(os.path.realpath(os.path.join(entry, "device")))
    return found


def _gpu() -> tuple[str | None, str | None, int, str | None]:
    vendor_id, name, vram_gb, driver = None, None, 0, None
    for device in _pci_addresses():
        raw = _read(os.path.join(device, "vendor"))
        if raw:
            vendor_id = raw.strip()
            break

    vendor = VENDOR_IDS.get(vendor_id or "", None)

    if vendor == "nvidia":
        name = _run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"]).splitlines()
        name = name[0].strip() if name else None
        mem = _run(["nvidia-smi", "--query-gpu=memory.total", "--format=csv,noheader,nounits"])
        if mem:
            try:
                vram_gb = round(int(mem.splitlines()[0].strip()) / 1024)
            except ValueError:
                vram_gb = 0
        driver = _run(["nvidia-smi", "--query-gpu=driver_version", "--format=csv,noheader"])
        driver = driver.splitlines()[0].strip() if driver else (_read("/sys/module/nvidia/version") or None)
    else:
        if vendor == "amd":
            for device in _pci_addresses():
                total = _read(os.path.join(device, "mem_info_vram_total"))
                if total.isdigit():
                    vram_gb = max(vram_gb, round(int(total) / 1024 ** 3))
            driver = _read("/sys/module/amdgpu/version") or None
        if shutil.which("lspci") and _pci_addresses():
            pci = os.path.basename(os.path.dirname(_pci_addresses()[0]))
            line = _run(["lspci", "-s", pci])
            if ":" in line:
                name = line.split(":", 2)[-1].strip()
                # drop the numeric ids in "VGA compatible controller [0300]: ..."
                if "]" in name and "[" in name.split(":")[0]:
                    name = name.split(":", 1)[1].strip()

    if vendor and not name:
        name = vendor.upper()
    return vendor, name, vram_gb, driver


def _protons() -> list[str]:
    found: set[str] = set()
    for pattern in _PROTON_GLOBS:
        for path in glob.glob(os.path.expanduser(pattern)):
            if os.path.isdir(path):
                found.add(os.path.basename(path.rstrip("/")))
    return sorted(found)


def detect() -> Hardware:
    cpu, avx2 = _cpu()
    vendor, name, vram_gb, driver = _gpu()
    session = os.environ.get("XDG_SESSION_TYPE") or "unknown"
    if os.environ.get("WAYLAND_DISPLAY"):
        session = "wayland"
    elif os.environ.get("DISPLAY"):
        session = "x11"
    return Hardware(
        distro=_distro(),
        kernel=platform.release(),
        cpu=cpu,
        avx2=avx2,
        gpu_vendor=vendor,
        gpu_name=name,
        vram_gb=vram_gb,
        driver=driver,
        session=session,
        tools={tool: shutil.which(tool) or "" for tool in _TOOLS if shutil.which(tool)},
        protons=_protons(),
    )
