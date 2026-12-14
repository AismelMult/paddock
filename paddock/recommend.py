"""Pick the runners that fit the machine, with a reason for every choice."""

from __future__ import annotations

from dataclasses import dataclass

from .model import Hardware, Runner


@dataclass(frozen=True)
class Candidate:
    runner: Runner
    score: int
    reasons: tuple[str, ...]


def evaluate(runner: Runner, hardware: Hardware, installed: bool = False) -> Candidate:
    score = 0
    reasons: list[str] = []

    if runner.vendors:
        if hardware.gpu_vendor and hardware.gpu_vendor in runner.vendors:
            score += 4
            reasons.append(f"GPU {hardware.gpu_vendor} soportada")
        else:
            score -= 8
            reasons.append(f"requiere {'/'.join(runner.vendors)}, tienes {hardware.gpu_vendor or 'desconocida'}")
    else:
        score += 1
        reasons.append("sin requisito de GPU específico")

    if runner.vram_min_gb:
        if hardware.vram_gb >= runner.vram_min_gb:
            score += 2
            reasons.append(f"{hardware.vram_gb} GB >= {runner.vram_min_gb} GB de VRAM")
        else:
            score -= 6
            reasons.append(f"pide {runner.vram_min_gb} GB de VRAM, tienes {hardware.vram_gb} GB")
    else:
        score += 1

    if runner.support == "supported":
        score += 3
        reasons.append("soporte Linux declarado")
    elif runner.support == "experimental":
        reasons.append("experimental en Linux")
    else:
        score -= 2
        reasons.append("solo instalación (sin lanzador)")

    if installed:
        score += 1
        reasons.append("ya instalado")

    return Candidate(runner=runner, score=score, reasons=tuple(reasons))


def rank(runners: list[Runner], hardware: Hardware,
         installed_ids: set[str] | None = None) -> list[Candidate]:
    installed_ids = installed_ids or set()
    candidates = [evaluate(r, hardware, r.id in installed_ids) for r in runners]
    return sorted(candidates, key=lambda c: (-c.score, -c.runner.priority,
                                             c.runner.support != "supported",
                                             c.runner.name.lower()))
