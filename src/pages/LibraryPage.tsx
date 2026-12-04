import { useMemo, useState } from "react";
import { FolderDown, Info, RefreshCw, Search } from "lucide-react";
import { useT, fmtDate } from "@blueprint/shared/i18n";
import { isTauri } from "@blueprint/shared/native";
import { openMenu } from "@blueprint/shared/services";
import { usePrefs } from "@blueprint/settings/prefs";
import { Button } from "@blueprint/ui/button";
import { Card, Page, PageHeader } from "@blueprint/ui/card";
import { EmptyState } from "@blueprint/ui/empty";
import { Input } from "@blueprint/ui/input";
import { Skeleton } from "@blueprint/ui/skeleton";
import { Segmented } from "@blueprint/ui/toggles";
import { matches } from "../lib/status";
import { openDownloadsFolder, useApps, viewOf, type AppView } from "../lib/apps-store";
import { AppIcon, MainAction, MoreButton, StatusBadge, TaskProgress, moreItems } from "../components/AppParts";
import { AppDetails } from "../components/AppDetails";

export type Filter = "all" | "installed" | "updates" | "available";

function AppCard({ view, onDetails }: { view: AppView; onDetails: () => void }) {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const { app, latest, installed } = view;
  const version = installed
    ? view.status === "update" && latest
      ? `v${installed.version} → v${latest.version}`
      : `v${installed.version}`
    : latest
      ? `v${latest.version}`
      : "";
  return (
    <Card
      className="u-page flex flex-col gap-4 p-5 transition-shadow duration-200 hover:shadow-md"
      onContextMenu={(e) => openMenu(e, moreItems(view, t, onDetails))}
    >
      <div className="flex items-start gap-4">
        <button type="button" onClick={onDetails} className="u-press shrink-0 rounded-[22%] outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={t("apps.details")}>
          <AppIcon app={app} />
        </button>
        <div className="min-w-0 flex-1">
          <button type="button" onClick={onDetails} className="block max-w-full truncate text-start font-display text-[15.5px] font-bold outline-none hover:text-accent-strong focus-visible:underline">
            {app.name[lang]}
          </button>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <StatusBadge view={view} />
            {app.category && <span className="text-[11.5px] text-muted">{app.category[lang]}</span>}
          </div>
        </div>
        <MoreButton view={view} onDetails={onDetails} />
      </div>

      <p className="line-clamp-2 min-h-[2.6em] text-[13px] leading-relaxed text-muted">{app.description[lang]}</p>

      <TaskProgress view={view} />

      <div className="mt-auto flex items-center justify-between gap-3 border-t border-border pt-4">
        <span className="tabular truncate text-[12.5px] text-muted" dir="ltr">{version}</span>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onDetails}><Info />{t("apps.details")}</Button>
          <MainAction view={view} size="sm" />
        </div>
      </div>
    </Card>
  );
}

function CardSkeleton() {
  return (
    <Card className="flex flex-col gap-4 p-5">
      <div className="flex items-center gap-4">
        <Skeleton className="size-14 rounded-[22%]" />
        <div className="flex flex-1 flex-col gap-2"><Skeleton className="h-4 w-32" /><Skeleton className="h-3.5 w-20" /></div>
      </div>
      <Skeleton className="h-3.5 w-full" />
      <Skeleton className="h-3.5 w-2/3" />
      <div className="flex justify-between border-t border-border pt-4"><Skeleton className="h-4 w-16" /><Skeleton className="h-8 w-24" /></div>
    </Card>
  );
}

export function LibraryPage({ filter, onFilter }: { filter: Filter; onFilter: (f: Filter) => void }) {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const [q, setQ] = useState("");
  const [details, setDetails] = useState<string | null>(null);
  const s = useApps();
  const views = useMemo(() => s.catalog.map((a) => viewOf(s, a)), [s]);
  const loading = !s.catalogLoaded;
  const refreshing = views.some((v) => v.status === "loading");

  const shown = views.filter((v) => {
    if (!matches(q, v.app.name.ar, v.app.name.en, v.app.product, v.app.description[lang], v.app.category?.[lang])) return false;
    if (filter === "installed") return !!v.installed;
    if (filter === "updates") return v.status === "update";
    if (filter === "available") return !v.installed;
    return true;
  });
  const count = (f: Filter) => views.filter((v) => (f === "installed" ? !!v.installed : f === "updates" ? v.status === "update" : !v.installed)).length;
  const label = (f: Exclude<Filter, "all">) => {
    const n = count(f);
    return n ? `${t(`filter.${f}`)} · ${n}` : t(`filter.${f}`);
  };

  return (
    <Page>
      <PageHeader
        title={t("library.title")}
        subtitle={t("library.subtitle")}
        actions={
          <>
            {isTauri && <Button variant="ghost" onClick={() => openDownloadsFolder()}><FolderDown />{t("library.downloads")}</Button>}
            <Button variant="secondary" onClick={() => s.refresh(true)} loading={refreshing}>
              {!refreshing && <RefreshCw />}{t("library.refresh")}
            </Button>
          </>
        }
      />

      {!isTauri && (
        <div className="mb-5 flex items-start gap-3 rounded-lg border border-accent/20 bg-accent-soft px-4 py-3 text-[13px] text-accent-strong">
          <Info className="mt-0.5 size-4 shrink-0" />
          <span>{t("library.webNote")}</span>
        </div>
      )}

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Input icon={<Search />} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("library.search")} className="w-full max-w-xs" />
        <Segmented<Filter>
          value={filter}
          onChange={onFilter}
          options={[
            { value: "all", label: t("filter.all") },
            { value: "installed", label: label("installed") },
            { value: "updates", label: label("updates") },
            { value: "available", label: label("available") },
          ]}
        />
        {s.lastChecked && (
          <span className="ms-auto text-[12px] text-muted">
            {t("library.lastChecked", { t: fmtDate(s.lastChecked, lang, { timeStyle: "short" } as Intl.DateTimeFormatOptions) })}
          </span>
        )}
      </div>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => <CardSkeleton key={i} />)}
        </div>
      ) : shown.length === 0 ? (
        <Card>
          <EmptyState
            title={filter === "installed" && !q ? t("library.emptyInstalled") : t("library.empty")}
            body={filter === "installed" && !q ? t("library.emptyInstalledBody") : t("library.emptyBody")}
            action={<Button variant="secondary" onClick={() => { setQ(""); onFilter("all"); }}>{t("library.showAll")}</Button>}
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((v) => <AppCard key={v.app.id} view={v} onDetails={() => setDetails(v.app.id)} />)}
        </div>
      )}

      <AppDetails id={details} onClose={() => setDetails(null)} />
    </Page>
  );
}
