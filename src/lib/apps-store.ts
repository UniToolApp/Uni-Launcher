/**
 * Launcher state: the catalog, each app's releases, what is installed, and the running tasks
 * (download, verify, install, uninstall). The desktop app does the work in Rust (src-tauri/src/apps.rs);
 * in a plain browser (npm run dev) releases come from the GitHub API and installing is not offered.
 */
import { create } from "zustand";
import { classify, fromGh, type Release, type UpdErr } from "@blueprint/updater/updater";
import { invoke, isTauri, openUrl } from "@blueprint/shared/native";
import { t } from "@blueprint/shared/i18n";
import { confirmDialog, toast } from "@blueprint/shared/services";
import { sleep } from "@blueprint/shared/utils";
import { usePrefs } from "@blueprint/settings/prefs";
import { cmpVersion } from "@blueprint/updater/version";
import { BUILTIN_CATALOG, CATALOG_URL, mergeCatalog, parseCatalog, type CatalogApp } from "./catalog";
import { appStatus, latestInstallable, type AppStatus, type Installed } from "./status";

export type TaskPhase = "downloading" | "verifying" | "installing" | "uninstalling";
export interface Task {
  phase: TaskPhase;
  received: number;
  total: number;
}

export interface AppRemote {
  releases: Release[];
  loading: boolean;
  error: { code: UpdErr; detail: string } | null;
}

interface AppsState {
  catalog: CatalogApp[];
  catalogLoaded: boolean;
  remote: Record<string, AppRemote>;
  installed: Record<string, Installed>;
  tasks: Record<string, Task>;
  lastChecked: number | null;
  init: () => Promise<void>;
  refresh: (force?: boolean) => Promise<void>;
  refreshInstalled: () => Promise<void>;
  /** Install the newest release, or the given one (an older version rolls the app back). */
  install: (id: string, release?: Release) => Promise<void>;
  updateAll: () => Promise<void>;
  cancel: (id: string) => Promise<void>;
  launch: (id: string) => Promise<void>;
  uninstall: (id: string) => Promise<void>;
  showInFolder: (id: string) => Promise<void>;
  openReleasePage: (id: string) => Promise<void>;
}

/** Everything a card needs about one app, derived from the store. */
export interface AppView {
  app: CatalogApp;
  latest: Release | null;
  installed: Installed | null;
  status: AppStatus;
  task: Task | null;
  error: AppRemote["error"];
}

export function viewOf(s: Pick<AppsState, "remote" | "installed" | "tasks">, app: CatalogApp): AppView {
  const r = s.remote[app.id];
  const latest = latestInstallable(r?.releases ?? []);
  const installed = s.installed[app.id] ?? null;
  return {
    app,
    latest,
    installed,
    status: appStatus({ loading: !r || r.loading, error: !!r?.error, latest, installed }),
    task: s.tasks[app.id] ?? null,
    error: r?.error ?? null,
  };
}

export const appName = (a: CatalogApp) => a.name[usePrefs.getState().lang] || a.product;

/* ───────── Browser fallback ───────── */
interface GhReleaseWeb { tag_name: string; name: string; body: string; published_at: string; html_url: string; draft: boolean; prerelease: boolean; assets: { name: string; browser_download_url: string; size: number }[] }

async function releasesWeb(repo: string): Promise<Release[]> {
  const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=10`, { headers: { Accept: "application/vnd.github+json" } });
  if (res.status === 403 || res.status === 429) throw new Error("403 rate limit");
  if (res.status === 404) throw new Error("404 not found");
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as GhReleaseWeb[]).filter((r) => !r.draft).map(fromGh);
}

async function loadRemoteCatalog(): Promise<CatalogApp[] | null> {
  try {
    const text = isTauri ? await invoke<string>("fetch_catalog", { url: CATALOG_URL }) : await (await fetch(CATALOG_URL)).text();
    return parseCatalog(text);
  } catch {
    return null; // Offline or not published yet: the built-in list is used.
  }
}

let progressListening = false;

export const useApps = create<AppsState>((set, get) => {
  const patchRemote = (id: string, p: Partial<AppRemote>) =>
    set((s) => {
      const prev: AppRemote = s.remote[id] ?? { releases: [], loading: false, error: null };
      return { remote: { ...s.remote, [id]: { ...prev, ...p } } };
    });
  const setTask = (id: string, task: Task | null) =>
    set((s) => {
      const tasks = { ...s.tasks };
      if (task) tasks[id] = task;
      else delete tasks[id];
      return { tasks };
    });
  const find = (id: string) => get().catalog.find((a) => a.id === id);

  /** After an uninstaller or an elevated installer that could not be waited for, watch the registry for a while. */
  async function waitForChange(id: string, until: (i: Installed | undefined) => boolean, ms = 120_000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      await get().refreshInstalled();
      if (until(get().installed[id])) return true;
      await sleep(2000);
    }
    return false;
  }

  return {
    catalog: BUILTIN_CATALOG.filter((a) => !a.hidden),
    catalogLoaded: false,
    remote: {},
    installed: {},
    tasks: {},
    lastChecked: null,

    init: async () => {
      if (isTauri && !progressListening) {
        progressListening = true;
        const { listen } = await import("@tauri-apps/api/event");
        await listen<{ id: string; received: number; total: number; phase: "downloading" | "verifying" }>("app-progress", (e) => {
          const cur = get().tasks[e.payload.id];
          if (cur && (cur.phase === "downloading" || cur.phase === "verifying")) setTask(e.payload.id, { ...e.payload });
        });
      }
      const remote = await loadRemoteCatalog();
      if (remote?.length) set({ catalog: mergeCatalog(BUILTIN_CATALOG, remote) });
      set({ catalogLoaded: true });
      await get().refresh();
    },

    refresh: async (force = false) => {
      const apps = get().catalog;
      for (const a of apps) patchRemote(a.id, { loading: true, error: null });
      await Promise.all([
        get().refreshInstalled(),
        ...apps.map(async (a) => {
          try {
            const releases = isTauri
              ? await invoke<Release[]>("app_releases", { repo: a.repo, product: a.product, force })
              : await releasesWeb(a.repo);
            patchRemote(a.id, { releases, loading: false });
          } catch (e) {
            patchRemote(a.id, { loading: false, error: classify(e) });
          }
        }),
      ]);
      set({ lastChecked: Date.now() });
    },

    refreshInstalled: async () => {
      if (!isTauri) return;
      const apps = get().catalog;
      try {
        const list = await invoke<Installed[]>("installed_apps", { products: apps.map((a) => a.product) });
        const installed: Record<string, Installed> = {};
        for (const a of apps) {
          const hit = list.find((i) => i.product.toLowerCase() === a.product.toLowerCase());
          if (hit) installed[a.id] = hit;
        }
        set({ installed });
      } catch {
        /* keep the previous list */
      }
    },

    install: async (id, release) => {
      const app = find(id);
      if (!app || get().tasks[id]) return;
      const v = viewOf(get(), app);
      const rel = release ?? v.latest;
      if (!rel?.installer) return;
      if (!isTauri) {
        await openUrl(rel.url);
        return;
      }
      const name = appName(app);
      const cmp = v.installed ? cmpVersion(rel.version, v.installed.version) : 1;
      if (cmp < 0) {
        const ok = await confirmDialog({
          title: t("apps.rollbackTitle", { name, v: rel.version }),
          body: t("apps.rollbackBody"),
          confirmLabel: t("apps.rollback"),
          danger: true,
        });
        if (!ok) return;
      }
      const wasUpdate = !!v.installed && cmp > 0;
      const wasRollback = !!v.installed && cmp < 0;
      setTask(id, { phase: "downloading", received: 0, total: rel.installer.size });
      try {
        const file = await invoke<string>("download_app", { id, url: rel.installer.url, sumsUrl: rel.sumsUrl, fileName: rel.installer.name });
        setTask(id, { phase: "installing", received: 0, total: 0 });
        const waited = await invoke<boolean>("install_app", { id, fileName: file });
        const ok = waited
          ? (await get().refreshInstalled(), true)
          : await waitForChange(id, (i) => !!i && i.version === rel.version);
        if (ok) {
          toast.success(t(wasRollback ? "apps.rolledBack" : wasUpdate ? "apps.updated" : "apps.installed", { name, v: rel.version }), { label: t("apps.open"), run: () => get().launch(id) });
        }
      } catch (e) {
        const detail = e instanceof Error ? e.message : String(e);
        if (detail.includes("download cancelled")) toast.info(t("apps.downloadCancelled", { name }));
        else if (detail.includes("install cancelled")) toast.info(t("upd.err.installCancelled"));
        else {
          const c = classify(e);
          const code = detail.includes("installer exited") || detail.includes("could not start") ? "install" : c.code;
          toast.error(`${name}: ${t(`upd.err.${code}`)}`, { label: t("upd.retry"), run: () => get().install(id, rel) });
        }
      } finally {
        setTask(id, null);
      }
    },

    updateAll: async () => {
      const ids = get().catalog.map((a) => viewOf(get(), a)).filter((v) => v.status === "update").map((v) => v.app.id);
      // One at a time: two installers running together can block each other.
      for (const id of ids) await get().install(id);
    },

    cancel: async (id) => {
      if (isTauri) await invoke("cancel_download", { id });
    },

    launch: async (id) => {
      const app = find(id);
      if (!app) return;
      try {
        await invoke("launch_app", { product: app.product });
        toast.info(t("apps.launching", { name: appName(app) }));
      } catch (e) {
        toast.error(t("apps.launchFailed", { name: appName(app) }));
        console.error(e);
        await get().refreshInstalled();
      }
    },

    uninstall: async (id) => {
      const app = find(id);
      if (!app || get().tasks[id]) return;
      const name = appName(app);
      const ok = await confirmDialog({
        title: t("apps.uninstallTitle", { name }),
        body: t("apps.uninstallBody"),
        confirmLabel: t("apps.uninstall"),
        danger: true,
      });
      if (!ok) return;
      setTask(id, { phase: "uninstalling", received: 0, total: 0 });
      try {
        await invoke("uninstall_app", { product: app.product });
        // NSIS uninstallers hand over to a copy of themselves and return at once, so watch the registry.
        const gone = await waitForChange(id, (i) => !i);
        if (gone) toast.success(t("apps.uninstalled", { name }));
      } catch (e) {
        const detail = e instanceof Error ? e.message : String(e);
        if (detail.includes("cancelled")) toast.info(t("apps.uninstallCancelled"));
        else toast.error(t("apps.uninstallFailed", { name }));
      } finally {
        setTask(id, null);
      }
    },

    showInFolder: async (id) => {
      const app = find(id);
      if (!app || !isTauri) return;
      try {
        const path = await invoke<string>("app_location", { product: app.product });
        const m = await import("@tauri-apps/plugin-opener");
        await m.revealItemInDir(path);
      } catch {
        toast.error(t("apps.launchFailed", { name: appName(app) }));
      }
    },

    openReleasePage: async (id) => {
      const app = find(id);
      if (!app) return;
      const v = viewOf(get(), app);
      await openUrl(v.latest?.url ?? `https://github.com/${app.repo}/releases`);
    },
  };
});

/** Number of installed apps with a newer release, for the navigation badge. */
export function useUpdateCount() {
  return useApps((s) => s.catalog.reduce((n, a) => n + (viewOf(s, a).status === "update" ? 1 : 0), 0));
}

/** Folder with the downloaded installers (desktop only). */
export async function openDownloadsFolder() {
  if (!isTauri) return;
  const dir = await invoke<string>("downloads_folder");
  const m = await import("@tauri-apps/plugin-opener");
  await m.revealItemInDir(dir);
}
