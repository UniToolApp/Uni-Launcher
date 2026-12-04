# Pages and the kit parts they use

| Page | What it does | Kit parts |
|---|---|---|
| Apps (`src/pages/LibraryPage.tsx`) | Every app in the catalog as a card: status, version, install / update / open, details, menu (release page, show in folder, uninstall). Search and a filter (all, installed, updates, not installed). | `Page`, `PageHeader`, `Card`, `Badge`, `Button`, `Input`, `Segmented`, `Skeleton`, `EmptyState`, `openMenu`, `confirmDialog`, `toast` |
| App details (`src/components/AppDetails.tsx`) | Installed and latest version, size, date, source repository, release notes, the main action. | `Dialog` (wide), `Button`, `Badge` |
| Updates (`src/pages/UpdatesPage.tsx`) | Installed apps that have a newer release, "update all", progress, and the launcher's own updater. | `Page`, `PageHeader`, `Card`, `SkeletonRows`, `EmptyState`, `UpdatesPanel` |
| Settings | The kit's settings page unchanged. | `SettingsPanel` |

Navigation: `NavShell` with Apps (pinned), Updates (badge = number of updates) and Settings (pinned). The command palette (Ctrl K) lists the pages, "refresh", and one command per app (open, update or install).

No new generic component was needed. The app tile (`AppIcon`), the status badge and the main-action button live in `src/components/AppParts.tsx` and are compositions of kit parts.
