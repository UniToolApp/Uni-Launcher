<p align="center"><img src="docs/assets/icon.png" width="96" alt=""></p>

<h1 align="center">Uni Launcher · مشغّل التطبيقات</h1>
<p align="center">Install, update and open the UniToolApp apps from one place.<br>ثبّت تطبيقات المؤسسة وحدّثها وافتحها من مكان واحد.</p>

---

Uni Launcher is a Windows desktop app (Tauri 2 + React) built from the **Ali App Blueprint**. It lists the organisation's apps, downloads each app's installer from its GitHub Releases, checks it against the release's `SHA256SUMS.txt`, runs it, and then opens, updates or uninstalls the app.

## What it does

| | |
|---|---|
| **Apps page** | Every app as a card: status (not installed, installed, update available), version, Install / Update / Open, details with release notes, and a menu (release page, show in folder, uninstall). Search (Arabic-aware) and filters. |
| **Updates page** | Installed apps with a newer release, one-click "Update all", and the launcher's own updater. The nav shows the number of pending updates. |
| **Safe downloads** | Only `github.com` downloads are accepted. A file whose SHA-256 does not match `SHA256SUMS.txt` is deleted and never run. A file verified before is reused. |
| **Installed state** | Read from Windows "Apps & features" (the registry `Uninstall` keys, current user and machine), so apps installed by hand are recognised too. |
| **Catalog** | A built-in list (UniArchive, UniOMR, UniStaff) plus a shared list read at start-up, so a new app appears without a launcher release. |
| **Arabic first** | Arabic (RTL) by default, English throughout, light and dark, all the Blueprint settings. |

## Adding an app to the launcher

An app can be listed when its GitHub Releases contain a Windows NSIS installer (`<productName>_<version>_x64-setup.exe`) and a `SHA256SUMS.txt`. Apps built from the Blueprint already publish both (see `.github/workflows/release.yml`).

1. Copy [`launcher/catalog.json`](launcher/catalog.json) to the **public** `UniToolApp/.github` repository at `launcher/catalog.json`.
2. Add an entry:

```json
{
  "id": "newapp",
  "repo": "UniToolApp/NewApp",
  "product": "NewApp",
  "name": { "ar": "اسم التطبيق", "en": "New App" },
  "description": { "ar": "وصف قصير", "en": "Short description" },
  "category": { "ar": "الفئة", "en": "Category" },
  "icon": "https://raw.githubusercontent.com/UniToolApp/NewApp/HEAD/src-tauri/icons/128x128.png"
}
```

`product` must equal `productName` in the app's `tauri.conf.json` (it is the name Windows lists the app under). `"hidden": true` hides an app without deleting it. Launchers pick the change up the next time they start.

## Development

```bash
npm install
```

```bash
npm run dev          # browser preview (installing is desktop-only; buttons open GitHub)
```

```bash
npx tauri dev        # the desktop app
```

```bash
npm run typecheck && npm test && (cd src-tauri && cargo test)
```

Layout:

| Path | What |
|---|---|
| `src/lib/catalog.ts` | Catalog types, built-in list, parsing and merging of the shared list. |
| `src/lib/status.ts` | Pure logic: newest installable release, app status, search. |
| `src/lib/apps-store.ts` | The launcher state (zustand): releases, installed apps, tasks, actions. |
| `src/pages/`, `src/components/` | Apps and Updates pages, app card parts, details dialog. |
| `src-tauri/src/apps.rs` | Rust commands: releases, download + SHA-256, install, registry, open, uninstall. |
| `src-tauri/src/updates.rs` | The launcher's own updater (from the Blueprint). |
| `kit/` | The vendored Ali App Blueprint. Do not edit app code into it. |

## Releasing

Push to `main` with a new version (`npm run bump 0.2.0` and a `CHANGELOG.md` section). The workflow builds the NSIS and MSI installers, writes `SHA256SUMS.txt` and publishes the release `UniLauncher vX.Y.Z`.

The launcher's own update check reads `UniToolApp/Uni-Launcher` releases, which works only once that repository (or at least its releases) is public. The listed apps' repositories must be public for the same reason.
