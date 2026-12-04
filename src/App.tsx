import { useEffect, useMemo, useState } from "react";
import { Download, LayoutGrid, Play, RefreshCw, Settings as SettingsIcon } from "lucide-react";
import { useT } from "@blueprint/shared/i18n";
import { NavShell, CommandPalette, ShortcutsPanel, type NavGroup, type Command, type ShortcutGroup } from "@blueprint/nav";
import { OverlayHost } from "@blueprint/shared/overlays";
import { SettingsPanel } from "@blueprint/settings/SettingsPanel";
import { usePrefs } from "@blueprint/settings/prefs";
import { LibraryPage, type Filter } from "./pages/LibraryPage";
import { UpdatesPage } from "./pages/UpdatesPage";
import { useApps, useUpdateCount, viewOf } from "./lib/apps-store";

declare const __APP_VERSION__: string;

type PageId = "library" | "updates" | "settings";

export function App() {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const [page, setPage] = useState<PageId>("library");
  const [history, setHistory] = useState<PageId[]>(["library"]);
  const [cursor, setCursor] = useState(0);
  const [focus, setFocus] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const updates = useUpdateCount();
  const apps = useApps();

  useEffect(() => { useApps.getState().init(); }, []);

  const go = (id: string) => {
    const next = id as PageId;
    setPage(next);
    setHistory((h) => [...h.slice(0, cursor + 1), next]);
    setCursor((c) => c + 1);
  };
  const back = () => { if (cursor > 0) { setCursor(cursor - 1); setPage(history[cursor - 1]); } };
  const forward = () => { if (cursor < history.length - 1) { setCursor(cursor + 1); setPage(history[cursor + 1]); } };

  const groups: NavGroup[] = useMemo(() => [
    { id: "main", items: [
      { id: "library", label: t("nav.library"), icon: <LayoutGrid />, pinned: true },
      { id: "updates", label: t("nav.updates"), icon: <RefreshCw />, badge: updates },
    ] },
    { id: "system", items: [
      { id: "settings", label: t("settings.title"), icon: <SettingsIcon />, pinned: true },
    ] },
  ], [t, updates]);

  // Pages, then one command per app: open it if installed, otherwise install it.
  const commands: Command[] = [
    { id: "library", label: t("nav.library"), icon: <LayoutGrid />, group: "pages", run: () => go("library") },
    { id: "updates", label: t("nav.updates"), icon: <RefreshCw />, group: "pages", run: () => go("updates") },
    { id: "settings", label: t("settings.title"), icon: <SettingsIcon />, group: "pages", run: () => go("settings") },
    { id: "refresh", label: t("library.refresh"), icon: <RefreshCw />, group: "actions", run: () => apps.refresh(true) },
    ...apps.catalog.flatMap((a): Command[] => {
      const v = viewOf(apps, a);
      const name = a.name[lang];
      const keywords = `${a.name.ar} ${a.name.en} ${a.product}`;
      if (v.installed) {
        const cmds: Command[] = [{ id: `open-${a.id}`, label: `${t("apps.open")}: ${name}`, keywords, icon: <Play />, group: "actions", run: () => apps.launch(a.id) }];
        if (v.status === "update") cmds.push({ id: `update-${a.id}`, label: `${t("apps.update")}: ${name}`, keywords, icon: <RefreshCw />, group: "actions", run: () => apps.install(a.id) });
        return cmds;
      }
      if (v.status === "notInstalled") return [{ id: `install-${a.id}`, label: `${t("apps.install")}: ${name}`, keywords, icon: <Download />, group: "actions", run: () => apps.install(a.id) }];
      return [];
    }),
    { id: "focus", label: t("nav.exitFocus"), group: "view", run: () => setFocus((f) => !f) },
  ];
  const shortcuts: ShortcutGroup[] = [
    { title: t("sc.general"), rows: [
      [["Ctrl", "K"], t("sc.palette")],
      [["?"], t("sc.help")],
      [["Ctrl", "+"], t("sc.zoomIn")],
      [["Ctrl", "−"], t("sc.zoomOut")],
      [["Ctrl", "0"], t("sc.zoomReset")],
      [["F11"], t("sc.focus")],
      [["Alt", "←"], t("sc.back")],
      [["Alt", "→"], t("sc.forward")],
    ] },
  ];

  let content;
  if (page === "library") content = <LibraryPage filter={filter} onFilter={setFilter} />;
  else if (page === "updates") content = <UpdatesPage />;
  else content = <main className="p-6"><SettingsPanel pages={groups} onResetNav={() => usePrefs.getState().setNav({ order: [], hidden: [] })} /></main>;

  return (
    <>
      <NavShell
        groups={groups}
        active={page}
        onSelect={go}
        title={{ name: t("app.name"), version: __APP_VERSION__ }}
        focus={focus}
        onBack={back}
        onForward={forward}
        onFocus={() => setFocus((f) => !f)}
      >
        {content}
      </NavShell>
      <CommandPalette commands={commands} groupLabels={{ pages: t("sc.general"), actions: t("nav.actions"), view: t("nav.view") }} />
      <ShortcutsPanel groups={shortcuts} />
      <OverlayHost />
    </>
  );
}
