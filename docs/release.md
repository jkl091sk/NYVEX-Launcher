# Release and verification

## Build and signing

The tag workflow in `.github/workflows/release.yml` stages NSIS and MSI as workflow artifacts. It requires no write permission and does not create a public GitHub Release. Build on an x64 Windows runner, smoke-test the output, and publish from authorized NYVEX release infrastructure.

For public distribution, configure Authenticode signing with an authorized signing certificate or signing service and add a trusted timestamp. Windows SmartScreen can warn users about unsigned or unfamiliar installers. Installer signing and Tauri update signing use separate credentials. Keep both private materials out of the repository.

See [Windows installers](https://v2.tauri.app/distribute/windows-installer/) and [Windows code signing](https://v2.tauri.app/distribute/sign/windows/).

## Enable signed updates

Updates remain disabled in the default configuration. The runtime checks for a public key and HTTPS endpoints in the packaged Tauri configuration. Build a distribution-specific config overlay with this shape, replacing the example strings with the real NYVEX values:

```json
{
  "bundle": { "createUpdaterArtifacts": true },
  "plugins": {
    "updater": {
      "pubkey": "<contents of the Tauri updater public key>",
      "endpoints": ["https://<official-update-host>/latest.json"],
      "windows": { "installMode": "passive" }
    }
  }
}
```

Generate a signing key with `npm run tauri -- signer generate` and put the private key and password in the signing runner's secret store. Provide them as `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` only for the signed build job. The workflow in this checkout stages unsigned artifacts and has no configured signing job credentials. Build the signed channel by passing `--config <overlay-file>` to Tauri and publish the generated installer, its signature, and a compatible update manifest to the official HTTPS origin. Confirm that the artifact URL, signature, version, and Windows target agree. Keep an offline backup of the updater signing key.

For official CLI and manifest syntax see [Tauri Updater](https://v2.tauri.app/plugin/updater/).

## Windows x64 acceptance checks

- Start on Windows 11 and a supported Windows 10 configuration with the offline installer. Confirm startup, shortcut behavior, uninstall and preserved data following an upgrade.
- Exercise the title bar controls, dragging, double click, resizing, single instance, close-to-tray, and restoring the window. Move the window across monitors with mixed DPI.
- Detect Steam games across multiple drives and Epic games from ProgramData. Test disabled providers, cancellation and recovery after a manifest or path becomes unavailable.
- Import a fixture executable and a shortcut containing quoted arguments. Check duplicate handling, editing and non-destructive removal. Launch a Steam game, an Epic game and the fixture. Verify that only game sessions count and that multiple games can be tracked.
- Close to tray during a session, exit while a game is running and restart. Inspect session totals, daily activity, history, cache and exported JSON.
- Verify cover and background import, download failure, cache clearing and offline startup. Change language to Ukrainian while the app is open and check keyboard navigation and truncation.
- Compare supported system readings with Windows Task Manager and verify unsupported sensors remain unavailable.
- On a configured update channel, confirm release notes, progress, successful restart and rejection of an invalid signature.

## Dependency checks

Use `npm audit --omit=dev` for the shipped JavaScript dependency graph. Run your organization's Rust dependency advisory checks against both Cargo lockfiles before distribution. Keep Tauri, WebView2 and the Windows installer toolchain current.

## Verification performed in this workspace

- Frontend TypeScript checking, linting, production build, and eleven Vitest tests passed. A headless Chromium smoke test exercised the preview routes, search, dialog dismissal, and layout at 1260×800 and 768×600.
- Five portable Rust tests passed. Rust formatting and Clippy checks passed, including a cross-target Clippy check of the Windows desktop crate and its test targets.
- The optimized Windows x64 executable linked with the GNU Windows target and embedded frontend assets. The release workflow uses the native MSVC target for distribution builds.
- The production npm audit reported zero vulnerabilities. The RustSec check identified a bundled SQLite vulnerability. Updating rusqlite resolved the finding, and the portable tests and Windows build passed again. The desktop lockfile still produced transitive maintenance warnings.
- Interactive Windows acceptance, MSI generation, Authenticode signing, and end-to-end updates on a configured release channel remain open.

The unsigned Windows x64 NSIS cross-build is at:

```text
src-tauri/target/x86_64-pc-windows-gnu/release/bundle/nsis/NYVEX Launcher_1.0.0_x64-setup.exe
```

The 7-Zip archive integrity check passed. It found the launcher executable, its WebView2 loader DLL, and the WebView2 offline installer. The package is 307,531,004 bytes. Its SHA-256 is `e3fc6c80da1be5762b2c02a6ce6398c9e74899b2bac28e6a8f7079b03c3bfc11`. Windows installation and uninstallation remain to be exercised.
