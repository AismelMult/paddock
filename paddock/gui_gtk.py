"""GTK4/libadwaita front-end for Paddock.

Imported lazily by ``paddock.gui`` so the CLI keeps working on systems without
PyGObject/GTK. Everything here is presentation only: the logic lives in the
same modules the CLI uses.
"""

from __future__ import annotations

import threading
from pathlib import Path

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("Adw", "1")

from gi.repository import Adw, Gdk, Gio, GLib, Gtk  # noqa: E402

from . import __version__  # noqa: E402
from . import settings  # noqa: E402
from .detect import detect  # noqa: E402
from .health import checks  # noqa: E402
from .install import (install, installed_info, list_installed, uninstall,  # noqa: E402
                      verify)
from .launch import launch_log_path, missing_requires, spawn  # noqa: E402
from .model import Runner  # noqa: E402
from .recommend import rank  # noqa: E402
from .registry import load_registry  # noqa: E402
from .saves import backup, data_paths, list_backups, restore  # noqa: E402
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
.nav-row {
  padding: 10px 16px;
}
.sha {
  font-family: monospace;
  font-size: 12px;
}
.launch-hint {
  padding: 6px 12px;
}
"""

BADGES = {
    "supported": ("soportado", "badge-supported"),
    "experimental": ("experimental", "badge-experimental"),
    "install-only": ("solo instalación", "badge-install-only"),
}
PAGES = (
    ("home", "Inicio", "go-home-symbolic"),
    ("runners", "Runners", "applications-games-symbolic"),
    ("system", "Sistema", "computer-symbolic"),
)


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
        self.set_default_size(1080, 720)

        self.catalog_paths = catalog_paths
        self.runners: dict[str, Runner] = {}
        self.installed = {}
        self.hardware = detect()
        self.stack: Gtk.Stack | None = None
        self.current_page = "home"

        try:
            self.runners = load_registry(catalog_paths)
        except PaddockError as exc:
            self.runners = {}
            self._startup_error = str(exc)
        else:
            self._startup_error = ""

        self._build_shell()
        self.refresh()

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
        self.content_page = Adw.NavigationPage(child=Gtk.Box(), title="Inicio")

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

    def refresh(self) -> None:
        self.hardware = detect()
        self.installed = list_installed()
        previous = self.current_page

        self.stack = Gtk.Stack()
        self.stack.set_transition_type(Gtk.StackTransitionType.CROSSFADE)
        self.stack.set_transition_duration(120)
        self.stack.add_named(self._page_home(), "home")
        self.stack.add_named(self._page_runners(), "runners")
        self.stack.add_named(self._page_system(), "system")
        self.stack.set_visible_child_name(previous)
        self.content_page.set_child(self.stack)
        for key, title, _icon in PAGES:
            if key == previous:
                self.content_page.set_title(title)
        self._refresh_update_button()

    # ------------------------------------------------------------------- pages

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
            if runner.id in self.installed:
                button = self._button("Jugar", "media-playback-start-symbolic", True,
                                      lambda r=runner: self._play(r))
                self._decorate_installed(row, runner)
            else:
                button = self._button("Instalar", "folder-download-symbolic", True,
                                      lambda r=runner: self._install(r))
            row.add_suffix(button)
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
                if runner is not None:
                    row.add_suffix(self._button(
                        "Jugar", "media-playback-start-symbolic", True,
                        lambda r=runner: self._play(r)))
                    row.add_suffix(self._button(
                        "Abrir carpeta", "folder-open-symbolic", False,
                        lambda p=info.path: self._open_path(p)))
                installed_group.add(row)
        page.add(installed_group)

        actions = Adw.PreferencesGroup()
        row = Adw.ActionRow(title="Catálogo completo",
                            subtitle="Instalar, verificar, copias de seguridad y desinstalar")
        row.add_prefix(Gtk.Image(icon_name="view-grid-symbolic"))
        row.add_suffix(self._button("Ver runners", "go-next-symbolic", False,
                                    self._go_runners))
        actions.add(row)
        page.add(actions)
        return page

    def _page_runners(self) -> Adw.PreferencesPage:
        page = Adw.PreferencesPage()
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
        for runner in runners:
            row = Adw.ActionRow(title=runner.name, subtitle=runner.summary)
            row.set_subtitle_lines(2)
            row.add_prefix(Gtk.Image(
                icon_name="application-x-executable-symbolic"))
            row.set_activatable(True)
            row.connect("activated", lambda r=runner: self._details(r))

            label, css = BADGES.get(runner.support, (runner.support, "badge-install-only"))
            badge = Gtk.Label(label=label)
            badge.add_css_class("badge")
            badge.add_css_class(css)
            badge.set_valign(Gtk.Align.CENTER)
            row.add_suffix(badge)

            info = self.installed.get(runner.id)
            if info is not None:
                version = Gtk.Label(label=info.version)
                version.add_css_class("dim-label")
                row.add_suffix(version)
                row.add_suffix(self._button(
                    "Jugar", "media-playback-start-symbolic", True,
                    lambda r=runner: self._play(r)))
            else:
                row.add_suffix(self._button(
                    "Instalar", "folder-download-symbolic", True,
                    lambda r=runner: self._install(r)))
            row.add_suffix(self._runner_menu(runner, info is not None))
            group.add(row)
        page.add(group)
        return page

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

        paths = Adw.PreferencesGroup(title="Rutas")
        for label, path in (
            ("Runners", data_root() / "runners"),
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
                lambda p=path: self._open_path(p)))
            paths.add(row)
        page.add(paths)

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
        content = Gtk.Box(spacing=6)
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
        box.set_size_request(230, -1)

        self._menu_item(box, popover, "Ver detalles", "dialog-information-symbolic",
                        lambda: self._details(runner))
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
        info = self.installed.get(runner.id)
        if info is not None:
            wanted = runner.release.tag or "latest"
            if info.version != wanted:
                self._menu_item(box, popover, f"Actualizar a {wanted}",
                                "software-update-available-symbolic",
                                lambda: self._install(runner, force=True))
            self._menu_item(box, popover, "Abrir carpeta", "folder-open-symbolic",
                            lambda: self._open_path(info.path))
            self._menu_item(box, popover, "Ver registro", "utilities-terminal-symbolic",
                            lambda: self._open_path(launch_log_path(runner.id)))
            box.append(Gtk.Separator(orientation=Gtk.Orientation.HORIZONTAL))
            self._menu_item(box, popover, "Desinstalar", "user-trash-symbolic",
                            lambda: self._uninstall(runner), destructive=True)
        popover.set_child(box)

        button = Gtk.MenuButton(icon_name="view-more-symbolic")
        button.set_popover(popover)
        button.add_css_class("flat")
        return button

    # ---------------------------------------------------------------- actions

    def _go_runners(self) -> None:
        row = self.nav.get_row_at_index(1)
        if row is not None:
            self.nav.select_row(row)

    def _install(self, runner: Runner, force: bool = False) -> None:
        def done(info) -> None:
            self._toast(f"{runner.name} {info.version} instalado")
        self._task(f"Instalando {runner.name}", lambda: install(runner, force=force), done)

    def _play(self, runner: Runner) -> None:
        info = installed_info(runner.id)
        if info is None:
            self._install(runner)
            return
        if runner.game_arg:
            saved = settings.game_path(runner.id)
            if saved and Path(saved).is_file():
                self._spawn(runner, info, [saved])
            else:
                self._choose_game(runner, then_play=True)
            return
        self._spawn(runner, info, [])

    def _spawn(self, runner: Runner, info, extra: list[str]) -> None:
        try:
            spawn(runner, info, extra)
        except PaddockError as exc:
            self._error(exc)
            return
        self._toast(f"{runner.name} lanzado · registro en {launch_log_path(runner.id)}")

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

        def run() -> list[str]:
            for runner, _version in pending:
                install(runner, force=True)
            return [f"{runner.name} {runner.release.tag or 'latest'}" for runner, _ in pending]

        def done(names: list[str]) -> None:
            self._toast("Actualizado: " + ", ".join(names))

        self._confirm(
            "Actualizar runners",
            "Se instalarán las versiones fijadas por el catálogo:\n\n"
            + "\n".join(f"· {runner.name}: {version} → {runner.release.tag or 'latest'}"
                        for runner, version in pending)
            + "\n\nPrefijos, saves y configuraciones no se tocan.",
            "Actualizar",
            lambda: self._task("Actualizando runners", run, done))

    def _details(self, runner: Runner) -> None:
        window = Adw.Window(transient_for=self, modal=True, title=runner.name,
                            default_width=700, default_height=720)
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
        self._row(release, "Licencia", runner.license)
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
        page.add(release)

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
        if runner.game_arg:
            saved = settings.game_path(runner.id)
            game_row = Adw.ActionRow(
                title="Ejecutable del juego",
                subtitle=saved or "sin elegir (se pedirá al pulsar Jugar)")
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

    # ---------------------------------------------------------------- helpers

    def _task(self, title: str, work, done) -> None:
        dialog = Adw.Window(transient_for=self, modal=True, title=title,
                            default_width=400, default_height=160, resizable=False)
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
        dialog.set_content(box)
        dialog.present()

        def worker() -> None:
            try:
                result = work()
            except Exception as exc:  # noqa: BLE001 - shown to the user
                GLib.idle_add(self._task_failed, dialog, exc)
            else:
                GLib.idle_add(self._task_finished, dialog, done, result)

        threading.Thread(target=worker, daemon=True).start()

    def _task_finished(self, dialog: Adw.Window, done, result) -> bool:
        dialog.close()
        try:
            done(result)
        except Exception as exc:  # noqa: BLE001
            self._error(exc)
        self.refresh()
        return GLib.SOURCE_REMOVE

    def _task_failed(self, dialog: Adw.Window, exc: Exception) -> bool:
        dialog.close()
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
