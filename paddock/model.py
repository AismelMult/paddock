"""Data model for the runner catalog and installed runners."""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

SUPPORT_LEVELS = ("supported", "experimental", "install-only")
BACKENDS = ("native", "windows")
VENDORS = ("nvidia", "amd", "intel")


@dataclass(frozen=True)
class Release:
    provider: str                 # "github" | "url"
    asset: str
    sha256: str
    repo: str | None = None
    tag: str | None = None        # None means "latest"
    url: str | None = None
    strip_components: int = 0
    executable: str | None = None


@dataclass(frozen=True)
class Launch:
    argv: tuple[str, ...]
    env: dict[str, str] = field(default_factory=dict)
    backend: str = "native"


@dataclass(frozen=True)
class Runner:
    id: str
    name: str
    summary: str
    home: str
    license: str
    release: Release
    support: str = "experimental"
    vendors: tuple[str, ...] = ()
    vram_min_gb: int = 0
    priority: int = 0
    game_arg: bool = False
    console_arg: str = ""
    consoles: tuple[str, ...] = ()
    setup_arg: str = ""
    notes: str = ""
    launch: Launch | None = None
    data_dirs: tuple[str, ...] = ()
    requires: tuple[str, ...] = ()
    keywords: tuple[str, ...] = ()
    source: Path | None = None

    @property
    def installable(self) -> bool:
        return bool(self.release.asset and self.release.sha256)

    @property
    def runnable(self) -> bool:
        return self.launch is not None

    def asset_url(self) -> str:
        if self.release.provider == "url":
            assert self.release.url, "url provider needs a url"
            return self.release.url
        if self.release.provider == "github":
            assert self.release.repo, "github provider needs a repo"
            tag = self.release.tag or "latest"
            base = (
                f"https://github.com/{self.release.repo}/releases/"
                f"{'latest/download' if tag == 'latest' else 'download/' + tag}"
            )
            return f"{base}/{self.release.asset}"
        raise ValueError(f"unknown release provider: {self.release.provider}")


@dataclass(frozen=True)
class Installed:
    runner_id: str
    version: str
    asset: str
    sha256: str
    path: Path
    files: dict[str, str]
    installed_at: str

    @property
    def executable(self) -> Path | None:
        return None


@dataclass
class Hardware:
    distro: str = "unknown"
    kernel: str = "unknown"
    cpu: str = "unknown"
    avx2: bool = False
    gpu_vendor: str | None = None
    gpu_name: str | None = None
    vram_gb: int = 0
    driver: str | None = None
    session: str = "unknown"
    tools: dict[str, str] = field(default_factory=dict)
    protons: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "distro": self.distro,
            "kernel": self.kernel,
            "cpu": self.cpu,
            "avx2": self.avx2,
            "gpu_vendor": self.gpu_vendor,
            "gpu_name": self.gpu_name,
            "vram_gb": self.vram_gb,
            "driver": self.driver,
            "session": self.session,
            "tools": dict(self.tools),
            "protons": list(self.protons),
        }
