# Paddock

[![Release](https://img.shields.io/github/v/release/AismelMult/paddock?label=release&color=ff2d87)](https://github.com/AismelMult/paddock/releases/latest)
[![CI](https://github.com/AismelMult/paddock/actions/workflows/ci.yml/badge.svg)](https://github.com/AismelMult/paddock/actions/workflows/ci.yml)
[![License: GPL-3.0-or-later](https://img.shields.io/badge/license-GPL--3.0--or--later-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%20x64%20%7C%20Linux-6f42c1.svg)](#installation)
[![Languages](https://img.shields.io/badge/languages-English%20%7C%20Espa%C3%B1ol-2ea44f.svg)](#app-screenshots)

[Español](README.md) · **English**

**Port (runner) launcher for GTA VI: desktop app for Windows and Linux.**

Paddock is a desktop app that detects your hardware and your game, tells you which port fits your PC best, installs it with SHA-256 verification, configures it (port options, launch settings, environment variables), updates it, launches the game and protects your save files. Everything from a desktop interface in **English by default** (switchable to **Spanish** in Settings → Appearance), without touching the terminal. It does not include game files, keys or SDK binaries: it only orchestrates third-party open-source software that you could install yourself.

![Paddock — Home](docs/screenshots/en/home.png)

**[Download the latest release](https://github.com/AismelMult/paddock/releases/latest)** · Windows x64 (`Paddock-0.33.2-win-x64.zip`) · Linux (`paddock_hub-0.33.2-py3-none-any.whl`)

> **Legal notice.** Paddock does not distribute or download games, nor does it
> include keys or bypass protections. Ports (runners) are third-party projects
> under their own licenses. You need your own legal copy of the game you want to
> run. Not affiliated with Microsoft, Sony, or any studio or publisher.

---

## App screenshots

Screenshots of the English interface (the default). The app can be switched to Spanish at any time in **Settings → Appearance → Language**.

| Home | My ports |
|:---:|:---:|
| ![Home](docs/screenshots/en/home.png) | ![My ports](docs/screenshots/en/my-ports.png) |
| **Catalog** | **Port options (F10)** |
| ![Catalog](docs/screenshots/en/catalog.png) | ![Port options](docs/screenshots/en/editor-options.png) |
| **My PC: ranking and FPS for your hardware** | **Progress (PortWatch)** |
| ![My PC](docs/screenshots/en/my-pc.png) | ![Progress](docs/screenshots/en/progress.png) |
| **Settings** | **Saves** |
| ![Settings](docs/screenshots/en/settings.png) | ![Saves](docs/screenshots/en/saves.png) |
| **Mods** | **History** |
| ![Mods](docs/screenshots/en/mods.png) | ![History](docs/screenshots/en/history.png) |
| **Port controls (bindings.ini)** | **Save backups** |
| ![Port controls](docs/screenshots/en/controls.png) | ![Save backups](docs/screenshots/en/backups.png) |

## What the app does

- **Home**: control panel with the Series S / Series X console profile, the **PLAY** button, the **"Best port for your PC"** banner (estimated real FPS without Frame Generation plus the factors behind the score), update notices and your installed ports with play time; below that, the launch preview and an activity summary (play time per port, with "Show all" to reveal ports without play time yet, and recent sessions that open their log in History).
- **My ports**: management with **Installed / Not installed / All** tabs: add, edit, pick the active port (**Use**), open its folder or own launcher, **Play**, **Update**, **Uninstall** (deletes the port folder downloaded by Paddock and first saves a backup of any saves inside it; never deletes external folders) and hide/reset.
- **Catalog**: directory of 22 known GTA VI ports with their own icons, instant search, filters, ranking by score for your PC, full detail sheet and **Download / Details**. Ports with an official download are installed with mandatory SHA-256, ZIP inspection, PE headers check and Windows Defender scan; manual ports explain how to build them.
- **Per-port settings (horizontal tabs with a side inspector, live preview and contextual help)**:
  - **General**: name, description, notes and status.
  - **Launch**: folder, executable, arguments with placeholders (`{gameExe}`, `{gameDir}`, `{gameRoot}`, `{portDir}`, `{portsDir}`, `{console}`) and console profile.
  - **Port options**: real controls with explanations for the 64 LARP/VODKA options (11 groups, search box and "Modified only" filter), 6 for Darner, 2 for Mandy and presets for CGBJ/ReVIctory. Options supported by `settings.ini` are written there so you can change them live with **F10** inside the game, and anything you change with F10 syncs back to Paddock.
  - **Controls** (on VODKA/LARP-based ports: VODKA, VODKA RDNA, LarpCity, Larp More Better, larp-amd, larp-xmem and Smoothlarp): reads and saves the port's real `bindings.ini` (next to the executable, in the data folder or in `LARP_MNK_BINDINGS` if it exists). Groups all 39 actions into 4 sections (movement and camera, controller buttons, vehicles and aircraft and native actions) with their current values; supports **several keys per action** with chips (click to capture a key or mouse button, × to remove) and marks the 11 single-key actions. Binds edited in VODKA or with F10 load when opening, the rest of `bindings.ini` settings and unknown lines are preserved, external changes while the editor is open are detected and controls can be reset to defaults. If TrueKeys is detected (`truekeys.ini` next to the game), it warns that TrueKeys manages the keys and Paddock launches with `LARP_MOUSE_RAW_THREAD=0` so the mouse does not clash.
  - **Environment variables**: validation, suggestions and two-way sync with the options.
  - **Advanced**: optional working directory, monogram, spec sheet and actions.
- **Updates**: on startup (optional) or via "Check for updates" it queries GitHub with cache/ETag, flags new versions on Home, My ports and Catalog, shows each release's notes automatically translated into Spanish (with "View original") and lets you update one or all with one click without touching saves or settings.
- **My PC**: organized into 4 tabs: **Overview** (detected hardware and the best port for your PC), **Ranking** (all 22 ports ranked by score with their 7 factors), **FPS Simulator** (real FPS and Frame Generation in sub-tabs) and **How it's calculated** (factors, weights and notes). Detects GPU, VRAM, driver, CPU, RAM, display, game drive and OS.
- **Progress (PortWatch)**: summary with indicators and current leader, side navigation by source (All / PortWatch Lab / PortWatch VI / No data), GPU filters, compact cards for all 22 ports with reached stages, frame rate, visual fidelity, memory use, testers, crashes per hour and links to PortWatch, plus a shortcut to the My PC ranking. Data is loaded live from PortWatch Lab and PortWatch VI on app startup and when pressing "Reload" (no constant polling), with a last-updated indicator and offline fallback.
- **Mods**: 3 tabs: **Installed** (installed-port picker, active and detected mods, and actions), **Community library** (Ed25519-signed catalog with search, categories and compatibility filter) and **Security** (filter, library status and Windows Defender). Local or community installs, enable/disable, dependencies, adopting mods installed outside Paddock and transactional uninstall.
- **Native weapon-slots mod (Paddock Weapon Slots)**: in `native/paddock-weapon-slots` (Rust/GPL-3.0, derived from TrueKeys) adds only the 1-6 weapon keys without touching VODKA/LARP keyboard/mouse input or `bindings.ini`; F10 keeps saving and applying all the port controls.
- **Saves**: 3-tab page: **By port** (With saves / Installed / All filters and clear actions: Import save, Create backup, Backups, Open folder and Delete saves), **Backups** (index of ports with backups) and **Sources** (detected save locations). Imports from another port or folder, keeps an automatic backup before replacing, repairs misplaced saves and offers safe deletion.
- **History**: 4 metrics (sessions, total time played, favorite port and last session), session list with status filters (All / Finished / Stopped / Running / With errors) and a live per-port log panel with copy, refresh and open-folder actions; recent sessions on Home open their log directly.
- **Settings**: Game, default console profile, dark/light theme with four accents, launch behaviour, updates, **export/import configuration**, sanitized diagnostic report, `runners.json` import, reset and About. Keyboard shortcuts `Ctrl+1…9` and `Ctrl+F`.
- **Startup and memory**: the window instantly paints a Paddock splash and receives an optimistic state from `config.json`; real game/port detection and sync then run in the background without blocking first paint. Updates are checked after 3.2 s and hardware (PowerShell) after 2.5 s. No WebGL, no GPU shader disk cache, no Chromium background services and a capped V8 heap.

**Does not do (yet)**

- It does not emulate a console: ports run the game's x86-64 code natively.
- It does not download games or "repacks".
- It does not update silently: updating is always explicit and never touches saves, prefixes or options.

It also includes a **Linux core** (GTK4/libadwaita GUI and a Python CLI with the same catalog and install/launch logic) for people who prefer Proton/Wine on Linux; all CLI documentation is further down.

## Status

| | |
|---|---|
| Version | 0.33.2 |
| Application | **Windows x64**: native launcher in Electron + Node (`windows/`, no Python needed; see [docs/windows.md](docs/windows.md)) · **Linux**: GTK4/libadwaita GUI and Python ≥ 3.11 CLI |
| Ports | Windows: 22 GTA VI ports · Linux: 3 runners (2 with declared Linux support, 1 experimental) |
| Download | [GitHub Releases](https://github.com/AismelMult/paddock/releases/latest): `.zip` for Windows x64 and `.whl` for Linux |
| Dependencies | Windows: none · Linux: Python ≥ 3.11 (standard library only); optional GUI with GTK4 + libadwaita + PyGObject |

## Versioning

Paddock uses semantic versioning `0.x`: feature batches bump the minor version
(`0.Y.0`) and fixes bump the patch version (`0.Y.Z`). The version is updated in
`paddock/__init__.py`, `pyproject.toml`, `packaging/PKGBUILD`, the status table of
this README and `CHANGELOG.md`; every published version is tagged in git as
`vX.Y.Z`. A test checks that the four files and the changelog match `__version__`.

## Installation

### Download (Releases)

Ready-to-use binaries are published on
[Releases](https://github.com/AismelMult/paddock/releases/latest), with their
SHA-256 hashes in `Paddock-0.33.2-SHA256SUMS.txt`:

- **Windows x64:** `Paddock-<version>-win-x64.zip` → unzip and run
  `Paddock-win\Paddock.exe` (or `Paddock.bat`). Nothing else to install.
- **Linux (any distro):** `paddock_hub-<version>-py3-none-any.whl` →
  `pip install --user paddock_hub-*.whl` (or `uv tool install`).

> The Windows executable is not code-signed with a certificate yet, so
> SmartScreen may warn the first time ("More info → Run anyway"). See
> [docs/windows.md](docs/windows.md#firmar-paddockexe-opcional-recomendado-para-publicar).

### Any distro with Python ≥ 3.11

```bash
git clone https://github.com/AismelMult/paddock.git
cd paddock
uv tool install .          # recommended: isolates the package in ~/.local
# alternatives: pipx install .   ·   python3 -m pip install --user .
```

You can also run it without installing anything:

```bash
cd paddock && python3 -m paddock --help
```

### Arch / CachyOS

The `PKGBUILD` in `packaging/` is ready to publish as `paddock-hub-git` on the
AUR (the name is free; `paddock-git` is a different project). Meanwhile,
`uv tool install .` or `makepkg` on that file work the same.

### System dependencies

Paddock needs nothing for `detect`, `list`, `recommend` or `install`. To play,
each runner declares what it needs (`requires` in the catalog) and
`paddock doctor` checks it. For the GUI: GTK4 + libadwaita + PyGObject. The usual
packages on Arch/CachyOS:

```bash
sudo pacman -S --needed umu-launcher wine cabextract tk python-gobject gtk4 libadwaita
```

The GUI is optional: the CLI works without it and `paddock doctor` tells you if
something is missing. On other distros: `python3-gi`, `gir1.2-gtk-4.0` and
`gir1.2-adw-1`.

### Windows x64: native launcher

On Windows you do not need Python or GTK: the `windows/` folder contains its own
desktop app (Electron + Node), already packaged as `Paddock-win\Paddock.exe`
(direct download on [Releases](https://github.com/AismelMult/paddock/releases/latest):
`Paddock-<version>-win-x64.zip`).

- **Open**: double-click `Paddock.bat` or `Paddock.lnk` (desktop and Start menu
  shortcuts are also created).
- **Home**: control panel without duplicating the catalog. It shows the console
  profile (Series S / Series X), the selected port, the **PLAY** button and the
  session status; the **"Best port for your PC"** banner with estimated real FPS
  (no Frame Generation) and the factors behind the score; update notices; only
  **installed ports** as cards (with play time and actions), plus the launch
  command preview and the play-time summary. Ports that are not installed are
  discovered and installed from the Catalog.
- **My ports**: manage your ports with **Installed / Not installed / All** tabs
  (opens on Installed if there is any): add, edit, hide/reset, activate, open
  folder or own launcher, play, see play time, detected version, release notes,
  update and uninstall. Ports not installed appear in a compact list with their
  action to install, locate or build. **Use** and **Play** are only available on
  installed ports; the active port is always an installed one. The per-port editor
  has six horizontal tabs with a side inspector, live preview and contextual
  help: **General** (identity, description and notes),
  **Launch** (folder, executable, arguments with `{gameExe}`, `{gameDir}`,
  `{gameRoot}`, `{portDir}`, `{portsDir}`, `{console}` placeholders and console
  profile via `--console`, environment variable or off), **Port options** (real
  controls with explanations for the 64 LARP_* options of the LARP/VODKA family —
  VODKA, VODKA RDNA, LarpCity, Larp More Better, larp-amd, larp-xmem and
  Smoothlarp — in 11 groups with search and modified-only filter; options
  supported by `settings.ini` are written there so you can change them live with
  F10 inside the game, and F10 changes sync back to Paddock; the 6 DARNER_* of
  Darner, Mandy's options and the explained presets of CGBJ and ReVIctory),
  **Environment variables** (validation, suggestions and sync with options) and
  **Advanced** (working directory, monogram, spec sheet and actions).
- **Catalog**: compact directory of the 22 known GTA VI ports, each with its own
  icon (the 8 classics plus the PortWatch highlights: VODKA RDNA, Larp More
  Better, Vesper, SHADDER, Clancy, Larp DiliH, JustCity, Kestrel-Next, ReVive,
  DarlingLucia, larp-amd, larp-xmem, Victory Bogdy and Smoothlarp). It has
  **instant search**, filters (**All / Automatic install / Manual / Installed**),
  ranking by score for your PC, a compact row per port and a **Details** button
  opening a modal with the full description, PortWatch data, notes, download
  security, configuration and actions. Ports with an official download (VODKA,
  VODKA RDNA, Larp More Better, Vesper, SHADDER, Clancy, Larp DiliH, JustCity,
  Kestrel-Next, ReVive and Leila) go through a security filter: mandatory
  SHA-256, ZIP inspection for unsafe paths and ZIP bombs, PE header validation of
  executables and libraries and a Windows Defender scan before copying anything;
  if Defender finds a threat the install is cancelled, and if Defender is not
  available you must explicitly confirm. While installing or updating, a
  **floating progress bar** at the bottom shows the current phase, percentage,
  downloaded bytes and one card per install; it stays visible while you switch
  sections and disappears when done. Installed ports offer an **Uninstall**
  button (in the row and in the Details modal) that deletes the folder downloaded
  by Paddock, first saves an automatic backup of any saves inside it, clears the
  port's mod state and leaves the port ready to reinstall; if the port lives in
  an external folder, Paddock warns you and offers to open it instead of deleting
  it.
- **Updates and play time**: on startup (can be turned off in Settings), Paddock
  checks GitHub in the background for new versions of installed ports (with cache
  and ETag to save API quota). When an update exists it is flagged on Home
  (installed → new version notice), in "My ports" and in the Catalog; the
  **release notes** (Markdown) are shown in a modal with the installed version,
  the latest published version and a GitHub link, and you can **update with one
  click** or **update all** officially downloadable ports (VODKA, VODKA RDNA, Larp
  More Better, Vesper, SHADDER, Clancy, Larp DiliH, JustCity, Kestrel-Next,
  ReVive and Leila) verifying SHA-256 and scanning with Windows Defender without
  touching saves or settings. Release notes are **automatically translated into
  Spanish** when opened (with a "View original" button and per-release cache; if
  they are already in Spanish they are left untouched). The "Check for updates"
  button in "My ports" checks manually. Play time and sessions per port
  accumulate (migrating existing history), are shown on Home, in "My ports" and
  live while playing, and survive clearing the history.
- **My PC**: **4-tab** view: **Overview** (detected components —GPU, VRAM,
  driver, CPU, RAM, display, game drive and OS— plus the best-port card with its
  recommended settings), **Ranking** (all 22 ports ranked by score for your PC),
  **FPS Simulator** (sub-tabs for **Real FPS** without Frame Generation and
  **Frame Generation**, with presets and live recalculation) and **How it's
  calculated** (the 7 factors with their weights and explanations: performance
  32 %, visual fidelity 16 %, stability 12 %, memory 13 %, confidence 7 %,
  PortWatch quality 15 % and GPU compatibility 5 %, plus notes about missing
  data, installed status and Frame Generation). The #1 card and every ranking
  row show the full breakdown.
- **Progress (PortWatch)**: view with PortWatch Lab-style cards for the 22 ports:
  rank and score, stage bar (Exe running, First frame, Main menu, In world and
  Playable), frame rate, visual fidelity, memory use (video GB and RAM), testers,
  crashes per hour, filters by source and GPU and links to the PortWatch page and
  repository. Data is fetched live from PortWatch Lab and PortWatch VI on app
  startup and when pressing "Reload" (no constant polling), with a local cache
  and offline fallback; ports Lab does not score yet or that were retired use
  the PortWatch VI reference, and those absent from both sources show as
  "No data on PortWatch".
- **Saves**: **3-tab** view: **By port** (filters "With saves", "Installed" and
  "All"; each port shows its status, folder and labelled actions: Import save,
  Fix location when needed, Create backup, Backups, Open folder and Delete
  saves), **Backups** (index of ports with backups to view them or create a new
  one) and **Sources** (detected save locations: other ports, the official VODKA
  launcher, LarpCity/Victory/Darner and `Documents\VODKA-Backups` backups).
  Importing keeps an automatic backup before replacing, and deletion is safe.
- **History**: sessions with duration, status and exit code, live per-port log,
  statistics and history clearing.
- **Settings**: two-pane view with **7 sections** and a sidebar navigation
  (horizontal tab bar on narrow screens): **Game & console** (game location,
  arguments, detection and default console profile), **Appearance & language**
  (dark/light themes with preview, four accents and language: English by default
  / Español), **When launching the game** (minimize, confirm, close), **Updates**
  (check on startup, last check and "Check now"), **Data & diagnostics** (folders
  with an "Open" button, diagnostic report, `runners.json` ports, export/import
  configuration), **About** (version, license and links) and **Reset** (clearly
  separating what is deleted from what is kept). Changes are saved automatically.

The app detects the game (`game\game_scarlett_master.exe`) and installed ports
(on the example machine, `D:\Games\Grand Theft Auto VI` and `C:\VODKA`). If VODKA
is installed with its official launcher, Paddock inherits its
`LARP_DATA_DIR`/`LARP_CACHE_DIR` folders, resolution and console profile once, so
saves, settings and shaders are preserved; afterwards everything is editable.
Launcher data lives in `%APPDATA%\paddock\config.json`, logs in
`%APPDATA%\paddock\logs\` and downloaded ports in `ports\` inside the Paddock
folder. Details and development in [windows/README.md](windows/README.md).

```powershell
cd windows
npm test          # 90 core tests (Node)
npm run test:i18n # real Electron test: English by default + switch to Spanish
node scripts/e2e.js [--with-install]   # real end-to-end test with Electron
npm run package   # packages into ..\Paddock-win\Paddock.exe
```

## Usage (Linux CLI)

```bash
paddock detect                 # hardware report
paddock list                   # full catalog (marks what is running)
paddock recommend              # ranking for your machine
paddock info vodka             # pin, SHA-256, requirements, options, status
paddock install vodka          # asks to accept the license; downloads + verifies + extracts
paddock play vodka             # launches (exec, no intermediate shell)
paddock status                 # running runners, processes and memory
paddock stop [id]              # stops the whole process tree (wineserver included)
paddock logs vodka -n 80       # last log lines (-f to follow)
paddock history                # session history and play time
paddock report                 # sanitized diagnostic report (file path)
paddock setup larp-community --game gta   # initial setup (--setup)
paddock update --check         # is there a new version in the catalog?
paddock update --upstream      # finds new GitHub releases, pins SHA-256 and installs
paddock catalog update         # fetches and validates the remote catalog
paddock verify                 # re-hashes every installed file
paddock saves list vodka
paddock saves backup vodka --note "before the patch"
paddock saves restore vodka
paddock saves transfer larp-community --to vodka
paddock saves prune vodka --keep 5
paddock options larp-community --args "--console series-s" --env VKD3D_CONFIG=dxr11 --tool umu-run
paddock doctor                 # dependencies + integrity + disk space
paddock gui                    # GTK4 graphical interface
paddock desktop install        # add Paddock to the applications menu
```

### Game library

```bash
paddock games scan                       # scans ~/Games, ~/Downloads, /mnt/juegos…
paddock games add /mnt/juegos/GTA        # adds the folder (detects game/*.exe)
paddock games list
paddock games config gta --runner larp-community --console series-s
paddock games config gta --args "--foo bar" --env VKD3D_CONFIG=dxr11
paddock games config gta --backup-before-play   # automatic backup before playing
paddock games config gta --gamescope --mangohud # wrap in gamescope + FPS overlay
paddock games config gta --cover ./cover.jpg
paddock games cover gta                  # finds cover art (folder, Steam, Wikipedia)
paddock games shortcut gta               # application menu shortcut
paddock games steam gta                  # add as a non-Steam game (close Steam first)
paddock games steam gta --remove         # remove it from Steam shortcuts
paddock games play gta                   # launches with the chosen runner
paddock games play gta --dry-run         # prints the final argv and env without launching
```

Each game stores: name, folder, executable, preferred runner, console, extra
arguments, environment variables (`--env KEY=VALUE`, empty to remove), backup
before play, cover, last played and run count. If you do not choose a runner, the
best installed one for your hardware is used. Cover art is searched in this
order: image in the game folder (`cover.jpg`, `folder.png`…), Steam (only if the
name really matches) and Wikipedia; if none is found, a neutral placeholder is
drawn. You can also set any image or URL with
`paddock games config <id> --cover …`.

### Graphical interface

```bash
paddock gui
```

Modern launcher design with its own sidebar (brand, navigation with counters and
machine status at the bottom), rounded cards, large covers and gradients
generated from the game cover colors. Four pages with the same CLI logic:

- **Library**: "Continue" hero card with the last game (large cover, play time
  and Play/Configure buttons), a "Running" section with a **Stop** button, and a
  grid of games with covers (or a degraded cover with the initial when there is no
  art yet) and an **Add game** tile. **Find installations** scans `~/Games`,
  `~/Downloads`, `~/Desktop`, `~/Documents` and `/mnt/juegos`, and offers to add
  what it finds.
- **Game page**: full-width hero header with the cover gradient, large cover,
  status and play time; below, card-like lists to edit name, executable, runner
  (installed list or automatic), console (`series-s` / `series-x` according to
  the runner), extra arguments, game environment variables, backup-before-play
  switch, Gamescope and MangoHud switches, initial setup (`--setup`, with a
  warning if pending), search / choose / remove cover, application menu shortcut,
  Steam shortcut (non-Steam game), open folder and view the runner log.
- **Home**: machine specs panel (GPU, CPU, system, Proton), cards for the three
  recommended runners with score, reasons and actions, and installed runners with
  a shortcut to their folder.
- **Runners**: catalog cards with the **fork image** (GitHub owner avatar,
  downloaded once and cached in `~/.cache/paddock/avatars/`; if offline or no
  image, the initial is used), badges (recommended, support, installed version,
  update, upstream, running), pin metadata and SHA-256, and a per-runner menu:
  runner options (arguments, environment variables, Wine tool), first-time setup
  (`--setup`) with a warning if missing, verify integrity, backup, restore, prune
  old backups (keeps 5), transfer data to another runner, update, open folder,
  view built-in log and uninstall. At the top, **Update catalog** and **Check for
  new fork versions** cards.
- **System**: dependency and integrity checks, **Appearance** (System / Light /
  Dark theme), diagnostic **report** generator (saves the file and copies its path
  to the clipboard), XDG paths, catalog status (with remote URL editing and
  deletion of the downloaded catalog), detected Protons and "About". When a
  session ends, the GUI shows a toast with the game and duration.

Long operations (downloading, installing, copying saves, updating, fetching
covers or versions) run on a thread with a progress dialog; the window never
freezes. The first time you install a runner the GUI shows its license and asks
you to accept it; it is only asked again if the license changes.

`paddock play` uses `exec` and replaces the process, while the GUI uses `spawn`:
the runner starts in its own session and its output goes to
`~/.cache/paddock/<id>/launch.log`. Every run is tagged with `PADDOCK_TREE=<id>`
in the environment, so Paddock finds the whole process tree (even if `wineserver`
detaches) to show memory and stop it with SIGTERM and, if needed, SIGKILL. The GUI
polls every 2 s for changes and updates its buttons by itself.

If the runner opens its own launcher (VODKA, Protonida), you will see that window
and Paddock launches it directly; if it needs the game path (larp), it takes it
from the library (executable + console + arguments). The runner menu keeps a
legacy executable selector for `paddock play` without the library.

### Passing arguments to the runner

Everything after `--` reaches the runner as-is:

```bash
# larp: Series S profile and game executable path via --game
paddock play larp-community --game /path/to/game.exe -- --console series-s

# VODKA: its launcher forwards arguments to the internal CLI
paddock play vodka -- --help
```

`--game` saves the path in `~/.config/paddock/settings.json`, so next time
`paddock play larp-community` is enough. With the library it is not needed:
`paddock games play <id> [--runner …] [--console …] [--dry-run]`. Default
arguments, environment variables and Wine tool per runner are stored with
`paddock options <id>` (or from the GUI) and applied on every launch.

### Updating forks

Two explicit paths; neither downloads anything unverified:

1. **Remote catalog** (`paddock catalog update` / "Update catalog" button):
   downloads `catalog.toml` (URL configurable in `settings.json`), validates it
   with the same strict loader and saves it to
   `~/.config/paddock/runners.d/10-remote.toml`.
2. **Upstream releases** (`paddock update --upstream` / "Check" button): queries
   stable releases of each GitHub repo, picks the asset equivalent to the pinned
   one (same filename pattern, e.g.
   `larp-v1.3.1-linux-linux-FULL.zip` → `larp-v1.4.0-linux-linux-FULL.zip`),
   downloads the asset, computes its **SHA-256**, saves it as an override in
   `~/.config/paddock/runners.d/20-pins.toml` and only then installs verifying
   against that hash. Prereleases and nightlies are ignored.

`paddock catalog reset` removes the remote catalog; `paddock catalog status`
shows which override is active. Your own files in `runners.d/` take precedence
over the bundled catalog.

### Where everything lives

| Path | Content |
|---|---|
| `~/.local/share/paddock/runners/<id>/<version>/` | extracted runner, immutable |
| `~/.local/share/paddock/runners/<id>/current` | symlink to the active version |
| `~/.local/share/paddock/backups/<id>/` | `.tar.gz` backups of data |
| `~/.cache/paddock/downloads/` | verified assets (safe to delete) |
| `~/.cache/paddock/avatars/` | fork images (GitHub avatars, safe to delete) |
| `~/.cache/paddock/runs/<tag>.json` | active runs (cleaned automatically) |
| `~/.cache/paddock/<id>/launch.log` | runner output (`launch.log.1` when rotated) |
| `~/.cache/paddock/diagnostico-*.txt` | generated diagnostic reports |
| `~/.config/paddock/games.json` | game library |
| `~/.config/paddock/covers/` | saved covers per game |
| `~/.config/paddock/history.json` | session history (duration, game, runner) |
| `~/.config/paddock/settings.json` | accepted licenses, per-runner options, setup |
| `~/.config/paddock/runners.d/*.toml` | own catalog / overrides / pins |

Runner data (prefixes, saves, caches) is **not** inside the installation folder:
updating or uninstalling the runner never deletes it.

## How installed files are guaranteed to match

1. The catalog pins `asset` + `sha256` + `tag`. Without a valid SHA-256 the entry
   is rejected when loading: there is no "install without verification" option.
2. Downloads go to a `.part` file; if the hash does not match, the file is
   deleted and installation aborts.
3. Extraction rejects members that are not regular files (no symlinks/hardlinks),
   absolute paths or `..` escaping the destination.
4. Every extracted file is hashed into `installed.json`; `paddock verify`
   detects any later modification, including a half-finished extraction.
5. The new version is assembled in a temporary folder and published with an
   atomic rename + `current` symlink: a mixed installation never remains.

This does not make the runner trustworthy by itself: it only guarantees it is
**exactly** the binary the catalog says. Trust in the upstream project is another
matter, which is why the catalog links its repo and license.

## Adding a runner

The catalog is TOML, not code. Copy an entry, change id, asset, tag and SHA-256,
and send a PR. Full field reference in [docs/catalog.md](docs/catalog.md). To try
without touching the bundled catalog:

```bash
paddock --catalog ./my-runner.toml list
paddock --catalog ./my-runner.toml install my-runner
```

Rules for accepting a catalog PR:

- The asset must be a public release of the project, not an ephemeral link.
- The SHA-256 must match the asset of that tag (not a moving `latest`).
- The entry must declare an honest `support`: `supported`, `experimental` or
  `install-only`.
- No assets that include game files, keys or proprietary SDKs.

## Design

```
paddock/
  model.py      catalog and hardware types
  registry.py   strict TOML loading and validation
  detect.py     hardware and tool detection
  recommend.py  explainable scoring and ranking
  health.py     checks shared by CLI/GUI
  install.py    download, verification, extraction, installed.json
  launch.py     argv/env/cwd per runner and game (native or Wine/umu)
  runtime.py    process tree tracking (PADDOCK_TREE) and stop
  games.py      game library: add, detect, options, last played
  saves.py      backup/restore/transfer of declared folders
  settings.py   accepted licenses, per-runner options, catalog URL
  upstream.py   remote catalog and new pins from GitHub releases
  covers.py     covers: local folder, Steam, Wikipedia
  report.py     sanitized diagnostic report
  steam.py      non-Steam shortcuts in shortcuts.vdf (binary VDF)
  desktop.py    user .desktop entry and icon
  gui.py        lazy GUI loader
  gui_gtk.py    GTK4/libadwaita interface
  cli.py        subcommands
windows/        native Windows launcher (Electron + Node, no Python)
  src/          catalog, config, detection, launch, installer and main process
  renderer/     bilingual UI (HTML/CSS/JS, no framework; English default, Spanish optional)
  test/         core tests with node:test
  scripts/      packaging, screenshots and end-to-end test
Paddock-win/    packaged Windows app (Paddock.exe, generated by npm run package)
Paddock.bat     direct Windows launcher
```

Deliberate decisions:

- **No external dependencies.** A hub that breaks because a third-party TOML
  parser changed is not a hub. `tomllib` is standard since 3.11.
- **Data, not plugins.** Adding a runner does not require running its code in the
  installer. The launcher runs the runner, but only when you ask it to.
- **Install-only is a valid state.** A project without a clear Linux launcher is
  installed and verified, but Paddock does not pretend it can launch it.
- **No `shell=True`.** `execvpe` with an explicit argv.

## Roadmap

- [x] GUI (GTK4/libadwaita) with the same logic as the CLI.
- [x] Game library with covers, runner/console/arguments per game.
- [x] Process tree tracking and stopping; per-runner options.
- [x] Validated remote catalog and fork updates from GitHub with SHA-256.
- [x] Session history, per-game environment variables and guided setup.
- [x] Sanitized diagnostic report, `paddock logs` and log rotation.
- [x] Automatic backup before playing, `saves prune`, per-game shortcuts.
- [x] Visual GUI redesign: own sidebar, cover-gradient hero, game grid and
      runner/action cards.
- [x] Steam integration (non-Steam games), per-game Gamescope/MangoHud and
      light/dark theme selector.
- [x] **Additional Windows support**: native Windows x64 launcher in `windows/`
      (Electron + Node), without dropping Linux; see [docs/windows.md](docs/windows.md)
      and [windows/README.md](windows/README.md).
- [ ] `paddock bench`: measure FPS/frametime per runner and preset, export JSON.
- [ ] Per-runner prefix recipe (winetricks + pinned DLLs) like XSEmu.
- [ ] Catalog signature (minisign) in addition to SHA-256 pinning.
- [ ] Official AUR package and AppImage binary.

## Contributing

Issues and PRs welcome, especially:

- catalog entries with verified SHA-256 hashes,
- "works / does not work on my GPU/desktop" reports,
- hardware detection fixes on non-Arch distros,
- UI translations and wording improvements.

Full (bilingual) guide in **[CONTRIBUTING.md](CONTRIBUTING.md)**. Issue and PR templates live in `.github/`.

Tests:

```bash
python3 -m unittest discover -s tests -v
```

## License

GPL-3.0-or-later. See [LICENSE](LICENSE).
