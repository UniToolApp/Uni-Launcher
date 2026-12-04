import { useMemo } from "react";
import { useT, fmtDate } from "@blueprint/shared/i18n";
import { formatBytes } from "@blueprint/shared/utils";
import { usePrefs } from "@blueprint/settings/prefs";
import { Button } from "@blueprint/ui/button";
import { Dialog } from "@blueprint/ui/dialog";
import { useApps, viewOf } from "../lib/apps-store";
import { cmpVersion } from "@blueprint/updater/version";
import { AppIcon, MainAction, MoreButton, StatusBadge, TaskProgress } from "./AppParts";

/** Details of one app: versions, size, date, release notes and the actions. */
export function AppDetails({ id, onClose }: { id: string | null; onClose: () => void }) {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const s = useApps();
  const view = useMemo(() => {
    const app = s.catalog.find((a) => a.id === id);
    return app ? viewOf(s, app) : null;
  }, [s, id]);
  if (!view) return <Dialog open={false} onClose={onClose} title=""><span /></Dialog>;
  const { app, latest, installed } = view;
  const rows: [string, string][] = [
    [t("apps.installedVersion"), installed ? `v${installed.version}` : "—"],
    [t("apps.latestVersion"), latest ? `v${latest.version}` : "—"],
    [t("apps.size"), latest?.installer?.size ? formatBytes(latest.installer.size) : "—"],
    [t("apps.published"), latest?.publishedAt ? fmtDate(Date.parse(latest.publishedAt), lang) : "—"],
    [t("apps.source"), app.repo],
  ];

  return (
    <Dialog
      open={!!id}
      onClose={onClose}
      wide
      title={app.name[lang]}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>{t("common.close")}</Button>
          <MainAction view={view} />
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="flex items-start gap-4">
          <AppIcon app={app} size={64} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-display text-[17px] font-bold">{app.name[lang]}</h3>
              <StatusBadge view={view} />
            </div>
            <p className="mt-1 text-[13px] text-muted">{app.description[lang]}</p>
          </div>
          <MoreButton view={view} />
        </div>

        <TaskProgress view={view} />

        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-lg border border-border bg-surface-2/50 p-4 sm:grid-cols-3">
          {rows.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-[11.5px] text-muted">{k}</dt>
              <dd className="tabular truncate text-[13.5px] font-medium"><bdi dir="ltr">{v}</bdi></dd>
            </div>
          ))}
        </dl>

        <div>
          <div className="mb-2 text-[12px] font-semibold text-muted">{t("apps.versions")}</div>
          <ul className="max-h-56 divide-y divide-border overflow-auto rounded-lg border border-border">
            {(s.remote[app.id]?.releases ?? []).filter((r) => r.installer).map((r) => {
              const current = installed?.version === r.version;
              const older = !!installed && cmpVersion(r.version, installed.version) < 0;
              return (
                <li key={r.version} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <bdi dir="ltr" className="tabular text-[13px] font-medium">v{r.version}</bdi>
                    <span className="ms-2 text-[11.5px] text-muted">{r.publishedAt ? fmtDate(Date.parse(r.publishedAt), lang) : ""}</span>
                  </div>
                  {current ? (
                    <span className="text-[12px] text-success">{t("apps.current")}</span>
                  ) : (
                    <Button size="sm" variant={older ? "danger" : "secondary"} disabled={!!view.task} onClick={() => s.install(app.id, r)}>
                      {older ? t("apps.rollback") : installed ? t("apps.update") : t("apps.install")}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>

        <div>
          <div className="mb-2 text-[12px] font-semibold text-muted">{t("apps.notes")}{latest ? ` · v${latest.version}` : ""}</div>
          <div className="max-h-64 overflow-auto whitespace-pre-line rounded-lg border border-border p-4 text-[13px] leading-relaxed" dir="auto">
            {latest?.notes || <span className="text-muted">{t("apps.noNotes")}</span>}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
