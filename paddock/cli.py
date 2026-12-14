"""Command line interface."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from . import __version__, settings
from .detect import detect
from .health import checks
from .install import (install, installed_info, list_installed, uninstall, verify)
from .launch import build_command, launch, missing_requires
from .model import Hardware, Runner
from .recommend import rank
from .registry import load_registry
from .saves import backup, data_paths, list_backups, restore
from .util import PaddockError, backups_dir, confirm, human_size, warn

LEGAL = (
    "Paddock ships no game files, keys or SDK binaries. Runners are third-party\n"
    "programs under their own licences; use them only with content you own."
)


def _table(rows: list[list[str]], headers: list[str]) -> str:
    widths = [len(h) for h in headers]
    for row in rows:
        for index, cell in enumerate(row):
            widths[index] = max(widths[index], len(cell))
    lines = ["  ".join(h.ljust(widths[i]) for i, h in enumerate(headers)).rstrip()]
    lines.append("  ".join("-" * widths[i] for i in range(len(headers))))
    for row in rows:
        lines.append("  ".join(cell.ljust(widths[i]) for i, cell in enumerate(row)).rstrip())
    return "\n".join(lines)


def _hardware_report(hardware: Hardware) -> str:
    tools = ", ".join(sorted(hardware.tools)) or "ninguna"
    protons = ", ".join(hardware.protons) or "ninguno"
    vram = f"{hardware.vram_gb} GB" if hardware.vram_gb else "desconocida"
    gpu = hardware.gpu_name or "desconocida"
    return "\n".join([
        f"Sistema    {hardware.distro} ({hardware.kernel})",
        f"CPU        {hardware.cpu}",
        f"AVX2       {'sí' if hardware.avx2 else 'NO (requisito habitual)'}",
        f"GPU        {gpu} · {hardware.gpu_vendor or '?'} · {vram}"
        + (f" · driver {hardware.driver}" if hardware.driver else ""),
        f"Sesión     {hardware.session}",
        f"Herram.    {tools}",
        f"Proton     {protons}",
    ])


def _print_notes(runner: Runner) -> None:
    if runner.notes:
        print()
        for line in runner.notes.splitlines():
            print(f"  {line}")


def cmd_detect(args, runners) -> int:
    hardware = detect()
    if args.json:
        print(json.dumps(hardware.to_dict(), indent=2, ensure_ascii=False))
        return 0
    print(_hardware_report(hardware))
    best = [c for c in rank(list(runners.values()), hardware) if c.runner.support == "supported"]
    if best:
        print(f"\nMejor opción para este equipo: {best[0].runner.name} ({best[0].runner.id})")
    return 0


def cmd_list(args, runners) -> int:
    installed = list_installed()
    rows = []
    for runner in sorted(runners.values(), key=lambda r: (r.support != "supported", r.name.lower())):
        if args.installed and runner.id not in installed:
            continue
        state = installed[runner.id].version if runner.id in installed else "-"
        rows.append([runner.id, runner.name, runner.support,
                     "/".join(runner.vendors) or "any", state])
    if args.json:
        print(json.dumps({
            "runners": [
                {"id": r.id, "name": r.name, "support": r.support,
                 "vendors": list(r.vendors), "vram_min_gb": r.vram_min_gb,
                 "installed": installed.get(r.id).version if r.id in installed else None}
                for r in runners.values()
            ]
        }, indent=2, ensure_ascii=False))
        return 0
    print(_table(rows, ["ID", "NOMBRE", "SOPORTE", "GPU", "INSTALADO"]))
    return 0


def cmd_recommend(args, runners) -> int:
    hardware = detect()
    installed = set(list_installed())
    candidates = rank(list(runners.values()), hardware, installed)[: args.limit]
    if args.json:
        print(json.dumps([
            {"id": c.runner.id, "name": c.runner.name, "score": c.score,
             "reasons": list(c.reasons), "installed": c.runner.id in installed}
            for c in candidates
        ], indent=2, ensure_ascii=False))
        return 0
    for index, candidate in enumerate(candidates, 1):
        print(f"{index}. {candidate.runner.name} ({candidate.runner.id}) "
              f"- puntuación {candidate.score}")
        for reason in candidate.reasons:
            print(f"     · {reason}")
        if candidate.runner.notes:
            first = candidate.runner.notes.splitlines()[0]
            print(f"     · {first}")
    return 0


def cmd_install(args, runners) -> int:
    runner = _get(runners, args.id)
    print(f"{runner.name} {runner.release.tag or 'latest'}")
    info = install(runner, force=args.force)
    print(f"\nInstalado en {info.path}")
    if runner.runnable:
        if runner.game_arg:
            print(f"Lanzar:  paddock play {runner.id} --game /ruta/al/juego.exe")
        else:
            print(f"Lanzar:  paddock play {runner.id}")
    else:
        print("Instalación solamente: este runner no declara un lanzador.")
    if not args.quiet:
        print()
        print(LEGAL)
    return 0


def cmd_uninstall(args, runners) -> int:
    runner = _get(runners, args.id)
    if not confirm(f"¿Desinstalar {runner.name} y borrar sus archivos?", args.yes):
        print("Cancelado.")
        return 1
    print("Hecho." if uninstall(runner.id) else "No estaba instalado.")
    return 0


def _has_game_path(extra: list[str]) -> bool:
    return any(not arg.startswith("-") and Path(arg).expanduser().is_file()
               for arg in extra)


def cmd_play(args, runners) -> int:
    runner = _get(runners, args.id)
    info = installed_info(runner.id)
    if info is None:
        raise PaddockError(f"{runner.id} no está instalado: paddock install {runner.id}")

    extra = list(args.extra)
    if args.game:
        game = Path(args.game).expanduser()
        if not game.is_file():
            raise PaddockError(f"no existe: {game}")
        settings.set_game_path(runner.id, game)
        extra.append(str(game))
    elif runner.game_arg and not _has_game_path(extra):
        saved = settings.game_path(runner.id)
        if saved and Path(saved).is_file():
            extra.append(saved)
        elif not args.dry_run and sys.stdin.isatty():
            answer = input("Ruta del ejecutable del juego: ").strip()
            if answer:
                game = Path(answer).expanduser()
                if not game.is_file():
                    raise PaddockError(f"no existe: {game}")
                settings.set_game_path(runner.id, game)
                extra.append(str(game))
        if not _has_game_path(extra):
            if args.dry_run:
                print(f"aviso: {runner.id} necesita la ruta del juego "
                      f"(paddock play {runner.id} --game /ruta/juego.exe)")
            else:
                raise PaddockError(
                    f"{runner.id} necesita la ruta del ejecutable del juego:\n"
                    f"  paddock play {runner.id} --game /ruta/al/juego.exe")

    if args.backup and runner.data_dirs:
        archive = backup(runner, note="pre-play")
        print(f"Copia de seguridad: {archive} ({human_size(archive.stat().st_size)})")
    argv, env, cwd = build_command(runner, info, extra, args.tool)
    if args.dry_run:
        print(f"cwd: {cwd}")
        print(f"env: PADDOCK_RUNNER={env.get('PADDOCK_RUNNER')} "
              f"WINEPREFIX={env.get('WINEPREFIX', '-')} GAMEID={env.get('GAMEID', '-')}")
        print("argv: " + " ".join(argv))
        return 0
    print(f"Lanzando {runner.name} {info.version}...")
    launch(runner, info, extra, args.tool)
    return 0


def cmd_info(args, runners) -> int:
    runner = _get(runners, args.id)
    info = installed_info(runner.id)
    print(f"{runner.name}  ({runner.id})")
    print(f"  {runner.summary}")
    print(f"  licencia    {runner.license}")
    print(f"  web         {runner.home}")
    print(f"  soporte     {runner.support} en Linux")
    print(f"  GPU         {'/'.join(runner.vendors) or 'cualquiera'}"
          + (f" · mínimo {runner.vram_min_gb} GB" if runner.vram_min_gb else ""))
    print(f"  release     {runner.release.provider} {runner.release.tag or 'latest'}"
          f" · {runner.release.asset}")
    print(f"  sha256      {runner.release.sha256}")
    print(f"  descarga    {runner.asset_url()}")
    if runner.data_dirs:
        print("  datos       " + ", ".join(runner.data_dirs))
    if runner.requires:
        missing = missing_requires(runner)
        state = "faltan: " + ", ".join(missing) if missing else "todo presente"
        print(f"  requiere    {', '.join(runner.requires)} ({state})")
    if runner.game_arg:
        print("  juego       necesita la ruta del ejecutable (--game, se recuerda)")
    if runner.launch:
        if runner.game_arg:
            print(f"  lanzar      paddock play {runner.id} --game <ruta del juego>")
        else:
            print(f"  lanzar      paddock play {runner.id}")
        print(f"  argv        {' '.join(runner.launch.argv)}")
    if info is None:
        print("  estado      no instalado")
    else:
        problems = verify(runner.id)
        print(f"  estado      instalado {info.version} en {info.path}"
              + (" · archivos OK" if not problems else f" · {len(problems)} problema(s)"))
    _print_notes(runner)
    return 0


def cmd_update(args, runners) -> int:
    installed = list_installed()
    if args.id:
        ids = [args.id]
        _get(runners, args.id)
    else:
        ids = sorted(installed)
    if not ids:
        print("No hay runners instalados.")
        return 0
    pending = []
    for runner_id in ids:
        if runner_id not in runners:
            warn(f"{runner_id}: instalado pero ya no está en el catálogo; se omite")
            continue
        runner = runners[runner_id]
        current = installed.get(runner_id)
        if current is None:
            if args.id:
                raise PaddockError(f"{runner_id} no está instalado: paddock install {runner_id}")
            continue
        wanted = runner.release.tag or "latest"
        if current.version != wanted:
            pending.append((runner, current))
    if not pending:
        print("Todo actualizado.")
        return 0
    if args.check:
        for runner, current in pending:
            print(f"{runner.id}: {current.version} -> {runner.release.tag or 'latest'}")
        return 0
    for runner, current in pending:
        print(f"Actualizando {runner.id}: {current.version} -> {runner.release.tag or 'latest'}")
        install(runner, force=True)
    print("\nDatos, prefijos y saves quedan intactos: Paddock no los toca al actualizar.")
    return 0


def cmd_verify(args, runners) -> int:
    ids = [args.id] if args.id else sorted(list_installed())
    if not ids:
        print("No hay runners instalados.")
        return 0
    status = 0
    for runner_id in ids:
        problems = verify(runner_id)
        if problems:
            status = 1
            print(f"{runner_id}: {len(problems)} problema(s)")
            for problem in problems:
                print(f"  · {problem}")
        else:
            print(f"{runner_id}: OK")
    return status


def cmd_saves(args, runners) -> int:
    runner = _get(runners, args.id)
    if not runner.data_dirs:
        raise PaddockError(f"{runner.id} no declara carpetas de datos en el catálogo")
    if args.action == "list":
        paths = data_paths(runner)
        print("Carpetas de datos:")
        for path in paths:
            print(f"  {path} {'(existe)' if path.exists() else '(no existe)'}")
        backups = list_backups(runner.id)
        print(f"\nCopias en {backups_dir() / runner.id}:")
        for archive in backups:
            print(f"  {archive.name}  {human_size(archive.stat().st_size)}")
        if not backups:
            print("  (ninguna)")
        return 0
    if args.action == "backup":
        archive = backup(runner, note=args.note or "")
        print(f"Guardado: {archive} ({human_size(archive.stat().st_size)})")
        return 0
    archive = restore(runner, Path(args.file).expanduser() if args.file else None)
    print(f"Restaurado desde: {archive}")
    return 0


def cmd_doctor(args, runners) -> int:
    hardware = detect()
    print(_hardware_report(hardware))
    print()
    status = 0
    for check in checks(hardware, runners):
        if not check.ok:
            status = 1
        print(f"  {'OK  ' if check.ok else 'AVISO'} {check.label}")
    print()
    return status


def cmd_gui(args, runners) -> int:
    from .gui import run as run_gui
    paths = [Path(p).expanduser() for p in args.catalog] if args.catalog else None
    return run_gui(paths)


def cmd_desktop(args, runners) -> int:
    from . import desktop

    if args.action == "install":
        entry, icon = desktop.install()
        print(f"Acceso directo: {entry}")
        print(f"Icono:         {icon}")
        print("Paddock aparecerá en el menú de aplicaciones como «Paddock».")
        return 0
    if args.action == "remove":
        removed = desktop.remove()
        print(f"Eliminados {len(removed)} archivo(s)." if removed
              else "No había nada instalado.")
        return 0
    print("instalado" if desktop.installed() else "no instalado")
    print(f"  {desktop.desktop_target()}")
    print(f"  {desktop.icon_target()}")
    return 0


def _get(runners: dict[str, Runner], runner_id: str, allow_unknown: bool = False) -> Runner:
    if runner_id in runners:
        return runners[runner_id]
    if allow_unknown:
        return Runner(id=runner_id, name=runner_id, summary="", home="", license="unknown",
                      release=None)  # type: ignore[arg-type]
    known = ", ".join(sorted(runners))
    raise PaddockError(f"runner desconocido: {runner_id}\nconocidos: {known}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="paddock",
        description="Hub de runners de compatibilidad Xbox Series para Linux",
    )
    parser.add_argument("--version", action="version", version=f"paddock {__version__}")
    parser.add_argument("--catalog", action="append", metavar="TOML",
                        help="catálogo adicional (repetible)")
    parser.add_argument("--yes", action="store_true", help="no preguntar")
    sub = parser.add_subparsers(dest="command", required=True)

    p = sub.add_parser("detect", help="detectar hardware y herramientas")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_detect)

    p = sub.add_parser("list", help="listar runners del catálogo")
    p.add_argument("--installed", action="store_true")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_list)

    p = sub.add_parser("recommend", help="recomendar runners para este equipo")
    p.add_argument("--limit", type=int, default=3)
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_recommend)

    p = sub.add_parser("install", help="instalar un runner (verificado por SHA-256)")
    p.add_argument("id")
    p.add_argument("--force", action="store_true")
    p.add_argument("--quiet", action="store_true")
    p.set_defaults(func=cmd_install)

    p = sub.add_parser("uninstall", help="desinstalar un runner")
    p.add_argument("id")
    p.set_defaults(func=cmd_uninstall)

    p = sub.add_parser("play", help="lanzar un runner instalado")
    p.add_argument("id")
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--backup", action="store_true", help="copiar saves antes de jugar")
    p.add_argument("--game", help="ruta del ejecutable del juego (runners que la necesitan)")
    p.add_argument("--tool", help="umu-run o wine explícitos")
    p.add_argument("extra", nargs="*", help="argumentos extra (usa -- antes de los que empiezan por -)")
    p.set_defaults(func=cmd_play)

    p = sub.add_parser("info", help="detalle de un runner del catálogo")
    p.add_argument("id")
    p.set_defaults(func=cmd_info)

    p = sub.add_parser("update", help="actualizar runners instalados")
    p.add_argument("id", nargs="?")
    p.add_argument("--check", action="store_true", help="solo listar actualizaciones")
    p.set_defaults(func=cmd_update)

    p = sub.add_parser("verify", help="verificar archivos instalados")
    p.add_argument("id", nargs="?")
    p.set_defaults(func=cmd_verify)

    p = sub.add_parser("saves", help="copias de seguridad de datos/saves")
    p.add_argument("action", choices=["list", "backup", "restore"])
    p.add_argument("id")
    p.add_argument("--file", help="archivo concreto para restore")
    p.add_argument("--note", help="etiqueta de la copia")
    p.set_defaults(func=cmd_saves)

    p = sub.add_parser("doctor", help="comprobar dependencias y estado")
    p.set_defaults(func=cmd_doctor)

    p = sub.add_parser("gui", help="abrir la interfaz gráfica (GTK4)")
    p.set_defaults(func=cmd_gui)

    p = sub.add_parser("desktop", help="instalar o quitar el acceso del menú")
    p.add_argument("action", choices=["install", "remove", "status"],
                   nargs="?", default="status")
    p.set_defaults(func=cmd_desktop)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        paths = [Path(p).expanduser() for p in args.catalog] if args.catalog else None
        runners = load_registry(paths)
        return int(args.func(args, runners) or 0)
    except PaddockError as exc:
        warn(str(exc))
        return 1
    except KeyboardInterrupt:
        return 130
