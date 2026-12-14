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

from paddock import cli, desktop
from paddock.detect import Hardware
from paddock.install import install, installed_info, list_installed, uninstall, verify
from paddock.launch import build_command, launch_log_path, spawn
from paddock.model import Launch, Release, Runner
from paddock.recommend import rank
from paddock.registry import load_registry
from paddock.saves import backup, list_backups, restore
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
    def test_settings_remember_the_game_path(self) -> None:
        from paddock import settings
        self.assertIsNone(settings.game_path("demo"))
        settings.set_game_path("demo", "/games/demo.exe")
        self.assertEqual(settings.game_path("demo"), "/games/demo.exe")
        path = Path(os.environ["XDG_CONFIG_HOME"]) / "paddock/settings.json"
        self.assertTrue(path.is_file())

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


if __name__ == "__main__":
    unittest.main()
