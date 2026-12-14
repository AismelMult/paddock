"""GTK4/libadwaita front-end for Paddock.

Imported lazily by ``paddock.gui`` so the CLI keeps working on systems without
PyGObject/GTK. Everything here is presentation only: the logic lives in the
same modules the CLI uses.
"""

from __future__ import annotations

import re
import shlex
import threading
from datetime import datetime
from pathlib import Path

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
gi.require_version("GdkPixbuf", "2.0")

from gi.repository import Adw, Gdk, GdkPixbuf, Gio, GLib, Gtk  # noqa: E402

from . import __version__, covers, desktop, games, report, runtime, settings, upstream  # noqa: E402
from .detect import detect  # noqa: E402
from .health import checks  # noqa: E402
from .install import (install, installed_info, list_installed, uninstall,  # noqa: E402
                      verify)
from .launch import (build_command, build_game_args, launch_log_path,  # noqa: E402
                     missing_requires, runner_options, spawn)
from .model import Runner  # noqa: E402
from .recommend import rank  # noqa: E402
from .registry import load_registry  # noqa: E402
from .saves import backup, data_paths, list_backups, prune_backups, restore, transfer  # noqa: E402
from .util import (PaddockError, backups_dir, cache_root, config_root,  # noqa: E402
                   data_root, human_size)

APP_ID = "io.github.paddockhub.Paddock"
REPO = "https://github.com/paddock-hub/paddock"

CSS = b"""
.badge {
  font-size: 11px;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 999px;
}
.badge-supported {
  background-color: alpha(@accent_bg_color, 0.18);
  color: @accent_color;
}
.badge-experimental {
  background-color: alpha(@warning_bg_color, 0.20);
  color: @warning_color;
}
.badge-install-only {
  background-color: alpha(@window_fg_color, 0.08);
  color: alpha(@window_fg_color, 0.72);
}
.badge-recommended {
  background-color: alpha(@success_bg_color, 0.22);
  color: @success_color;
}
.badge-running {
  background-color: alpha(@accent_bg_color, 0.85);
  color: @accent_fg_color;
}
.badge-update {
  background-color: alpha(@warning_bg_color, 0.28);
  color: @warning_color;
}
.nav-row {
  padding: 10px 16px;
}
.sha {
  font-family: monospace;
  font-size: 12px;
}
.cover-thumb {
  border-radius: 8px;
  background-color: alpha(@window_fg_color, 0.08);
}
.hero-title {
  font-size: 26px;
  font-weight: 800;
}
.hero-sub {
  font-size: 14px;
  color: alpha(@window_fg_color, 0.65);
}
.chip-row {
  padding: 2px 0;
}
.env-view {
  font-family: monospace;
  font-size: 12px;
}
"""

BADGES = {
    "supported": ("soportado", "badge-supported"),
    "experimental": ("experimental", "badge-experimental"),
    "install-only": ("solo instalación", "badge-install-only"),
}
PAGES = (
    ("library", "Biblioteca", "folder-symbolic"),
    ("home", "Inicio", "go-home-symbolic"),
    ("runners", "Runners", "applications-games-symbolic"),
    ("system", "Sistema", "computer-symbolic"),
)


def _fmt_time(value: str | None) -> str:
    if not value:
        return "nunca"
    try:
        moment = datetime.fromisoformat(value).astimezone()
    except ValueError:
        return value
    return moment.strftime("%d/%m/%Y %H:%M")


def _format_duration(seconds: int) -> str:
    seconds = max(0, int(seconds))
    hours, remainder = divmod(seconds, 3600)
    minutes, secs = divmod(remainder, 60)
    if hours:
        return f"{hours} h {minutes:02d} min"
    if minutes:
        return f"{minutes} min {secs:02d} s"
    return f"{secs} s"


def launch_gui(catalog_paths: list[Path] | None = None) -> int:
    display = Gdk.Display.get_default()
    if display is None:
        raise PaddockError("no hay pantalla: ejecuta Paddock dentro de tu sesión gráfica")
    provider = Gtk.CssProvider()
    provider.load_from_data(CSS)
    Gtk.StyleContext.add_provider_for_display(
        display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)

    icon_dir = Path(__file__).resolve().parent / "data" / "icons"
    if icon_dir.is_dir():
        Gtk.IconTheme.get_for_display(display).add_search_path(str(icon_dir))

    app = PaddockApp(catalog_paths)
    return app.run([])


class PaddockApp(Adw.Application):
    def __init__(self, catalog_paths: list[Path] | None = None) -> None:
        super().__init__(application_id=APP_ID, flags=Gio.ApplicationFlags.DEFAULT_FLAGS)
        self.catalog_paths = catalog_paths

    def do_activate(self) -> None:
        window = self.props.active_window
        if window is None:
            window = PaddockWindow(self, self.catalog_paths)
        window.present()


class PaddockWindow(Adw.ApplicationWindow):
    def __init__(self, app: PaddockApp, catalog_paths: list[Path] | None) -> None:
        super().__init__(application=app)
        self.set_title("Paddock")
        self.set_default_size(1120, 760)

        self.catalog_paths = catalog_paths
        self.runners: dict[str, Runner] = {}
        self.installed = {}
        self.games: list[games.Game] = []
        self.active_runs: list[runtime.ActiveRun] = []
        self.upstream_available: dict[str, upstream.UpstreamRelease] = {}
        self.hardware = detect()
        self.stack: Gtk.Stack | None = None
        self.current_page = "library"
        self._run_signature: tuple = ()
        self._run_info: dict[str, tuple[str, str]] = {}
        self._stopping_tags: set[str] = set()
        self._task_labels: dict[int, Gtk.Label] = {}

        try:
            self.runners = load_registry(catalog_paths)
        except PaddockError as exc:
            self.runners = {}
            self._startup_error = str(exc)
        else:
            self._startup_error = ""

        self._build_shell()
        self._auto_added = self._auto_detect_games()
        self.refresh()
        if self._auto_added:
            threading.Thread(target=self._fetch_covers_background,
                             args=(list(self._auto_added),), daemon=True).start()
        GLib.timeout_add_seconds(2, self._poll_runs)

    def _auto_detect_games(self) -> list[games.Game]:
        """On a fresh library, look for installed games like XSEmu does."""
        if games.list_games():
            return []
        try:
            return games.scan_and_add()
        except PaddockError:
            return []

    def _fetch_covers_background(self, added: list[games.Game]) -> None:
        for game in added:
            try:
                covers.fetch_cover(games.get_game(game.id))
            except Exception:  # noqa: BLE001 - covers are best effort
                continue
        GLib.idle_add(self.refresh)

    # ------------------------------------------------------------------ shell

    def _build_shell(self) -> None:
        self.toasts = Adw.ToastOverlay()

        header = Adw.HeaderBar()
        header.set_title_widget(
            Adw.WindowTitle(title="Paddock", subtitle="Runners Xbox Series para Linux"))

        self.refresh_button = Gtk.Button(icon_name="view-refresh-symbolic")
        self.refresh_button.set_tooltip_text("Redetectar hardware y releer el estado")
        self.refresh_button.connect("clicked", lambda *_: self.refresh())
        header.pack_start(self.refresh_button)

        self.update_button = Gtk.Button(icon_name="software-update-available-symbolic")
        self.update_button.set_tooltip_text("Buscar y aplicar actualizaciones del catálogo")
        self.update_button.connect("clicked", lambda *_: self._update_all())
        header.pack_end(self.update_button)

        self.nav = Gtk.ListBox()
        self.nav.add_css_class("navigation-sidebar")
        self.nav.set_selection_mode(Gtk.SelectionMode.SINGLE)
        for key, label, icon in PAGES:
            row = Gtk.ListBoxRow()
            row.page_key = key
            box = Gtk.Box(spacing=12)
            box.add_css_class("nav-row")
            box.append(Gtk.Image(icon_name=icon))
            box.append(Gtk.Label(label=label, xalign=0))
            row.set_child(box)
            self.nav.append(row)
        self.nav.connect("row-selected", self._on_nav)

        sidebar_page = Adw.NavigationPage(child=self.nav, title="Paddock")
        self.content_page = Adw.NavigationPage(child=Gtk.Box(), title="Biblioteca")

        split = Adw.NavigationSplitView()
        split.set_sidebar(sidebar_page)
        split.set_content(self.content_page)
        split.set_min_sidebar_width(200)
        split.set_max_sidebar_width(260)

        toolbar = Adw.ToolbarView()
        toolbar.add_top_bar(header)
        toolbar.set_content(split)

        self.toasts.set_child(toolbar)
        self.set_content(self.toasts)

        first = self.nav.get_row_at_index(0)
        if first is not None:
            self.nav.select_row(first)

    def _on_nav(self, _listbox: Gtk.ListBox, row: Gtk.ListBoxRow | None) -> None:
        if row is None or not hasattr(row, "page_key"):
            return
        self.current_page = row.page_key
        if self.stack is not None:
            self.stack.set_visible_child_name(self.current_page)
        for key, title, _icon in PAGES:
            if key == self.current_page:
                self.content_page.set_title(title)

    def _go_page(self, key: str) -> None:
        for index, (name, _label, _icon) in enumerate(PAGES):
            if name == key:
                row = self.nav.get_row_at_index(index)
                if row is not None:
                    self.nav.select_row(row)
                return

    def _poll_runs(self) -> bool:
        try:
            runs = runtime.active_runs()
        except Exception:  # noqa: BLE001 - never kill the UI loop
            return GLib.SOURCE_CONTINUE
        new_info = {}
        for active in runs:
            record = active.record
            runner = self.runners.get(record.runner_id)
            label = record.game_name or (runner.name if runner else record.runner_id)
            new_info[record.tag] = (label, record.started)
        old_info = self._run_info
        finished = [tag for tag in old_info
                    if tag not in new_info and tag not in self._stopping_tags]
        if finished:
            by_tag = {e.get("tag"): e for e in runtime.list_history(limit=30)}
            for tag in finished:
                label = old_info[tag][0]
                entry = by_tag.get(tag)
                if entry is not None:
                    duration = _format_duration(int(entry.get("seconds", 0) or 0))
                    self._toast(f"{label}: sesión terminada · {duration}")
                else:
                    self._toast(f"{label}: ejecución terminada")
                self._stopping_tags.discard(tag)
        signature = tuple((r.record.tag, r.pids) for r in runs)
        if signature != self._run_signature or finished:
            self._run_signature = signature
            self.refresh()
        return GLib.SOURCE_CONTINUE

    def _reload_registry(self) -> None:
        try:
            self.runners = load_registry(self.catalog_paths)
            self._startup_error = ""
        except PaddockError as exc:
            self._startup_error = str(exc)

    def refresh(self) -> None:
        self.hardware = detect()
        self.installed = list_installed()
        self.games = games.list_games()
        self.active_runs = runtime.active_runs()
        self._run_signature = tuple((r.record.tag, r.pids) for r in self.active_runs)
        self._run_info = {}
        for active in self.active_runs:
            record = active.record
            runner = self.runners.get(record.runner_id)
            label = record.game_name or (runner.name if runner else record.runner_id)
            self._run_info[record.tag] = (label, record.started)
        previous = self.current_page

        self.stack = Gtk.Stack()
        self.stack.set_transition_type(Gtk.StackTransitionType.CROSSFADE)
        self.stack.set_transition_duration(120)
        self.stack.add_named(self._page_library(), "library")
        self.stack.add_named(self._page_home(), "home")
        self.stack.add_named(self._page_runners(), "runners")
        self.stack.add_named(self._page_system(), "system")
        self.stack.set_visible_child_name(previous)
        self.content_page.set_child(self.stack)
        for key, title, _icon in PAGES:
            if key == previous:
                self.content_page.set_title(title)
        self._refresh_update_button()

    # --------------------------------------------------------------- helpers

    def _runs_for_runner(self, runner_id: str) -> list[runtime.ActiveRun]:
        return [run for run in self.active_runs if run.record.runner_id == runner_id]

    def _runs_for_game(self, game_id: str) -> list[runtime.ActiveRun]:
        return [run for run in self.active_runs if run.record.game_id == game_id]

    def _recommended_ids(self) -> list[str]:
        return [c.runner.id for c in rank(
            list(self.runners.values()), self.hardware, set(self.installed))]

    def _badge(self, text: str, css: str) -> Gtk.Label:
        badge = Gtk.Label(label=text)
        badge.add_css_class("badge")
        badge.add_css_class(css)
        badge.set_valign(Gtk.Align.CENTER)
        return badge

    def _cover(self, path: Path | None, width: int, height: int) -> Gtk.Widget:
        box = Gtk.Box()
        box.set_size_request(width, height)
        box.set_halign(Gtk.Align.CENTER)
        box.set_valign(Gtk.Align.CENTER)
        box.add_css_class("cover-thumb")
        box.set_overflow(Gtk.Overflow.HIDDEN)
        if path is not None and path.is_file():
            try:
                pixbuf = GdkPixbuf.Pixbuf.new_from_file(str(path))
                source_w, source_h = pixbuf.get_width(), pixbuf.get_height()
                scale = max(width / source_w, height / source_h)
                new_w = max(width, round(source_w * scale))
                new_h = max(height, round(source_h * scale))
                if (new_w, new_h) != (source_w, source_h):
                    pixbuf = pixbuf.scale_simple(
                        new_w, new_h, GdkPixbuf.InterpType.BILINEAR)
                if (new_w, new_h) != (width, height):
                    pixbuf = pixbuf.new_subpixbuf(
                        (new_w - width) // 2, (new_h - height) // 2, width, height)
                picture = Gtk.Picture.new_for_pixbuf(pixbuf)
                picture.set_halign(Gtk.Align.CENTER)
                picture.set_valign(Gtk.Align.CENTER)
                box.append(picture)
                return box
            except Exception:  # noqa: BLE001 - fall back to the placeholder icon
                while box.get_first_child() is not None:
                    box.remove(box.get_first_child())
        icon = Gtk.Image(icon_name="applications-games-symbolic",
                         pixel_size=int(min(width, height) * 0.42))
        icon.add_css_class("dim-label")
        box.append(icon)
        return box

    def _game_cover(self, game: games.Game) -> Path | None:
        return covers.cover_path(game)

    def _runner_for_game(self, game: games.Game) -> Runner | None:
        if game.runner and game.runner in self.runners:
            runner = self.runners[game.runner]
            if runner.id in self.installed and runner.runnable:
                return runner
        for runner_id in self._recommended_ids():
            runner = self.runners[runner_id]
            if runner.id in self.installed and runner.runnable:
                return runner
        return None

    # ------------------------------------------------------------------ pages

    def _page_library(self) -> Adw.PreferencesPage:
        page = Adw.PreferencesPage()

        if self.active_runs:
            running = Adw.PreferencesGroup(title="En ejecución")
            for run in self.active_runs:
                record = run.record
                runner = self.runners.get(record.runner_id)
                title = record.game_name or (runner.name if runner else record.runner_id)
                subtitle = (f"{runner.name if runner else record.runner_id} {record.version} · "
                            f"{len(run.pids)} procesos · {human_size(run.memory_bytes)} · "
                            f"desde {_fmt_time(record.started)}")
                row = Adw.ActionRow(title=title, subtitle=subtitle)
                row.set_subtitle_lines(2)
                row.add_prefix(Gtk.Image(icon_name="media-playback-start-symbolic"))
                row.add_suffix(self._button(
                    "Detener", "media-playback-stop-symbolic", False,
                    lambda r=run: self._stop_run(r)))
                running.add(row)
            page.add(running)

        last = next((g for g in self.games if g.last_played), None)
        if last is not None:
            last = max(self.games, key=lambda g: g.last_played or "")
            banner = Adw.PreferencesGroup(title="Continuar")
            row = Adw.ActionRow(
                title=last.name,
                subtitle=f"Última vez {_fmt_time(last.last_played)} · "
                         f"{self._game_runner_summary(last)}")
            row.set_subtitle_lines(2)
            row.add_prefix(self._cover(self._game_cover(last), 60, 84))
            row.set_activatable(True)
            row.connect("activated", lambda _r, g=last: self._game_details(g))
            if self._runs_for_game(last.id):
                row.add_suffix(self._button(
                    "Detener", "media-playback-stop-symbolic", False,
                    lambda g=last: self._stop_game(g)))
            else:
                row.add_suffix(self._button(
                    "Jugar", "media-playback-start-symbolic", True,
                    lambda g=last: self._play_game(g)))
            row.add_suffix(self._button(
                "Configurar", "emblem-system-symbolic", False,
                lambda g=last: self._game_details(g)))
            banner.add(row)
            page.add(banner)

        group = Adw.PreferencesGroup(
            title="Biblioteca",
            description="Añade tu juego y elige el runner, la consola y los argumentos "
                        "sin salir de Paddock.")
        if not self.games:
            group.add(Adw.ActionRow(
                title="Todavía no hay juegos",
                subtitle="Pulsa «Añadir juego» y elige la carpeta que contiene el "
                         "ejecutable, o «Buscar instalaciones» para explorar "
                         "~/Games, ~/Downloads y /mnt/juegos."))
        for game in self.games:
            group.add(self._game_row(game))
        page.add(group)

        actions = Adw.PreferencesGroup(title="Añadir")
        row = Adw.ActionRow(
            title="Añadir juego",
            subtitle="Elige una carpeta; el ejecutable se detecta solo (game/*.exe)")
        row.add_prefix(Gtk.Image(icon_name="list-add-symbolic"))
        row.add_suffix(self._button("Elegir carpeta…", "folder-open-symbolic", True,
                                    self._add_game_dialog))
        actions.add(row)
        row = Adw.ActionRow(
            title="Buscar instalaciones",
            subtitle="Explora ~/Games, ~/Downloads, ~/Desktop, ~/Documents y /mnt/juegos")
        row.add_prefix(Gtk.Image(icon_name="system-search-symbolic"))
        row.add_suffix(self._button("Buscar", "system-search-symbolic", False,
                                    self._scan_for_games))
        actions.add(row)
        page.add(actions)
        return page

    def _game_runner_summary(self, game: games.Game) -> str:
        if self._runs_for_game(game.id):
            state = "en ejecución"
        else:
            state = "detenido"
        runner = self._runner_for_game(game)
        if runner is None:
            return "sin runner instalado — instala uno en la pestaña Runners"
        label = runner.name
        if game.runner and self.runners.get(game.runner) and game.runner != runner.id:
            label = f"{self.runners[game.runner].name} (no instalado: se usa {runner.name})"
        if game.console:
            label += f" · {game.console}"
        return f"{label} · {state}"

    def _game_row(self, game: games.Game) -> Adw.ActionRow:
        row = Adw.ActionRow(title=game.name, subtitle=self._game_runner_summary(game))
        row.set_subtitle_lines(2)
        row.add_prefix(self._cover(self._game_cover(game), 44, 64))
        row.set_activatable(True)
        row.connect("activated", lambda _r, g=game: self._game_details(g))
        active = self._runs_for_game(game.id)
        if active:
            row.add_suffix(self._button(
                "Detener", "media-playback-stop-symbolic", False,
                lambda g=game: self._stop_game(g)))
        else:
            row.add_suffix(self._button(
                "Jugar", "media-playback-start-symbolic", True,
                lambda g=game: self._play_game(g)))
        row.add_suffix(self._game_menu(game, bool(active)))
        return row

    def _game_menu(self, game: games.Game, is_running: bool) -> Gtk.MenuButton:
        popover = Gtk.Popover()
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        box.set_margin_top(6)
        box.set_margin_bottom(6)
        box.set_margin_start(6)
        box.set_margin_end(6)
        box.set_size_request(250, -1)
        self._menu_item(box, popover, "Página del juego", "dialog-information-symbolic",
                        lambda: self._game_details(game))
        if is_running:
            self._menu_item(box, popover, "Detener", "media-playback-stop-symbolic",
                            lambda: self._stop_game(game))
        self._menu_item(box, popover, "Buscar portada automáticamente",
                        "image-x-generic-symbolic", lambda: self._fetch_cover(game))
        self._menu_item(box, popover, "Elegir imagen de portada…",
                        "document-open-symbolic", lambda: self._choose_cover(game))
        self._menu_item(box, popover, "Abrir carpeta", "folder-open-symbolic",
                        lambda: self._open_path(game.path))
        box.append(Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL))
        self._menu_item(box, popover, "Quitar de la biblioteca", "user-trash-symbolic",
                        lambda: self._remove_game(game), destructive=True)
        popover.set_child(box)
        button = Gtk.MenuButton(icon_name="view-more-symbolic")
        button.set_popover(popover)
        button.add_css_class("flat")
        return button

    def _page_home(self) -> Adw.PreferencesPage:
        page = Adw.PreferencesPage()
        hardware = self.hardware

        group = Adw.PreferencesGroup(title="Este equipo")
        self._row(group, "Sistema", f"{hardware.distro} · kernel {hardware.kernel}",
                  "computer-symbolic")
        self._row(group, "CPU",
                  f"{hardware.cpu} · AVX2 {'sí' if hardware.avx2 else 'no'}"
                  + ("" if hardware.avx2 else " (requisito habitual)"),
                  "applications-system-symbolic")
        gpu = hardware.gpu_name or "GPU desconocida"
        vram = f" · {hardware.vram_gb} GB" if hardware.vram_gb else ""
        driver = f" · driver {hardware.driver}" if hardware.driver else ""
        self._row(group, "GPU", f"{gpu}{vram}{driver}", "video-display-symbolic")
        self._row(group, "Sesión", hardware.session, "input-keyboard-symbolic")
        page.add(group)

        recommended = Adw.PreferencesGroup(
            title="Recomendado para este equipo",
            description="Ordenado por tus componentes. La puntuación explica el porqué.")
        candidates = rank(list(self.runners.values()), hardware, set(self.installed))[:3]
        if not candidates:
            recommended.add(Adw.ActionRow(title="Catálogo vacío"))
        for index, candidate in enumerate(candidates, 1):
            runner = candidate.runner
            row = Adw.ActionRow(
                title=f"{index}. {runner.name}",
                subtitle=" · ".join(candidate.reasons))
            row.set_subtitle_lines(2)
            row.add_prefix(Gtk.Image(
                icon_name="emblem-ok-symbolic" if index == 1 else "emblem-default-symbolic"))
            active = self._runs_for_runner(runner.id)
            if active:
                row.add_suffix(self._button("Detener", "media-playback-stop-symbolic", False,
                                            lambda r=runner: self._stop_runner(r)))
            elif runner.id in self.installed:
                row.add_suffix(self._button("Jugar", "media-playback-start-symbolic", True,
                                            lambda r=runner: self._play(r)))
            else:
                row.add_suffix(self._button("Instalar", "folder-download-symbolic", True,
                                            lambda r=runner: self._install(r)))
            recommended.add(row)
        page.add(recommended)

        installed_group = Adw.PreferencesGroup(title="Instalados")
        if not self.installed:
            installed_group.add(Adw.ActionRow(
                title="Ningún runner instalado todavía",
                subtitle="Elige uno arriba o abre la pestaña Runners."))
        else:
            for runner_id, info in sorted(self.installed.items()):
                runner = self.runners.get(runner_id)
                name = runner.name if runner else runner_id
                row = Adw.ActionRow(title=name, subtitle=f"versión {info.version}")
                if self._runs_for_runner(runner_id):
                    row.add_suffix(self._button(
                        "Detener", "media-playback-stop-symbolic", False,
                        lambda r=runner_id: self._stop_runner_id(r)))
                elif runner is not None:
                    row.add_suffix(self._button(
                        "Jugar", "media-playback-start-symbolic", True,
                        lambda r=runner: self._play(r)))
                row.add_suffix(self._button(
                    "Abrir carpeta", "folder-open-symbolic", False,
                    lambda p=info.path: self._open_path(p)))
                installed_group.add(row)
        page.add(installed_group)

        actions = Adw.PreferencesGroup()
        row = Adw.ActionRow(title="Biblioteca de juegos",
                            subtitle=f"{len(self.games)} juego(s) registrado(s)")
        row.add_prefix(Gtk.Image(icon_name="folder-symbolic"))
        row.add_suffix(self._button("Abrir", "go-next-symbolic", False,
                                    lambda: self._go_page("library")))
        actions.add(row)
        row = Adw.ActionRow(title="Catálogo completo",
                            subtitle="Instalar, verificar, copias de seguridad y desinstalar")
        row.add_prefix(Gtk.Image(icon_name="view-grid-symbolic"))
        row.add_suffix(self._button("Ver runners", "go-next-symbolic", False,
                                    lambda: self._go_page("runners")))
        actions.add(row)
        page.add(actions)
        return page

    def _page_runners(self) -> Adw.PreferencesPage:
        page = Adw.PreferencesPage()

        maintenance = Adw.PreferencesGroup(
            title="Actualizaciones y catálogo",
            description="Los runners se instalan siempre con un SHA-256 fijado. "
                        "Actualizar el catálogo o seguir una release upstream cambia "
                        "esa fijación y te muestra la versión antes de instalar.")
        row = Adw.ActionRow(
            title="Actualizar catálogo desde el repositorio",
            subtitle=settings.catalog_url())
        row.set_subtitle_lines(2)
        row.add_prefix(Gtk.Image(icon_name="network-transmit-receive-symbolic"))
        row.add_suffix(self._button("Actualizar", "view-refresh-symbolic", False,
                                    self._update_catalog))
        maintenance.add(row)
        row = Adw.ActionRow(
            title="Buscar versiones nuevas de los forks (GitHub)",
            subtitle="Consulta las releases de cada runner; si hay una más nueva, "
                     "descarga el asset, calcula su SHA-256 y lo fija.")
        row.set_subtitle_lines(2)
        row.add_prefix(Gtk.Image(icon_name="software-update-available-symbolic"))
        row.add_suffix(self._button("Buscar", "system-search-symbolic", False,
                                    self._check_upstream))
        maintenance.add(row)
        page.add(maintenance)

        group = Adw.PreferencesGroup(
            title="Catálogo",
            description="Cada descarga está fijada por SHA-256; sin hash no se instala nada.")
        if self._startup_error:
            group.add(Adw.ActionRow(title="No se pudo cargar el catálogo",
                                    subtitle=self._startup_error))
        order = {"supported": 0, "experimental": 1, "install-only": 2}
        runners = sorted(self.runners.values(),
                         key=lambda r: (order.get(r.support, 3), r.name.lower()))
        if not runners:
            group.add(Adw.ActionRow(title="Sin runners en el catálogo"))
        recommended = self._recommended_ids()
        for runner in runners:
            group.add(self._runner_row(runner, recommended))
        page.add(group)
        return page

    def _runner_row(self, runner: Runner, recommended: list[str]) -> Adw.ActionRow:
        row = Adw.ActionRow(title=runner.name, subtitle=runner.summary)
        row.set_subtitle_lines(2)
        row.add_prefix(Gtk.Image(icon_name="application-x-executable-symbolic"))
        row.set_activatable(True)
        row.connect("activated", lambda r=runner: self._details(r))

        if recommended and recommended[0] == runner.id:
            row.set_tooltip_text("Recomendado para este equipo")
        label, css = BADGES.get(runner.support, (runner.support, "badge-install-only"))
        row.add_suffix(self._badge(label, css))
        active = self._runs_for_runner(runner.id)
        if active:
            row.add_suffix(self._badge("en ejecución", "badge-running"))
        info = self.installed.get(runner.id)
        if info is not None:
            version = Gtk.Label(label=info.version)
            version.add_css_class("dim-label")
            row.add_suffix(version)
            wanted = runner.release.tag or "latest"
            if info.version != wanted:
                row.add_suffix(self._badge("actualización", "badge-update"))
            if runner.setup_arg:
                prepared = settings.prepared(runner.id)
                if prepared is None or prepared["version"] != info.version:
                    warn_icon = Gtk.Image(icon_name="dialog-warning-symbolic")
                    warn_icon.set_valign(Gtk.Align.CENTER)
                    warn_icon.set_tooltip_text("Falta la preparación inicial (--setup)")
                    row.add_suffix(warn_icon)
        new_release = self.upstream_available.get(runner.id)
        if new_release is not None:
            update_icon = Gtk.Image(icon_name="software-update-available-symbolic")
            update_icon.set_valign(Gtk.Align.CENTER)
            update_icon.set_tooltip_text(
                f"Nueva versión upstream: {new_release.tag} ({new_release.asset})")
            row.add_suffix(update_icon)

        if active:
            row.add_suffix(self._button(
                "Detener", "media-playback-stop-symbolic", False,
                lambda r=runner: self._stop_runner(r)))
        elif info is not None:
            row.add_suffix(self._button(
                "Jugar", "media-playback-start-symbolic", True,
                lambda r=runner: self._play(r)))
        else:
            row.add_suffix(self._button(
                "Instalar", "folder-download-symbolic", True,
                lambda r=runner: self._install(r)))
        row.add_suffix(self._runner_menu(runner, info is not None))
        return row

    def _page_system(self) -> Adw.PreferencesPage:
        page = Adw.PreferencesPage()

        group = Adw.PreferencesGroup(
            title="Comprobaciones",
            description="Dependencias, integridad de lo instalado y espacio libre.")
        for check in checks(self.hardware, self.runners):
            row = Adw.ActionRow(title=check.label)
            row.add_prefix(Gtk.Image(
                icon_name="emblem-ok-symbolic" if check.ok else "dialog-warning-symbolic"))
            group.add(row)
        page.add(group)

        diagnostics = Adw.PreferencesGroup(
            title="Diagnóstico",
            description="Recoge hardware, catálogo, juegos, ejecuciones y las últimas "
                        "líneas de registro en un archivo de texto. Oculta tu carpeta "
                        "personal y no incluye valores de variables de entorno.")
        diag_row = Adw.ActionRow(
            title="Informe de diagnóstico",
            subtitle="Útil para pedir ayuda o abrir un issue")
        diag_row.add_prefix(Gtk.Image(icon_name="text-x-generic-symbolic"))
        diag_row.add_suffix(self._button(
            "Generar", "document-save-symbolic", False, self._generate_report))
        diagnostics.add(diag_row)
        page.add(diagnostics)

        paths = Adw.PreferencesGroup(title="Rutas")
        for label, path in (
            ("Runners", data_root() / "runners"),
            ("Biblioteca", config_root() / "games.json"),
            ("Portadas", config_root() / "covers"),
            ("Copias", backups_dir()),
            ("Descargas", cache_root() / "downloads"),
            ("Configuración", config_root()),
        ):
            row = Adw.ActionRow(title=label, subtitle=str(path))
            row.set_subtitle_selectable(True)
            row.add_suffix(self._button(
                "Copiar", "edit-copy-symbolic", False,
                lambda p=path: self._copy(str(p))))
            row.add_suffix(self._button(
                "Abrir", "folder-open-symbolic", False,
                lambda p=path: self._open_path(p.parent if p.is_file() else p)))
            paths.add(row)
        page.add(paths)

        catalog = Adw.PreferencesGroup(title="Catálogo")
        remote = upstream.remote_catalog_path()
        pins = upstream.pins_path()
        url_row = self._row(catalog, "URL remota", settings.catalog_url())
        url_row.add_suffix(self._button(
            "Cambiar…", "document-edit-symbolic", False, self._edit_catalog_url))
        remote_row = self._row(
            catalog, "Catálogo remoto",
            str(remote) if remote.is_file() else "no descargado (se usa el incluido)")
        if remote.is_file():
            remote_row.add_suffix(self._button(
                "Quitar", "user-trash-symbolic", False, self._remove_remote_catalog))
        self._row(catalog, "Fijaciones propias",
                  str(pins) if pins.is_file() else "ninguna")
        page.add(catalog)

        protons = Adw.PreferencesGroup(title="Protones detectados")
        if self.hardware.protons:
            for name in self.hardware.protons:
                protons.add(Adw.ActionRow(title=name))
        else:
            protons.add(Adw.ActionRow(
                title="Ninguno",
                subtitle="Instala Proton Experimental desde Steam o GE-Proton."))
        page.add(protons)

        about = Adw.PreferencesGroup(title="Acerca de")
        row = Adw.ActionRow(
            title=f"Paddock {__version__}",
            subtitle="Hub de runners para Linux · GPL-3.0-or-later\n"
                     "No incluye archivos de juego, claves ni SDK propietarios.")
        row.set_subtitle_lines(0)
        row.add_suffix(self._button("Repositorio", "web-browser-symbolic", False,
                                    lambda: self._open_url(REPO)))
        about.add(row)
        page.add(about)
        return page

    # --------------------------------------------------------------- widgets

    def _row(self, group: Adw.PreferencesGroup, title: str, subtitle: str,
             icon: str | None = None) -> Adw.ActionRow:
        row = Adw.ActionRow(title=title, subtitle=subtitle)
        row.set_subtitle_selectable(True)
        row.set_subtitle_lines(0)
        if icon:
            row.add_prefix(Gtk.Image(icon_name=icon))
        group.add(row)
        return row

    def _button(self, label: str, icon: str, suggested: bool,
                callback) -> Gtk.Button:
        button = Gtk.Button()
        button.set_valign(Gtk.Align.CENTER)
        content = Gtk.Box(spacing=6)
        content.set_valign(Gtk.Align.CENTER)
        content.append(Gtk.Image(icon_name=icon))
        content.append(Gtk.Label(label=label))
        button.set_child(content)
        button.set_tooltip_text(label)
        if suggested:
            button.add_css_class("suggested-action")
        button.connect("clicked", lambda *_: callback())
        return button

    def _decorate_installed(self, row: Adw.ActionRow, runner: Runner) -> None:
        info = self.installed.get(runner.id)
        if info is None:
            return
        version = Gtk.Label(label=info.version)
        version.add_css_class("dim-label")
        row.add_suffix(version)

    def _menu_item(self, box: Gtk.Box, popover: Gtk.Popover, label: str,
                   icon: str, callback, destructive: bool = False) -> None:
        button = Gtk.Button()
        content = Gtk.Box(spacing=10)
        content.append(Gtk.Image(icon_name=icon))
        content.append(Gtk.Label(label=label, xalign=0))
        button.set_child(content)
        button.add_css_class("flat")
        button.set_halign(Gtk.Align.FILL)
        if destructive:
            button.add_css_class("destructive-action")
        button.connect("clicked", lambda *_: (popover.popdown(), callback()))
        box.append(button)

    def _runner_menu(self, runner: Runner, is_installed: bool) -> Gtk.MenuButton:
        popover = Gtk.Popover()
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2)
        box.set_margin_top(6)
        box.set_margin_bottom(6)
        box.set_margin_start(6)
        box.set_margin_end(6)
        box.set_size_request(270, -1)

        self._menu_item(box, popover, "Ver detalles", "dialog-information-symbolic",
                        lambda: self._details(runner))
        self._menu_item(box, popover, "Opciones del runner (args, entorno, Wine)…",
                        "emblem-system-symbolic", lambda: self._runner_options(runner))
        if runner.setup_arg and is_installed:
            prepared = settings.prepared(runner.id)
            label = ("Repetir preparación (--setup)" if prepared
                     else "Preparar primera vez (--setup)")
            self._menu_item(box, popover, label,
                            "emblem-default-symbolic", lambda: self._prepare(runner))
        self._menu_item(box, popover, "Verificar integridad", "emblem-ok-symbolic",
                        lambda: self._verify(runner))
        if runner.game_arg:
            self._menu_item(box, popover, "Elegir ejecutable del juego",
                            "document-open-symbolic",
                            lambda: self._choose_game(runner))
        if runner.data_dirs:
            self._menu_item(box, popover, "Copia de seguridad",
                            "document-save-symbolic", lambda: self._backup(runner))
            if list_backups(runner.id):
                self._menu_item(box, popover, "Restaurar última copia",
                                "edit-undo-symbolic", lambda: self._restore(runner))
            if len(list_backups(runner.id)) > 1:
                self._menu_item(box, popover, "Borrar copias antiguas (dejar 5)…",
                                "user-trash-symbolic", lambda: self._prune_backups(runner))
            if any(r_id != runner.id and self.runners.get(r_id) and self.runners[r_id].data_dirs
                   for r_id in self.installed):
                self._menu_item(box, popover, "Transferir datos a otro runner…",
                                "mail-forward-symbolic",
                                lambda: self._transfer_dialog(runner))
        info = self.installed.get(runner.id)
        if info is not None:
            wanted = runner.release.tag or "latest"
            if info.version != wanted:
                self._menu_item(box, popover, f"Actualizar a {wanted}",
                                "software-update-available-symbolic",
                                lambda: self._install(runner, force=True))
            new_release = self.upstream_available.get(runner.id)
            if new_release is not None:
                self._menu_item(box, popover,
                                f"Actualizar desde upstream a {new_release.tag}",
                                "software-update-available-symbolic",
                                lambda: self._update_upstream(runner, new_release))
            self._menu_item(box, popover, "Abrir carpeta", "folder-open-symbolic",
                            lambda: self._open_path(info.path))
            self._menu_item(box, popover, "Ver registro", "utilities-terminal-symbolic",
                            lambda: self._view_log(runner))
            box.append(Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL))
            self._menu_item(box, popover, "Desinstalar", "user-trash-symbolic",
                            lambda: self._uninstall(runner), destructive=True)
        popover.set_child(box)

        button = Gtk.MenuButton(icon_name="view-more-symbolic")
        button.set_popover(popover)
        button.add_css_class("flat")
        return button

    # --------------------------------------------------------------- games UI

    def _game_details(self, game_id_or_game) -> None:
        game_id = game_id_or_game.id if isinstance(game_id_or_game, games.Game) \
            else str(game_id_or_game)
        try:
            game = games.get_game(game_id)
        except PaddockError as exc:
            self._error(exc)
            return

        window = Adw.Window(transient_for=self, modal=True, title=game.name,
                            default_width=820, default_height=780)
        toolbar = Adw.ToolbarView()
        toolbar.add_top_bar(Adw.HeaderBar())

        scrolled = Gtk.ScrolledWindow()
        scrolled.set_vexpand(True)
        scrolled.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        page = Adw.PreferencesPage()
        scrolled.set_child(page)

        hero = Gtk.Box(spacing=18)
        hero.set_margin_top(18)
        hero.set_margin_bottom(6)
        hero.set_margin_start(18)
        hero.set_margin_end(18)
        hero.append(self._cover(self._game_cover(game), 180, 252))

        info = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        info.set_hexpand(True)
        title = Gtk.Label(label=game.name, xalign=0, wrap=True)
        title.add_css_class("hero-title")
        info.append(title)
        subtitle = Gtk.Label(label=self._game_runner_summary(game), xalign=0, wrap=True)
        subtitle.add_css_class("hero-sub")
        info.append(subtitle)
        exe_label = Gtk.Label(label=str(game.exe or game.path), xalign=0, wrap=True)
        exe_label.set_selectable(True)
        exe_label.add_css_class("dim-label")
        info.append(exe_label)
        if game.last_played:
            played = Gtk.Label(
                label=f"Jugado {_fmt_time(game.last_played)} · {game.runs} vez/veces",
                xalign=0)
            played.add_css_class("dim-label")
            info.append(played)
        stats = runtime.play_stats(game_id=game.id)
        if stats["sessions"]:
            time_label = Gtk.Label(
                label=f"Tiempo jugado: {_format_duration(stats['seconds'])} "
                      f"en {stats['sessions']} sesión(es)",
                xalign=0)
            time_label.add_css_class("dim-label")
            info.append(time_label)

        chips = Gtk.Box(spacing=8)
        chips.add_css_class("chip-row")
        active = self._runs_for_game(game.id)
        if active:
            chips.append(self._badge("en ejecución", "badge-running"))
        runner = self._runner_for_game(game)
        if runner is not None:
            chips.append(self._badge(runner.id, "badge-supported"))
        info.append(chips)

        actions_row = Gtk.Box(spacing=8)
        actions_row.set_margin_top(6)
        if active:
            actions_row.append(self._button(
                "Detener", "media-playback-stop-symbolic", False,
                lambda: self._stop_game(game)))
        else:
            actions_row.append(self._button(
                "Jugar", "media-playback-start-symbolic", True,
                lambda: self._play_game(game)))
        actions_row.append(self._button(
            "Buscar portada", "image-x-generic-symbolic", False,
            lambda: self._fetch_cover(game)))
        actions_row.append(self._button(
            "Elegir portada…", "folder-open-symbolic", False,
            lambda: self._choose_cover(game)))
        info.append(actions_row)
        hero.append(info)
        hero_group = Adw.PreferencesGroup()
        hero_group.add(hero)
        page.add(hero_group)

        config = Adw.PreferencesGroup(
            title="Configuración del juego",
            description="Se guarda por juego. El runner recibe el ejecutable y la "
                        "consola junto con los argumentos extra.")

        installed_runners = self._installed_runnable_runners()
        labels = ["Automático (mejor runner instalado)"] + [
            r.name for r in installed_runners]
        if game.runner and game.runner not in {r.id for r in installed_runners}:
            known = self.runners.get(game.runner)
            labels.append(f"{known.name if known else game.runner} (no instalado)")
        runner_row = Adw.ComboRow(title="Runner", model=Gtk.StringList.new(labels))
        selected = 0
        if game.runner:
            ids = ["", *[r.id for r in installed_runners]]
            if game.runner in ids:
                selected = ids.index(game.runner)
            else:
                selected = len(labels) - 1
        runner_row.set_selected(selected)

        def on_runner_changed(row, _pspec) -> None:
            index = row.get_selected()
            if index == Gtk.INVALID_LIST_POSITION:
                return
            if index == len(labels) - 1 and game.runner and game.runner not in {
                    r.id for r in installed_runners}:
                return  # re-opened window for a missing runner; nothing to change
            runner_id = installed_runners[index - 1].id if index >= 1 else None
            if runner_id == game.runner:
                return
            try:
                updated = games.update_game(game.id, runner=runner_id)
                if updated.console and runner_id:
                    target = self.runners.get(runner_id)
                    if target and target.consoles and updated.console not in target.consoles:
                        games.update_game(game.id, console=None)
            except PaddockError as exc:
                self._error(exc)
            self.refresh()
            window.close()
            self._game_details(game.id)

        runner_row.connect("notify::selected", on_runner_changed)
        config.add(runner_row)

        effective = runner
        if effective is not None and effective.consoles:
            choices = ["Automático (decisión del runner)"] + list(effective.consoles)
            console_row = Adw.ComboRow(title="Consola", model=Gtk.StringList.new(choices))
            console_index = choices.index(game.console) if game.console in choices else 0
            console_row.set_selected(console_index)

            def on_console_changed(row, _pspec) -> None:
                index = row.get_selected()
                if index == Gtk.INVALID_LIST_POSITION:
                    return
                console = None if index == 0 else choices[index]
                if console == game.console:
                    return
                try:
                    games.update_game(game.id, console=console)
                except PaddockError as exc:
                    self._error(exc)
                self.refresh()
                window.close()
                self._game_details(game.id)

            console_row.connect("notify::selected", on_console_changed)
            console_row.set_subtitle(f"{effective.name} acepta --console series-s / series-x")
            config.add(console_row)
        else:
            none_row = Adw.ActionRow(
                title="Consola",
                subtitle="El runner abre su propio launcher y elige el perfil de consola allí."
                if effective is not None and not effective.consoles else
                "Sin runner instalado todavía.")
            config.add(none_row)

        args_row = Adw.EntryRow(title="Argumentos extra para el runner")
        args_row.set_text(shlex.join(game.args))
        args_row.set_show_apply_button(True)

        def on_args_apply(row) -> None:
            try:
                parsed = shlex.split(row.get_text())
            except ValueError as exc:
                self._error(PaddockError(f"argumentos inválidos: {exc}"))
                return
            try:
                games.update_game(game.id, args=parsed)
            except PaddockError as exc:
                self._error(exc)
                return
            self._toast("Argumentos guardados")
            self.refresh()
            window.close()
            self._game_details(game.id)

        args_row.connect("apply", on_args_apply)
        config.add(args_row)

        env_summary = ", ".join(f"{k}={v}" for k, v in sorted(game.env.items())) or "ninguna"
        env_row = Adw.ActionRow(title="Variables de entorno del juego", subtitle=env_summary)
        env_row.set_subtitle_lines(2)
        env_row.add_suffix(self._button(
            "Editar…", "emblem-system-symbolic", False,
            lambda: (window.close(), self._edit_game_env(game))))
        config.add(env_row)

        backup_switch = Adw.SwitchRow(
            title="Copia de seguridad antes de jugar",
            subtitle="Guarda las carpetas de datos del runner antes de cada lanzamiento")
        backup_switch.set_active(game.backup)
        backup_switch.connect("notify::active", lambda row, _pspec: self._toggle_backup(game, row))
        config.add(backup_switch)

        if runner is not None and runner.setup_arg:
            prepared = settings.prepared(runner.id)
            installed_version = self.installed[runner.id].version if runner.id in self.installed else ""
            ready = prepared is not None and prepared["version"] == installed_version
            prep_row = Adw.ActionRow(
                title="Preparación inicial (--setup)",
                subtitle=(f"preparado {prepared['version']} · {_fmt_time(prepared['at'])}"
                          if ready else
                          "pendiente: prepara el prefix/compilador antes de jugar"))
            prep_row.set_subtitle_lines(2)
            prep_row.add_prefix(Gtk.Image(icon_name=(
                "emblem-ok-symbolic" if ready else "dialog-warning-symbolic")))
            prep_row.add_suffix(self._button(
                "Repetir" if ready else "Preparar", "emblem-default-symbolic", not ready,
                lambda: (window.close(), self._prepare(runner, game))))
            config.add(prep_row)

        name_row = Adw.EntryRow(title="Nombre del juego")
        name_row.set_text(game.name)
        name_row.set_show_apply_button(True)

        def on_name_apply(row) -> None:
            try:
                games.update_game(game.id, name=row.get_text())
            except PaddockError as exc:
                self._error(exc)
                return
            self._toast("Nombre actualizado")
            self.refresh()
            window.close()
            self._game_details(game.id)

        name_row.connect("apply", on_name_apply)
        config.add(name_row)
        page.add(config)

        paths = Adw.PreferencesGroup(title="Archivos")
        folder_row = Adw.ActionRow(title="Carpeta del juego", subtitle=str(game.path))
        folder_row.set_subtitle_selectable(True)
        folder_row.add_suffix(self._button("Abrir", "folder-open-symbolic", False,
                                           lambda: self._open_path(game.path)))
        paths.add(folder_row)
        exe_row = Adw.ActionRow(title="Ejecutable", subtitle=str(game.exe or "-"))
        exe_row.set_subtitle_selectable(True)
        exe_row.add_suffix(self._button("Cambiar…", "document-open-symbolic", False,
                                        lambda: self._choose_game_exe(game)))
        paths.add(exe_row)
        cover_row = Adw.ActionRow(
            title="Portada",
            subtitle=str(covers.cover_path(game)) if covers.cover_path(game)
            else "sin portada (se muestra un icono neutro)")
        cover_row.set_subtitle_selectable(True)
        cover_row.add_suffix(self._button("Quitar", "user-trash-symbolic", False,
                                          lambda: self._clear_cover(game)))
        paths.add(cover_row)

        shortcut_installed = desktop.game_shortcut_installed(game.id)
        shortcut_row = Adw.ActionRow(
            title="Acceso directo en el menú de aplicaciones",
            subtitle=str(desktop.game_entry_path(game.id)))
        shortcut_row.set_subtitle_selectable(True)
        shortcut_row.add_suffix(self._button(
            "Quitar" if shortcut_installed else "Crear",
            "user-trash-symbolic" if shortcut_installed else "list-add-symbolic",
            False, lambda: self._toggle_game_shortcut(game, window)))
        paths.add(shortcut_row)
        if runner is not None:
            log_row = Adw.ActionRow(
                title="Registro del runner",
                subtitle=str(launch_log_path(runner.id)))
            log_row.set_subtitle_selectable(True)
            log_row.add_suffix(self._button(
                "Ver", "utilities-terminal-symbolic", False,
                lambda: self._view_log(runner)))
            paths.add(log_row)
        page.add(paths)

        if runner is not None and not runner.game_arg:
            note = Adw.PreferencesGroup(title="Nota")
            note.add(Adw.ActionRow(
                title=f"{runner.name} abre su propio launcher",
                subtitle="Ese runner elige el juego desde su ventana; Paddock lo arranca "
                         "y recuerda esta partida como el juego asociado."))
            page.add(note)

        if self._startup_error:
            note = Adw.PreferencesGroup(title="Catálogo")
            note.add(Adw.ActionRow(title="No se pudo cargar el catálogo",
                                   subtitle=self._startup_error))
            page.add(note)

        bottom = Gtk.Box(spacing=8)
        bottom.set_margin_top(10)
        bottom.set_margin_bottom(10)
        bottom.set_margin_start(12)
        bottom.set_margin_end(12)
        bottom.set_halign(Gtk.Align.END)
        bottom.append(self._button("Cerrar", "window-close-symbolic", False, window.close))
        if active:
            bottom.append(self._button("Detener", "media-playback-stop-symbolic", False,
                                       lambda: self._stop_game(game)))
        else:
            bottom.append(self._button("Jugar", "media-playback-start-symbolic", True,
                                       lambda: self._play_game(game)))
        toolbar.add_bottom_bar(bottom)
        toolbar.set_content(scrolled)
        window.set_content(toolbar)
        window.present()
        self._details_window = window
        window.connect("close-request", lambda *_: self._details_closed(window))

    def _toggle_backup(self, game: games.Game, row: Adw.SwitchRow) -> None:
        try:
            games.update_game(game.id, backup=row.get_active())
        except PaddockError as exc:
            self._error(exc)
            return
        self._toast("Copia previa activada" if row.get_active() else "Copia previa desactivada")
        self.refresh()

    def _toggle_game_shortcut(self, game: games.Game, window) -> None:
        try:
            if desktop.game_shortcut_installed(game.id):
                desktop.remove_game_shortcut(game.id)
                self._toast("Acceso directo eliminado")
            else:
                path = desktop.install_game_shortcut(games.get_game(game.id))
                self._toast(f"Acceso directo creado: {path.name}")
        except PaddockError as exc:
            self._error(exc)
            return
        self.refresh()
        window.close()
        self._game_details(game.id)

    def _prune_backups(self, runner: Runner) -> None:
        keep = 5

        def run() -> list[Path]:
            return prune_backups(runner.id, keep=keep)

        def done(removed: list[Path]) -> None:
            self._toast(f"{len(removed)} copia(s) antigua(s) eliminada(s)")

        self._confirm(
            "Borrar copias antiguas",
            f"Se conservarán las {keep} copias más recientes de {runner.name} "
            "y se borrarán las anteriores.",
            "Borrar",
            lambda: self._task("Limpiando copias de seguridad", run, done),
            destructive=True)

    def _details_closed(self, window) -> bool:
        if getattr(self, "_details_window", None) is window:
            self._details_window = None
        return False

    def _edit_game_env(self, game: games.Game) -> None:
        window = Adw.Window(transient_for=self, modal=True,
                            title=f"Entorno de {game.name}",
                            default_width=600, default_height=520)
        toolbar = Adw.ToolbarView()
        toolbar.add_top_bar(Adw.HeaderBar())
        page = Adw.PreferencesPage()
        group = Adw.PreferencesGroup(
            title="Variables de entorno del juego",
            description="Una por línea con formato CLAVE=VALOR. Se aplican solo "
                        "cuando lanzas este juego; los marcadores {dir}, {home}, "
                        "{data} y {cache} se expanden. Las del runner se suman aparte.")
        scrolled = Gtk.ScrolledWindow()
        scrolled.set_min_content_height(220)
        scrolled.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        view = Gtk.TextView()
        view.add_css_class("env-view")
        view.set_wrap_mode(Gtk.WrapMode.NONE)
        buffer = view.get_buffer()
        buffer.set_text("\n".join(f"{k}={v}" for k, v in sorted(game.env.items())))
        scrolled.set_child(view)
        frame = Gtk.Frame()
        frame.set_child(scrolled)
        group.add(frame)
        page.add(group)

        bottom = Gtk.Box(spacing=8)
        bottom.set_margin_top(10)
        bottom.set_margin_bottom(10)
        bottom.set_margin_start(12)
        bottom.set_margin_end(12)
        bottom.set_halign(Gtk.Align.END)

        def save_env() -> None:
            env: dict[str, str] = {}
            text = buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), False)
            for number, line in enumerate(text.splitlines(), 1):
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                if "=" not in line:
                    self._error(PaddockError(
                        f"línea {number}: falta '=' (usa CLAVE=VALOR): {line!r}"))
                    return
                key, value = line.split("=", 1)
                key = key.strip()
                if not games.ENV_KEY_RE.match(key):
                    self._error(PaddockError(
                        f"línea {number}: nombre de variable inválido: {key!r}"))
                    return
                env[key] = value
            try:
                games.update_game(game.id, env=env)
            except PaddockError as exc:
                self._error(exc)
                return
            self._toast("Variables del juego guardadas")
            self.refresh()
            window.close()
            self._game_details(game.id)

        bottom.append(self._button("Cancelar", "window-close-symbolic", False, window.close))
        bottom.append(self._button("Guardar", "document-save-symbolic", True, save_env))
        toolbar.add_bottom_bar(bottom)
        toolbar.set_content(page)
        window.set_content(toolbar)
        window.present()

    def _view_log(self, runner: Runner) -> None:
        log_path = launch_log_path(runner.id)
        window = Adw.Window(transient_for=self, modal=True,
                            title=f"Registro de {runner.name}",
                            default_width=780, default_height=580)
        toolbar = Adw.ToolbarView()
        toolbar.add_top_bar(Adw.HeaderBar())
        scrolled = Gtk.ScrolledWindow()
        scrolled.set_vexpand(True)
        view = Gtk.TextView()
        view.add_css_class("env-view")
        view.set_editable(False)
        view.set_monospace(True)
        view.set_wrap_mode(Gtk.WrapMode.WORD_CHAR)
        scrolled.set_child(view)
        toolbar.set_content(scrolled)

        def load() -> None:
            text = runtime.tail_log(log_path, 300)
            view.get_buffer().set_text(text or "(el registro está vacío o no existe)")

        def refresh_log() -> None:
            load()
            self._toast("Registro actualizado")

        load()
        bottom = Gtk.Box(spacing=8)
        bottom.set_margin_top(10)
        bottom.set_margin_bottom(10)
        bottom.set_margin_start(12)
        bottom.set_margin_end(12)
        bottom.set_halign(Gtk.Align.END)
        bottom.append(self._button("Abrir archivo", "folder-open-symbolic", False,
                                   lambda: self._open_path(log_path)))
        bottom.append(self._button("Actualizar", "view-refresh-symbolic", False, refresh_log))
        bottom.append(self._button("Cerrar", "window-close-symbolic", False, window.close))
        toolbar.add_bottom_bar(bottom)
        window.set_content(toolbar)
        window.present()

    def _installed_runnable_runners(self) -> list[Runner]:
        return [self.runners[r_id] for r_id in sorted(self.installed)
                if r_id in self.runners and self.runners[r_id].runnable]

    def _game_from_dialog_path(self, path: str) -> None:
        def work(report) -> games.Game:
            report("añadiendo juego…")
            game = games.add_game(path)
            report("buscando portada…")
            try:
                covers.fetch_cover(game)
            except PaddockError:
                pass
            return games.get_game(game.id)

        def done(game: games.Game) -> None:
            self._toast(f"{game.name} añadido a la biblioteca")

        self._task("Añadiendo juego", work, done, progress=True)

    def _add_game_dialog(self) -> None:
        dialog = Gtk.FileDialog(title="Elige la carpeta del juego", modal=True)
        dialog.select_folder(self, None, self._on_folder_chosen)

    def _on_folder_chosen(self, dialog, result) -> None:
        try:
            folder = dialog.select_folder_finish(result)
        except GLib.Error:
            return
        if folder is None:
            return
        path = folder.get_path()
        if path:
            self._game_from_dialog_path(path)

    def _scan_for_games(self) -> None:
        def work(report):
            report("buscando instalaciones…")
            return games.scan()

        def done(candidates: list[games.GameCandidate]) -> None:
            if not candidates:
                self._error(PaddockError(
                    "No se encontraron juegos en ~/Games, ~/Downloads, ~/Desktop, "
                    "~/Documents ni /mnt/juegos.\n\nUsa «Añadir juego» para elegir "
                    "la carpeta a mano."))
                return
            body = "\n".join(f"· {c.name}: {c.exe}" for c in candidates[:12])
            if len(candidates) > 12:
                body += f"\n… y {len(candidates) - 12} más"
            alert = Adw.AlertDialog(heading="Instalaciones encontradas", body=body)
            alert.add_response("cancel", "Cancelar")
            alert.add_response("add", "Añadir todos")
            alert.set_response_appearance("add", Adw.ResponseAppearance.SUGGESTED)

            def on_response(_dialog, response: str) -> None:
                if response != "add":
                    return

                def add(report):
                    added = []
                    for candidate in candidates:
                        report(f"añadiendo {candidate.name}…")
                        try:
                            game = games.add_game(candidate.path, exe=candidate.exe,
                                                  name=candidate.name)
                        except PaddockError:
                            continue
                        report(f"buscando portada de {game.name}…")
                        try:
                            covers.fetch_cover(game)
                        except PaddockError:
                            pass
                        added.append(game)
                    return added

                def added_done(items: list[games.Game]) -> None:
                    self._toast(f"{len(items)} juego(s) añadido(s)")

                self._task("Añadiendo juegos", add, added_done, progress=True)

            alert.connect("response", on_response)
            alert.present(self)

        self._task("Buscando instalaciones", work, done)

    def _remove_game(self, game: games.Game) -> None:
        def callback() -> None:
            if games.remove_game(game.id):
                self._toast(f"{game.name} quitado de la biblioteca")
                self.refresh()

        self._confirm(
            "Quitar de la biblioteca",
            f"Se quitará {game.name} de la biblioteca y su portada guardada.\n\n"
            "Los archivos del juego en disco no se tocan.",
            "Quitar", callback, destructive=True)

    def _fetch_cover(self, game: games.Game) -> None:
        def work(report):
            report("buscando portada…")
            return covers.fetch_cover(games.get_game(game.id))

        def done(path: Path | None) -> None:
            if path is None:
                self._error(PaddockError(
                    f"No se encontró portada para «{game.name}».\n\n"
                    "Puedes elegir una imagen a mano con «Elegir portada…»."))
                return
            self._toast("Portada actualizada")

        self._task(f"Buscando portada de {game.name}", work, done, progress=True)

    def _choose_cover(self, game: games.Game) -> None:
        dialog = Gtk.FileDialog(title="Elige la imagen de portada", modal=True)
        images = Gtk.FileFilter()
        images.set_name("Imágenes (PNG, JPEG, WebP, GIF)")
        for pattern in ("*.png", "*.jpg", "*.jpeg", "*.webp", "*.gif",
                        "*.PNG", "*.JPG", "*.JPEG", "*.WEBP"):
            images.add_pattern(pattern)
        filters = Gio.ListStore.new(Gtk.FileFilter)
        filters.append(images)
        dialog.set_filters(filters)
        dialog.set_default_filter(images)

        def on_open(file_dialog, result) -> None:
            try:
                file = file_dialog.open_finish(result)
            except GLib.Error:
                return
            path = file.get_path() if file is not None else None
            if not path:
                return
            try:
                covers.set_cover_from_file(games.get_game(game.id), path)
            except PaddockError as exc:
                self._error(exc)
                return
            self._toast("Portada actualizada")
            self.refresh()
            if getattr(self, "_details_window", None) is not None:
                self._details_window.close()
                self._game_details(game.id)

        dialog.open(self, None, on_open)

    def _clear_cover(self, game: games.Game) -> None:
        current = games.get_game(game.id)
        if current.cover:
            (games.covers_dir() / current.cover).unlink(missing_ok=True)
        games.update_game(game.id, cover=None)
        self._toast("Portada eliminada")
        self.refresh()
        if getattr(self, "_details_window", None) is not None:
            self._details_window.close()
            self._game_details(game.id)

    def _choose_game_exe(self, game: games.Game) -> None:
        dialog = Gtk.FileDialog(title="Elige el ejecutable del juego", modal=True)
        executables = Gtk.FileFilter()
        executables.set_name("Ejecutables de Windows (*.exe)")
        executables.add_pattern("*.exe")
        everything = Gtk.FileFilter()
        everything.set_name("Todos los archivos")
        everything.add_pattern("*")
        filters = Gio.ListStore.new(Gtk.FileFilter)
        filters.append(executables)
        filters.append(everything)
        dialog.set_filters(filters)
        dialog.set_default_filter(executables)
        if game.exe and game.exe.parent.is_dir():
            dialog.set_initial_folder(Gio.File.new_for_path(str(game.exe.parent)))

        def on_open(file_dialog, result) -> None:
            try:
                file = file_dialog.open_finish(result)
            except GLib.Error:
                return
            path = file.get_path() if file is not None else None
            if not path:
                return
            try:
                games.update_game(game.id, exe=path)
            except PaddockError as exc:
                self._error(exc)
                return
            self._toast("Ejecutable actualizado")
            self.refresh()
            if getattr(self, "_details_window", None) is not None:
                self._details_window.close()
                self._game_details(game.id)

        dialog.open(self, None, on_open)

    # --------------------------------------------------------------- runner UI

    def _runner_options(self, runner: Runner) -> None:
        options = runner_options(runner)
        window = Adw.Window(transient_for=self, modal=True,
                            title=f"Opciones de {runner.name}",
                            default_width=640, default_height=620)
        toolbar = Adw.ToolbarView()
        toolbar.add_top_bar(Adw.HeaderBar())
        page = Adw.PreferencesPage()

        group = Adw.PreferencesGroup(
            title="Opciones del runner",
            description="Se aplican cada vez que Paddock lanza este runner. "
                        "Los marcadores {dir}, {home}, {data} y {cache} se expanden solos.")

        args_row = Adw.EntryRow(title="Argumentos por defecto")
        args_row.set_text(shlex.join(options["args"]))
        group.add(args_row)

        tool_labels = ["Automático (umu-run si existe, si no wine)", "umu-run", "wine"]
        tool_values = ["", "umu-run", "wine"]
        tool_row = Adw.ComboRow(title="Herramienta Wine", model=Gtk.StringList.new(tool_labels))
        tool_row.set_selected(tool_values.index(options["tool"]) if options["tool"] in tool_values else 0)
        group.add(tool_row)
        page.add(group)

        env_group = Adw.PreferencesGroup(
            title="Variables de entorno",
            description="Una por línea con formato CLAVE=VALOR. Ejemplo: VKD3D_CONFIG=dxr11")
        scrolled = Gtk.ScrolledWindow()
        scrolled.set_min_content_height(160)
        scrolled.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        view = Gtk.TextView()
        view.add_css_class("env-view")
        view.set_wrap_mode(Gtk.WrapMode.NONE)
        buffer = view.get_buffer()
        buffer.set_text("\n".join(f"{k}={v}" for k, v in sorted(options["env"].items())))
        scrolled.set_child(view)
        frame = Gtk.Frame()
        frame.set_child(scrolled)
        env_group.add(frame)
        page.add(env_group)

        bottom = Gtk.Box(spacing=8)
        bottom.set_margin_top(10)
        bottom.set_margin_bottom(10)
        bottom.set_margin_start(12)
        bottom.set_margin_end(12)
        bottom.set_halign(Gtk.Align.END)

        def clear_options() -> None:
            settings.set_runner_options(runner.id, args=[], env={}, tool="")
            self._toast(f"Opciones de {runner.name} borradas")
            window.close()

        def save_options() -> None:
            try:
                parsed_args = shlex.split(args_row.get_text())
            except ValueError as exc:
                self._error(PaddockError(f"argumentos inválidos: {exc}"))
                return
            env: dict[str, str] = {}
            text = buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), False)
            for number, line in enumerate(text.splitlines(), 1):
                line = line.strip()
                if not line or line.startswith("#"):
                    continue
                if "=" not in line:
                    self._error(PaddockError(
                        f"línea {number}: falta '=' (usa CLAVE=VALOR): {line!r}"))
                    return
                key, value = line.split("=", 1)
                key = key.strip()
                if not re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", key):
                    self._error(PaddockError(f"línea {number}: nombre de variable inválido: {key!r}"))
                    return
                env[key] = value
            try:
                settings.set_runner_options(
                    runner.id, args=parsed_args, env=env,
                    tool=tool_values[tool_row.get_selected()])
            except PaddockError as exc:
                self._error(exc)
                return
            self._toast(f"Opciones de {runner.name} guardadas")
            window.close()
            self.refresh()

        bottom.append(self._button("Borrar", "user-trash-symbolic", False, clear_options))
        bottom.append(self._button("Cancelar", "window-close-symbolic", False, window.close))
        bottom.append(self._button("Guardar", "document-save-symbolic", True, save_options))
        toolbar.add_bottom_bar(bottom)
        toolbar.set_content(page)
        window.set_content(toolbar)
        window.present()

    def _details(self, runner: Runner) -> None:
        window = Adw.Window(transient_for=self, modal=True, title=runner.name,
                            default_width=700, default_height=760)
        toolbar = Adw.ToolbarView()
        toolbar.add_top_bar(Adw.HeaderBar())
        page = Adw.PreferencesPage()

        summary = Adw.PreferencesGroup()
        row = Adw.ActionRow(title=runner.name, subtitle=runner.summary)
        row.set_subtitle_lines(0)
        row.add_prefix(Gtk.Image(icon_name="application-x-executable-symbolic"))
        summary.add(row)
        page.add(summary)

        release = Adw.PreferencesGroup(title="Release fijado")
        self._row(release, "Proyecto", runner.home)
        accepted = settings.license_accepted(runner.id, runner.license)
        self._row(release, "Licencia", runner.license + (" · aceptada" if accepted else " · pendiente"))
        label, _css = BADGES.get(runner.support, (runner.support, ""))
        self._row(release, "Soporte Linux", label)
        self._row(release, "GPU",
                  "/".join(runner.vendors) or "cualquiera"
                  + (f" · mínimo {runner.vram_min_gb} GB" if runner.vram_min_gb else ""))
        self._row(release, "Versión", runner.release.tag or "latest")
        self._row(release, "Asset", runner.release.asset)
        sha = Adw.ActionRow(title="SHA-256", subtitle=runner.release.sha256)
        sha.add_css_class("sha")
        sha.set_subtitle_selectable(True)
        sha.add_suffix(self._button("Copiar", "edit-copy-symbolic", False,
                                    lambda: self._copy(runner.release.sha256)))
        release.add(sha)
        if runner.data_dirs:
            self._row(release, "Datos", "\n".join(runner.data_dirs))
        if runner.requires:
            missing = missing_requires(runner)
            self._row(release, "Requiere",
                      ", ".join(runner.requires)
                      + (" · falta: " + ", ".join(missing) if missing else " · todo presente"))
        if runner.consoles:
            self._row(release, "Consolas", ", ".join(runner.consoles) + f" ({runner.console_arg})")
        page.add(release)

        options = runner_options(runner)
        opts = Adw.PreferencesGroup(title="Opciones configuradas")
        self._row(opts, "Argumentos", " ".join(options["args"]) or "ninguno")
        self._row(opts, "Entorno",
                  ", ".join(f"{k}={v}" for k, v in sorted(options["env"].items())) or "ninguna")
        self._row(opts, "Herramienta", options["tool"] or "automática")
        opts.add(Adw.ActionRow(
            title="Editar opciones",
            subtitle="Argumentos, variables de entorno y herramienta Wine",
            activatable=True))
        opts.connect("activated", lambda *_: self._runner_options(runner))
        page.add(opts)

        if runner.notes:
            notes = Adw.PreferencesGroup(title="Notas")
            notes.add(Adw.ActionRow(title="Del catálogo", subtitle=runner.notes,
                                    subtitle_lines=0))
            page.add(notes)

        state = Adw.PreferencesGroup(title="Estado")
        info = self.installed.get(runner.id)
        if info is None:
            state.add(Adw.ActionRow(title="No instalado"))
        else:
            state.add(Adw.ActionRow(
                title=f"Instalado {info.version}",
                subtitle=f"{info.path} · {len(info.files)} archivos"))
            state.add(Adw.ActionRow(title="Integridad",
                                    subtitle="OK" if not verify(runner.id)
                                    else "hay archivos modificados o ausentes"))
        if runner.setup_arg and info is not None:
            prepared = settings.prepared(runner.id)
            ready = prepared is not None and prepared["version"] == info.version
            prep_state = Adw.ActionRow(
                title="Preparación inicial (--setup)",
                subtitle=(f"preparado {prepared['version']} · {_fmt_time(prepared['at'])}"
                          if ready else "pendiente"))
            prep_state.add_suffix(self._button(
                "Repetir" if ready else "Preparar", "emblem-default-symbolic", not ready,
                lambda: (window.close(), self._prepare(runner))))
            state.add(prep_state)
        new_release = self.upstream_available.get(runner.id)
        if new_release is not None:
            up_row = Adw.ActionRow(
                title=f"Versión nueva en GitHub: {new_release.tag}",
                subtitle=f"{new_release.asset} · {human_size(new_release.size)}")
            up_row.add_suffix(self._button(
                "Actualizar", "software-update-available-symbolic", True,
                lambda: (window.close(), self._update_upstream(runner, new_release))))
            state.add(up_row)
        if runner.game_arg:
            saved = settings.game_path(runner.id)
            game_row = Adw.ActionRow(
                title="Ejecutable heredado (play sin biblioteca)",
                subtitle=saved or "sin elegir")
            game_row.set_subtitle_selectable(True)
            game_row.add_suffix(self._button(
                "Elegir", "document-open-symbolic", False,
                lambda: self._choose_game(runner)))
            state.add(game_row)
        page.add(state)

        bottom = Gtk.Box(spacing=8)
        bottom.set_margin_top(10)
        bottom.set_margin_bottom(10)
        bottom.set_margin_start(12)
        bottom.set_margin_end(12)
        bottom.set_halign(Gtk.Align.END)
        bottom.append(self._button("Cerrar", "window-close-symbolic", False, window.close))
        if info is not None:
            bottom.append(self._button("Ver registro", "utilities-terminal-symbolic", False,
                                       lambda: self._view_log(runner)))
        bottom.append(self._button("Verificar", "emblem-ok-symbolic", False,
                                   lambda: self._verify(runner)))
        if info is None:
            bottom.append(self._button("Instalar", "folder-download-symbolic", True,
                                       lambda: (window.close(), self._install(runner))))
        else:
            bottom.append(self._button("Jugar", "media-playback-start-symbolic", True,
                                       lambda: (window.close(), self._play(runner))))
        toolbar.add_bottom_bar(bottom)
        toolbar.set_content(page)
        window.set_content(toolbar)
        window.present()

    def _transfer_dialog(self, source: Runner) -> None:
        window = Adw.Window(transient_for=self, modal=True, title="Transferir datos",
                            default_width=560, default_height=420)
        toolbar = Adw.ToolbarView()
        toolbar.add_top_bar(Adw.HeaderBar())
        page = Adw.PreferencesPage()
        group = Adw.PreferencesGroup(
            title=f"Transferir datos de {source.name}",
            description="Copia las carpetas de datos (no cachés) al runner destino. "
                        "Antes se guarda una copia de seguridad del destino.")
        targets = [self.runners[r_id] for r_id in sorted(self.installed)
                   if r_id != source.id and r_id in self.runners
                   and self.runners[r_id].data_dirs]
        if not targets:
            group.add(Adw.ActionRow(
                title="No hay otro runner instalado con carpetas de datos",
                subtitle="Instala otro runner para poder transferir."))
        for target in targets:
            row = Adw.ActionRow(title=target.name, subtitle=f"destino: {', '.join(target.data_dirs)}")
            row.set_subtitle_lines(2)
            row.add_suffix(self._button(
                "Transferir aquí", "mail-forward-symbolic", False,
                lambda t=target: (window.close(), self._confirm_transfer(source, t))))
            group.add(row)
        page.add(group)
        toolbar.set_content(page)
        window.set_content(toolbar)
        window.present()

    def _confirm_transfer(self, source: Runner, target: Runner) -> None:
        def run() -> tuple[Path, int]:
            return transfer(source, target)

        def done(result: tuple[Path, int]) -> None:
            destination, copied = result
            self._toast(f"{copied} archivo(s) transferidos a {target.name}")

        self._confirm(
            "Transferir datos",
            f"Se copiarán los datos de {source.name} en {target.name}.\n\n"
            "El destino se respalda antes. Los formatos de guardado pueden variar "
            "entre runners; conserva la copia previa por si acaso.",
            "Transferir",
            lambda: self._task(f"Transfiriendo datos a {target.name}", run, done),
            destructive=False)

    # ---------------------------------------------------------------- actions

    def _go_runners(self) -> None:
        self._go_page("runners")

    def _ensure_license(self, runner: Runner, proceed) -> None:
        if settings.license_accepted(runner.id, runner.license):
            proceed()
            return
        dialog = Adw.AlertDialog(
            heading=f"Licencia de {runner.name}",
            body=f"{runner.name} se distribuye bajo {runner.license} por sus autores.\n"
                 f"{runner.home}\n\n"
                 "Paddock no incluye archivos de juego, claves ni SDK propietarios. "
                 "Acepta la licencia para continuar.")
        dialog.add_response("cancel", "Cancelar")
        dialog.add_response("accept", "Aceptar e instalar")
        dialog.set_response_appearance("accept", Adw.ResponseAppearance.SUGGESTED)
        dialog.set_default_response("cancel")
        dialog.set_close_response("cancel")

        def on_response(_dialog, response: str) -> None:
            if response == "accept":
                settings.accept_license(runner.id, runner.license)
                proceed()

        dialog.connect("response", on_response)
        dialog.present(self)

    def _install(self, runner: Runner, force: bool = False) -> None:
        def proceed() -> None:
            def work(report):
                return install(runner, force=force, progress=report)

            def done(info) -> None:
                self._toast(f"{runner.name} {info.version} instalado")

            self._task(f"Instalando {runner.name}", work, done, progress=True)

        self._ensure_license(runner, proceed)

    def _play_game(self, game: games.Game, runner: Runner | None = None) -> None:
        fresh = games.get_game(game.id)
        if self._runs_for_game(fresh.id):
            self._stop_game(fresh)
            return
        runner = runner or self._runner_for_game(fresh)
        if runner is None:
            self._error(PaddockError(
                "No hay ningún runner instalado capaz de lanzar juegos.\n\n"
                "Abre la pestaña Runners e instala uno (por ejemplo larp (Community))."))
            return
        info = installed_info(runner.id)
        if info is None:
            self._error(PaddockError(f"{runner.id} no está instalado"))
            return
        try:
            args = build_game_args(
                runner, exe=fresh.exe if runner.game_arg else None,
                console=fresh.console if runner.console_arg else None,
                extra=list(fresh.args))
        except PaddockError as exc:
            self._error(exc)
            return
        backup_note = ""
        if fresh.backup and runner.data_dirs:
            try:
                archive = backup(runner, note="pre-play")
                backup_note = f" · copia {archive.name}"
            except PaddockError:
                pass
        try:
            spawn(runner, info, args, game_id=fresh.id, game_name=fresh.name,
                  extra_env=dict(fresh.env))
        except PaddockError as exc:
            self._error(exc)
            return
        games.record_play(fresh.id)
        self.refresh()
        self._toast(f"{fresh.name} lanzado con {runner.name}{backup_note} · registro en "
                    f"{launch_log_path(runner.id)}")
        if getattr(self, "_details_window", None) is not None:
            self._details_window.close()
            self._game_details(fresh.id)

    def _play(self, runner: Runner) -> None:
        info = installed_info(runner.id)
        if info is None:
            self._install(runner)
            return
        if runner.game_arg:
            # Prefer a library game that already uses this runner (or any game).
            library = [g for g in self.games if g.exe is not None]
            preferred = [g for g in library if g.runner == runner.id]
            pool = preferred or library
            if pool:
                latest = max(pool, key=lambda g: g.last_played or g.added_at)
                self._play_game(latest, runner)
                return
            saved = settings.game_path(runner.id)
            if saved and Path(saved).is_file():
                self._spawn(runner, info, [saved])
            else:
                self._choose_game(runner, then_play=True)
            return
        self._spawn(runner, info, [])

    def _spawn(self, runner: Runner, info, extra: list[str],
               game: games.Game | None = None) -> None:
        extra = list(extra) + runner_options(runner)["args"]
        try:
            spawn(runner, info, extra,
                  game_id=game.id if game else None,
                  game_name=game.name if game else None)
        except PaddockError as exc:
            self._error(exc)
            return
        if game is not None:
            games.record_play(game.id)
        self.refresh()
        self._toast(f"{runner.name} lanzado · registro en {launch_log_path(runner.id)}")

    def _prepare(self, runner: Runner, game: games.Game | None = None) -> None:
        info = installed_info(runner.id)
        if info is None:
            self._error(PaddockError(f"{runner.id} no está instalado"))
            return
        exe = None
        if game is not None:
            fresh = games.get_game(game.id)
            game = fresh
            exe = fresh.exe
        else:
            candidates = [g for g in self.games if g.exe is not None]
            if candidates:
                preferred = [g for g in candidates if g.runner == runner.id]
                pool = preferred or candidates
                game = max(pool, key=lambda g: g.last_played or g.added_at)
                exe = game.exe
            else:
                saved = settings.game_path(runner.id)
                if saved and Path(saved).is_file():
                    exe = Path(saved)
        if runner.game_arg and exe is None:
            self._error(PaddockError(
                f"{runner.id} necesita la ruta del juego para prepararse: añade un juego "
                "a la biblioteca primero."))
            return
        try:
            args = build_game_args(
                runner, exe=exe if runner.game_arg else None,
                console=(game.console if game and runner.console_arg else None),
                extra=list(game.args) if game else [], setup=True)
            spawn(runner, info, args,
                  game_id=game.id if game else None,
                  game_name=game.name if game else None,
                  extra_env=dict(game.env) if game else None)
        except PaddockError as exc:
            self._error(exc)
            return
        settings.mark_prepared(runner.id, info.version)
        self.refresh()
        self._toast(f"Preparación de {runner.name} lanzada · ver registro")

    def _stop_run(self, run: runtime.ActiveRun) -> None:
        record = run.record
        self._stopping_tags.add(record.tag)

        def work():
            return runtime.stop_run(run, grace=8.0)

        def done(stopped: bool) -> None:
            self._stopping_tags.discard(record.tag)
            self._toast("Detenido" if stopped else "Ya no estaba en ejecución")

        self._task(f"Deteniendo {record.runner_id}", work, done)

    def _stop_runner(self, runner: Runner) -> None:
        self._stop_runner_id(runner.id)

    def _stop_runner_id(self, runner_id: str) -> None:
        runs = self._runs_for_runner(runner_id)
        if not runs:
            return
        self._stop_run(runs[0])

    def _stop_game(self, game: games.Game) -> None:
        runs = self._runs_for_game(game.id)
        if not runs:
            return
        self._stop_run(runs[0])

    def _choose_game(self, runner: Runner, then_play: bool = False) -> None:
        dialog = Gtk.FileDialog(title="Elige el ejecutable del juego", modal=True)
        executables = Gtk.FileFilter()
        executables.set_name("Ejecutables de Windows (*.exe)")
        executables.add_pattern("*.exe")
        everything = Gtk.FileFilter()
        everything.set_name("Todos los archivos")
        everything.add_pattern("*")
        filters = Gio.ListStore.new(Gtk.FileFilter)
        filters.append(executables)
        filters.append(everything)
        dialog.set_filters(filters)
        dialog.set_default_filter(executables)

        saved = settings.game_path(runner.id)
        if saved:
            parent = Gio.File.new_for_path(saved).get_parent()
            if parent is not None:
                dialog.set_initial_folder(parent)

        def on_open(file_dialog, result) -> None:
            try:
                file = file_dialog.open_finish(result)
            except GLib.Error:
                return
            path = file.get_path() if file is not None else None
            if not path:
                self._error(PaddockError("no se pudo leer la ruta elegida"))
                return
            settings.set_game_path(runner.id, path)
            self._toast(f"Ejecutable guardado para {runner.name}")
            if then_play:
                info = installed_info(runner.id)
                if info is not None:
                    self._spawn(runner, info, [path])

        dialog.open(self, None, on_open)

    def _verify(self, runner: Runner) -> None:
        problems = verify(runner.id)
        if not problems:
            self._toast(f"{runner.name}: todos los archivos coinciden")
            return
        dialog = Adw.AlertDialog(
            heading=f"{runner.name}: {len(problems)} problema(s)",
            body="\n".join(problems[:12])
                 + ("\n…" if len(problems) > 12 else ""))
        dialog.add_response("close", "Cerrar")
        dialog.present(self)

    def _backup(self, runner: Runner) -> None:
        def done(archive: Path) -> None:
            self._toast(f"Copia guardada: {archive.name} "
                        f"({human_size(archive.stat().st_size)})")
        self._task(f"Copiando datos de {runner.name}", lambda: backup(runner), done)

    def _restore(self, runner: Runner) -> None:
        archives = list_backups(runner.id)
        if not archives:
            self._error(PaddockError(f"{runner.id}: no hay copias guardadas"))
            return
        latest = archives[-1]

        def run() -> None:
            restore(runner, latest)

        self._confirm(
            "Restaurar copia",
            f"Se reemplazará el contenido de las carpetas de datos de {runner.name} "
            f"con {latest.name}.\n\nAntes de restaurar se guarda otra copia por si acaso.",
            "Restaurar",
            lambda: self._task(f"Restaurando {latest.name}", run,
                               lambda _: self._toast("Copia restaurada")),
            destructive=False)

    def _uninstall(self, runner: Runner) -> None:
        def run() -> None:
            uninstall(runner.id)

        self._confirm(
            "Desinstalar runner",
            f"Se borrarán los archivos de {runner.name}.\n\n"
            "Tus prefijos, saves y copias de seguridad no se tocan.",
            "Desinstalar",
            lambda: self._task(f"Desinstalando {runner.name}", run,
                               lambda _: self._toast(f"{runner.name} desinstalado")),
            destructive=True)

    # ---------------------------------------------------- catalog / upstream

    def _update_catalog(self) -> None:
        url = settings.catalog_url()

        def work(report):
            report("descargando catálogo…")
            return upstream.update_catalog(url)

        def done(result) -> None:
            path, fetched = result
            self._reload_registry()
            self.refresh()
            self._toast(f"Catálogo actualizado ({len(fetched)} runners)")

        self._task("Actualizando catálogo", work, done, progress=True)

    def _generate_report(self) -> None:
        def work():
            return report.write_report(self.runners)

        def done(path: Path) -> None:
            display = Gdk.Display.get_default()
            if display is not None:
                display.get_clipboard().set(str(path))
            self._toast(f"Informe guardado (ruta copiada): {path}")

        self._task("Generando informe de diagnóstico", work, done)

    def _edit_catalog_url(self) -> None:
        dialog = Adw.AlertDialog(
            heading="URL del catálogo remoto",
            body="Dirección de un catalog.toml válido (por ejemplo raw.githubusercontent.com). "
                 "Se valida antes de usarlo.")
        entry = Gtk.Entry()
        entry.set_text(settings.catalog_url())
        entry.set_placeholder_text("https://…/catalog.toml")
        entry.set_activates_default(True)
        dialog.set_extra_child(entry)
        dialog.add_response("cancel", "Cancelar")
        dialog.add_response("save", "Guardar")
        dialog.set_response_appearance("save", Adw.ResponseAppearance.SUGGESTED)
        dialog.set_default_response("save")
        dialog.set_close_response("cancel")

        def on_response(_dialog, response: str) -> None:
            if response != "save":
                return
            url = entry.get_text().strip()
            if not url.startswith(("http://", "https://", "file://")):
                self._error(PaddockError("la URL debe empezar por http://, https:// o file://"))
                return
            try:
                settings.set_catalog_url(url)
            except PaddockError as exc:
                self._error(exc)
                return
            self._toast("URL del catálogo actualizada")
            self.refresh()

        dialog.connect("response", on_response)
        dialog.present(self)

    def _remove_remote_catalog(self) -> None:
        if upstream.remove_remote_catalog():
            self._reload_registry()
            self.refresh()
            self._toast("Catálogo remoto eliminado")

    def _check_upstream(self) -> None:
        def work(report):
            found: dict[str, upstream.UpstreamRelease] = {}
            checked = 0
            for runner in sorted(self.runners.values(), key=lambda r: r.id):
                if runner.release.provider != "github":
                    continue
                checked += 1
                report(f"consultando {runner.name}…")
                try:
                    release = upstream.check_upstream(runner)
                except PaddockError as exc:
                    report(f"{runner.id}: {exc}")
                    continue
                if release is not None:
                    found[runner.id] = release
            return found, checked

        def done(result) -> None:
            found, checked = result
            self.upstream_available = found
            self.refresh()
            if found:
                names = ", ".join(f"{r_id} → {rel.tag}" for r_id, rel in sorted(found.items()))
                self._toast(f"Nueva versión upstream: {names}")
            else:
                self._toast(f"Sin versiones nuevas ({checked} forks consultados)")

        self._task("Buscando actualizaciones de los forks", work, done, progress=True)

    def _update_upstream(self, runner: Runner, release: upstream.UpstreamRelease) -> None:
        def proceed() -> None:
            def work(report):
                updated, rel = upstream.apply_upstream(runner, release, progress=report)
                report(f"descarga verificada: SHA-256 {updated.release.sha256[:16]}…")
                report("instalando…")
                info = install(updated, force=True, progress=report)
                return updated, rel, info

            def done(result) -> None:
                updated, rel, info = result
                self.upstream_available.pop(updated.id, None)
                self._reload_registry()
                self.refresh()
                self._toast(f"{updated.name} actualizado a {rel.tag} (SHA-256 fijado)")

            self._task(f"Actualizando {runner.name} desde upstream", work, done,
                       progress=True)

        self._ensure_license(runner, proceed)

    def _updates(self) -> list[tuple[Runner, str]]:
        pending = []
        for runner_id, info in sorted(self.installed.items()):
            runner = self.runners.get(runner_id)
            if runner is None:
                continue
            wanted = runner.release.tag or "latest"
            if info.version != wanted:
                pending.append((runner, info.version))
        return pending

    def _refresh_update_button(self) -> None:
        pending = self._updates()
        if pending:
            self.update_button.set_tooltip_text(
                f"{len(pending)} actualización(es) disponible(s)")
            self.update_button.remove_css_class("flat")
            self.update_button.add_css_class("suggested-action")
        else:
            self.update_button.set_tooltip_text("Todo actualizado")
            self.update_button.remove_css_class("suggested-action")
            self.update_button.add_css_class("flat")

    def _update_all(self) -> None:
        pending = self._updates()
        if not pending:
            self._toast("Todo actualizado")
            return

        def run(report) -> list[str]:
            names = []
            for runner, _version in pending:
                info = install(runner, force=True, progress=report)
                names.append(f"{runner.name} {info.version}")
            return names

        def done(names: list[str]) -> None:
            self._toast("Actualizado: " + ", ".join(names))

        self._confirm(
            "Actualizar runners",
            "Se instalarán las versiones fijadas por el catálogo:\n\n"
            + "\n".join(f"· {runner.name}: {version} → {runner.release.tag or 'latest'}"
                        for runner, version in pending)
            + "\n\nPrefijos, saves y configuraciones no se tocan.",
            "Actualizar",
            lambda: self._task("Actualizando runners", run, done, progress=True))

    # ---------------------------------------------------------------- helpers

    def _task(self, title: str, work, done, progress: bool = False) -> None:
        dialog = Adw.Window(transient_for=self, modal=True, title=title,
                            default_width=430, default_height=180, resizable=False)
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=14)
        box.set_margin_top(28)
        box.set_margin_bottom(28)
        box.set_margin_start(28)
        box.set_margin_end(28)
        spinner = Gtk.Spinner()
        spinner.set_size_request(28, 28)
        spinner.start()
        label = Gtk.Label(label=title + "…")
        label.set_wrap(True)
        box.append(spinner)
        box.append(label)
        if progress:
            bar = Gtk.ProgressBar()
            bar.pulse()
            box.append(bar)
        dialog.set_content(box)
        dialog.present()
        key = id(dialog)
        self._task_labels[key] = label

        def report(message: str) -> None:
            def apply() -> bool:
                if key in self._task_labels:
                    label.set_text(message)
                return GLib.SOURCE_REMOVE
            GLib.idle_add(apply)

        def worker() -> None:
            try:
                result = work(report) if progress else work()
            except Exception as exc:  # noqa: BLE001 - shown to the user
                GLib.idle_add(self._task_failed, dialog, exc)
            else:
                GLib.idle_add(self._task_finished, dialog, done, result)

        threading.Thread(target=worker, daemon=True).start()

    def _task_done_cleanup(self, dialog: Adw.Window) -> None:
        self._task_labels.pop(id(dialog), None)
        dialog.close()

    def _task_finished(self, dialog: Adw.Window, done, result) -> bool:
        self._task_done_cleanup(dialog)
        try:
            done(result)
        except Exception as exc:  # noqa: BLE001
            self._error(exc)
        self.refresh()
        return GLib.SOURCE_REMOVE

    def _task_failed(self, dialog: Adw.Window, exc: Exception) -> bool:
        self._task_done_cleanup(dialog)
        self._error(exc)
        return GLib.SOURCE_REMOVE

    def _confirm(self, heading: str, body: str, action: str, callback,
                 destructive: bool = True) -> None:
        dialog = Adw.AlertDialog(heading=heading, body=body)
        dialog.add_response("cancel", "Cancelar")
        dialog.add_response("ok", action)
        if destructive:
            dialog.set_response_appearance("ok", Adw.ResponseAppearance.DESTRUCTIVE)
        else:
            dialog.set_response_appearance("ok", Adw.ResponseAppearance.SUGGESTED)
        dialog.set_default_response("cancel")
        dialog.set_close_response("cancel")

        def on_response(_dialog, response: str) -> None:
            if response == "ok":
                callback()

        dialog.connect("response", on_response)
        dialog.present(self)

    def _error(self, exc: Exception) -> None:
        dialog = Adw.AlertDialog(heading="No se pudo completar", body=str(exc))
        dialog.add_response("close", "Cerrar")
        dialog.set_default_response("close")
        dialog.present(self)

    def _toast(self, text: str) -> None:
        self.toasts.add_toast(Adw.Toast.new(text))

    def _copy(self, text: str) -> None:
        display = Gdk.Display.get_default()
        if display is not None:
            display.get_clipboard().set(text)
        self._toast("Copiado al portapapeles")

    def _open_path(self, path: Path) -> None:
        path = Path(path)
        if path.parent.exists() and not path.exists():
            path = path.parent
        if not path.exists():
            self._error(PaddockError(f"no existe: {path}"))
            return
        Gio.AppInfo.launch_default_for_uri(path.resolve().as_uri(), None)

    def _open_url(self, url: str) -> None:
        Gio.AppInfo.launch_default_for_uri(url, None)
