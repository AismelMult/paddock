"""GTK4/libadwaita front-end for Paddock.

Imported lazily by ``paddock.gui`` so the CLI keeps working on systems without
PyGObject/GTK. Everything here is presentation only: the logic lives in the
same modules the CLI uses.
"""

from __future__ import annotations

import re
import shlex
import shutil
import threading
from datetime import datetime
from pathlib import Path

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")
gi.require_version("GdkPixbuf", "2.0")

from gi.repository import Adw, Gdk, GdkPixbuf, Gio, GLib, Gtk  # noqa: E402

from . import (__version__, covers, desktop, games, report, runtime, settings,  # noqa: E402
               steam, upstream)
from .detect import detect  # noqa: E402
from .health import checks  # noqa: E402
from .install import (install, installed_info, list_installed, uninstall,  # noqa: E402
                      verify)
from .launch import (build_command, build_game_args, launch_log_path,  # noqa: E402
                     missing_requires, runner_options, spawn)
from .model import Hardware, Runner  # noqa: E402
from .recommend import rank  # noqa: E402
from .registry import load_registry  # noqa: E402
from .saves import backup, data_paths, list_backups, prune_backups, restore, transfer  # noqa: E402
from .util import (PaddockError, backups_dir, cache_root, config_root,  # noqa: E402
                   data_root, human_size)

APP_ID = "io.github.paddockhub.Paddock"
REPO = "https://github.com/AismelMult/paddock"

CSS = b"""
.badge {
  font-size: 11px;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 999px;
}
.badge-supported {
  background-color: alpha(@accent_bg_color, 0.18);
  color: @accent_color;
}
.badge-experimental {
  background-color: alpha(@warning_bg_color, 0.22);
  color: @warning_color;
}
.badge-install-only {
  background-color: alpha(@window_fg_color, 0.08);
  color: alpha(@window_fg_color, 0.72);
}
.badge-recommended {
  background-color: alpha(@success_bg_color, 0.20);
  color: @success_color;
}
.badge-running {
  background-color: @accent_bg_color;
  color: @accent_fg_color;
}
.badge-update {
  background-color: alpha(@warning_bg_color, 0.28);
  color: @warning_color;
}
.sha {
  font-family: monospace;
  font-size: 12px;
}
.env-view {
  font-family: monospace;
  font-size: 12px;
}
.pcard {
  background-color: @card_bg_color;
  border-radius: 18px;
  border: 1px solid alpha(@window_fg_color, 0.07);
  padding: 20px;
}
.subcard {
  background-color: alpha(@window_fg_color, 0.04);
  border-radius: 14px;
  padding: 14px;
}
.sidebar {
  background-color: alpha(@window_fg_color, 0.025);
  border-right: 1px solid alpha(@window_fg_color, 0.07);
}
.brand-title {
  font-size: 20px;
  font-weight: 800;
}
.brand-sub {
  font-size: 11px;
  color: alpha(@window_fg_color, 0.55);
}
.nav-btn {
  padding: 9px 12px;
  border-radius: 11px;
  margin: 2px 8px;
  background: transparent;
  border: none;
  box-shadow: none;
}
.nav-btn:hover {
  background-color: alpha(@window_fg_color, 0.06);
}
.nav-btn.active {
  background-color: alpha(@accent_bg_color, 0.18);
  color: @accent_color;
}
.nav-btn.active label {
  color: @accent_color;
  font-weight: 700;
}
.nav-icon {
  min-width: 18px;
}
.nav-count {
  font-size: 11px;
  font-weight: 700;
  padding: 1px 8px;
  border-radius: 999px;
  background-color: alpha(@window_fg_color, 0.10);
  color: alpha(@window_fg_color, 0.75);
}
.nav-count.accent {
  background-color: @accent_bg_color;
  color: @accent_fg_color;
}
.page-title {
  font-size: 30px;
  font-weight: 800;
}
.page-sub {
  font-size: 14px;
  color: alpha(@window_fg_color, 0.58);
}
.section-title {
  font-size: 16px;
  font-weight: 800;
}
.muted {
  color: alpha(@window_fg_color, 0.60);
}
.tiny {
  font-size: 12px;
}
.chip {
  font-size: 11px;
  font-weight: 700;
  padding: 3px 10px;
  border-radius: 999px;
  background-color: alpha(@window_fg_color, 0.09);
  color: alpha(@window_fg_color, 0.84);
}
.chip-accent {
  background-color: alpha(@accent_bg_color, 0.18);
  color: @accent_color;
}
.chip-success {
  background-color: alpha(@success_bg_color, 0.20);
  color: @success_color;
}
.chip-warning {
  background-color: alpha(@warning_bg_color, 0.24);
  color: @warning_color;
}
.chip-error {
  background-color: alpha(@error_bg_color, 0.22);
  color: @error_color;
}
.chip-running {
  background-color: @accent_bg_color;
  color: @accent_fg_color;
}
.pill-button {
  border-radius: 11px;
  padding: 6px 14px;
  font-weight: 600;
}
.play-button {
  border-radius: 13px;
  padding: 10px 22px;
  font-weight: 800;
}
.cover-thumb {
  border-radius: 12px;
  background-color: alpha(@window_fg_color, 0.07);
}
.cover-frame {
  box-shadow: 0 10px 26px alpha(black, 0.32);
  border-radius: 12px;
}
.tile {
  background: transparent;
  border: none;
  box-shadow: none;
  padding: 8px;
  border-radius: 14px;
}
.tile:hover {
  background-color: alpha(@window_fg_color, 0.06);
}
.tile-title {
  font-weight: 700;
  font-size: 14px;
}
.add-tile-box {
  border: 2px dashed alpha(@window_fg_color, 0.20);
  border-radius: 12px;
  background-color: alpha(@window_fg_color, 0.03);
}
.hero-card {
  border-radius: 20px;
  background-image: linear-gradient(115deg, #263d92 0%, #6a379f 48%, #161a24 100%);
  color: white;
  border: 1px solid alpha(white, 0.10);
}
.hero-card label {
  color: #ffffff;
}
.hero-card .muted, .hero-card .hero-sub {
  color: rgba(255, 255, 255, 0.78);
}
.hero-title {
  font-size: 31px;
  font-weight: 800;
  color: white;
}
.hero-sub {
  font-size: 14px;
}
.hero-chip {
  background-color: alpha(white, 0.16);
  color: white;
  font-size: 11px;
  font-weight: 700;
  padding: 3px 10px;
  border-radius: 999px;
}
.detail-hero {
  border-radius: 0;
  border: none;
  padding: 28px 30px;
  color: white;
}
.detail-hero label {
  color: #ffffff;
}
.detail-hero .muted, .detail-hero .hero-sub {
  color: rgba(255, 255, 255, 0.80);
}
.topbar {
  border-bottom: 1px solid alpha(@window_fg_color, 0.06);
  padding: 16px 28px 12px 28px;
}
.runner-avatar {
  border-radius: 999px;
  background-color: alpha(@accent_bg_color, 0.16);
  color: @accent_color;
  font-weight: 800;
  font-size: 18px;
}
.card-title {
  font-size: 16px;
  font-weight: 800;
}
.card-sub {
  font-size: 13px;
  color: alpha(@window_fg_color, 0.62);
}
.check-ok {
  color: @success_color;
}
.check-warn {
  color: @warning_color;
}
.running-dot {
  color: @accent_color;
}
.placeholder-letter-big {
  font-size: 46px;
  font-weight: 800;
  color: white;
}
.placeholder-letter-small {
  font-size: 18px;
  font-weight: 800;
  color: white;
}
.hero-button {
  background-color: white;
  color: #151a2b;
  border-radius: 12px;
  padding: 10px 22px;
  font-weight: 800;
  border: none;
}
.hero-button:hover {
  background-color: alpha(white, 0.9);
}
.hero-button label {
  color: #151a2b;
}
.hero-ghost {
  background-color: alpha(white, 0.14);
  color: white;
  border-radius: 12px;
  padding: 9px 16px;
  font-weight: 600;
  border: none;
}
.hero-ghost:hover {
  background-color: alpha(white, 0.24);
}
flowbox, flowboxchild {
  background: transparent;
  padding: 0;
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


def _set_accessible_label(widget, label: str) -> None:
    """Best-effort accessible name for icon-only widgets across GTK versions."""
    try:
        widget.update_property([Gtk.AccessibleProperty.LABEL], [label])
    except (AttributeError, TypeError):
        pass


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


THEME_CHOICES = (("system", "Sistema"), ("light", "Claro"), ("dark", "Oscuro"))
THEME_SCHEMES = {
    "system": Adw.ColorScheme.DEFAULT,
    "light": Adw.ColorScheme.FORCE_LIGHT,
    "dark": Adw.ColorScheme.FORCE_DARK,
}


def apply_theme(name: str | None = None) -> None:
    scheme = THEME_SCHEMES.get(name or settings.theme(), Adw.ColorScheme.DEFAULT)
    Adw.StyleManager.get_default().set_color_scheme(scheme)


def launch_gui(catalog_paths: list[Path] | None = None) -> int:
    display = Gdk.Display.get_default()
    if display is None:
        raise PaddockError("no hay pantalla: ejecuta Paddock dentro de tu sesión gráfica")
    apply_theme()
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
        self.set_default_size(1240, 820)

        self.catalog_paths = catalog_paths
        self.nav_buttons: dict[str, Gtk.Button] = {}
        self.nav_counts: dict[str, Gtk.Label] = {}
        self._css_providers: list[Gtk.CssProvider] = []
        self._gradient_classes: dict[str, str] = {}
        self._gradient_counter = 0
        self.pages_holder: Gtk.Box | None = None
        self.page_title_label: Gtk.Label | None = None
        self.page_subtitle_label: Gtk.Label | None = None
        self.footer_gpu: Gtk.Label | None = None
        self.footer_sub: Gtk.Label | None = None
        self.runners: dict[str, Runner] = {}
        self.installed = {}
        self.games: list[games.Game] = []
        self.active_runs: list[runtime.ActiveRun] = []
        self.upstream_available: dict[str, upstream.UpstreamRelease] = {}
        self.hardware = Hardware()
        self._hardware_loaded = False
        self._detect_running = False
        self._checks: list = []
        self._checks_ready = False
        self._checks_error = ""
        self._checks_running = False
        self._checks_pending = False
        self.stack: Gtk.Stack | None = None
        self.current_page = "library"
        self._run_signature: tuple = ()
        self._run_info: dict[str, tuple[str, str]] = {}
        self._stopping_tags: set[str] = set()
        self._task_labels: dict[int, Gtk.Label] = {}

        try:
            self.runners = load_registry(catalog_paths)
        except (PaddockError, OSError) as exc:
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
        threading.Thread(target=self._fetch_runner_avatars_background,
                         daemon=True).start()
        GLib.timeout_add_seconds(2, self._poll_runs)

    def _fetch_runner_avatars_background(self) -> None:
        changed = False
        for runner in list(self.runners.values()):
            if covers.runner_avatar_path(runner.id).is_file():
                continue
            try:
                if covers.fetch_runner_avatar(runner) is not None:
                    changed = True
            except Exception:  # noqa: BLE001 - avatars are best effort
                continue
        if changed:
            GLib.idle_add(self.refresh)

    def _auto_detect_games(self) -> list[games.Game]:
        """On a fresh library, look for installed games like XSEmu does."""
        if games.list_games():
            return []
        try:
            return games.scan_and_add()
        except (PaddockError, OSError):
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
        header.add_css_class("flat")
        header.set_title_widget(Gtk.Box())

        root = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL)
        root.append(self._build_sidebar())

        content = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, hexpand=True)
        topbar = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=16)
        topbar.add_css_class("topbar")
        titles = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1, hexpand=True)
        self.page_title_label = Gtk.Label(xalign=0)
        self.page_title_label.add_css_class("page-title")
        self.page_subtitle_label = Gtk.Label(xalign=0)
        self.page_subtitle_label.add_css_class("page-sub")
        self.page_subtitle_label.set_ellipsize(3)
        titles.append(self.page_title_label)
        titles.append(self.page_subtitle_label)
        topbar.append(titles)

        actions = Gtk.Box(spacing=8, valign=Gtk.Align.CENTER)
        self.refresh_button = Gtk.Button(icon_name="view-refresh-symbolic")
        self.refresh_button.set_tooltip_text("Redetectar hardware y releer el estado")
        _set_accessible_label(self.refresh_button, "Redetectar hardware y releer el estado")
        self.refresh_button.add_css_class("flat")
        self.refresh_button.connect("clicked", lambda *_: self.refresh())
        actions.append(self.refresh_button)

        self.update_button = Gtk.Button(icon_name="software-update-available-symbolic")
        self.update_button.set_tooltip_text("Buscar y aplicar actualizaciones del catálogo")
        _set_accessible_label(
            self.update_button, "Buscar y aplicar actualizaciones del catálogo")
        self.update_button.connect("clicked", lambda *_: self._update_all())
        actions.append(self.update_button)
        topbar.append(actions)
        content.append(topbar)

        self.pages_holder = Gtk.Box(vexpand=True)
        content.append(self.pages_holder)
        root.append(content)

        toolbar = Adw.ToolbarView()
        toolbar.add_top_bar(header)
        toolbar.set_content(root)
        self.toasts.set_child(toolbar)
        self.set_content(self.toasts)

    def _build_sidebar(self) -> Gtk.Widget:
        sidebar = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, width_request=238)
        sidebar.add_css_class("sidebar")

        brand = Gtk.Box(spacing=12)
        brand.set_margin_top(18)
        brand.set_margin_bottom(18)
        brand.set_margin_start(18)
        brand.set_margin_end(14)
        logo = Gtk.Image(icon_name=APP_ID, pixel_size=32)
        brand.append(logo)
        brand_text = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=0, valign=Gtk.Align.CENTER)
        title = Gtk.Label(label="Paddock", xalign=0)
        title.add_css_class("brand-title")
        subtitle = Gtk.Label(label="Xbox Series hub", xalign=0)
        subtitle.add_css_class("brand-sub")
        brand_text.append(title)
        brand_text.append(subtitle)
        brand.append(brand_text)
        sidebar.append(brand)

        for key, label, icon in PAGES:
            button = Gtk.Button()
            button.add_css_class("nav-btn")
            row = Gtk.Box(spacing=12)
            image = Gtk.Image(icon_name=icon)
            image.add_css_class("nav-icon")
            row.append(image)
            text = Gtk.Label(label=label, xalign=0, hexpand=True)
            row.append(text)
            count = Gtk.Label(label="")
            count.add_css_class("nav-count")
            count.set_visible(False)
            row.append(count)
            button.set_child(row)
            button.connect("clicked", lambda _b, k=key: self._go_page(k))
            self.nav_buttons[key] = button
            self.nav_counts[key] = count
            sidebar.append(button)

        spacer = Gtk.Box(vexpand=True)
        sidebar.append(spacer)

        footer = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        footer.add_css_class("subcard")
        footer.set_margin_top(10)
        footer.set_margin_bottom(16)
        footer.set_margin_start(12)
        footer.set_margin_end(12)
        self.footer_gpu = Gtk.Label(xalign=0)
        self.footer_gpu.set_wrap(True)
        self.footer_gpu.add_css_class("tiny")
        self.footer_gpu.add_css_class("muted")
        self.footer_sub = Gtk.Label(xalign=0)
        self.footer_sub.set_wrap(True)
        self.footer_sub.add_css_class("tiny")
        self.footer_sub.add_css_class("muted")
        footer.append(self.footer_gpu)
        footer.append(self.footer_sub)
        sidebar.append(footer)
        return sidebar

    def _go_page(self, key: str) -> None:
        if key not in {name for name, _label, _icon in PAGES}:
            return
        self.current_page = key
        if self.stack is not None:
            self.stack.set_visible_child_name(key)
        self._update_chrome()

    def _update_chrome(self) -> None:
        for name, button in self.nav_buttons.items():
            if name == self.current_page:
                button.add_css_class("active")
            else:
                button.remove_css_class("active")

        def set_count(key: str, text: str, accent: bool = False) -> None:
            label = self.nav_counts[key]
            label.set_text(text)
            label.set_visible(bool(text))
            if accent:
                label.add_css_class("accent")
            else:
                label.remove_css_class("accent")

        set_count("library", str(len(self.games)))
        pending = self._updates()
        set_count("runners", str(len(pending)) if pending else "", accent=True)
        set_count("home", "")
        set_count("system", "")

        if self.page_title_label is not None and self.page_subtitle_label is not None:
            if self.current_page == "library":
                running = len(self.active_runs)
                self.page_title_label.set_text("Biblioteca")
                sub = f"{len(self.games)} juego(s)"
                if running:
                    sub += f" · {running} en ejecución"
                self.page_subtitle_label.set_text(sub)
            elif self.current_page == "home":
                self.page_title_label.set_text("Inicio")
                self.page_subtitle_label.set_text("Tu equipo y los runners recomendados")
            elif self.current_page == "runners":
                self.page_title_label.set_text("Runners")
                self.page_subtitle_label.set_text(
                    f"{len(self.runners)} en el catálogo · {len(self.installed)} instalados")
            else:
                self.page_title_label.set_text("Sistema")
                self.page_subtitle_label.set_text("Comprobaciones, rutas, catálogo y diagnóstico")

        if self.footer_gpu is not None:
            hardware = self.hardware
            gpu = hardware.gpu_name or "GPU desconocida"
            if hardware.vram_gb:
                gpu += f" · {hardware.vram_gb} GB"
            self.footer_gpu.set_text(gpu)
        if self.footer_sub is not None:
            self.footer_sub.set_text(
                f"{self.hardware.session} · Paddock {__version__}")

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
        except (PaddockError, OSError) as exc:
            self._startup_error = str(exc)

    def refresh(self) -> None:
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
        self._start_hardware_refresh()
        if self._hardware_loaded:
            self._start_checks_refresh()
        self._render_pages()

    def _start_hardware_refresh(self) -> None:
        if self._detect_running:
            return
        self._detect_running = True

        def worker() -> None:
            try:
                hardware = detect()
            except Exception as exc:  # noqa: BLE001 - never kill the UI loop
                GLib.idle_add(self._hardware_failed, exc)
            else:
                GLib.idle_add(self._hardware_ready, hardware)

        threading.Thread(target=worker, daemon=True).start()

    def _hardware_ready(self, hardware: Hardware) -> bool:
        self._detect_running = False
        self._hardware_loaded = True
        self.hardware = hardware
        self._start_checks_refresh()
        self._render_pages()
        return GLib.SOURCE_REMOVE

    def _hardware_failed(self, exc: Exception) -> bool:
        self._detect_running = False
        self._hardware_loaded = True
        self._start_checks_refresh()
        self._render_pages()
        return GLib.SOURCE_REMOVE

    def _start_checks_refresh(self) -> None:
        if self._checks_running:
            self._checks_pending = True
            return
        self._checks_running = True
        self._checks_pending = False
        hardware = self.hardware
        runners = dict(self.runners)

        def worker() -> None:
            try:
                result = checks(hardware, runners)
            except Exception as exc:  # noqa: BLE001 - never kill the UI loop
                GLib.idle_add(self._checks_failed_callback, exc)
            else:
                GLib.idle_add(self._checks_ready_callback, result)

        threading.Thread(target=worker, daemon=True).start()

    def _checks_ready_callback(self, result: list) -> bool:
        self._checks_running = False
        if self._checks_pending:
            self._checks_pending = False
            self._start_checks_refresh()
            return GLib.SOURCE_REMOVE
        self._checks = result
        self._checks_ready = True
        self._checks_error = ""
        self._render_pages()
        return GLib.SOURCE_REMOVE

    def _checks_failed_callback(self, exc: Exception) -> bool:
        self._checks_running = False
        if self._checks_pending:
            self._checks_pending = False
            self._start_checks_refresh()
            return GLib.SOURCE_REMOVE
        self._checks = []
        self._checks_ready = True
        self._checks_error = str(exc)
        self._render_pages()
        return GLib.SOURCE_REMOVE

    def _render_pages(self) -> None:
        previous = self.current_page

        stack = Gtk.Stack()
        stack.set_transition_type(Gtk.StackTransitionType.CROSSFADE)
        stack.set_transition_duration(120)
        stack.add_named(self._page_library(), "library")
        stack.add_named(self._page_home(), "home")
        stack.add_named(self._page_runners(), "runners")
        stack.add_named(self._page_system(), "system")
        stack.set_visible_child_name(previous)
        self.stack = stack
        if self.pages_holder is not None:
            child = self.pages_holder.get_first_child()
            while child is not None:
                following = child.get_next_sibling()
                self.pages_holder.remove(child)
                child = following
            self.pages_holder.append(stack)
        self._update_chrome()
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

    def _page_container(self, spacing: int = 22) -> tuple[Gtk.ScrolledWindow, Gtk.Box]:
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=spacing)
        box.set_margin_top(20)
        box.set_margin_bottom(32)
        box.set_margin_start(28)
        box.set_margin_end(28)
        clamp = Adw.Clamp()
        clamp.set_maximum_size(1150)
        clamp.set_tightening_threshold(760)
        clamp.set_child(box)
        scroll = Gtk.ScrolledWindow()
        scroll.set_vexpand(True)
        scroll.set_hexpand(True)
        scroll.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        scroll.set_child(clamp)
        return scroll, box

    def _card(self, spacing: int = 12) -> Gtk.Box:
        card = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=spacing)
        card.add_css_class("pcard")
        return card

    def _chip(self, text: str, style: str = "chip") -> Gtk.Label:
        label = Gtk.Label(label=text)
        label.add_css_class("chip")
        if style and style != "chip":
            label.add_css_class(style)
        label.set_valign(Gtk.Align.CENTER)
        return label

    def _section_header(self, title: str, subtitle: str = "",
                        actions: list[Gtk.Widget] | None = None) -> Gtk.Box:
        header = Gtk.Box(orientation=Gtk.Orientation.HORIZONTAL, spacing=12)
        texts = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2, hexpand=True)
        title_label = Gtk.Label(label=title, xalign=0)
        title_label.add_css_class("section-title")
        texts.append(title_label)
        if subtitle:
            sub = Gtk.Label(label=subtitle, xalign=0)
            sub.add_css_class("muted")
            sub.set_wrap(True)
            texts.append(sub)
        header.append(texts)
        for widget in actions or []:
            widget.set_valign(Gtk.Align.CENTER)
            header.append(widget)
        return header

    def _gradient_class(self, path: Path | None, seed: str = "") -> str:
        key = (str(path) if path is not None and path.is_file() else f"seed:{seed}")
        if key in self._gradient_classes:
            return self._gradient_classes[key]
        palette = [
            ((38, 61, 146), (106, 55, 159)),
            ((17, 94, 89), (34, 122, 90)),
            ((124, 45, 74), (143, 61, 34)),
            ((45, 55, 120), (95, 52, 140)),
            ((16, 78, 119), (30, 130, 140)),
            ((110, 58, 32), (150, 90, 38)),
        ]
        if path is not None and path.is_file():
            try:
                pixbuf = GdkPixbuf.Pixbuf.new_from_file(str(path))
                pixbuf = pixbuf.scale_simple(12, 12, GdkPixbuf.InterpType.BILINEAR)
                pixels = pixbuf.get_pixels()
                channels = pixbuf.get_n_channels()
                rowstride = pixbuf.get_rowstride()
                r = g = b = total = 0
                for y in range(12):
                    for x in range(12):
                        offset = y * rowstride + x * channels
                        r += pixels[offset]
                        g += pixels[offset + 1]
                        b += pixels[offset + 2]
                        total += 1
                base = (r // total, g // total, b // total)
                mean = sum(base) / 3.0
                saturated = tuple(max(0, min(255, int(mean + (c - mean) * 1.45)))
                                  for c in base)
                light = tuple(min(255, int(c * 0.78 + 34 + (indigo - c) * 0.38))
                              for c, indigo in zip(saturated, (74, 70, 205)))
                dark = tuple(max(8, int(c * 0.32 + 8 + (night - c) * 0.58))
                             for c, night in zip(saturated, (13, 15, 24)))
            except Exception:  # noqa: BLE001 - use the palette fallback
                light, dark = palette[sum(map(ord, seed or "p")) % len(palette)]
        else:
            light, dark = palette[sum(map(ord, seed or "p")) % len(palette)]
        self._gradient_counter += 1
        class_name = f"grad-{self._gradient_counter}"
        css = (f".{class_name} {{ background-image: linear-gradient(115deg, "
               f"rgb({light[0]},{light[1]},{light[2]}) 0%, "
               f"rgb({dark[0]},{dark[1]},{dark[2]}) 100%); }}")
        provider = Gtk.CssProvider()
        provider.load_from_data(css.encode())
        display = Gdk.Display.get_default()
        if display is not None:
            Gtk.StyleContext.add_provider_for_display(
                display, provider, Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION)
        self._css_providers.append(provider)
        self._gradient_classes[key] = class_name
        return class_name

    def _cover(self, path: Path | None, width: int, height: int,
               seed: str = "") -> Gtk.Widget:
        frame = Gtk.Box()
        frame.add_css_class("cover-frame")
        frame.set_halign(Gtk.Align.CENTER)
        frame.set_valign(Gtk.Align.CENTER)
        box = Gtk.Box()
        box.set_size_request(width, height)
        box.add_css_class("cover-thumb")
        box.set_overflow(Gtk.Overflow.HIDDEN)
        frame.append(box)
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
                return frame
            except Exception:  # noqa: BLE001 - fall back to the placeholder
                while box.get_first_child() is not None:
                    box.remove(box.get_first_child())
        box.add_css_class(self._gradient_class(None, seed or "Paddock"))
        letter = (next((ch for ch in (seed or "P") if ch.isalnum()), "P")).upper()
        label = Gtk.Label(label=letter)
        label.set_hexpand(True)
        label.set_vexpand(True)
        label.add_css_class("placeholder-letter-big" if height >= 120
                             else "placeholder-letter-small")
        box.append(label)
        return frame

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

    def _hero_button(self, label: str, icon: str, callback,
                     ghost: bool = False) -> Gtk.Button:
        button = Gtk.Button()
        button.add_css_class("hero-ghost" if ghost else "hero-button")
        content = Gtk.Box(spacing=8)
        content.set_halign(Gtk.Align.CENTER)
        content.append(Gtk.Image(icon_name=icon))
        content.append(Gtk.Label(label=label))
        button.set_child(content)
        button.connect("clicked", lambda *_: callback())
        return button

    def _page_library(self) -> Gtk.Widget:
        scroll, page = self._page_container()

        if self.active_runs:
            running_card = self._card(spacing=10)
            running_card.append(self._section_header(
                "En ejecución", f"{len(self.active_runs)} sesión(es) activa(s)"))
            for run in self.active_runs:
                record = run.record
                runner = self.runners.get(record.runner_id)
                title = record.game_name or (runner.name if runner else record.runner_id)
                row = Gtk.Box(spacing=12, valign=Gtk.Align.CENTER)
                dot = Gtk.Label(label="●")
                dot.add_css_class("running-dot")
                row.append(dot)
                texts = Gtk.Box(orientation=Gtk.Orientation.VERTICAL,
                                hexpand=True, spacing=1)
                name_label = Gtk.Label(label=title, xalign=0)
                name_label.add_css_class("card-title")
                texts.append(name_label)
                sub = Gtk.Label(
                    label=f"{runner.name if runner else record.runner_id} {record.version} · "
                          f"{len(run.pids)} procesos · {human_size(run.memory_bytes)} · "
                          f"desde {_fmt_time(record.started)}",
                    xalign=0)
                sub.add_css_class("muted")
                sub.add_css_class("tiny")
                sub.set_ellipsize(3)
                texts.append(sub)
                row.append(texts)
                row.append(self._button("Detener", "media-playback-stop-symbolic", False,
                                        lambda r=run: self._stop_run(r)))
                running_card.append(row)
            page.append(running_card)

        if self.games:
            last = max((g for g in self.games if g.last_played),
                       key=lambda g: g.last_played or "", default=None)
            if last is not None:
                hero = Gtk.Box(spacing=22)
                hero.add_css_class("hero-card")
                hero.set_margin_top(2)
                hero.set_margin_bottom(2)
                inner = Gtk.Box(spacing=22)
                inner.set_margin_top(24)
                inner.set_margin_bottom(24)
                inner.set_margin_start(24)
                inner.set_margin_end(24)
                inner.append(self._cover(self._game_cover(last), 128, 192, seed=last.name))
                info = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8, hexpand=True)
                chip = Gtk.Label(label="Continuar")
                chip.add_css_class("hero-chip")
                chip.set_halign(Gtk.Align.START)
                info.append(chip)
                title = Gtk.Label(label=last.name, xalign=0, wrap=True)
                title.add_css_class("hero-title")
                info.append(title)
                stats = runtime.play_stats(game_id=last.id)
                sub_text = (f"Última vez {_fmt_time(last.last_played)} · "
                            f"{self._game_runner_summary(last)}")
                if stats["sessions"]:
                    sub_text += (f"\n{_format_duration(stats['seconds'])} en "
                                 f"{stats['sessions']} sesión(es)")
                sub = Gtk.Label(label=sub_text, xalign=0, wrap=True)
                sub.add_css_class("hero-sub")
                info.append(sub)
                buttons = Gtk.Box(spacing=10)
                buttons.set_margin_top(8)
                if self._runs_for_game(last.id):
                    buttons.append(self._hero_button(
                        "Detener", "media-playback-stop-symbolic",
                        lambda g=last: self._stop_game(g), ghost=True))
                else:
                    buttons.append(self._hero_button(
                        "Jugar", "media-playback-start-symbolic",
                        lambda g=last: self._play_game(g)))
                buttons.append(self._hero_button(
                    "Configurar", "emblem-system-symbolic",
                    lambda g=last: self._game_details(g), ghost=True))
                info.append(buttons)
                inner.append(info)
                hero.append(inner)
                page.append(hero)

        actions = [
            self._button("Añadir juego", "list-add-symbolic", True, self._add_game_dialog),
            self._button("Buscar instalaciones", "system-search-symbolic", False,
                         self._scan_for_games),
        ]
        page.append(self._section_header(
            "Todos los juegos",
            f"{len(self.games)} en tu biblioteca" if self.games else "Añade tu primer juego",
            actions=actions))

        flow = Gtk.FlowBox()
        flow.set_selection_mode(Gtk.SelectionMode.NONE)
        flow.set_homogeneous(False)
        flow.set_valign(Gtk.Align.START)
        flow.set_max_children_per_line(6)
        flow.set_min_children_per_line(1)
        flow.set_column_spacing(14)
        flow.set_row_spacing(18)
        for game in self.games:
            flow.append(self._game_tile(game))
        flow.append(self._add_tile())
        page.append(flow)
        if not self.games:
            hint = Gtk.Label(label="Pulsa «Añadir juego» y elige la carpeta que contiene el "
                                   "ejecutable, o «Buscar instalaciones» para explorar "
                                   "~/Games, ~/Downloads y /mnt/juegos.")
            hint.set_wrap(True)
            hint.set_xalign(0)
            hint.add_css_class("muted")
            page.append(hint)
        return scroll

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

    def _game_tile(self, game: games.Game) -> Gtk.Widget:
        button = Gtk.Button()
        button.add_css_class("tile")
        button.set_valign(Gtk.Align.START)
        button.set_halign(Gtk.Align.START)
        button.set_vexpand(False)
        button.set_hexpand(False)
        button.set_tooltip_text(f"{game.name} · abrir página del juego")
        button.connect("clicked", lambda *_: self._game_details(game))
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=7)
        box.set_size_request(158, -1)
        cover = self._cover(self._game_cover(game), 158, 220, seed=game.name)
        if self._runs_for_game(game.id):
            overlay = Gtk.Overlay()
            overlay.set_child(cover)
            badge = self._badge("en ejecución", "badge-running")
            badge.set_halign(Gtk.Align.END)
            badge.set_valign(Gtk.Align.START)
            badge.set_margin_top(8)
            badge.set_margin_end(8)
            overlay.add_overlay(badge)
            box.append(overlay)
        else:
            box.append(cover)
        title = Gtk.Label(label=game.name, xalign=0)
        title.add_css_class("tile-title")
        title.set_ellipsize(3)
        title.set_max_width_chars(20)
        box.append(title)
        runner = self._runner_for_game(game)
        sub_text = runner.name if runner is not None else "Sin runner instalado"
        if game.console:
            sub_text += f" · {game.console}"
        subtitle = Gtk.Label(label=sub_text, xalign=0)
        subtitle.add_css_class("muted")
        subtitle.add_css_class("tiny")
        subtitle.set_ellipsize(3)
        subtitle.set_max_width_chars(24)
        box.append(subtitle)
        button.set_child(box)
        return button

    def _add_tile(self) -> Gtk.Widget:
        button = Gtk.Button()
        button.add_css_class("tile")
        button.set_valign(Gtk.Align.START)
        button.set_halign(Gtk.Align.START)
        button.set_vexpand(False)
        button.set_hexpand(False)
        button.connect("clicked", lambda *_: self._add_game_dialog())
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=7)
        box.set_size_request(158, -1)
        placeholder = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
        placeholder.set_size_request(158, 220)
        placeholder.set_valign(Gtk.Align.CENTER)
        placeholder.set_halign(Gtk.Align.CENTER)
        placeholder.add_css_class("add-tile-box")
        plus = Gtk.Image(icon_name="list-add-symbolic", pixel_size=28)
        plus.set_valign(Gtk.Align.END)
        plus.set_vexpand(True)
        plus.add_css_class("muted")
        placeholder.append(plus)
        label = Gtk.Label(label="Añadir juego")
        label.set_valign(Gtk.Align.START)
        label.set_vexpand(True)
        label.add_css_class("muted")
        placeholder.append(label)
        box.append(placeholder)
        title = Gtk.Label(label="Nuevo juego", xalign=0)
        title.add_css_class("tile-title")
        title.add_css_class("muted")
        box.append(title)
        sub = Gtk.Label(label="Carpeta o .exe", xalign=0)
        sub.add_css_class("muted")
        sub.add_css_class("tiny")
        box.append(sub)
        button.set_child(box)
        return button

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
        button.set_tooltip_text("Acciones del juego")
        _set_accessible_label(button, "Acciones del juego")
        return button

    def _avatar(self, name: str, size: int = 44) -> Gtk.Widget:
        box = Gtk.Box()
        box.set_size_request(size, size)
        box.set_halign(Gtk.Align.CENTER)
        box.set_valign(Gtk.Align.CENTER)
        box.add_css_class("runner-avatar")
        box.set_overflow(Gtk.Overflow.HIDDEN)
        letter = next((ch for ch in name if ch.isalnum()), "?")
        label = Gtk.Label(label=letter.upper())
        label.set_hexpand(True)
        label.set_vexpand(True)
        box.append(label)
        return box

    def _runner_avatar(self, runner: Runner, size: int = 46) -> Gtk.Widget:
        path = covers.runner_avatar_path(runner.id)
        if not path.is_file():
            return self._avatar(runner.name, size)
        try:
            pixbuf = GdkPixbuf.Pixbuf.new_from_file(str(path))
            width, height = pixbuf.get_width(), pixbuf.get_height()
            side = min(width, height)
            if width != height:
                pixbuf = pixbuf.new_subpixbuf(
                    (width - side) // 2, (height - side) // 2, side, side)
            if side != size:
                pixbuf = pixbuf.scale_simple(size, size, GdkPixbuf.InterpType.BILINEAR)
            box = Gtk.Box()
            box.set_size_request(size, size)
            box.set_halign(Gtk.Align.CENTER)
            box.set_valign(Gtk.Align.CENTER)
            box.add_css_class("runner-avatar")
            box.set_overflow(Gtk.Overflow.HIDDEN)
            picture = Gtk.Picture.new_for_pixbuf(pixbuf)
            picture.set_halign(Gtk.Align.CENTER)
            picture.set_valign(Gtk.Align.CENTER)
            box.append(picture)
            return box
        except Exception:  # noqa: BLE001 - fall back to the letter avatar
            return self._avatar(runner.name, size)

    def _spec_tile(self, icon: str, title: str, value: str) -> Gtk.Widget:
        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=3)
        box.add_css_class("subcard")
        box.set_hexpand(True)
        head = Gtk.Box(spacing=8)
        image = Gtk.Image(icon_name=icon)
        image.add_css_class("muted")
        head.append(image)
        label = Gtk.Label(label=title, xalign=0)
        label.add_css_class("muted")
        label.add_css_class("tiny")
        head.append(label)
        box.append(head)
        value_label = Gtk.Label(label=value, xalign=0, wrap=True)
        value_label.add_css_class("tile-title")
        box.append(value_label)
        return box

    def _empty_card(self, title: str, subtitle: str) -> Gtk.Widget:
        card = self._card()
        heading = Gtk.Label(label=title, xalign=0)
        heading.add_css_class("card-title")
        card.append(heading)
        text = Gtk.Label(label=subtitle, xalign=0, wrap=True)
        text.add_css_class("muted")
        card.append(text)
        return card

    def _page_home(self) -> Gtk.Widget:
        scroll, page = self._page_container()
        hardware = self.hardware

        intro = self._card(spacing=16)
        head = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4)
        chip = self._chip("Tu equipo", "chip-accent")
        chip.set_halign(Gtk.Align.START)
        head.append(chip)
        welcome = Gtk.Label(label="Todo listo para jugar", xalign=0)
        welcome.add_css_class("page-title")
        head.append(welcome)
        summary = Gtk.Label(
            label=f"{hardware.distro} · kernel {hardware.kernel} · {hardware.session}",
            xalign=0, wrap=True)
        summary.add_css_class("muted")
        head.append(summary)
        intro.append(head)

        grid = Gtk.Grid(column_homogeneous=True, column_spacing=12, row_spacing=12)
        gpu = hardware.gpu_name or "GPU desconocida"
        if hardware.vram_gb:
            gpu += f" · {hardware.vram_gb} GB"
        if hardware.driver:
            gpu += f" · driver {hardware.driver}"
        grid.attach(self._spec_tile("video-display-symbolic", "GPU", gpu), 0, 0, 1, 1)
        cpu = hardware.cpu + " · AVX2 " + ("sí" if hardware.avx2 else "no")
        grid.attach(self._spec_tile("applications-system-symbolic", "CPU", cpu), 1, 0, 1, 1)
        grid.attach(self._spec_tile(
            "computer-symbolic", "Sistema operativo",
            f"{hardware.distro} · kernel {hardware.kernel}"), 0, 1, 1, 1)
        protons = ", ".join(hardware.protons) or "ninguno detectado"
        grid.attach(self._spec_tile("application-x-executable-symbolic", "Proton", protons),
                    1, 1, 1, 1)
        intro.append(grid)
        page.append(intro)

        page.append(self._section_header(
            "Recomendados para este equipo",
            "Ordenado por tus componentes; la puntuación explica el porqué."))
        candidates = rank(list(self.runners.values()), hardware, set(self.installed))[:3]
        if not candidates:
            page.append(self._empty_card("Catálogo vacío",
                                         "No hay runners cargados en el catálogo."))
        else:
            flow = Gtk.FlowBox()
            flow.set_selection_mode(Gtk.SelectionMode.NONE)
            flow.set_homogeneous(False)
            flow.set_valign(Gtk.Align.START)
            flow.set_max_children_per_line(3)
            flow.set_min_children_per_line(1)
            flow.set_column_spacing(16)
            flow.set_row_spacing(16)
            for index, candidate in enumerate(candidates, 1):
                runner = candidate.runner
                card = self._card(spacing=10)
                card.set_size_request(300, -1)
                card.set_valign(Gtk.Align.START)
                top = Gtk.Box(spacing=12, valign=Gtk.Align.CENTER)
                top.append(self._runner_avatar(runner, 42))
                names = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1, hexpand=True)
                name_label = Gtk.Label(label=f"{index}. {runner.name}", xalign=0)
                name_label.add_css_class("card-title")
                name_label.set_ellipsize(3)
                name_label.set_max_width_chars(24)
                names.append(name_label)
                sub = Gtk.Label(label=runner.summary, xalign=0)
                sub.add_css_class("muted")
                sub.add_css_class("tiny")
                sub.set_ellipsize(3)
                sub.set_max_width_chars(30)
                sub.set_tooltip_text(runner.summary)
                names.append(sub)
                top.append(names)
                card.append(top)

                chips = Gtk.Box(spacing=6)
                chips.append(self._chip(f"puntuación {candidate.score}", "chip-accent"))
                label, css = BADGES.get(runner.support, (runner.support, "badge-install-only"))
                chips.append(self._badge(label, css))
                if index == 1:
                    chips.append(self._badge("recomendado", "badge-recommended"))
                card.append(chips)

                reasons = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=3)
                for reason in candidate.reasons[:3]:
                    line = Gtk.Label(label=f"· {reason}", xalign=0, wrap=True)
                    line.set_max_width_chars(30)
                    line.set_hexpand(True)
                    line.add_css_class("muted")
                    line.add_css_class("tiny")
                    reasons.append(line)
                card.append(reasons)

                actions = Gtk.Box(spacing=8)
                actions.set_margin_top(4)
                active = self._runs_for_runner(runner.id)
                if active:
                    actions.append(self._button("Detener", "media-playback-stop-symbolic",
                                                False, lambda r=runner: self._stop_runner(r)))
                elif runner.id in self.installed:
                    actions.append(self._button("Jugar", "media-playback-start-symbolic",
                                                True, lambda r=runner: self._play(r)))
                else:
                    actions.append(self._button("Instalar", "folder-download-symbolic",
                                                True, lambda r=runner: self._install(r)))
                actions.append(self._button("Detalles", "dialog-information-symbolic",
                                            False, lambda r=runner: self._details(r)))
                card.append(actions)
                flow.append(card)
            page.append(flow)

        page.append(self._section_header(
            "Instalados", f"{len(self.installed)} runner(s) en tu equipo"))
        if not self.installed:
            page.append(self._empty_card(
                "Ningún runner instalado todavía",
                "Elige uno de las recomendaciones o abre la pestaña Runners."))
        else:
            for runner_id, info in sorted(self.installed.items()):
                runner = self.runners.get(runner_id)
                name = runner.name if runner else runner_id
                card = self._card()
                card.set_spacing(0)
                row = Gtk.Box(spacing=14, valign=Gtk.Align.CENTER)
                row.append(self._runner_avatar(runner, 42) if runner is not None
                           else self._avatar(name, 42))
                texts = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=2, hexpand=True)
                title_row = Gtk.Box(spacing=8)
                title = Gtk.Label(label=name, xalign=0)
                title.add_css_class("card-title")
                title_row.append(title)
                title_row.append(self._chip(info.version))
                if self._runs_for_runner(runner_id):
                    title_row.append(self._badge("en ejecución", "badge-running"))
                texts.append(title_row)
                sub = Gtk.Label(label=str(info.path), xalign=0)
                sub.add_css_class("muted")
                sub.add_css_class("tiny")
                sub.set_ellipsize(2)
                sub.set_tooltip_text(str(info.path))
                texts.append(sub)
                row.append(texts)
                if self._runs_for_runner(runner_id):
                    row.append(self._button("Detener", "media-playback-stop-symbolic", False,
                                            lambda r=runner_id: self._stop_runner_id(r)))
                elif runner is not None:
                    row.append(self._button("Jugar", "media-playback-start-symbolic", True,
                                            lambda r=runner: self._play(r)))
                row.append(self._button("Abrir carpeta", "folder-open-symbolic", False,
                                        lambda p=info.path: self._open_path(p)))
                card.append(row)
                page.append(card)
        return scroll

    def _action_tile(self, icon: str, title: str, subtitle: str, button_label: str,
                     callback, suggested: bool = False) -> Gtk.Widget:
        card = self._card(spacing=10)
        card.set_hexpand(True)
        top = Gtk.Box(spacing=10)
        image = Gtk.Image(icon_name=icon)
        image.add_css_class("muted")
        top.append(image)
        heading = Gtk.Label(label=title, xalign=0, wrap=True)
        heading.add_css_class("card-title")
        top.append(heading)
        card.append(top)
        text = Gtk.Label(label=subtitle, xalign=0, wrap=True)
        text.add_css_class("muted")
        text.add_css_class("tiny")
        text.set_hexpand(True)
        text.set_vexpand(True)
        card.append(text)
        button = self._button(button_label, "view-refresh-symbolic", suggested, callback)
        button.set_halign(Gtk.Align.START)
        card.append(button)
        return card

    def _page_runners(self) -> Gtk.Widget:
        scroll, page = self._page_container()

        maint = self._card(spacing=12)
        maint.append(self._section_header(
            "Actualizaciones y catálogo",
            "Los runners se instalan siempre con un SHA-256 fijado. Actualizar el catálogo "
            "o seguir una release upstream cambia esa fijación y te muestra la versión antes de instalar."))
        tiles = Gtk.Box(spacing=14, homogeneous=True)
        tiles.append(self._action_tile(
            "network-transmit-receive-symbolic",
            "Actualizar catálogo desde el repositorio",
            settings.catalog_url(), "Actualizar", self._update_catalog))
        tiles.append(self._action_tile(
            "software-update-available-symbolic",
            "Buscar versiones nuevas de los forks",
            "Consulta las releases estables de GitHub; si hay una más nueva, descarga el "
            "asset, calcula su SHA-256 y lo fija.", "Buscar", self._check_upstream))
        maint.append(tiles)
        page.append(maint)

        if self._startup_error:
            card = self._card()
            heading = Gtk.Label(label="No se pudo cargar el catálogo", xalign=0)
            heading.add_css_class("card-title")
            card.append(heading)
            body = Gtk.Label(label=self._startup_error, xalign=0, wrap=True)
            body.add_css_class("muted")
            card.append(body)
            page.append(card)

        recommended = self._recommended_ids()
        order = {"supported": 0, "experimental": 1, "install-only": 2}
        runners = sorted(self.runners.values(),
                         key=lambda r: (order.get(r.support, 3), r.name.lower()))
        page.append(self._section_header(
            "Catálogo", f"{len(runners)} runner(s) · cada descarga está fijada por SHA-256"))
        if not runners:
            page.append(self._empty_card("Sin runners en el catálogo",
                                         "Añade un catálogo o actualiza el remoto."))
        for runner in runners:
            page.append(self._runner_card(runner, recommended))
        return scroll

    def _runner_card(self, runner: Runner, recommended: list[str]) -> Gtk.Widget:
        card = self._card(spacing=0)
        row = Gtk.Box(spacing=16, valign=Gtk.Align.CENTER)
        row.append(self._runner_avatar(runner, 50))
        texts = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=4, hexpand=True)

        title_row = Gtk.Box(spacing=8)
        title = Gtk.Label(label=runner.name, xalign=0)
        title.add_css_class("card-title")
        title_row.append(title)
        if recommended and recommended[0] == runner.id:
            title_row.append(self._badge("recomendado", "badge-recommended"))
        label, css = BADGES.get(runner.support, (runner.support, "badge-install-only"))
        title_row.append(self._badge(label, css))
        active = self._runs_for_runner(runner.id)
        if active:
            title_row.append(self._badge("en ejecución", "badge-running"))
        info = self.installed.get(runner.id)
        if info is not None:
            title_row.append(self._chip(info.version, "chip-success"))
            wanted = runner.release.tag or "latest"
            if info.version != wanted:
                title_row.append(self._badge("actualización", "badge-update"))
        new_release = self.upstream_available.get(runner.id)
        if new_release is not None:
            title_row.append(self._badge(f"upstream {new_release.tag}", "badge-update"))
        if info is not None and runner.setup_arg:
            prepared = settings.prepared(runner.id)
            if prepared is None or prepared["version"] != info.version:
                warn_icon = Gtk.Image(icon_name="dialog-warning-symbolic")
                warn_icon.set_valign(Gtk.Align.CENTER)
                warn_icon.set_tooltip_text("Falta la preparación inicial (--setup)")
                title_row.append(warn_icon)
        texts.append(title_row)

        summary_label = Gtk.Label(label=runner.summary, xalign=0)
        summary_label.set_wrap(True)
        summary_label.set_lines(2)
        summary_label.set_ellipsize(3)
        summary_label.add_css_class("muted")
        summary_label.add_css_class("tiny")
        texts.append(summary_label)

        meta_row = Gtk.Box(spacing=8)
        meta_row.append(self._chip(f"pin {runner.release.tag or 'latest'}"))
        if runner.vendors:
            meta_row.append(self._chip("GPU " + "/".join(runner.vendors)))
        if runner.vram_min_gb:
            meta_row.append(self._chip(f"≥ {runner.vram_min_gb} GB VRAM"))
        sha = runner.release.sha256[:12] + "…"
        sha_label = Gtk.Label(label=sha)
        sha_label.add_css_class("muted")
        sha_label.add_css_class("tiny")
        sha_label.add_css_class("sha")
        meta_row.append(sha_label)
        texts.append(meta_row)
        row.append(texts)

        actions = Gtk.Box(spacing=8, valign=Gtk.Align.CENTER)
        if active:
            actions.append(self._button("Detener", "media-playback-stop-symbolic", False,
                                        lambda r=runner: self._stop_runner(r)))
        elif info is not None:
            actions.append(self._button("Jugar", "media-playback-start-symbolic", True,
                                        lambda r=runner: self._play(r)))
        else:
            actions.append(self._button("Instalar", "folder-download-symbolic", True,
                                        lambda r=runner: self._install(r)))
        actions.append(self._runner_menu(runner, info is not None))
        row.append(actions)
        card.append(row)
        return card

    def _info_line(self, title: str, subtitle: str, suffix: Gtk.Widget | None = None,
                   subtitle_mono: bool = False) -> Gtk.Widget:
        row = Gtk.Box(spacing=12, valign=Gtk.Align.CENTER)
        texts = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=1, hexpand=True)
        heading = Gtk.Label(label=title, xalign=0)
        heading.add_css_class("tile-title")
        texts.append(heading)
        sub = Gtk.Label(label=subtitle, xalign=0, wrap=True)
        sub.set_selectable(True)
        sub.add_css_class("muted")
        sub.add_css_class("tiny")
        if subtitle_mono:
            sub.add_css_class("sha")
        texts.append(sub)
        row.append(texts)
        if suffix is not None:
            row.append(suffix)
        return row

    def _page_system(self) -> Gtk.Widget:
        scroll, page = self._page_container()

        checks_card = self._card(spacing=10)
        checks_card.append(self._section_header(
            "Comprobaciones", "Dependencias, integridad de lo instalado y espacio libre."))
        if self._checks_error:
            checks_card.append(Gtk.Label(
                label=f"No se pudieron calcular las comprobaciones: {self._checks_error}",
                xalign=0, wrap=True))
        elif not self._checks_ready:
            checks_card.append(Gtk.Label(
                label="Comprobando dependencias e integridad…", xalign=0, wrap=True))
        else:
            for check in self._checks:
                row = Gtk.Box(spacing=10)
                icon = Gtk.Image(icon_name="emblem-ok-symbolic" if check.ok
                                 else "dialog-warning-symbolic")
                icon.add_css_class("check-ok" if check.ok else "check-warn")
                icon.set_valign(Gtk.Align.START)
                row.append(icon)
                label = Gtk.Label(label=check.label, xalign=0, wrap=True)
                label.set_hexpand(True)
                label.add_css_class("tiny")
                row.append(label)
                checks_card.append(row)
        page.append(checks_card)

        appearance_card = self._card(spacing=12)
        appearance_card.append(self._section_header(
            "Apariencia", "Se aplica al instante y se recuerda para la próxima vez."))
        theme_labels = [label for _value, label in THEME_CHOICES]
        theme_values = [value for value, _label in THEME_CHOICES]
        theme_row = Adw.ComboRow(title="Tema", model=Gtk.StringList.new(theme_labels))
        current_theme = settings.theme()
        theme_row.set_selected(
            theme_values.index(current_theme) if current_theme in theme_values else 0)

        def on_theme_changed(row, _pspec) -> None:
            index = row.get_selected()
            if index == Gtk.INVALID_LIST_POSITION:
                return
            value = theme_values[index]
            if value == settings.theme():
                return
            try:
                settings.set_theme(value)
            except (PaddockError, OSError) as exc:
                self._error(exc)
                return
            apply_theme(value)
            self._toast(f"Tema: {theme_labels[index]}")

        theme_row.connect("notify::selected", on_theme_changed)
        theme_list = self._boxed_list()
        theme_list.append(theme_row)
        appearance_card.append(theme_list)
        page.append(appearance_card)

        diag_card = self._card(spacing=10)
        diag_card.append(self._section_header(
            "Diagnóstico",
            "Recoge hardware, catálogo, juegos, ejecuciones y las últimas líneas de registro "
            "en un archivo de texto. Oculta tu carpeta personal y no incluye valores de entorno."))
        diag_card.append(self._info_line(
            "Informe de diagnóstico", "Útil para pedir ayuda o abrir un issue",
            self._button("Generar", "document-save-symbolic", False, self._generate_report)))
        page.append(diag_card)

        paths_card = self._card(spacing=12)
        paths_card.append(self._section_header("Rutas"))
        for label, path in (
            ("Runners", data_root() / "runners"),
            ("Biblioteca", config_root() / "games.json"),
            ("Portadas", config_root() / "covers"),
            ("Copias", backups_dir()),
            ("Descargas", cache_root() / "downloads"),
            ("Configuración", config_root()),
        ):
            buttons = Gtk.Box(spacing=6)
            buttons.append(self._button("Copiar", "edit-copy-symbolic", False,
                                        lambda p=path: self._copy(str(p))))
            buttons.append(self._button("Abrir", "folder-open-symbolic", False,
                                        lambda p=path: self._open_path(p.parent if p.is_file() else p)))
            paths_card.append(self._info_line(label, str(path), buttons, subtitle_mono=True))
        page.append(paths_card)

        catalog_card = self._card(spacing=12)
        catalog_card.append(self._section_header("Catálogo"))
        remote = upstream.remote_catalog_path()
        pins = upstream.pins_path()
        url_row = self._info_line("URL remota", settings.catalog_url(), subtitle_mono=True)
        url_row.append(self._button("Cambiar…", "document-edit-symbolic", False,
                                    self._edit_catalog_url))
        catalog_card.append(url_row)
        remote_suffix = None
        if remote.is_file():
            remote_suffix = self._button("Quitar", "user-trash-symbolic", False,
                                         self._remove_remote_catalog)
        catalog_card.append(self._info_line(
            "Catálogo remoto",
            str(remote) if remote.is_file() else "no descargado (se usa el incluido)",
            remote_suffix, subtitle_mono=True))
        catalog_card.append(self._info_line(
            "Fijaciones propias",
            str(pins) if pins.is_file() else "ninguna", subtitle_mono=True))
        page.append(catalog_card)

        protons_card = self._card(spacing=10)
        protons_card.append(self._section_header(
            "Protones detectados", "Usados por los runners a través de umu-run"))
        if self.hardware.protons:
            chips = Gtk.Box(spacing=8)
            for name in self.hardware.protons:
                chips.append(self._chip(name, "chip-accent"))
            protons_card.append(chips)
        else:
            protons_card.append(Gtk.Label(
                label="Ninguno. Instala Proton Experimental desde Steam o GE-Proton.",
                xalign=0, wrap=True))
        page.append(protons_card)

        about = self._card(spacing=10)
        about.append(self._section_header(
            f"Paddock {__version__}",
            "Hub de runners para Linux · GPL-3.0-or-later. No incluye archivos de juego, "
            "claves ni SDK propietarios."))
        repo_button = self._button("Repositorio", "web-browser-symbolic", False,
                                   lambda: self._open_url(REPO))
        repo_button.set_halign(Gtk.Align.START)
        about.append(repo_button)
        page.append(about)
        return scroll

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
        button.add_css_class("pill-button")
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
        button.set_tooltip_text("Acciones del runner")
        _set_accessible_label(button, "Acciones del runner")
        return button

    # --------------------------------------------------------------- games UI

    def _boxed_list(self) -> Gtk.ListBox:
        box = Gtk.ListBox()
        box.add_css_class("boxed-list")
        box.set_selection_mode(Gtk.SelectionMode.NONE)
        return box

    def _game_details(self, game_id_or_game) -> None:
        game_id = game_id_or_game.id if isinstance(game_id_or_game, games.Game) \
            else str(game_id_or_game)
        try:
            game = games.get_game(game_id)
        except (PaddockError, OSError) as exc:
            self._error(exc)
            return

        window = Adw.Window(transient_for=self, modal=True, title=game.name,
                            default_width=920, default_height=840)
        toolbar = Adw.ToolbarView()
        toolbar.add_top_bar(Adw.HeaderBar())

        scrolled = Gtk.ScrolledWindow()
        scrolled.set_vexpand(True)
        scrolled.set_policy(Gtk.PolicyType.NEVER, Gtk.PolicyType.AUTOMATIC)
        content = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        scrolled.set_child(content)

        active = self._runs_for_game(game.id)
        runner = self._runner_for_game(game)

        # ---- big hero banner derived from the cover colours
        banner = Gtk.Box()
        banner.add_css_class("detail-hero")
        banner.add_css_class(self._gradient_class(self._game_cover(game), game.name))
        banner_inner = Gtk.Box(spacing=24)
        banner_inner.set_margin_top(28)
        banner_inner.set_margin_bottom(28)
        banner_inner.set_margin_start(30)
        banner_inner.set_margin_end(30)
        banner_inner.append(self._cover(self._game_cover(game), 140, 210, seed=game.name))
        info = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=7, hexpand=True)
        chips = Gtk.Box(spacing=8)
        if active:
            chips.append(self._badge("en ejecución", "badge-running"))
        if runner is not None:
            chips.append(self._chip(runner.id, "hero-chip"))
        info.append(chips)
        title = Gtk.Label(label=game.name, xalign=0, wrap=True)
        title.add_css_class("hero-title")
        info.append(title)
        subtitle = Gtk.Label(label=self._game_runner_summary(game), xalign=0, wrap=True)
        subtitle.add_css_class("hero-sub")
        info.append(subtitle)
        exe_label = Gtk.Label(label=str(game.exe or game.path), xalign=0, wrap=True)
        exe_label.set_selectable(True)
        exe_label.add_css_class("muted")
        exe_label.add_css_class("tiny")
        info.append(exe_label)
        stats = runtime.play_stats(game_id=game.id)
        meta_parts = []
        if game.last_played:
            meta_parts.append(f"Última vez {_fmt_time(game.last_played)} · {game.runs} vez/veces")
        if stats["sessions"]:
            meta_parts.append(f"{_format_duration(stats['seconds'])} en {stats['sessions']} sesión(es)")
        if meta_parts:
            played = Gtk.Label(label=" · ".join(meta_parts), xalign=0, wrap=True)
            played.add_css_class("muted")
            played.add_css_class("tiny")
            info.append(played)
        hero_actions = Gtk.Box(spacing=10)
        hero_actions.set_margin_top(8)
        if active:
            hero_actions.append(self._hero_button(
                "Detener", "media-playback-stop-symbolic",
                lambda: self._stop_game(game), ghost=False))
        else:
            hero_actions.append(self._hero_button(
                "Jugar", "media-playback-start-symbolic",
                lambda: self._play_game(game)))
        hero_actions.append(self._hero_button(
            "Buscar portada", "image-x-generic-symbolic",
            lambda: self._fetch_cover(game), ghost=True))
        hero_actions.append(self._hero_button(
            "Elegir portada…", "folder-open-symbolic",
            lambda: self._choose_cover(game), ghost=True))
        info.append(hero_actions)
        banner_inner.append(info)
        banner.append(banner_inner)
        content.append(banner)

        body = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=18)
        body.set_margin_top(22)
        body.set_margin_bottom(28)
        body.set_margin_start(28)
        body.set_margin_end(28)

        # ---- configuration
        body.append(self._section_header(
            "Configuración del juego",
            "Se guarda por juego. El runner recibe el ejecutable y la consola junto con "
            "los argumentos extra."))
        config_list = self._boxed_list()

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
                return
            runner_id = installed_runners[index - 1].id if index >= 1 else None
            if runner_id == game.runner:
                return
            try:
                updated = games.update_game(game.id, runner=runner_id)
                if updated.console and runner_id:
                    target = self.runners.get(runner_id)
                    if target and target.consoles and updated.console not in target.consoles:
                        games.update_game(game.id, console=None)
            except (PaddockError, OSError) as exc:
                self._error(exc)
            self.refresh()
            window.close()
            self._game_details(game.id)

        runner_row.connect("notify::selected", on_runner_changed)
        config_list.append(runner_row)

        effective = runner
        if effective is not None and effective.consoles:
            choices = ["Automático (decisión del runner)"] + list(effective.consoles)
            console_row = Adw.ComboRow(title="Consola", model=Gtk.StringList.new(choices))
            console_index = choices.index(game.console) if game.console in choices else 0
            console_row.set_selected(console_index)
            console_row.set_subtitle(f"{effective.name} acepta --console series-s / series-x")

            def on_console_changed(row, _pspec) -> None:
                index = row.get_selected()
                if index == Gtk.INVALID_LIST_POSITION:
                    return
                console = None if index == 0 else choices[index]
                if console == game.console:
                    return
                try:
                    games.update_game(game.id, console=console)
                except (PaddockError, OSError) as exc:
                    self._error(exc)
                self.refresh()
                window.close()
                self._game_details(game.id)

            console_row.connect("notify::selected", on_console_changed)
            config_list.append(console_row)
        else:
            none_row = Adw.ActionRow(
                title="Consola",
                subtitle="El runner abre su propio launcher y elige el perfil de consola allí."
                if effective is not None and not effective.consoles else
                "Sin runner instalado todavía.")
            config_list.append(none_row)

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
            except (PaddockError, OSError) as exc:
                self._error(exc)
                return
            self._toast("Argumentos guardados")
            self.refresh()
            window.close()
            self._game_details(game.id)

        args_row.connect("apply", on_args_apply)
        config_list.append(args_row)

        env_summary = ", ".join(f"{k}={v}" for k, v in sorted(game.env.items())) or "ninguna"
        env_row = Adw.ActionRow(title="Variables de entorno del juego", subtitle=env_summary)
        env_row.set_subtitle_lines(2)
        env_row.add_suffix(self._button(
            "Editar…", "emblem-system-symbolic", False,
            lambda: (window.close(), self._edit_game_env(game))))
        config_list.append(env_row)

        backup_switch = Adw.SwitchRow(
            title="Copia de seguridad antes de jugar",
            subtitle="Guarda las carpetas de datos del runner antes de cada lanzamiento")
        backup_switch.set_active(game.backup)
        backup_switch.connect("notify::active", lambda row, _pspec: self._toggle_backup(game, row))
        config_list.append(backup_switch)

        gamescope_switch = Adw.SwitchRow(
            title="Ejecutar con Gamescope",
            subtitle=("Envuelve el lanzamiento en gamescope (útil para HDR, VRR o juegos a pantalla completa)."
                      if shutil.which("gamescope") else
                      "gamescope no está instalado (sudo pacman -S gamescope)"))
        gamescope_switch.set_active(game.gamescope)
        gamescope_switch.set_sensitive(shutil.which("gamescope") is not None)
        gamescope_switch.connect(
            "notify::active",
            lambda row, _pspec: self._toggle_game_flag(game, row, "gamescope"))
        config_list.append(gamescope_switch)

        mangohud_switch = Adw.SwitchRow(
            title="Mostrar MangoHud (FPS y frametime)",
            subtitle=("Activa el overlay de MangoHud con MANGOHUD=1 al lanzar este juego."
                      if shutil.which("mangohud") else
                      "mangohud no está instalado (sudo pacman -S mangohud)"))
        mangohud_switch.set_active(game.mangohud)
        mangohud_switch.set_sensitive(shutil.which("mangohud") is not None)
        mangohud_switch.connect(
            "notify::active",
            lambda row, _pspec: self._toggle_game_flag(game, row, "mangohud"))
        config_list.append(mangohud_switch)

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
            config_list.append(prep_row)

        name_row = Adw.EntryRow(title="Nombre del juego")
        name_row.set_text(game.name)
        name_row.set_show_apply_button(True)

        def on_name_apply(row) -> None:
            try:
                games.update_game(game.id, name=row.get_text())
            except (PaddockError, OSError) as exc:
                self._error(exc)
                return
            self._toast("Nombre actualizado")
            self.refresh()
            window.close()
            self._game_details(game.id)

        name_row.connect("apply", on_name_apply)
        config_list.append(name_row)
        body.append(config_list)

        # ---- files and shortcuts
        body.append(self._section_header("Archivos y accesos"))
        files_list = self._boxed_list()
        folder_row = Adw.ActionRow(title="Carpeta del juego", subtitle=str(game.path))
        folder_row.set_subtitle_selectable(True)
        folder_row.add_suffix(self._button("Abrir", "folder-open-symbolic", False,
                                           lambda: self._open_path(game.path)))
        files_list.append(folder_row)
        exe_row = Adw.ActionRow(title="Ejecutable", subtitle=str(game.exe or "-"))
        exe_row.set_subtitle_selectable(True)
        exe_row.add_suffix(self._button("Cambiar…", "document-open-symbolic", False,
                                        lambda: self._choose_game_exe(game)))
        files_list.append(exe_row)
        cover_row = Adw.ActionRow(
            title="Portada",
            subtitle=str(covers.cover_path(game)) if covers.cover_path(game)
            else "sin portada (se genera una portada con tu inicial)")
        cover_row.set_subtitle_selectable(True)
        cover_row.add_suffix(self._button("Quitar", "user-trash-symbolic", False,
                                          lambda: self._clear_cover(game)))
        files_list.append(cover_row)

        shortcut_installed = desktop.game_shortcut_installed(game.id)
        shortcut_row = Adw.ActionRow(
            title="Acceso directo en el menú de aplicaciones",
            subtitle=str(desktop.game_entry_path(game.id)))
        shortcut_row.set_subtitle_selectable(True)
        shortcut_row.add_suffix(self._button(
            "Quitar" if shortcut_installed else "Crear",
            "user-trash-symbolic" if shortcut_installed else "list-add-symbolic",
            False, lambda: self._toggle_game_shortcut(game, window)))
        files_list.append(shortcut_row)

        steam_available = bool(steam.userdata_dirs())
        steam_installed = steam.has_shortcut(game.id) if steam_available else False
        steam_row = Adw.ActionRow(
            title="Acceso directo en Steam",
            subtitle=("Juego no-Steam que lanza «paddock games play " + game.id
                      + "»; cierra Steam antes de cambiarlo." if steam_available else
                      "Steam no detectado (se busca en ~/.local/share/Steam y ~/.steam/steam)"))
        steam_row.set_subtitle_lines(2)
        if steam_available:
            steam_row.add_suffix(self._button(
                "Quitar" if steam_installed else "Crear",
                "user-trash-symbolic" if steam_installed else "list-add-symbolic",
                False, lambda: self._toggle_steam_shortcut(game, window)))
        files_list.append(steam_row)
        if runner is not None:
            log_row = Adw.ActionRow(
                title="Registro del runner",
                subtitle=str(launch_log_path(runner.id)))
            log_row.set_subtitle_selectable(True)
            log_row.add_suffix(self._button(
                "Ver", "utilities-terminal-symbolic", False,
                lambda: self._view_log(runner)))
            files_list.append(log_row)
        body.append(files_list)

        if runner is not None and not runner.game_arg:
            note = self._card(spacing=6)
            heading = Gtk.Label(label=f"{runner.name} abre su propio launcher", xalign=0)
            heading.add_css_class("card-title")
            note.append(heading)
            text = Gtk.Label(
                label="Ese runner elige el juego desde su ventana; Paddock lo arranca "
                      "y recuerda esta partida como el juego asociado.", xalign=0, wrap=True)
            text.add_css_class("muted")
            note.append(text)
            body.append(note)

        if self._startup_error:
            note = self._card(spacing=6)
            heading = Gtk.Label(label="No se pudo cargar el catálogo", xalign=0)
            heading.add_css_class("card-title")
            note.append(heading)
            text = Gtk.Label(label=self._startup_error, xalign=0, wrap=True)
            text.add_css_class("muted")
            note.append(text)
            body.append(note)

        content.append(body)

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
        except (PaddockError, OSError) as exc:
            self._error(exc)
            return
        self._toast("Copia previa activada" if row.get_active() else "Copia previa desactivada")
        self.refresh()

    def _toggle_game_flag(self, game: games.Game, row: Adw.SwitchRow,
                          field: str) -> None:
        try:
            games.update_game(game.id, **{field: row.get_active()})
        except (PaddockError, OSError) as exc:
            self._error(exc)
            return
        label = {"gamescope": "Gamescope", "mangohud": "MangoHud"}.get(field, field)
        self._toast(f"{label}: {'activado' if row.get_active() else 'desactivado'}")
        self.refresh()

    def _toggle_game_shortcut(self, game: games.Game, window) -> None:
        try:
            if desktop.game_shortcut_installed(game.id):
                desktop.remove_game_shortcut(game.id)
                self._toast("Acceso directo eliminado")
            else:
                path = desktop.install_game_shortcut(games.get_game(game.id))
                self._toast(f"Acceso directo creado: {path.name}")
        except (PaddockError, OSError) as exc:
            self._error(exc)
            return
        self.refresh()
        window.close()
        self._game_details(game.id)

    def _toggle_steam_shortcut(self, game: games.Game, window) -> None:
        fresh = games.get_game(game.id)
        try:
            if steam.has_shortcut(fresh.id):
                _path, removed = steam.remove_game(fresh)
                self._toast("Eliminado de Steam" if removed else "No estaba en Steam")
            else:
                _path, result, _appid = steam.add_game(fresh)
                self._toast(f"Steam: atajo {result} · reinicia Steam si estaba abierto")
        except (PaddockError, OSError) as exc:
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
            except (PaddockError, OSError) as exc:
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
            except (PaddockError, OSError):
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
        except (GLib.Error, OSError):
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
                        except (PaddockError, OSError):
                            continue
                        report(f"buscando portada de {game.name}…")
                        try:
                            covers.fetch_cover(game)
                        except (PaddockError, OSError):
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
            try:
                removed = games.remove_game(game.id)
            except (PaddockError, OSError) as exc:
                self._error(exc)
                return
            if removed:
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
            except (GLib.Error, OSError):
                return
            path = file.get_path() if file is not None else None
            if not path:
                return
            try:
                covers.set_cover_from_file(games.get_game(game.id), path)
            except (PaddockError, OSError) as exc:
                self._error(exc)
                return
            self._toast("Portada actualizada")
            self.refresh()
            if getattr(self, "_details_window", None) is not None:
                self._details_window.close()
                self._game_details(game.id)

        dialog.open(self, None, on_open)

    def _clear_cover(self, game: games.Game) -> None:
        try:
            current = games.get_game(game.id)
            if current.cover:
                (games.covers_dir() / current.cover).unlink(missing_ok=True)
            games.update_game(game.id, cover=None)
        except (PaddockError, OSError) as exc:
            self._error(exc)
            return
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
            except (GLib.Error, OSError):
                return
            path = file.get_path() if file is not None else None
            if not path:
                return
            try:
                games.update_game(game.id, exe=path)
            except (PaddockError, OSError) as exc:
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
            try:
                settings.set_runner_options(runner.id, args=[], env={}, tool="")
            except (PaddockError, OSError) as exc:
                self._error(exc)
                return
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
            except (PaddockError, OSError) as exc:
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
        row.add_prefix(self._runner_avatar(runner, 44))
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
        edit_row = Adw.ActionRow(
            title="Editar opciones",
            subtitle="Argumentos, variables de entorno y herramienta Wine")
        edit_row.set_activatable(True)
        edit_row.connect("activated", lambda *_: self._runner_options(runner))
        opts.add(edit_row)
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
            integrity_row = Adw.ActionRow(title="Integridad", subtitle="comprobando…")
            state.add(integrity_row)

            def apply_integrity(problems: list[str]) -> bool:
                try:
                    integrity_row.set_subtitle(
                        "OK" if not problems
                        else "hay archivos modificados o ausentes")
                except Exception:  # noqa: BLE001 - the window may be gone
                    pass
                return GLib.SOURCE_REMOVE

            def integrity_failed(exc: Exception) -> bool:
                try:
                    integrity_row.set_subtitle(f"no se pudo comprobar: {exc}")
                except Exception:  # noqa: BLE001
                    pass
                return GLib.SOURCE_REMOVE

            def integrity_worker() -> None:
                try:
                    problems = verify(runner.id)
                except Exception as exc:  # noqa: BLE001 - shown on the GTK thread
                    GLib.idle_add(integrity_failed, exc)
                else:
                    GLib.idle_add(apply_integrity, problems)

            threading.Thread(target=integrity_worker, daemon=True).start()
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
                try:
                    settings.accept_license(runner.id, runner.license)
                except (PaddockError, OSError) as exc:
                    self._error(exc)
                    return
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
        try:
            fresh = games.get_game(game.id)
        except (PaddockError, OSError) as exc:
            self._error(exc)
            return
        if self._runs_for_game(fresh.id):
            self._stop_game(fresh)
            return
        runner = runner or self._runner_for_game(fresh)
        if runner is None:
            self._error(PaddockError(
                "No hay ningún runner instalado capaz de lanzar juegos.\n\n"
                "Abre la pestaña Runners e instala uno (por ejemplo larp (Community))."))
            return
        try:
            info = installed_info(runner.id)
        except (PaddockError, OSError) as exc:
            self._error(exc)
            return
        if info is None:
            self._error(PaddockError(f"{runner.id} no está instalado"))
            return
        try:
            args = build_game_args(
                runner, exe=fresh.exe if runner.game_arg else None,
                console=fresh.console if runner.console_arg else None,
                extra=list(fresh.args))
        except (PaddockError, OSError) as exc:
            self._error(exc)
            return

        def work(report) -> str:
            backup_note = ""
            if fresh.backup and runner.data_dirs:
                report("copia de seguridad previa…")
                try:
                    archive = backup(runner, note="pre-play")
                    backup_note = f" · copia {archive.name}"
                except (PaddockError, OSError):
                    pass
            report("lanzando…")
            spawn(runner, info, args, game_id=fresh.id, game_name=fresh.name,
                  extra_env=dict(fresh.env),
                  gamescope=fresh.gamescope, mangohud=fresh.mangohud)
            return backup_note

        def done(backup_note: str) -> None:
            games.record_play(fresh.id)
            self._toast(f"{fresh.name} lanzado con {runner.name}{backup_note} · "
                        f"registro en {launch_log_path(runner.id)}")
            if getattr(self, "_details_window", None) is not None:
                self._details_window.close()
                self._game_details(fresh.id)

        self._task(f"Lanzando {fresh.name}", work, done, progress=True)

    def _play(self, runner: Runner) -> None:
        try:
            info = installed_info(runner.id)
        except (PaddockError, OSError) as exc:
            self._error(exc)
            return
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
        except (PaddockError, OSError) as exc:
            self._error(exc)
            return
        if game is not None:
            games.record_play(game.id)
        self.refresh()
        self._toast(f"{runner.name} lanzado · registro en {launch_log_path(runner.id)}")

    def _prepare(self, runner: Runner, game: games.Game | None = None) -> None:
        try:
            info = installed_info(runner.id)
        except (PaddockError, OSError) as exc:
            self._error(exc)
            return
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
            process = spawn(runner, info, args,
                            game_id=game.id if game else None,
                            game_name=game.name if game else None,
                            extra_env=dict(game.env) if game else None)
        except (PaddockError, OSError) as exc:
            self._error(exc)
            return
        self.refresh()
        self._toast(f"Preparación de {runner.name} lanzada · se marcará al completarse")

        def finish_preparation(code: int) -> bool:
            if code == 0:
                try:
                    settings.mark_prepared(runner.id, info.version)
                except (PaddockError, OSError) as exc:
                    self._error(exc)
                    return GLib.SOURCE_REMOVE
                self._toast(f"Preparación de {runner.name} completada")
                self.refresh()
            else:
                self._toast(
                    f"Preparación de {runner.name} no completada (código {code}); "
                    "no se marca como preparada")
            return GLib.SOURCE_REMOVE

        def wait_preparation() -> None:
            try:
                code = process.wait()
            except Exception as exc:  # noqa: BLE001 - shown on the GTK thread
                GLib.idle_add(self._error, exc)
                return
            GLib.idle_add(finish_preparation, code)

        threading.Thread(target=wait_preparation, daemon=True).start()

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
            except (GLib.Error, OSError):
                return
            path = file.get_path() if file is not None else None
            if not path:
                self._error(PaddockError("no se pudo leer la ruta elegida"))
                return
            try:
                settings.set_game_path(runner.id, path)
            except (PaddockError, OSError) as exc:
                self._error(exc)
                return
            self._toast(f"Ejecutable guardado para {runner.name}")
            if then_play:
                try:
                    info = installed_info(runner.id)
                except (PaddockError, OSError) as exc:
                    self._error(exc)
                    return
                if info is not None:
                    self._spawn(runner, info, [path])

        dialog.open(self, None, on_open)

    def _verify(self, runner: Runner) -> None:
        def done(problems: list[str]) -> None:
            if not problems:
                self._toast(f"{runner.name}: todos los archivos coinciden")
                return
            dialog = Adw.AlertDialog(
                heading=f"{runner.name}: {len(problems)} problema(s)",
                body="\n".join(problems[:12])
                     + ("\n…" if len(problems) > 12 else ""))
            dialog.add_response("close", "Cerrar")
            dialog.present(self)

        self._task(f"Verificando {runner.name}", lambda: verify(runner.id), done)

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
            except (PaddockError, OSError) as exc:
                self._error(exc)
                return
            self._toast("URL del catálogo actualizada")
            self.refresh()

        dialog.connect("response", on_response)
        dialog.present(self)

    def _remove_remote_catalog(self) -> None:
        try:
            removed = upstream.remove_remote_catalog()
        except OSError as exc:
            self._error(exc)
            return
        if removed:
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
                except (PaddockError, OSError) as exc:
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
            text = f"{len(pending)} actualización(es) disponible(s)"
            self.update_button.set_tooltip_text(text)
            _set_accessible_label(self.update_button, text)
            self.update_button.remove_css_class("flat")
            self.update_button.add_css_class("suggested-action")
        else:
            text = "Todo actualizado"
            self.update_button.set_tooltip_text(text)
            _set_accessible_label(self.update_button, text)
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
        try:
            if path.parent.exists() and not path.exists():
                path = path.parent
            if not path.exists():
                self._error(PaddockError(f"no existe: {path}"))
                return
            Gio.AppInfo.launch_default_for_uri(path.resolve().as_uri(), None)
        except (OSError, GLib.Error) as exc:
            self._error(PaddockError(f"no se pudo abrir {path}: {exc}"))

    def _open_url(self, url: str) -> None:
        try:
            Gio.AppInfo.launch_default_for_uri(url, None)
        except (OSError, GLib.Error) as exc:
            self._error(PaddockError(f"no se pudo abrir el enlace: {exc}"))
