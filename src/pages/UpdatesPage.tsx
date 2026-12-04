import { useMemo, useState } from "react";
import { RefreshCw, Rocket } from "lucide-react";
import { useT } from "@blueprint/shared/i18n";
import { usePrefs } from "@blueprint/settings/prefs";
import { UpdatesPanel } from "@blueprint/updater/UpdatesPanel";
import { Button } from "@blueprint/ui/button";
import { Card, Page, PageHeader } from "@blueprint/ui/card";
import { EmptyState } from "@blueprint/ui/empty";
import { SkeletonRows } from "@blueprint/ui/skeleton";
import { useApps, viewOf } from "../lib/apps-store";
import { AppIcon, MainAction, TaskProgress } from "../components/AppParts";
import { AppDetails } from "../components/AppDetails";

export function UpdatesPage() {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const s = useApps();
  const [details, setDetails] = useState<string | null>(null);
  const views = useMemo(() => s.catalog.map((a) => viewOf(s, a)), [s]);
  const pending = views.filter((v) => v.status === "update" || (v.installed && v.task));
  const checking = views.some((v) => v.status === "loading");
  const busy = views.some((v) => v.task);
  const n = views.filter((v) => v.status === "update").length;

  return (
    <Page>
      <PageHeader
        title={t("updates.title")}
        subtitle={t("updates.subtitle")}
        actions={
          <>
            <Button variant="secondary" onClick={() => s.refresh(true)} loading={checking}>
              {!checking && <RefreshCw />}{t("upd.check")}
            </Button>
            <Button variant="primary" disabled={!n || busy} onClick={() => s.updateAll()}>
              <RefreshCw />{t("updates.all", { n })}
            </Button>
          </>
        }
      />

      <Card className="mb-6">
        {!s.catalogLoaded ? (
          <SkeletonRows rows={3} />
        ) : pending.length === 0 ? (
          <EmptyState title={t("updates.none")} body={t("updates.noneBody")} />
        ) : (
          <ul className="divide-y divide-border">
            {pending.map((v) => (
              <li key={v.app.id} className="u-page flex flex-col gap-3 px-5 py-4">
                <div className="flex items-center gap-4">
                  <button type="button" onClick={() => setDetails(v.app.id)} className="u-press rounded-[22%] outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={t("apps.details")}>
                    <AppIcon app={v.app} size={44} />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{v.app.name[lang]}</div>
                    <div className="tabular text-[12.5px] text-muted">
                      <bdi dir="ltr">{v.installed && v.latest ? `v${v.installed.version} → v${v.latest.version}` : ""}</bdi>
                    </div>
                  </div>
                  <Button size="sm" variant="ghost" onClick={() => setDetails(v.app.id)}>{t("apps.notes")}</Button>
                  <MainAction view={v} size="sm" />
                </div>
                <TaskProgress view={v} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <h2 className="mb-3 flex items-center gap-2 font-display text-[15px] font-bold">
        <Rocket className="size-4 text-muted" />{t("updates.launcher")}
      </h2>
      <UpdatesPanel />

      <AppDetails id={details} onClose={() => setDetails(null)} />
    </Page>
  );
}
