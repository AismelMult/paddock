"""Command line interface."""

from __future__ import annotations

import argparse
import json
import os
import shlex
import sys
import time
from pathlib import Path

from . import __version__, covers, games, report, runtime, settings, upstream
from .detect import detect
from .health import checks
from .install import (install, installed_info, list_installed, uninstall, verify)
from .launch import (build_command, build_game_args, launch, launch_log_path,
                     missing_requires, runner_options, spawn)
from .model import Hardware, Runner
from .recommend import rank
from .registry import load_registry
from .saves import backup, data_paths, list_backups, prune_backups, restore, transfer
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


def _ensure_license(runner: Runner, accept_flag: bool, assume_yes: bool) -> None:
    if settings.license_accepted(runner.id, runner.license):
        return
    print(f"{runner.name}: licencia {runner.license} · {runner.home}")
    if accept_flag or assume_yes:
        settings.accept_license(runner.id, runner.license)
        return
    if confirm(f"¿Aceptas la licencia de {runner.name}?", False):
        settings.accept_license(runner.id, runner.license)
        return
    raise PaddockError(
        f"licencia no aceptada para {runner.id} ({runner.license}); "
        "usa --accept-license para aceptarla")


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
    running = {run.record.runner_id for run in runtime.active_runs()}
    ordered = [r for r in sorted(runners.values(), key=lambda r: (r.support != "supported", r.name.lower()))
               if not (args.installed and r.id not in installed)]
    rows = []
    for runner in ordered:
        state = installed[runner.id].version if runner.id in installed else "-"
        if runner.id in running:
            state += " (en ejecución)"
        rows.append([runner.id, runner.name, runner.support,
                     "/".join(runner.vendors) or "any", state])
    if args.json:
        print(json.dumps({
            "runners": [
                {"id": r.id, "name": r.name, "support": r.support,
                 "vendors": list(r.vendors), "vram_min_gb": r.vram_min_gb,
                 "installed": installed.get(r.id).version if r.id in installed else None,
                 "running": r.id in running}
                for r in ordered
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
    _ensure_license(runner, args.accept_license, args.yes)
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
    # Solo cuenta un ejecutable (.exe): cualquier otro archivo suelto en los
    # argumentos (p. ej. --config /home/x/settings.ini) no es la ruta del juego.
    for arg in extra:
        if arg.startswith("-"):
            continue
        candidate = Path(arg).expanduser()
        if candidate.suffix.lower() == ".exe" and candidate.is_file():
            return True
    return False


def cmd_play(args, runners) -> int:
    runner = _get(runners, args.id)
    info = installed_info(runner.id)
    if info is None:
        raise PaddockError(f"{runner.id} no está instalado: paddock install {runner.id}")

    extra = list(args.extra)
    if args.game:
        game = Path(args.game).expanduser().resolve()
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
                game = Path(answer).expanduser().resolve()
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

    extra += runner_options(runner)["args"]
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
    print(f"  licencia    {runner.license}"
          + (" (aceptada)" if settings.license_accepted(runner.id, runner.license) else ""))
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
        print("  juego       necesita la ruta del ejecutable (--game o biblioteca)")
    if runner.consoles:
        print(f"  consolas    {', '.join(runner.consoles)} ({runner.console_arg})")
    if runner.setup_arg:
        prep = settings.prepared(runner.id)
        if prep and info is not None and prep["version"] == info.version:
            print(f"  preparación hecha {prep['version']} ({prep['at']})")
        else:
            print(f"  preparación pendiente (paddock setup {runner.id})")
    options = runner_options(runner)
    if options["args"] or options["env"] or options["tool"]:
        print(f"  opciones    args={options['args'] or '-'} "
              f"env={sorted(options['env']) or '-'} tool={options['tool'] or 'auto'}")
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

    upstream_pending: list[tuple[Runner, upstream.UpstreamRelease]] = []
    if args.upstream:
        for runner in (runners[i] for i in ids if i in runners):
            if runner.release.provider != "github":
                continue
            try:
                release = upstream.check_upstream(runner)
            except PaddockError as exc:
                warn(f"{runner.id}: {exc}")
                continue
            if release is not None:
                upstream_pending.append((runner, release))

    if not pending and not upstream_pending:
        print("Todo actualizado.")
        return 0
    if args.check:
        for runner, current in pending:
            print(f"{runner.id}: {current.version} -> {runner.release.tag or 'latest'} (catálogo)")
        for runner, release in upstream_pending:
            print(f"{runner.id}: {runner.release.tag or 'latest'} -> {release.tag} "
                  f"(upstream, {release.asset})")
        return 0
    for runner, current in pending:
        _ensure_license(runner, False, bool(getattr(args, "yes", False)))
        print(f"Actualizando {runner.id}: {current.version} -> {runner.release.tag or 'latest'}")
        install(runner, force=True)
    for runner, release in upstream_pending:
        _ensure_license(runner, False, bool(getattr(args, "yes", False)))
        print(f"Actualizando {runner.id}: {runner.release.tag or 'latest'} -> {release.tag} (upstream)")
        updated, _release = upstream.apply_upstream(runner, release)
        install(updated, force=True)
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
    if args.action == "prune":
        keep = 5 if args.keep is None else args.keep
        if keep < 0:
            raise PaddockError("--keep debe ser 0 o mayor (0 = borrar todas las copias)")
        archives = list_backups(runner.id)
        doomed = archives[:-keep] if keep > 0 else archives
        if not doomed:
            print(f"No hay copias antiguas que borrar ({len(archives)} guardada(s)).")
            return 0
        if not confirm(f"¿Borrar {len(doomed)} copia(s) antigua(s) de {runner.name} "
                       f"y conservar las {keep} más recientes?", args.yes):
            print("Cancelado.")
            return 1
        removed = prune_backups(runner.id, keep=keep)
        print(f"Eliminadas {len(removed)} copia(s).")
        return 0
    if args.action == "transfer":
        if not args.to:
            raise PaddockError("uso: paddock saves transfer ORIGEN --to DESTINO")
        target = _get(runners, args.to)
        if not target.data_dirs:
            raise PaddockError(f"{target.id} no declara carpetas de datos en el catálogo")
        if not confirm(f"¿Transferir los datos de {runner.name} a {target.name}? "
                       "(se guarda una copia previa del destino)", args.yes):
            print("Cancelado.")
            return 1
        destination, copied = transfer(runner, target)
        print(f"Transferidos {copied} archivo(s) a {destination}")
        return 0
    if not confirm(f"¿Restaurar {runner.name} desde "
                   f"{args.file or 'la última copia'}, sobrescribiendo los datos actuales "
                   "(se guarda una copia previa)?", args.yes):
        print("Cancelado.")
        return 1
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


# ---- game library ----------------------------------------------------------

def _print_game(game: games.Game) -> None:
    runner = game.runner or "auto"
    console = f" · {game.console}" if game.console else ""
    print(f"{game.name}  ({game.id})")
    print(f"  carpeta     {game.path}")
    print(f"  ejecutable  {game.exe or '-'}")
    print(f"  runner      {runner}{console}")
    if game.args:
        print(f"  args        {' '.join(game.args)}")
    if game.env:
        print("  entorno     " + ", ".join(f"{k}={v}" for k, v in sorted(game.env.items())))
    print(f"  copia previa {'sí' if game.backup else 'no'}")
    print(f"  gamescope   {'sí' if game.gamescope else 'no'} · mangohud {'sí' if game.mangohud else 'no'}")
    print(f"  portada     {game.cover or 'ninguna'}")
    if game.last_played:
        print(f"  jugado      {game.last_played} · {game.runs} vez/veces")


def _resolve_game_runner(game: games.Game, runners: dict[str, Runner],
                         requested: str | None = None) -> Runner:
    runner_id = requested or game.runner
    if runner_id:
        runner = _get(runners, runner_id)
        if installed_info(runner.id) is None:
            raise PaddockError(f"{runner.id} no está instalado: paddock install {runner.id}")
        if not runner.runnable:
            raise PaddockError(f"{runner.id} no tiene lanzador")
        return runner
    installed = list_installed()
    candidates = [c.runner for c in rank(list(runners.values()), detect(), set(installed))
                  if c.runner.id in installed and c.runner.runnable]
    if not candidates:
        raise PaddockError("no hay ningún runner instalado: instala uno con "
                           "`paddock install <id>` o elige con --runner")
    return candidates[0]


def cmd_games(args, runners) -> int:
    action = args.action
    if action == "list":
        library = games.list_games()
        if args.json:
            print(json.dumps([g.to_dict() for g in library], indent=2, ensure_ascii=False))
            return 0
        if not library:
            print("La biblioteca está vacía. Añade un juego con: paddock games add /ruta/al/juego")
            return 0
        rows = []
        running = {run.record.game_id for run in runtime.active_runs() if run.record.game_id}
        for game in library:
            state = "en ejecución" if game.id in running else (game.last_played or "-")
            rows.append([game.id, game.name, game.runner or "auto",
                         game.console or "-", state])
        print(_table(rows, ["ID", "NOMBRE", "RUNNER", "CONSOLA", "ÚLTIMA VEZ"]))
        return 0

    if action == "add":
        if args.runner:
            chosen = _get(runners, args.runner)
            if args.console and chosen.consoles and args.console not in chosen.consoles:
                raise PaddockError(
                    f"{chosen.id}: consola desconocida {args.console!r} "
                    f"(válidas: {', '.join(chosen.consoles)})")
        game = games.add_game(
            args.path, exe=args.exe, name=args.name, runner=args.runner,
            console=args.console)
        print(f"Añadido: {game.name} ({game.id}) -> {game.exe}")
        if not args.no_cover:
            try:
                path = covers.fetch_cover(game)
            except PaddockError as exc:
                warn(f"portada: {exc}")
                path = None
            if path is not None:
                print(f"Portada guardada en {path}")
            else:
                print("Sin portada automática; usa `paddock games cover ID --file/--url`.")
        return 0

    if action == "remove":
        game = games.get_game(args.id)
        if not confirm(f"¿Quitar {game.name} de la biblioteca? (no se borran archivos del juego)",
                       args.yes):
            print("Cancelado.")
            return 1
        print("Hecho." if games.remove_game(game.id) else "No estaba en la biblioteca.")
        return 0

    if action == "scan":
        roots = [Path(r).expanduser() for r in args.root] if args.root else None
        if args.add:
            added = games.scan_and_add(roots)
            for game in added:
                print(f"Añadido: {game.name} ({game.id}) -> {game.exe}")
                if not args.no_cover:
                    try:
                        covers.fetch_cover(game)
                    except PaddockError as exc:
                        warn(f"portada {game.id}: {exc}")
            if not added:
                print("No se encontraron juegos nuevos.")
            return 0
        candidates = games.scan(roots)
        if not candidates:
            print("No se encontraron instalaciones.")
            return 0
        for candidate in candidates:
            print(f"{candidate.name}  {candidate.exe}  (carpeta: {candidate.path})")
        print("\nAñádelos con: paddock games scan --add")
        return 0

    if action == "play":
        game = games.get_game(args.id)
        requested = args.runner
        if requested:
            _get(runners, requested)
        # Se resuelve y valida todo ANTES de guardar: así un --runner no
        # instalado o una consola inválida no dejan cambios a medias.
        runner = _resolve_game_runner(game, runners, requested)
        info = installed_info(runner.id)
        assert info is not None
        changes: dict = {}
        if requested:
            changes["runner"] = requested
        console = game.console
        if args.console is not None:
            console = None if args.console == "none" else args.console
            if console and runner.consoles and console not in runner.consoles:
                raise PaddockError(
                    f"{runner.id}: consola desconocida {console!r} "
                    f"(válidas: {', '.join(runner.consoles)})")
            changes["console"] = console
        if changes:
            game = games.update_game(game.id, **changes)
        extra = list(game.args) + list(args.extra)
        argv_args = build_game_args(
            runner, exe=game.exe if runner.game_arg else None,
            console=console if runner.console_arg else None, extra=extra)
        game_env = dict(game.env)
        if args.dry_run:
            print(f"juego:  {game.name} ({game.id})")
            print(f"runner: {runner.name} {info.version}")
        argv, env, cwd = build_command(
            runner, info, argv_args, args.tool, game_env,
            gamescope=game.gamescope, mangohud=game.mangohud)
        if args.dry_run:
            print(f"cwd: {cwd}")
            print(f"env: PADDOCK_RUNNER={env.get('PADDOCK_RUNNER')} "
                  f"WINEPREFIX={env.get('WINEPREFIX', '-')} GAMEID={env.get('GAMEID', '-')}")
            for key in sorted(game_env):
                print(f"env: {key}={env.get(key, '')}")
            if game.mangohud:
                print("env: MANGOHUD=1")
            if game.gamescope:
                print("gamescope: sí")
            print("argv: " + " ".join(argv))
            return 0
        if (args.backup or game.backup) and runner.data_dirs:
            try:
                archive = backup(runner, note="pre-play")
            except PaddockError as exc:
                if args.backup:
                    raise
                warn(f"copia previa omitida: {exc}")
            else:
                print(f"Copia de seguridad: {archive} ({human_size(archive.stat().st_size)})")
        print(f"Lanzando {game.name} con {runner.name} {info.version}...")
        games.record_play(game.id)
        launch(runner, info, argv_args, args.tool, game_id=game.id, game_name=game.name,
               extra_env=game_env, gamescope=game.gamescope, mangohud=game.mangohud)
        return 0

    if action == "config":
        game = games.get_game(args.id)
        changes = {}
        if args.name is not None:
            changes["name"] = args.name
        if args.exe is not None:
            changes["exe"] = args.exe
        if args.runner is not None:
            if args.runner != "none":
                _get(runners, args.runner)
            changes["runner"] = None if args.runner == "none" else args.runner
        if args.console is not None:
            console = None if args.console == "none" else args.console
            if console and changes.get("runner", game.runner):
                target = runners.get(changes.get("runner", game.runner) or "")
                if target and target.consoles and console not in target.consoles:
                    raise PaddockError(
                        f"{target.id}: consola desconocida {console!r} "
                        f"(válidas: {', '.join(target.consoles)})")
            changes["console"] = console
        if args.args is not None:
            changes["args"] = shlex.split(args.args)
        if args.env:
            env = dict(game.env)
            for item in args.env:
                if "=" not in item:
                    raise PaddockError(f"variable de entorno inválida: {item!r} (usa CLAVE=VALOR)")
                key, value = item.split("=", 1)
                key = key.strip()
                if value == "":
                    env.pop(key, None)
                else:
                    env[key] = value
            changes["env"] = env
        if args.backup_before_play is not None:
            changes["backup"] = args.backup_before_play
        if args.gamescope is not None:
            changes["gamescope"] = args.gamescope
        if args.mangohud is not None:
            changes["mangohud"] = args.mangohud
        if args.clear_cover:
            changes["cover"] = None
        if changes:
            game = games.update_game(game.id, **changes)
        if args.cover:
            source = args.cover
            if source.startswith(("http://", "https://")):
                path = covers.set_cover_from_url(game, source)
            else:
                path = covers.set_cover_from_file(game, source)
            print(f"Portada guardada en {path}")
        elif args.fetch_cover:
            path = covers.fetch_cover(game)
            print(f"Portada guardada en {path}" if path else "No se encontró portada.")
        _print_game(games.get_game(game.id))
        return 0

    if action == "shortcut":
        from . import desktop

        game = games.get_game(args.id)
        if args.remove:
            removed = desktop.remove_game_shortcut(game.id)
            print(f"Acceso directo eliminado." if removed else "No había acceso directo.")
            return 0
        path = desktop.install_game_shortcut(game)
        print(f"Acceso directo creado: {path}")
        return 0

    if action == "steam":
        from . import steam

        game = games.get_game(args.id)
        if args.remove:
            path, removed = steam.remove_game(game, force=args.force)
            print(f"Eliminado de Steam: {path}" if removed
                  else f"{game.name} no estaba en los atajos de Steam.")
            return 0
        path, result, appid = steam.add_game(game, force=args.force)
        print(f"Atajo de Steam {result}: {path}")
        print(f"  {game.name} -> paddock games play {game.id} (appid {appid})")
        print("  Reinicia Steam si lo tenías abierto (ciérralo antes de cambiar atajos).")
        return 0

    if action == "cover":
        game = games.get_game(args.id)
        if args.url:
            path = covers.set_cover_from_url(game, args.url)
            print(f"Portada guardada en {path}")
        elif args.file:
            path = covers.set_cover_from_file(game, args.file)
            print(f"Portada guardada en {path}")
        else:
            path = covers.fetch_cover(game)
            print(f"Portada guardada en {path}" if path else "No se encontró portada.")
        return 0

    raise PaddockError(f"acción desconocida: {action}")


# ---- process control -------------------------------------------------------

def _run_line(run: runtime.ActiveRun) -> str:
    record = run.record
    game = f" · {record.game_name}" if record.game_name else ""
    return (f"{record.runner_id} {record.version}{game} · {len(run.pids)} proc. · "
            f"{human_size(run.memory_bytes)} · desde {record.started}")


def _format_duration(seconds: int) -> str:
    seconds = max(0, int(seconds))
    hours, remainder = divmod(seconds, 3600)
    minutes, secs = divmod(remainder, 60)
    if hours:
        return f"{hours} h {minutes:02d} min"
    if minutes:
        return f"{minutes} min {secs:02d} s"
    return f"{secs} s"


def cmd_history(args, runners) -> int:
    entries = runtime.list_history(limit=args.limit)
    if args.json:
        print(json.dumps(entries, indent=2, ensure_ascii=False))
        return 0
    if not entries:
        print("Todavía no hay partidas registradas.")
        return 0
    rows = []
    for entry in entries:
        rows.append([
            str(entry.get("started", "")).replace("T", " ")[:16],
            entry.get("game_name") or entry.get("game_id") or "-",
            str(entry.get("runner", "")),
            _format_duration(int(entry.get("seconds", 0) or 0)),
        ])
    print(_table(rows, ["INICIO (UTC)", "JUEGO", "RUNNER", "DURACIÓN"]))
    return 0


def cmd_setup(args, runners) -> int:
    runner = _get(runners, args.id)
    info = installed_info(runner.id)
    if info is None:
        raise PaddockError(f"{runner.id} no está instalado: paddock install {runner.id}")
    if not runner.setup_arg:
        raise PaddockError(f"{runner.id} no declara un paso de preparación (setup_arg)")
    game = None
    exe = None
    if args.game:
        game = games.get_game(args.game)
        exe = game.exe
    elif args.exe:
        exe = Path(args.exe).expanduser().resolve()
        if not exe.is_file():
            raise PaddockError(f"no existe: {exe}")
    else:
        library = [g for g in games.list_games() if g.exe is not None]
        if library:
            played = [g for g in library if g.runner == runner.id and g.last_played]
            game = (max(played, key=lambda g: g.last_played or "") if played
                    else max(library, key=lambda g: g.last_played or g.added_at))
            exe = game.exe
    if runner.game_arg and exe is None:
        raise PaddockError(
            f"{runner.id} necesita la ruta del juego: paddock setup {runner.id} --game <id> "
            "o --exe /ruta/al/juego.exe")
    console = game.console if game and runner.console_arg else None
    argv_args = build_game_args(
        runner, exe=exe if runner.game_arg else None, console=console,
        extra=list(game.args) if game else [], setup=True)
    argv, env, cwd = build_command(runner, info, argv_args, args.tool,
                                   dict(game.env) if game else None)
    if args.dry_run:
        print(f"runner: {runner.name} {info.version} (setup)")
        print(f"cwd: {cwd}")
        print("argv: " + " ".join(argv))
        return 0
    print(f"Preparando {runner.name} {info.version}...")
    process = spawn(
        runner, info, argv_args, args.tool,
        game_id=game.id if game else None, game_name=game.name if game else None,
        extra_env=dict(game.env) if game else None, inherit_stdio=True)
    try:
        code = process.wait()
    except KeyboardInterrupt:
        warn("preparación interrumpida; no se marca como preparada")
        raise
    finally:
        if process.poll() is not None:
            try:
                runtime.active_runs()
            except Exception:
                pass
    if code != 0:
        warn(f"{runner.id}: la preparación terminó con código {code}; "
             "no se marca como preparada")
        return int(code) if code > 0 else 1
    settings.mark_prepared(runner.id, info.version)
    return 0


def cmd_logs(args, runners) -> int:
    runner = _get(runners, args.id)
    path = launch_log_path(runner.id)
    if not path.is_file():
        raise PaddockError(f"{runner.id} no tiene registro todavía: {path}")
    if not args.follow:
        print(runtime.tail_log(path, args.lines))
        return 0
    if args.lines:
        print(runtime.tail_log(path, args.lines), flush=True)
    with open(path, encoding="utf-8", errors="replace") as handle:
        handle.seek(0, os.SEEK_END)
        try:
            while True:
                chunk = handle.read()
                if chunk:
                    sys.stdout.write(chunk)
                    sys.stdout.flush()
                else:
                    time.sleep(0.5)
        except KeyboardInterrupt:
            return 0


def cmd_report(args, runners) -> int:
    output = Path(args.output).expanduser() if args.output else None
    path = report.write_report(runners, output)
    if args.stdout:
        print(path.read_text(encoding="utf-8"), end="")
    else:
        print(path)
    return 0


def cmd_status(args, runners) -> int:
    runs = runtime.active_runs()
    if args.json:
        print(json.dumps([
            {"runner": r.record.runner_id, "version": r.record.version,
             "tag": r.record.tag, "pids": list(r.pids),
             "memory_bytes": r.memory_bytes, "started": r.record.started,
             "game": r.record.game_name, "log": str(r.record.log)}
            for r in runs
        ], indent=2, ensure_ascii=False))
        return 0
    if not runs:
        print("No hay ningún runner en ejecución.")
        return 0
    for run in runs:
        print(_run_line(run))
    return 0


def cmd_stop(args, runners) -> int:
    if args.id:
        _get(runners, args.id)
        if not runtime.running_for(args.id):
            print(f"{args.id}: no está en ejecución.")
            return 0
        stopped = runtime.stop_runner(args.id)
    else:
        runs = runtime.active_runs()
        if not runs:
            print("No hay ningún runner en ejecución.")
            return 0
        stopped = sum(1 for run in runs if runtime.stop_run(run))
    print(f"Detenida(s) {stopped} sesión(es) en ejecución.")
    return 0


# ---- catalog ---------------------------------------------------------------

def cmd_catalog(args, runners) -> int:
    action = args.action
    if action == "status":
        remote = upstream.remote_catalog_path()
        pins = upstream.pins_path()
        print(f"URL remota  {settings.catalog_url()}")
        print(f"Catálogo    {'descargado: ' + str(remote) if remote.is_file() else '(no descargado)'}")
        print(f"Pins        {'propios: ' + str(pins) if pins.is_file() else '(ninguno)'}")
        print(f"Runners     {len(runners)}: {', '.join(sorted(runners))}")
        return 0
    if action == "update":
        path, fetched = upstream.update_catalog(args.url)
        print(f"Catálogo actualizado: {path} ({len(fetched)} runners)")
        for runner in sorted(fetched, key=lambda r: r.id):
            print(f"  {runner.id}: {runner.release.tag or 'latest'} · {runner.release.asset}")
        return 0
    if action == "reset":
        removed = upstream.remove_remote_catalog()
        print("Catálogo remoto eliminado." if removed else "No había catálogo remoto.")
        return 0
    raise PaddockError(f"acción desconocida: {action}")


def cmd_tool(args, runners) -> int:
    """Edit per-runner options: extra args, env vars and Wine tool."""
    runner = _get(runners, args.id)
    current = runner_options(runner)
    if args.clear:
        settings.set_runner_options(runner.id, args=[], env={}, tool="")
        print(f"Opciones de {runner.name} borradas.")
        return 0
    args_list = current["args"]
    if args.args is not None:
        args_list = shlex.split(args.args)
    env = dict(current["env"])
    for item in args.env or []:
        if "=" not in item:
            raise PaddockError(f"variable de entorno inválida: {item!r} (usa CLAVE=VALOR)")
        key, value = item.split("=", 1)
        key = key.strip()
        if not games.ENV_KEY_RE.match(key):
            raise PaddockError(f"nombre de variable de entorno inválido: {key!r}")
        if value == "":
            env.pop(key, None)
        else:
            env[key] = value
    tool = current["tool"] if args.tool is None else args.tool
    if args.tool == "auto":
        tool = ""
    options = settings.set_runner_options(runner.id, args=args_list, env=env, tool=tool)
    print(f"{runner.name}:")
    print(f"  args  {' '.join(options['args']) or '-'}")
    print(f"  env   {', '.join(f'{k}={v}' for k, v in sorted(options['env'].items())) or '-'}")
    print(f"  tool  {options['tool'] or 'auto'}")
    return 0


def _get(runners: dict[str, Runner], runner_id: str) -> Runner:
    if runner_id in runners:
        return runners[runner_id]
    known = ", ".join(sorted(runners))
    raise PaddockError(f"runner desconocido: {runner_id}\nconocidos: {known}")


def _add_yes(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--yes", action="store_true", default=argparse.SUPPRESS,
                        help="no preguntar")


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
    p.add_argument("--accept-license", action="store_true",
                   help="aceptar la licencia del runner sin preguntar")
    _add_yes(p)
    p.set_defaults(func=cmd_install)

    p = sub.add_parser("uninstall", help="desinstalar un runner")
    p.add_argument("id")
    _add_yes(p)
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
    p.add_argument("--upstream", action="store_true",
                   help="comprobar también nuevas releases en GitHub y fijar su SHA-256")
    _add_yes(p)
    p.set_defaults(func=cmd_update)

    p = sub.add_parser("verify", help="verificar archivos instalados")
    p.add_argument("id", nargs="?")
    p.set_defaults(func=cmd_verify)

    p = sub.add_parser("saves", help="copias de seguridad de datos/saves")
    p.add_argument("action", choices=["list", "backup", "restore", "transfer", "prune"])
    p.add_argument("id")
    p.add_argument("--file", help="archivo concreto para restore")
    p.add_argument("--note", help="etiqueta de la copia")
    p.add_argument("--to", help="runner destino para transfer")
    p.add_argument("--keep", type=int, help="copias a conservar en prune (por defecto 5)")
    _add_yes(p)
    p.set_defaults(func=cmd_saves)

    p = sub.add_parser("doctor", help="comprobar dependencias y estado")
    p.set_defaults(func=cmd_doctor)

    p = sub.add_parser("gui", help="abrir la interfaz gráfica (GTK4)")
    p.set_defaults(func=cmd_gui)

    p = sub.add_parser("desktop", help="instalar o quitar el acceso del menú")
    p.add_argument("action", choices=["install", "remove", "status"],
                   nargs="?", default="status")
    p.set_defaults(func=cmd_desktop)

    p = sub.add_parser("games", help="biblioteca de juegos (añadir, configurar, jugar)")
    gsub = p.add_subparsers(dest="action", required=True)

    g = gsub.add_parser("list", help="listar juegos de la biblioteca")
    g.add_argument("--json", action="store_true")
    g.set_defaults(func=cmd_games)

    g = gsub.add_parser("add", help="añadir una carpeta o ejecutable de juego")
    g.add_argument("path")
    g.add_argument("--exe", help="ejecutable dentro de la carpeta (si no se detecta solo)")
    g.add_argument("--name", help="nombre visible")
    g.add_argument("--runner", help="runner preferido")
    g.add_argument("--console", help="consola (series-s / series-x)")
    g.add_argument("--no-cover", action="store_true", help="no buscar portada")
    g.set_defaults(func=cmd_games)

    g = gsub.add_parser("remove", help="quitar un juego de la biblioteca")
    g.add_argument("id")
    _add_yes(g)
    g.set_defaults(func=cmd_games)

    g = gsub.add_parser("scan", help="buscar instalaciones de juegos")
    g.add_argument("--add", action="store_true", help="añadir lo encontrado")
    g.add_argument("--root", action="append", help="carpeta a explorar (repetible)")
    g.add_argument("--no-cover", action="store_true")
    g.set_defaults(func=cmd_games)

    g = gsub.add_parser("play", help="jugar con el runner elegido")
    g.add_argument("id")
    g.add_argument("--runner", help="runner a usar (se recuerda para este juego)")
    g.add_argument("--console", help="series-s, series-x o 'none'")
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--backup", action="store_true")
    g.add_argument("--tool", help="umu-run o wine explícitos")
    g.add_argument("extra", nargs="*", help="argumentos extra para el runner")
    g.set_defaults(func=cmd_games)

    g = gsub.add_parser("config", help="cambiar nombre, runner, consola, args o portada")
    g.add_argument("id")
    g.add_argument("--name")
    g.add_argument("--exe")
    g.add_argument("--runner", help="id del runner o 'none' para automático")
    g.add_argument("--console", help="series-s, series-x o 'none'")
    g.add_argument("--args", help="argumentos extra para el runner (cadena con comillas)")
    g.add_argument("--env", action="append",
                   help="variable de entorno del juego CLAVE=VALOR (repetible; vacío borra)")
    backup_group = g.add_mutually_exclusive_group()
    backup_group.add_argument("--backup-before-play", dest="backup_before_play",
                              action="store_const", const=True, default=None,
                              help="hacer copia de seguridad de los datos antes de jugar")
    backup_group.add_argument("--no-backup-before-play", dest="backup_before_play",
                              action="store_const", const=False,
                              help="no hacer copia automática antes de jugar")
    gs_group = g.add_mutually_exclusive_group()
    gs_group.add_argument("--gamescope", dest="gamescope", action="store_const",
                          const=True, default=None,
                          help="lanzar el juego dentro de gamescope")
    gs_group.add_argument("--no-gamescope", dest="gamescope", action="store_const",
                          const=False, help="no usar gamescope")
    mh_group = g.add_mutually_exclusive_group()
    mh_group.add_argument("--mangohud", dest="mangohud", action="store_const",
                          const=True, default=None,
                          help="mostrar el overlay de MangoHud (MANGOHUD=1)")
    mh_group.add_argument("--no-mangohud", dest="mangohud", action="store_const",
                          const=False, help="no usar MangoHud")
    g.add_argument("--cover", help="archivo de imagen o URL")
    g.add_argument("--fetch-cover", action="store_true", help="buscar portada automáticamente")
    g.add_argument("--clear-cover", action="store_true")
    g.set_defaults(func=cmd_games)

    g = gsub.add_parser("cover", help="buscar o fijar la portada de un juego")
    g.add_argument("id")
    g.add_argument("--url")
    g.add_argument("--file")
    g.set_defaults(func=cmd_games)

    g = gsub.add_parser("shortcut", help="crear o quitar el acceso directo del juego")
    g.add_argument("id")
    g.add_argument("--remove", action="store_true")
    g.set_defaults(func=cmd_games)

    g = gsub.add_parser("steam", help="añadir o quitar el juego como no-Steam en Steam")
    g.add_argument("id")
    g.add_argument("--remove", action="store_true")
    g.add_argument("--force", action="store_true",
                   help="modificar aunque Steam esté abierto (puede sobrescribirlo al cerrar)")
    g.set_defaults(func=cmd_games)

    p = sub.add_parser("status", help="runners en ejecución")
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_status)

    p = sub.add_parser("history", help="historial de partidas (duración por sesión)")
    p.add_argument("--limit", type=int, default=20)
    p.add_argument("--json", action="store_true")
    p.set_defaults(func=cmd_history)

    p = sub.add_parser("logs", help="ver el registro de lanzamiento de un runner")
    p.add_argument("id")
    p.add_argument("-n", "--lines", type=int, default=60, help="últimas N líneas")
    p.add_argument("-f", "--follow", action="store_true", help="seguir en tiempo real")
    p.set_defaults(func=cmd_logs)

    p = sub.add_parser("report", help="generar un informe de diagnóstico sanitizado")
    p.add_argument("-o", "--output", help="archivo de salida (por defecto en la caché)")
    p.add_argument("--stdout", action="store_true", help="imprimir el informe")
    p.set_defaults(func=cmd_report)

    p = sub.add_parser("setup", help="preparar un runner por primera vez (--setup)")
    p.add_argument("id")
    p.add_argument("--game", help="id del juego de la biblioteca")
    p.add_argument("--exe", help="ruta del ejecutable si no usas la biblioteca")
    p.add_argument("--dry-run", action="store_true")
    p.add_argument("--tool", help="umu-run o wine explícitos")
    p.set_defaults(func=cmd_setup)

    p = sub.add_parser("stop", help="detener un runner en ejecución")
    p.add_argument("id", nargs="?")
    p.set_defaults(func=cmd_stop)

    p = sub.add_parser("catalog", help="actualizar el catálogo remoto de runners")
    p.add_argument("action", choices=["status", "update", "reset"])
    p.add_argument("--url", help="URL o archivo del catálogo")
    p.set_defaults(func=cmd_catalog)

    p = sub.add_parser("options", help="opciones por runner: args, variables de entorno, tool")
    p.add_argument("id")
    p.add_argument("--args", help="argumentos extra por defecto para este runner")
    p.add_argument("--env", action="append", help="CLAVE=VALOR (repetible; valor vacío borra)")
    p.add_argument("--tool", choices=["auto", "umu-run", "wine"])
    p.add_argument("--clear", action="store_true")
    p.set_defaults(func=cmd_tool)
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
    except OSError as exc:
        warn(f"error: {exc}")
        return 1
    except KeyboardInterrupt:
        return 130
