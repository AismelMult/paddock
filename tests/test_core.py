"""Offline tests for Paddock core: registry, recommend, install, launch, saves.

Run from the repository root:  python3 -m unittest discover -s tests -v
"""

from __future__ import annotations

import hashlib
import io
import json
import os
import tarfile
import tempfile
import time
import unittest
import zipfile
from pathlib import Path

from paddock import (cli, covers, desktop, games, gui, launch, report,
                     runtime, saves, settings, steam, upstream)
from paddock.detect import Hardware
from paddock.health import checks
from paddock.install import install, installed_info, list_installed, uninstall, verify
from paddock.launch import (build_command, build_game_args, launch_log_path, spawn)
from paddock.model import Launch, Release, Runner
from paddock.recommend import rank
from paddock.registry import load_registry
from paddock.saves import backup, list_backups, prune_backups, restore, transfer
from paddock.util import PaddockError


def make_tar(path: Path, files: dict[str, tuple[bytes, int]]) -> Path:
    with tarfile.open(path, "w:gz") as bundle:
        for name, (data, mode) in files.items():
            info = tarfile.TarInfo(name)
            info.size = len(data)
            info.mode = mode
            bundle.addfile(info, io.BytesIO(data))
    return path


def make_zip(path: Path, files: dict[str, tuple[bytes, int]]) -> Path:
    with zipfile.ZipFile(path, "w") as bundle:
        for name, (data, mode) in files.items():
            info = zipfile.ZipInfo(name)
            info.external_attr = mode << 16
            bundle.writestr(info, data)
    return path


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


class TempEnv(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = Path(tempfile.mkdtemp(prefix="paddock-test-"))
        self.addCleanup(lambda: __import__("shutil").rmtree(self.tmp, ignore_errors=True))
        self._old_env = dict(os.environ)
        os.environ["XDG_DATA_HOME"] = str(self.tmp / "data")
        os.environ["XDG_CACHE_HOME"] = str(self.tmp / "cache")
        os.environ["XDG_CONFIG_HOME"] = str(self.tmp / "config")
        self.addCleanup(self._restore_env)

    def _restore_env(self) -> None:
        os.environ.clear()
        os.environ.update(self._old_env)

    def write_catalog(self, body: str) -> Path:
        path = self.tmp / "catalog.toml"
        path.write_text(body, encoding="utf-8")
        return path

    def url_runner(self, archive: Path, *, argv: list[str] | None = None,
                   strip: int = 1, data_dirs: list[str] | None = None,
                   asset: str | None = None, sha: str | None = None) -> Runner:
        release = Release(
            provider="url", asset=asset or archive.name,
            sha256=sha or sha256(archive), url=archive.as_uri(),
            strip_components=strip, executable=None,
        )
        launch = Launch(argv=tuple(argv), backend="native") if argv else None
        return Runner(
            id="demo", name="Demo", summary="", home="", license="MIT",
            release=release, support="supported", vendors=("nvidia",),
            launch=launch, data_dirs=tuple(data_dirs or ()),
        )


class RegistryTests(TempEnv):
    def test_bundled_catalog_is_valid(self) -> None:
        runners = load_registry()
        self.assertIn("vodka", runners)
        self.assertIn("larp-community", runners)
        vodka = runners["vodka"]
        self.assertEqual(vodka.release.sha256,
                         "c56a3d70600d195f42e664536082d6cefac3900d4c818eae5a51639eeb2b1b46")
        self.assertTrue(vodka.runnable)
        self.assertTrue(vodka.installable)
        self.assertTrue(vodka.asset_url().endswith("/v0.7.2/vodka-linux-x86_64.tar.gz"))
        self.assertTrue(runners["larp-community"].runnable)
        self.assertTrue(runners["larp-community"].game_arg)
        self.assertTrue(runners["protonida-next"].runnable)
        self.assertTrue(runners["larp-community"].asset_url().endswith(
            "/v1.3.1/larp-v1.3.1-linux-linux-FULL.zip"))

    def test_rejects_unpinned_runner(self) -> None:
        path = self.write_catalog("""
schema = 1
[[runner]]
id = "bad"
name = "Bad"
home = "x"
license = "MIT"
[runner.release]
provider = "github"
repo = "a/b"
asset = "x.tar.gz"
sha256 = "not-a-hash"
""")
        with self.assertRaises(PaddockError):
            load_registry([path])

    def test_rejects_bad_id_and_unknown_vendor(self) -> None:
        base = """
schema = 1
[[runner]]
id = "{id}"
name = "X"
home = "x"
license = "MIT"
vendors = ["{vendor}"]
[runner.release]
provider = "github"
repo = "a/b"
asset = "x.tar.gz"
sha256 = "{sha}"
"""
        good_sha = "0" * 64
        for rid, vendor in (("Bad ID", "nvidia"), ("ok", "via")):
            path = self.write_catalog(base.format(id=rid, vendor=vendor, sha=good_sha))
            with self.assertRaises(PaddockError):
                load_registry([path])

    def test_user_catalog_overrides_bundled(self) -> None:
        path = self.write_catalog("""
schema = 1
[[runner]]
id = "vodka"
name = "VODKA custom"
home = "x"
license = "MIT"
[runner.release]
provider = "github"
repo = "a/b"
asset = "x.tar.gz"
sha256 = "1111111111111111111111111111111111111111111111111111111111111111"
[runner.launch]
argv = ["./x"]
""")
        runners = load_registry([path])
        self.assertEqual(runners["vodka"].name, "VODKA custom")


class RecommendTests(unittest.TestCase):
    def runner(self, rid: str, vendors: tuple[str, ...], vram: int = 0,
               support: str = "supported", launch: bool = True) -> Runner:
        return Runner(
            id=rid, name=rid, summary="", home="", license="MIT",
            release=Release(provider="url", asset="a", sha256="0" * 64, url="file:///a"),
            support=support, vendors=vendors, vram_min_gb=vram,
            launch=Launch(argv=("./run",)) if launch else None,
        )

    def test_nvidia_machine_prefers_nvidia_runner(self) -> None:
        hw = Hardware(gpu_vendor="nvidia", vram_gb=16)
        nv = self.runner("nv", ("nvidia",), 8)
        amd = self.runner("amd", ("amd",), 8)
        order = [c.runner.id for c in rank([amd, nv], hw)]
        self.assertEqual(order[0], "nv")

    def test_low_vram_is_penalised(self) -> None:
        hw = Hardware(gpu_vendor="nvidia", vram_gb=4)
        heavy = self.runner("heavy", ("nvidia",), 12)
        light = self.runner("light", ("nvidia",), 4)
        self.assertEqual(rank([heavy, light], hw)[0].runner.id, "light")

    def test_install_only_ranks_below_runnable(self) -> None:
        hw = Hardware(gpu_vendor="nvidia", vram_gb=16)
        a = self.runner("a", ("nvidia",), 8, support="install-only", launch=False)
        b = self.runner("b", ("nvidia",), 8)
        self.assertEqual(rank([a, b], hw)[0].runner.id, "b")

    def test_installed_bonus_breaks_ties(self) -> None:
        hw = Hardware(gpu_vendor="nvidia", vram_gb=16)
        a = self.runner("a", ("nvidia",), 8)
        b = self.runner("b", ("nvidia",), 8)
        ranked = rank([a, b], hw, installed_ids={"b"})
        self.assertEqual(ranked[0].runner.id, "b")

    def test_priority_breaks_ties_before_name(self) -> None:
        hw = Hardware(gpu_vendor="nvidia", vram_gb=16)
        a = self.runner("aaa", ("nvidia",), 8)
        b = self.runner("zzz", ("nvidia",), 8)
        b = Runner(**{**b.__dict__, "priority": 10})
        self.assertEqual(rank([a, b], hw)[0].runner.id, "zzz")


class InstallTests(TempEnv):
    def test_tar_install_verify_and_tamper_detection(self) -> None:
        archive = make_tar(self.tmp / "pkg.tar.gz", {
            "pkg/run.sh": (b"#!/bin/sh\necho hi\n", 0o755),
            "pkg/share/data.txt": (b"payload", 0o644),
        })
        runner = self.url_runner(archive, argv=["./run.sh"])
        info = install(runner)
        self.assertEqual(info.version, "latest")
        self.assertEqual(info.path, Path(os.environ["XDG_DATA_HOME"]) / "paddock/runners/demo/latest")
        self.assertTrue((info.path / "run.sh").is_file())
        self.assertTrue(os.access(info.path / "run.sh", os.X_OK))
        self.assertEqual((info.path / "share/data.txt").read_bytes(), b"payload")
        self.assertEqual(verify("demo"), [])
        self.assertEqual(list_installed()["demo"].version, "latest")
        self.assertTrue((info.path.parent / "current").is_symlink())

        (info.path / "share/data.txt").write_bytes(b"tampered")
        self.assertEqual(verify("demo"), ["share/data.txt: hash mismatch"])

        self.assertTrue(uninstall("demo"))
        self.assertIsNone(installed_info("demo"))

    def test_checksum_mismatch_aborts_and_cleans_up(self) -> None:
        archive = make_tar(self.tmp / "pkg.tar.gz", {"pkg/x": (b"x", 0o644)})
        runner = self.url_runner(archive, asset="pkg.tar.gz", sha="0" * 64)
        with self.assertRaises(PaddockError) as ctx:
            install(runner)
        self.assertIn("checksum mismatch", str(ctx.exception))
        self.assertEqual(list_installed(), {})
        leftovers = list(Path(os.environ["XDG_CACHE_HOME"]).rglob("*.part"))
        self.assertEqual(leftovers, [])

    def test_zip_install_and_strip(self) -> None:
        archive = make_zip(self.tmp / "pkg.zip", {
            "top/bin/tool": (b"#!/bin/sh\n", 0o755),
            "top/readme": (b"hi", 0o644),
        })
        runner = self.url_runner(archive, strip=1)
        info = install(runner)
        self.assertTrue((info.path / "bin/tool").is_file())
        self.assertTrue(os.access(info.path / "bin/tool", os.X_OK))
        self.assertEqual(verify("demo"), [])

    def test_path_traversal_is_refused(self) -> None:
        archive = make_tar(self.tmp / "evil.tar.gz", {"../../escape": (b"x", 0o644)})
        runner = self.url_runner(archive, strip=0)
        with self.assertRaises(PaddockError):
            install(runner)
        self.assertFalse((self.tmp / "escape").exists())

    def test_symlink_member_is_refused(self) -> None:
        archive = self.tmp / "links.tar.gz"
        with tarfile.open(archive, "w:gz") as bundle:
            info = tarfile.TarInfo("pkg/link")
            info.type = tarfile.SYMTYPE
            info.linkname = "/etc/passwd"
            bundle.addfile(info)
        runner = self.url_runner(archive)
        with self.assertRaises(PaddockError):
            install(runner)


class LaunchTests(TempEnv):
    def test_native_command_expansion(self) -> None:
        archive = make_tar(self.tmp / "pkg.tar.gz", {
            "pkg/run.sh": (b"#!/bin/sh\n", 0o755),
        })
        runner = self.url_runner(archive, argv=["./run.sh", "{dir}/x"], data_dirs=["{data}/saves"])
        info = install(runner)
        argv, env, cwd = build_command(runner, info, ["--flag", "value"])
        self.assertEqual(argv[0], str(info.path / "run.sh"))
        self.assertEqual(argv[1], str(info.path / "x"))
        self.assertEqual(argv[-2:], ["--flag", "value"])
        self.assertEqual(env["PADDOCK_RUNNER"], "demo")
        self.assertEqual(cwd, info.path)

    def test_gamescope_and_mangohud_wrappers(self) -> None:
        from unittest import mock
        archive = make_tar(self.tmp / "pkg.tar.gz", {"pkg/run.sh": (b"#!/bin/sh\n", 0o755)})
        runner = self.url_runner(archive, argv=["./run.sh"])
        info = install(runner)
        with mock.patch("paddock.launch.shutil.which", return_value="/usr/bin/gamescope"):
            argv, env, _cwd = build_command(
                runner, info, ["--flag"], gamescope=True, mangohud=True)
        self.assertEqual(argv[:3], ["/usr/bin/gamescope", "--", str(info.path / "run.sh")])
        self.assertIn("--flag", argv)
        self.assertEqual(env["MANGOHUD"], "1")
        with mock.patch("paddock.launch.shutil.which", return_value=None):
            with self.assertRaises(PaddockError):
                build_command(runner, info, gamescope=True)

    def test_missing_executable_raises(self) -> None:
        archive = make_tar(self.tmp / "pkg.tar.gz", {"pkg/x": (b"x", 0o644)})
        runner = self.url_runner(archive, argv=["./nope"])
        info = install(runner)
        with self.assertRaises(PaddockError):
            build_command(runner, info)

    def test_missing_requires_is_reported(self) -> None:
        archive = make_tar(self.tmp / "pkg.tar.gz", {"pkg/run.sh": (b"#!/bin/sh\n", 0o755)})
        runner = self.url_runner(archive, argv=["./run.sh"])
        runner = Runner(**{**runner.__dict__, "requires": ("paddock-no-such-command",)})
        info = install(runner)
        with self.assertRaises(PaddockError) as ctx:
            build_command(runner, info)
        self.assertIn("paddock-no-such-command", str(ctx.exception))

    def test_install_only_runner_cannot_launch(self) -> None:
        runner = Runner(
            id="x", name="x", summary="", home="", license="MIT",
            release=Release(provider="url", asset="a", sha256="0" * 64, url="file:///a"),
            support="install-only", launch=None,
        )
        info = installed_info("x")
        self.assertIsNone(info)
        with self.assertRaises(PaddockError):
            build_command(runner, None)  # type: ignore[arg-type]

    def test_spawn_runs_detached_and_writes_a_log(self) -> None:
        marker = self.tmp / "spawned.txt"
        archive = make_tar(self.tmp / "pkg.tar.gz", {
            "pkg/run.sh": (b"#!/bin/sh\nprintf spawned > \"$PADDOCK_TEST_MARKER\"\n", 0o755),
        })
        runner = self.url_runner(archive, argv=["./run.sh"])
        runner = Runner(**{**runner.__dict__, "launch": Launch(
            argv=("./run.sh",), env={"PADDOCK_TEST_MARKER": str(marker)})})
        info = install(runner)
        process = spawn(runner, info)
        for _ in range(100):
            if marker.exists():
                break
            time.sleep(0.05)
        self.assertEqual(process.wait(timeout=5), 0)
        self.assertEqual(marker.read_text(), "spawned")
        log = launch_log_path("demo")
        self.assertTrue(log.is_file())
        self.assertIn("run.sh", log.read_text())


class SavesTests(TempEnv):
    def test_backup_and_restore_round_trip(self) -> None:
        data = Path(os.environ["XDG_DATA_HOME"]) / "paddock/data/demo/saves"
        data.mkdir(parents=True)
        (data / "slot1.sav").write_bytes(b"progress")
        runner = Runner(
            id="demo", name="Demo", summary="", home="", license="MIT",
            release=Release(provider="url", asset="a", sha256="0" * 64, url="file:///a"),
            data_dirs=("{data}/saves",),
        )
        archive = backup(runner, note="test")
        self.assertTrue(archive.is_file())
        self.assertEqual(len(list_backups("demo")), 1)

        (data / "slot1.sav").write_bytes(b"corrupted")
        (data / "slot2.sav").write_bytes(b"new")
        restore(runner, archive)
        self.assertEqual((data / "slot1.sav").read_bytes(), b"progress")
        self.assertFalse((data / "slot2.sav").exists())
        # a pre-restore safety copy was written
        self.assertGreaterEqual(len(list_backups("demo")), 2)

    def test_backup_without_data_fails_cleanly(self) -> None:
        runner = Runner(
            id="empty", name="Empty", summary="", home="", license="MIT",
            release=Release(provider="url", asset="a", sha256="0" * 64, url="file:///a"),
            data_dirs=("{data}/missing",),
        )
        with self.assertRaises(PaddockError):
            backup(runner)


class CliTests(TempEnv):
    def test_update_accepts_yes_after_subcommand(self) -> None:
        from paddock.cli import build_parser
        args = build_parser().parse_args(["update", "--yes"])
        self.assertTrue(args.yes)

    def test_settings_remember_the_game_path(self) -> None:
        from paddock import settings
        self.assertIsNone(settings.game_path("demo"))
        settings.set_game_path("demo", "/games/demo.exe")
        self.assertEqual(settings.game_path("demo"), "/games/demo.exe")
        path = Path(os.environ["XDG_CONFIG_HOME"]) / "paddock/settings.json"
        self.assertTrue(path.is_file())
        self.assertEqual(settings.theme(), "system")
        settings.set_theme("light")
        self.assertEqual(settings.theme(), "light")
        with self.assertRaises(PaddockError):
            settings.set_theme("neon")

    def test_prune_backups_keeps_newest(self) -> None:
        data = Path(os.environ["XDG_DATA_HOME"]) / "paddock/data/demo/saves"
        data.mkdir(parents=True)
        (data / "slot.sav").write_bytes(b"x")
        runner = Runner(
            id="demo", name="Demo", summary="", home="", license="MIT",
            release=Release(provider="url", asset="a", sha256="0" * 64, url="file:///a"),
            data_dirs=("{data}/saves",),
        )
        for note in ("a", "b", "c", "d"):
            backup(runner, note=note)
        removed = prune_backups("demo", keep=2)
        self.assertEqual(2, len(removed))
        remaining = [p.name for p in list_backups("demo")]
        self.assertEqual(2, len(remaining))
        self.assertTrue(all(name.endswith(("-c.tar.gz", "-d.tar.gz")) for name in remaining))
        self.assertEqual([], prune_backups("demo", keep=5))
        self.assertEqual(2, len(prune_backups("demo", keep=0)))
        self.assertEqual([], list_backups("demo"))

    def test_game_shortcut_install_and_remove(self) -> None:
        import contextlib
        folder = self.tmp / "Shortcut_Game"
        (folder / "game").mkdir(parents=True)
        (folder / "game" / "game_scarlett_master.exe").write_bytes(b"MZ")
        game = games.add_game(folder, name="Shortcut Game")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(cli.main(["games", "shortcut", game.id]), 0)
        entry = desktop.game_entry_path(game.id)
        self.assertTrue(entry.is_file())
        text = entry.read_text(encoding="utf-8")
        self.assertIn("Name=Shortcut Game", text)
        self.assertIn(f"games play {game.id}", text)
        self.assertIn("Icon=io.github.paddockhub.Paddock", text)
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(cli.main(["games", "shortcut", game.id, "--remove"]), 0)
        self.assertFalse(entry.exists())

    def test_desktop_entry_install_and_remove(self) -> None:
        entry, icon = desktop.install()
        self.assertTrue(entry.is_file())
        self.assertTrue(icon.is_file())
        self.assertTrue(desktop.installed())
        exec_line = next(line for line in entry.read_text(encoding="utf-8").splitlines()
                         if line.startswith("Exec="))
        self.assertTrue(exec_line.endswith(" gui"))
        self.assertEqual(len(desktop.remove()), 2)
        self.assertFalse(desktop.installed())

    def test_list_json_and_recommend_json(self) -> None:
        import contextlib
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.main(["list", "--json"])
        self.assertEqual(code, 0)
        data = json.loads(out.getvalue())
        ids = {r["id"] for r in data["runners"]}
        self.assertIn("vodka", ids)

    def test_logs_command_prints_the_tail(self) -> None:
        import contextlib
        log = launch_log_path("vodka")
        log.parent.mkdir(parents=True, exist_ok=True)
        log.write_text("uno\ndos\ntres\n", encoding="utf-8")
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.main(["logs", "vodka", "-n", "2"])
        self.assertEqual(code, 0)
        self.assertEqual(out.getvalue().strip(), "dos\ntres")

    def test_report_is_written_and_sanitized(self) -> None:
        import contextlib
        settings.set_runner_options(
            "vodka", args=[str(Path.home() / "mi-juego")],
            env={"SECRET_KEY": "valor_supersecreto"}, tool="wine")
        settings.accept_license("vodka", "GPL-3.0-or-later")
        log = launch_log_path("vodka")
        log.parent.mkdir(parents=True, exist_ok=True)
        log.write_text(f"linea con {Path.home()}/secreto\n", encoding="utf-8")
        folder = self.tmp / "Demo_Game"
        (folder / "game").mkdir(parents=True)
        (folder / "game" / "game_scarlett_master.exe").write_bytes(b"MZ")
        game = games.add_game(folder, runner="vodka", console="series-s")
        games.update_game(game.id, env={"GAME_SECRET": "no_debe_salir"})
        target = self.tmp / "report.txt"
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.main(["report", "--output", str(target)])
        self.assertEqual(code, 0)
        self.assertEqual(out.getvalue().strip(), str(target))
        text = target.read_text(encoding="utf-8")
        self.assertIn("Paddock diagnostic report", text)
        self.assertIn("VODKA", text)
        self.assertIn("Demo_Game", text)
        self.assertIn("SECRET_KEY", text)
        self.assertNotIn("valor_supersecreto", text)
        self.assertNotIn("no_debe_salir", text)
        self.assertIn("~/secreto", text)
        self.assertNotIn(str(Path.home()), text)
        self.assertIn("~/mi-juego", text)

    def test_unknown_runner_is_a_clean_error(self) -> None:
        import contextlib
        err = io.StringIO()
        with contextlib.redirect_stderr(err):
            code = cli.main(["install", "does-not-exist"])
        self.assertEqual(code, 1)
        self.assertIn("runner desconocido", err.getvalue())

    def test_info_shows_pin_and_update_reports_installed_state(self) -> None:
        import contextlib
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(cli.main(["info", "vodka"]), 0)
            self.assertEqual(cli.main(["update"]), 0)
        text = out.getvalue()
        self.assertIn("c56a3d70600d195f42e664536082d6cefac3900d4c818eae5a51639eeb2b1b46", text)
        self.assertIn("No hay runners instalados", text)


class GameLibraryTests(TempEnv):
    def make_game(self, name: str = "My_Cool_Game_--_repack",
                  exe_name: str = "game_scarlett_master.exe") -> Path:
        folder = self.tmp / name
        (folder / "game").mkdir(parents=True)
        (folder / "game" / exe_name).write_bytes(b"MZ fake")
        (folder / "setup.exe").write_bytes(b"MZ setup")
        return folder

    def test_add_update_play_counts_and_remove(self) -> None:
        folder = self.make_game()
        game = games.add_game(folder)
        self.assertEqual(game.id, "my-cool-game")
        self.assertEqual(game.name, "My Cool Game")
        self.assertEqual(game.exe, (folder / "game/game_scarlett_master.exe").resolve())
        self.assertEqual(games.add_game(folder).id, game.id)  # no duplicates

        updated = games.update_game(game.id, runner="larp-community",
                                    console="series-s", args=["--foo", "bar"],
                                    env={"VKD3D_CONFIG": "dxr11"})
        self.assertEqual(updated.runner, "larp-community")
        self.assertEqual(updated.args, ("--foo", "bar"))
        self.assertEqual(updated.env, {"VKD3D_CONFIG": "dxr11"})
        self.assertEqual(games.get_game(game.id).env, {"VKD3D_CONFIG": "dxr11"})
        with self.assertRaises(PaddockError):
            games.update_game(game.id, env={"BAD KEY": "1"})
        played = games.record_play(game.id)
        self.assertEqual(played.runs, 1)
        self.assertIsNotNone(played.last_played)
        self.assertEqual(games.last_played_game().id, game.id)
        self.assertTrue(games.remove_game(game.id))
        self.assertEqual(games.list_games(), [])
        self.assertFalse(games.remove_game(game.id))

    def test_scan_finds_games_and_skips_repack_setup(self) -> None:
        folder = self.make_game()
        repack = self.tmp / "repack"
        repack.mkdir()
        (repack / "setup.exe").write_bytes(b"MZ setup")
        tools = self.tmp / "tools"
        tools.mkdir()
        (tools / "vodka.exe").write_bytes(b"MZ tool")
        candidates = games.scan([self.tmp])
        self.assertEqual([c.exe for c in candidates],
                         [(folder / "game/game_scarlett_master.exe").resolve()])
        added = games.scan_and_add([self.tmp])
        self.assertEqual(len(added), 1)
        self.assertEqual(games.scan_and_add([self.tmp]), [])

    def test_add_file_path_and_missing_exe(self) -> None:
        folder = self.make_game()
        exe = folder / "game" / "game_scarlett_master.exe"
        game = games.add_game(exe, name="Custom Name")
        self.assertEqual(game.path, folder.resolve())
        self.assertEqual(game.name, "Custom Name")
        with self.assertRaises(PaddockError):
            games.add_game(self.tmp / "nope")

    def test_local_cover_and_title_matching(self) -> None:
        folder = self.make_game()
        png = (b"\x89PNG\r\n\x1a\n" + b"\x00" * 64)
        (folder / "cover.png").write_bytes(png)
        game = games.add_game(folder)
        self.assertEqual(covers.local_cover(folder), folder / "cover.png")
        path = covers.save_cover(game, png)
        self.assertEqual(path.name, "my-cool-game.png")
        self.assertEqual(games.get_game(game.id).cover, "my-cool-game.png")
        self.assertEqual(covers.cover_path(games.get_game(game.id)), path)
        with self.assertRaises(PaddockError):
            covers.save_cover(game, b"not an image")
        self.assertTrue(covers.title_match("ELDEN RING", "ELDEN RING"))
        self.assertTrue(covers.title_match("Grand Theft Auto VI", "Grand Theft Auto VI"))
        self.assertFalse(covers.title_match(
            "Grand Theft Auto VI", "Grand Theft Auto: Vice City – The Definitive Edition"))

    def test_runner_avatar_owner_and_cache(self) -> None:
        self.assertEqual(covers._github_owner("skuza-oss/vodka", ""), "skuza-oss")
        self.assertEqual(covers._github_owner(None, "https://github.com/larpcity/larp"),
                         "larpcity")
        self.assertIsNone(covers._github_owner("bad owner/repo", ""))
        runner = Runner(
            id="demo", name="Demo", summary="", home="https://github.com/acme/demo",
            license="MIT",
            release=Release(provider="url", asset="a", sha256="0" * 64, url="file:///a"),
        )
        self.assertFalse(covers.runner_avatar_path("demo").exists())
        path = covers.runner_avatar_path("demo")
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"cached-avatar" * 40)
        self.assertEqual(covers.fetch_runner_avatar(runner), path)


class SteamTests(TempEnv):
    def make_game(self, name: str = "Juego Prueba") -> games.Game:
        folder = self.tmp / "Steam_Game"
        (folder / "game").mkdir(parents=True)
        (folder / "game" / "game_scarlett_master.exe").write_bytes(b"MZ")
        return games.add_game(folder, name=name, console="series-s")

    def test_shortcuts_roundtrip_add_update_remove(self) -> None:
        from unittest import mock
        root = self.tmp / "Steam"
        config = root / "userdata" / "123" / "config"
        config.mkdir(parents=True)
        path = config / "shortcuts.vdf"
        existing = {
            "0": {
                "appid": -123456, "AppName": "Viejo", "Exe": '"/old/game"',
                "LaunchOptions": "", "tags": {"0": "favorito"},
            }
        }
        original = steam.serialize_shortcuts(existing)
        self.assertEqual(steam.parse_shortcuts(original), existing)
        self.assertEqual(steam.serialize_shortcuts(existing), original)
        path.write_bytes(original)

        game = self.make_game()
        self.assertFalse(steam.has_shortcut(game.id, root=root))
        with mock.patch("paddock.steam._paddock_executable", return_value="/usr/bin/paddock"):
            out_path, action, appid = steam.add_game(game, root=root)
        self.assertEqual(out_path, path)
        self.assertEqual(action, "añadido")
        shortcuts = steam.parse_shortcuts(path.read_bytes())
        self.assertEqual(set(shortcuts), {"0", "1"})
        self.assertEqual(shortcuts["0"], existing["0"])
        entry = shortcuts["1"]
        self.assertEqual(entry["AppName"], "Juego Prueba")
        self.assertEqual(entry["Exe"], '"/usr/bin/paddock"')
        self.assertEqual(entry["LaunchOptions"], f"games play {game.id}")
        self.assertEqual(entry["tags"], {})
        self.assertEqual(entry["appid"], appid)
        self.assertGreaterEqual(appid & 0xFFFFFFFF, 0x80000000)
        self.assertTrue(steam.has_shortcut(game.id, root=root))
        self.assertTrue((config / "shortcuts.vdf.bak").is_file())

        with mock.patch("paddock.steam._paddock_executable", return_value="/usr/bin/paddock"):
            _, action2, _ = steam.add_game(game, root=root)
        self.assertEqual(action2, "actualizado")
        self.assertEqual(len(steam.parse_shortcuts(path.read_bytes())), 2)

        _, removed = steam.remove_game(game, root=root)
        self.assertTrue(removed)
        remaining = steam.parse_shortcuts(path.read_bytes())
        self.assertEqual(list(remaining), ["0"])
        self.assertEqual(remaining["0"], existing["0"])
        self.assertFalse(steam.has_shortcut(game.id, root=root))
        self.assertEqual(steam.remove_game(game, root=root)[1], False)

    def test_invalid_shortcuts_file_is_refused_untouched(self) -> None:
        root = self.tmp / "Steam"
        config = root / "userdata" / "123" / "config"
        config.mkdir(parents=True)
        path = config / "shortcuts.vdf"
        broken = b"\x00shortcuts\x00\x000\x00\x01AppName\x00Bad\xffname\x00\x08\x08\x08"
        path.write_bytes(broken)
        game = self.make_game()
        from unittest import mock
        with mock.patch("paddock.steam._paddock_executable", return_value="/usr/bin/paddock"):
            with self.assertRaises(PaddockError):
                steam.add_game(game, root=root)
        self.assertEqual(path.read_bytes(), broken)


class VersionTests(unittest.TestCase):
    def test_version_is_consistent_across_files(self) -> None:
        import re
        import tomllib
        from paddock import __version__

        root = Path(__file__).resolve().parent.parent
        pyproject = tomllib.loads((root / "pyproject.toml").read_text(encoding="utf-8"))
        self.assertEqual(pyproject["project"]["version"], __version__)
        pkgbuild = (root / "packaging" / "PKGBUILD").read_text(encoding="utf-8")
        match = re.search(r"^pkgver=([0-9.]+)$", pkgbuild, re.MULTILINE)
        self.assertIsNotNone(match)
        self.assertEqual(match.group(1), __version__)
        # pkgver() también debe generar la versión actual (antes seguía en 0.7.0).
        fn = re.search(r"^pkgver\(\) \{.*?printf '([0-9.]+)\.r%s\.g%s'",
                       pkgbuild, re.MULTILINE | re.DOTALL)
        self.assertIsNotNone(fn)
        self.assertEqual(fn.group(1), __version__)
        import json
        win_pkg = json.loads((root / "windows" / "package.json").read_text(encoding="utf-8"))
        self.assertEqual(win_pkg["version"], __version__)
        readme = (root / "README.md").read_text(encoding="utf-8")
        self.assertIn(f"| Versión | {__version__} |", readme)
        changelog = (root / "CHANGELOG.md").read_text(encoding="utf-8")
        self.assertIn(f"## [{__version__}]", changelog)


class HealthTests(TempEnv):
    def test_recent_proton_check(self) -> None:
        def proton_check(protons: list[str]):
            hardware = Hardware(gpu_vendor="nvidia", vram_gb=16, protons=protons)
            return next(c for c in checks(hardware, {}) if "Proton reciente" in c.label)

        self.assertFalse(proton_check(["GE-Proton11-3"]).ok)
        self.assertTrue(proton_check(["GE-Proton11-16"]).ok)
        self.assertTrue(proton_check(["Proton - Experimental"]).ok)
        self.assertFalse(proton_check([]).ok)


class RuntimeTests(TempEnv):
    def test_spawned_run_is_tracked_and_stopped_with_children(self) -> None:
        child_pid = self.tmp / "child.pid"
        script = self.tmp / "pkg" / "run.sh"
        script.parent.mkdir()
        script.write_text(
            "#!/bin/sh\n"
            f"sleep 120 &\necho $! > '{child_pid}'\nwait\n",
            encoding="utf-8")
        script.chmod(0o755)
        archive = make_tar(self.tmp / "pkg.tar.gz", {
            "pkg/run.sh": (script.read_bytes(), 0o755),
        })
        runner = self.url_runner(archive, argv=["./run.sh"])
        info = install(runner)
        process = spawn(runner, info, game_id="g1", game_name="Demo Game")
        record = process.paddock_run
        self.assertTrue(record.tag)
        for _ in range(100):
            if child_pid.exists():
                break
            time.sleep(0.05)
        self.assertTrue(child_pid.exists())

        runs = runtime.active_runs()
        self.assertEqual(len(runs), 1)
        active = runs[0]
        self.assertEqual(active.record.runner_id, "demo")
        self.assertEqual(active.record.game_name, "Demo Game")
        self.assertIn(process.pid, active.pids)
        self.assertIn(int(child_pid.read_text().strip()), active.pids)
        self.assertGreater(active.memory_bytes, 0)
        self.assertEqual(runtime.running_for("demo")[0].record.tag, record.tag)

        self.assertTrue(runtime.stop_run(active, grace=1.0))
        process.wait(timeout=5)
        self.assertEqual(runtime.active_runs(), [])
        child = int(child_pid.read_text().strip())
        self.assertFalse(Path(f"/proc/{child}").exists()
                         and Path(f"/proc/{child}/stat").read_text().split(")")[1].split()[0] != "Z")
        history = runtime.list_history(limit=5)
        self.assertEqual(len(history), 1)
        self.assertEqual(history[0]["game_id"], "g1")
        self.assertEqual(history[0]["game_name"], "Demo Game")
        self.assertEqual(history[0]["runner"], "demo")
        self.assertGreaterEqual(history[0]["seconds"], 0)
        stats = runtime.play_stats(game_id="g1")
        self.assertEqual(stats["sessions"], 1)
        self.assertIsNotNone(stats["last"])
        self.assertEqual(runtime.play_stats(runner_id="other")["sessions"], 0)
        self.assertEqual(runtime.list_history(game_id="nope"), [])

    def test_launch_log_is_rotated_when_it_grows_too_large(self) -> None:
        archive = make_tar(self.tmp / "pkg.tar.gz", {"pkg/run.sh": (b"#!/bin/sh\n", 0o755)})
        runner = self.url_runner(archive, argv=["./run.sh"])
        info = install(runner)
        log = launch_log_path("demo")
        log.parent.mkdir(parents=True, exist_ok=True)
        log.write_text("old-content-" * 20, encoding="utf-8")
        old_limit = launch.LOG_ROTATE_BYTES
        launch.LOG_ROTATE_BYTES = 10
        self.addCleanup(setattr, launch, "LOG_ROTATE_BYTES", old_limit)
        process = spawn(runner, info)
        self.assertEqual(process.wait(timeout=5), 0)
        rotated = log.parent / "launch.log.1"
        self.assertTrue(rotated.is_file())
        self.assertIn("old-content", rotated.read_text(encoding="utf-8"))
        self.assertNotIn("old-content", log.read_text(encoding="utf-8"))
        self.assertIn("run.sh", log.read_text(encoding="utf-8"))

    def test_dead_run_is_finalized_once_on_cleanup(self) -> None:
        archive = make_tar(self.tmp / "pkg.tar.gz", {"pkg/run.sh": (b"#!/bin/sh\nexit 0\n", 0o755)})
        runner = self.url_runner(archive, argv=["./run.sh"])
        info = install(runner)
        process = spawn(runner, info)
        process.wait(timeout=5)
        self.assertEqual(runtime.active_runs(), [])
        self.assertEqual(runtime.active_runs(), [])
        history = runtime.list_history()
        self.assertEqual(len(history), 1)
        self.assertFalse(list(runtime.runs_dir().glob("*.json")))

    def test_stop_without_runs_is_harmless(self) -> None:
        self.assertEqual(runtime.active_runs(), [])
        self.assertEqual(runtime.stop_all(grace=0.1), 0)


class TransferAndOptionsTests(TempEnv):
    def test_transfer_copies_data_and_backs_up_target(self) -> None:
        data_home = Path(os.environ["XDG_DATA_HOME"])
        runner_a = Runner(
            id="a", name="A", summary="", home="", license="MIT",
            release=Release(provider="url", asset="a", sha256="0" * 64, url="file:///a"),
            data_dirs=(str(data_home / "a-data"), str(data_home / ".cache/a-cache")),
        )
        runner_b = Runner(
            id="b", name="B", summary="", home="", license="MIT",
            release=Release(provider="url", asset="a", sha256="0" * 64, url="file:///a"),
            data_dirs=(str(data_home / "b-data"),),
        )
        (data_home / "a-data/profiles/1").mkdir(parents=True)
        (data_home / "a-data/profiles/1/slot.sav").write_bytes(b"save")
        (data_home / ".cache/a-cache").mkdir(parents=True)
        (data_home / ".cache/a-cache/cache.bin").write_bytes(b"cache")
        (data_home / "b-data").mkdir()
        (data_home / "b-data/old.sav").write_bytes(b"old")

        destination, copied = transfer(runner_a, runner_b)
        self.assertEqual(copied, 1)
        self.assertEqual((data_home / "b-data/profiles/1/slot.sav").read_bytes(), b"save")
        self.assertFalse((data_home / "b-data/cache.bin").exists())
        self.assertGreaterEqual(len(list_backups("b")), 1)  # pre-transfer safety copy
        with self.assertRaises(PaddockError):
            transfer(runner_a, runner_a)

    def test_runner_options_apply_env_args_and_tool(self) -> None:
        archive = make_tar(self.tmp / "pkg.tar.gz", {
            "pkg/run.sh": (b"#!/bin/sh\n", 0o755),
        })
        runner = self.url_runner(archive, argv=["./run.sh"])
        info = install(runner)
        settings.set_runner_options(
            runner.id, args=["--extra", "{dir}"], env={"MY_VAR": "{home}/x"}, tool="wine")
        options = settings.runner_options(runner.id)
        self.assertEqual(options["tool"], "wine")
        argv, env, _cwd = build_command(runner, info)
        self.assertEqual(env["MY_VAR"], f"{Path.home()}/x")
        self.assertEqual(env["PADDOCK_RUNNER"], "demo")
        with self.assertRaises(PaddockError):
            settings.set_runner_options(runner.id, tool="not-a-tool")

    def test_build_game_args_orders_exe_console_setup_and_extra(self) -> None:
        base = Runner(
            id="r", name="R", summary="", home="", license="MIT",
            release=Release(provider="url", asset="a", sha256="0" * 64, url="file:///a"),
            game_arg=True, console_arg="--console", consoles=("series-s", "series-x"),
            setup_arg="--setup",
        )
        exe = self.tmp / "game.exe"
        exe.write_bytes(b"MZ")
        settings.set_runner_options("r", args=["--default"])
        args = build_game_args(base, exe=exe, console="series-s",
                               extra=["--foo"], setup=True)
        self.assertEqual(args, [str(exe), "--console", "series-s", "--setup", "--foo", "--default"])
        with self.assertRaises(PaddockError):
            build_game_args(base, exe=exe, console="series-z")
        self.assertEqual(build_game_args(base, exe=None, console=None), ["--default"])


class CatalogAndUpstreamTests(TempEnv):
    CATALOG = """
schema = 1

[[runner]]
id = "demo"
name = "Demo"
summary = "s"
home = "https://example.invalid/demo"
license = "MIT"
support = "supported"
vendors = ["nvidia"]
priority = 3
game_arg = true
console_arg = "--console"
consoles = ["series-s", "series-x"]
setup_arg = "--setup"
data_dirs = ["{{data}}/saves"]
requires = ["bash"]
notes = "line1\\nline2"

[runner.release]
provider = "github"
repo = "a/b"
tag = "v0.1.0"
asset = "demo-v0.1.0-linux.zip"
sha256 = "{sha}"

[runner.launch]
backend = "native"
argv = ["./run.sh"]
env = {{ DEMO = "1" }}
"""

    def test_remote_catalog_update_and_reset(self) -> None:
        import contextlib
        source = self.write_catalog(self.CATALOG.format(sha="a" * 64))
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.main(["catalog", "update", "--url", source.as_uri()])
        self.assertEqual(code, 0)
        self.assertTrue(upstream.remote_catalog_path().is_file())
        self.assertIn("Catálogo actualizado", out.getvalue())
        runners = load_registry(None)
        self.assertIn("demo", runners)
        self.assertEqual(runners["demo"].name, "Demo")
        # the downloaded file alone must also be valid
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(cli.main(["catalog", "reset"]), 0)
        self.assertFalse(upstream.remote_catalog_path().exists())

    def test_remote_catalog_rejects_invalid_document(self) -> None:
        bad = self.write_catalog("schema = 1\n[[runner]]\nid='x'\n")
        with self.assertRaises(PaddockError):
            upstream.fetch_catalog(bad.as_uri())
        self.assertFalse(upstream.remote_catalog_path().exists())

    def test_serialize_round_trip_and_pins_merge(self) -> None:
        path = self.write_catalog(self.CATALOG.format(sha="b" * 64))
        runner = load_registry([path])["demo"]
        self.assertEqual(runner.console_arg, "--console")
        self.assertEqual(runner.consoles, ("series-s", "series-x"))
        self.assertEqual(runner.setup_arg, "--setup")
        new_runner = Runner(**{**runner.__dict__, "release": Release(
            **{**runner.release.__dict__, "tag": "v0.2.0", "asset": "demo-v0.2.0-linux.zip",
               "sha256": "c" * 64})})
        written = upstream.write_pins({"demo": new_runner})
        self.assertTrue(written.is_file())
        reread = upstream.read_pins()["demo"]
        self.assertEqual(reread.release.tag, "v0.2.0")
        self.assertEqual(reread.release.sha256, "c" * 64)
        self.assertEqual(reread.consoles, ("series-s", "series-x"))
        self.assertEqual(reread.launch.env, {"DEMO": "1"})
        self.assertEqual(reread.notes, "line1\nline2")
        # pinned entries are loaded as user catalog overrides
        merged = load_registry()
        self.assertEqual(merged["demo"].release.tag, "v0.2.0")
        second = Runner(**{**new_runner.__dict__, "id": "second", "name": "Second"})
        upstream.write_pins({"demo": runner, "second": second})
        self.assertEqual(set(upstream.read_pins()), {"demo", "second"})

    def test_choose_asset_and_version_order(self) -> None:
        runner = Runner(
            id="demo", name="Demo", summary="", home="", license="MIT",
            release=Release(provider="github", repo="a/b", tag="v1.3.1",
                            asset="larp-v1.3.1-linux-FULL.zip", sha256="0" * 64),
        )
        assets = [
            {"name": "larp-v1.4.0-windows-FULL.zip", "browser_download_url": "u1"},
            {"name": "larp-v1.4.0-linux-FULL.zip", "browser_download_url": "u2"},
        ]
        chosen = upstream.choose_asset(runner, assets, "v1.4.0")
        self.assertEqual(chosen["browser_download_url"], "u2")
        unchanged = Runner(**{**runner.__dict__, "release": Release(
            **{**runner.release.__dict__, "asset": "tool-linux.tar.gz", "tag": "v0.7.2"})})
        self.assertEqual(upstream.choose_asset(
            unchanged, [{"name": "tool-linux.tar.gz", "browser_download_url": "u3"}],
            "v0.8.0")["browser_download_url"], "u3")
        self.assertIsNone(upstream.choose_asset(runner, [], "v1.4.0"))
        self.assertLess(upstream._version_key("v0.7.2"), upstream._version_key("v0.8.0"))
        self.assertLess(upstream._version_key("v1.3.9"), upstream._version_key("v1.3.10"))

    def test_install_requires_license_acceptance(self) -> None:
        import contextlib
        archive = make_tar(self.tmp / "pkg.tar.gz", {"run.sh": (b"#!/bin/sh\n", 0o755)})
        sha = sha256(archive)
        catalog = self.write_catalog(self.CATALOG.format(sha=sha).replace(
            'provider = "github"\nrepo = "a/b"\ntag = "v0.1.0"\nasset = "demo-v0.1.0-linux.zip"',
            f'provider = "url"\nurl = "{archive.as_uri()}"\nasset = "{archive.name}"'))
        err = io.StringIO()
        with contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
            code = cli.main(["--catalog", str(catalog), "install", "demo"])
        self.assertEqual(code, 1)
        self.assertIn("licencia no aceptada", err.getvalue())
        self.assertEqual(list_installed(), {})

        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.main(["--catalog", str(catalog), "install", "demo", "--accept-license"])
        self.assertEqual(code, 0)
        self.assertIn("Instalado en", out.getvalue())
        self.assertTrue(settings.license_accepted("demo", "MIT"))
        self.assertIn("demo", list_installed())

        # backup-before-play runs automatically on launch
        from unittest import mock
        data_dir = Path(os.environ["XDG_DATA_HOME"]) / "paddock/data/demo/saves"
        data_dir.mkdir(parents=True, exist_ok=True)
        (data_dir / "slot.sav").write_bytes(b"save")
        folder2 = self.tmp / "Backup_Game"
        (folder2 / "game").mkdir(parents=True)
        exe2 = folder2 / "game" / "game_scarlett_master.exe"
        exe2.write_bytes(b"MZ")
        game2 = games.add_game(folder2, runner="demo", console="series-s")
        games.update_game(game2.id, backup=True)
        with mock.patch("paddock.cli.launch") as fake_launch, \
                contextlib.redirect_stdout(io.StringIO()):
            code = cli.main(["--catalog", str(catalog), "games", "play", game2.id])
        self.assertEqual(code, 0)
        fake_launch.assert_called_once()
        self.assertEqual(len(list_backups("demo")), 1)
        self.assertIn("pre-play", list_backups("demo")[0].name)

        # gamescope + mangohud per-game flags are applied by the launcher
        games.update_game(game2.id, gamescope=True, mangohud=True)
        out = io.StringIO()
        with mock.patch("paddock.launch.shutil.which", return_value="/usr/bin/gamescope"), \
                contextlib.redirect_stdout(out):
            code = cli.main(["--catalog", str(catalog), "games", "play",
                             game2.id, "--dry-run"])
        self.assertEqual(code, 0)
        self.assertIn("gamescope: sí", out.getvalue())
        self.assertIn("env: MANGOHUD=1", out.getvalue())
        self.assertIn("/usr/bin/gamescope --", out.getvalue())
        games.update_game(game2.id, gamescope=False, mangohud=False)

        # preparation tracking + CLI setup dry-run resolves game, console, setup flag
        self.assertIsNone(settings.prepared("demo"))
        entry = settings.mark_prepared("demo", "v0.1.0")
        self.assertEqual(settings.prepared("demo")["version"], "v0.1.0")
        self.assertEqual(entry["version"], "v0.1.0")

        folder = self.tmp / "My_Game_--_repack"
        (folder / "game").mkdir(parents=True)
        exe = folder / "game" / "game_master.exe"
        exe.write_bytes(b"MZ")
        game = games.add_game(folder, runner="demo", console="series-s")
        games.update_game(game.id, env={"FOO": "bar"})
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.main(["--catalog", str(catalog), "setup", "demo",
                             "--game", game.id, "--dry-run"])
        self.assertEqual(code, 0)
        text = out.getvalue()
        self.assertIn("--console series-s", text)
        self.assertIn("--setup", text)
        self.assertIn(str(exe.resolve()), text)

        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.main(["--catalog", str(catalog), "games", "play", game.id, "--dry-run"])
        self.assertEqual(code, 0)
        self.assertIn("env: FOO=bar", out.getvalue())

        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = cli.main(["history", "--json"])
        self.assertEqual(code, 0)
        self.assertIsInstance(json.loads(out.getvalue()), list)


class GuiReexecTests(TempEnv):
    def _invoke(self, catalog_paths):
        from unittest import mock
        fake_python = self.tmp / "python3"
        fake_python.write_text("#!/bin/sh\n", encoding="utf-8")
        env = {k: v for k, v in os.environ.items() if k != gui.REEXEC_FLAG}
        with mock.patch.dict(os.environ, env, clear=True), \
                mock.patch.object(gui, "SYSTEM_PYTHON", fake_python), \
                mock.patch.object(gui.sys, "prefix", "/venv"), \
                mock.patch.object(gui.sys, "base_prefix", "/usr"), \
                mock.patch("paddock.gui.os.execvpe") as execvpe:
            result = gui._reexec_with_system_python(catalog_paths)
        self.assertFalse(result)
        return execvpe.call_args.args

    def test_reexec_without_catalogs(self) -> None:
        program, argv, _env = self._invoke(None)
        expected = str(self.tmp / "python3")
        self.assertEqual(program, expected)
        self.assertEqual(argv, [expected, "-m", "paddock", "gui"])

    def test_reexec_with_catalogs_puts_global_options_before_gui(self) -> None:
        catalogs = [self.tmp / "a.toml", self.tmp / "b.toml"]
        program, argv, env = self._invoke(catalogs)
        expected = str(self.tmp / "python3")
        self.assertEqual(program, expected)
        self.assertEqual(argv, [
            expected, "-m", "paddock",
            "--catalog", str(catalogs[0]),
            "--catalog", str(catalogs[1]),
            "gui",
        ])
        self.assertEqual(env[gui.REEXEC_FLAG], "1")


class ReportSanitizationTests(TempEnv):
    def test_report_sanitizes_home_paths_and_catalog_url(self) -> None:
        from unittest import mock
        home = Path.home()
        env = {k: v for k, v in os.environ.items() if not k.startswith("XDG_")}
        secret_url = (
            "https://alice:topsecret@example.invalid/catalog.toml"
            "?token=abc123&ref=main"
        )
        with mock.patch.dict(os.environ, env, clear=True), \
                mock.patch("paddock.report.detect.detect",
                           return_value=Hardware(distro="Test", kernel="1", cpu="cpu",
                                                 session="wayland")), \
                mock.patch("paddock.report.checks", return_value=[]), \
                mock.patch("paddock.report.list_installed", return_value={}), \
                mock.patch("paddock.report.games.list_games", return_value=[]), \
                mock.patch("paddock.report.runtime.active_runs", return_value=[]), \
                mock.patch("paddock.report.runtime.list_history", return_value=[]), \
                mock.patch("paddock.report.settings.catalog_url",
                           return_value=secret_url):
            text = "\n".join(report.collect({}))
        normalized = text.replace("\\", "/")
        self.assertNotIn(str(home), text)
        self.assertIn("~/.local/share/paddock", normalized)
        self.assertIn("~/.cache/paddock", normalized)
        self.assertIn("~/.config/paddock", normalized)
        self.assertIn("history.json", normalized)
        self.assertNotIn("alice", text)
        self.assertNotIn("topsecret", text)
        self.assertNotIn("abc123", text)
        self.assertIn("example.invalid", text)
        self.assertIn("token=***", text)
        self.assertIn("ref=main", text)

    def test_redact_url_redacts_userinfo_and_sensitive_query(self) -> None:
        redacted = report._redact_url(
            "https://user:pass@example.invalid/a?api_key=xyz&page=2#section")
        self.assertNotIn("user", redacted)
        self.assertNotIn("pass", redacted)
        self.assertNotIn("xyz", redacted)
        self.assertIn("example.invalid/a", redacted)
        self.assertIn("api_key=***", redacted)
        self.assertIn("page=2", redacted)
        local = str(self.tmp / "catalog.toml")
        self.assertEqual(report._redact_url(local), local)


class RuntimeHardeningTests(TempEnv):
    def test_record_run_is_atomic_and_cleans_temp_on_error(self) -> None:
        from unittest import mock
        log = self.tmp / "run.log"
        run = runtime.record_run(tag="oktag", runner_id="demo", version="1",
                                 pid=os.getpid(), command=["demo"], log=log)
        self.assertEqual(run.tag, "oktag")
        path = runtime.record_path("oktag")
        self.assertIsNotNone(runtime._load_record(path))
        self.assertEqual(list(runtime.runs_dir().glob("*.tmp")), [])
        with mock.patch("paddock.runtime.os.replace", side_effect=OSError("full")):
            with self.assertRaises(OSError):
                runtime.record_run(tag="badtag", runner_id="demo", version="1",
                                   pid=os.getpid(), command=["demo"], log=log)
        self.assertFalse(runtime.record_path("badtag").exists())
        self.assertEqual(list(runtime.runs_dir().glob("*.tmp")), [])

    def test_recent_unreadable_record_is_preserved_then_quarantined(self) -> None:
        directory = runtime.runs_dir()
        directory.mkdir(parents=True, exist_ok=True)
        path = directory / "partial.json"
        path.write_text("{", encoding="utf-8")
        self.assertEqual(runtime.active_runs(), [])
        self.assertTrue(path.is_file())
        old = time.time() - 120
        os.utime(path, (old, old))
        self.assertEqual(runtime.active_runs(), [])
        self.assertFalse(path.exists())
        self.assertTrue(list(directory.glob("partial.json.corrupt-*")))


class LaunchErrorTests(TempEnv):
    def _runner(self):
        archive = make_tar(self.tmp / "pkg.tar.gz", {
            "pkg/run.sh": (b"#!/bin/sh\nexec sleep 120\n", 0o755),
        })
        runner = self.url_runner(archive, argv=["./run.sh"])
        return runner, install(runner)

    def test_launch_wraps_oserror_and_cleans_record(self) -> None:
        from unittest import mock
        runner, info = self._runner()
        old_cwd = os.getcwd()
        self.addCleanup(os.chdir, old_cwd)
        with mock.patch("paddock.launch.os.execvpe",
                        side_effect=OSError("exec denied")):
            with self.assertRaises(PaddockError) as ctx:
                launch.launch(runner, info)
        self.assertIn("exec denied", str(ctx.exception))
        self.assertEqual(list(runtime.runs_dir().glob("*.json")), [])

    def test_launch_wraps_log_preparation_error(self) -> None:
        from unittest import mock
        runner, info = self._runner()
        with mock.patch("paddock.launch._prepare_log",
                        side_effect=OSError("log denied")):
            with self.assertRaises(PaddockError) as ctx:
                launch.launch(runner, info)
        self.assertIn("log denied", str(ctx.exception))
        self.assertEqual(list(runtime.runs_dir().glob("*.json")), [])

    def test_spawn_wraps_oserror_from_popen(self) -> None:
        from unittest import mock
        runner, info = self._runner()
        with mock.patch("paddock.launch.subprocess.Popen",
                        side_effect=OSError("no exec")):
            with self.assertRaises(PaddockError) as ctx:
                spawn(runner, info)
        self.assertIn("no exec", str(ctx.exception))
        self.assertEqual(list(runtime.runs_dir().glob("*.json")), [])

    def test_spawn_terminates_process_when_record_run_fails(self) -> None:
        from unittest import mock
        runner, info = self._runner()
        real_popen = launch.subprocess.Popen
        created = []

        def fake_popen(*args, **kwargs):
            process = real_popen(*args, **kwargs)
            created.append(process)
            return process

        with mock.patch("paddock.runtime.record_run",
                        side_effect=OSError("record denied")), \
                mock.patch("paddock.launch.subprocess.Popen", side_effect=fake_popen):
            with self.assertRaises(PaddockError) as ctx:
                spawn(runner, info)
        self.assertIn("record denied", str(ctx.exception))
        self.assertEqual(len(created), 1)
        self.assertIsNotNone(created[0].poll())


class SavesHardeningTests(TempEnv):
    def _runner_and_data(self):
        data = Path(os.environ["XDG_DATA_HOME"]) / "paddock/data/demo/saves"
        data.mkdir(parents=True, exist_ok=True)
        (data / "slot1.sav").write_bytes(b"progress")
        runner = Runner(
            id="demo", name="Demo", summary="", home="", license="MIT",
            release=Release(provider="url", asset="a", sha256="0" * 64,
                            url="file:///a"),
            data_dirs=("{data}/saves",),
        )
        return runner, data

    def test_backup_retention_is_atomic_and_private(self) -> None:
        from unittest import mock
        runner, _data = self._runner_and_data()
        with mock.patch("paddock.saves.MAX_BACKUPS_KEPT", 3):
            archives = [backup(runner, note=f"n{i}") for i in range(5)]
        remaining = list_backups("demo")
        self.assertEqual(len(remaining), 3)
        self.assertEqual(remaining[-1], archives[-1])
        self.assertNotIn(archives[0], remaining)
        self.assertNotIn(archives[1], remaining)
        self.assertEqual([p for p in archives[-1].parent.iterdir()
                          if p.name.endswith(".tmp")], [])
        if os.name != "nt":
            self.assertEqual(archives[-1].parent.stat().st_mode & 0o777, 0o700)
            self.assertEqual(archives[-1].stat().st_mode & 0o777, 0o600)

    def test_restore_rejects_symlink_before_creating_pre_restore(self) -> None:
        runner, data = self._runner_and_data()
        archive = self.tmp / "evil-link.tar.gz"
        with tarfile.open(archive, "w:gz") as bundle:
            info = tarfile.TarInfo("demo/link")
            info.type = tarfile.SYMTYPE
            info.linkname = "/etc/passwd"
            bundle.addfile(info)
        with self.assertRaises(PaddockError):
            restore(runner, archive)
        self.assertEqual((data / "slot1.sav").read_bytes(), b"progress")
        self.assertEqual(list_backups("demo"), [])

    def test_restore_rejects_path_traversal(self) -> None:
        runner, data = self._runner_and_data()
        archive = self.tmp / "evil-path.tar.gz"
        with tarfile.open(archive, "w:gz") as bundle:
            info = tarfile.TarInfo("demo/../../escape.txt")
            info.size = 1
            bundle.addfile(info, io.BytesIO(b"x"))
        with self.assertRaises(PaddockError):
            restore(runner, archive)
        self.assertFalse((self.tmp / "escape.txt").exists())
        self.assertEqual((data / "slot1.sav").read_bytes(), b"progress")
        self.assertEqual(list_backups("demo"), [])

    def test_restore_rejects_file_outside_declared_dirs(self) -> None:
        runner, data = self._runner_and_data()
        archive = self.tmp / "outside.tar.gz"
        outside = self.tmp / "outside-target.txt"
        arcname = f"demo/{str(outside).lstrip('/')}"
        with tarfile.open(archive, "w:gz") as bundle:
            info = tarfile.TarInfo(arcname)
            info.size = 1
            bundle.addfile(info, io.BytesIO(b"x"))
        with self.assertRaises(PaddockError) as ctx:
            restore(runner, archive)
        self.assertIn("outside", str(ctx.exception).lower())
        self.assertFalse(outside.exists())
        self.assertEqual((data / "slot1.sav").read_bytes(), b"progress")
        self.assertEqual(list_backups("demo"), [])

    def test_restore_protects_source_and_pre_restore_from_pruning(self) -> None:
        from unittest import mock
        runner, data = self._runner_and_data()
        archives = [backup(runner, note=f"old{i}") for i in range(3)]
        (data / "slot1.sav").write_bytes(b"current")
        with mock.patch("paddock.saves.MAX_BACKUPS_KEPT", 1):
            restore(runner, archives[0])
        self.assertTrue(archives[0].is_file())
        self.assertEqual((data / "slot1.sav").read_bytes(), b"progress")
        self.assertTrue(any("pre-restore" in p.name
                            for p in list_backups("demo")))

    def test_backup_and_restore_wrap_oserror_and_preserve_live_data(self) -> None:
        from unittest import mock
        runner, data = self._runner_and_data()
        with mock.patch("paddock.saves.os.replace",
                        side_effect=OSError("no space")):
            with self.assertRaises(PaddockError) as ctx:
                backup(runner)
        self.assertIn("no space", str(ctx.exception))
        self.assertEqual([p for p in (saves.backups_dir() / "demo").glob("*.tmp")], [])
        archive = backup(runner, note="orig")
        (data / "slot1.sav").write_bytes(b"current")
        with mock.patch("paddock.saves.shutil.copy2",
                        side_effect=OSError("disk full")):
            with self.assertRaises(PaddockError) as ctx:
                restore(runner, archive)
        self.assertIn("disk full", str(ctx.exception))
        self.assertEqual((data / "slot1.sav").read_bytes(), b"current")
        self.assertEqual(list(data.parent.glob(".*paddock-*")), [])

    def test_transfer_wraps_oserror(self) -> None:
        from unittest import mock
        data_home = Path(os.environ["XDG_DATA_HOME"])
        source_dir = data_home / "a-data"
        target_dir = data_home / "b-data"
        source_dir.mkdir(parents=True)
        target_dir.mkdir(parents=True)
        (source_dir / "slot.sav").write_bytes(b"save")
        (target_dir / "old.sav").write_bytes(b"old")
        source = Runner(
            id="a", name="A", summary="", home="", license="MIT",
            release=Release(provider="url", asset="a", sha256="0" * 64, url="file:///a"),
            data_dirs=(str(source_dir),),
        )
        target = Runner(
            id="b", name="B", summary="", home="", license="MIT",
            release=Release(provider="url", asset="a", sha256="0" * 64, url="file:///a"),
            data_dirs=(str(target_dir),),
        )
        with mock.patch("paddock.saves.shutil.copy2",
                        side_effect=OSError("disk full")):
            with self.assertRaises(PaddockError) as ctx:
                transfer(source, target)
        self.assertIn("disk full", str(ctx.exception))


class InstallLimitTests(TempEnv):
    def test_tar_limits_abort_and_clean_staging(self) -> None:
        from unittest import mock
        archive = make_tar(self.tmp / "pkg.tar.gz", {
            "pkg/a.bin": (b"a" * 50, 0o644),
            "pkg/b.bin": (b"b" * 50, 0o644),
        })
        runner = self.url_runner(archive)
        root = Path(os.environ["XDG_DATA_HOME"]) / "paddock/runners/demo"
        with mock.patch("paddock.install.MAX_EXTRACT_MEMBERS", 1):
            with self.assertRaises(PaddockError):
                install(runner)
        self.assertEqual(list_installed(), {})
        self.assertEqual(list(root.glob(".staging-*")), [])
        with mock.patch("paddock.install.MAX_EXTRACT_FILE_BYTES", 40):
            with self.assertRaises(PaddockError):
                install(runner)
        self.assertEqual(list_installed(), {})
        with mock.patch("paddock.install.MAX_EXTRACT_TOTAL_BYTES", 80):
            with self.assertRaises(PaddockError):
                install(runner)
        self.assertEqual(list_installed(), {})
        self.assertEqual(list(root.glob(".staging-*")), [])

    def test_zip_declared_size_and_compression_bomb_refused(self) -> None:
        from unittest import mock
        archive = make_zip(self.tmp / "pkg.zip", {
            "pkg/a.txt": (b"a" * 100, 0o644),
        })
        runner = self.url_runner(archive, strip=1)
        with mock.patch("paddock.install.MAX_EXTRACT_FILE_BYTES", 10):
            with self.assertRaises(PaddockError) as ctx:
                install(runner)
        self.assertIn("size limit", str(ctx.exception))
        self.assertEqual(list_installed(), {})

        bomb = self.tmp / "bomb.zip"
        with zipfile.ZipFile(bomb, "w", compression=zipfile.ZIP_DEFLATED) as bundle:
            info = zipfile.ZipInfo("pkg/zeros.bin")
            info.external_attr = 0o644 << 16
            info.compress_type = zipfile.ZIP_DEFLATED
            bundle.writestr(info, b"\0" * (512 * 1024))
        bomb_runner = self.url_runner(bomb, strip=1, asset="bomb.zip")
        with self.assertRaises(PaddockError) as ctx:
            install(bomb_runner)
        self.assertIn("compression bomb", str(ctx.exception))
        self.assertEqual(list_installed(), {})


class ErrorContractTests(TempEnv):
    def test_desktop_api_wraps_oserror(self) -> None:
        from unittest import mock
        with mock.patch("paddock.desktop.shutil.copy2",
                        side_effect=OSError("no space")):
            with self.assertRaises(PaddockError) as ctx:
                desktop.install()
        self.assertIn("no space", str(ctx.exception))
        desktop.install()
        with mock.patch.object(Path, "unlink", side_effect=OSError("denied")):
            with self.assertRaises(PaddockError) as ctx:
                desktop.remove()
        self.assertIn("denied", str(ctx.exception))
        desktop.remove()
        game = games.Game(id="errgame", name="Err Game", path=self.tmp)
        with mock.patch.object(Path, "mkdir", side_effect=OSError("readonly")):
            with self.assertRaises(PaddockError) as ctx:
                desktop.install_game_shortcut(game)
        self.assertIn("readonly", str(ctx.exception))

    def test_uninstall_wraps_oserror(self) -> None:
        from unittest import mock
        archive = make_tar(self.tmp / "pkg.tar.gz", {"pkg/x": (b"x", 0o644)})
        runner = self.url_runner(archive)
        install(runner)
        with mock.patch("paddock.install.shutil.rmtree",
                        side_effect=OSError("busy")):
            with self.assertRaises(PaddockError) as ctx:
                uninstall("demo")
        self.assertIn("busy", str(ctx.exception))

    def test_cli_main_reports_oserror_cleanly(self) -> None:
        import contextlib
        from unittest import mock
        err = io.StringIO()
        with mock.patch("paddock.cli.load_registry",
                        side_effect=OSError("disco ilegible")), \
                contextlib.redirect_stderr(err):
            code = cli.main(["list"])
        self.assertEqual(code, 1)
        self.assertIn("disco ilegible", err.getvalue())
        self.assertNotIn("Traceback", err.getvalue())


class PreparedTrackingTests(TempEnv):
    def _setup_runner(self):
        archive = make_tar(self.tmp / "pkg.tar.gz", {
            "pkg/run.sh": (b"#!/bin/sh\n", 0o755),
        })
        runner = self.url_runner(archive, argv=["./run.sh"])
        runner = Runner(**{**runner.__dict__, "setup_arg": "--setup"})
        info = install(runner)
        return runner, info

    def test_cli_setup_marks_prepared_only_on_exit_zero(self) -> None:
        import contextlib
        import types
        from unittest import mock
        runner, info = self._setup_runner()
        args = types.SimpleNamespace(id="demo", game=None, exe=None,
                                     dry_run=False, tool=None)

        class FakeProcess:
            def __init__(self, code: int) -> None:
                self.code = code

            def wait(self) -> int:
                return self.code

            def poll(self):
                return self.code

        with mock.patch("paddock.cli.spawn", return_value=FakeProcess(1)), \
                contextlib.redirect_stdout(io.StringIO()), \
                contextlib.redirect_stderr(io.StringIO()):
            code = cli.cmd_setup(args, {"demo": runner})
        self.assertEqual(code, 1)
        self.assertIsNone(settings.prepared("demo"))

        with mock.patch("paddock.cli.spawn",
                        side_effect=PaddockError("no launch")), \
                contextlib.redirect_stdout(io.StringIO()):
            with self.assertRaises(PaddockError):
                cli.cmd_setup(args, {"demo": runner})
        self.assertIsNone(settings.prepared("demo"))

        with mock.patch("paddock.cli.spawn",
                        return_value=FakeProcess(0)) as fake_spawn, \
                contextlib.redirect_stdout(io.StringIO()):
            code = cli.cmd_setup(args, {"demo": runner})
        self.assertEqual(code, 0)
        self.assertEqual(settings.prepared("demo")["version"], info.version)
        fake_spawn.assert_called_once()


if __name__ == "__main__":
    unittest.main()
