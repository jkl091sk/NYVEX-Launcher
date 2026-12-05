# NYVEX Launcher

[Сайт / Website](https://jkl091sk.github.io/NYVEX-Launcher/) · [Windows x64 installer](https://jkl091sk.github.io/NYVEX-Launcher/NYVEX-Launcher-1.4.0-x64-setup.exe) · [Source ZIP](https://jkl091sk.github.io/NYVEX-Launcher/NYVEX-Launcher-1.4.0-source-code.zip)

**All your games. One place.**

NYVEX Launcher is a Windows x64 game library built with Tauri 2, React, TypeScript and Rust. The interface follows the supplied NYVEX HTML prototype. The desktop build starts with the actual local library and no example games.

## Windows development

Install [Node.js 24 LTS](https://nodejs.org/), [Rust stable](https://rustup.rs/), [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with **Desktop development with C++** and a Windows SDK, and [WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). Use the x64 MSVC Rust toolchain. Tauri's [Windows prerequisites](https://v2.tauri.app/start/prerequisites/) cover the system setup.

From PowerShell in the repository root:

```powershell
rustup target add x86_64-pc-windows-msvc
npm ci
npm run tauri dev
```

For the browser-only interface preview, use `npm run dev`. The preview shows the empty library and disables unavailable native actions. Game discovery, launching, persistence and hardware readings require the desktop app.

## Checks

```powershell
npm run lint
npm run typecheck
npm test
npm run build
cargo fmt --manifest-path core/Cargo.toml -- --check
cargo fmt --manifest-path src-tauri/Cargo.toml -- --check
cargo clippy --locked --manifest-path core/Cargo.toml --all-targets -- -D warnings
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path core/Cargo.toml
cargo test --locked --manifest-path src-tauri/Cargo.toml
```

The portable core runs independently of WebView2 and Tauri. Use its manifest for parser and persistence tests on Linux. The desktop package requires the target desktop framework and Windows integration tests use an actual Windows environment.

## Create Windows installers

```powershell
npm ci
npm run tauri build -- --target x86_64-pc-windows-msvc -- --locked
```

The Windows build produces NSIS and MSI under `src-tauri/target/x86_64-pc-windows-msvc/release/bundle/` when both bundlers are available. NSIS installs per user and includes the WebView2 offline installer. MSI uses WiX and can require the Windows VBScript optional feature. An installed copy does not need the developer toolchain. See [Release and verification](docs/release.md) for signing, update configuration and the Windows smoke checklist.

## How the launcher works

| Area | Implementation |
| --- | --- |
| Interface | `src/` contains the React routes, settings, localized interface, charts and game views. `src/api/` centralizes typed IPC and native dialogs. |
| Native app | `src-tauri/` manages the single-instance window, system tray, file dialogs, game launch protocols, monitors and updater integration. |
| Local library | `core/` contains SQLite migrations, Steam and Epic discovery, launch models and session persistence. |
| Storage | The launcher stores `library.sqlite3` in Tauri's app-local data directory under `com.nyvex.launcher`. Artwork uses the sibling `artwork` directory. |
| Privacy | Game and playtime data stay local. Steam artwork and automatic update checks are opt-in. Export creates a JSON snapshot through a native save dialog. |

Steam discovers the current user's Steam installation, follows additional library paths in `libraryfolders.vdf` and reads installed-game ACF manifests. Epic reads the Windows ProgramData launcher manifests. Platform Management shows the capability of each provider. GOG, Ubisoft Connect, EA App, Battle.net, Xbox, Riot and Rockstar are manual-import-only. Manual import accepts an executable or a Windows shortcut that resolves to an executable. Confirm the target and arguments before saving. Use one argument per line.

Session tracking observes game processes while NYVEX is open, including when it is hidden in the tray. The polling interval bounds normal start and stop precision. Processes started and stopped between checks may be missed. A custom executable name can improve matching for games with intermediate launchers. An interrupted session ends at its last recorded sample when the database next opens. NYVEX reports only locally recorded playtime.

The System Monitor reports observable CPU usage, per-core usage, memory, disk capacity, system uptime and the selected DXGI adapter name. GPU load, VRAM usage, temperatures and FPS require additional supported providers and display as unavailable where shown. Steam artwork downloads use the known App ID and cache validated images. Local cover and background imports work offline.

## Personalize your library

Pin a game from its tile to show it on Home. Save private notes in game details. Pins and notes survive rescans and are included in library backups. The library status filter can show running games, pinned games, or games without recorded NYVEX or Steam playtime. System Monitor shows the average and peak of the samples in the selected chart window.

## Launch tools and play calendar

Home shows the most recently played installed game and offers a random pick from installed games, with platform, tag, and favorite filters. Standalone game details let you save named argument sets and launch with a selected profile. Game details retain the latest 50 launch attempts locally. A dispatched request records that Windows or the launcher accepted the request. Statistics shows a month-by-month calendar of completed NYVEX sessions grouped by local date.

## Library shortcuts and backups

Press Ctrl+K to find installed games and Enter to launch the selected game. Smart collections update as known playtime and running games change.

In Settings → Privacy, export a portable JSON backup with favorites, collections, shortcuts, custom artwork, and NYVEX sessions. Import merges into the existing library. Existing launch settings take precedence. Rescan launcher libraries after restoring on another PC, and update standalone shortcut paths as needed. Keep backups private because they can contain paths and launch arguments.

## Release status

Version metadata targets 1.4.0. Review the [release notes and Windows checklist](docs/release.md) before distribution. Some requested features remain open, including automatic discovery beyond Steam and Epic, launch at login, collection icons and ordering, expanded metadata search and screenshots, native notification history.

### Steam lifetime playtime

NYVEX reads lifetime playtime from the active Steam account's local cache, or the most recent account if Steam is closed. Steam must have synced its library for those values to be current. Steam totals and NYVEX session history are shown separately. Stores without an available lifetime total still show time recorded by NYVEX. No Steam API key is required.

### Source archive

The download page provides a ZIP alongside the installer. It contains the React frontend, Rust workspace, dependency lockfiles, tests and build instructions. The ZIP excludes installed dependencies, build output, artwork caches and local user data. Regenerate it with `python scripts/package-source.py path/to/NYVEX-Launcher-source-code.zip`.
