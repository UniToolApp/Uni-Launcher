/**
 * Small pieces shared by the Apps and Updates pages: the app tile, the status badge, the main action
 * button, the progress line and the "more" menu. All built from kit parts.
 */
import { useState } from "react";
import { Download, ExternalLink, FolderOpen, MoreHorizontal, Play, RefreshCw, Trash2, X } from "lucide-react";
import { useT } from "@blueprint/shared/i18n";
import { isTauri } from "@blueprint/shared/native";
import { openMenu, type MenuEntry } from "@blueprint/shared/services";
import { cn } from "@blueprint/shared/utils";
import { usePrefs } from "@blueprint/settings/prefs";
import { Badge } from "@blueprint/ui/badge";
import { Button } from "@blueprint/ui/button";
import type { CatalogApp } from "../lib/catalog";
import { percent } from "../lib/status";
import { useApps, type AppView } from "../lib/apps-store";

/** The app's icon, or its first letter on the accent colour when there is no icon or it fails to load. */
export function AppIcon({ app, size = 56, className }: { app: CatalogApp; size?: number; className?: string }) {
  const lang = usePrefs((s) => s.lang);
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size, borderRadius: size * 0.22 };
  if (app.icon && !failed) {
    return <img src={app.icon} alt="" draggable={false} onError={() => setFailed(true)} style={style} className={cn("shrink-0 object-cover", className)} />;
  }
  const letter = (app.name[lang] || app.product).trim().charAt(0).toUpperCase();
  return (
    <span aria-hidden style={{ ...style, fontSize: size * 0.42 }} className={cn("grid shrink-0 place-items-center bg-accent font-display font-bold text-accent-fg", className)}>
      {letter}
    </span>
  );
}

export function StatusBadge({ view }: { view: AppView }) {
  const t = useT();
  const tone = ({ loading: "neutral", error: "danger", unavailable: "neutral", notInstalled: "neutral", installed: "success", update: "warning" } as const)[view.status];
  return <Badge tone={tone}>{t(`status.${view.status}`)}</Badge>;
}

/** The one main action for the app's state: install, update or open. */
export function MainAction({ view, size = "md" }: { view: AppView; size?: "sm" | "md" }) {
  const t = useT();
  const s = useApps();
  const id = view.app.id;
  if (view.task) {
    const downloading = view.task.phase === "downloading";
    return downloading ? (
      <Button size={size} variant="secondary" onClick={() => s.cancel(id)}>
        <X />{t("apps.cancel")}
      </Button>
    ) : (
      <Button size={size} variant="secondary" loading>{t(`apps.short.${view.task.phase}`)}</Button>
    );
  }
  switch (view.status) {
    case "update":
      return <Button size={size} variant="primary" onClick={() => s.install(id)}><RefreshCw />{t("apps.update")}</Button>;
    case "installed":
      return <Button size={size} variant="subtle" onClick={() => s.launch(id)}><Play />{t("apps.open")}</Button>;
    case "notInstalled":
      return isTauri ? (
        <Button size={size} variant="primary" onClick={() => s.install(id)}><Download />{t("apps.install")}</Button>
      ) : (
        <Button size={size} variant="secondary" onClick={() => s.install(id)}><ExternalLink />{t("apps.download")}</Button>
      );
    case "loading":
      return <Button size={size} variant="secondary" loading>{t("status.loading")}</Button>;
    case "error":
      return <Button size={size} variant="secondary" onClick={() => s.refresh(true)}><RefreshCw />{t("upd.retry")}</Button>;
    default:
      return <Button size={size} variant="secondary" disabled>{t("status.unavailable")}</Button>;
  }
}

/** Progress line under a card while a task runs. */
export function TaskProgress({ view }: { view: AppView }) {
  const t = useT();
  const task = view.task;
  if (!task) return null;
  const p = percent(task.received, task.total);
  const indeterminate = task.phase !== "downloading" || !task.total;
  return (
    <div className="flex flex-col gap-1.5" aria-live="polite">
      <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
        {indeterminate ? (
          <div className="u-skel h-full w-full rounded-full" />
        ) : (
          <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${p}%` }} />
        )}
      </div>
      <div className="text-[12px] text-muted">{t(`apps.phase.${task.phase}`, { p })}</div>
    </div>
  );
}

export function moreItems(view: AppView, t: (k: string) => string, onDetails?: () => void): MenuEntry[] {
  const s = useApps.getState();
  const id = view.app.id;
  const items: MenuEntry[] = [];
  if (onDetails) items.push({ label: t("apps.details"), run: onDetails });
  items.push({ label: t("apps.releasePage"), icon: <ExternalLink />, run: () => s.openReleasePage(id) });
  if (view.installed) {
    items.push({ label: t("apps.showInFolder"), icon: <FolderOpen />, run: () => s.showInFolder(id) });
    items.push("sep");
    items.push({ label: t("apps.uninstall"), icon: <Trash2 />, danger: true, disabled: !!view.task, run: () => s.uninstall(id) });
  }
  return items;
}

/** "⋯" button that opens the app's menu at the button. */
export function MoreButton({ view, onDetails }: { view: AppView; onDetails?: () => void }) {
  const t = useT();
  return (
    <Button
      size="icon"
      variant="ghost"
      title={t("apps.more")}
      aria-label={t("apps.more")}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        openMenu({ clientX: r.left, clientY: r.bottom + 4, preventDefault: () => e.preventDefault(), stopPropagation: () => e.stopPropagation() }, moreItems(view, t, onDetails));
      }}
    >
      <MoreHorizontal />
    </Button>
  );
}
