# Changelog

## 1.4.0

- Pin games to Home and store private notes in each game’s detail page. Both are included in library backups.
- Filter the library by running, pinned, or no recorded playtime, and sort numbered titles naturally.
- See average and peak CPU or RAM usage in the selected System Monitor window.
- Refined library controls, Home spacing, and card actions.

## 1.3.0

- Featured the most recently played installed game on Home and added a filtered random game picker.
- Added reusable argument profiles for standalone executables and per-game launch history.
- Added a monthly calendar with daily NYVEX session totals and details.

## 1.2.0

- Added a layered background and grouped sidebar navigation.
- Added smart collections and Ctrl+K quick launch for installed games.
- Split Steam lifetime totals and NYVEX session statistics by period.
- Added portable library backup and merge restore with custom artwork and history.
- Linked game details to Steam store pages and manual launch settings.

## 1.1.1

- Show the active Steam account’s cached lifetime hours separately from NYVEX playtime.

- Keep library views between restarts and show a Play button directly on each installed game card.
- Match search terms across titles, platforms and tags while tolerating punctuation and Latin accents.
- Leave visible breaks in system charts between samples and recover from invalid cached Steam artwork when network downloads are enabled.
- Package source code separately from the installer.

## 1.1.0

- Added keyboard search, retained library views, result counts, and a consistent return path from game details.
- Kept scans visible and cancellable across pages, added first-run progress, and surfaced pending game launches.
- Reorganized settings and notifications, linked statistics to game details, and added monitor pause, refresh, and history intervals.

## 1.0.3

- Reworked game cards, artwork crops, and game details.
- Redesigned System Monitor with CPU and memory history, per-core usage, hardware, and drive capacity.

## 1.0.2

- Populate missing Steam game backgrounds by App ID from Steam’s local cache and, when enabled, Steam’s artwork CDN.

## 1.0.1

- Refreshed the launcher layout and added a new NYVEX logo and Windows icon.
- Game cards show background artwork with a cover fallback and a high-contrast title overlay.

## 1.0.0 — development build

- Added the NYVEX desktop shell, English and Ukrainian interface, and SQLite library.
- Added Windows Steam and Epic discovery, executable and shortcut import, native launch, session tracking, artwork, collections and favorites.
- Added local play statistics, hardware monitoring, settings, onboarding, tray actions and signed updater integration.
- Added Windows x64 NSIS and MSI build configuration and CI workflows. See the release checklist for Windows acceptance and signing.
